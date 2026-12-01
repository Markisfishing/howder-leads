"""寄信紀錄（L-11b）：寄過信的對象，依收件地址彙整。

資料只讀 v_sent_mail（一封信一列）。業務只看得到自己寄的；主管、管理員看全部，可以篩選業務。
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from sqlalchemy import Select, func, or_, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.domain.send_limits import TAIPEI
from app.models import AppUser, v_sent_mail
from app.services import company_service as company_svc

v = v_sent_mail.c


@dataclass(frozen=True)
class SentFilter:
    search: str | None = None  # 收件地址、收件人、公司名稱
    sender_id: int | None = None  # 只有主管能用
    mail_mode: str | None = None  # sandbox / live；None = 全部
    sent_from: date | None = None  # 台灣日期
    sent_to: date | None = None
    email_key: str | None = None  # 單一收件者的寄信明細
    page: int = 1
    page_size: int = 30


def _scoped(user: AppUser, f: SentFilter) -> Select[Any]:
    q = select(v_sent_mail)
    if not company_svc.is_manager(user):
        q = q.where(v.sender_id == user.user_id)
    elif f.sender_id is not None:
        q = q.where(v.sender_id == f.sender_id)
    if f.mail_mode is not None:
        q = q.where(v.mail_mode == f.mail_mode)
    if f.search:
        like = f"%{f.search}%"
        q = q.where(or_(v.to_email.ilike(like), v.to_name.ilike(like), v.company_name.ilike(like)))
    if f.sent_from is not None:
        q = q.where(v.sent_at >= datetime.combine(f.sent_from, datetime.min.time(), TAIPEI))
    if f.sent_to is not None:
        q = q.where(v.sent_at < datetime.combine(f.sent_to + timedelta(days=1), datetime.min.time(), TAIPEI))
    if f.email_key is not None:
        q = q.where(v.email_key == f.email_key.strip().lower())
    return q


def list_recipients(db: Session, user: AppUser, f: SentFilter) -> tuple[list[dict[str, Any]], int, int]:
    """回傳 (每個收件地址一列，收件者總數，信件總數)。最近寄過的排前面。

    每列是最近一封信的資料（公司、收件人、案件…），加上寄過幾封、第一次與最近一次寄出時間。
    """
    sub = _scoped(user, f).subquery()
    agg = (
        select(
            sub.c.email_key,
            func.count().label("send_count"),
            func.min(sub.c.sent_at).label("first_sent_at"),
            func.max(sub.c.sent_at).label("last_sent_at"),
        )
        .group_by(sub.c.email_key)
        .subquery()
    )
    latest = (
        select(sub)
        .ext(distinct_on(sub.c.email_key))
        .order_by(sub.c.email_key, sub.c.sent_at.desc(), sub.c.message_id.desc())
        .subquery()
    )
    total = int(db.scalar(select(func.count()).select_from(agg)) or 0)
    messages = int(db.scalar(select(func.count()).select_from(sub)) or 0)
    offset = max(f.page - 1, 0) * f.page_size
    rows = db.execute(
        select(latest, agg.c.send_count, agg.c.first_sent_at, agg.c.last_sent_at)
        .join(agg, agg.c.email_key == latest.c.email_key)
        .order_by(agg.c.last_sent_at.desc(), latest.c.email_key)
        .offset(offset)
        .limit(f.page_size)
    ).mappings()
    return [dict(r) for r in rows], total, messages


def list_messages(db: Session, user: AppUser, email_key: str, limit: int = 100) -> list[dict[str, Any]]:
    """單一收件地址的寄信明細（新到舊）；只包含使用者看得到的信。"""
    q = _scoped(user, SentFilter(email_key=email_key)).order_by(v.sent_at.desc(), v.message_id.desc()).limit(limit)
    return [dict(r) for r in db.execute(q).mappings()]
