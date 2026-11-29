"""名單分配：審核佇列分級、業務領取、主管平均分配、到期釋回（M5-02）。資料沿用 4 家假公司（A、B、C、D 各一）。"""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.models import Company, Contact
from tests.factories import csv_bytes

Headers = Callable[[str], dict[str, str]]


@pytest.fixture
def ids(client: TestClient, as_user: Headers) -> dict[str, int]:
    admin = as_user("admin@example.com")
    batch = client.post("/api/v1/imports", files={"file": ("a.csv", csv_bytes(), "text/csv")}, headers=admin).json()
    client.post(f"/api/v1/imports/{batch['batch_id']}/commit", headers=admin)
    items = client.get("/api/v1/companies", headers=admin).json()["items"]
    return {c["tax_id"]: c["company_id"] for c in items}


def _user_id(client: TestClient, headers: dict[str, str]) -> int:
    return client.get("/api/v1/me", headers=headers).json()["user_id"]


def test_review_queue_priority_filter_and_contacts_first(
    client: TestClient, ids: dict[str, int], as_user: Headers, db: Session
) -> None:
    sales = as_user("sales1@example.com")
    # 只有 C 級（10000003）有聯絡人 → 審核排序要排在 A、B 前面
    db.add(Contact(company_id=ids["10000003"], email="x@example.com", source="website"))
    db.commit()
    rows = client.get(
        "/api/v1/companies", params={"priority": ["A", "B", "C"], "sort": "review"}, headers=sales
    ).json()["items"]
    assert [r["tax_id"] for r in rows] == ["10000003", "10000001", "10000002"]  # D 級不進佇列
    with_contact = client.get("/api/v1/companies", params={"has_contact": "true"}, headers=sales).json()
    assert [r["tax_id"] for r in with_contact["items"]] == ["10000003"]


def test_region_filter(client: TestClient, ids: dict[str, int], as_user: Headers, db: Session) -> None:
    sales = as_user("sales1@example.com")
    db.execute(update(Company).where(Company.tax_id == "10000002").values(country="JP"))
    db.commit()
    tw = client.get("/api/v1/companies", params={"region": "tw"}, headers=sales).json()["total"]
    foreign = client.get("/api/v1/companies", params={"region": "foreign"}, headers=sales).json()["items"]
    assert tw == 3 and [r["tax_id"] for r in foreign] == ["10000002"]


def test_claim_batch_takes_pool_in_review_order_and_locks(
    client: TestClient, ids: dict[str, int], as_user: Headers
) -> None:
    sales = as_user("sales1@example.com")
    res = client.post("/api/v1/companies/claim-batch", params={"count": 2}, headers=sales)
    assert res.status_code == 200, res.text
    assert res.json() == {"claimed": 2, "mine_pending": 2}
    mine = client.get("/api/v1/companies", params={"owner": "me"}, headers=sales).json()["items"]
    assert sorted(r["tax_id"] for r in mine) == ["10000001", "10000002"]  # A、B 先領；D 不在池裡
    # 另一位業務只領得到剩下的（C），自己不會搶到別人的
    other = client.post("/api/v1/companies/claim-batch", params={"count": 5}, headers=as_user("sales2@example.com"))
    assert other.json()["claimed"] == 1


def test_review_queue_owner_me_or_none(client: TestClient, ids: dict[str, int], as_user: Headers) -> None:
    sales1, sales2 = as_user("sales1@example.com"), as_user("sales2@example.com")
    client.post("/api/v1/companies/claim-batch", params={"count": 1}, headers=sales1)  # sales1 領走 A 級
    seen = client.get("/api/v1/companies", params={"owner": "me_or_none"}, headers=sales2).json()["items"]
    assert "10000001" not in [r["tax_id"] for r in seen]


def test_claim_batch_respects_cap(
    client: TestClient, ids: dict[str, int], as_user: Headers, db: Session, monkeypatch
) -> None:
    from app.services import assignment_service

    monkeypatch.setattr(assignment_service, "MAX_ACTIVE_CLAIMS", 1)
    sales = as_user("sales1@example.com")
    assert client.post("/api/v1/companies/claim-batch", params={"count": 1}, headers=sales).json()["claimed"] == 1
    res = client.post("/api/v1/companies/claim-batch", params={"count": 1}, headers=sales)
    assert res.status_code == 409 and res.json()["error"]["code"] == "TOO_MANY_CLAIMS"


def test_assign_batch_is_manager_only_and_even(client: TestClient, ids: dict[str, int], as_user: Headers) -> None:
    sales1, sales2 = as_user("sales1@example.com"), as_user("sales2@example.com")
    denied = client.post("/api/v1/companies/assign-batch", json={"user_ids": [1], "count": 3}, headers=sales1)
    assert denied.status_code == 403

    manager = as_user("manager@example.com")
    u1, u2 = _user_id(client, sales1), _user_id(client, sales2)
    res = client.post("/api/v1/companies/assign-batch", json={"user_ids": [u1, u2], "count": 3}, headers=manager)
    assert res.status_code == 200, res.text
    per_user = {int(k): v for k, v in res.json()["per_user"].items()}
    assert res.json()["assigned"] == 3 and per_user == {u1: 2, u2: 1}  # A→u1、B→u2、C→u1（輪流）
    again = client.post("/api/v1/companies/assign-batch", json={"user_ids": [u1], "count": 3}, headers=manager)
    assert again.json()["assigned"] == 0  # 已有人負責的不再分


def test_expired_locks_return_to_pool(client: TestClient, ids: dict[str, int], as_user: Headers, db: Session) -> None:
    sales1 = as_user("sales1@example.com")
    client.post("/api/v1/companies/claim-batch", params={"count": 1}, headers=sales1)
    db.execute(
        update(Company)
        .where(Company.owner_id.is_not(None))
        .values(owner_locked_until=datetime.now(UTC) - timedelta(days=1))
    )
    db.commit()
    other = client.post("/api/v1/companies/claim-batch", params={"count": 1}, headers=as_user("sales2@example.com"))
    assert other.json()["claimed"] == 1
    owner_ids = set(db.scalars(select(Company.owner_id).where(Company.tax_id == "10000001")))
    db.expire_all()
    assert len(owner_ids) == 1


def test_list_and_detail_report_contact_count(
    client: TestClient, ids: dict[str, int], as_user: Headers, db: Session
) -> None:
    sales = as_user("sales1@example.com")
    cid = ids["10000001"]
    db.add_all(
        [
            Contact(company_id=cid, email="a@example.com", source="website"),
            Contact(company_id=cid, email="b@example.com", source="website", unsubscribed=True),
        ]
    )
    db.commit()
    items = {r["tax_id"]: r for r in client.get("/api/v1/companies", headers=sales).json()["items"]}
    assert items["10000001"]["contact_count"] == 1  # 已退訂的不算
    assert items["10000002"]["contact_count"] == 0
    assert client.get(f"/api/v1/companies/{cid}", headers=sales).json()["contact_count"] == 1
