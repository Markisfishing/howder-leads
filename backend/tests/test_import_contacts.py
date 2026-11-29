"""多工作表、國別＋編號、聯絡人匯入（M5-01）。資料全是假的。"""

import io
from collections.abc import Callable

import pandas as pd
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Company, Contact

Headers = Callable[[str], dict[str, str]]


@pytest.fixture
def admin(as_user: Headers) -> dict[str, str]:
    return as_user("admin@example.com")


def _company(tax: str, name: str, country: str, priority: str = "A") -> dict[str, str]:
    return {
        "統編": tax,
        "公司名稱": name,
        "國別": country,
        "官網": "https://example.com",
        "網址狀態": "valid",
        "產業": "工業自動化與機械設備",
        "開發優先級": priority,
        "資料來源": "tw_factory" if country == "TW" else "fr_sirene",
    }


def _xlsx() -> bytes:
    contact_cols = ["公司統編", "公司名稱", "聯絡人姓名", "職稱", "Email", "聯絡資料來源", "已驗證", "停止聯絡"]
    sheets = {
        "公司名單範本": pd.DataFrame([_company("22061310", "台灣甲", "TW"), _company("1234567", "台灣乙", "TW")]),
        "聯絡人範本": pd.DataFrame(
            [
                ["22061310", "台灣甲", "王小明", "採購", "Buyer@Example.com", "website", "TRUE", "FALSE"],
                ["22061310", "台灣甲", None, None, "buyer@example.com", "website", "FALSE", "FALSE"],  # 同信箱重複
                ["1234567", "台灣乙", None, None, "壞掉的信箱", "website", "FALSE", "FALSE"],  # 格式錯
                ["99999999", "不存在", None, None, "a@b.com", "website", "FALSE", "FALSE"],  # 找不到公司
            ],
            columns=contact_cols,
        ),
        "公司名單（國外）": pd.DataFrame(
            [_company("308091131", "FRANCE SAS", "FR"), _company("01180474", "UK LTD", "GB")]
        ),
        "聯絡人（國外）": pd.DataFrame(
            [["308091131", "FRANCE SAS", None, None, "sales@roty.fr", "website", "FALSE", "FALSE"]],
            columns=contact_cols,
        ),
    }
    buf = io.BytesIO()
    with pd.ExcelWriter(buf) as writer:
        for name, df in sheets.items():
            df.to_excel(writer, sheet_name=name, index=False)
    return buf.getvalue()


def _upload(client: TestClient, headers: dict[str, str], data: dict[str, str] | None = None) -> dict:
    res = client.post(
        "/api/v1/imports",
        files={"file": ("名單.xlsx", _xlsx(), "application/octet-stream")},
        data=data or {},
        headers=headers,
    )
    assert res.status_code == 201, res.text
    return res.json()


def test_m5_01_all_company_sheets_and_foreign_ids(client: TestClient, admin: dict[str, str]) -> None:
    """台灣、國外兩張公司表都讀進來；法國 9 碼、英國保留前導 0 的編號不會被擋。"""
    body = _upload(client, admin)
    assert body["rows_error"] == 0, body["errors"]
    assert body["countries"] == {"TW": 2, "FR": 1, "GB": 1}
    by_tax = {r["tax_id"]: r["country"] for r in body["rows"]}
    assert by_tax["01234567"] == "TW"  # 台灣統編補 0 成 8 碼
    assert by_tax["308091131"] == "FR" and by_tax["01180474"] == "GB"


def test_m5_01_country_filter_only_imports_that_country(client: TestClient, admin: dict[str, str]) -> None:
    body = _upload(client, admin, {"country": "TW"})
    assert body["countries"] == {"TW": 2}
    assert any("已略過" in w["message"] for w in body["warnings"])
    assert body["contacts"]["matched"] == 1  # 法國那筆聯絡人跟著被略過（統編找不到公司）


def test_m5_01_contacts_preview_counts_and_commit(client: TestClient, admin: dict[str, str], db: Session) -> None:
    body = _upload(client, admin, {"country": "TW"})
    c = body["contacts"]
    # 5 筆：台灣 4（1 筆可匯入、1 重複、1 格式錯、1 找不到公司）＋法國 1（被國別篩選略過，算找不到公司）
    assert (c["total"], c["matched"], c["companies"], c["invalid"], c["unmatched"], c["duplicate"]) == (
        5,
        1,
        1,
        1,
        2,
        1,
    )

    res = client.post(f"/api/v1/imports/{body['batch_id']}/commit", headers=admin)
    assert res.status_code == 200, res.text
    assert res.json()["contacts"]["created"] == 1
    contact = db.scalars(select(Contact)).one()
    assert (contact.email, contact.name, contact.title, contact.is_verified) == (
        "buyer@example.com",
        "王小明",
        "採購",
        True,
    )
    assert contact.unsubscribed is False


def test_m5_01_same_tax_id_in_two_countries_are_two_companies(
    client: TestClient, admin: dict[str, str], db: Session
) -> None:
    rows = [_company("12345678", "台灣丙", "TW"), _company("12345678", "英國丙", "GB")]
    buf = io.BytesIO()
    pd.DataFrame(rows).to_excel(buf, index=False)
    res = client.post(
        "/api/v1/imports", files={"file": ("x.xlsx", buf.getvalue(), "application/octet-stream")}, headers=admin
    )
    assert res.status_code == 201 and res.json()["rows_error"] == 0
    assert client.post(f"/api/v1/imports/{res.json()['batch_id']}/commit", headers=admin).status_code == 200
    assert db.scalar(select(func.count()).select_from(Company).where(Company.tax_id == "12345678")) == 2


def test_m5_01_reimport_does_not_duplicate_contacts(client: TestClient, admin: dict[str, str], db: Session) -> None:
    for _ in range(2):
        body = _upload(client, admin, {"country": "TW"})
        client.post(f"/api/v1/imports/{body['batch_id']}/commit", headers=admin)
    assert db.scalar(select(func.count()).select_from(Contact)) == 1
