"""官網摘要要排給誰：只排已通過或正在審核佇列的公司（E）。"""

from collections.abc import Callable

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Company, Job
from tests.factories import FAKE_ROWS, csv_bytes

Headers = Callable[[str], dict[str, str]]


def _queued_company_ids(db: Session) -> set[int]:
    return {
        j.payload["company_id"]
        for j in db.scalars(select(Job).where(Job.kind == "fetch_site", Job.status.in_(("queued", "running"))))
    }


def test_m5_03_import_schedules_only_abc_and_approval_schedules_d(
    client: TestClient, as_user: Headers, db: Session
) -> None:
    admin = as_user("admin@example.com")
    rows = [dict(r) for r in FAKE_ROWS]
    rows[3]["官網"] = "https://plastic.example.com"  # D 級那家有官網
    batch = client.post("/api/v1/imports", files={"file": ("a.csv", csv_bytes(rows), "text/csv")}, headers=admin).json()
    client.post(f"/api/v1/imports/{batch['batch_id']}/commit", headers=admin)

    d_company = db.scalars(select(Company).where(Company.tax_id == "10000004")).one()
    a_company = db.scalars(select(Company).where(Company.tax_id == "10000001")).one()
    queued = _queued_company_ids(db)
    assert a_company.company_id in queued
    assert d_company.company_id not in queued  # D 級先不排

    res = client.post(
        "/api/v1/reviews", json={"company_ids": [d_company.company_id], "decision": "approved"}, headers=admin
    )
    assert res.status_code == 200, res.text
    assert d_company.company_id in _queued_company_ids(db)  # 通過後才排


def test_e_reimport_of_approved_d_company_schedules_summary(client: TestClient, as_user: Headers, db: Session) -> None:
    """已通過的 D 級公司重新匯入官網後，也要排摘要。"""
    admin = as_user("admin@example.com")
    rows = [dict(r) for r in FAKE_ROWS]
    first = client.post("/api/v1/imports", files={"file": ("a.csv", csv_bytes(rows), "text/csv")}, headers=admin).json()
    client.post(f"/api/v1/imports/{first['batch_id']}/commit", headers=admin)
    d_company = db.scalars(select(Company).where(Company.tax_id == "10000004")).one()

    approved = client.post(
        "/api/v1/reviews", json={"company_ids": [d_company.company_id], "decision": "approved"}, headers=admin
    )
    assert approved.status_code == 200, approved.text

    rows[3]["官網"] = "https://plastic.example.com"
    second = client.post(
        "/api/v1/imports", files={"file": ("b.csv", csv_bytes(rows), "text/csv")}, headers=admin
    ).json()
    client.post(f"/api/v1/imports/{second['batch_id']}/commit", headers=admin)

    assert d_company.company_id in _queued_company_ids(db)


def test_e_reimport_of_rejected_abc_company_does_not_schedule_summary(
    client: TestClient, as_user: Headers, db: Session
) -> None:
    """已排除的 A/B/C 公司不因重新匯入而回到摘要佇列。"""
    admin = as_user("admin@example.com")
    rows = [dict(r) for r in FAKE_ROWS]
    first = client.post("/api/v1/imports", files={"file": ("a.csv", csv_bytes(rows), "text/csv")}, headers=admin).json()
    client.post(f"/api/v1/imports/{first['batch_id']}/commit", headers=admin)
    a_company = db.scalars(select(Company).where(Company.tax_id == "10000001")).one()

    # 初次匯入的工作先結束，否則重複排工作會被既有工作擋住。
    for job in db.scalars(select(Job).where(Job.kind == "fetch_site")):
        job.status = "done"
    db.commit()

    rejected = client.post(
        "/api/v1/reviews",
        json={"company_ids": [a_company.company_id], "decision": "rejected", "reject_reason": "no_demand"},
        headers=admin,
    )
    assert rejected.status_code == 200, rejected.text
    db.expire_all()
    assert db.get(Company, a_company.company_id).status == "rejected"

    rows[0]["官網"] = "https://new-auto.example.com"
    second = client.post(
        "/api/v1/imports", files={"file": ("b.csv", csv_bytes(rows), "text/csv")}, headers=admin
    ).json()
    client.post(f"/api/v1/imports/{second['batch_id']}/commit", headers=admin)

    queued = _queued_company_ids(db)
    assert a_company.company_id not in queued
