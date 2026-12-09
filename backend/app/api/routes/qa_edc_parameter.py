"""工程參數唯讀報表，資料來源為 MES 正式區。"""
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from sqlalchemy import bindparam, text
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import Field, SQLModel

from app.api.deps import require_menu
from app.core.mes_db import MesConnectionDep

MENU_KEY = "qa.edc_parameter"
ROW_LIMIT = 10000

# 此 key 含底線，不使用禁止底線的 menu_key_to_path；維持明確且唯一的 API 路徑。
router = APIRouter(
  prefix="/page/qa/edc_parameter/report",
  tags=["page-qa-edc-parameter"],
  dependencies=[Depends(require_menu(MENU_KEY))],
)


class QaEdcParameterRow(SQLModel):
  edc_para_sid: str
  para_no: str
  parameter: str
  datatype: str
  unit: str | None = None
  usl: Decimal | None = None
  ucl: Decimal | None = None
  tl: str | None = None
  lcl: Decimal | None = None
  lsl: Decimal | None = None
  enable_flag: str
  must_input: str | None = None


class QaEdcParameterListRow(QaEdcParameterRow):
  reference_count: int


class QaEdcParameterResponse(SQLModel):
  data: list[QaEdcParameterListRow]
  count: int


class QaEdcParameterDetail(QaEdcParameterRow):
  db_table: str | None = None
  db_column_name: str | None = None
  description: str | None = None


class QaEdcParameterReference(SQLModel):
  edc_ver_para_sid: str
  edc_no: str
  edc_name: str
  version: int
  is_default: bool
  version_state: str
  item_seq: int | None = None
  datatype: str
  tl: str | None = None
  usl: Decimal | None = None
  ucl: Decimal | None = None
  lcl: Decimal | None = None
  lsl: Decimal | None = None


class QaEdcParameterReferenceResponse(SQLModel):
  data: list[QaEdcParameterReference]
  count: int


class QaEdcParameterFilters(SQLModel):
  para_no: str = Field(default="", max_length=255)
  parameter: str = Field(default="", max_length=255)
  datatypes: list[Literal["S", "N", "B"]] = Field(default_factory=lambda: ["S", "N", "B"])
  enable_flag: Literal["T", "F", "all"] = "all"
  no_datatypes: bool = False


# 將輸入視為包含搜尋的字面值，避免底線與百分號意外成為萬用字元。
def containsPattern(value: str) -> str:
  escaped = value.strip().replace("~", "~~").replace("%", "~%")
  return "%" + escaped.replace("_", "~_").replace("[", "~[") + "%"


# 依白名單條件建立參數化 SELECT，不接受外部 SQL 或欄位名稱。
def buildQuery(filters: QaEdcParameterFilters):
  clauses = ["DATATYPE IN :datatypes"]
  params: dict[str, object] = {"datatypes": filters.datatypes, "row_limit": ROW_LIMIT + 1}
  for column, value in [("PARA_NO", filters.para_no), ("PARAMETER", filters.parameter)]:
    if value.strip():
      clauses.append(f"{column} LIKE :{column} ESCAPE '~'")
      params[column] = containsPattern(value)
  if filters.enable_flag != "all":
    clauses.append("ENABLE_FLAG = :enable_flag")
    params["enable_flag"] = filters.enable_flag
  sql = """SELECT TOP (:row_limit)
    EDC_PARA_SID AS edc_para_sid, PARA_NO AS para_no, PARAMETER AS parameter,
    DATATYPE AS datatype, UNIT AS unit, USL AS usl, UCL AS ucl, TL AS tl,
    LCL AS lcl, LSL AS lsl, ENABLE_FLAG AS enable_flag, MUST_INPUT AS must_input,
    COALESCE(R.group_count, 0) AS reference_count
    FROM dbo.FC_EDC_PARAMETER
    LEFT JOIN (
      SELECT D.EDC_PARA_SID AS ref_para_sid, COUNT(DISTINCT G.EDC_SID) AS group_count
      FROM dbo.FC_EDC_VER_PARAMETER AS D
      INNER JOIN dbo.FC_EDC_VER AS V ON V.EDC_VER_SID = D.EDC_VER_SID
      INNER JOIN dbo.FC_EDC AS G ON G.EDC_SID = V.EDC_SID
      WHERE V.VERSION = G.DEFAULT_VERSION
      GROUP BY D.EDC_PARA_SID
    ) AS R ON R.ref_para_sid = EDC_PARA_SID
    WHERE """ + " AND ".join(clauses) + " ORDER BY PARA_NO, EDC_PARA_SID"
  return text(sql).bindparams(bindparam("datatypes", expanding=True)), params


# 取得本次手動查詢結果，交由前端排序分頁；超限不回傳不完整資料。
@router.get("/", response_model=QaEdcParameterResponse)
def readQaEdcParameters(
  connection: MesConnectionDep,
  filters: Annotated[QaEdcParameterFilters, Query()],
) -> QaEdcParameterResponse:
  if filters.no_datatypes or not filters.datatypes:
    return QaEdcParameterResponse(data=[], count=0)
  statement, params = buildQuery(filters)
  try:
    rows = connection.execute(statement, params).mappings().all()
  except SQLAlchemyError:
    raise HTTPException(status_code=503, detail="MES 查詢失敗，請稍後重試。") from None
  if len(rows) > ROW_LIMIT:
    raise HTTPException(status_code=422, detail="查詢結果超過 10000 筆，請縮小查詢條件。")
  data = [QaEdcParameterListRow.model_validate(dict(row)) for row in rows]
  return QaEdcParameterResponse(data=data, count=len(data))


# 點擊放大鏡時才依主鍵讀取白名單明細，不提供儲存、刪除或啟停操作。
@router.get("/{parameter_id}", response_model=QaEdcParameterDetail)
def readQaEdcParameterDetail(
  connection: MesConnectionDep,
  parameter_id: Annotated[str, Path(min_length=1, max_length=255)],
) -> QaEdcParameterDetail:
  statement = text("""SELECT
    EDC_PARA_SID AS edc_para_sid, PARA_NO AS para_no, PARAMETER AS parameter,
    DATATYPE AS datatype, UNIT AS unit, USL AS usl, UCL AS ucl, TL AS tl,
    LCL AS lcl, LSL AS lsl, ENABLE_FLAG AS enable_flag, MUST_INPUT AS must_input,
    DB_TABLE AS db_table, DB_COLUMN_NAME AS db_column_name, DESCRIPTION AS description
    FROM dbo.FC_EDC_PARAMETER WHERE EDC_PARA_SID = :parameter_id""")
  try:
    row = connection.execute(statement, {"parameter_id": parameter_id}).mappings().first()
  except SQLAlchemyError:
    raise HTTPException(status_code=503, detail="MES 明細查詢失敗，請稍後重試。") from None
  if row is None:
    raise HTTPException(status_code=404, detail="找不到此工程參數。")
  return QaEdcParameterDetail.model_validate(dict(row))


# 依參數主鍵查詢引用它的群組版本，版本號取版本表，群組遺失的明細僅在含歷史版本時出現。
def buildReferenceQuery(include_history: bool):
  default_clause = "" if include_history else " AND V.VERSION = G.DEFAULT_VERSION"
  return text("""SELECT TOP (:row_limit)
    D.EDC_VER_PARA_SID AS edc_ver_para_sid,
    COALESCE(G.EDC_NO, V.EDC_NO) AS edc_no, COALESCE(G.EDC_NAME, V.EDC_NAME) AS edc_name,
    V.VERSION AS version,
    CASE WHEN V.VERSION = G.DEFAULT_VERSION THEN 1 ELSE 0 END AS is_default,
    V.VERSION_STATE AS version_state, D.ITEM_SEQ AS item_seq, D.DATATYPE AS datatype,
    D.TL AS tl, D.USL AS usl, D.UCL AS ucl, D.LCL AS lcl, D.LSL AS lsl
    FROM dbo.FC_EDC_VER_PARAMETER AS D
    INNER JOIN dbo.FC_EDC_VER AS V ON V.EDC_VER_SID = D.EDC_VER_SID
    LEFT JOIN dbo.FC_EDC AS G ON G.EDC_SID = V.EDC_SID
    WHERE D.EDC_PARA_SID = :parameter_id""" + default_clause + """
    ORDER BY edc_no, V.VERSION DESC, D.ITEM_SEQ, D.EDC_VER_PARA_SID""")


# 使用者要求查看引用時才讀取，超限明確拒絕而不截斷。
@router.get("/{parameter_id}/references", response_model=QaEdcParameterReferenceResponse)
def readQaEdcParameterReferences(
  connection: MesConnectionDep,
  parameter_id: Annotated[str, Path(min_length=1, max_length=255)],
  include_history: bool = False,
) -> QaEdcParameterReferenceResponse:
  params = {"parameter_id": parameter_id, "row_limit": ROW_LIMIT + 1}
  try:
    rows = connection.execute(buildReferenceQuery(include_history), params).mappings().all()
  except SQLAlchemyError:
    raise HTTPException(status_code=503, detail="MES 引用查詢失敗，請稍後重試。") from None
  if len(rows) > ROW_LIMIT:
    raise HTTPException(status_code=422, detail="引用結果超過 10000 筆，無法完整顯示。")
  data = [QaEdcParameterReference.model_validate(dict(row)) for row in rows]
  return QaEdcParameterReferenceResponse(data=data, count=len(data))
