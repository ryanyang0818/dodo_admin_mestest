"""Add personal work order tracking lists without stored query conditions."""
import sqlalchemy as sa
from alembic import op

revision = "0008_wo_tracking"
down_revision = "0007_production_whiteboard"
branch_labels = None
depends_on = None


def upgrade() -> None:
    if not sa.inspect(op.get_bind()).has_table("wo_tracking_list"):
        _create_list()
    if not sa.inspect(op.get_bind()).has_table("wo_tracking_item"):
        _create_items()


def _create_list() -> None:
    op.create_table("wo_tracking_list",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.UnicodeText(), nullable=False),
        sa.Column("note", sa.UnicodeText(), nullable=True),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("user.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_wo_tracking_list_owner_id", "wo_tracking_list", ["owner_id"])


def _create_items() -> None:
    op.create_table("wo_tracking_item",
        sa.Column("list_id", sa.Uuid(), sa.ForeignKey("wo_tracking_list.id"), primary_key=True),
        sa.Column("wo", sa.String(50), primary_key=True),
        sa.Column("added_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    raise RuntimeError("Tracking lists contain user data; automatic deletion is disabled")
