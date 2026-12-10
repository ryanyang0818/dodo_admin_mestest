"""Add soft-void and soft-remove columns to work order tracking lists."""
import sqlalchemy as sa
from alembic import op

revision = "0011_wo_tracking_soft_delete"
down_revision = "0010_user_account_no"
branch_labels = None
depends_on = None


def upgrade() -> None:
    _add_columns("wo_tracking_list", "voided")
    _add_columns("wo_tracking_item", "removed")


def _add_columns(table: str, prefix: str) -> None:
    existing = {c["name"] for c in sa.inspect(op.get_bind()).get_columns(table)}
    for column in (
        sa.Column(f"{prefix}_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(f"{prefix}_by", sa.Uuid(), nullable=True),
    ):
        if column.name not in existing:
            op.add_column(table, column)


def downgrade() -> None:
    raise RuntimeError("Tracking lists contain user data; automatic deletion is disabled")
