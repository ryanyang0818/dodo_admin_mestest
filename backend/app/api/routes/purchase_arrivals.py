"""TIPTOP 採購明細，依原始到廠日期查詢。"""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.engine import Connection
from sqlalchemy.exc import SQLAlchemyError

from app.api.deps import menu_key_to_path, require_menu
from app.api.routes.database_tt_dictionary import wrapOpenQuery
from app.core.tt_db import TtConnectionDep

MENU_KEY = "purchase.arrival-calendar"
router = APIRouter(
    prefix=f"/page/{menu_key_to_path(MENU_KEY)}",
    dependencies=[Depends(require_menu(MENU_KEY))],
    tags=["purchase-arrivals"],
)


public_router = APIRouter(prefix="/public", tags=["public-purchase-arrivals"])


class PublicArrival(BaseModel):
    po: str
    line_no: int
    arrival: date
    item: str | None
    item_name: str | None
    slip_name: str | None


def _read(connection: Connection, sql: str):
    try:
        rows = connection.exec_driver_sql(wrapOpenQuery(sql)).mappings().all()
    except SQLAlchemyError:
        raise HTTPException(503, "ERP 查詢失敗，請稍後重試") from None
    return [{key.lower(): value for key, value in row.items()} for row in rows]


@public_router.get("/purchase-arrivals", response_model=list[PublicArrival])
@router.get("/report")
def read_arrivals(
    start: date,
    end: date,
    connection: TtConnectionDep,
    received_zero: bool = False,
    delivery_zero: bool = False,
):
    if start > end:
        raise HTTPException(422, "起日不可晚於迄日")
    # OPENQUERY 無法傳入繫結變數，只插入已驗證日期與固定條件。
    rows = _read(
        connection,
        f"""
        SELECT d.pmn01 AS po, d.pmn02 AS line_no, d.pmn04 AS item,
               s.smydesc AS slip_name,
               NVL(TRIM(i.ima02), d.pmn041) AS item_name,
               TO_CHAR(d.pmn34, 'YYYY-MM-DD') AS arrival
        FROM MWF.pmn_file d
        JOIN MWF.pmm_file h ON h.pmm01 = d.pmn01
        LEFT JOIN MWF.ima_file i ON i.ima01 = d.pmn04
        LEFT JOIN MWF.smy_file s
          ON s.smyslip = SUBSTR(d.pmn01, 1, INSTR(d.pmn01 || '-', '-') - 1)
        WHERE d.pmn34 >= DATE '{start.isoformat()}'
          AND d.pmn34 < DATE '{end.isoformat()}' + 1
          AND (h.pmm18 IS NULL OR h.pmm18 <> 'X')
          {"AND NVL(d.pmn53, 0) = 0" if received_zero else ""}
          {"AND NVL(d.pmn50, 0) = 0" if delivery_zero else ""}
          AND ROWNUM <= 5001
        ORDER BY d.pmn34, d.pmn01, d.pmn02
    """,
    )
    if len(rows) > 5000:
        raise HTTPException(422, "超過 5,000 筆採購明細，請縮短查詢區間")
    return rows


@router.get("/detail")
def read_purchase_detail(
    connection: TtConnectionDep,
    po: Annotated[str, Query(max_length=50, pattern=r"^[A-Za-z0-9._-]+$")],
):
    """依單號讀取整張 apmt540，項次不受月曆日期範圍限制。"""
    # OPENQUERY 的單號由上方白名單限制。價格條件採採購專用 PNZ。
    headers = _read(
        connection,
        f"""
        SELECT h.pmm01, h.pmm02, h.pmm03, h.pmm04, h.pmm05, h.pmm909,
               h.pmm09, v.pmc03 AS vendor_name, h.pmm10, h.pmm11,
               h.pmm12, buyer.gen02 AS buyer_name, h.pmm13, dept.gem02 AS dept_name,
               h.pmm14, recv.gem02 AS receiving_name, h.pmm15, signer.gen02 AS signer_name,
               h.pmm16, ship.ged02 AS shipping_name, h.pmm17, agent.pmc03 AS agent_name,
               h.pmm18, h.pmm20, pay.pma02 AS payment_name, h.pmm21, tax.gec07,
               h.pmm22, h.pmm25, h.pmm26, h.pmm27, h.pmm40, h.pmm40t,
               h.pmm41, price.pnz02 AS price_name, h.pmm42, h.pmm43, h.pmm44,
               h.pmm45, h.pmm905, h.pmm99, h.pmmmksg, h.pmmacti,
               h.pmmcrat, h.pmmoriu, h.pmmorig, h.pmmdate, h.pmmmodu,
               h.pmmcond, h.pmmconu,
               h.pmmud01, h.pmmud02, h.pmmud03, h.pmmud04, h.pmmud05,
               h.pmmud06, h.pmmud07, h.pmmud08, h.pmmud09, h.pmmud10,
               h.pmmud11, h.pmmud12, h.pmmud13, h.pmmud14, h.pmmud15
        FROM MWF.pmm_file h
        LEFT JOIN MWF.pmc_file v ON v.pmc01 = h.pmm09
        LEFT JOIN MWF.gen_file buyer ON buyer.gen01 = h.pmm12
        LEFT JOIN MWF.gem_file dept ON dept.gem01 = h.pmm13
        LEFT JOIN MWF.gem_file recv ON recv.gem01 = h.pmm14
        LEFT JOIN MWF.gen_file signer ON signer.gen01 = h.pmm15
        LEFT JOIN MWF.ged_file ship ON ship.ged01 = h.pmm16
        LEFT JOIN MWF.pmc_file agent ON agent.pmc01 = h.pmm17
        LEFT JOIN MWF.pma_file pay ON pay.pma01 = h.pmm20
        LEFT JOIN MWF.gec_file tax ON tax.gec01 = h.pmm21
        LEFT JOIN MWF.pnz_file price ON price.pnz01 = h.pmm41
        WHERE h.pmm01 = '{po}' AND (h.pmm18 IS NULL OR h.pmm18 <> 'X')
    """,
    )
    if not headers:
        raise HTTPException(404, "採購單不存在或已作廢，請重新查詢月曆")

    lines = _read(
        connection,
        f"""
        SELECT d.pmn02, d.pmn24, d.pmn25, d.pmn65, d.pmn41, d.pmn42, d.pmn16,
               d.pmn04, NVL(TRIM(d.pmn041), i.ima02) AS pmn041, i.ima021,
               d.pmn20, d.pmn07, d.pmn31, d.pmn31t, d.pmn88, d.pmn88t,
               d.pmn33, d.pmn34, d.pmn35, d.pmn36, d.pmn37,
               d.pmn50, d.pmn51, d.pmn53, d.pmn55, d.pmnud01
        FROM MWF.pmn_file d
        LEFT JOIN MWF.ima_file i ON i.ima01 = d.pmn04
        WHERE d.pmn01 = '{po}'
        ORDER BY d.pmn02
    """,
    )
    return {"header": headers[0], "lines": lines}
