"""客戶回信自動記到案件（F-TRK-1，2026-12-01 決定：自動記錄並自動改狀態）。

流程：用 IMAP 讀共用信箱（寄信用的同一個 Gmail）最近幾天的信 → 比對案件 → 在案件時間軸記一筆「已回覆」
→ 案件與公司狀態往「已回覆」走。同一封信用 Message-ID 去重（inbound_email），重複檢查不會重複記錄。

比對順序：① 回信的 In-Reply-To／References 對得到我們寄出的信 ② 寄件者 Email 是某個進行中案件公司的聯絡人。
退信、自動回覆、自己寄的信只記為「略過」，不動案件。已結案的案件不再改動。
"""

import email
import email.policy
import imaplib
import logging
import time
from collections.abc import Callable
from datetime import datetime, timedelta
from email.header import decode_header, make_header
from email.message import EmailMessage as MimeMessage
from email.utils import getaddresses, parsedate_to_datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain import case_rules, reply_rules
from app.domain.reply_rules import InboundMail
from app.models import CaseUpdate, Contact, EmailMessage, InboundEmail, SalesCase
from app.services import company_service as company_svc
from app.services import sentiment_service

log = logging.getLogger("howder.reply")
MAX_FETCH = 200  # 一次最多處理幾封，避免信箱很滿時超過函式時限
MIN_INTERVAL_SECONDS = 60.0
_last_check = 0.0

Fetcher = Callable[[Settings, datetime], list[InboundMail]]


def enabled(settings: Settings) -> bool:
    return (
        settings.mail_mode == "live"
        and settings.mail_transport == "smtp"
        and bool(settings.smtp_username and settings.smtp_password and settings.imap_host)
    )


def _text(value: str) -> str:
    return str(make_header(decode_header(value))) if value else ""


def _body(msg: MimeMessage) -> str:
    part = msg.get_body(preferencelist=("plain",))
    if part is None:
        return ""
    try:
        return str(part.get_content())  # type: ignore[attr-defined]
    except (LookupError, UnicodeDecodeError):
        return ""


def parse_message(raw: bytes) -> InboundMail | None:
    msg = email.message_from_bytes(raw, policy=email.policy.default)
    assert isinstance(msg, MimeMessage)
    message_id = str(msg.get("Message-ID") or "").strip()
    addrs = getaddresses([str(msg.get("From") or "")])
    if not message_id or not addrs or not addrs[0][1]:
        return None
    refs = f"{msg.get('In-Reply-To') or ''} {msg.get('References') or ''}".split()
    try:
        received = parsedate_to_datetime(str(msg.get("Date"))) if msg.get("Date") else None
    except (TypeError, ValueError):
        received = None
    precedence = str(msg.get("Precedence") or "").lower()
    auto = str(msg.get("Auto-Submitted") or "no").lower() != "no" or precedence in {"bulk", "auto_reply", "junk"}
    return InboundMail(
        rfc_message_id=message_id,
        from_email=addrs[0][1].lower(),
        subject=_text(str(msg.get("Subject") or "")),
        body_text=_body(msg),
        received_at=received,
        references=tuple(refs),
        is_auto=auto,
    )


def fetch_imap(settings: Settings, since: datetime) -> list[InboundMail]:
    """讀共用信箱 INBOX 自 since 以來的信（只讀、不改已讀狀態）。"""
    out: list[InboundMail] = []
    box = imaplib.IMAP4_SSL(settings.imap_host, settings.imap_port, timeout=settings.smtp_timeout_seconds)
    try:
        box.login(settings.smtp_username, settings.smtp_password)
        box.select("INBOX", readonly=True)
        _, data = box.search(None, "SINCE", since.strftime("%d-%b-%Y"))
        ids = (data[0] or b"").split()[-MAX_FETCH:]
        for num in ids:
            _, parts = box.fetch(num.decode(), "(BODY.PEEK[])")
            raw = next((p[1] for p in parts if isinstance(p, tuple)), None)
            parsed = parse_message(raw) if raw else None
            if parsed:
                out.append(parsed)
    finally:
        try:
            box.logout()
        except (imaplib.IMAP4.error, OSError):
            pass
    return out


def _match_case(db: Session, mail: InboundMail) -> SalesCase | None:
    if mail.references:
        case = db.scalar(
            select(SalesCase)
            .join(EmailMessage, EmailMessage.message_id == SalesCase.message_id)
            .where(EmailMessage.graph_message_id.in_(mail.references))
            .order_by(SalesCase.case_id.desc())
        )
        if case:
            return case
    return db.scalar(
        select(SalesCase)
        .join(Contact, Contact.company_id == SalesCase.company_id)
        .where(SalesCase.closed_at.is_(None), Contact.email.ilike(mail.from_email))
        .order_by(SalesCase.case_id.desc())
    )


def _record(db: Session, mail: InboundMail, case: SalesCase, now: datetime) -> None:
    status = "replied" if "replied" in case_rules.CASE_TRANSITIONS[case.status] else case.status
    subject = mail.subject.strip() or "（無主旨）"
    note = f"客戶來信回覆：{subject}\n{reply_rules.reply_excerpt(mail.body_text)}".strip()
    contact_id = db.scalar(
        select(Contact.contact_id).where(Contact.company_id == case.company_id, Contact.email.ilike(mail.from_email))
    )
    update = CaseUpdate(
        case_id=case.case_id,
        user_id=None,
        channel="email",
        contact_id=contact_id or case.contact_id,
        result=status,
        note=note,
        created_at=mail.received_at or now,
    )
    db.add(update)
    db.flush()
    company = company_svc.get_company(db, case.company_id)
    if status != case.status:
        case.status = status
        target = case_rules.company_target(status)
        label = case_rules.RESULT_LABELS[status]
        for step in case_rules.company_path(company.status, target) if target else []:
            company_svc.change_status(db, company, step, None, f"案件 {case.case_no} 客戶回信：{label}")
    case.last_update_at = now
    company_svc.log(db, company, None, "case_update", to_value=f"case:{case.case_id}:{status}", note="自動記錄客戶回信")
    sentiment_service.enqueue(db, update, None)


def process(db: Session, mails: list[InboundMail], settings: Settings, now: datetime) -> dict[str, int]:
    """把信件逐封處理、每封各自 commit。回傳各結果的封數。"""
    counts = {"recorded": 0, "ignored": 0, "unmatched": 0, "case_closed": 0, "duplicate": 0}
    ids = [m.rfc_message_id for m in mails]
    seen = set(db.scalars(select(InboundEmail.rfc_message_id).where(InboundEmail.rfc_message_id.in_(ids))))
    for mail in sorted(mails, key=lambda m: m.received_at or now):
        if mail.rfc_message_id in seen:
            counts["duplicate"] += 1
            continue
        seen.add(mail.rfc_message_id)
        case = None
        if reply_rules.is_ignorable(mail, settings.smtp_username):
            outcome = "ignored"
        else:
            case = _match_case(db, mail)
            if case is None:
                outcome = "unmatched"
            elif case.closed_at is not None:
                outcome = "case_closed"
            else:
                _record(db, mail, case, now)
                outcome = "recorded"
        db.add(
            InboundEmail(
                rfc_message_id=mail.rfc_message_id,
                case_id=case.case_id if case else None,
                from_email=mail.from_email,
                subject=mail.subject[:300],
                outcome=outcome,
            )
        )
        db.commit()
        counts[outcome] += 1
    return counts


def sync_replies(
    db: Session, settings: Settings, now: datetime, fetcher: Fetcher = fetch_imap, *, force: bool = False
) -> dict[str, int] | None:
    """檢查信箱並記錄。沒開啟（非 live＋smtp）或離上次檢查不到 1 分鐘回傳 None；連線失敗只記 log，不影響呼叫端。"""
    global _last_check  # noqa: PLW0603
    if not enabled(settings):
        return None
    if not force and time.monotonic() - _last_check < MIN_INTERVAL_SECONDS:
        return None
    _last_check = time.monotonic()
    try:
        mails = fetcher(settings, now - timedelta(days=settings.reply_lookback_days))
    except (imaplib.IMAP4.error, OSError) as e:
        log.warning("讀取回信失敗：%s", type(e).__name__)
        return None
    return process(db, mails, settings, now)
