"""0020 所有資料表開啟 Row Level Security（不建任何政策）

Supabase 會把 public 的資料表自動變成公開的 REST／GraphQL 端點；沒開 RLS 的表，拿 anon 金鑰就能讀寫（ADR 0009）。
開了 RLS 又沒有政策 = 一般角色（anon、authenticated）一律看不到、改不了。
本系統的後端用資料庫連線字串（postgres 角色，可略過 RLS），不透過 Supabase 的 REST，所以不受影響。
一般的本機 PostgreSQL（超級使用者）也會略過 RLS，行為不變。

新增資料表時要記得也開 RLS（tests/test_rls.py 會檢查）。

Revision ID: 0020
Revises: 0019
Create Date: 2026-11-30
"""

from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None

_ENABLE = """
DO $$
DECLARE t text;
BEGIN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    END LOOP;
END $$;
"""

_DISABLE = """
DO $$
DECLARE t text;
BEGIN
    FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
        EXECUTE format('ALTER TABLE public.%I DISABLE ROW LEVEL SECURITY', t);
    END LOOP;
END $$;
"""


def upgrade() -> None:
    op.execute(_ENABLE)


def downgrade() -> None:
    op.execute(_DISABLE)
