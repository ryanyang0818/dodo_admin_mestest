"""Add the purchase arrival calendar after the production whiteboard."""

from alembic import op

revision = "0014_purchase_calendar"
down_revision = "0013_qa_inspection_pivot"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        DECLARE @position int = (
            SELECT sort_order + 1 FROM dbo.menu
            WHERE [key] = 'production.whiteboard' AND parent_id IS NULL
        );
        IF @position IS NULL THROW 50001, 'Missing production whiteboard', 1;

        DECLARE @gap int = @position;
        WHILE EXISTS (SELECT 1 FROM dbo.menu WHERE parent_id IS NULL
                      AND sort_order = @gap AND [key] <> 'purchase.arrival-calendar')
            SET @gap += 1;

        UPDATE dbo.menu SET sort_order = sort_order + 1
        WHERE parent_id IS NULL AND sort_order >= @position AND sort_order < @gap;

        IF EXISTS (SELECT 1 FROM dbo.menu WHERE [key] = 'purchase.arrival-calendar')
            UPDATE dbo.menu SET is_active = 1, is_visible = 1, sort_order = @position
            WHERE [key] = 'purchase.arrival-calendar';
        ELSE
            INSERT INTO dbo.menu (id, [key], label, path, parent_id, sort_order,
                                  icon, is_active, is_visible, access_policy)
            VALUES (NEWID(), 'purchase.arrival-calendar', N'採購預計到貨月曆',
                    '/purchase/arrival-calendar', NULL, @position,
                    'CalendarDays', 1, 1, 'authenticated');
    """)


def downgrade() -> None:
    op.execute("""
        UPDATE dbo.menu SET is_active = 0, is_visible = 0
        WHERE [key] = 'purchase.arrival-calendar'
    """)
