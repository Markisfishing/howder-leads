"""官網摘要要排給誰：匯入時只排 A/B/C 級，D 級等到通過審核才排（M5-03）。"""

from collections.abc import Callable

from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Company, Job
from tests.factories import FAKE_ROWS, csv_bytes

Headers = Callable[[str], dict[str, str]]


def _queued_company_ids(db: Session) -> set[int]:
    return {j.payload["company_id"] for j in db.scalars(select(Job).where(Job.kind == "fetch_site"))}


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
