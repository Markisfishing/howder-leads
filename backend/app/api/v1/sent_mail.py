"""寄信紀錄：寄過信的對象（L-11b）。

業務只看得到自己寄的；主管、管理員看全部，可以用 sender 篩選業務。
單一收件者的明細用 message_id 查（不把 email 放進網址，避免出現在存取 log，CLAUDE.md 第 8 節）。
"""

from datetime import date, datetime
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import current_user
from app.db import get_db
from app.domain.company_rules import DomainError
from app.models import AppUser, v_sent_mail
from app.services import sent_mail_service
from app.services.sent_mail_service import SentFilter

router = APIRouter()


class SentMailOut(BaseModel):
    message_id: int
    sent_at: datetime
    sender_id: int
    sender_name: str | None
    mail_mode: str
    transport: str | None
    to_email: str
    to_name: str | None
    subject: str
    company_id: int
    company_name: str
    contact_id: int | None
    unsubscribed: bool
    campaign_id: int
    campaign_name: str
    case_id: int | None
    case_no: str | None
    case_status: str | None


class RecipientOut(SentMailOut):
    """一個收件地址一列：最近一封信的資料，加上寄過幾封。"""

    send_count: int
    first_sent_at: datetime
    last_sent_at: datetime


class RecipientList(BaseModel):
    items: list[RecipientOut]
    total: int  # 收件者數
    messages: int  # 信件數
    page: int
    page_size: int


@router.get("/sent-mail", response_model=RecipientList)
def list_recipients(
    q: str | None = Query(default=None, max_length=100),
    sender: int | None = None,
    mode: Literal["sandbox", "live"] | None = None,
    sent_from: date | None = None,
    sent_to: date | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=30, ge=1, le=100),
    user: AppUser = Depends(current_user),
    db: Session = Depends(get_db),
) -> RecipientList:
    f = SentFilter(
        search=q.strip() or None if q else None,
        sender_id=sender,
        mail_mode=mode,
        sent_from=sent_from,
        sent_to=sent_to,
        page=page,
        page_size=page_size,
    )
    rows, total, messages = sent_mail_service.list_recipients(db, user, f)
    return RecipientList(
        items=[RecipientOut.model_validate(r) for r in rows],
        total=total,
        messages=messages,
        page=page,
        page_size=page_size,
    )


@router.get("/sent-mail/{message_id}/history", response_model=list[SentMailOut])
def recipient_history(
    message_id: int, user: AppUser = Depends(current_user), db: Session = Depends(get_db)
) -> list[SentMailOut]:
    """這封信的收件地址所有寄過的信（新到舊），只含使用者看得到的。"""
    key = db.scalar(select(v_sent_mail.c.email_key).where(v_sent_mail.c.message_id == message_id))
    rows = sent_mail_service.list_messages(db, user, key) if key else []
    if not any(r["message_id"] == message_id for r in rows):
        raise DomainError("SENT_MAIL_NOT_FOUND", "找不到這封寄出的信", 404)
    return [SentMailOut.model_validate(r) for r in rows]
