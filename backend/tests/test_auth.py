"""登入與權限（M1-12 ~ M1-14）。"""

import time
from collections.abc import Callable, Iterator

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.errors import AppError
from app.models import ActivityLog
from app.services.auth import verify_entra_token, verify_supabase_token

Headers = Callable[[str], dict[str, str]]


def test_me_requires_login(client: TestClient) -> None:
    res = client.get("/api/v1/me")
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHORIZED"


def test_me_creates_sales_user_on_first_login(client: TestClient, as_user: Headers) -> None:
    res = client.get("/api/v1/me", headers=as_user("sales1@example.com"))
    assert res.status_code == 200
    body = res.json()
    assert body["email"] == "sales1@example.com"
    assert body["role"] == "sales"


def test_bootstrap_admin_email_gets_admin_role(client: TestClient, as_user: Headers) -> None:
    assert client.get("/api/v1/me", headers=as_user("admin@example.com")).json()["role"] == "admin"


def test_sales_cannot_call_admin_api(client: TestClient, as_user: Headers) -> None:
    res = client.get("/api/v1/admin/users", headers=as_user("sales1@example.com"))
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "FORBIDDEN"


def test_admin_can_change_role_and_disable_user(client: TestClient, as_user: Headers) -> None:
    admin = as_user("admin@example.com")
    uid = client.get("/api/v1/me", headers=as_user("sales1@example.com")).json()["user_id"]
    res = client.patch(f"/api/v1/admin/users/{uid}", json={"role": "manager"}, headers=admin)
    assert res.json()["role"] == "manager"
    client.patch(f"/api/v1/admin/users/{uid}", json={"is_active": False}, headers=admin)
    res = client.get("/api/v1/me", headers=as_user("sales1@example.com"))
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "USER_DISABLED"


def test_admin_cannot_demote_self(client: TestClient, as_user: Headers) -> None:
    admin = as_user("admin@example.com")
    uid = client.get("/api/v1/me", headers=admin).json()["user_id"]
    res = client.patch(f"/api/v1/admin/users/{uid}", json={"role": "sales"}, headers=admin)
    assert res.status_code == 409


# ---------- Entra token 驗證（用自己產生的金鑰模擬，不連網）----------
TENANT = "11111111-1111-1111-1111-111111111111"
CLIENT = "22222222-2222-2222-2222-222222222222"


@pytest.fixture(scope="module")
def rsa_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _token(key: rsa.RSAPrivateKey, **overrides: object) -> str:
    claims: dict[str, object] = {
        "aud": CLIENT,
        "iss": f"https://login.microsoftonline.com/{TENANT}/v2.0",
        "exp": int(time.time()) + 600,
        "preferred_username": "Sales.One@Example.com",
        "name": "業務一號",
    }
    claims.update(overrides)
    return jwt.encode(claims, key, algorithm="RS256")


def _settings() -> Settings:
    return Settings(env="test", auth_mode="entra", entra_tenant_id=TENANT, entra_client_id=CLIENT)


def test_entra_token_valid(rsa_key: rsa.RSAPrivateKey) -> None:
    ident = verify_entra_token(_token(rsa_key), _settings(), signing_key=rsa_key.public_key())
    assert ident.email == "sales.one@example.com"
    assert ident.display_name == "業務一號"


def test_m6_08_public_demo_can_send_real_mail() -> None:
    """2026-12-01 負責人決定：公開 demo 可以真的寄信（SMTP/Gmail）。"""
    s = Settings(
        public_demo=True, demo_password="pw", auth_mode="dev", env="development",
        mail_mode="live", mail_transport="smtp", smtp_username="a@gmail.com", smtp_password="x",
    )
    assert s.mail_mode == "live"


@pytest.mark.parametrize(
    "overrides",
    [{"aud": "someone-else"}, {"iss": "https://evil.example.com"}, {"exp": int(time.time()) - 10}],
)
def test_entra_token_rejected(rsa_key: rsa.RSAPrivateKey, overrides: dict[str, object]) -> None:
    with pytest.raises(AppError) as exc:
        verify_entra_token(_token(rsa_key, **overrides), _settings(), signing_key=rsa_key.public_key())
    assert exc.value.code == "INVALID_TOKEN"


def test_dev_auth_forbidden_in_production() -> None:
    with pytest.raises(ValueError):
        Settings(env="production", auth_mode="dev")


def test_live_mail_in_development_needs_no_allowlist() -> None:
    """2026-12-01 負責人決定：開發環境開 live 不再強制白名單（傳輸方式的必要設定仍要齊）。"""
    s = Settings(env="development", mail_mode="live", mail_transport="smtp", smtp_username="a@gmail.com", smtp_password="x")
    assert s.mail_mode == "live" and s.allowlist == ()


# ---------- 公開 demo（ADR 0010、M6-08）----------
def test_m6_08_demo_password_gate_on_dev_login(client: TestClient) -> None:
    from app.config import get_settings

    app = client.app
    app.dependency_overrides[get_settings] = lambda: get_settings().model_copy(update={"demo_password": "pw-demo"})  # type: ignore[attr-defined]
    try:
        who = {"X-Dev-User": "someone@example.com"}
        wrong = client.get("/api/v1/me", headers=who)
        assert wrong.status_code == 401 and wrong.json()["error"]["code"] == "DEMO_PASSWORD_WRONG"
        bad = client.get("/api/v1/me", headers={**who, "X-Demo-Password": "x"})
        assert bad.status_code == 401
        ok = client.get("/api/v1/me", headers={**who, "X-Demo-Password": "pw-demo"})
        assert ok.status_code == 200
        # 快速登入的假帳號不用密碼（大小寫、空白不影響），帶錯的密碼也照樣能登入
        quick = client.get("/api/v1/me", headers={"X-Dev-User": " Sales1@Example.com "})
        assert quick.status_code == 200
        quick_bad = client.get("/api/v1/me", headers={"X-Dev-User": "admin@example.com", "X-Demo-Password": "x"})
        assert quick_bad.status_code == 200
    finally:
        app.dependency_overrides.clear()  # type: ignore[attr-defined]


@pytest.mark.parametrize(
    "overrides",
    [
        {"demo_password": ""},  # 沒有 demo 密碼不可以公開
    ],
)
def test_m6_08_public_demo_rejects_unsafe_settings(overrides: dict[str, object]) -> None:
    base: dict[str, object] = {"public_demo": True, "demo_password": "pw", "auth_mode": "dev", "env": "development"}
    with pytest.raises(ValueError):
        Settings(**{**base, **overrides})  # type: ignore[arg-type]
    Settings(**base)  # type: ignore[arg-type]  # 安全設定本身沒問題


# ---------- Supabase Auth：Email 註冊／登入（ADR 0011）----------
SB_URL = "https://abcdefgh.supabase.co"
SB_SECRET = "test-only-supabase-jwt-secret-at-least-32-bytes"


def _sb_claims(**overrides: object) -> dict[str, object]:
    claims: dict[str, object] = {
        "aud": "authenticated",
        "iss": f"{SB_URL}/auth/v1",
        "exp": int(time.time()) + 600,
        "sub": "00000000-0000-0000-0000-000000000001",
        "email": "New.Sales@Example.com",
        "user_metadata": {"display_name": "新業務"},
    }
    claims.update(overrides)
    return claims


def _sb_token(email: str = "new.sales@example.com", **overrides: object) -> str:
    return jwt.encode(_sb_claims(email=email, **overrides), SB_SECRET, algorithm="HS256")


def _sb_settings(**overrides: object) -> Settings:
    base: dict[str, object] = {
        "env": "test",
        "auth_mode": "supabase",
        "supabase_url": SB_URL,
        "supabase_jwt_secret": SB_SECRET,
    }
    return Settings(**{**base, **overrides})  # type: ignore[arg-type]


def test_f_auth_7_supabase_token_valid_asymmetric_key() -> None:
    key = ec.generate_private_key(ec.SECP256R1())
    token = jwt.encode(_sb_claims(), key, algorithm="ES256")
    ident = verify_supabase_token(token, _sb_settings(supabase_jwt_secret=""), signing_key=key.public_key())
    assert ident.email == "new.sales@example.com"
    assert ident.display_name == "新業務"
    assert ident.self_signup is True


def test_f_auth_7_supabase_token_hs256_secret_and_default_name() -> None:
    ident = verify_supabase_token(_sb_token(user_metadata={}), _sb_settings())
    assert ident.display_name == "new.sales"


@pytest.mark.parametrize(
    "overrides",
    [
        {"aud": "anon"},
        {"iss": "https://evil.supabase.co/auth/v1"},
        {"exp": int(time.time()) - 10},
    ],
)
def test_f_auth_7_supabase_token_rejected(overrides: dict[str, object]) -> None:
    with pytest.raises(AppError) as exc:
        verify_supabase_token(_sb_token(**overrides), _sb_settings())
    assert exc.value.code == "INVALID_TOKEN"


def test_f_auth_7_supabase_token_without_email_or_wrong_secret_rejected() -> None:
    with pytest.raises(AppError):
        verify_supabase_token(_sb_token(email=""), _sb_settings())
    forged = jwt.encode(_sb_claims(), "another-secret-that-is-also-32-bytes-long", algorithm="HS256")
    with pytest.raises(AppError):
        verify_supabase_token(forged, _sb_settings())


def test_f_auth_7_supabase_mode_settings() -> None:
    with pytest.raises(ValueError):  # 沒填 SUPABASE_URL
        Settings(env="test", auth_mode="supabase")
    with pytest.raises(ValueError):  # 公開 demo 不能配 entra
        Settings(
            env="development",
            auth_mode="entra",
            entra_tenant_id="t",
            entra_client_id="c",
            public_demo=True,
            demo_password="pw",
        )
    assert _sb_settings(public_demo=True, demo_password="pw").demo_login_enabled  # 公開 demo 時快速登入並存
    assert not _sb_settings().demo_login_enabled


def _use_settings(client: TestClient, **update: object) -> None:
    from app.config import get_settings

    base = get_settings()
    client.app.dependency_overrides[get_settings] = lambda: base.model_copy(update=update)  # type: ignore[attr-defined]


@pytest.fixture
def sb_client(client: TestClient) -> Iterator[TestClient]:
    _use_settings(client, auth_mode="supabase", supabase_url=SB_URL, supabase_jwt_secret=SB_SECRET)
    yield client
    client.app.dependency_overrides.clear()  # type: ignore[attr-defined]


def _bearer(email: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {_sb_token(email)}"}


def test_f_auth_4_self_signup_is_pending_until_approved(sb_client: TestClient) -> None:
    res = sb_client.get("/api/v1/me", headers=_bearer("new.sales@example.com"))
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "ACCOUNT_PENDING"
    # 再登入一次還是待開通（不會重複建立帳號，也不會自己變成啟用）
    again = sb_client.get("/api/v1/me", headers=_bearer("new.sales@example.com"))
    assert again.json()["error"]["code"] == "ACCOUNT_PENDING"


def test_f_auth_4_bootstrap_admin_signup_is_active(sb_client: TestClient) -> None:
    res = sb_client.get("/api/v1/me", headers=_bearer("admin@example.com"))
    assert res.status_code == 200
    assert res.json()["role"] == "admin"
    assert res.json()["is_pending"] is False


def test_f_auth_5_admin_approves_pending_user(sb_client: TestClient, db: Session) -> None:
    admin = _bearer("admin@example.com")
    sb_client.get("/api/v1/me", headers=admin)
    sb_client.get("/api/v1/me", headers=_bearer("new.sales@example.com"))
    users = {u["email"]: u for u in sb_client.get("/api/v1/admin/users", headers=admin).json()}
    pending = users["new.sales@example.com"]
    assert pending["is_pending"] is True and pending["is_active"] is False
    assert pending["display_name"] == "新業務"

    uid = pending["user_id"]
    res = sb_client.patch(f"/api/v1/admin/users/{uid}", json={"is_active": True, "role": "manager"}, headers=admin)
    assert res.status_code == 200
    assert res.json()["is_pending"] is False and res.json()["role"] == "manager"
    assert sb_client.get("/api/v1/me", headers=_bearer("new.sales@example.com")).status_code == 200
    assert {"user_approve", "user_role"} <= set(db.scalars(select(ActivityLog.action)))

    # 開通過之後再停用：訊息是「已停用」，不是「待開通」
    sb_client.patch(f"/api/v1/admin/users/{uid}", json={"is_active": False}, headers=admin)
    off = sb_client.get("/api/v1/me", headers=_bearer("new.sales@example.com"))
    assert off.json()["error"]["code"] == "USER_DISABLED"


def test_f_auth_5_sales_cannot_approve(sb_client: TestClient) -> None:
    sb_client.get("/api/v1/me", headers=_bearer("new.sales@example.com"))
    res = sb_client.get("/api/v1/admin/users", headers=_bearer("new.sales@example.com"))
    assert res.status_code == 403  # 待開通的人連 admin API 都進不去


def test_f_auth_6_supabase_mode_rejects_dev_header_without_demo(sb_client: TestClient) -> None:
    res = sb_client.get("/api/v1/me", headers={"X-Dev-User": "admin@example.com"})
    assert res.status_code == 401
    assert res.json()["error"]["code"] == "UNAUTHORIZED"


def test_f_auth_6_public_demo_quick_login_coexists(client: TestClient) -> None:
    _use_settings(
        client,
        auth_mode="supabase",
        supabase_url=SB_URL,
        supabase_jwt_secret=SB_SECRET,
        public_demo=True,
        demo_password="pw-demo",
    )
    try:
        quick = client.get("/api/v1/me", headers={"X-Dev-User": "sales1@example.com"})
        assert quick.status_code == 200 and quick.json()["is_pending"] is False
        other = client.get("/api/v1/me", headers={"X-Dev-User": "someone@example.com"})
        assert other.json()["error"]["code"] == "DEMO_PASSWORD_WRONG"
        signup = client.get("/api/v1/me", headers=_bearer("new.sales@example.com"))
        assert signup.json()["error"]["code"] == "ACCOUNT_PENDING"
    finally:
        client.app.dependency_overrides.clear()  # type: ignore[attr-defined]
