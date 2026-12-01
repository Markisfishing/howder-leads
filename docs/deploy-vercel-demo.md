# Demo 部署到 Vercel（ADR 0010）

目標：只求能 demo。免費方案、不真的寄信、沒有常駐 worker（背景工作用到才呼叫）。
架構：前端靜態檔 + FastAPI（`api/index.py`，Python 函式）都在 Vercel；資料庫用 Supabase；LLM 用 Groq。

## 檔案

| 檔案 | 作用 |
|---|---|
| `vercel.json` | 前端怎麼建置、`/api/*` 轉給 `api/index.py`、其他路徑回 `index.html`、每天一次的 Cron |
| `api/index.py` | 把 `backend/app` 的 FastAPI 當成 Vercel 的 Python 函式 |
| `requirements.txt` | 函式的相依套件。改了 `backend/pyproject.toml` 的套件後，在 `backend/` 執行 `uv export --no-dev --no-hashes --no-emit-project -o ../requirements.txt` 重新產生 |
| `.vercelignore` | 不上傳 `.env`、客戶資料（xlsx/csv）、`node_modules`、測試 |

## 1. 準備資料庫（Supabase）

1. 在 Supabase 建專案，到 Connect 複製 **Session pooler**（埠 5432）的連線字串。**不要用 Transaction pooler（6543）**：佇列用到 `FOR UPDATE SKIP LOCKED`（ADR 0003、0009）。
2. 把字串改成 `postgresql+psycopg://…`，在自己電腦的 `backend/.env` 暫時設 `DATABASE_URL`（字串只放 `.env`，不要貼進對話），然後：
   ```powershell
   cd backend
   uv run python -m scripts.db_check            # 先檢查：不是 6543、連得上、SKIP LOCKED 可用（只讀，不改資料、不印密碼）
   uv run python -m alembic upgrade head        # 建表並對所有資料表開 RLS（migration 0020）
   uv run python -m scripts.db_check            # 再檢查一次：migration 最新、每張表都有 RLS
   uv run python -m scripts.seed_templates       # 初版郵件模板
   ```
3. 匯入名單：登入 demo 後到「名單管理」上傳。**demo 不要匯入真實聯絡人的 email**（CLAUDE.md 第 8 節）；公司層級的公開資料可以。

## 2. 在 Vercel 設環境變數

Project Settings → Environment Variables（Production）。**這些值只放 Vercel，不放進程式或文件。**

| 變數 | 值 | 說明 |
|---|---|---|
| `ENV` | `development` | 公開 demo 用 dev 登入，所以不能設 production（會擋） |
| `PUBLIC_DEMO` | `true` | 開了之後：一定要 `MAIL_MODE=sandbox`、一定要 `DEMO_PASSWORD` |
| `DEMO_PASSWORD` | 自己訂一組 | 輸入其他 email 登入時要填；只給要看 demo 的人 |
| `DEMO_OPEN_ACCOUNTS` | 不用設 | 預設 `admin@example.com,sales1@example.com,sales2@example.com`：登入頁「快速登入」這三個按一下就進去、不用密碼。設成空字串 = 全部都要密碼 |
| `AUTH_MODE` | `supabase` | 2026-12-01 起改用 Email 註冊／登入（ADR 0011），快速登入仍保留；設定見 [auth-setup.md](auth-setup.md) |
| `MAIL_MODE` | `sandbox` | **信只寫進資料庫，不會真的寄出**（CLAUDE.md 第 6 節） |
| `JOB_MODE` | `inline` | 背景工作由前端呼叫 `/jobs/run` 就地做 |
| `DB_NULL_POOL` | `true` | 函式用完即關，不佔資料庫連線 |
| `DATABASE_URL` | Supabase Session pooler 字串 | 見上面第 1 步 |
| `LLM_PROVIDER` | `groq` | |
| `GROQ_API_KEY` | 你的金鑰 | |
| `GROQ_MODEL` | `qwen/qwen3.8-27b` | 2026-11-30 實測可用；Groq 會下架舊模型，若 404 就到主控台或 `GET /openai/v1/models` 看現有模型 |
| `LLM_TIMEOUT_SECONDS` | `20` | 要小於函式的最長執行時間 |
| `INLINE_JOB_BUDGET_SECONDS` | `10` | 一次 `/jobs/run` 最多做多久；要比 `vercel.json` 的 `maxDuration` 至少小 10 秒 |
| `INLINE_GENERATE_BATCH` | `3` | 一次最多產生幾封草稿 |
| `CRON_SECRET` | 自己產生一串亂數 | Vercel Cron 會自動帶 `Authorization: Bearer <CRON_SECRET>` |
| `BOOTSTRAP_ADMIN_EMAILS` | demo 管理員 email | 第一次登入就給 admin |
| `SEND_DAY_START_HOUR` / `SEND_DAY_END_HOUR` | `0` / `24` | 沙盒寄信不受上班時間限制，核准後馬上處理 |
| `SEND_PER_MINUTE` / `DAILY_SEND_LIMIT` | `6000` / `1000` | 不分散時間，讓一次呼叫就能把核准的信處理完 |

前端建置用的變數（同一個地方設，Vercel 建置時會讀）：

| 變數 | 值 |
|---|---|
| `VITE_AUTH_MODE` | `supabase`（另需 `VITE_SUPABASE_URL`、`VITE_SUPABASE_PUBLISHABLE_KEY`） |
| `VITE_DEMO_PASSWORD` | `1`（登入頁會多一個 Demo 密碼欄位） |

要開放 Email 自助註冊／登入（ADR 0011）時，`AUTH_MODE`、`VITE_AUTH_MODE` 改成 `supabase` 並加上 Supabase 的設定，步驟見 [auth-setup.md](auth-setup.md)。
**有新的 migration 時，先對 Supabase 跑 `alembic upgrade head` 再 push**：`main` 一推就會自動部署，程式比資料庫新會整站登入失敗。

## 3. 部署

1. 把專案推到 GitHub，在 Vercel 匯入。Root Directory 用專案根目錄（`vercel.json` 在這裡）。
2. 部署完成後，用 demo 密碼登入，照下面的檢查表走一遍。

## 4. Demo 檢查表

- [ ] 按「快速登入」的管理員／業務一／業務二，不用密碼直接進去
- [ ] 輸入其他 email 時，沒有密碼、或密碼錯誤，登入被擋（「Demo 密碼不對」）
- [ ] 推薦清單、公司詳情、審核（通過／排除）正常
- [ ] 公司詳情按「立刻抓取」→ 顯示「已排到最前面」→ 摘要自動出現（Groq 有金鑰才會成功；沒有金鑰會顯示失敗原因）
- [ ] 建立邀請信批次 → 草稿一批一批出現（每次幾封）→ 全部產生完
- [ ] 核准草稿 → 寄出 → 案件出現，**收件匣沒有收到任何信**（只在資料庫有紀錄）
- [ ] 案件回填備註 → 客戶態度自動出現
- [ ] Vercel 專案的 Cron 頁面看得到 `/api/v1/cron/run`，手動觸發一次回 200

## 2026-11-30 實際部署紀錄

- Vercel 專案 `howder-leads`（Hobby 方案）連到 GitHub `Markisfishing/howder-leads` 的 `main`，每次 push 都會自動部署。網址：`https://howder-leads.vercel.app`。
- 第一次部署時 Vercel 把專案偵測成「FastAPI 框架」，連首頁都送進 Python 函式；`vercel.json` 加上 `"framework": null` 後改成「前端靜態檔＋ `api/index.py` 函式」，首頁與前端路由正常。
- Python 套件打包約 350 MB，超過標準大小，Vercel 會自動最佳化（部署成功，建置多花約 30 秒）。以後加套件要留意是否逼近上限。
- 函式區域要和資料庫放在同一個地區：Supabase 在新加坡（ap-southeast-1），所以 `vercel.json` 設 `"regions": ["sin1"]`。預設的美東（iad1）每個資料庫查詢要跨洋約 230 毫秒，寄一封信（上百次查詢）要約 10 秒；改到新加坡後就近連線。建置仍在美東。
- 環境變數除了兩個既有金鑰（`DATABASE_URL`、`GROQ_API_KEY`，要由專案擁有人在 Vercel 後台自己加，類型選 Sensitive、環境選 Production）以外，已用 API 設好；`DEMO_PASSWORD`、`CRON_SECRET` 是新產生的隨機值。
- 缺 `GROQ_API_KEY` 時後端會拒絕啟動（`LLM_PROVIDER=groq` 需要金鑰），所以 `/api/*` 會回 500；補上後要重新部署（push 一個 commit 即可）。

## 線上實測結果（2026-11-30，`https://howder-leads.vercel.app`）

- 密碼把關：沒密碼、錯密碼都被擋；匯入、審核、建批次（整封 AI，Groq）、核准、寄出（沙盒）、案件自動建立、回填備註後態度自動判斷（`positive`・AI）、Cron 正確金鑰 200 / 錯誤金鑰 401、14 天內重寄被擋，全部通過。
- 速度：函式區域從美東改到新加坡（和 Supabase 同區）後，讀取約 0.8 秒、Cron 約 1 秒；改之前寄一封信要約 10 秒。
- 一次 `/jobs/run` 的時間預算只在「兩筆工作之間」檢查，一筆慢工作會超出（實測預算 20 秒時一次呼叫跑了 37 秒），所以線上預算設 10 秒，離函式上限 60 秒留空間。

## 注意：不要把整份 `.env` 匯入 Vercel

Vercel 後台有「匯入 .env」功能，但本機 `.env` 含寄信信箱密碼、測試收件白名單等不該上雲的值。只貼上面表格列出的變數；`DATABASE_URL`、`GROQ_API_KEY` 類型選 Sensitive、環境只勾 Production。

## 免費方案的已知限制

- 函式有最長執行時間；`vercel.json` 設 `maxDuration: 60`。若部署時 Vercel 說超過方案上限，改成它顯示的上限，並把 `INLINE_JOB_BUDGET_SECONDS` 與 `LLM_TIMEOUT_SECONDS` 一併調小。
- Hobby 的 Cron 頻率有限（至少是一天一次可用），所以排程寄信、分鐘級排程不做；只做每日催辦。
- 使用者關掉頁面時，背景工作會停在原地；下次登入或做任何動作時，前端會自動接著做（`api/jobPump.ts`）。
- Groq 免費額度有每分鐘上限（429）；工作會自動稍後重試，畫面看起來會比較慢。
- 正式上線不建議用這個組合（dev 登入、沙盒寄信）；那時回到 `JOB_MODE=queue` 加常駐 worker，並改用公司登入（ADR 0009、0010）。
