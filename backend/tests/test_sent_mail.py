"""寄信紀錄（L-11b、L-11d）：寄過信的對象、權限、模式篩選、同一個 email 的寄送防呆。

全部用假的寄信實作與 @example.com 假資料。
"""

from datetime import UTC, datetime, timedelta

from sqlalchemy import text, update

from app.models import Company, EmailMessage
from tests.test_campaigns import World
from tests.test_cases import _send


def _list(world: World, headers: dict[str, str] | None = None, **params: object) -> dict:  # type: ignore[type-arg]
    res = world.client.get("/api/v1/sent-mail", params=params, headers=headers or world.sales1)
    assert res.status_code == 200, res.text
    return dict(res.json())


def _reapprove(world: World, company_id: int, days_ago: int) -> None:
    """把公司改回已通過、信改成 days_ago 天前寄的，才能再寄一次。"""
    world.db.execute(update(Company).where(Company.company_id == company_id).values(status="approved"))
    world.db.execute(update(EmailMessage).values(sent_at=datetime.now(UTC) - timedelta(days=days_ago)))
    world.db.execute(text("UPDATE sales_case SET status = 'lost', closed_at = now()"))
    world.db.commit()


def test_l_11b_lists_recipients_with_snapshot(world: World) -> None:
    _send(world, 2)
    out = _list(world)
    assert out["total"] == 2 and out["messages"] == 2
    emails = {r["to_email"] for r in out["items"]}
    assert emails == {"buyer0@example.com", "buyer1@example.com"}
    row = out["items"][0]
    assert row["send_count"] == 1 and row["mail_mode"] == "sandbox"
    assert row["case_no"].startswith("C-") and row["case_status"] == "sent"
    assert row["campaign_name"] == "測試批次" and row["subject"]


def test_l_11b_sales_sees_only_own_and_manager_can_filter(world: World) -> None:
    _send(world)
    assert _list(world, world.sales2)["items"] == []
    assert _list(world, world.manager)["total"] == 1
    sales1_id = _list(world, world.manager)["items"][0]["sender_id"]
    assert _list(world, world.manager, sender=sales1_id)["total"] == 1
    assert _list(world, world.manager, sender=sales1_id + 999)["total"] == 0
    # 業務帶 sender 參數也只看得到自己的
    assert _list(world, world.sales2, sender=sales1_id)["items"] == []


def test_l_11b_filter_by_mode_and_search(world: World) -> None:
    _send(world, 2)
    assert _list(world, mode="sandbox")["total"] == 2
    assert _list(world, mode="live")["total"] == 0
    assert _list(world, q="BUYER1")["total"] == 1
    assert world.client.get("/api/v1/sent-mail", params={"mode": "x"}, headers=world.sales1).status_code == 422


def test_l_11b_same_recipient_grouped_with_history(world: World) -> None:
    [company] = _send(world)
    _reapprove(world, company, days_ago=30)
    _send(world)
    out = _list(world)
    assert out["total"] == 1 and out["messages"] == 2
    row = out["items"][0]
    assert row["send_count"] == 2 and row["first_sent_at"] < row["last_sent_at"]
    hist = world.client.get(f"/api/v1/sent-mail/{row['message_id']}/history", headers=world.sales1)
    assert hist.status_code == 200
    assert [h["sent_at"] for h in hist.json()] == sorted((h["sent_at"] for h in hist.json()), reverse=True)
    assert len(hist.json()) == 2
    # 別的業務看不到
    res = world.client.get(f"/api/v1/sent-mail/{row['message_id']}/history", headers=world.sales2)
    assert res.status_code == 404 and res.json()["error"]["code"] == "SENT_MAIL_NOT_FOUND"


def test_l_11b_same_email_at_other_company_recently_sent_is_excluded(world: World) -> None:
    """同一個人掛在兩家公司：寄給 A 公司後 14 天內，B 公司填同一個 email 也要擋下。"""
    _send(world)
    b = world.ids["10000002"]
    body = {
        "name": "第二批",
        "template_id": world.template_id,
        "targets": [{"company_id": b, "email": "BUYER0@example.com"}],
    }
    res = world.client.post("/api/v1/campaigns", json=body, headers=world.sales1)
    assert res.status_code == 422, res.text
    assert "天內已經寄過" in res.json()["error"]["message"]


def test_l_11d_candidates_show_last_sent(world: World) -> None:
    [company] = _send(world)
    _reapprove(world, company, days_ago=30)
    rows = {r["company_id"]: r for r in world.client.get("/api/v1/campaigns/candidates", headers=world.sales1).json()}
    assert rows[company]["sent_count"] == 1 and rows[company]["last_sent_at"] is not None
    assert rows[company]["reasons"] == []  # 超過 14 天，可以再寄，只是標示寄過
    other = world.ids["10000002"]
    assert rows[other]["sent_count"] == 0 and rows[other]["last_sent_at"] is None
