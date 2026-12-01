"""使用者：/me 與管理員的使用者管理。"""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.deps import current_user, require_admin
from app.db import get_db
from app.errors import AppError
from app.models import ActivityLog, AppUser

router = APIRouter()


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    user_id: int
    email: str
    display_name: str
    role: str
    is_active: bool
    # 自助註冊還沒開通（ADR 0011）
    is_pending: bool
    created_at: datetime


class UserPatch(BaseModel):
    role: Literal["sales", "manager", "admin"] | None = None
    is_active: bool | None = None


@router.get("/me", response_model=UserOut)
def me(user: AppUser = Depends(current_user)) -> AppUser:
    return user


@router.get("/admin/users", response_model=list[UserOut])
def list_users(_: AppUser = Depends(require_admin), db: Session = Depends(get_db)) -> list[AppUser]:
    return list(db.scalars(select(AppUser).order_by(AppUser.user_id)))


@router.patch("/admin/users/{user_id}", response_model=UserOut)
def update_user(
    user_id: int,
    body: UserPatch,
    admin: AppUser = Depends(require_admin),
    db: Session = Depends(get_db),
) -> AppUser:
    user = db.get(AppUser, user_id)
    if user is None:
        raise AppError("USER_NOT_FOUND", "找不到這個使用者", 404)
    if user.user_id == admin.user_id and (body.role not in (None, "admin") or body.is_active is False):
        raise AppError("CANNOT_DEMOTE_SELF", "不能移除自己的管理員權限", 409)
    if body.role is not None and body.role != user.role:
        db.add(
            ActivityLog(
                user_id=admin.user_id,
                action="user_role",
                from_value=user.role,
                to_value=body.role,
                note=f"user_id={user.user_id}",
            )
        )
        user.role = body.role
    if body.is_active is not None and body.is_active != user.is_active:
        if body.is_active and user.approved_at is None:
            # 開通自助註冊的帳號（F-AUTH-5）
            user.approved_at = func.now()
            action = "user_approve"
        else:
            action = "user_enable" if body.is_active else "user_disable"
        db.add(ActivityLog(user_id=admin.user_id, action=action, note=f"user_id={user.user_id}"))
        user.is_active = body.is_active
    db.commit()
    return user
