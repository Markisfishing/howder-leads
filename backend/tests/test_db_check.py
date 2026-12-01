"""雲端資料庫上線前檢查（M6-09）。用測試用的暫時資料庫，不連任何雲端。"""

import pytest
from sqlalchemy.orm import Session

from app.db import get_engine
from scripts.db_check import check_database, check_url, head_revision, render


def _levels(checks):  # type: ignore[no-untyped-def]
    return {c.title: c.level for c in checks}


def test_m6_09_check_url_rejects_transaction_pooler() -> None:
    out = check_url("postgresql+psycopg://postgres.abc:pw@aws-0-x.pooler.supabase.com:6543/postgres")
    assert [c.level for c in out] == ["fail"]
    assert "pw" not in render(out)  # 密碼不會出現在輸出


def test_m6_09_check_url_accepts_session_pooler() -> None:
    out = check_url("postgresql+psycopg://postgres.abc:pw@aws-0-x.pooler.supabase.com:5432/postgres")
    assert [c.level for c in out] == ["ok"]


def test_m6_09_check_url_warns_on_direct_connection() -> None:
    out = check_url("postgresql+psycopg://postgres:pw@db.abcdefgh.supabase.co:5432/postgres")
    assert [c.level for c in out] == ["warn"]


def test_m6_09_check_database_passes_on_migrated_db(db: Session) -> None:
    out = check_database(get_engine(), head_revision())
    levels = _levels(out)
    assert "fail" not in levels.values(), render(out)
    assert any("migration 已是最新" in t for t in levels)
    assert any("所有資料表都開了 RLS" in t for t in levels)
    assert any("SKIP LOCKED" in t for t in levels)


@pytest.mark.parametrize("stale", ["0019"])
def test_m6_09_check_database_warns_when_migration_is_behind(db: Session, stale: str) -> None:
    out = check_database(get_engine(), head_revision())
    assert all(c.level != "fail" for c in out)
    # 假裝最新版是更新的版本：目前資料庫就會被標成落後
    behind = check_database(get_engine(), "9999")
    assert any(c.level == "warn" and "最新是 9999" in c.title for c in behind)


def test_db_check_main_survives_cp950_console(monkeypatch: pytest.MonkeyPatch) -> None:
    """Windows 終端機預設 cp950，印 ✘／✔ 不可以當掉（以前要手動加 PYTHONIOENCODING=utf-8）。"""
    import io
    import sys
    from types import SimpleNamespace

    import scripts.db_check as db_check

    url = "postgresql+psycopg://postgres.abc:pw@aws-0-x.pooler.supabase.com:6543/postgres"  # 6543 會直接 fail，不連線
    monkeypatch.setattr(db_check, "get_settings", lambda: SimpleNamespace(database_url=url))
    raw = io.BytesIO()
    monkeypatch.setattr(sys, "stdout", io.TextIOWrapper(raw, encoding="cp950"))
    assert db_check.main() == 1
    sys.stdout.flush()
    assert "✘" in raw.getvalue().decode("utf-8")
