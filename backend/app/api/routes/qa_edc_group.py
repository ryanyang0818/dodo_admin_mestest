"""工程參數群組唯讀查詢，固定驗證 MES 正式機身分。"""
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from sqlalchemy import bindparam, text
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import Field, SQLModel

from app.api.deps import require_menu
from app.api.routes.qa_edc_parameter import containsPattern
from app.core.mes_db import MesConnectionDep

MENU_KEY = "qa.edc_group"
ROW_LIMIT = 10000
router = APIRouter(
  prefix="/page/qa/edc_group/report",
  tags=["page-qa-edc-group"],
  dependencies=[Depends(require_menu(MENU_KEY))],
)


class QaEdcGroupRow(SQLModel):
  edc_sid: str
  edc_no: str
  edc_name: str
  default_version: Decimal | None
  max_version: Decimal
  version_state: str | None
  parameter_count: int
  version_description: str | None


class QaEdcGroupResponse(SQLModel):
  data: list[QaEdcGroupRow]
  count: int


class QaEdcGroupVersion(SQLModel):
  edc_ver_sid: str
  version: Decimal
  version_state: str
  is_default: bool
  description: str | None


class QaEdcGroupVersions(SQLModel):
  edc_no: str
  edc_name: str
  data: list[QaEdcGroupVersion]


class QaEdcGroupItem(SQLModel):
  edc_ver_para_sid: str
  item_seq: Decimal | None
  para_no: str
  parameter: str
  datatype: str
  must_input: str | None
  tl: str | None
  usl: Decimal | None
  ucl: Decimal | None
  lcl: Decimal | None
  lsl: Decimal | None


class QaEdcGroupItems(SQLModel):
  data: list[QaEdcGroupItem]
  count: int


class QaEdcGroupFilters(SQLModel):
  edc_no: str = Field(default="", max_length=255)
  edc_name: str = Field(default="", max_length=255)
  edc_types: list[Literal["EDC", "IPQC", "PQC", "IQC"]] = Field(
    default_factory=lambda: ["EDC", "IPQC", "PQC", "IQC"]
  )
  no_types: bool = False
  parameters: str = Field(default="", max_length=25600)


# 每次查詢確認實際連線身分，不以設定名稱推斷正式機或回退到測試區。
def verifyProduction(connection) -> None:
  row = connection.execute(text("SELECT @@SERVERNAME AS server_name, DB_NAME() AS database_name")).mappings().one()
  if (str(row["server_name"]).upper(), row["database_name"]) != ("MWF-YM-MES", "MWF_GTIMES5"):
    raise HTTPException(status_code=503, detail="資料來源不是指定的 MES 正式機，已停止查詢。")


# 逗號分隔編號去空白與去重；每個字串均作參數化精準比對。
def parseParameters(raw: str) -> list[str]:
  values = list(dict.fromkeys(value.strip() for value in raw.replace("，", ",").split(",") if value.strip()))
  if len(values) > 100 or any(len(value) > 255 for value in values):
    raise HTTPException(status_code=422, detail="最多查詢 100 個工程參數編號，每個編號最多 255 字。")
  return values


# 以獨立 EXISTS 實作全部包含，並先聚合明細避免群組列相乘。
def buildGroupQuery(filters: QaEdcGroupFilters):
  clauses = ["G.EDC_TYPE IN :edc_types"]
  params: dict[str, object] = {"edc_types": filters.edc_types, "row_limit": ROW_LIMIT + 1}
  for column, value in [("EDC_NO", filters.edc_no), ("EDC_NAME", filters.edc_name)]:
    if value.strip():
      clauses.append(f"G.{column} LIKE :{column} ESCAPE '~'")
      params[column] = containsPattern(value)
  for index, value in enumerate(parseParameters(filters.parameters)):
    key = f"parameter_{index}"
    clauses.append(f"""EXISTS (
      SELECT 1 FROM dbo.FC_EDC_VER_PARAMETER D
      INNER JOIN dbo.FC_EDC_PARAMETER P ON P.EDC_PARA_SID = D.EDC_PARA_SID
      WHERE D.EDC_VER_SID = V.EDC_VER_SID AND D.PARA_NO = :{key}
    )""")
    params[key] = value
  sql = """SELECT TOP (:row_limit)
    G.EDC_SID AS edc_sid, G.EDC_NO AS edc_no, G.EDC_NAME AS edc_name,
    G.DEFAULT_VERSION AS default_version, G.MAX_VERSION AS max_version,
    V.VERSION_STATE AS version_state, COALESCE(C.item_count, 0) AS parameter_count,
    G.VERSION_DESCRIPTION AS version_description
    FROM dbo.FC_EDC G
    LEFT JOIN dbo.FC_EDC_VER V ON V.EDC_SID = G.EDC_SID AND V.VERSION = G.DEFAULT_VERSION
    LEFT JOIN (
      SELECT D.EDC_VER_SID, COUNT(*) AS item_count
      FROM dbo.FC_EDC_VER_PARAMETER D
      INNER JOIN dbo.FC_EDC_PARAMETER P ON P.EDC_PARA_SID = D.EDC_PARA_SID
      GROUP BY D.EDC_VER_SID
    ) C ON C.EDC_VER_SID = V.EDC_VER_SID
    WHERE """ + " AND ".join(clauses) + " ORDER BY G.EDC_NO, G.EDC_SID"
  return text(sql).bindparams(bindparam("edc_types", expanding=True)), params


# 取得完整群組摘要；超限拒絕截斷，由前端處理分頁與排序。
@router.get("/", response_model=QaEdcGroupResponse)
def readQaEdcGroups(connection: MesConnectionDep, filters: Annotated[QaEdcGroupFilters, Query()]) -> QaEdcGroupResponse:
  statement, params = buildGroupQuery(filters)
  try:
    verifyProduction(connection)
    if filters.no_types or not filters.edc_types:
      return QaEdcGroupResponse(data=[], count=0)
    rows = connection.execute(statement, params).mappings().all()
  except SQLAlchemyError:
    raise HTTPException(status_code=503, detail="MES 群組查詢失敗，請稍後重試。") from None
  if len(rows) > ROW_LIMIT:
    raise HTTPException(status_code=422, detail="查詢結果超過 10000 筆，請縮小條件。")
  return QaEdcGroupResponse(data=[QaEdcGroupRow.model_validate(dict(row)) for row in rows], count=len(rows))


# 開啟明細才讀取所屬版本；只回傳群組名稱與版本白名單。
@router.get("/{group_id}/versions", response_model=QaEdcGroupVersions)
def readQaEdcGroupVersions(connection: MesConnectionDep, group_id: Annotated[str, Path(min_length=1, max_length=255)]) -> QaEdcGroupVersions:
  try:
    verifyProduction(connection)
    group = connection.execute(text("SELECT EDC_NO AS edc_no, EDC_NAME AS edc_name FROM dbo.FC_EDC WHERE EDC_SID=:group_id"), {"group_id": group_id}).mappings().first()
    if group is None:
      raise HTTPException(status_code=404, detail="找不到此工程參數群組。")
    rows = connection.execute(text("""SELECT TOP (:row_limit)
      V.EDC_VER_SID AS edc_ver_sid, V.VERSION AS version, V.VERSION_STATE AS version_state,
      CASE WHEN V.VERSION=G.DEFAULT_VERSION THEN 1 ELSE 0 END AS is_default,
      V.DESCRIPTION AS description
      FROM dbo.FC_EDC_VER V INNER JOIN dbo.FC_EDC G ON G.EDC_SID=V.EDC_SID
      WHERE G.EDC_SID=:group_id ORDER BY V.VERSION DESC, V.EDC_VER_SID"""), {"group_id": group_id, "row_limit": ROW_LIMIT + 1}).mappings().all()
  except SQLAlchemyError:
    raise HTTPException(status_code=503, detail="MES 版本查詢失敗，請稍後重試。") from None
  if len(rows) > ROW_LIMIT:
    raise HTTPException(status_code=422, detail="版本超過 10000 筆，無法完整顯示。")
  return QaEdcGroupVersions(**dict(group), data=[QaEdcGroupVersion.model_validate(dict(row)) for row in rows])


# 以群組及版本雙重約束取明細，排除無主檔項目但保留版本保存的名稱與規格。
@router.get("/{group_id}/versions/{version_id}/items", response_model=QaEdcGroupItems)
def readQaEdcGroupItems(connection: MesConnectionDep, group_id: Annotated[str, Path(min_length=1, max_length=255)], version_id: Annotated[str, Path(min_length=1, max_length=255)]) -> QaEdcGroupItems:
  params = {"group_id": group_id, "version_id": version_id, "row_limit": ROW_LIMIT + 1}
  try:
    verifyProduction(connection)
    version = connection.execute(text("SELECT 1 FROM dbo.FC_EDC_VER WHERE EDC_SID=:group_id AND EDC_VER_SID=:version_id"), params).first()
    if version is None:
      raise HTTPException(status_code=404, detail="找不到此群組的指定版本。")
    rows = connection.execute(text("""SELECT TOP (:row_limit)
      D.EDC_VER_PARA_SID AS edc_ver_para_sid, D.ITEM_SEQ AS item_seq,
      D.PARA_NO AS para_no, D.PARAMETER AS parameter, D.DATATYPE AS datatype,
      D.MUST_INPUT AS must_input, D.TL AS tl, D.USL AS usl, D.UCL AS ucl, D.LCL AS lcl, D.LSL AS lsl
      FROM dbo.FC_EDC_VER_PARAMETER D
      INNER JOIN dbo.FC_EDC_VER V ON V.EDC_VER_SID=D.EDC_VER_SID
      INNER JOIN dbo.FC_EDC_PARAMETER P ON P.EDC_PARA_SID=D.EDC_PARA_SID
      WHERE V.EDC_SID=:group_id AND V.EDC_VER_SID=:version_id
      ORDER BY D.ITEM_SEQ, D.EDC_VER_PARA_SID"""), params).mappings().all()
  except SQLAlchemyError:
    raise HTTPException(status_code=503, detail="MES 參數明細查詢失敗，請稍後重試。") from None
  if len(rows) > ROW_LIMIT:
    raise HTTPException(status_code=422, detail="參數明細超過 10000 筆，無法完整顯示。")
  return QaEdcGroupItems(data=[QaEdcGroupItem.model_validate(dict(row)) for row in rows], count=len(rows))
