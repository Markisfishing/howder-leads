"""客戶回信的判斷規則（純 Python）：怎麼算自動回覆／退信、怎麼抓出客戶真正寫的內容。"""

import re
from dataclasses import dataclass
from datetime import datetime

MAX_NOTE_CHARS = 500
_BOUNCE_SENDERS = ("mailer-daemon", "postmaster")
_AUTO_SUBJECT = re.compile(
    r"(out of office|automatic reply|auto[- ]?reply|autoreply|自動回覆|自动回复|不在辦公室|休假通知|undeliverable|delivery status|退信|無法投遞)",
    re.I,
)
# 引用原信的起點：從這一行開始都不是客戶這次寫的
_QUOTE_START = re.compile(
    r"^(>|On .{5,120}wrote:|.{0,60}(寫道|写道)[:：]|-{2,}\s*(Original Message|原始郵件|原始邮件)|寄件者[:：]|From:\s)",
    re.I,
)


@dataclass(frozen=True)
class InboundMail:
    rfc_message_id: str
    from_email: str
    subject: str
    body_text: str
    received_at: datetime | None
    references: tuple[str, ...]  # In-Reply-To 加 References 裡的 Message-ID
    is_auto: bool  # 標頭顯示是機器寄的（Auto-Submitted、Precedence）


def is_ignorable(mail: InboundMail, own_address: str) -> bool:
    """退信、自動回覆、自己寄的信：不算客戶回覆。"""
    sender = mail.from_email.lower()
    if sender == own_address.lower() or any(sender.startswith(b) for b in _BOUNCE_SENDERS):
        return True
    return mail.is_auto or bool(_AUTO_SUBJECT.search(mail.subject or ""))


def reply_excerpt(body_text: str) -> str:
    """只留客戶這次寫的內容（去掉引用的原信以下），最多 MAX_NOTE_CHARS 字。"""
    lines: list[str] = []
    for line in body_text.replace("\r\n", "\n").split("\n"):
        if _QUOTE_START.match(line.strip()):
            break
        lines.append(line.rstrip())
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    return text[:MAX_NOTE_CHARS]
