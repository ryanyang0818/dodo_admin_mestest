"""Add optional account_no and password columns without changing authentication."""

import sqlalchemy as sa
from alembic import op

revision = "0010_user_account_no"
down_revision = "0009_qa_edc_parameter_menu"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # SQL Server appends columns; do not rebuild the user table for display order.
    # 允許接手手動新增的欄位；若結構不同則停止，不覆蓋現有資料。
    columns = {
        column["name"]: column
        for column in sa.inspect(op.get_bind()).get_columns("user", schema="dbo")
    }
    for name in ("account_no", "password"):
        if name in columns:
            column = columns[name]
            if (
                not isinstance(column["type"], sa.VARCHAR)
                or column["type"].length != 255
                or not column["nullable"]
            ):
                raise RuntimeError(f"dbo.user.{name} must be varchar(255) NULL")
            continue
        op.add_column(
            "user",
            sa.Column(name, sa.String(length=255), nullable=True),
            schema="dbo",
        )


def downgrade() -> None:
    raise RuntimeError("Account columns may contain user data; automatic deletion is disabled")
