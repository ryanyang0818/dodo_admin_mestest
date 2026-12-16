"""品保檢驗單判定查詢，正式 MES 僅讀取已審核單據。"""
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import bindparam, text
from sqlmodel import Field, SQLModel

from app.api.deps import require_menu
from app.core.mes_db import MesConnectionDep

MENU_KEY = "qa.inspection_query"
router = APIRouter(
  prefix="/page/qa/inspection_query/report",
  tags=["page-qa-inspection-query"],
  dependencies=[Depends(require_menu(MENU_KEY))],
)
TAIPEI = timezone(timedelta(hours=8))
VERDICTS = {"T": "合格", "F": "不合格", "pending": "待判定", "R": "判定退回"}
Status = Literal["T", "F", "pending", "R"]


class QaInspectionFilters(SQLModel):
  partno: str = Field(default="", max_length=1000)
  lot: str = Field(default="", max_length=1000)
  part_exact: bool = False
  lot_exact: bool = False
  statuses: list[Status] = Field(default_factory=lambda: list(VERDICTS), min_length=1, max_length=4)
  wo: str = Field(default="", max_length=255)
  inspection_code: str = Field(default="", max_length=255)
  inspector: str = Field(default="", max_length=255)
  created_from: date | None = None
  created_to: date | None = None
  reviewed_from: date | None = None
  reviewed_to: date | None = None
  judged_from: date | None = None
  judged_to: date | None = None


class QaInspector(SQLModel):
  account: str
  name: str | None


class QaSheetRef(SQLModel):
  link_id: str
  qc_no: str


class QaInspectionRow(SQLModel):
  inspection: str
  insp_no: str
  insp_name: str
  lot: str
  partno: str
  wo: str
  sheet_count: int
  verdict: str
  inv_desc: str
  inspector: str
  inspection_date: datetime | None
  sheets: list[QaSheetRef]


class QaInspectionReport(SQLModel):
  data: list[QaInspectionRow]


class QaMeasurement(SQLModel):
  datatype: str | None
  item_seq: int | None
  item_no: str | None
  item_name: str | None
  qc_seq: int | None
  qc_data: str | None


class QaSheetDetail(SQLModel):
  route: str | None
  route_version: str | None
  quantity: str | None
  reviewer: str
  judge: str
  review_desc: str | None
  description: str | None
  inspection_date: datetime | None
  qc_no: str
  inspector: str
  created: datetime | None
  reviewed: datetime | None
  judged: datetime | None
  verdict: str
  inv_desc: str | None
  wo: str | None
  lots: list[str]
  measurements: list[QaMeasurement]


BASE = """
FROM dbo.ZZ_IPQC_LOT_RECORD r
JOIN dbo.WP_IPQC_LOT a ON a.SID=r.IPQC_LOT_SID
JOIN dbo.WP_IPQC q ON q.QC_NO=a.QC_NO
JOIN dbo.WP_LOT l ON l.LOT_SID=a.LOT_SID
JOIN dbo.QC_INSP i ON i.INSP_SID=q.INSP_SID
OUTER APPLY (SELECT MAX(u.USER_NAME) AS name FROM dbo.AD_USER u
             WHERE u.ACCOUNT_NO=q.CREATE_USER) person
WHERE r.REVIEW_STATUS='T'"""
COLUMNS = """
  a.SID AS link_id, q.QC_NO AS qc_no, l.WO AS wo,
  CONCAT_WS(N' ', q.CREATE_USER, person.name) AS inspector,
  COALESCE(r.INV_STATUS, N'pending') AS verdict, r.INV_DESC AS inv_desc,
  q.CREATE_DATE AS created, r.REVIEW_DATE AS reviewed, r.INV_DATE AS judged"""


# 以檢驗單上存在的帳號為準，保留無對應姓名的歷史帳號。
@router.get("/inspectors")
def readInspectors(connection: MesConnectionDep) -> list[QaInspector]:
  rows = connection.execute(text("""
    SELECT s.account, MAX(u.USER_NAME) AS name
    FROM (SELECT DISTINCT CREATE_USER AS account FROM dbo.WP_IPQC
          WHERE CREATE_USER <> N'') s
    LEFT JOIN dbo.AD_USER u ON u.ACCOUNT_NO=s.account
    GROUP BY s.account ORDER BY s.account"""))
  return [QaInspector(**row) for row in rows.mappings()]


# 欄名固定，條件值只用繫結參數。CHARINDEX 讓 %、_、[ 也按字面搜尋。
def report_query(filters: QaInspectionFilters):
  sql = """SELECT TOP (50001) i.INSP_SID AS insp_sid, i.INSP_NO AS insp_no,
    i.INSP_NAME AS insp_name, l.LOT AS lot, l.PARTNO AS partno,
    q.UPDATE_DATE AS inspection_date, """ + COLUMNS + BASE
  params: dict[str, object] = {"statuses": filters.statuses}
  sql += " AND COALESCE(r.INV_STATUS, N'pending') IN :statuses"
  wo = filters.wo.strip()
  if wo:
    if "," in wo or "，" in wo:
      raise HTTPException(422, "工單一次只能輸入一個關鍵字，請勿使用逗號分隔。")
    sql += " AND CHARINDEX(:wo, l.WO)>0"
    params["wo"] = wo
  code = filters.inspection_code.strip()
  if code:
    sql += " AND (CHARINDEX(:inspection_code, q.QC_NO)>0 OR CHARINDEX(:inspection_code, i.INSP_NO)>0)"
    params["inspection_code"] = code
  if filters.inspector:
    sql += " AND q.CREATE_USER=:inspector"
    params["inspector"] = filters.inspector
  for key, column, raw, exact in (
    ("part", "l.PARTNO", filters.partno, filters.part_exact),
    ("lot", "l.LOT", filters.lot, filters.lot_exact),
  ):
    values = dict.fromkeys(v.strip() for v in raw.replace("，", ",").split(",") if v.strip())
    if len(values) > 100 or (raw.strip() and not values):
      raise HTTPException(422, "料號、批號每欄請輸入 1 至 100 個有效值。")
    terms = []
    for index, value in enumerate(values):
      name = f"{key}{index}"
      params[name] = value
      terms.append(f"{column}=:{name}" if exact else f"CHARINDEX(:{name}, {column})>0")
    if terms:
      sql += " AND (" + " OR ".join(terms) + ")"
  for key, column, label in (
    ("created", "q.CREATE_DATE", "起單"),
    ("reviewed", "r.REVIEW_DATE", "審核"),
    ("judged", "r.INV_DATE", "判定"),
  ):
    start = getattr(filters, key + "_from")
    end = getattr(filters, key + "_to")
    if start and end and start > end:
      raise HTTPException(422, f"{label}起日不可晚於迄日。")
    if start:
      sql += f" AND {column}>=:{key}_from"
      params[key + "_from"] = datetime.combine(start, time.min)
    # 按 MES 當地日曆取隔日零時，涵蓋迄日最後一秒的小數部分。
    if end == date.max:
      sql += f" AND {column} IS NOT NULL"
    elif end:
      sql += f" AND {column}<:{key}_until"
      params[key + "_until"] = datetime.combine(end + timedelta(days=1), time.min)
  sql += " ORDER BY q.UPDATE_DATE DESC, q.QC_NO DESC, a.SID"
  return text(sql).bindparams(bindparam("statuses", expanding=True)), params


# 分組內的不同工單及判定說明依出現順序呈現。
def distinct_text(rows, key: str) -> str:
  return "、".join(dict.fromkeys(row[key] for row in rows if row[key]))


# 最新檢驗日期代表該組，同一單號只計一次，索引供明細切換。
@router.get("/")
def readQaInspections(
  connection: MesConnectionDep, filters: Annotated[QaInspectionFilters, Query()],
) -> QaInspectionReport:
  statement, params = report_query(filters)
  groups = {}
  for index, row in enumerate(connection.execute(statement, params).mappings()):
    if index >= 50000:
      raise HTTPException(422, "符合的單據關聯超過 50000 筆，請縮小查詢條件。")
    key = (row.insp_sid, row.lot, row.partno)
    groups.setdefault(key, []).append(row)
    if len(groups) > 10000:
      raise HTTPException(422, "查詢結果超過 10000 筆，請縮小查詢條件。")
  data = []
  for rows in groups.values():
    head = rows[0]
    sheets = {}
    for row in rows:
      sheets.setdefault(row.qc_no, row)
    counts = Counter(sheet.verdict for sheet in sheets.values())
    data.append(QaInspectionRow(
      inspection=head.insp_name or "", insp_name=head.insp_name or "",
      insp_no=head.insp_no or "", lot=head.lot, partno=head.partno or "",
      wo=distinct_text(rows, "wo"), sheet_count=len(sheets),
      verdict="、".join(f"{label}({counts[k]})" for k, label in VERDICTS.items() if counts[k]),
      inv_desc=distinct_text(rows, "inv_desc"), inspector=head.inspector,
      inspection_date=head.inspection_date.replace(tzinfo=TAIPEI) if head.inspection_date else None,
      sheets=[QaSheetRef(link_id=s.link_id, qc_no=s.qc_no) for s in sheets.values()],
    ))
  return QaInspectionReport(data=data)


# 批次查詢列表中實際符合條件的單據，保留傳入順序，不擴展到同批其他表單。
@router.get("/details")
def readSheetDetails(
  connection: MesConnectionDep,
  link_ids: Annotated[list[str], Query(min_length=1, max_length=25)],
) -> list[QaSheetDetail]:
  if any(not key or len(key) > 255 for key in link_ids):
    raise HTTPException(422, "檢驗單關聯代碼格式錯誤。")
  sql = """SELECT l.ROUTE AS route, CONVERT(nvarchar(50),l.ROUTE_VERSION) AS route_version,
    CONVERT(nvarchar(64),l.QUANTITY) AS quantity, q.UPDATE_DATE AS inspection_date,
    q.DESCRIPTION AS description, r.REVIEW_DESC AS review_desc,
    CONCAT_WS(N' ',r.REVIEW_USER,(SELECT MAX(USER_NAME) FROM dbo.AD_USER WHERE ACCOUNT_NO=r.REVIEW_USER)) AS reviewer,
    CONCAT_WS(N' ',r.INV_USER,(SELECT MAX(USER_NAME) FROM dbo.AD_USER WHERE ACCOUNT_NO=r.INV_USER)) AS judge,
    """ + COLUMNS + BASE + " AND a.SID IN :ids"
  records = connection.execute(text(sql).bindparams(bindparam("ids", expanding=True)),
                               {"ids": link_ids}).mappings()
  heads = {row.link_id: row for row in records}
  if any(key not in heads for key in link_ids):
    raise HTTPException(404, "部分檢驗單已不存在或尚未審核，請重新查詢。")
  params = {"qcs": list({row.qc_no for row in heads.values()})}
  lots = defaultdict(list)
  for qc, lot in connection.execute(text("""
    SELECT DISTINCT a.QC_NO, l.LOT FROM dbo.WP_IPQC_LOT a JOIN dbo.WP_LOT l ON l.LOT_SID=a.LOT_SID
    WHERE a.QC_NO IN :qcs ORDER BY a.QC_NO,l.LOT""").bindparams(bindparam("qcs", expanding=True)), params):
    lots[qc].append(lot)
  # 用當張檢驗單保存的版本找順序，保留缺少版本設定或量測值的項目。
  values = connection.execute(text("""
    SELECT TOP (10001) item.ACTION_LINK_SID AS qc_no,
           item.ITEM_NO AS item_no, item.ITEM AS item_name, item.DATATYPE AS datatype,
           seq.item_seq, raw.QC_SEQ AS qc_seq, raw.QC_DATA AS qc_data
    FROM dbo.WP_IPQC_CHECKITEM item
    LEFT JOIN dbo.WP_IPQC_CHECKITEM_RAW raw ON raw.ACTION_LINK_SID=item.WP_IPQC_CHECKITEM_SID
    OUTER APPLY (SELECT MIN(p.ITEM_SEQ) AS item_seq FROM dbo.FC_EDC_VER_PARAMETER p
                 WHERE p.EDC_VER_SID=item.EDC_VER_SID AND p.PARA_NO=item.ITEM_NO) seq
    WHERE item.ACTION_LINK_SID IN :qcs
    ORDER BY seq.item_seq, item.ITEM_NO, item.WP_IPQC_CHECKITEM_SID, raw.QC_SEQ, raw.CREATE_DATE
    """).bindparams(bindparam("qcs", expanding=True)), params).mappings()
  measurements = defaultdict(list)
  for index, row in enumerate(values):
    if index >= 10000:
      raise HTTPException(422, "量測項目超過 10000 筆，請縮小查詢範圍。")
    measurements[row.qc_no].append(QaMeasurement(**row))
  result = []
  for key in dict.fromkeys(link_ids):
    head = heads[key]
    times = {name: head[name].replace(tzinfo=TAIPEI) if head[name] else None
             for name in ("created", "reviewed", "judged", "inspection_date")}
    result.append(QaSheetDetail(
      qc_no=head.qc_no, inspector=head.inspector, wo=head.wo, lots=lots[head.qc_no],
      verdict=VERDICTS.get(head.verdict, head.verdict), inv_desc=head.inv_desc,
      measurements=measurements[head.qc_no], route=head.route, route_version=head.route_version,
      quantity=head.quantity, reviewer=head.reviewer, judge=head.judge,
      review_desc=head.review_desc, description=head.description, **times,
    ))
  return result


# 保留既有單筆查詢介面。
@router.get("/detail")
def readSheetDetail(connection: MesConnectionDep, link_id: Annotated[str, Query(min_length=1, max_length=255)]) -> QaSheetDetail:
  return readSheetDetails(connection, [link_id])[0]
