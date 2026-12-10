"""工單追蹤清單；只保存工單編號，不保存查詢條件，不寫入 ERP，也不實際刪除資料。"""
import uuid
from datetime import datetime

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlmodel import Session, col, func, select

from app.api.deps import CurrentUser, SessionDep
from app.api.routes.erp_wo_readonly import (
    ORACLE_COLUMNS,
    SAFE_TEXT_PATTERN,
    ErpWoRow,
    TtConnectionDep,
    erpWoRowFromMapping,
    openQuery,
)
from app.models import (
    User,
    WoTrackingItem,
    WoTrackingList,
    get_datetime_utc,
)

router = APIRouter(prefix="/wo-tracking", tags=["wo-tracking"])


MAX_ORDERS = 10000
MAX_LISTS = 500
# OPENQUERY 字串上限 8000 字元，每頁筆數須讓 IN 清單維持在上限內
ROWS_PER_PAGE = 100


class TrackingRename(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)
    note: str | None = Field(default=None, max_length=1000)


class TrackingOrders(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    work_orders: list[str] = Field(min_length=1, max_length=MAX_ORDERS)

    @field_validator("work_orders")
    @classmethod
    def validate_orders(cls, values: list[str]) -> list[str]:
        if any(not v or len(v) > 50 or not SAFE_TEXT_PATTERN.fullmatch(v) for v in values):
            raise ValueError("invalid work order number")
        return list(dict.fromkeys(values))


class TrackingCreate(TrackingOrders, TrackingRename):
    pass


class TrackingStatus(BaseModel):
    model_config = ConfigDict(extra="forbid")
    ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    voided: bool


class TrackingSummary(BaseModel):
    id: uuid.UUID
    name: str
    note: str | None
    owner_name: str
    count: int
    created_at: datetime
    voided_at: datetime | None
    can_edit: bool


class TrackingDetail(TrackingSummary):
    work_orders: list[str]


class TrackingSaved(BaseModel):
    id: uuid.UUID
    name: str
    count: int
    created_at: datetime


@router.post("/", response_model=TrackingSaved, status_code=201)
def save_tracking_list(data: TrackingCreate, session: SessionDep, current_user: CurrentUser) -> TrackingSaved:
    record = WoTrackingList(name=data.name, note=data.note or None, owner_id=current_user.id)
    try:
        session.add(record)
        session.flush()
        # Bounded batches avoid SQL Server parameter limits; one transaction for the whole list.
        for offset in range(0, len(data.work_orders), 200):
            session.add_all([WoTrackingItem(list_id=record.id, wo=wo) for wo in data.work_orders[offset:offset + 200]])
            session.flush()
        result = TrackingSaved(id=record.id, name=record.name, count=len(data.work_orders), created_at=record.created_at)
        session.commit()
        return result
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503, "清單保存失敗，請稍後重試") from None


def _can_edit(record: WoTrackingList, user: User) -> bool:
    return user.is_superuser or record.owner_id == user.id


def _owner_name(owner: User) -> str:
    return owner.full_name or owner.account_no or owner.email


def _summary(record: WoTrackingList, owner: User, count: int, user: User) -> dict:
    return {
        "id": record.id,
        "name": record.name,
        "note": record.note,
        "owner_name": _owner_name(owner),
        "count": count,
        "created_at": record.created_at,
        "voided_at": record.voided_at,
        "can_edit": _can_edit(record, user),
    }


def _editable(session: Session, list_id: uuid.UUID, user: User) -> WoTrackingList:
    record = session.get(WoTrackingList, list_id)
    if not record:
        raise HTTPException(404, "找不到清單")
    if not _can_edit(record, user):
        raise HTTPException(403, "只有建立者或管理員可以修改清單")
    return record


def _require_active(record: WoTrackingList) -> None:
    if record.voided_at:
        raise HTTPException(409, "清單已作廢，請先恢復生效")


def _commit(session: Session) -> None:
    try:
        session.commit()
    except SQLAlchemyError:
        session.rollback()
        raise HTTPException(503, "清單更新失敗，請稍後重試") from None


@router.get("/", response_model=list[TrackingSummary])
def read_tracking_lists(
    session: SessionDep,
    current_user: CurrentUser,
    wo: str = Query(default="", max_length=50),
    name: str = Query(default="", max_length=100),
    mine: bool = False,
) -> list[dict]:
    wo, name = wo.strip(), name.strip()
    if wo and not SAFE_TEXT_PATTERN.fullmatch(wo):
        return []
    filters = []
    if mine:
        filters.append(col(WoTrackingList.owner_id) == current_user.id)
    if name:
        filters.append(col(WoTrackingList.name).contains(name, autoescape=True))
    if wo:
        matched = select(WoTrackingItem.list_id).where(
            col(WoTrackingItem.wo).contains(wo, autoescape=True),
            col(WoTrackingItem.removed_at).is_(None),
        )
        filters.append(col(WoTrackingList.id).in_(matched))
    rows = session.exec(
        select(WoTrackingList, User)
        .join(User, col(User.id) == col(WoTrackingList.owner_id))
        .where(*filters)
        .order_by(col(WoTrackingList.created_at).desc())
        .limit(MAX_LISTS)
    ).all()
    counts = dict(
        session.exec(
            select(WoTrackingItem.list_id, func.count())
            .where(
                col(WoTrackingItem.removed_at).is_(None),
                col(WoTrackingItem.list_id).in_(select(WoTrackingList.id).where(*filters)),
            )
            .group_by(col(WoTrackingItem.list_id))
        ).all()
    )
    return [_summary(record, owner, counts.get(record.id, 0), current_user) for record, owner in rows]


@router.get("/{list_id}", response_model=TrackingDetail)
def read_tracking_list(list_id: uuid.UUID, session: SessionDep, current_user: CurrentUser) -> dict:
    record = session.get(WoTrackingList, list_id)
    if not record:
        raise HTTPException(404, "找不到清單")
    owner = session.get(User, record.owner_id)
    orders = _active_orders(session, list_id)
    return {**_summary(record, owner, len(orders), current_user), "work_orders": orders}


def _active_orders(session: Session, list_id: uuid.UUID) -> list[str]:
    return list(
        session.exec(
            select(WoTrackingItem.wo)
            .where(WoTrackingItem.list_id == list_id, col(WoTrackingItem.removed_at).is_(None))
            .order_by(col(WoTrackingItem.wo))
        ).all()
    )


def _erp_query(orders: list[str]) -> str:
    # 工單號寫入前已通過白名單；這裡再過濾一次，因 OPENQUERY 無法使用 bind 參數。
    values = ", ".join(f"'{wo}'" for wo in orders if SAFE_TEXT_PATTERN.fullmatch(wo))
    columns = ", ".join(f"{column} AS {key}" for key, column in ORACLE_COLUMNS.items())
    return openQuery(
        f"SELECT {columns} FROM MWF.sfb_file "
        "LEFT JOIN MWF.smy_file smy ON smy.smyslip = SUBSTR(sfb01, 1, INSTR(sfb01, '-') - 1) "
        "LEFT JOIN MWF.ima_file i ON i.ima01 = sfb05 "
        f"WHERE sfb01 IN ({values})"
    )


@router.get("/{list_id}/rows", response_model=list[ErpWoRow])
def read_tracking_rows(
    list_id: uuid.UUID,
    session: SessionDep,
    current_user: CurrentUser,
    connection: TtConnectionDep,
    page: int = Query(default=1, ge=1),
) -> list[ErpWoRow]:
    """讀取清單內一頁工單的 ERP 資料（唯讀）；ERP 查無的工單只回編號。"""
    if not session.get(WoTrackingList, list_id):
        raise HTTPException(404, "找不到清單")
    start = (page - 1) * ROWS_PER_PAGE
    orders = _active_orders(session, list_id)[start : start + ROWS_PER_PAGE]
    if not orders:
        return []
    rows = connection.execute(text(_erp_query(orders))).mappings().all()
    found = {
        row.wo: row
        for row in (erpWoRowFromMapping({k.lower(): v for k, v in r.items()}) for r in rows)
    }
    return [found.get(wo) or ErpWoRow(wo=wo) for wo in orders]


@router.patch("/{list_id}", status_code=204)
def rename_tracking_list(
    list_id: uuid.UUID, data: TrackingRename, session: SessionDep, current_user: CurrentUser
) -> None:
    record = _editable(session, list_id, current_user)
    _require_active(record)
    record.name = data.name
    record.note = data.note or None
    session.add(record)
    _commit(session)


@router.post("/status", status_code=204)
def set_tracking_status(data: TrackingStatus, session: SessionDep, current_user: CurrentUser) -> None:
    # 先全部檢查權限，任一份不允許就整批不寫入。
    records = [_editable(session, list_id, current_user) for list_id in dict.fromkeys(data.ids)]
    for record in records:
        if bool(record.voided_at) == data.voided:
            continue
        record.voided_at = get_datetime_utc() if data.voided else None
        record.voided_by = current_user.id if data.voided else None
        session.add(record)
    _commit(session)


def _items(session: Session, list_id: uuid.UUID) -> dict[str, WoTrackingItem]:
    rows = session.exec(select(WoTrackingItem).where(WoTrackingItem.list_id == list_id)).all()
    return {item.wo: item for item in rows}


@router.post("/{list_id}/items", response_model=int)
def add_tracking_items(
    list_id: uuid.UUID, data: TrackingOrders, session: SessionDep, current_user: CurrentUser
) -> int:
    """加入工單，回傳實際新增張數；已移除的工單會恢復。"""
    _require_active(_editable(session, list_id, current_user))
    items = _items(session, list_id)
    new = [wo for wo in data.work_orders if wo not in items or items[wo].removed_at]
    if sum(not item.removed_at for item in items.values()) + len(new) > MAX_ORDERS:
        raise HTTPException(422, f"每份清單最多 {MAX_ORDERS} 張工單")
    for wo in new:
        item = items.get(wo) or WoTrackingItem(list_id=list_id, wo=wo)
        item.added_at = get_datetime_utc()
        item.removed_at = item.removed_by = None
        session.add(item)
    _commit(session)
    return len(new)


@router.post("/{list_id}/items/remove", response_model=int)
def remove_tracking_items(
    list_id: uuid.UUID, data: TrackingOrders, session: SessionDep, current_user: CurrentUser
) -> int:
    """以標記方式移除工單，回傳實際移除張數。"""
    _require_active(_editable(session, list_id, current_user))
    items = _items(session, list_id)
    targets = [items[wo] for wo in data.work_orders if wo in items and not items[wo].removed_at]
    for item in targets:
        item.removed_at = get_datetime_utc()
        item.removed_by = current_user.id
        session.add(item)
    _commit(session)
    return len(targets)
