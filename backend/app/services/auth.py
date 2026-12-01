"""登入：驗證 Microsoft Entra ID 的 access token，並取得或建立 app_user。

- AUTH_MODE=entra：前端用 MSAL 取得 access token，放在 Authorization: Bearer。
  這裡用 Entra 公開的 JWKS 驗證簽章、audience（本系統的 client id）、issuer（公司租用戶）。
- AUTH_MODE=supabase：前端用 supabase-js 以 Email＋密碼登入，送 Supabase 發的 access token（ADR 0011）。
  自助註冊的帳號第一次進來時建立成「待開通」，管理員開通後才能使用。
- AUTH_MODE=dev：前端送 X-Dev-User: <email>，只能在非正式環境使用（config 會擋）。
"""

from dataclasses import dataclass
from functools import lru_cache
from typing import Any

import jwt
from sqlalchemy import null, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.errors import AppError
from app.models import AppUser


@dataclass(frozen=True)
class Identity:
    email: str
    display_name: str
    # 自助註冊（Supabase）來的身分：第一次建立帳號時是待開通
    self_signup: bool = False


@lru_cache
def _jwks_client(tenant_id: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"https://login.microsoftonline.com/{tenant_id}/discovery/v2.0/keys")


def verify_entra_token(token: str, settings: Settings, signing_key: Any = None) -> Identity:
    """驗證 Entra access token。signing_key 只給測試注入用，正式環境從 JWKS 取得。"""
    try:
        key = signing_key or _jwks_client(settings.entra_tenant_id).get_signing_key_from_jwt(token).key
        claims = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            audience=[settings.entra_client_id, f"api://{settings.entra_client_id}"],
            issuer=f"https://login.microsoftonline.com/{settings.entra_tenant_id}/v2.0",
        )
    except jwt.PyJWTError as exc:
        raise AppError("INVALID_TOKEN", "登入已失效，請重新登入", 401) from exc
    email = claims.get("preferred_username") or claims.get("email") or claims.get("upn")
    if not email:
        raise AppError("INVALID_TOKEN", "登入資訊缺少 email", 401)
    return Identity(email=str(email).lower(), display_name=str(claims.get("name") or email))


@lru_cache
def _supabase_jwks_client(supabase_url: str) -> jwt.PyJWKClient:
    return jwt.PyJWKClient(f"{supabase_url}/auth/v1/.well-known/jwks.json")


def verify_supabase_token(token: str, settings: Settings, signing_key: Any = None) -> Identity:
    """驗證 Supabase Auth 的 access token。

    新專案用非對稱金鑰（ES256／RS256，從 JWKS 取公鑰）；舊專案用 HS256 共用密鑰（SUPABASE_JWT_SECRET）。
    signing_key 只給測試注入用。
    """
    base = settings.supabase_url.rstrip("/")
    try:
        if signing_key is not None:
            key, algorithms = signing_key, ["ES256", "RS256", "HS256"]
        elif settings.supabase_jwt_secret:
            key, algorithms = settings.supabase_jwt_secret, ["HS256"]
        else:
            key, algorithms = _supabase_jwks_client(base).get_signing_key_from_jwt(token).key, ["ES256", "RS256"]
        claims = jwt.decode(token, key, algorithms=algorithms, audience="authenticated", issuer=f"{base}/auth/v1")
    except jwt.PyJWTError as exc:
        raise AppError("INVALID_TOKEN", "登入已失效，請重新登入", 401) from exc
    email = claims.get("email")
    if not email:
        raise AppError("INVALID_TOKEN", "登入資訊缺少 email", 401)
    meta = claims.get("user_metadata") or {}
    name = str(meta.get("display_name") or "").strip() if isinstance(meta, dict) else ""
    email = str(email).lower()
    return Identity(email=email, display_name=name[:50] or email.split("@")[0], self_signup=True)


def get_or_create_user(db: Session, identity: Identity, settings: Settings) -> AppUser:
    user = db.scalar(select(AppUser).where(AppUser.email == identity.email))
    if user is None:
        is_admin = identity.email in settings.admin_emails
        user = AppUser(email=identity.email, display_name=identity.display_name, role="admin" if is_admin else "sales")
        if identity.self_signup and not is_admin:
            # 自助註冊：先停用，等管理員開通（F-AUTH-4）
            user.is_active = False
            user.approved_at = null()  # 明確存 NULL，不套資料庫預設的 now()
        db.add(user)
        db.commit()
    if not user.is_active:
        if user.approved_at is None:
            raise AppError("ACCOUNT_PENDING", "帳號已建立，等管理員開通後就能使用", 403)
        raise AppError("USER_DISABLED", "這個帳號已停用，請聯絡管理員", 403)
    return user
