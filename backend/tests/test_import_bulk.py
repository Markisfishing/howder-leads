"""確認匯入要整批寫入（L-06）：線上版 Vercel 函式最多 60 秒，逐列寫入一萬多列會逾時。

用「SQL 執行次數」當指標：寫入的 SQL 數量不能隨列數成長，否則經過網路連 Supabase 就會很慢。
"""

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, select
from sqlalchemy.orm import Session

from app.db import get_engine
from app.models import ActivityLog, Classification, Company
from tests.factories import FAKE_ROWS, csv_bytes

Headers = Callable[[str], dict[str, str]]


@pytest.fixture
def admin(as_user: Headers) -> dict[str, str]:
    return as_user("admin@example.com")


def _rows(n: int, start: int = 20000001, priority: str = "A") -> list[dict[str, Any]]:
    base = FAKE_ROWS[0]
    return [
        {
            **base,
            "統編": str(start + i),
            "公司名稱": f"測試整批公司{i}",
            "官網": f"https://bulk{i}.example.com",
            "優先級": priority,
        }
        for i in range(n)
    ]


@contextmanager
def _count_sql() -> Iterator[list[str]]:
    statements: list[str] = []

    def _before(_conn: Any, _cursor: Any, statement: str, *_: Any) -> None:
        statements.append(statement)

    engine = get_engine()
    event.listen(engine, "before_cursor_execute", _before)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", _before)


def _upload_and_commit(client: TestClient, headers: dict[str, str], rows: list[dict[str, Any]]) -> list[str]:
    res = client.post("/api/v1/imports", files={"file": ("bulk.csv", csv_bytes(rows), "text/csv")}, headers=headers)
    assert res.status_code == 201, res.text
    with _count_sql() as statements:
        res = client.post(f"/api/v1/imports/{res.json()['batch_id']}/commit", headers=headers)
    assert res.status_code == 200, res.text
    return statements


def test_l_06_commit_sql_count_does_not_grow_with_rows(client: TestClient, admin: dict[str, str], db: Session) -> None:
    small = len(_upload_and_commit(client, admin, _rows(5)))
    large = len(_upload_and_commit(client, admin, _rows(300, start=30000001)))
    # 逐列寫入時 300 列會多出上千條 SQL；整批寫入只多幾條（分批 INSERT、排官網摘要）
    assert large - small < 60, (small, large)
    assert db.scalar(select(func.count()).select_from(Company)) == 305
    assert db.scalar(select(func.count()).select_from(Classification).where(Classification.is_current)) == 305
    assert db.scalar(select(func.count()).select_from(ActivityLog).where(ActivityLog.action == "import")) == 305


def test_l_06_bulk_update_keeps_one_current_classification(
    client: TestClient, admin: dict[str, str], db: Session
) -> None:
    _upload_and_commit(client, admin, _rows(50))
    _upload_and_commit(client, admin, _rows(50, priority="B"))  # 同一批公司、優先級改變 → 全部是更新
    current = db.scalars(select(Classification).where(Classification.is_current)).all()
    assert len(current) == 50
    assert {c.priority for c in current} == {"B"}
    assert db.scalar(select(func.count()).select_from(Classification)) == 100
    notes = db.scalars(select(ActivityLog.note).where(ActivityLog.action == "import")).all()
    assert sum(n.startswith("匯入更新") for n in notes if n) == 50
