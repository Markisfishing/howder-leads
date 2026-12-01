"""系統設定：全部從環境變數或 backend/.env 讀取，欄位說明見 .env.example。"""

from functools import lru_cache
from typing import Literal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.domain.send_guard import parse_allowlist


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    env: Literal["development", "test", "production"] = "development"
    database_url: str = "postgresql+psycopg://postgres@127.0.0.1:5432/howder"

    # 登入：dev 模式用 X-Dev-User header 模擬登入，只能在非正式環境使用
    # supabase = Email 註冊／登入（Supabase Auth，ADR 0011），註冊後要管理員開通
    auth_mode: Literal["dev", "entra", "supabase"] = "dev"
    entra_tenant_id: str = ""
    entra_client_id: str = ""
    # Supabase Auth（ADR 0011）：專案網址（驗 issuer、取 JWKS）；舊專案用 HS256 共用密鑰時才填 SUPABASE_JWT_SECRET
    supabase_url: str = ""
    supabase_jwt_secret: str = ""
    bootstrap_admin_emails: str = ""  # 逗號分隔；第一次登入就給 admin 角色

    # 寄信：sandbox 不會真的寄出（CLAUDE.md 第 6 節）
    mail_mode: Literal["sandbox", "live"] = "sandbox"
    # live 寄信用（ADR 0005）：機密用戶端密碼、權杖快取加密金鑰（Fernet，逗號分隔可放多把以便換金鑰）
    entra_client_secret: str = ""
    mail_token_key: str = ""
    # 寄信方式（ADR 0008）：graph = 業務本人的 Outlook（ADR 0005）
    # smtp = 共用測試信箱（Outlook.com SMTP＋密碼，只限開發環境）
    mail_transport: Literal["graph", "smtp"] = "graph"
    smtp_host: str = "smtp-mail.outlook.com"
    smtp_port: int = 587
    smtp_username: str = ""  # 共用測試信箱的完整地址，也是寄件人
    smtp_password: str = ""  # 只放 .env，不 commit、不印進 log
    smtp_from_name: str = "厚達電子"
    smtp_timeout_seconds: float = 30.0
    # 寄送限制（F-MAIL-6、F-MAIL-7）；「一天」以台灣時間計算
    daily_send_limit: int = 50
    send_per_minute: int = 10
    send_day_start_hour: int = 9
    send_day_end_hour: int = 18  # 這個鐘點以後不寄，排到隔天 send_day_start_hour（台灣時間，M2-17）
    recent_send_days: int = 14
    # 真實寄信測試用的收件者白名單（M2-18）：逗號分隔的 email 或 @網域；空白 = 不限制（正式上線）
    mail_allowed_recipients: str = ""
    # 背景工作：沒收到 NOTIFY 時多久輪詢一次
    worker_poll_seconds: float = 5.0
    # 背景工作怎麼跑（ADR 0010）：queue = 常駐 worker（ADR 0003）；
    # inline = 沒有常駐 worker（Vercel demo），由 POST /jobs/run 與 Cron 端點「用到才呼叫」就地執行
    job_mode: Literal["queue", "inline"] = "queue"
    inline_job_budget_seconds: float = 20.0  # 一次呼叫最多做多久（要小於雲端函式的執行時間上限）
    inline_generate_batch: int = 3  # inline 模式一次最多產生幾封草稿，沒做完的下一次接著做
    cron_secret: str = ""  # Vercel Cron 呼叫 /cron/run 帶的 Bearer 金鑰；空白 = 這個端點不開放
    # 公開 demo（ADR 0010）：一律寄信沙盒、要輸入 demo 密碼才能登入，避免把假登入或真信開在網路上
    public_demo: bool = False
    demo_password: str = ""
    # 快速登入的假帳號（逗號分隔）：有設 DEMO_PASSWORD 時這幾個不用密碼，按一下就能登入；其他 email 一樣要密碼
    demo_open_accounts: str = "admin@example.com,sales1@example.com,sales2@example.com"
    db_null_pool: bool = False  # 雲端函式（Vercel）每次請求都是新程序，不留連線池，改成用完即關

    # AI 寫信（ADR 0006）：預設用本機 Ollama（OpenAI 相容 API）；公司 GPU 主機確認後只改網址與模型名稱
    llm_provider: Literal["local", "groq", "claude"] = "local"
    local_llm_base_url: str = "http://127.0.0.1:11434/v1"
    local_llm_model: str = "qwen3:8b"
    llm_timeout_seconds: float = 120.0
    llm_concurrency: int = 2
    # LLM_PROVIDER=groq 時才需要（ADR 0009）；金鑰只放 .env，不 commit。模型名稱以 Groq 主控台列出的為準
    groq_api_key: str = ""
    groq_model: str = "qwen/qwen3.8-27b"
    # LLM_PROVIDER=claude 時才需要（M4-06d）；金鑰只放 .env，不 commit
    anthropic_api_key: str = ""
    claude_model: str = "claude-sonnet-5-5"

    lock_days: int = 30
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @model_validator(mode="after")
    def _guard_production(self) -> "Settings":
        if not 0 <= self.send_day_start_hour < self.send_day_end_hour <= 24:
            raise ValueError("需要 0 <= SEND_DAY_START_HOUR < SEND_DAY_END_HOUR <= 24")
        if self.env == "production" and self.auth_mode == "dev":
            raise ValueError("正式環境不可以使用 AUTH_MODE=dev")
        # CLAUDE.md 第 6 節第 3 點：測試環境不可以 live；開發環境要先設白名單，只寄到自己的測試信箱（M2-22）
        if self.mail_mode == "live" and self.env == "test":
            raise ValueError("測試環境不可以設定 MAIL_MODE=live")
        if self.mail_mode == "live" and self.env == "development" and not self.allowlist:
            raise ValueError("開發環境設定 MAIL_MODE=live 前，必須先填 MAIL_ALLOWED_RECIPIENTS（只寄到自己的測試信箱）")
        if self.mail_transport == "smtp" and self.env == "production":
            raise ValueError("MAIL_TRANSPORT=smtp（共用測試信箱）只能在開發環境使用（ADR 0008）")
        smtp_live = self.mail_mode == "live" and self.mail_transport == "smtp"
        if smtp_live and not (self.smtp_username and self.smtp_password):
            raise ValueError("MAIL_TRANSPORT=smtp 需要 SMTP_USERNAME 與 SMTP_PASSWORD（ADR 0008）")
        if self.mail_mode == "live" and self.mail_transport == "graph":
            if not (self.entra_client_secret and self.mail_token_key):
                raise ValueError("MAIL_MODE=live 需要 ENTRA_CLIENT_SECRET 與 MAIL_TOKEN_KEY（ADR 0005）")
            if self.auth_mode != "entra":
                raise ValueError("MAIL_MODE=live 需要 AUTH_MODE=entra")
        if self.llm_provider == "groq" and not self.groq_api_key:
            raise ValueError("LLM_PROVIDER=groq 需要 GROQ_API_KEY")
        if self.llm_provider == "claude" and not self.anthropic_api_key:
            raise ValueError("LLM_PROVIDER=claude 需要 ANTHROPIC_API_KEY")
        if self.inline_job_budget_seconds <= 0 or self.inline_generate_batch < 1:
            raise ValueError("INLINE_JOB_BUDGET_SECONDS 與 INLINE_GENERATE_BATCH 必須大於 0")
        if self.public_demo:
            if self.mail_mode != "sandbox":
                raise ValueError("PUBLIC_DEMO=true 一律要 MAIL_MODE=sandbox（demo 不可以真的寄信）")
            if not self.demo_password:
                raise ValueError("PUBLIC_DEMO=true 需要 DEMO_PASSWORD（沒有密碼不可以把假登入開在網路上）")
            if self.auth_mode == "entra":
                raise ValueError("PUBLIC_DEMO=true 是給 AUTH_MODE=dev 或 supabase 用的")
        if self.llm_concurrency < 1 or self.llm_timeout_seconds <= 0:
            raise ValueError("LLM_CONCURRENCY 必須大於 0，LLM_TIMEOUT_SECONDS 必須大於 0")
        if self.daily_send_limit < 1 or self.send_per_minute < 1:
            raise ValueError("DAILY_SEND_LIMIT 與 SEND_PER_MINUTE 必須大於 0")
        if self.auth_mode == "entra" and not (self.entra_tenant_id and self.entra_client_id):
            raise ValueError("AUTH_MODE=entra 需要 ENTRA_TENANT_ID 與 ENTRA_CLIENT_ID")
        if self.auth_mode == "supabase" and not self.supabase_url.startswith("https://"):
            raise ValueError("AUTH_MODE=supabase 需要 SUPABASE_URL（https://xxx.supabase.co）")
        return self

    @property
    def demo_login_enabled(self) -> bool:
        """X-Dev-User 假登入能不能用：dev 模式一律可以；supabase 模式只在公開 demo（有 demo 密碼）時並存。"""
        return self.auth_mode == "dev" or (self.auth_mode == "supabase" and self.public_demo)

    @property
    def allowlist(self) -> tuple[str, ...]:
        return parse_allowlist(self.mail_allowed_recipients)

    @property
    def admin_emails(self) -> set[str]:
        return {e.strip().lower() for e in self.bootstrap_admin_emails.split(",") if e.strip()}

    @property
    def open_demo_emails(self) -> set[str]:
        return {e.strip().lower() for e in self.demo_open_accounts.split(",") if e.strip()}


@lru_cache
def get_settings() -> Settings:
    return Settings()
