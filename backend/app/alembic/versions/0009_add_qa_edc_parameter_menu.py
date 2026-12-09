"""Add the engineering parameter report under the quality menu."""

from alembic import op

revision = "0009_qa_edc_parameter_menu"
down_revision = "0008_wo_tracking"
branch_labels = None
depends_on = None

PARENT_SQL = """
INSERT INTO dbo.menu ([id], [key], label, path, parent_id, sort_order,
    icon, is_active, is_visible, access_policy)
SELECT NEWID(), 'qa', N'品保管理', NULL, NULL, 45,
    'ShieldCheck', 1, 1, 'authenticated'
WHERE NOT EXISTS (SELECT 1 FROM dbo.menu WHERE [key] = 'qa')
"""

# 所有登入者都要能由父選單進入，因此既有的父選單也改為 authenticated。
PARENT_POLICY_SQL = """
UPDATE dbo.menu SET access_policy = 'authenticated' WHERE [key] = 'qa'
"""

MENU_SQL = """
INSERT INTO dbo.menu ([id], [key], label, path, parent_id, sort_order,
    icon, is_active, is_visible, access_policy)
SELECT NEWID(), 'qa.edc_parameter', N'工程參數查詢', '/qa/edc_parameter',
    id, 10, 'ClipboardList', 1, 1, 'authenticated'
FROM dbo.menu
WHERE [key] = 'qa'
    AND NOT EXISTS (
        SELECT 1 FROM dbo.menu WHERE [key] = 'qa.edc_parameter'
    )
"""


def upgrade() -> None:
    op.execute(PARENT_SQL)
    op.execute(PARENT_POLICY_SQL)
    op.execute(MENU_SQL)


def downgrade() -> None:
    # 不刪除資料；父選單原本的 access_policy 無從得知，因此不還原。
    op.execute(
        "UPDATE dbo.menu SET is_active = 0, is_visible = 0 "
        "WHERE [key] = 'qa.edc_parameter'"
    )
