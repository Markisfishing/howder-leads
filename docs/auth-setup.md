# Email 註冊／登入設定（Supabase Auth，ADR 0011）

`AUTH_MODE=supabase` 要在 Supabase 後台與 Vercel 各設定一次。**金鑰只放 `.env` 或 Vercel，不放進程式、文件或對話。**

## 1. Supabase 後台

用和資料庫同一個 Supabase 專案（ADR 0009）。

1. **Authentication → Sign In / Providers → Email**：開啟 Email，並開 **Confirm email**（一定要開，原因見 ADR 0011）。
2. 同一頁把 **Minimum password length** 設成 `8`（和前端規則一致）。
3. **Authentication → URL Configuration**：
   - Site URL：`https://howder-leads.vercel.app`
   - Redirect URLs 加上：`https://howder-leads.vercel.app/**`、`http://127.0.0.1:5173/**`、`http://localhost:5173/**`
   （驗證信會回到 `/login`，重設密碼信會回到 `/reset-password`）
4. （建議）**Authentication → Emails → SMTP Settings**：內建寄信每小時額度很少，正式使用改用自己的 SMTP。
5. （可選）**Authentication → Emails → Templates**：把驗證信、重設密碼信改成中文。
6. **Project Settings → API**：記下 Project URL 與 **publishable（anon）key**（公開值，給前端）。
   新專案預設用非對稱 JWT 簽章金鑰，後端從 JWKS 取公鑰，不用填密鑰；舊專案還在用「Legacy JWT secret」時，才把它填進 `SUPABASE_JWT_SECRET`。

## 2. 先更新資料庫

在自己電腦的 `backend/.env` 暫時指向 Supabase 的 `DATABASE_URL`，然後：

```powershell
cd backend
uv run python -m alembic upgrade head   # 套用 0021（app_user.approved_at）
uv run python -m scripts.db_check
```

**要在部署新版程式之前做**：新版程式會讀 `approved_at`，資料庫沒有這個欄位時所有登入都會失敗。0021 對舊版程式相容，可以先套。

## 3. 環境變數

| 位置 | 變數 | 值 |
|---|---|---|
| 後端 | `AUTH_MODE` | `supabase` |
| 後端 | `SUPABASE_URL` | Project URL（`https://xxx.supabase.co`） |
| 後端 | `SUPABASE_JWT_SECRET` | 一般不用設；舊專案的 HS256 密鑰才設（Sensitive） |
| 後端 | `BOOTSTRAP_ADMIN_EMAILS` | 第一位管理員的 Email（用這個 Email 註冊，驗證後直接是管理員） |
| 前端建置 | `VITE_AUTH_MODE` | `supabase` |
| 前端建置 | `VITE_SUPABASE_URL` | Project URL |
| 前端建置 | `VITE_SUPABASE_PUBLISHABLE_KEY` | publishable（anon）key |

要同時保留 demo 快速登入：維持 `PUBLIC_DEMO=true`、`DEMO_PASSWORD`、`VITE_DEMO_PASSWORD=1`。

## 4. 檢查表

- [ ] 註冊頁填姓名、Email、密碼 → 顯示「已寄出驗證信」；信箱收到驗證信
- [ ] 點驗證信連結回到網站 → 顯示「帳號已建立，等管理員開通後就能使用」
- [ ] 管理員登入 →「使用者」→ 待開通清單看得到他 → 選角色、按「開通」
- [ ] 他重新登入 → 進入系統，角色正確
- [ ] 登入頁輸入錯的密碼 →「Email 或密碼錯誤」；輸入沒註冊過的 Email → 同一句話
- [ ] 忘記密碼 → 收到重設信 → 設定新密碼 → 用新密碼登入
- [ ] （公開 demo）快速登入的三個按鈕照樣能用
