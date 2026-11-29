"""郵件模板（M2-02a）。讀取所有登入者都可以（建立批次要選模板），修改只有 admin。

公司 DM（migration 0018）：POST /templates/dm 上傳 PDF → 存模板時帶 dm_attachment_id；寄信時當附件寄出。
"""

from datetime import datetime
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import current_user, require_admin
from app.db import get_db
from app.domain import template_rules
from app.models import AppUser, Campaign, EmailTemplate, MailAttachment
from app.services import template_service as svc

router = APIRouter()


class DmOut(BaseModel):
    attachment_id: int
    file_name: str
    size_bytes: int

    @classmethod
    def of(cls, dm: MailAttachment) -> "DmOut":
        return cls(attachment_id=dm.attachment_id, file_name=dm.file_name, size_bytes=dm.size_bytes)


class TemplateOut(BaseModel):
    template_id: int
    family_id: int
    name: str
    version: int
    is_active: bool
    subject: str
    body_text: str
    created_at: datetime
    usage_count: int = 0
    dm: DmOut | None = None

    @classmethod
    def of(cls, t: EmailTemplate, usage_count: int = 0, dm: MailAttachment | None = None) -> "TemplateOut":
        return cls(
            template_id=t.template_id,
            family_id=t.family_id or t.template_id,
            name=t.name,
            version=t.version,
            is_active=t.is_active,
            subject=t.subject,
            body_text=t.body_text,
            created_at=t.created_at,
            usage_count=usage_count,
            dm=DmOut.of(dm) if dm else None,
        )

    @classmethod
    def many(
        cls, db: Session, templates: list[EmailTemplate], usage: dict[int, int] | None = None
    ) -> "list[TemplateOut]":
        """一次查出這些模板的 DM，避免每份模板各查一次。"""
        dms = svc.dms_for(db, templates)
        usage = usage or {}
        return [cls.of(t, usage.get(t.template_id, 0), dms.get(t.dm_attachment_id or 0)) for t in templates]

    @classmethod
    def one(cls, db: Session, t: EmailTemplate) -> "TemplateOut":
        return cls.many(db, [t])[0]


class TemplateBody(BaseModel):
    name: str = Field(max_length=100)
    subject: str = Field(max_length=template_rules.SUBJECT_MAX)
    body_text: str = Field(max_length=template_rules.BODY_MAX)
    # 修改時沒帶這個欄位 = 沿用目前的 DM；帶 null = 拿掉 DM
    dm_attachment_id: int | None = None


class PreviewBody(BaseModel):
    subject: str = Field(max_length=template_rules.SUBJECT_MAX)
    body_text: str = Field(max_length=template_rules.BODY_MAX)


class PreviewOut(BaseModel):
    subject: str
    body_text: str
    body_html: str


class Variable(BaseModel):
    name: str
    label: str
    required: bool


@router.get("/templates", response_model=list[TemplateOut])
def list_templates(_: AppUser = Depends(current_user), db: Session = Depends(get_db)) -> list[TemplateOut]:
    templates = svc.list_active(db)
    rows = db.execute(
        select(Campaign.template_id, func.count())
        .where(Campaign.template_id.is_not(None))
        .group_by(Campaign.template_id)
    ).all()
    usage = {tid: int(n) for tid, n in rows if tid is not None}
    return TemplateOut.many(db, templates, usage)


@router.get("/templates/variables", response_model=list[Variable])
def list_variables(_: AppUser = Depends(current_user)) -> list[Variable]:
    return [Variable(name=k, label=v, required=k == "unsubscribe") for k, v in template_rules.VARIABLES.items()]


@router.post("/templates/preview", response_model=PreviewOut)
def preview_template(body: PreviewBody, user: AppUser = Depends(require_admin)) -> PreviewOut:
    subject, text, html_body = svc.preview(user, body.subject, body.body_text)
    return PreviewOut(subject=subject, body_text=text, body_html=html_body)


@router.post("/templates/dm", response_model=DmOut, status_code=201)
async def upload_dm(
    file: UploadFile = File(...), user: AppUser = Depends(require_admin), db: Session = Depends(get_db)
) -> DmOut:
    data = await file.read(template_rules.DM_MAX_BYTES + 1)  # 多讀 1 byte 才知道有沒有超過
    return DmOut.of(svc.upload_dm(db, user, file.filename or "", data))


@router.get("/templates/dm/{attachment_id}")
def download_dm(attachment_id: int, _: AppUser = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    """看 DM 內容（業務審稿時確認會附上哪份 DM）。中文檔名用 RFC 5987 的 filename*。"""
    dm = svc.get_dm(db, attachment_id)
    disposition = "inline; filename=\"dm.pdf\"; filename*=UTF-8''" + quote(dm.file_name)
    return Response(
        content=dm.data,
        media_type=dm.content_type,
        headers={"Content-Disposition": disposition, "X-Content-Type-Options": "nosniff"},
    )


@router.get("/templates/{template_id}", response_model=TemplateOut)
def get_template(template_id: int, _: AppUser = Depends(current_user), db: Session = Depends(get_db)) -> TemplateOut:
    return TemplateOut.one(db, svc.get_template(db, template_id))


@router.get("/templates/{template_id}/versions", response_model=list[TemplateOut])
def template_versions(
    template_id: int, _: AppUser = Depends(require_admin), db: Session = Depends(get_db)
) -> list[TemplateOut]:
    return TemplateOut.many(db, svc.list_versions(db, svc.get_template(db, template_id)))


@router.post("/templates", response_model=TemplateOut, status_code=201)
def create_template(
    body: TemplateBody, user: AppUser = Depends(require_admin), db: Session = Depends(get_db)
) -> TemplateOut:
    t = svc.create(
        db, user, name=body.name, subject=body.subject, body_text=body.body_text, dm_attachment_id=body.dm_attachment_id
    )
    return TemplateOut.one(db, t)


@router.put("/templates/{template_id}", response_model=TemplateOut)
def update_template(
    template_id: int, body: TemplateBody, user: AppUser = Depends(require_admin), db: Session = Depends(get_db)
) -> TemplateOut:
    current = svc.get_template(db, template_id)
    dm = body.dm_attachment_id if "dm_attachment_id" in body.model_fields_set else svc.KEEP_DM
    t = svc.new_version(
        db, user, current, name=body.name, subject=body.subject, body_text=body.body_text, dm_attachment_id=dm
    )
    return TemplateOut.one(db, t)


@router.post("/templates/{template_id}/archive", response_model=TemplateOut)
def archive_template(
    template_id: int, user: AppUser = Depends(require_admin), db: Session = Depends(get_db)
) -> TemplateOut:
    return TemplateOut.one(db, svc.archive(db, user, svc.get_template(db, template_id)))
