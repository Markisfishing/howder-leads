"""0021 app_user 加上 approved_at：分辨「註冊後待開通」和「已停用」

自助註冊（Supabase Auth，ADR 0011）建立的帳號先是 is_active = false、approved_at = NULL（待開通），
管理員開通時填上 approved_at。既有帳號都是之前直接建立的，視為已開通（approved_at = created_at）。

Revision ID: 0021
Revises: 0020
Create Date: 2026-12-01
"""

from alembic import op

revision = "0021"
down_revision = "0020"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE app_user ADD COLUMN approved_at TIMESTAMPTZ")
    op.execute("UPDATE app_user SET approved_at = created_at")
    # 預設直接開通（Entra、demo 帳號照舊）；只有自助註冊會明確寫入 NULL
    op.execute("ALTER TABLE app_user ALTER COLUMN approved_at SET DEFAULT now()")
    # 啟用中的帳號一定開通過；待開通的帳號一定是停用狀態
    op.execute(
        "ALTER TABLE app_user ADD CONSTRAINT ck_app_user_active_approved "
        "CHECK (NOT is_active OR approved_at IS NOT NULL)"
    )


def downgrade() -> None:
    op.execute("ALTER TABLE app_user DROP CONSTRAINT ck_app_user_active_approved")
    op.execute("ALTER TABLE app_user DROP COLUMN approved_at")
