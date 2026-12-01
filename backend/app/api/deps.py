"""API 共用相依：資料庫 session、目前使用者、角色檢查。"""

import hmac
from collections.abc import Callable

from fastapi import Depends, Header
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.db import get_db
from app.errors import AppError
from app.models import AppUser
from app.services.auth import Identity, get_or_create_user, verify_entra_token, verify_supabase_token


def current_user(
    authorization: str | None = Header(default=None),
    x_dev_user: str | None = Header(default=None),
    x_demo_password: str | None = Header(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AppUser:
    has_bearer = bool(authorization and authorization.lower().startswith("bearer "))
    # demo 假登入（X-Dev-User）：dev 模式一律用；supabase 模式只在公開 demo 時和 Email 登入並存（ADR 0011）
    if settings.demo_login_enabled and (settings.auth_mode == "dev" or (x_dev_user and not has_bearer)):
        if not x_dev_user:
            raise AppError("UNAUTHORIZED", "請先登入", 401)
        email = x_dev_user.strip().lower()
        needs_password = settings.demo_password and email not in settings.open_demo_emails
        if needs_password and not hmac.compare_digest(x_demo_password or "", settings.demo_password):
            raise AppError("DEMO_PASSWORD_WRONG", "demo 密碼不對", 401)
        identity = Identity(email=email, display_name=email.split("@")[0])
    else:
        if not authorization or not has_bearer:
            raise AppError("UNAUTHORIZED", "請先登入", 401)
        token = authorization[7:]
        if settings.auth_mode == "supabase":
            identity = verify_supabase_token(token, settings)
        else:
            identity = verify_entra_token(token, settings)
    return get_or_create_user(db, identity, settings)


def require_roles(*roles: str) -> Callable[[AppUser], AppUser]:
    def _check(user: AppUser = Depends(current_user)) -> AppUser:
        if user.role not in roles:
            raise AppError("FORBIDDEN", "沒有權限使用這個功能", 403)
        return user

    return _check


require_admin = require_roles("admin")
