"""測試區切換使用者：僅白名單來源 IP 可用，白名單未設定即停用。"""
import logging
import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlmodel import SQLModel, select

from app.api.deps import CurrentUser, SessionDep
from app.core import security
from app.core.config import settings
from app.models import Token, User

logger = logging.getLogger("uvicorn.error")


class SwitchUserOption(SQLModel):
  id: uuid.UUID
  account_no: str | None
  email: str
  full_name: str | None
  is_superuser: bool


# 以實際連線來源判斷；不符時回 404，不透露此功能存在。
def requireSwitchIp(request: Request) -> str:
  allowed = {ip.strip() for ip in settings.DEV_SWITCH_USER_IPS.split(",") if ip.strip()}
  host = request.client.host if request.client else ""
  if settings.ENVIRONMENT == "production" or host not in allowed:
    raise HTTPException(status_code=404, detail="Not Found")
  return host


router = APIRouter(prefix="/dev/switch-user", tags=["dev-switch-user"])


# 只列出啟用中的帳號（停用帳號無法登入），僅回傳切換所需欄位。
@router.get("/", response_model=list[SwitchUserOption])
def readSwitchUsers(
  session: SessionDep,
  current_user: CurrentUser,
  host: str = Depends(requireSwitchIp),
) -> list[User]:
  return list(session.exec(select(User).where(User.is_active == True).order_by(User.email)).all())  # noqa: E712


# 發行指定使用者的登入 token，並留下切換紀錄。
@router.post("/{user_id}", response_model=Token)
def switchUser(
  user_id: uuid.UUID,
  session: SessionDep,
  current_user: CurrentUser,
  host: str = Depends(requireSwitchIp),
) -> Token:
  user = session.get(User, user_id)
  if not user or not user.is_active:
    raise HTTPException(status_code=404, detail="找不到可切換的使用者")
  logger.warning("切換使用者：%s -> %s（來源 %s）", current_user.email, user.email, host)
  return Token(access_token=security.create_access_token(user.id, expires_delta=timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)))
