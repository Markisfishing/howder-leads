"""客戶回信自動記到案件（F-TRK-1）：比對、去重、略過自動回覆、狀態帶動。全部用假信箱與 @example.com 假資料。"""

from datetime import UTC, datetime

from sqlalchemy import select

from app.domain import reply_rules
from app.domain.reply_rules import InboundMail
from app.models import CaseUpdate, Company, EmailMessage, InboundEmail, SalesCase
from app.services import reply_service
from tests.test_campaigns import World
from tests.test_cases import _send

NOW = datetime(2026, 12, 1, 3, 0, tzinfo=UTC)


def _mail(**kw: object) -> InboundMail:
    base: dict[str, object] = {
        "rfc_message_id": "<reply-1@example.com>",
        "from_email": "buyer0@example.com",
        "subject": "Re: 合作邀請",
        "body_text": "您好，有興趣，請寄報價。\n\n> 原信內容",
        "received_at": NOW,
        "references": (),
        "is_auto": False,
    }
    base.update(kw)
    return InboundMail(**base)  # type: ignore[arg-type]


def _live(world: World) -> object:
    return world.settings.model_copy(
        update={"mail_mode": "live", "mail_transport": "smtp", "smtp_username": "shared@example.com", "smtp_password": "x"}
    )


def test_f_trk_1_reply_by_sender_records_and_moves_status(world: World) -> None:
    [company] = _send(world)
    settings = _live(world)
    counts = reply_service.process(world.db, [_mail()], settings, NOW)  # type: ignore[arg-type]
    assert counts["recorded"] == 1
    case = world.db.scalars(select(SalesCase)).one()
    assert case.status == "replied"
    updates = world.db.scalars(select(CaseUpdate).where(CaseUpdate.case_id == case.case_id).order_by(CaseUpdate.update_id)).all()
    timeline = [(u.channel, u.result, u.user_id) for u in updates]
    assert timeline[-1] == ("email", "replied", None)
    world.db.expire_all()
    assert world.db.get(Company, company).status == "replied"  # type: ignore[union-attr]


def test_f_trk_1_reply_matched_by_message_id_header(world: World) -> None:
    _send(world)
    sent_id = world.db.scalars(select(EmailMessage.graph_message_id)).first()
    mail = _mail(from_email="someone-else@example.com", references=(str(sent_id),))
    assert reply_service.process(world.db, [mail], _live(world), NOW)["recorded"] == 1  # type: ignore[arg-type]


def test_f_trk_1_same_mail_is_not_recorded_twice(world: World) -> None:
    _send(world)
    settings = _live(world)
    reply_service.process(world.db, [_mail()], settings, NOW)  # type: ignore[arg-type]
    again = reply_service.process(world.db, [_mail()], settings, NOW)  # type: ignore[arg-type]
    assert again["duplicate"] == 1 and again["recorded"] == 0
    assert len(world.db.scalars(select(InboundEmail)).all()) == 1


def test_f_trk_1_auto_reply_and_unknown_sender_do_not_touch_case(world: World) -> None:
    _send(world)
    mails = [
        _mail(rfc_message_id="<a@x>", subject="自動回覆：不在辦公室"),
        _mail(rfc_message_id="<b@x>", from_email="mailer-daemon@example.com"),
        _mail(rfc_message_id="<c@x>", from_email="stranger@example.com"),
    ]
    counts = reply_service.process(world.db, mails, _live(world), NOW)  # type: ignore[arg-type]
    assert (counts["ignored"], counts["unmatched"], counts["recorded"]) == (2, 1, 0)
    assert world.db.scalars(select(SalesCase)).one().status == "sent"


def test_f_trk_1_reply_excerpt_drops_quoted_original() -> None:
    text = "好的，下週三可以。\n\nOn Mon, Nov 30, 2026 at 10:00 AM 厚達 <a@b.com> wrote:\n> 邀請內容"
    assert reply_rules.reply_excerpt(text) == "好的，下週三可以。"


def test_f_trk_1_disabled_outside_live_smtp(world: World) -> None:
    called: list[int] = []
    result = reply_service.sync_replies(world.db, world.settings, NOW, lambda *_: called.append(1) or [], force=True)
    assert result is None and not called
