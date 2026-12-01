# 0011 Email 自助註冊／登入改用 Supabase Auth，註冊後由管理員開通

- 日期：2026-12-01
- 狀態：已實作（`AUTH_MODE=supabase`、migration 0021、`/admin/users`）；Supabase 後台與 Vercel 環境變數還沒設定，線上 demo 仍是 `AUTH_MODE=dev`
- 相關：ADR 0007（個人 Microsoft 帳號）、0009／0010（Supabase、Vercel demo）；參考 `D:\project\threads-analyzer` 的註冊登入設計；SPEC 2、4.8

## 背景
SPEC 原本規定「只用公司 Microsoft 帳號登入，不另外建立帳號密碼」，但公司 Microsoft 365 帳號還沒確定（SPEC 11-4），
demo 只能用假帳號快速登入。負責人希望參考 threads-analyzer 的做法，讓人可以自己用 Email 註冊、登入。
這是內部業務系統，開放註冊等於任何人都能看客戶名單，所以不能註冊完就直接能用。

## 決定
1. 新增 `AUTH_MODE=supabase`：前端用 supabase-js 做 Email＋密碼註冊（寄驗證信）、登入、忘記密碼、設定新密碼；
   後端只驗 Supabase 發的 access token（JWKS 非對稱金鑰，舊專案可用 `SUPABASE_JWT_SECRET` 的 HS256），
   驗 audience `authenticated`、issuer `<SUPABASE_URL>/auth/v1` 與期限。角色、開通狀態仍存在自己的 `app_user`。
2. 自助註冊的帳號第一次進來時建立成「待開通」（`is_active=false`、`approved_at=NULL`，migration 0021），
   回 `ACCOUNT_PENDING`；管理員在 `/admin/users` 選角色後開通，寫 `activity_log`。`BOOTSTRAP_ADMIN_EMAILS` 直接是管理員。
3. 和公開 demo 並存：`PUBLIC_DEMO=true` 時仍接受 X-Dev-User 快速登入；不是公開 demo 時 supabase 模式不接受 X-Dev-User。
4. supabase-js 只在 supabase 模式動態載入（和 MSAL 一樣），dev／entra 模式的 bundle 不變。
5. 照 threads-analyzer 的安全細節：錯誤訊息不洩漏帳號是否存在；密碼至少 8 碼並顯示強度；重設密碼連結回到 `/reset-password`。

## 理由
- 資料庫本來就在 Supabase（ADR 0009），Auth 不用另外架服務，驗證信、忘記密碼信、密碼雜湊、速率限制都由 Supabase 處理，不用自己寫。
- 後端只認 token、不碰密碼，日後換回 Entra（`AUTH_MODE=entra`）只要換驗證函式，`app_user` 與權限不變。
- 「待開通」放在自己的資料表而不是 Supabase，權限檢查仍集中在後端（CLAUDE.md 第 4 節）。

## 注意事項
- **Supabase 後台必須開「Confirm email」**：否則註冊時填別人的 Email 也能登入（雖然還要管理員開通，但 `BOOTSTRAP_ADMIN_EMAILS` 的帳號會直接變管理員）。
- 驗證信、重設密碼信是 Supabase 寄的帳號信，不是給客戶的開發信，不受 CLAUDE.md 第 6 節寄信限制；Supabase 內建寄信每小時只有少量額度，正式使用要在後台設自己的 SMTP。
- 上線順序：先對 Supabase 跑 `alembic upgrade head`（0021），再部署新版程式；0021 對舊版程式相容（新欄位有預設值）。
- 沒做：Google／Facebook 等第三方登入（threads-analyzer 有 Google）。需要時再加。
