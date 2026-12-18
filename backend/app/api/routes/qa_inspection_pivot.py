"""品保檢驗單判定樞紐：回傳單據層級的唯讀明細，彙總在前端進行。"""
from datetime import date, datetime, time, timedelta, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import bindparam, text
from sqlmodel import Field, SQLModel

from app.api.deps import require_menu
from app.api.routes.qa_inspection_query import VERDICTS
from app.core.mes_db import MesConnectionDep

MENU_KEY = "qa.inspection_pivot"
router = APIRouter(
  prefix="/page/qa/inspection_pivot/report",
  tags=["page-qa-inspection-pivot"],
  dependencies=[Depends(require_menu(MENU_KEY))],
)
TAIPEI = timezone(timedelta(hours=8))
LIMIT = 50000
Status = Literal["T", "F", "pending", "R"]
# 日期基準只對應固定欄名，不接受任意字串。
BASIS_COLUMNS = {"created": "q.CREATE_DATE", "reviewed": "r.REVIEW_DATE", "judged": "r.INV_DATE"}


class QaPivotFilters(SQLModel):
  basis: Literal["created", "reviewed", "judged"] = "created"
  date_from: date | None = None
  date_to: date | None = None
  statuses: list[Status] = Field(default_factory=lambda: list(VERDICTS), min_length=1, max_length=4)


class QaPivotRow(SQLModel):
  qc_no: str
  insp_no: str
  insp_name: str
  partno: str
  inspector: str
  reviewer: str
  judge: str
  verdict: str
  created: datetime | None
  reviewed: datetime | None
  judged: datetime | None
  inspection_date: datetime | None


# 每張檢驗單×料號一列；同單多批同料號只留一列，前端以單號去重計數。
SQL = """SELECT DISTINCT TOP ({limit}) q.QC_NO AS qc_no, i.INSP_NO AS insp_no, i.INSP_NAME AS insp_name,
  l.PARTNO AS partno,
  CONCAT_WS(N' ', q.CREATE_USER, p1.name) AS inspector,
  CONCAT_WS(N' ', r.REVIEW_USER, p2.name) AS reviewer,
  CONCAT_WS(N' ', r.INV_USER, p3.name) AS judge,
  COALESCE(r.INV_STATUS, N'pending') AS verdict,
  q.CREATE_DATE AS created, r.REVIEW_DATE AS reviewed, r.INV_DATE AS judged,
  q.UPDATE_DATE AS inspection_date
FROM dbo.ZZ_IPQC_LOT_RECORD r
JOIN dbo.WP_IPQC_LOT a ON a.SID=r.IPQC_LOT_SID
JOIN dbo.WP_IPQC q ON q.QC_NO=a.QC_NO
JOIN dbo.WP_LOT l ON l.LOT_SID=a.LOT_SID
JOIN dbo.QC_INSP i ON i.INSP_SID=q.INSP_SID
OUTER APPLY (SELECT MAX(u.USER_NAME) AS name FROM dbo.AD_USER u WHERE u.ACCOUNT_NO=q.CREATE_USER) p1
OUTER APPLY (SELECT MAX(u.USER_NAME) AS name FROM dbo.AD_USER u WHERE u.ACCOUNT_NO=r.REVIEW_USER) p2
OUTER APPLY (SELECT MAX(u.USER_NAME) AS name FROM dbo.AD_USER u WHERE u.ACCOUNT_NO=r.INV_USER) p3
WHERE r.REVIEW_STATUS='T' AND COALESCE(r.INV_STATUS, N'pending') IN :statuses"""


def pivot_query(filters: QaPivotFilters):
  if filters.date_from and filters.date_to and filters.date_from > filters.date_to:
    raise HTTPException(422, "起日不可晚於迄日。")
  column = BASIS_COLUMNS[filters.basis]
  sql = SQL.format(limit=LIMIT + 1)
  params: dict[str, object] = {"statuses": filters.statuses}
  if filters.date_from:
    sql += f" AND {column}>=:date_from"
    params["date_from"] = datetime.combine(filters.date_from, time.min)
  # 迄日取隔日零時，涵蓋最後一秒的小數部分。
  if filters.date_to:
    sql += f" AND {column}<:date_until"
    params["date_until"] = datetime.combine(filters.date_to + timedelta(days=1), time.min)
  return text(sql).bindparams(bindparam("statuses", expanding=True)), params


def taipei(value: datetime | None):
  return value.replace(tzinfo=TAIPEI) if value else None


@router.get("/")
def readQaInspectionPivot(
  connection: MesConnectionDep, filters: Annotated[QaPivotFilters, Query()],
) -> list[QaPivotRow]:
  statement, params = pivot_query(filters)
  result = []
  for index, row in enumerate(connection.execute(statement, params).mappings()):
    if index >= LIMIT:
      raise HTTPException(422, f"符合的檢驗單超過 {LIMIT} 筆，請縮小日期範圍。")
    result.append(QaPivotRow(
      qc_no=row.qc_no, insp_no=row.insp_no or "", insp_name=row.insp_name or "",
      partno=row.partno or "", inspector=row.inspector, reviewer=row.reviewer,
      judge=row.judge, verdict=row.verdict, created=taipei(row.created),
      reviewed=taipei(row.reviewed), judged=taipei(row.judged),
      inspection_date=taipei(row.inspection_date),
    ))
  return result
