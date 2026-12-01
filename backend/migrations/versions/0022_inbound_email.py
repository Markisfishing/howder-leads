"""0022 inbound_email：已處理的客戶回信（自動記到案件、避免重複記錄）

Revision ID: 0022
Revises: 0021
Create Date: 2026-12-01
"""

from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE inbound_email (
            inbound_id     BIGSERIAL PRIMARY KEY,
            rfc_message_id TEXT NOT NULL UNIQUE,
            case_id        BIGINT REFERENCES sales_case(case_id),
            from_email     TEXT NOT NULL,
            subject        TEXT,
            outcome        TEXT NOT NULL CHECK (outcome IN ('recorded', 'ignored', 'unmatched', 'case_closed')),
            processed_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """
    )
    op.execute("CREATE INDEX ix_inbound_email_case ON inbound_email (case_id)")
    op.execute("ALTER TABLE inbound_email ENABLE ROW LEVEL SECURITY")  # 新資料表要開 RLS（0020、test_rls）


def downgrade() -> None:
    op.execute("DROP TABLE inbound_email")
