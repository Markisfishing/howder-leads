"""撤銷匯入批次（F-IMP-7）。資料全是假的。"""

from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.domain import import_rules
from app.domain.import_rules import CompanyUsage, keep_reasons
from app.models import ActivityLog, AppUser, Classification, Company, Contact, ImportBatch, Job
from tests.factories import FAKE_ROWS, csv_bytes
from tests.test_import_contacts import _xlsx

Headers = Callable[[str], dict[str, str]]
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
CONFIRM = {"confirm": import_rules.REVERT_CONFIRM_WORD}


@pytest.fixture
def admin(as_user: Headers) -> dict[str, str]:
    return as_user("admin@example.com")


def _import(client: TestClient, headers: dict[str, str], content: bytes, name: str = "list.csv", **form: str) -> int:
    mime = XLSX if name.endswith(".xlsx") else "text/csv"
    res = client.post("/api/v1/imports", files={"file": (name, content, mime)}, data=form, headers=headers)
    assert res.status_code == 201, res.text
    batch_id = int(res.json()["batch_id"])
    assert client.post(f"/api/v1/imports/{batch_id}/commit", headers=headers).status_code == 200
    return batch_id


def _companies(db: Session) -> int:
    return db.scalar(select(func.count()).select_from(Company)) or 0


# ---------- domain 規則 ----------
def test_f_imp_7_untouched_company_can_be_removed() -> None:
    assert keep_reasons(CompanyUsage(status="pending_review", owner_id=None)) == []
    assert keep_reasons(CompanyUsage(status="imported", owner_id=None)) == []


@pytest.mark.parametrize(
    ("usage", "reason"),
    [
        (CompanyUsage(status="approved", owner_id=None), "STATUS_CHANGED"),
        (CompanyUsage(status="pending_review", owner_id=3), "CLAIMED"),
        (CompanyUsage(status="pending_review", owner_id=None, review_count=1), "HAS_REVIEW"),
        (CompanyUsage(status="pending_review", owner_id=None, draft_count=1), "HAS_DRAFT"),
        (CompanyUsage(status="pending_review", owner_id=None, case_count=1), "HAS_CASE"),
        (CompanyUsage(status="pending_review", owner_id=None, unsubscribed_contacts=1), "HAS_UNSUBSCRIBE"),
        (CompanyUsage(status="pending_review", owner_id=None, other_run_classifications=1), "OTHER_IMPORT"),
        (CompanyUsage(status="pending_review", owner_id=None, other_activity=2), "EDITED"),
    ],
)
def test_f_imp_7_touched_company_is_kept(usage: CompanyUsage, reason: str) -> None:
    assert keep_reasons(usage) == [reason]
    assert reason in import_rules.KEEP_REASON_LABELS


def test_f_imp_7_only_committed_batch_and_exact_confirm_word() -> None:
    assert import_rules.can_revert("committed")
    assert not any(import_rules.can_revert(s) for s in ("previewed", "cancelled", "reverted"))
    assert import_rules.confirm_ok(f" {import_rules.REVERT_CONFIRM_WORD} ")
    assert not import_rules.confirm_ok(None)
    assert not import_rules.confirm_ok("yes")


# ---------- API ----------
def test_f_imp_7_revert_needs_confirm_word(client: TestClient, admin: dict[str, str], db: Session) -> None:
    batch_id = _import(client, admin, csv_bytes())
    for body in ({}, {"confirm": "yes"}):
        res = client.post(f"/api/v1/imports/{batch_id}/revert", json=body, headers=admin)
        assert res.status_code == 422 and res.json()["error"]["code"] == "IMPORT_REVERT_CONFIRM_REQUIRED"
    assert _companies(db) == 4  # 沒確認就什麼都沒刪


def test_f_imp_7_preview_then_revert_removes_untouched(client: TestClient, admin: dict[str, str], db: Session) -> None:
    batch_id = _import(client, admin, csv_bytes())
    queued = select(func.count()).select_from(Job).where(Job.kind == "fetch_site", Job.status == "queued")
    assert (db.scalar(queued) or 0) > 0  # 匯入時排了官網摘要
    preview = client.get(f"/api/v1/imports/{batch_id}/revert-preview", headers=admin).json()
    assert (preview["companies_removed"], preview["companies_kept"]) == (4, 0)
    assert preview["confirm_word"] == import_rules.REVERT_CONFIRM_WORD
    assert _companies(db) == 4  # 預覽不寫入

    res = client.post(f"/api/v1/imports/{batch_id}/revert", json=CONFIRM, headers=admin)
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "reverted"
    db.expire_all()
    assert _companies(db) == 0
    assert db.scalar(select(func.count()).select_from(Classification)) == 0
    assert db.scalar(queued) == 0  # 被刪公司還沒跑的官網摘要工作取消
    batch = db.get(ImportBatch, batch_id)
    assert batch is not None and batch.status == "reverted"  # 批次紀錄保留
    log = db.scalars(select(ActivityLog).where(ActivityLog.action == "import_revert")).one()
    assert log.to_value == f"batch {batch_id}" and "刪除 4 家公司" in (log.note or "")
    # 「匯入新增」的活動紀錄保留，只拿掉公司關聯
    assert db.scalar(select(func.count()).select_from(ActivityLog).where(ActivityLog.action == "import")) == 4

    # 不能再撤一次；重新匯入正確的檔案就像第一次
    again = client.post(f"/api/v1/imports/{batch_id}/revert", json=CONFIRM, headers=admin)
    assert again.status_code == 409 and again.json()["error"]["code"] == "IMPORT_NOT_COMMITTED"
    _import(client, admin, csv_bytes())
    assert _companies(db) == 4


def test_f_imp_7_keeps_touched_company(client: TestClient, admin: dict[str, str], db: Session) -> None:
    batch_id = _import(client, admin, csv_bytes())
    owner = db.scalars(select(AppUser)).first()
    assert owner is not None
    claimed = db.scalars(select(Company).where(Company.tax_id == "10000001")).one()
    claimed.owner_id = owner.user_id
    db.commit()

    preview = client.get(f"/api/v1/imports/{batch_id}/revert-preview", headers=admin).json()
    assert (preview["companies_removed"], preview["companies_kept"]) == (3, 1)
    assert preview["kept"][0]["tax_id"] == "10000001" and preview["kept"][0]["reasons"] == ["CLAIMED"]

    client.post(f"/api/v1/imports/{batch_id}/revert", json=CONFIRM, headers=admin)
    db.expire_all()
    assert list(db.scalars(select(Company.tax_id))) == ["10000001"]
    # 沒有上一版評分，保留的公司留著這批的評分，星級不會消失
    assert db.scalar(select(func.count()).select_from(Classification).where(Classification.is_current)) == 1


def test_f_imp_7_restores_previous_rating(client: TestClient, admin: dict[str, str], db: Session) -> None:
    _import(client, admin, csv_bytes())
    rows = [dict(r) for r in FAKE_ROWS]
    old_priority = rows[1]["優先級"]
    rows[1]["優先級"] = "A" if old_priority != "A" else "B"
    second = _import(client, admin, csv_bytes(rows))

    preview = client.get(f"/api/v1/imports/{second}/revert-preview", headers=admin).json()
    assert (preview["companies_removed"], preview["ratings_restored"], preview["updated_not_restored"]) == (0, 1, 1)
    client.post(f"/api/v1/imports/{second}/revert", json=CONFIRM, headers=admin)

    db.expire_all()
    assert _companies(db) == 4  # 第一批的公司都還在
    company = db.scalars(select(Company).where(Company.tax_id == rows[1]["統編"])).one()
    versions = list(db.scalars(select(Classification).where(Classification.company_id == company.company_id)))
    assert [(v.priority, v.is_current) for v in versions] == [(old_priority, True)]


def test_f_imp_7_removes_batch_contacts_on_kept_company(client: TestClient, admin: dict[str, str], db: Session) -> None:
    batch_id = _import(client, admin, _xlsx(), name="list.xlsx", country="TW")
    kept = db.scalars(select(Company).where(Company.tax_id == "22061310")).one()
    assert db.scalar(select(func.count()).select_from(Contact)) == 1
    owner = db.scalars(select(AppUser)).first()
    assert owner is not None
    kept.owner_id = owner.user_id  # 有業務認領，公司要保留
    db.commit()

    res = client.post(f"/api/v1/imports/{batch_id}/revert", json=CONFIRM, headers=admin).json()
    assert (res["companies_removed"], res["companies_kept"], res["contacts_removed"]) == (1, 1, 1)
    db.expire_all()
    assert list(db.scalars(select(Company.tax_id))) == ["22061310"]
    assert db.scalar(select(func.count()).select_from(Contact)) == 0


def test_f_imp_7_unsubscribed_contact_keeps_company(client: TestClient, admin: dict[str, str], db: Session) -> None:
    batch_id = _import(client, admin, _xlsx(), name="list.xlsx", country="TW")
    contact = db.scalars(select(Contact)).one()
    contact.unsubscribed = True
    db.commit()
    res = client.post(f"/api/v1/imports/{batch_id}/revert", json=CONFIRM, headers=admin).json()
    assert res["kept"][0]["reasons"] == ["HAS_UNSUBSCRIBE"]
    db.expire_all()
    assert db.scalars(select(Contact)).one().unsubscribed is True  # 退訂紀錄不會被刪


def test_f_imp_7_previewed_batch_cannot_revert(client: TestClient, admin: dict[str, str]) -> None:
    res = client.post("/api/v1/imports", files={"file": ("a.csv", csv_bytes(), "text/csv")}, headers=admin)
    batch_id = res.json()["batch_id"]
    out = client.get(f"/api/v1/imports/{batch_id}/revert-preview", headers=admin)
    assert out.status_code == 409 and out.json()["error"]["code"] == "IMPORT_NOT_COMMITTED"


def test_f_imp_7_sales_cannot_revert(client: TestClient, admin: dict[str, str], as_user: Headers) -> None:
    batch_id = _import(client, admin, csv_bytes())
    sales = as_user("sales1@example.com")
    assert client.get(f"/api/v1/imports/{batch_id}/revert-preview", headers=sales).status_code == 403
    assert client.post(f"/api/v1/imports/{batch_id}/revert", json=CONFIRM, headers=sales).status_code == 403
