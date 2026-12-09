"""保存使用者選定的工單；不保存查詢條件，不寫入 ERP。"""
import uuid
from datetime import datetime

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.exc import SQLAlchemyError

from app.api.deps import CurrentUser, SessionDep
from app.api.routes.erp_wo_readonly import SAFE_TEXT_PATTERN
from app.models import WoTrackingItem, WoTrackingList

router = APIRouter(prefix="/wo-tracking", tags=["wo-tracking"])


class TrackingCreate(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=100)
    note: str | None = Field(default=None, max_length=1000)
    work_orders: list[str] = Field(min_length=1, max_length=10000)

    @field_validator("work_orders")
    @classmethod
    def validate_orders(cls, values: list[str]) -> list[str]:
        if any(not v or len(v) > 50 or not SAFE_TEXT_PATTERN.fullmatch(v) for v in values):
            raise ValueError("invalid work order number")
        return list(dict.fromkeys(values))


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
