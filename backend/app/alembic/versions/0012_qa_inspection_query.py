"""品保檢驗單查詢選單與管理員授權。"""
from alembic import op

revision = "0012_qa_inspection_query"
down_revision = "0011_wo_tracking_soft_delete"
branch_labels = None
depends_on = None

MENU_SQL = """
IF NOT EXISTS (SELECT 1 FROM dbo.menu WHERE [key]='qa')
  THROW 50001, 'Missing qa menu', 1;
IF NOT EXISTS (SELECT 1 FROM dbo.role WHERE code='system_admin')
  THROW 50002, 'Missing system_admin role', 1;

INSERT INTO dbo.menu ([key],label,path,parent_id,sort_order,icon,is_active,is_visible,access_policy)
SELECT 'qa.inspection_query',N'檢驗單判定查詢','/qa/inspection_query',id,12,'ClipboardList',1,1,'role'
FROM dbo.menu WHERE [key]='qa'
AND NOT EXISTS (SELECT 1 FROM dbo.menu WHERE [key]='qa.inspection_query');

UPDATE dbo.menu SET is_active=1,is_visible=1,access_policy='role'
WHERE [key]='qa.inspection_query';

INSERT INTO dbo.role_menu (role_id,menu_id)
SELECT r.id,m.id FROM dbo.role r CROSS JOIN dbo.menu m
WHERE r.code='system_admin' AND m.[key]='qa.inspection_query'
AND NOT EXISTS (SELECT 1 FROM dbo.role_menu rm WHERE rm.role_id=r.id AND rm.menu_id=m.id);
"""


# 只建立本功能的選單與授權。
def upgrade() -> None:
  op.execute(MENU_SQL)


# 回退僅停用，不刪除既有設定。
def downgrade() -> None:
  op.execute("UPDATE dbo.menu SET is_active=0,is_visible=0 WHERE [key]='qa.inspection_query'")
