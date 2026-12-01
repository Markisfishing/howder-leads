"""郵件模板管理（M2-02a）：修改就新增版本，舊版保留給已產生的草稿對照。

公司 DM（migration 0018）：先上傳 PDF 拿到 attachment_id，再存進模板版本；寄信時當附件寄出。
"""

import hashlib
from collections.abc import Iterable

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.domain import template_rules
from app.domain.company_rules import DomainError
from app.models import ActivityLog, AppUser, EmailTemplate, MailAttachment

# PUT 沒帶 dm_attachment_id 時沿用目前版本的 DM（舊的前端或腳本不會不小心把 DM 拿掉）
KEEP_DM = object()

# 預覽用的假資料（CLAUDE.md 第 8 節：不用真實聯絡人）
PREVIEW_VALUES = {
    "company_name": "範例科技股份有限公司",
    "contact_name": "王經理",
    "contact_title": "採購經理",
    "industry": "工業自動化與機械設備",
    "sender_email": "sales@example.com",
    "ai_paragraph": "",
}


def get_template(db: Session, template_id: int) -> EmailTemplate:
    t = db.get(EmailTemplate, template_id)
    if t is None:
        raise DomainError("TEMPLATE_NOT_FOUND", "找不到這份模板", 404)
    return t


def list_active(db: Session) -> list[EmailTemplate]:
    return list(db.scalars(select(EmailTemplate).where(EmailTemplate.is_active).order_by(EmailTemplate.name)))


def list_versions(db: Session, template: EmailTemplate) -> list[EmailTemplate]:
    return list(
        db.scalars(
            select(EmailTemplate)
            .where(EmailTemplate.family_id == template.family_id)
            .order_by(EmailTemplate.version.desc())
        )
    )


def _log(db: Session, user: AppUser, action: str, t: EmailTemplate) -> None:
    db.add(ActivityLog(user_id=user.user_id, action=action, to_value=f"template:{t.template_id}", note=f"v{t.version}"))


def _check(name: str, subject: str, body_text: str) -> None:
    if not name.strip():
        raise DomainError("TEMPLATE_NAME_REQUIRED", "模板名稱不能空白", 422)
    template_rules.validate_template(subject, body_text)


# ---------- 公司 DM ----------
def upload_dm(db: Session, user: AppUser, file_name: str, data: bytes) -> MailAttachment:
    name = template_rules.validate_dm(file_name, data)
    dm = MailAttachment(
        file_name=name,
        content_type=template_rules.DM_CONTENT_TYPE,
        size_bytes=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
        data=data,
        uploaded_by=user.user_id,
    )
    db.add(dm)
    db.flush()
    db.add(ActivityLog(user_id=user.user_id, action="dm_upload", to_value=f"attachment:{dm.attachment_id}"))
    db.commit()
    return dm


def get_dm(db: Session, attachment_id: int) -> MailAttachment:
    dm = db.get(MailAttachment, attachment_id)
    if dm is None:
        raise DomainError("DM_NOT_FOUND", "找不到這份 DM", 404)
    return dm


def dms_for(db: Session, templates: Iterable[EmailTemplate]) -> dict[int, MailAttachment]:
    """一次查出多份模板用到的 DM（不載入檔案內容）。"""
    ids = {t.dm_attachment_id for t in templates if t.dm_attachment_id}
    if not ids:
        return {}
    rows = db.scalars(select(MailAttachment).where(MailAttachment.attachment_id.in_(ids)))
    return {dm.attachment_id: dm for dm in rows}


def _dm_id(db: Session, dm_attachment_id: int | None) -> int | None:
    return None if dm_attachment_id is None else get_dm(db, dm_attachment_id).attachment_id


def create(
    db: Session, user: AppUser, *, name: str, subject: str, body_text: str, dm_attachment_id: int | None = None
) -> EmailTemplate:
    _check(name, subject, body_text)
    t = EmailTemplate(
        name=name.strip(),
        subject=subject.strip(),
        body_text=body_text.strip(),
        body_html=template_rules.text_to_html(body_text),
        version=1,
        is_active=True,
        created_by=user.user_id,
        dm_attachment_id=_dm_id(db, dm_attachment_id),
    )
    db.add(t)
    db.flush()
    t.family_id = t.template_id
    _log(db, user, "template_create", t)
    db.commit()
    return t


def new_version(
    db: Session,
    user: AppUser,
    current: EmailTemplate,
    *,
    name: str,
    subject: str,
    body_text: str,
    dm_attachment_id: int | None | object = KEEP_DM,
) -> EmailTemplate:
    """修改模板：舊版改成停用，新增一列 version + 1。只能從啟用中的版本修改。

    dm_attachment_id：KEEP_DM 沿用目前的 DM、None 拿掉 DM、數字換成那份 DM。
    """
    if not current.is_active:
        raise DomainError("TEMPLATE_NOT_ACTIVE", "只能修改目前使用中的版本", 409)
    _check(name, subject, body_text)
    if dm_attachment_id is KEEP_DM:
        dm_id = current.dm_attachment_id
    else:
        dm_id = _dm_id(db, dm_attachment_id if isinstance(dm_attachment_id, int) else None)
    if (
        name.strip() == current.name
        and subject.strip() == current.subject
        and body_text.strip() == current.body_text
        and dm_id == current.dm_attachment_id
    ):
        return current  # 內容完全沒變：不新增版本，避免版本號憑空往上跳
    latest = db.scalar(select(func.max(EmailTemplate.version)).where(EmailTemplate.family_id == current.family_id))
    current.is_active = False
    db.flush()  # 先停用舊版，部分唯一索引才不會衝突
    t = EmailTemplate(
        family_id=current.family_id,
        name=name.strip(),
        language=current.language,
        subject=subject.strip(),
        body_text=body_text.strip(),
        body_html=template_rules.text_to_html(body_text),
        version=(latest or 0) + 1,
        is_active=True,
        created_by=user.user_id,
        dm_attachment_id=dm_id,
    )
    db.add(t)
    db.flush()
    _log(db, user, "template_update", t)
    db.commit()
    return t


def archive(db: Session, user: AppUser, current: EmailTemplate) -> EmailTemplate:
    """停用整份模板（軟刪除）：之後建立批次時選不到，已產生的草稿不受影響。"""
    if not current.is_active:
        raise DomainError("TEMPLATE_NOT_ACTIVE", "這個版本已經停用", 409)
    current.is_active = False
    _log(db, user, "template_archive", current)
    db.commit()
    return current


def preview(user: AppUser, subject: str, body_text: str) -> tuple[str, str, str]:
    """用假資料渲染，回傳 (主旨, 純文字, HTML)。"""
    template_rules.validate_template(subject, body_text)
    values = {**PREVIEW_VALUES, "sender_name": user.display_name}
    out_subject, out_body = template_rules.render(subject, body_text, values)
    return out_subject, out_body, template_rules.text_to_html(out_body)
