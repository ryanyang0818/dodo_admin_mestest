"""角色權限報表 API，與角色管理的成員指派。"""
import json
import uuid
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlmodel import SQLModel, col, select

from app.api.deps import SessionDep, menu_key_to_path, require_menu
from app.models import Message, Role, User, UserRole


MENU_KEY = 'system.role-report'

router = APIRouter(
  prefix=f'/page/{menu_key_to_path(MENU_KEY)}/report',
  tags=['page-system-role-report'],
  dependencies=[Depends(require_menu(MENU_KEY))],
)

# 角色管理使用自己的選單權限，查詢及回應白名單與既有報表共用。
roles_router = APIRouter(
  prefix='/page/system/roles/report',
  tags=['page-system-roles'],
  dependencies=[Depends(require_menu('system.roles'))],
)


class RoleMenuItem(SQLModel):
  key: str
  label: str
  path: str | None = None


class RoleUserItem(SQLModel):
  id: str
  account_no: str | None = None
  full_name: str | None = None
  is_active: bool


class RoleReportRow(SQLModel):
  id: str
  code: str
  name: str
  description: str | None = None
  is_active: bool
  sort_order: int
  user_count: int
  users: list[RoleUserItem]
  menu_count: int
  menu_keys: list[str]
  menu_labels: list[str]
  menus: list[RoleMenuItem]
  created_at: datetime
  updated_at: datetime


class RoleReportResponse(SQLModel):
  data: list[RoleReportRow]
  count: int


ROLE_REPORT_QUERY = text(
  '''
  SELECT
    CONVERT(varchar(36), r.id) AS id,
    r.code,
    r.name,
    r.description,
    r.is_active,
    r.sort_order,
    (SELECT count(*) FROM dbo.user_role ur WHERE ur.role_id = r.id) AS user_count,
    COALESCE((
      SELECT CONVERT(varchar(36), u.id) AS id, u.account_no, u.full_name, u.is_active
      FROM dbo.user_role ur
      JOIN dbo.[user] u ON u.id = ur.user_id
      WHERE ur.role_id = r.id
      ORDER BY u.account_no, u.id
      FOR JSON PATH
    ), N'[]') AS users_json,
    (SELECT count(*) FROM dbo.view_role_menu vrm WHERE vrm.role_id = r.id) AS menu_count,
    COALESCE((
      SELECT menu_key AS [key], menu_label AS label, menu_path AS path
      FROM dbo.view_role_menu vrm
      WHERE vrm.role_id = r.id
      ORDER BY menu_key
      FOR JSON PATH
    ), N'[]') AS menus_json,
    r.created_at,
    r.updated_at
  FROM dbo.[role] r
  ORDER BY r.sort_order, r.code
  '''
)


# 將查詢列轉成報表白名單模型
def roleReportRowFromMapping(row: dict[str, object]) -> RoleReportRow:
  data = dict(row)
  data['users'] = json.loads(str(data.pop('users_json')))
  menus = json.loads(str(data.pop('menus_json')))
  data['menus'] = menus
  data['menu_keys'] = [menu['key'] for menu in menus]
  data['menu_labels'] = [menu['label'] for menu in menus]
  return RoleReportRow.model_validate(data)


# 取得全部角色權限報表資料
@router.get('/', response_model=RoleReportResponse)
@roles_router.get('/', response_model=RoleReportResponse)
def readRoleReport(session: SessionDep) -> RoleReportResponse:
  rows = session.execute(ROLE_REPORT_QUERY).mappings().all()
  data = [roleReportRowFromMapping(dict(row)) for row in rows]
  return RoleReportResponse(data=data, count=len(data))


class RoleMemberCandidate(RoleUserItem):
  assigned: bool


class RoleMembersUpdate(SQLModel):
  add_user_ids: list[uuid.UUID] = []
  remove_user_ids: list[uuid.UUID] = []


# 讀取指定角色目前的成員 id，找不到角色回 404
def readRoleLinks(session: SessionDep, role_id: uuid.UUID) -> dict[uuid.UUID, UserRole]:
  if not session.get(Role, role_id):
    raise HTTPException(status_code=404, detail='Role not found')
  links = session.exec(select(UserRole).where(UserRole.role_id == role_id)).all()
  return {link.user_id: link for link in links}


# 全部使用者，並標示是否已指派給此角色
@roles_router.get('/{role_id}/users', response_model=list[RoleMemberCandidate])
def readRoleMembers(session: SessionDep, role_id: uuid.UUID) -> list[RoleMemberCandidate]:
  links = readRoleLinks(session, role_id)
  users = session.exec(select(User).order_by(col(User.account_no), col(User.id))).all()
  return [
    RoleMemberCandidate(
      id=str(user.id),
      account_no=user.account_no,
      full_name=user.full_name,
      is_active=user.is_active,
      assigned=user.id in links,
    )
    for user in users
  ]


# 只套用差異，避免覆蓋他人同時做的指派；移除僅解除 user_role 關聯
@roles_router.patch('/{role_id}/users', response_model=Message)
def updateRoleMembers(
  session: SessionDep, role_id: uuid.UUID, body: RoleMembersUpdate
) -> Message:
  add_ids = set(body.add_user_ids)
  remove_ids = set(body.remove_user_ids)
  if add_ids & remove_ids:
    raise HTTPException(status_code=422, detail='Cannot add and remove the same user')

  links = readRoleLinks(session, role_id)
  new_ids = add_ids - links.keys()
  if new_ids:
    found = session.exec(select(User.id).where(col(User.id).in_(new_ids))).all()
    if len(found) != len(new_ids):
      raise HTTPException(status_code=404, detail='User not found')

  for user_id in new_ids:
    session.add(UserRole(user_id=user_id, role_id=role_id))
  for user_id in remove_ids & links.keys():
    session.delete(links[user_id])
  session.commit()
  return Message(message='Role members updated')
