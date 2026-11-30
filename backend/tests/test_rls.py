"""所有資料表都要開 Row Level Security（ADR 0009、0010、M6-08）。"""

from sqlalchemy import text
from sqlalchemy.orm import Session


def test_m6_08_every_public_table_has_rls_enabled(db: Session) -> None:
    rows = (
        db.execute(
            text(
                "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                "WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity ORDER BY 1"
            )
        )
        .scalars()
        .all()
    )
    assert rows == [], f"這些資料表沒開 RLS：{rows}（新增資料表要在 migration 裡 ENABLE ROW LEVEL SECURITY）"
