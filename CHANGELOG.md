# 開發日誌

> 每結束一個開發階段（或一次對話）就在**最上面**新增一則。開新對話時，先讀最上面一則和 `PROGRESS.md`，就能接上進度。
> 格式固定五段：改了哪些檔案、解決了什麼問題、做了哪些決定、還沒處理的問題、下一步。

---

## 2026-12-02｜部署寄信紀錄（L-12）

**改了哪些檔案**
- 線上 Supabase：套用 migration 0024（`v_sent_mail`）；anon、authenticated 沒有 SELECT 權限，和其他 view 一樣不會從 Supabase REST 外洩
- push `main`（cc875c9～23f6c98），Vercel 自動部署
- `PROGRESS.md`：刪除 L-12

**解決了什麼問題**
- 寄信紀錄頁上線；更正上一則「舊版寄信會失敗」：L-11a 的程式已由 36b84cc 那次部署帶上線，寄信在那時就正常

**做了哪些決定**
- 先套用 0024 再 push，新版一上線就讀得到 view

**還沒處理的問題**
- `backend/.env` 仍指向線上 Supabase（見 PROGRESS「開發中發現」）

**下一步**
- L-06、L-05c

## 2026-12-01｜寄信紀錄：記下寄過信的對象（F-MAIL-10，L-11a～d）

**改了哪些檔案**
- `backend/migrations/versions/0023_email_message_snapshot.py`：`email_message` 加 `to_email`、`to_name`、`subject`、`mail_mode`（sandbox／live）、`transport` 快照與 `lower(to_email)` 索引；舊資料從草稿與聯絡人回填，`sandbox-` 開頭的 id 視為 sandbox
- `backend/migrations/versions/0024_sent_mail_view.py`：`v_sent_mail`，一封寄出的信一列（收件快照、公司、批次、案件）
- `backend/app/services/send_service.py`：寄出時寫入快照與寄送模式
- `backend/app/services/campaign_service.py`：「14 天內寄過」也比對同一個收件 email（同一人掛在兩家公司）；候選清單帶 `last_sent_at`、`sent_count`
- `backend/app/services/sent_mail_service.py`、`app/api/v1/sent_mail.py`：`GET /sent-mail`（依收件地址彙整、分頁、篩選）、`GET /sent-mail/{message_id}/history`
- `backend/tests/test_schema_0023.py`、`test_sent_mail.py`：`test_l_11a_*`、`test_l_11b_*`、`test_l_11d_*`
- `frontend/src/pages/sentMail/`：寄信紀錄頁（手機卡片、桌機欄位、展開每一封、四種狀態）；側欄加「寄信紀錄」
- `frontend/src/pages/campaigns/CampaignNewPage.tsx`、`lib/labels.ts`：候選公司標示「已寄過 N 封（最近 X 天前）」
- `docs/SPEC.md`、`backend/db/schema.sql`：F-MAIL-10、F-MAIL-7、路由、API、資料表與 view

**解決了什麼問題**
- 以前只能一家一家點進公司或案件，才知道寄過誰；聯絡人 email 改掉或測試信混在一起時，查不出「當時真的寄給誰」
- 同一個人掛在兩家公司底下時，14 天防呆擋不到

**做了哪些決定**
- 不另外建「寄信對象」表：寄出的信本身就是紀錄，加快照欄位就好，避免兩份資料對不起來
- 寄信紀錄不提供 CSV 匯出：沿用案件匯出「不含 email」的個資原則
- 單一收件者明細用 `message_id` 查，email 不放進網址（避免出現在存取 log）
- 個資刪除會連同信件刪掉（依草稿的聯絡人），快照不會留下已刪除的人

**還沒處理的問題**
- 線上 Supabase 已經是 0023（不是這次對話執行的，原因不明）；Vercel 還是舊版，舊版寄信沒有填 `to_email` 會失敗，要盡快部署並套用 0024（L-12）
- 預覽畫面是用本機暫時資料庫與 @example.com 假資料看的（375px、1280px），線上資料還沒看過

**下一步**
- L-12 部署；之後 L-06、L-05c

## 2026-12-01｜開放寄信：公開 demo 可以真的寄信、不強制白名單、SMTP（Gmail）不限開發環境

**改了哪些檔案**
- `backend/app/config.py`：拿掉三條限制——開發環境開 `MAIL_MODE=live` 必須有白名單、`MAIL_TRANSPORT=smtp` 只能在開發環境、`PUBLIC_DEMO=true` 一律要 sandbox；SMTP 仍不可用在 `ENV=test`
- `backend/tests/test_auth.py`、`test_smtp_mailer.py`、`test_mail_connection.py`：舊限制的測試改成新規則
- Vercel 環境變數 `MAIL_ALLOWED_RECIPIENTS` 已清空

**做了哪些決定**
- 負責人（Mark）指示：過去否定「demo 直接寄信」的限制全部忽略，以目前版本為主（取代 ADR 0008、ADR 0010 與 CLAUDE.md 第 6 節的相關限制）
- 寄信方式用共用 Gmail SMTP（`smtp.gmail.com:587`，要用 Gmail 應用程式密碼）

**還沒處理的問題**
- Vercel 上還要由負責人自己填 `SMTP_USERNAME`、`SMTP_PASSWORD`，再把 `MAIL_MODE` 改 `live`、`MAIL_TRANSPORT` 改 `smtp`、`SMTP_HOST` 改 `smtp.gmail.com`，重新部署
- ADR 0008、0010 與 CLAUDE.md 文字還沒同步改

**下一步**
- 設定完成後寄一封測試信到自己的信箱

## 2026-12-01｜線上版匯入大檔案出現「發生未預期錯誤」：確認匯入改整批寫入、平台錯誤頁給中文訊息

**改了哪些檔案**
- `frontend/src/api/client.ts`、`errorMessages.ts`（＋`client.test.ts`）：回應不是 JSON（Vercel 或代理伺服器自己的錯誤頁）時，依 `x-vercel-error` header 或狀態碼轉成 `SERVER_TIMEOUT`（504）、`PAYLOAD_TOO_LARGE`（413）、`SERVER_ERROR`（其他 5xx），顯示明確中文
- `backend/app/services/importer.py`：`commit_batch` 改整批寫入（公司一次 flush、舊分類一條 UPDATE、新分類與 activity_log 整批 INSERT）；預覽與確認的 `IN` 查詢每 5,000 筆分段
- `backend/app/services/site_service.py`：新增 `schedule_many`（匯入整批排官網摘要）；`schedule_if_needed` 拿掉不再使用的 `bulk` 參數
- `backend/tests/test_import_bulk.py`：`test_l_06_*`（確認匯入的 SQL 數量不隨列數成長、更新時只留一筆最新分類）
- `PROGRESS.md`：L-06 註記進行中

**解決了什麼問題**
- Mark 本機匯入正常，別人在線上版（`howder-leads.vercel.app`）匯入 `統一格式_公司名單.xlsx` 出現「發生未預期的錯誤」。原因：確認匯入逐列寫資料庫（300 列要 1,806 條 SQL），台灣 1.3 萬列在本機要 52 秒、全部 3.9 萬列要 95 秒，線上版經網路連 Supabase 更慢，超過 Vercel 函式 60 秒上限被中斷；Vercel 回的是純文字錯誤頁、HTTP/2 沒有 statusText，前端只能顯示最籠統的訊息
- 改完後本機台灣 1.3 萬列確認匯入約 6.5 秒；300 列的 SQL 數量從 1,806 條降到和 5 列差不多

**做了哪些決定**
- 先加速、不改成背景工作：線上版是 inline 模式（ADR 0010）沒有常駐 worker，整批寫入就夠的話不用多一套分批流程
- Vercel 免費方案的執行紀錄只保留 1 小時，查不到當時那次請求；「逾時」是依本機量測推算，修正後請對方再匯入一次確認

**還沒處理的問題**
- 線上版還沒實測；上傳＋預覽整份檔案在本機要 13～29 秒（主要是解析 3.9 萬列），線上可能接近上限
- 檔案 4.4 MB，很接近 Vercel 請求大小上限 4.5 MB，檔案再大就會被平台擋下（現在至少會顯示「檔案太大」）

**下一步**
- L-06：部署後在線上版實際匯入（台灣、全部各一次），不夠快再改成分批確認；之後 L-05c

---

## 2026-12-01｜L-05b 國別 → 信件語言對照

**改了哪些檔案**
- `backend/app/domain/send_guard.py`：`COUNTRY_LANGUAGE`（TW → zh-TW、JP → ja、FR → fr），其他國家預設 en；國別空白視為台灣
- `backend/tests/test_mail_domain.py`：`test_l_05b_*`
- `docs/SPEC.md`：F-MAIL-7 補上語言防呆與對照表；`PROGRESS.md` 刪除 L-05b

**解決了什麼問題**
- L-05a 暫定「國外一律英文」，現在照 Mark 的分配：日本寄日文、法國寄法文，越南、泰國、馬來西亞等寄英文

**做了哪些決定**
- 對照表放在 domain 常數（一個地方、純函式好測），不建維度表：國家很少、改動也少；之後國家變多再搬進資料庫

**還沒處理的問題**
- 目前只有中文模板，國外公司在 L-05c、L-05d 完成前都會被排除（這是預期的防呆）

**下一步**
- L-05c → L-05d → L-05e

---

## 2026-12-01｜L-05 拆成小任務，完成 L-05a 國外公司不收中文信

**改了哪些檔案**
- `backend/app/domain/send_guard.py`：新增 `expected_language`（台灣 → zh-TW，其他暫定 en）與防呆原因 `LANGUAGE_MISMATCH`
- `backend/app/services/campaign_service.py`、`send_service.py`：建立批次、按寄出、worker 寄出前都帶模板語言檢查
- `backend/tests/test_mail_domain.py`、`test_campaigns.py`：`test_l_05a_*`
- `PROGRESS.md`：L-05 拆成 L-05b～f

**解決了什麼問題**
- 國外公司審核通過後，原本會用中文模板（或中文 AI）產生草稿、寄出；現在建立批次時排除並顯示「信件語言和公司國別不符」，寄出前再查一次

**做了哪些決定**
- 信件語言 = 模板語言（`email_template.language` 本來就有，不用 migration）；還沒選模板的候選清單先不檢查（L-05c 補）
- 國外一律暫定英文，實際對照表等 Mark 決定（L-05b）
- 撤銷匯入對話框在瀏覽器實測時發現兩個問題並修正：寬螢幕套用頁面 `.form` 三欄而跑版（改用自己的 CSS module）；撤銷後重抓預覽得到 409（重抓時略過預覽）

**還沒處理的問題**
- 邀請信草稿區的新空狀態沒有在瀏覽器看過（需要寄出過的批次資料），只有單元測試
- 公司頁「刪除聯絡人」是否符合二次確認，還沒檢查

**下一步**
- L-05b（Mark 決定國別 → 語言）→ L-05c → L-05d

---

## 2026-12-01｜小修正三件、撤銷匯入批次（F-IMP-7）

**改了哪些檔案**
- `backend/scripts/db_check.py`、`backend/tests/test_db_check.py`：Windows 終端機（cp950）印 ✔／✘ 不再當掉
- `frontend/src/pages/campaigns/CampaignReviewPage.tsx`（＋測試）：待審草稿清空後保留分頁與搜尋，依情況顯示「這個批次的草稿都處理完了」或「沒有待審核的草稿」；整批真的沒有草稿才顯示「這個批次沒有草稿」
- `frontend/src/App.tsx`（＋`Auth.test.tsx`）：L-09，不是管理員停在 `/admin/*` 網址時帶回首頁
- 撤銷匯入：`backend/app/domain/import_rules.py`（保留規則）、`backend/app/services/importer.py`（`plan_revert`、`revert_batch`）、`backend/app/api/v1/imports.py`（`GET /imports/{id}/revert-preview`、`POST /imports/{id}/revert`）、`backend/tests/test_import_revert.py`；`frontend/src/pages/RevertImportDialog.tsx`、`AdminImportsPage.tsx`（紀錄表加「撤銷」按鈕、「已撤銷」標籤）、`api/*`
- `docs/SPEC.md`（F-IMP-7、API、資料表）、`docs/adr/0012-revert-import-batch.md`、`backend/db/schema.sql`（status 註解）；本機 `CLAUDE.md` 第 5 節加上例外與「刪除一律二次確認」（這個檔案沒進版控）

**解決了什麼問題**
- 匯錯檔案或資料錯時可以撤銷：這批新增、沒人動過的公司真的刪除，重新匯入正確檔案就像第一次；已被使用的公司保留並列出原因，評分還原成上一版
- 待審草稿處理完後，原本整個草稿區（含分頁）被換成空狀態，看不到已核准、已寄出的草稿

**做了哪些決定**
- 撤銷用「真的刪除沒人動過的公司」（Mark 選擇），不用軟刪除；寫成 ADR 0012，CLAUDE.md 5.4 加例外
- 所有刪除一律二次確認（Mark 要求）：先看影響範圍，再輸入確認字「撤銷」；後端也檢查確認字，錯誤代碼 `IMPORT_REVERT_CONFIRM_REQUIRED`（不跟「全部核准」共用 `CONFIRM_REQUIRED`）
- 需求編號用 F-IMP-7：前端既有測試已經用了 `test_f_imp_6_*`，避免撞號
- 退訂紀錄一定保留：有退訂聯絡人的公司不刪，避免重新匯入後又寄給已退訂的人

**還沒處理的問題**
- 這批「更新」既有公司時覆蓋的名稱、官網無法還原（舊值沒存）
- `import_batch.status` 沒有 CHECK 約束，已加到 PROGRESS
- 公司頁的「刪除聯絡人」是否符合二次確認，還沒檢查

**下一步**
- L-05 拆成小任務、A-03

---

## 2026-12-01｜M6-09 Vercel 環境變數收尾

**改了哪些檔案**
- `PROGRESS.md`：刪除 M6-09（M6 階段全部完成），狀態表改成下一批小修正

**解決了什麼問題**
- Mark 在 Vercel 後台刪掉多匯入的 `SMTP_*`、`MAIL_TRANSPORT`、`IMPORT_API_KEY`，`DATABASE_URL`、`GROQ_API_KEY` 改成 Sensitive、只勾 Production；這個 commit push 後觸發重新部署，讓新設定生效

**做了哪些決定**
- 無

**還沒處理的問題**
- A-03 中文驗證信模板與自訂 SMTP

**下一步**
- `db_check` 編碼、批次草稿區、L-09、匯入批次刪除

---

## 2026-12-01｜修正快速登入重新整理後 /me 呼叫兩次

**改了哪些檔案**
- `frontend/src/auth/AuthProvider.tsx`：載入使用者的 effect 改依「目前登入身分」（快速登入優先，其次 Supabase 登入者），不再直接依 `sbUserId`
- `frontend/src/pages/auth/Auth.test.tsx`：新增 `test_f_auth_6_demo_reload_calls_me_once`

**解決了什麼問題**
- supabase 模式＋公開 demo 用快速登入後重新整理：先用 X-Dev-User 呼叫一次 `/me`，Supabase 晚一步回報「沒登入」（`sbUserId` 從 undefined 變 null）時 effect 重跑又呼叫一次。現在快速登入時 Supabase 的狀態不影響，`/me` 只呼叫一次

**做了哪些決定**
- 無

**還沒處理的問題**
- 同 2026-12-01 A-02 那則：A-03 中文模板與自訂 SMTP、`db_check` cp950

**下一步**
- M6-09 → A-03

---

## 2026-12-01｜線上 demo 切換為 Email 註冊／登入並實測（A-02）

**改了哪些檔案**
- `PROGRESS.md`：刪除 A-02，狀態表改回 M6-09
- `docs/deploy-vercel-demo.md`：環境變數表改成 `AUTH_MODE=supabase`、`VITE_AUTH_MODE=supabase`
- `docs/adr/0011-supabase-email-signup.md`：狀態改為已上線

**解決了什麼問題**
- Supabase：最短密碼 8、Site URL 與 Redirect URLs（Allow signups、Confirm email 原本就開著）；Vercel：`AUTH_MODE`、`VITE_AUTH_MODE` 改 supabase，新增 `SUPABASE_URL`、`VITE_SUPABASE_URL`、`VITE_SUPABASE_PUBLISHABLE_KEY` 並重新部署（Mark 用 Chrome 擴充功能操作）
- 正式站實測全部通過：註冊 → 收驗證信、點連結後顯示「等管理員開通」→ demo 管理員側欄出現待開通 1 → 開通（角色業務）→ 測試帳號登入進首頁、沒有管理選單 → 錯密碼與不存在帳號都顯示「Email 或密碼錯誤」→ 忘記密碼收信、設定新密碼後直接進首頁

**做了哪些決定**
- 測試帳號用 Mark 提供的信箱，保留為業務角色；測試密碼只放在暫存檔，Mark 重設密碼後已刪除

**還沒處理的問題**
- 用 demo 快速登入後重新整理，`/me` 會呼叫兩次（Supabase 的登入狀態晚一步回報），沒有錯誤，只是多一次請求
- Supabase 後台在 Claude in Chrome 下操作一直逾時，之後後台設定改給 Mark prompt 操作
- 驗證信、重設信仍是 Supabase 英文預設模板與內建寄信（A-03）

**下一步**
- M6-09 → A-03

---

## 2026-12-01｜線上資料庫套用 0021、側欄待開通數量

**改了哪些檔案**
- `frontend/src/components/AppLayout.tsx`、`AppLayout.module.css`、`AppLayout.test.tsx`、`frontend/src/api/hooks.ts`：管理員側欄與帳號選單的「使用者」旁顯示待開通數量（每 5 分鐘、切回分頁時更新）
- `PROGRESS.md`：刪除 A-01，狀態表改成 A-02

**解決了什麼問題**
- 有人自助註冊時管理員看不到，要自己進使用者頁（F-AUTH-5）
- A-01：線上 Supabase 已從 0020 升到 0021（`db_check` 前後檢查都通過；既有 3 個帳號都是已開通），舊版 demo 的 `/me` 仍回 200

**做了哪些決定**
- Mark 同意改完直接 push；新版在 `AUTH_MODE=dev` 下行為不變，切換到 supabase 模式等 Vercel 環境變數改好再重新部署
- Supabase 後台在 Claude in Chrome 下載入太慢、操作一直逾時，改成給 Mark 一段 prompt 用擴充功能操作（A-02）
- Supabase 的 Allow signups、Confirm email、Email provider 已經是開的（Mark 截圖確認）

**還沒處理的問題**
- 最短密碼 8、URL Configuration、Vercel 環境變數與實測（A-02）
- `scripts.db_check` 的 cp950 輸出問題（已列進 PROGRESS）

**下一步**
- A-02 → M6-09

---

## 2026-12-01｜Email 自助註冊／登入（Supabase Auth）與使用者管理

**改了哪些檔案**
- `backend/migrations/versions/0021_app_user_approved_at.py`、`backend/db/schema.sql`、`backend/app/models/tables.py`：`app_user.approved_at`（空 = 自助註冊待開通），CHECK 啟用中一定開通過
- `backend/app/config.py`：`AUTH_MODE=supabase`、`SUPABASE_URL`、`SUPABASE_JWT_SECRET`；公開 demo 可配 supabase 模式
- `backend/app/services/auth.py`：`verify_supabase_token`（JWKS 或 HS256）；自助註冊第一次登入建立成待開通，回 `ACCOUNT_PENDING`
- `backend/app/api/deps.py`：supabase 模式驗 Bearer；X-Dev-User 只在公開 demo 時並存
- `backend/app/api/v1/users.py`：回傳 `is_pending`、`created_at`；開通、改角色、停用寫 `activity_log`
- `frontend/src/auth/`：`supabase.ts`（動態載入的 supabase-js 包裝）、`authErrors.ts`、`passwordRules.ts`、`AuthProvider.tsx`（supabase 模式＋demo 快速登入並存）
- `frontend/src/pages/auth/`：登入頁搬進來，新增註冊、忘記密碼、設定新密碼頁與共用 `AuthCard`
- `frontend/src/pages/AdminUsersPage.tsx`：使用者管理（待開通／全部、選角色開通、停用、重新啟用）；側欄與帳號選單加「使用者」
- `frontend/src/components/PasswordField.tsx`：顯示／隱藏、強度條、規則清單；`Icon` 加 users、eye、eyeOff
- 測試：`backend/tests/test_auth.py`、`test_schema_0021.py`；`frontend/src/auth/authRules.test.ts`、`pages/auth/Auth.test.tsx`、`pages/AdminUsersPage.test.tsx`
- 文件：`docs/adr/0011-supabase-email-signup.md`、`docs/auth-setup.md`、`docs/SPEC.md`（第 2 節登入方式、4.8 F-AUTH-1～7、路由、API、資料表）、`docs/deploy-vercel-demo.md`、兩份 `.env.example`

**解決了什麼問題**
- 公司 Microsoft 365 帳號還沒確定，demo 只能用假帳號；現在可以參考 threads-analyzer 的方式自己用 Email 註冊、登入、忘記密碼

**做了哪些決定**
- Mark 決定：用 Supabase Auth；註冊後要管理員開通；demo 快速登入保留並存（ADR 0011）
- SPEC 第 2 節原本寫「不另外建立帳號密碼」，改成過渡期可用 Email 註冊、正式目標仍是 Entra
- 用新欄位 `approved_at` 分辨「待開通」與「已停用」，訊息與管理頁狀態才不會混在一起
- 沒做 Google 登入（threads-analyzer 有），需要時再加

**還沒處理的問題**
- 線上 Supabase 還沒套 0021、後台與 Vercel 還沒設定（A-01、A-02）；**push 前一定要先做 A-01**
- 本機 `backend/.env` 的 `DATABASE_URL` 指向線上 Supabase，本機開 API 就是直接讀寫線上 demo 資料；這次瀏覽器檢查改用暫時的內嵌資料庫
- 實際收驗證信、重設信的流程只能在 A-02 設定好後測（自動化測試用假的 Supabase）

**下一步**
- A-01 → A-02 → M6-09

---

## 2026-11-30｜績效頁來源中文化、手機點擊目標放大

**改了哪些檔案**
- `frontend/src/pages/performance/PerformancePage.tsx`：資料來源分頁套用 `dataSourceLabel`
- `frontend/src/components/Button.module.css`、`frontend/src/pages/recommendations/Recommendations.module.css`：手機（<768px）小按鈕、檢視切換、已存檢視晶片、國別分頁、公司名稱按鈕最小高度 36px，列表勾選框放大到 24px；768px 以上恢復原本緊湊尺寸
- `frontend/src/pages/performance/Performance.test.tsx`：新增來源分頁中文測試

**解決了什麼問題**
- 績效頁來源欄還是英文代碼；手機點擊目標偏小（約 26～30px）

**做了哪些決定**
- 最小高度用 token 組合 `calc(var(--space-5) + var(--space-3))`，不新增 token、不寫死 px
- 邀請信測試批次「probe」「demo-ai」**沒有刪**：系統沒有刪除批次的功能，直接動 Supabase 會連帶牽動案件與寄信紀錄（C-0001～0003 的 demo 資料依賴它們），需 Mark 決定

**還沒處理的問題**
- 邀請信批次的測試資料清理方式待決定（見上）

**下一步**
- 無

---

## 2026-11-30｜線上全站走查：手機版頁首與四項文字／狀態修正

**改了哪些檔案**
- `frontend/src/pages/recommendations/Recommendations.module.css`：頁首列與標題列允許換行、標題與切換鈕不折字（手機 375px 原本被擠成直排）
- `frontend/src/lib/labels.ts`：紀錄動作補上 `send`／`case_open`／`case_update` 等中文；新增 `dataSourceLabel()`（協會名錄、B2B 平台、展覽名錄…，不認得的照原文）
- `frontend/src/pages/overview/OverviewPage.tsx`：來源成效表用 `dataSourceLabel`
- `frontend/src/pages/RecommendationsPage.tsx`：名單池 0 家時「再取 20 家來審核」停用並顯示原因
- `frontend/src/pages/cases/CasesPage.tsx`：待辦案件「下一步」依狀態寫明要做什麼（已回覆／洽談中／未回應），取代一律「等待處理」
- 對應測試：`labels.test.ts`、`ReviewAssignment.test.tsx`、`Cases.test.tsx`、`Overview.test.tsx`

**解決了什麼問題**
- 手機版推薦名單頁首標題與切換鈕被擠成一字一行
- 公司詳情紀錄、首頁來源成效出現英文代碼
- 名單池空了還能按「再取 20 家」，沒有說明
- 案件頁「我的待辦 2」但逾期 0、待追蹤 0，下一步又只寫「等待處理」

**做了哪些決定**
- 資料來源是匯入檔的自由文字，只對照已知幾個值，其餘照原文顯示，不改後端資料
- 名單池是否為空以審核佇列 `total === 0` 判斷

**還沒處理的問題**
- 手機版部分點擊目標低於 36px（篩選晶片約 30px、清單公司名稱按鈕 26px）
- 邀請信批次留有測試資料「probe」「demo-ai」
- 績效頁的資料來源欄位尚未套用 `dataSourceLabel`

**下一步**
- 依上面三點視需要處理

---

## 2026-11-30｜公司詳情概覽兩欄、檢視模式寫進網址

**改了哪些檔案**
- `frontend/src/pages/recommendations/CompanyDetailPanel.tsx`、`CompanyDetail.module.css`：概覽分頁在桌機（≥1024px）分左右兩欄（左：推薦理由、基本資料；右：能不能聯絡、官網摘要），寬度放寬到 72rem；聯絡人、紀錄分頁與側欄維持單欄
- `frontend/src/pages/RecommendationsPage.tsx`：檢視模式（審核／完整清單）改由網址 `?view=` 決定；和該路由預設模式相同時不寫；排序、篩選、已存檢視、切換按鈕都會保留

**解決了什麼問題**
- 公司詳情有官網摘要時，1280×800 會多出約 90px 整頁捲軸；兩欄後高度少約 190px
- 在完整清單點排序或篩選後網址掉了 `view=list`，重新整理或分享連結會跳回審核模式

**做了哪些決定**
- 只改概覽分頁，不推翻另一個 session 的「單欄、一次看一件事」設計；其他分頁維持單欄
- `view` 從 React state 改成直接從網址推導，瀏覽器上一頁、下一頁也會跟著切換模式

**還沒處理的問題**
- 無

**下一步**
- 線上驗證

## 2026-11-30｜桌機版優化九項線上驗證

**改了哪些檔案**
- `PROGRESS.md`：新增一項待決（公司詳情桌機版是否改兩欄）

**解決了什麼問題**
- 部署 `eb95aa6` 後，在 `https://howder-leads.vercel.app` 以桌機寬度（模擬 1280×800）逐項驗證：首頁成交金額 0 不強調 ✓；完整清單密度切換（舒適 99px → 緊湊 87px，記在瀏覽器）與三個排序表頭、點「公司」後網址 `sort=name` 且依名稱排列 ✓；建立批次三種方式說明、「前往今日審核」連結、「請先勾選要寄的公司」✓；案件頁「說明」「匯出 CSV」✓；邀請信搜尋框有樣式（寬度 188px → 885px）、鍵盤焦點框、沒待辦時預設「全部」✓；公司詳情官網連結只在「基本資料」出現一次、「能不能聯絡」標「有官網」✓

**做了哪些決定**
- 公司詳情完整頁面是另一個 session 後來刻意改成的單欄限寬分頁設計，我不擅自改回雙欄，只記下待決

**還沒處理的問題**
- 首頁「名單池：新名單待審核」那一行，線上示範資料的名單池已無待審，所以只有單元測試驗證，沒在線上實際看到
- 完整清單點排序後網址不含 `view=list`（既有行為，其他篩選也是），重新整理會回到審核模式

**下一步**
- 無

## 2026-11-30｜桌機版 UI 優化九項

**改了哪些檔案**
- `frontend/src/pages/overview/OverviewPage.tsx`、`Overview.module.css`：「今天需要處理」件數只算逾期、追蹤等真正要處理的事，名單池待審另列一行（虛線、淡色）；成交金額為 0 時不強調；名單概況的「待審核」在全部都還沒審核時註明
- `frontend/src/pages/recommendations/CompanyList.tsx`、`Recommendations.module.css`、`RecommendationsPage.tsx`、`lib/density.ts`：完整清單加「舒適／緊湊」切換（記在瀏覽器）、推薦理由最多兩行（緊湊一行並收起標籤）、表頭「推薦度／公司／狀態」可點排序
- `frontend/src/pages/campaigns/CampaignNewPage.tsx`、`Campaigns.module.css`：三種生成方式各一行說明（aria-describedby）、沒有可寄公司時給「前往今日審核」連結、按鈕不能按時旁邊寫原因
- `frontend/src/pages/recommendations/ReadinessBlock.tsx`、`CompanyDetailPanel.tsx`：完整頁面的官網只在「基本資料」留連結，「能不能聯絡」改標「有官網」（側欄照舊）
- `frontend/src/pages/cases/CasesPage.tsx`：右上角「？」「⋯」改成有文字的「說明」「匯出 CSV」按鈕

**解決了什麼問題**
- 桌機版逐頁檢查發現的語意與引導問題：首頁「待處理 12,902 件」是名單池總數卻像個人待辦；完整清單一屏只看得到 4～5 家且不能排序；建立批次沒說明三種方式差別、空狀態沒出路、按鈕為何不能按不清楚；官網連結重複；匯出藏在「⋯」

**做了哪些決定**
- 排序只用後端已支援的三種（推薦度、名稱、最近更新），不新增後端排序欄位
- 「待審核」概況卡不刪除（既有測試與設計要求它跟著篩選走），改成在全部未審時加註
- 案件頁匯出只有一個動作，直接做成按鈕，不再包在選單裡

**還沒處理的問題**
- 本機服務隨對話重啟會停掉，這批改動未在本機畫面上逐項看過（以 151 項單元測試與建置驗證），改在線上部署後驗證
- 「更多操作 ⋯」在案件詳情頁仍是選單（那裡有多個動作）

**下一步**
- 線上驗證這批改動

## 2026-11-30｜桌機版 UI 檢查：修兩個跑版與一個焦點問題

**改了哪些檔案**
- `frontend/src/pages/campaigns/Campaigns.module.css`：補上 `.searchField`（邀請信列表與批次審核的搜尋框原本完全沒有樣式，輸入欄只有約 188px、提示文字被截斷、圖示在框外）
- `frontend/src/pages/recommendations/Recommendations.module.css`：完整清單的星級欄位加寬（7.5rem → 9rem），「A 級」不再壓到公司名稱欄
- `frontend/src/pages/cases/Cases.module.css`、`Templates.module.css`、`Campaigns.module.css`：搜尋框外層在鍵盤聚焦時顯示焦點框（輸入欄自己的外框被關掉，鍵盤使用者看不到游標位置）

**解決了什麼問題**
- 用桌機寬度（模擬 1280）逐頁檢查發現的：搜尋框無樣式（既有 bug）；「A 級」超出欄寬 16px（上一輪加「級」字造成）；搜尋框沒有鍵盤焦點框

**做了哪些決定**
- 桌機版其他優化建議（見對話）只列出，沒有動：首頁「待處理 12,902 件」的語意、完整清單密度與排序、建立批次的說明與空狀態引導等

**還沒處理的問題**
- 本機服務在對話重啟時會停掉，這次修正沒有在本機畫面上看到（改在線上驗證）

**下一步**
- 依使用者決定挑選桌機版優化項目

## 2026-11-30｜UI/UX 優化十二項（以手機審核為主）

**改了哪些檔案**
- `frontend/src/pages/recommendations/ReviewWorkspace.tsx`、`.module.css`：手機的審核按鈕固定在畫面底部、工作佇列收起；位置改成「第 1 / N 筆」；稍後的說明；畫面直接顯示快速鍵
- `frontend/src/pages/RecommendationsPage.tsx`、`Recommendations.module.css`：手機第一屏精簡（標題與篩選同一列、國別分頁整列）、「名單池待審 N 家」、區塊間距統一、清單空狀態的「清除篩選」
- `frontend/src/components/Toast.tsx`、`Toast.module.css`：新的浮出提示（6 秒自動消失、可關閉、role="status"），取代推薦、邀請信審核、名單管理、郵件模板四頁的頁面內文字提示
- `frontend/src/components/Stars.tsx`：優先級顯示「A 級」
- `frontend/src/components/AppLayout.tsx`、`.module.css`：手機與平板不顯示「工作／管理」小標，管理項目收進帳號選單
- `frontend/src/pages/campaigns/CampaignsPage.tsx`、`Campaigns.module.css`：搜尋不到時的「清除搜尋／看全部批次」按鈕；批次審核頁摘要卡片收緊

**解決了什麼問題**
- 手機上審核的主要按鈕要往下滑、第一屏幾乎都是控制項而不是要審的公司（實測按鈕在 1031px、卡片在 558px）；三個「待審」數字混在一起；「A」看不出是什麼；快速鍵藏在「？」；「稍後」沒說明；導覽的小標位置怪；成功提示佔版面且不會消失

**做了哪些決定**
- 浮出提示不搶焦點（用 `role="status"` 讓螢幕閱讀器唸），取代原本把焦點移到提示文字的做法
- 快速鍵提示只在有實體鍵盤與滑鼠的裝置顯示（`hover: hover` 且 `pointer: fine`）
- 管理項目在桌機仍在側欄，手機與平板才放帳號選單，兩處不同時出現

**還沒處理的問題**
- 浮出提示只用單元測試驗證，沒有在畫面上實際觸發（會改到本機資料庫的名單認領）
- 手機審核頁在本機以 375×812 看過；線上版未再逐頁看手機畫面

**下一步**
- 無

## 2026-11-30｜圖示、動畫與用語（線上驗收後的設計決定）

**改了哪些檔案**
- `frontend/src/components/Icon.tsx`、`Icon.module.css`：自己畫的線條圖示（首頁、審核、信、案件、績效、上傳、檔案、搜尋），顏色跟著文字、aria-hidden
- `frontend/src/components/AppLayout.tsx`、`AppLayout.module.css`：側欄每個連結加圖示；換頁時內容淡入並微微上移
- `frontend/src/components/Button.module.css`：按下去有縮小回饋與背景過場
- `frontend/src/pages/*`：四個搜尋框的 ⌕ 改成圖示；「再領 20 家」改成「再取 20 家來審核」，提示文字同步（已取得／可取）

**解決了什麼問題**
- 整個系統原本沒有圖示、頁面切換沒有動畫、「領」對新人不直觀（線上驗收的建議，使用者同意全做）

**做了哪些決定**
- 圖示用內嵌 SVG 自己畫，不引入圖示套件（CLAUDE.md 第 7 節不引入帶樣式的元件庫）；旁邊一定有文字，圖示只輔助辨識
- 動畫只做淡入、按下回饋，時間用既有的 `--motion-*` token；使用者設定「減少動態效果」時全部停掉
- 用語只改「再領 20 家」；資料與術語表裡的「認領」（`owner_id`）不動

**還沒處理的問題**
- 手機導覽列加了圖示後項目變寬，名單管理與郵件模板要往右滑才看得到（原本就需要滑動）

**下一步**
- 無

## 2026-11-30｜線上驗收：Bug 檢查與新使用者上手改善

**改了哪些檔案**
- `frontend/src/pages/overview/OverviewPage.tsx`、`Overview.module.css`：首頁「怎麼開始」四步驟（還沒寄過信才顯示）、回覆率 — 旁註「樣本不足，暫不計算」、來源成效表在矮螢幕只顯示一列半
- `frontend/src/pages/campaigns/CampaignsPage.tsx`、`CampaignReviewPage.tsx`：邀請信列表沒有待辦時預設看全部；批次寄完後的空畫面改成說明
- `frontend/src/components/StateView.*`、`styles/global.css`：載入轉圈；減少動態效果設定
- `frontend/src/main.tsx`：部署後舊分頁動態載入失敗時自動重新整理一次
- `vercel.json`：缺少的 `/assets/*` 回 404，不再回首頁

**解決了什麼問題**
- 線上驗收（10 個頁面、14 項刁難測試）沒有 JS 錯誤、沒有 500；找到的都是使用體驗問題：新使用者看到空列表、「回覆率 —」沒說明、批次寄完顯示「沒有草稿」、沒有任何新手引導、載入只有文字
- 部署新版的瞬間，仍開著的舊分頁會白畫面（舊程式檔被換掉，伺服器卻回首頁當檔案）

**做了哪些決定**
- 新手引導只在 `kpis.sent === 0` 時顯示，每步都是連結，不另外做教學彈窗
- 圖示、頁面動畫、「領」的用語屬設計決定，列在 PROGRESS 請使用者決定，這次不動

**還沒處理的問題**
- 部署新版後仍需重新整理一次的情況已用自動重新整理緩解，但沒有版本提示
- 線上資料庫仍留有測試用的範例公司與批次

**下一步**
- 使用者決定圖示、動畫與用語後再做

## 2026-11-30｜M6-09 Vercel demo 上線並實測通過

**改了哪些檔案**
- `vercel.json`：函式區域改 `sin1`（新加坡），和 Supabase 同區
- `docs/deploy-vercel-demo.md`：線上實測結果、不要整份匯入 `.env` 的提醒、預算改 10 秒

**解決了什麼問題**
- 專案擁有人在 Vercel 後台匯入整份 `.env`，多出 `SMTP_*`、`MAIL_TRANSPORT`、`IMPORT_API_KEY`，且 `MAIL_ALLOWED_RECIPIENTS`（真實測試信箱）讓 demo 假聯絡人全被擋；已把 `MAIL_ALLOWED_RECIPIENTS` 在 Vercel 上改成 `@example.com`，重新部署後建批次恢復正常
- 寄一封信要約 10 秒：函式在美東、資料庫在新加坡，每次查詢跨洋；改 `sin1` 後讀取約 0.8 秒、Cron 約 1 秒
- 一次 `/jobs/run` 實測跑到 37 秒（預算 20 秒只在兩筆工作之間檢查）；線上 `INLINE_JOB_BUDGET_SECONDS` 改 10

**做了哪些決定**
- 重新部署一律用 push（`create_git_project` 只會建預覽部署，不是正式網址）
- 多匯入的敏感變數不由我刪除或重建，請專案擁有人在後台處理
- 實測時在線上資料庫留下 3 家假公司（範例公司）、2 個批次、3 件案件，作為 demo 資料

**還沒處理的問題**
- Vercel 環境變數收尾（刪除不該上雲的變數；`DATABASE_URL`、`GROQ_API_KEY` 重建為 Sensitive 且只 Production），之後需要再 push 一次
- 線上用瀏覽器走一遍 UI 沒做（只用 API 實測，前端 pump 在本機 inline 實跑過）
- Python 打包 350 MB，超過標準大小（Vercel 自動最佳化，部署成功）

**下一步**
- M6-09 收尾

## 2026-11-30｜M6-09 部署到 Vercel（前端上線，API 待補金鑰）

**改了哪些檔案**
- `vercel.json`：加上 `"framework": null`，關掉 Vercel 的 FastAPI 框架偵測
- `docs/deploy-vercel-demo.md`：新增實際部署紀錄與注意事項

**解決了什麼問題**
- 本機 70 個 commit 推到 GitHub（遠端為公開 repo；推送前掃描過新增內容，沒有金鑰或真實資料）
- 建立 Vercel 專案 `howder-leads` 並連到 GitHub，用 API 設好 19 個環境變數（`DEMO_PASSWORD`、`CRON_SECRET` 為新產生的隨機值，Sensitive）
- 第一次部署首頁回 500：Vercel 把專案偵測成 FastAPI 框架，連 `/` 都送進 Python 函式；關掉偵測後首頁與前端路由 200
- 從執行期日誌確認 Python 函式在 Vercel 上能載入，且設定檢查有效（缺 `GROQ_API_KEY` 時拒絕啟動）

**做了哪些決定**
- 只用 API 設定非機密與新產生的變數；使用者既有的 `DATABASE_URL`、`GROQ_API_KEY` 不由我讀出再送出，請專案擁有人在 Vercel 後台自己加
- 環境變數只設 Production；預覽部署不帶資料庫

**還沒處理的問題**
- `/api/*` 仍 500，因為缺 `GROQ_API_KEY`（與 `DATABASE_URL`）；補上後重新部署
- demo 檢查表（登入擋密碼、匯入、建批次、寄出沙盒、Cron）還沒在線上跑
- Python 打包 350 MB，超過標準大小（Vercel 自動最佳化，部署成功）
- 公開 repo 現在包含 `CHANGELOG.md`（內容已掃描過）

**下一步**
- M6-09：補兩個金鑰、重新部署、跑完檢查表

## 2026-11-30｜M6 inline 模式本機實跑通過

**改了哪些檔案**
- `frontend/vite.config.ts`：開發代理可用 `VITE_API_TARGET` 指到別的後端（實跑時另開 8001 埠）
- `frontend/src/pages/campaigns/Campaigns.module.css`：批次審核頁的摘要五格排成一排，草稿表格才有足夠高度

**解決了什麼問題**
- 在全新的隔離資料庫（空資料庫，migration 0001～0020 全部套用成功）以 `JOB_MODE=inline`＋Groq＋沙盒寄信啟動後端，用瀏覽器（1024×768）走完整流程，沒有任何 worker
- 實跑結果：登入後自動接著做上次沒做完的工作；建立批次（整封 AI 撰寫）一次呼叫就補抓摘要並產生 3 封草稿（Groq，主旨各不相同）；全部核准、寄出（沙盒）6 秒內完成，案件自動建立；案件回填備註後客戶態度自動顯示「有興趣・AI 判斷」
- 案件詳情頁版面第一次親眼看過：整頁不捲、時間軸內部捲動，正常
- 批次審核頁發現草稿表格只剩一列高，已把摘要排成一排修正

**做了哪些決定**
- 實跑用我自己的隔離資料庫（內嵌 PostgreSQL）與另開的埠，沒有碰使用者的 8000／5173 與 Docker 資料庫
- 測試收件白名單 `MAIL_ALLOWED_RECIPIENTS` 在沙盒模式下仍會擋公司；Vercel demo 不設這個變數所以不受影響

**還沒處理的問題**
- 批次全部寄完後草稿區顯示「這個批次沒有草稿」，文字容易誤解（已記在 PROGRESS）
- 測試資料夾 `C:\howder-m6test`（隔離資料庫的檔案）我的刪除指令被安全檢查擋下，沒有刪，可自行刪除
- 批次審核頁的草稿表格在「待審核有很多封」時的版面沒有再看（實跑時草稿已全部處理完）

**下一步**
- M6-09：實際部署到 Vercel 並跑完 `docs/deploy-vercel-demo.md` 的檢查表

## 2026-11-30｜Groq 實測，預設模型改成 qwen/qwen3.8-27b

**改了哪些檔案**
- `backend/app/config.py`、`.env.example`、`docs/deploy-vercel-demo.md`、`docs/adr/0009-…`：`GROQ_MODEL` 預設值改成 `qwen/qwen3.8-27b`；本機 `.env` 同步

**解決了什麼問題**
- 實測發現預設的 `llama-3.3-70b-versatile` 已在 Groq 下架（404）。帳號現有的對話模型是 `qwen/qwen3.8-27b`、`openai/gpt-oss-120b`、`openai/gpt-oss-20b`
- 一開始 Groq 回 403 是網路出口被擋（VPN 的 IP），關掉 VPN 後正常

**做了哪些決定**
- 選 qwen（中文較強、不需要額外的推理參數）；`gpt-oss` 系列沒有測
- 實測結果：AI 段落、整封信、官網摘要、態度分類全部成功，繁體中文、沒有簡體字，LLM 單次約 0.2～0.7 秒

**還沒處理的問題**
- 態度分類把「對方說目前沒有預算，之後再聯絡」判成中性（也可視為偏負面），要不要調提示詞待觀察
- 只各測一次，沒有抽查大量品質

**下一步**
- M6-11 本機 inline 模式實跑；M6-09 實際部署

## 2026-11-30｜M6 Demo 全放 Vercel：背景工作改成「用到才呼叫」

**改了哪些檔案**
- `backend/app/config.py`：新增 `JOB_MODE`（queue／inline）、`INLINE_JOB_BUDGET_SECONDS`、`INLINE_GENERATE_BATCH`、`CRON_SECRET`、`PUBLIC_DEMO`、`DEMO_PASSWORD`、`DB_NULL_POOL`；`PUBLIC_DEMO` 一律要求寄信沙盒與 demo 密碼
- `backend/app/workers/runner.py`：`run_inline`（有時間預算、至少做一筆、先收回卡住的工作）、草稿分批 `generate_batch`
- `backend/app/api/v1/jobs.py`、`router.py`：`POST /jobs/run`（登入者呼叫）、`GET /cron/run`（Bearer `CRON_SECRET`，補排每日催辦）
- `backend/app/services/generator.py`、`site_service.py`、`importer.py`、`campaign_service.py`：草稿一次做一批、沒做完 `Reschedule`；inline 匯入不再一次排上千家摘要；AI 批次建立前先補抓缺少的摘要並排到最前面
- `backend/app/api/deps.py`、`db.py`：demo 密碼（`X-Demo-Password`）；NullPool
- `backend/migrations/versions/0020_enable_rls.py`、`tests/test_rls.py`：所有資料表開 RLS（單獨 commit）
- `frontend/src/api/jobPump.ts`、`main.tsx`、`auth/AuthProvider.tsx`、`pages/LoginPage.tsx`：任何動作成功後、登入後自動呼叫 `/jobs/run` 直到做完；demo 密碼欄位
- `api/index.py`、`vercel.json`、`.vercelignore`、`requirements.txt`、`docs/deploy-vercel-demo.md`：Vercel 部署設定與檢查表
- `docs/adr/0010-…`：狀態改為已實作

**解決了什麼問題**
- 沒有常駐 worker 也能完成產生草稿、寄信（沙盒）、官網摘要、回覆態度判斷與每日催辦，DB 接好即可在 Vercel 上 demo

**做了哪些決定**
- 不把每種工作各寫一支 API，而是保留 `job` 佇列當「做到哪裡」的紀錄，由 `/jobs/run` 就地執行到期的工作：同一份業務邏輯、同一批測試，使用者關頁面後下次登入會接著做
- 新增的公開 demo 登入（`PUBLIC_DEMO`＋`DEMO_PASSWORD`）超出原本任務，但沒有它就得把 dev 登入（只要輸入 email）直接開在網路上
- 依使用者指示刪除 M5（M5-01～M5-04：來源管理、產品標籤、專用信箱轉寄、BI 儀表板）：不做
- M6-06（態度判斷）不另寫程式：回填存檔後 pump 呼叫 `/jobs/run` 就會做完，已加測試

**還沒處理的問題**
- 還沒實際部署到 Vercel：函式最長執行時間、Cron 頻率、套件大小要以實際部署結果為準
- 前端沒有在 `JOB_MODE=inline` 的瀏覽器畫面實際看過（只有單元測試）
- 沒有 Groq 金鑰，LLM 相關只用假實作測過

**下一步**
- M6-11 本機 inline 實跑；M6-10 Groq 實測；M6-09 實際部署

## 2026-11-30｜進度檔規則改成「完成就刪」、刪除 Outlook 相關任務

**改了哪些檔案**
- `CLAUDE.md`：第 11 節檢查清單與第 13 節改成「完成的任務直接從 `PROGRESS.md` 刪除並記入日誌」，不再打勾填日期；狀態表只寫現在與接下來的事
- `PROGRESS.md`：狀態表不再提已完成的內容；刪除「等負責人拿到 Outlook 帳號」一節

**解決了什麼問題**
- 讓 `PROGRESS.md` 的規則和實際做法一致（上一則已把所有 `[x]` 刪掉）

**做了哪些決定**
- 依使用者指示刪除 M2-26（向 IT 確認公司對外信箱）、M2-20（個人 Microsoft 帳號登入）、M2-21（個人帳號連結 Outlook）：不再列為待辦。ADR 0007 與 `docs/it-mail-questions.md` 保留當參考；日後要做時重新排任務
- 「卡住 / 待確認」不再列 Outlook 帳號

**還沒處理的問題**
- CLAUDE.md 其他段落仍提到 Microsoft Graph、Outlook 寄信（那是規格與安全規則，不是待辦），沒有改動

**下一步**
- M6-02：`JOB_MODE` 與就地執行入口

## 2026-11-30｜PROGRESS.md 只留目前與未來的工作

**改了哪些檔案**
- `PROGRESS.md`：488 行縮成約 57 行，只留進行中、等待別人、未來的任務
- `docs/adr/0010-vercel-demo-on-demand-jobs.md`、`PROGRESS.md`（M6）：新增（見上一則決定）

**解決了什麼問題**
- 進度檔塞滿已完成的 `[x]` 項目、已完成的交接卡片，要找「現在該做什麼」很費力

**做了哪些決定**
- 依使用者指示：完成的與已表明不用的直接刪，不再留 `[x]`。完成的歷史以本日誌和 git 為準
- 整段刪除：M0～M4 全部任務、M2 的 M2-15～M2-19、M2-22～M2-25（含交接卡片）、M1-03、L-01～L-04、「開工前必讀」「建議順序與分工」，以及「開發中發現」裡所有已完成的項目
- 刪除未完成但已被取代的任務：「上線方式決定：前端放 Vercel、後端放常駐主機或改 Cron」（已由 ADR 0010 決定）；「資料庫改 Supabase」併入 M6-08；「國外公司唯一鍵（SPEC 11-6）」已由 L-01 的「國別＋編號」解決；「公司地端 LLM GPU 主機（SPEC 11-10）」已因改用 Groq 不再卡關
- 保留「開發環境」一節（CLAUDE.md 第 3 節指向它）；Ollama 環境變數與兩個資料庫的差異寫在那裡
- 注意：CLAUDE.md 第 13 節仍寫「把 `[ ]` 改成 `[x]` 並填日期」，與這次做法不同，需要使用者決定是否同步修改

**還沒處理的問題**
- 上面 CLAUDE.md 第 13 節與新做法的不一致

**下一步**
- M6-02：`JOB_MODE` 與就地執行入口

## 2026-11-29｜官網摘要加速：JSON 模式與排程範圍

**改了哪些檔案**
- `backend/app/services/site_service.py`、`backend/tests/test_site_summary.py`：官網摘要請求明確啟用 JSON 輸出模式，並測試請求旗標
- `backend/app/services/importer.py`、`backend/tests/test_site_schedule.py`：匯入時只替已通過或正在審核佇列的公司排摘要，補上已通過 D 級與已排除 A/B/C 級的回歸測試

**解決了什麼問題**
- 摘要模型收到結構化輸出要求，減少格式不合導致的重試
- 不再替已排除的公司浪費抓取與 LLM 工作；已通過的公司即使是 D 級，重新匯入官網後也能排摘要

**做了哪些決定**
- 自動匯入只排 `approved`，或 `pending_review` 且優先級為 A/B/C 的公司；D 級仍等通過審核，手動「重新抓取」流程不變
- A 與 E 分開提交，方便單獨回溯

**還沒處理的問題**
- Ollama 多 worker 並行（B）尚未修改；仍需另外實測 GPU 滿載時的實際吞吐量

**下一步**
- 觀察新排程規則與 JSON 模式在實際佇列的失敗率，再決定是否調整 worker 數量

## 2026-11-29｜LLM 新增 Groq 提供者，Supabase 與上線方式先寫 ADR

**改了哪些檔案**
- `backend/app/services/llm.py`：新增 `GroqClient`（沿用 OpenAI 相容的 `LocalLlmClient`，加 Bearer 金鑰、不送 Ollama 專用欄位、401／403 對應 `LLM_AUTH_FAILED`）
- `backend/app/config.py`、`backend/.env.example`：`llm_provider` 多一個 `groq`，新增 `GROQ_API_KEY`、`GROQ_MODEL`
- `backend/tests/test_llm.py`：Groq 的請求格式、錯誤對應、設定檢查、測試環境不建真實 client
- `docs/adr/0009-groq-llm-and-hosted-deploy.md`：決定與風險

**解決了什麼問題**
- 三個用到 LLM 的地方（AI 寫信、官網摘要、回覆態度）都經過 `get_llm_client`，只要設 `LLM_PROVIDER=groq` 與金鑰就一起切換

**做了哪些決定**
- 預設仍是 `local`，沒填金鑰不會動；沒有真的連 Groq 測過（需要金鑰）
- Supabase 只是換連線字串，但佇列用 SKIP LOCKED 與 LISTEN/NOTIFY，不能走 Transaction pooler
- Vercel 只適合放前端；worker 是常駐程式，建議放其他主機（見 ADR 0009）

**還沒處理的問題**
- 客戶資料送到雲端（推翻 ADR 0006 的理由），需負責人確認；`llm_smoke.py`、`llm_bench.py` 仍只支援本機

**下一步**
- 取得 Groq 金鑰後實測；決定上線主機

## 2026-11-29｜官網摘要「立刻抓取」插隊與處理中提示

**改了哪些檔案**
- `backend/app/services/site_service.py`：新增 `enqueue_now`（手動抓取排到最前面，已在抓就不動）；重複檢查改由資料庫用 payload 的 company_id 篩選
- `backend/app/api/v1/companies.py`：重新抓取 API 改呼叫 `enqueue_now`
- `backend/tests/test_site_summary.py`：新增插隊測試
- `frontend/src/api/hooks.ts`：新增 `useCompanyWatch`（排進去後每 5 秒重新讀公司，最多 3 分鐘）
- `frontend/src/pages/recommendations/SiteSummarySection.tsx`、`.test.tsx`：按下後顯示「已排到最前面」、按鈕變「處理中…」，摘要出來自動更新

**解決了什麼問題**
- 按「立刻抓取」沒反應：公司 759 的工作排在約 2400 筆批次佇列後面，手動按又因「已在排隊不重複排」被略過，畫面也沒有任何回饋
- 排工作每次把所有排隊中的工作載入記憶體比對，匯入上千家會越來越慢

**做了哪些決定**
- 插隊用固定很早的 `run_after`（2000-01-01），不新增優先權欄位，不動 schema
- 前端只在按下後才輪詢，不對所有公司輪詢，避免平白增加請求

**還沒處理的問題**
- 匯入時一次排上千筆、worker 約每分鐘 5 家的速度，整批做完要好幾小時；是否要加快或限制批次大小未決定
- 3 個狀態為 running 的舊工作曾卡住（已被 worker 重新領走），沒有逾時回收的測試保證，需要時再查
- 我在自己的環境誤啟動過一個空的內嵌 PostgreSQL（52360），已提醒結束

**下一步**
- 看實際抓取結果；M5-01 來源管理先拆細

## 2026-11-29｜案件聯絡人退訂後自動換人（F-CASE-5）

**改了哪些檔案**
- `backend/app/services/case_service.py`：新增 `switch_contact_after_unsubscribe`，挑 contact_id 最小、還沒退訂的聯絡人
- `backend/app/services/contact_service.py`：`unsubscribe` 在公司還有其他聯絡人時呼叫上面的函式（案件頁與聯絡人 API 兩條路徑共用）
- `backend/tests/test_cases.py`：三個測試（案件頁退訂、聯絡人 API 退訂會換人；退訂別人不換）
- `frontend/src/lib/labels.ts`：往來紀錄加上「案件換聯絡人」標籤

**解決了什麼問題**
- 案件的聯絡人退訂、公司還有其他聯絡人時，案件 `contact_id` 仍指向已退訂的人，之後回填或再寄信會用到他

**做了哪些決定**
- 只記在公司 `activity_log`（`case_contact_switch`），不在案件時間軸加 `case_update`：`result` 有 CHECK 限制，而且 `sent` 是寄出數與逾期催辦的依據，不能塞沒有實際回填的資料
- 沒有其他聯絡人時走原本流程（公司不再聯絡、案件結案），這次不動

**還沒處理的問題**
- 取消退訂不會把案件換回原聯絡人（業務可手動選）
- 後端另有他人未 commit 的 migration `0019`（國家／統編），已請另一個 session 收尾

**下一步**
- M5 先拆細；Microsoft／Outlook 相關等負責人拿到帳號

## 2026-11-29｜桌機版各頁不出現整頁捲軸

**改了哪些檔案**
- `frontend/src/components/AppLayout.module.css`：桌機版內容區底部不再多留 96px（那是推薦清單固定批次列用的）
- `frontend/src/pages/overview/*`：漏斗與待辦 1024px 起並排、收緊間距；高度 860px 以下漏斗改兩欄
- `frontend/src/pages/CompanyPage.*`、`recommendations/CompanyDetail*`：公司完整頁面分兩欄，往來紀錄自己捲動
- `frontend/src/pages/campaigns/*`：建立批次左設定右選對象；邀請信列表、批次審核改內部捲動
- `frontend/src/pages/RecommendationsPage.tsx`、`recommendations/Recommendations.module.css`：完整清單只讓清單捲動，勾選批次列時補底部空間
- `frontend/src/pages/cases/*`：案件清單、詳情時間軸改內部捲動，並改寫 CSS 開頭註解
- `AdminImportsPage.tsx`、`performance/PerformancePage.tsx`、`Templates.module.css`：匯入紀錄、績效表格改用 `scrollBox`，模板清單加高度上限

**解決了什麼問題**
- 1024×768、1280×720、1440×900 下，9 個路由（首頁、推薦、公司詳情、邀請信、建立批次、案件、績效、名單管理、郵件模板）都量到 `main.scrollHeight <= clientHeight`；推薦完整清單原本在 1024×768 高達 5051px

**做了哪些決定**
- 只動桌機版（≥1024px），手機與平板維持原樣
- 使用者指示案件等清單頁改成內部捲動，推翻原本 `Cases.module.css`「內容跟頁面捲動」的設計
- 底部 96px 改成只有推薦清單有勾選時才補（`.bulkSpacer`），不是全站預留
- 修改手法：頁面外層固定高度 `calc(100dvh - 上下內距)`，清單區 `flex: 1; overflow-y: auto`，表頭 sticky

**還沒處理的問題**
- 開發資料庫沒有案件、批次、績效資料：案件／邀請信列表是在頁面塞假列驗證；案件詳情、批次審核沒能親眼看過版面
- `CHANGELOG.md` 在 `.git/info/exclude`，只存在本機、不進版控
- 邀請信列表 API 測試時一度回 500（另一個 session 改後端中），與本次無關

**下一步**
- 有真實案件與批次後，用 1024×768 再量一次這幾頁（對應 `PROGRESS.md`「開發中發現」最後一項）

## 2026-11-18｜M2-15 真實寄信驗收（Gmail）、M4-06l、M4-06g、前端小修

**改了哪些檔案**
- `frontend/src/App.tsx`：頁面改成依路由延遲載入（`React.lazy`），登入頁照常直接載入
- `frontend/src/components/AppLayout.tsx`：內容區加 `Suspense`，頁面下載時只在內容區顯示「載入中」，導覽列不動
- `frontend/src/auth/AuthProvider.tsx`：MSAL 改成動態 `import()`，dev 模式完全不下載
- `frontend/src/pages/AdminImportsPage.test.tsx`：新增 7 個元件測試（預覽差異、略過錯誤列匯入、全部錯誤不能匯入、取消、中文錯誤訊息、紀錄的空／錯誤重試／列表）
- `docs/adr/0006-local-llm-first.md`：M4-06l 完整流程實測結果
- `CLAUDE.md`：第 3 節指令加上 `smtp_check`、`ollama serve`、`llm_smoke`、`llm_bench`（負責人同意）
- `PROGRESS.md`：M2-15、M4-06g、M4-06l 與開發中發現的三項打勾，更新狀態表

**解決了什麼問題**
- M2-15：outlook.com 不能用密碼登入 SMTP（M2-25），改用 Gmail＋應用程式密碼，程式不用改，只改 `.env` 的 `SMTP_HOST`。全新空資料庫、10 家測試公司＋1 家 `blocked@example.com`：blocked 在建立批次時就被「收件者不在測試白名單」排除；10 封模板信每分鐘 1 封寄出、0 失敗，每封結尾有退訂說明。
- M4-06l：sandbox、全新空資料庫、`qwen3:8b`、`LLM_CONCURRENCY=2`，從按建立批次到 50 封 `template_ai` 草稿都進預覽佇列共 84 秒、0 失敗，達到 F-MAIL-3「50 封 3 分鐘」。
- 前端 bundle：主程式 766 kB → 309 kB，不再出現 500 kB 警告；MSAL（273 kB）只在 entra 模式下載。
- 手機版篩選列：審核工作台（cc42fa6）早就改成「篩選」按鈕開側欄，這次在 375px 確認後直接打勾，沒有改程式。

**做了哪些決定**
- 驗收時台灣時間已過 18:00（`SEND_DAY_END_HOUR`），這次啟動 API／worker 時用環境變數 `SEND_DAY_END_HOUR=24`，`.env` 沒有改；`MAIL_MODE=live` 也只在這次啟動時用環境變數設定，`.env` 維持 `sandbox`。
- 驗收用的資料庫放在 `C:\howder-wt\pg-m215`（真實寄信）與 `C:\howder-wt\pg-m406l`（sandbox），和平常的開發資料庫分開。

**還沒處理的問題**
- 寄件備份與收件匣要由負責人在 Gmail 確認 10 封都到了。
- 信件署名用的是系統登入者的 email（這次是 `admin@example.com`），但實際寄件人是共用 Gmail，客戶回信會回到 Gmail。正式改成業務本人的信箱（Graph）就一致；只要還用共用信箱寄客戶，署名要不要改成共用信箱，需要負責人決定。
- ADR 0008、`CLAUDE.md`、`config.py` 註解都還寫「Outlook.com SMTP」，實際測試用的是 Gmail；要不要改成「共用 SMTP 信箱」的說法，等負責人決定。
- AI 草稿會加上「穩定的接觸性能與耐用性」這類一般性的產品形容，沒有捏造價格、認證或交期，但業務盲評（M4-06b）時要一起看。

**下一步**
- M2-26 等 IT 回覆；M4-06b 業務盲評；之後 M5 先拆細。

---

## 2026-11-18｜修正 Windows PowerShell 5.1 一鍵啟動

**改了哪些檔案**
- `start-dev.ps1`：改成 Windows PowerShell 5.1 可辨識的 UTF-8 BOM，並讓一鍵模式固定使用 Docker PostgreSQL 的 `127.0.0.1:5432`。
- `README.md`：補充一鍵模式不會改寫既有 `.env`，但會使用 Docker 資料庫連線。
- `PROGRESS.md`：記錄一鍵啟動修正完成。

**解決了什麼問題**
- Windows PowerShell 5.1 原本把無 BOM 的 UTF-8 中文字串錯誤解析，導致 `api`、`PostgreSQL` 等位置出現語法錯誤。
- 使用者的 `backend/.env` 指向舊的內嵌 PostgreSQL 埠 `53260`，一鍵腳本啟動 Docker 後仍會連錯資料庫，migration 因而卡住。

**做了哪些決定**
- 不覆蓋使用者既有 `.env`；一鍵啟動時只在目前 PowerShell 程序設定 Docker PostgreSQL 的 `DATABASE_URL`。
- 個別 `-Service api|worker|frontend` 仍沿用 `.env` 的設定，方便手動使用既有資料庫。

**還沒處理的問題**
- Windows 終端機若不是 UTF-8 code page，中文輸出可能仍顯示亂碼，但不影響腳本執行；腳本語法與服務啟動已驗證。

**下一步**
- 在專案根目錄重新執行 `powershell -ExecutionPolicy Bypass -File .\start-dev.ps1`。

---

## 2026-11-18｜修正前端 127.0.0.1 無法開啟

**改了哪些檔案**
- `frontend/vite.config.ts`：將 Vite 開發伺服器固定綁定 `127.0.0.1`。
- `PROGRESS.md`：記錄前端本機網址修正。

**解決了什麼問題**
- Vite 原本只監聽 IPv6 的 `::1:5173`，但啟動訊息與 README 使用 IPv4 `127.0.0.1:5173`，造成瀏覽器連線被拒絕。

**做了哪些決定**
- 保留既有網址 `http://127.0.0.1:5173`，由 Vite 設定直接固定 IPv4 綁定，不要求使用者改成 `localhost`。

**還沒處理的問題**
- production build 仍有既有 bundle 超過 500 kB 的警告，不影響本次開發環境啟動。

**下一步**
- 開啟 `http://127.0.0.1:5173/`，從登入頁開始操作。

---

## 2026-11-18｜M1-03 Docker 驗證完成

**改了哪些檔案**
- `docker-compose.yml`：加上 `name: howder`；Postgres port 改成只綁 `127.0.0.1:5432`
- `backend/.env.example`：補一行用 docker compose 時的 `DATABASE_URL`（帳密 postgres / postgres）
- `PROGRESS.md`：M1-03 打勾，狀態表與交接表拿掉「Docker Desktop 起不來」

**解決了什麼問題**
- 專案資料夾名稱是中文（`後達電子`），compose 推不出專案名稱，`docker compose up` 直接報 `project name must not be empty`，所以之前這份 compose 從來沒跑起來過；寫死 `name: howder` 後正常。
- 原本 `5432:5432` 會開給整個區網，開發密碼又是 postgres，改成只給本機連。

**做了哪些決定**
- 測試維持用 `scripts/pg_local.py` 內嵌 Postgres（每次重建 `howder_test`），不改成連 Docker；Docker 只當開發資料庫的另一個選項。

**還沒處理的問題**
- 在不同資料夾（主資料夾和 worktree）之間切換時，`pg_local` 會因為 `.venv` 路徑不同重新複製 Postgres 執行檔，第一次跑測試可能出現 `FileExistsError`，再跑一次就好。之後可以讓 marker 不綁 `.venv` 的絕對路徑。

**下一步**
- M2-26 等 IT 回覆；M2-15 先用 Gmail 寄給自己測流程。

---

## 2026-11-18｜新增一鍵啟動開發環境

**改了哪些檔案**
- `start-dev.ps1`（新增）：啟動 Docker PostgreSQL、migration、初版模板、API、Worker 與前端；可選擇只啟動單一服務。
- `README.md`（新增）：記錄一鍵啟動、停止、個別服務與 Docker 不可用時的操作方式。
- `CLAUDE.md`：補上根目錄一鍵啟動指令。
- `PROGRESS.md`：記錄一鍵啟動工具完成。

**解決了什麼問題**
- 不需要再手動開多個 PowerShell 視窗與逐一輸入資料庫、migration、API、Worker、前端指令。
- 第一次啟動會建立開發用 `.env`、安裝缺少的套件並開啟瀏覽器；既有 `.env` 不會被覆蓋。

**做了哪些決定**
- 使用 PowerShell 腳本作為 Windows 開發環境的單一入口；Docker 只負責 PostgreSQL，其他服務仍在本機執行。
- 腳本保留 `-Service api|worker|frontend` 與 `-NoBrowser` 選項，方便排查個別服務。

**還沒處理的問題**
- 尚未在本機完整執行一鍵啟動流程；本次已完成 PowerShell 語法檢查，未替使用者啟動服務或修改資料庫內容。

**下一步**
- 執行 `powershell -ExecutionPolicy Bypass -File .\start-dev.ps1`，確認 Docker、API、Worker 與前端全部正常啟動。

---

## 2026-11-18｜寄信給客戶的方針：等公司 Microsoft 365＋Graph，先問 IT

**改了哪些檔案**
- `docs/it-mail-questions.md`（新）：可以直接傳給 IT 的 5 個問題、為什麼要問、依回覆的做法對照表
- `PROGRESS.md`：新增 M2-26，狀態表「下一個任務」「卡住 / 待確認」改成等 IT 回覆

**解決了什麼問題**
- 公司對外信箱之後才會給、類型不確定，需要先定下正式寄客戶的方針，避免在臨時管道上白花力氣。

**做了哪些決定**
- 正式寄客戶的方針：用公司自己的 Microsoft 365 信箱，透過 Graph 寄出（ADR 0005）。理由：公司網域本來就有寄件人驗證、送達率好；客戶回信與寄件備份都在業務信箱，配合人工回填（ADR 0004）；客戶資料不經過第三方；不保存信箱密碼；SMTP 密碼登入正在被 Microsoft 淘汰。
- 等待期間 M2-15 只用 Gmail＋應用程式密碼寄給自己測流程；Brevo 與 ADR 0007 先不做，等 IT 回覆再看需不需要。

**還沒處理的問題**
- IT 尚未回覆（M2-26）。

**下一步**
- M2-26 → 依對照表決定並寫 ADR；M2-15 可先用 Gmail 測。

---

## 2026-11-18｜M2-25 結果：outlook.com 不能用密碼登入 SMTP

**改了哪些檔案**
- `backend/scripts/smtp_check.py`：登入失敗時印出伺服器回的原因（不含密碼），並對照成白話說明（密碼登入被停用／信箱關閉 SMTP／帳密錯誤）
- `PROGRESS.md`：M2-25 打勾並記錄結果，狀態表改成「寄件方式待負責人決定」
- `docs/adr/0008-shared-outlook-smtp-for-testing.md`：狀態補上實測結果

**解決了什麼問題**
- 負責人執行 `smtp_check` 得到 `SMTP_AUTH_FAILED（535）`。查證：Microsoft 2024-06 宣布、2024-09-16 起停用 Outlook.com／Hotmail 個人信箱的基本驗證（密碼與應用程式密碼都不行），使用者無法自己打開。2026 年新註冊的個人信箱另有回覆「SmtpClientAuthentication is disabled for the Mailbox」，連 OAuth 的 SMTP 也被拒。
- 原本腳本只印代碼，分不出是哪一種；現在會印伺服器原文。

**做了哪些決定**
- 不再嘗試 outlook.com SMTP；`SmtpMailer` 程式保留（不綁 Outlook，換主機就能用）。

**還沒處理的問題**
- 寄件方式要負責人決定：Gmail＋應用程式密碼（只改 `.env`，寄件人是 Gmail）或 ADR 0007 的 Graph（要註冊 Azure 應用程式，做 M2-20、M2-21）。
- 查到的來源多是 Microsoft Q&A 社群回覆與新聞，不是 Microsoft 正式文件；官方「user: sendMail」文件寫明個人帳號可用委派 `Mail.Send`（ADR 0007 已引用）。

**下一步**
- 負責人決定後：Gmail → 更新 ADR 0008 與 `.env.example` 再做 M2-15；Graph → M2-20、M2-21 → M2-15。

---

## 2026-11-18｜補齊本機測試 PostgreSQL 執行檔

**改了哪些檔案**
- `backend/scripts/pg_local.py`：檢查 `postgres.exe`、`pg_ctl.exe`、`initdb.exe`、`psql.exe` 是否都存在；缺少時重新複製 `pgserver` 的完整執行檔。
- `PROGRESS.md`：記錄本機測試環境修正完成。

**解決了什麼問題**
- 測試不再因 `%LOCALAPPDATA%\\howder\\pginstall` 只有部分 PostgreSQL 執行檔而找不到 `pg_ctl.exe`。
- 已確認測試資料庫能啟動並執行 Alembic migrations。

**做了哪些決定**
- 不手動維護使用者電腦上的執行檔；由既有 `pg_local.py` 在啟動測試時自動檢查並修復。

**還沒處理的問題**
- PostgreSQL 補齊後，完整測試進一步遇到既有 FastAPI／TestClient 的 `/api/v1/reviews` 404，需另開修正項目處理。

**下一步**
- 釐清 FastAPI 版本與 TestClient 路由註冊問題，再重新執行完整後端測試。

---

## 2026-11-18｜測試階段改用共用 Outlook.com 信箱 SMTP 寄信（M2-24、ADR 0008）

**改了哪些檔案**
- `backend/app/config.py`、`.env.example`：`MAIL_TRANSPORT`（graph／smtp）與 `SMTP_*` 設定；smtp 只限開發環境，live 時要帳號密碼與白名單，不需要 Entra
- `backend/app/services/mailer.py`：`SmtpMailer`（STARTTLS、登入、HTML 信、`Message-ID`；錯誤轉成 `SMTP_*` 代碼，log 不含密碼）
- `backend/app/workers/runner.py`、`services/send_service.py`、`api/v1/mail_connection.py`：smtp 時用 `SmtpMailer`，不需要連結 Outlook
- `backend/scripts/smtp_check.py`：信箱擁有人自己執行的登入檢查與測試信
- `frontend/src/pages/campaigns/MailConnectionBanner.tsx`、`api/errorMessages.ts`：共用信箱提示、SMTP 錯誤中文
- 測試：`backend/tests/test_smtp_mailer.py`、`frontend/src/pages/campaigns/Campaigns.test.tsx`（全部用假的 SMTP）
- 文件：`docs/adr/0008-shared-outlook-smtp-for-testing.md`（新）、ADR 0007 標為暫緩、SPEC 7.5、CLAUDE.md（開頭、第 1、3、6、8 節）、PROGRESS（M2-24、M2-25、M2-15 卡片、M2-20／21 改成備案）

**解決了什麼問題**
- 負責人不想先註冊 Azure 應用程式；改成用一個空殼 outlook.com 信箱直接寄，今天就能測真實寄信。

**做了哪些決定**
- 負責人決定測試階段用 SMTP＋密碼；正式環境仍走 Graph，設 smtp 會啟動失敗。
- 密碼只由負責人自己填進 `backend/.env`；開發者與 AI 不代為登入，連線檢查由負責人執行。
- 登入失敗（535）不重試、草稿標失敗；暫時性錯誤照佇列重試。
- ADR 0007（個人帳號 OAuth）暫緩當備案，M2-20、M2-21 保留不刪：SMTP 登入不了時要用。

**還沒處理的問題**
- Microsoft 正在停用 outlook.com 的密碼登入 SMTP，還不知道這個信箱能不能登入（M2-25）。
- 共用寄件人：客戶回信會回到共用信箱，不是業務本人的信箱。

**下一步**
- M2-25（負責人執行 `smtp_check`）→ M2-15；登入不了就做 M2-20、M2-21。

---

## 2026-11-18｜讓寄送防呆文字使用實際設定

**改了哪些檔案**
- `backend/app/domain/send_guard.py`、`backend/app/api/v1/campaigns.py`、`backend/app/services/campaign_service.py`：原因標籤與批次錯誤文字改由 `recent_send_days` 產生。
- `frontend/src/pages/campaigns/CampaignNewPage.tsx`：建立批次提示改用後端原因標籤。
- `backend/tests/test_mail_domain.py`、`backend/tests/test_campaigns.py`：補上自訂天數的 domain／API 測試；`PROGRESS.md`：完成開發中發現小修。

**解決了什麼問題**
- `RECENT_SEND_DAYS` 改變時，候選公司、批次建立錯誤與前端提示會顯示相同的實際天數，不再固定寫 14 天。

**做了哪些決定**
- 保留 `REASON_LABELS` 的預設值供既有 domain 呼叫者使用；API 與批次流程則明確傳入設定值。

**還沒處理的問題**
- 其餘「開發中發現」項目仍依 `PROGRESS.md` 排程處理。

**下一步**
- 依 `PROGRESS.md` 的下一個任務處理 M2-19 ADR 確認後的 M2-20、M2-21。

---

## 2026-11-18｜修正受控對話框焦點

**改了哪些檔案**
- `frontend/src/components/Modal.tsx`：開啟時聚焦關閉鈕，關閉時恢復到開啟前的元素，並支援明確指定回焦點元素。
- `frontend/src/components/Button.tsx`、`frontend/src/pages/recommendations/CompanyDetailPanel.tsx`、`RejectDialog.tsx`：讓公司詳情的排除動作保留原觸發按鈕焦點。
- `frontend/src/components/Modal.test.tsx`：新增開啟與關閉焦點測試；`PROGRESS.md`：標記焦點小修完成。

**解決了什麼問題**
- 公司詳情與其他受控對話框開啟後不會把鍵盤焦點落在危險操作按鈕。
- 關閉對話框後，鍵盤焦點會回到原本開啟對話框的按鈕。

**做了哪些決定**
- `Modal` 預設使用開啟前的 `document.activeElement` 還原焦點；特殊情境可透過 `returnFocusRef` 覆寫。

**還沒處理的問題**
- 開發中發現的防呆文字仍待處理。

**下一步**
- 將「14 天內已經寄過」改成使用 `RECENT_SEND_DAYS` 的實際設定值。

---

## 2026-11-18｜修正 campaigns API 的 mypy 錯誤

**改了哪些檔案**
- `backend/app/api/v1/campaigns.py`：統計草稿狀態時改讀 SQLAlchemy Row 的第二欄位。
- `PROGRESS.md`：標記開發中發現的 mypy 小修完成。

**解決了什麼問題**
- `uv run mypy app` 不再把 `row.count` 誤判成可呼叫的方法。

**做了哪些決定**
- 保留原本的 SQL 查詢，只調整結果欄位的取法，避免改變 API 回應。

**還沒處理的問題**
- 開發中發現的焦點還原與防呆文字仍待處理。

**下一步**
- 處理受控對話框焦點，接著修正 `RECENT_SEND_DAYS` 的防呆文字。

---

## 2026-11-18｜複核並完成 M2-17、M2-23 進度整理

**改了哪些檔案**
- `PROGRESS.md`：將 M2-17、M2-23 的交接內容改成已完成狀態，補上目前行為與保留事項。
- `frontend/src/pages/performance/AdminModelPage.tsx`、`frontend/src/pages/recommendations/RejectDialog.tsx`：清理非 AI 語境的 MLE 註解。

**解決了什麼問題**
- 進度表不再同時出現「任務已勾選」與「尚未實作」的矛盾說明。
- M2-23 的非 AI 名詞與註解一致改用匯入批次、匯入資料與名單品質報表。

**做了哪些決定**
- M2-17 維持目前行為：早於上班時間仍可立即寄送；若要改成延後至上班時間，另開需求確認。

**還沒處理的問題**
- M2-17 的後端整合測試目前受本機缺少 `pg_ctl.exe` 阻擋，尚未在本機重新啟動測試資料庫驗證；先前已完成的 domain／campaign 測試與實作不變。

**下一步**
- 依 `PROGRESS.md` 先處理 M2-19 確認後的 M2-20、M2-21，再進行 M2-15 真實寄信驗收。

---

## 2026-11-18｜M2-19 ADR 0007：個人 Microsoft 帳號登入與寄信（提議）

**改了哪些檔案**
- `docs/adr/0007-personal-microsoft-account.md`（新）；`docs/SPEC.md` 11-4 加連結；`PROGRESS.md` 勾選 M2-19

**解決了什麼問題**
- 查了 Microsoft 官方文件：個人帳號可登入自己註冊的應用程式、API 要設 `accessTokenAcceptedVersion: 2`、`Mail.Send` 委派權限個人帳號可用；OBO 對個人帳號文件沒有保證。

**做了哪些決定**
- 提議（未確認）：`ENTRA_AUTHORITY` 可切換、issuer 改成允許清單、另外新註冊測試用應用程式、連結 Outlook 改授權碼流程（PKCE）。

**還沒處理的問題**
- 負責人要確認 ADR，並自己註冊應用程式、填 client secret 與 `MAIL_TOKEN_KEY`；個人帳號能否註冊應用程式未驗證；sendMail 個人帳號的每日上限沒查到。

**下一步**
- 負責人確認後做 M2-20、M2-21，再做 M2-15。

---

## 2026-11-18｜合併 M4；M2-23 拿掉「模型」用語；M2-17 每天最晚寄送時間

**改了哪些檔案**
- 合併 M4 分支（`ac245bf`）；`PROGRESS.md`／`CHANGELOG.md` 衝突兩邊都保留
- 前端（匯入頁、公司側欄、排除對話框、審核畫面、名單品質頁與註解）：「模型版本／模型原判」等改成「匯入批次／匯入時的產業」（M2-23）
- `backend/app/domain/send_limits.py`、`config.py`、`services/send_service.py`、`.env.example`：新增 `SEND_DAY_END_HOUR`（預設 18）；排程與 worker 寄出前都檢查（M2-17）
- `backend/tests/conftest.py`：測試固定 `SEND_DAY_END_HOUR=24`、清空 `MAIL_ALLOWED_RECIPIENTS`、固定寄送上限，不受執行時間與本機 `.env` 影響
- `docs/SPEC.md` 7.5：寄送時段

**解決了什麼問題**
- 介面不再出現沒有的「模型」說法。
- 18 點以後按寄出的信不會立刻寄，改排隔天 9 點。
- 本機 `.env` 設了測試白名單時，後端測試會失敗的問題（測試現在自己固定設定）。

**做了哪些決定**
- 「早於上班時間延到上班時間」沒做：會改變現有行為，PROGRESS 卡片要求先確認。

**還沒處理的問題**
- M2-19～M2-21、M2-15：要負責人註冊 Azure 應用程式與填 secret；M4-06b／g／l；M1-03。
- `mypy` 仍有 1 個既有錯誤（`api/v1/campaigns.py`）。

**下一步**
- M2-19 ADR（要先查 Microsoft 文件並請負責人確認）。

---

## 2026-11-18｜PROGRESS 加上交接說明；測試寄信的白名單設定

**改了哪些檔案**
- `PROGRESS.md`：新增「交接：剩下的任務怎麼做」，每個未完成任務寫明誰做、前置、檔案與行號、步驟、測試與驗收；狀態表「下一個任務」指向這一段
- `backend/.env`（不 commit）：`MAIL_ALLOWED_RECIPIENTS` 填負責人自己的收件信箱，`DAILY_SEND_LIMIT=10`、`SEND_PER_MINUTE=1`；`MAIL_MODE` 維持 `sandbox`

**解決了什麼問題**
- 剩下的工作要交給其他人做，原本的任務清單只有一行摘要，接手的人不知道從哪裡改、怎麼驗收。

**做了哪些決定**
- 交接文件不寫任何真實信箱或帳號；真實地址只在 `.env`。
- 寄件用負責人提供的個人 outlook.com 測試帳號，但系統不存、不用信箱密碼：要等 M2-19～M2-21 完成，由帳號擁有人自己在 Microsoft 頁面登入授權。
- M2-17 加入「早於上班時間延到上班時間」的建議，會改變現有行為，接手的人要先跟負責人確認。

**還沒處理的問題**
- 測試寄件帳號的密碼曾貼在對話中，建議負責人改密碼並開啟兩步驟驗證。
- 真實寄信還不能測：M2-19～M2-21 未完成。

**下一步**
- 依交接說明：M2-23、M2-17、小修 → M2-19 → M2-20、M2-21 → M2-15。

---

## 2026-11-18｜併入 M4；移除 API 匯入；CLAUDE.md 拿掉模型與盲標；開發環境可在白名單下真實寄信（M2-22）

**改了哪些檔案**
- `PROGRESS.md`、`CHANGELOG.md`：併入 M4 分支時的衝突（兩邊都保留；合併 commit `ac245bf`）
- `backend/app/api/v1/imports.py`、`config.py`、`.env.example`、`tests/conftest.py`：移除 `POST /imports/api` 與 `IMPORT_API_KEY`
- `backend/tests/test_import.py`、`test_import_v1.py`：刪掉只測 API 匯入的 3 個測試；`test_companies_v1.py` 改用 CSV 上傳準備資料
- `CLAUDE.md`：開頭、名詞表（`model_run` 改叫匯入批次、刪盲標）、第 6 節第 3 點、刪第 6 節第 7 點與第 12 節的盲標規則
- `backend/app/config.py`、`tests/test_mail_connection.py`、`tests/test_auth.py`、`docs/SPEC.md` 7.5：M2-22 啟動檢查

**解決了什麼問題**
- 沒有模型之後，給 MLE 程式用的 API 匯入沒人會用，又多一把要保管的金鑰。
- 用個人帳號測真實寄信時，原本的規則要求只有正式環境能 live，開發機無法測。

**做了哪些決定**
- 刪掉需求 F-IMP-5（使用者決定）；M1-21 保留勾選，加註 F-IMP-5 已移除。刪掉「開發中發現」裡「API 匯入要不要移除」那一項（已處理）。
- `MAIL_MODE=live`：正式環境照舊；開發環境必須先填 `MAIL_ALLOWED_RECIPIENTS`，否則啟動失敗；`ENV=test` 一律不行（使用者同意改 CLAUDE.md 第 6 節第 3 點）。Microsoft 登入、client secret、加密金鑰的要求不變。
- 盲標功能先前已取消，CLAUDE.md 的盲標規則一起刪掉；資料庫 `model_run`、`run_id` 名稱不改。

**還沒處理的問題**
- `import_batch.funnel`、總覽 `mle_funnel`、匯入頁的漏斗區塊之後不會有新資料；`gold_label` 表沒在用。要不要移除待使用者決定。
- `mypy` 在 `api/v1/campaigns.py:322` 仍有原本就有的 1 個錯。

**下一步**
- M2-19 ADR 0007（個人帳號登入與連結 Outlook）→ M2-20、M2-21 → M2-15；M2-23；M2-17；M4-06b／g／l。

---

## 2026-11-18｜M4：AI 寫信、官網摘要、回覆態度、績效與名單品質

**改了哪些檔案**
- `backend/app/domain/ai_rules.py`、`site_rules.py`：AI 回覆檢查（去 `<think>`、取 JSON、長度、簡體字、態度、摘要）；官網文字轉換、連結挑選、公開位址檢查、個資過濾（純函式）
- `backend/app/services/llm.py`、`ai_writer.py`、`generator.py`：`LlmClient`（本機 Ollama／Claude／Fake）、prompt 載入與重試、`template_ai`／`full_ai` 產生與並發
- `backend/app/prompts/`：`invite_v1`（保留）、`invite_v2`（署名修正）、`reply_sentiment_v1`、`site_summary_v1`
- `backend/app/services/site_fetcher.py`、`site_service.py`、`sentiment_service.py`、`perf_service.py`；`api/v1/performance.py`、`cases.py`、`companies.py`、`campaigns.py`
- `backend/migrations/0012`～`0015`：草稿產生資訊、績效與排除原因 view、回覆態度、官網摘要表（各自單獨 commit；`db/schema.sql`、SPEC 已同步）
- `backend/scripts/llm_smoke.py`、`llm_bench.py`：本機 LLM 冒煙與速度實測（手動，不進 pytest）
- 前端：`/performance`、`/admin/model`、建立批次開放 AI 模式、預覽顯示模型與提示詞版本、公司側欄官網摘要、案件時間軸態度
- `docs/adr/0006-local-llm-first.md`：實測結果與暫定結論；`PROGRESS.md`、`docs/SPEC.md`

**解決了什麼問題**
- 業務可以選「模板＋AI 段落」或「整封 AI 撰寫」，AI 草稿一樣要預覽核准、系統結尾補退訂說明，不會自動寄出。
- 本機 `qwen3:8b` 50 封 `template_ai` 約 82 秒、0 失敗（達到 3 分鐘目標）；`qwen3:14b` 約 28 秒／封，在 8 GB VRAM 上達不到。
- 有官網的公司匯入後會在背景抓官網並摘要（遵守 robots.txt、限速、只抓公開位址、過濾個資），給 AI 寫信用；抓不到就改用推薦理由。
- 回填有備註時用本機 LLM 判斷客戶態度，業務可手動修正（手動優先，寫 `activity_log`）。
- 績效頁（星級、來源、標籤、模板、業務）與名單品質頁（各批次排除原因）上線；數字只從 view 來。

**做了哪些決定**
- 自動化測試一律不連 LLM 與網站：`ENV=test` 時 `get_llm_client`、`build_fetcher` 直接拒絕，測試要自己注入假的。
- prompt 只新增版本不覆蓋：實測發現 `invite_v1` 署名多出「寄件業務：」，新增 `invite_v2`。
- 官網摘要與回覆態度的失敗都不影響主流程（只記錄錯誤代碼）。
- 暫定用 `qwen3:8b`；是否改 14b 或啟用 Claude 等業務盲評與公司 GPU 主機到位後再決定。
- 順手修了一個既有測試的不穩：`test_f_case_2_update_moves_company_through_states` 讀 `activity_log` 沒有排序，偶爾失敗，補上 `ORDER BY`。

**還沒處理的問題**
- M4-06b：業務盲評（通順度、正確性、有沒有捏造、要改多少）還沒做，要業務參與。
- M4-06g：`CLAUDE.md` 第 3 節還沒補 `ollama serve` 與冒煙腳本指令（要先問使用者）。
- M4-06l：只量了 LLM 階段；用真實 sandbox 流程（建批次→worker→預覽）產生 50 封的完整驗收還沒跑。
- 這台機器的 `C:\Users\y7632\.ollama` 是指向不存在的 `D:\羊駝\.ollama` 的符號連結，`ollama serve` 要另開 home 才起得來（我沒有動你的連結）。
- `uv run mypy app` 仍有 1 個既有錯誤（`api/v1/campaigns.py`，與 M4 無關）。
- 官網摘要的人名過濾只用「職稱＋姓名」規則與 prompt 要求，無法保證抓到所有人名；之後可考慮加強或人工抽查。
- 績效頁的 1280px 只實際看過一頁；篩選目前只有日期區間，沒有產業等其他條件。

**下一步**
- M2-17；M4-06b／g／l（見上）；之後 M5（`PROGRESS.md`）。

---

## 2026-11-18｜範例 CSV 加 UTF-8 BOM；名單管理移除進階設定

**改了哪些檔案**
- `docs/samples/import_v1_sample.csv`：開頭加 UTF-8 BOM（Excel 雙擊開啟時中文會亂碼，是因為沒有 BOM）
- `backend/tests/test_import_v1.py`：新增 `test_m3_06b_sample_csv_has_utf8_bom`，防止之後又被存成沒有 BOM
- `docs/SPEC.md`：8.4 註明範例檔帶 BOM、MLE 另存請選「CSV UTF-8」
- `frontend/src/pages/AdminImportsPage.tsx`、`Page.module.css`：移除名單管理上傳表單的「進階設定」（模型名稱欄位）；後端 `model_name` 參數保留，選填

**解決了什麼問題**
- 範例 CSV 在 Excel 裡中文顯示不完整／亂碼。匯入器本來就讀得懂 UTF-8 與 UTF-8 BOM，不受影響。

**做了哪些決定**
- 修範例檔本身，不改匯入器。

**還沒處理的問題**
- MLE 自己產出的 CSV 若不是 UTF-8 或 Big5，仍會被拒絕並提示編碼錯誤。

**下一步**
- M2-17（`PROGRESS.md`）。

---

## 2026-11-18｜重新審視進度：先用個人帳號寄信、名單來自整理好的 Excel

**改了哪些檔案**
- `PROGRESS.md`：狀態表改寫；補上 M3-04、M3-07～M3-11 漏填的完成日期；M1-12／M1-15／M2-01a／M3-04a 註記已過時的說法；M2-15 改成個人帳號驗收；新增 M2-19～M2-23；「開發中發現」更新（Excel 缺統編找誰補、mypy 行號、API 匯入去留、防呆文字寫死 14 天）
- `docs/SPEC.md` 第 11 節第 4、7 點：公司帳號之後再說；星等由整理好的 Excel 提供，系統沒有模型

**解決了什麼問題**
- 進度表有幾處和實際不符：幾個已完成的上層任務沒填日期；退訂行為已被 M3-17 改掉，舊任務說明沒註記；M2-15 還寫著等公司權限核准。
- 使用者確認：沒有模型，名單是自己整理好的 Excel 匯入後在網頁上看結果；真實寄信先用個人 Microsoft 帳號。

**做了哪些決定**
- 個人帳號要先寫 ADR 0007（M2-19）再寫程式：ADR 0005 的 On-Behalf-Of 對個人帳號是否可用沒有確認，「連結 Outlook」可能要改成授權碼流程。
- 介面上的「模型」字樣改成「匯入批次」等說法（M2-23），資料庫名稱 `model_run`、`run_id` 不改，避免動 migration。
- 這次沒有刪除任何任務；API 匯入（F-IMP-5）要不要移除先列在待確認。

**還沒處理的問題**
- 開發機能不能開 `MAIL_MODE=live`：CLAUDE.md 第 6 節第 3 點只允許正式環境，要使用者決定（M2-22）。
- CLAUDE.md 開頭「MLE 模型評分後」、名詞表的 `model_run`／盲標規則是否要改寫，要使用者同意才改。

**下一步**
- M2-19 → M2-20～M2-22 → M2-15；M2-23；M2-17；之後 M4-06a。

---

## 2026-11-18｜M2-18 測試收件者白名單

**改了哪些檔案**
- `backend/app/domain/send_guard.py`：`parse_allowlist`、`recipient_allowed`、防呆原因 `RECIPIENT_NOT_ALLOWED`
- `backend/app/config.py`、`.env.example`：`MAIL_ALLOWED_RECIPIENTS`
- `backend/app/services/campaign_service.py`：新增 `exclusions_for`，候選清單、建立批次、按寄出、worker 寄出前都走同一個函式，天數與白名單一律讀設定
- `backend/app/services/send_service.py`、`api/v1/campaigns.py`：改用 `exclusions_for`，建立批次與候選清單帶入設定
- `docs/SPEC.md` 7.5：白名單說明
- 測試：`test_mail_domain`（白名單規則）、`test_campaigns`（建立時排除、寄出前再擋、天數設定）

**解決了什麼問題**
- 真實寄信測試時，就算資料庫裡有真實客戶，名單外的收件者也寄不出去。
- 修 bug（先補測試）：建立批次時「最近寄過」固定用 14 天，沒讀 `RECENT_SEND_DAYS`，和寄出時的判斷不一致。

**做了哪些決定**
- `@網域` 只比對完整網域，不含子網域，也不比對字尾相同的網域。
- 白名單是空的就不限制；沒有聯絡人時只報「沒有聯絡人」，不重複報白名單。
- 前端不用改：防呆原因的中文由後端 `/campaigns/exclusion-reasons` 提供。

**還沒處理的問題**
- 「14 天內已經寄過」的中文固定寫 14，`RECENT_SEND_DAYS` 改成其他值時文字不會跟著變。
- 本機測試用 Postgres 的複製檔（`%LOCALAPPDATA%\howder\pginstall\bin`）有 32 個檔案不見，原因不明，已從 `.venv` 補回。
- M2-15 真實寄信需要使用者準備 Microsoft 365 測試租用戶、Entra 應用程式與測試帳號。

**下一步**
- M2-17，之後 M4-06a；帳號準備好後做 M2-15。

---

## 2026-11-18｜移除側欄收合；M3-18 取消退訂、M3-16 建立批次候選篩選

**改了哪些檔案**
- `frontend/src/components/AppLayout.tsx`、`AppLayout.module.css`：移除側欄收合功能與「TEST 測試模式」標籤，還原成 `f6e8811` 的側欄（使用者覺得排版與收合效果不好；已單獨 commit `58891af`）
- `backend/app/domain/company_rules.py`、`contact_rules.py`：`status_after_resubscribe`（`do_not_contact` → `approved`，其他不改）、`check_resubscribe_reason`
- `backend/app/services/contact_service.py`、`api/v1/contacts.py`：`POST /contacts/{id}/resubscribe`（主管／管理員、原因必填、寫 `activity_log`）
- `frontend/src/pages/recommendations/ContactConfirmDialog.tsx`、`ContactsSection.tsx`、`api/*`、`lib/labels.ts`：聯絡人區塊「取消退訂」按鈕（只有主管／管理員看到）與確認對話框
- `backend/app/api/v1/campaigns.py`、`companies.py`、`services/campaign_service.py`：`/campaigns/candidates` 沿用推薦清單的篩選參數（`_filtered` 改名為公開的 `apply_filters`，加 `has_filters`）
- `frontend/src/pages/campaigns/CampaignNewPage.tsx`、`Campaigns.module.css`、`api/endpoints.ts`、`hooks.ts`：搜尋（公司名稱／統編）、產業、星級篩選與「清除篩選」
- `backend/tests/test_contacts.py`、`test_campaigns.py`、前端 `ContactDialogs.test.tsx`、`Campaigns.test.tsx`：各條規則的測試（`test_m3_18_*`、`test_m3_16_*`）
- `docs/SPEC.md`、`PROGRESS.md`：候選名單 API 說明、任務勾選

**解決了什麼問題**
- 取消退訂原本沒有入口；客戶同意恢復聯絡時，主管／管理員可以處理，且公司不會卡在終點狀態。
- 建立批次頁候選公司很多時沒有搜尋與篩選。

**做了哪些決定**
- 取消退訂後公司退回「已通過」而不是退回退訂前的狀態：不用回頭翻 `activity_log`，也不會讓舊的寄信進度誤導業務；缺點是要重新產生草稿。`do_not_contact` 在一般狀態機仍是終點，只有這條規則能離開。
- 候選名單篩選放在後端（重用 `list_filters`），不在前端過濾，名單大時也只算需要的公司的防呆原因。
- 勾選的公司在換篩選後保留；「全選／全部取消」只動目前顯示的公司。

**還沒處理的問題**
- 這個 worktree 的 `pg_local` 會因為兩個 worktree 的 `.venv` 路徑不同而想重建共用的 Postgres 執行檔，與另一個工作階段衝突；這次用獨立的 `LOCALAPPDATA`／`HOWDER_TEST_PGDATA` 繞過，沒改程式。
- `uv run mypy app` 在 `api/v1/campaigns.py` 仍有 1 個既有錯誤（見 PROGRESS）。
- 候選名單篩選只做了搜尋、產業、星級三項；推薦清單其餘篩選（國別、來源…）後端已支援，前端要不要開放待決定。
- 建立批次頁的畫面是用舊後端（不含這次的篩選）檢查版面，篩選行為由自動化測試涵蓋，尚未用新後端在瀏覽器實測。

**下一步**
- M2-17；之後拆 M4（`PROGRESS.md`）。

---

## 2026-11-18｜M4 拆細（本機 LLM）、MLE 範圍調整、任務刪除規則

**改了哪些檔案**
- `PROGRESS.md`：M4 拆成 M4-06a～l、M4-07a～c、M4-08a～e、M4-02a～b、M4-01a～c、M4-09；刪除已取消的任務
- `docs/SPEC.md`：第 1 節目標、§4.5 改成「名單品質」、路由與 API 表、角色表、M4 驗收條件、11-10 改用本機 Ollama
- `CLAUDE.md`：開頭第 4 點改為「MLE 只負責產生名單 CSV，結果不回傳」；第 13 節改為不做的任務直接刪除
- `frontend/src/pages/AdminImportsPage.tsx`、`RejectDialog.tsx`、`backend/app/api/v1/reviews.py`：說明文字與註解拿掉「回饋給 MLE」

**解決了什麼問題**
- 規格原本假設結果要回饋給 MLE 重新訓練，和實際流程（MLE 只產生 CSV，後續都在本系統做完）不符。
- M4 原本只有大項，現在拆成一次一個 commit 的細項；AI 先用本機能跑的 Ollama＋`qwen3:8b`／`qwen3:14b`（RTX 5060 Laptop 8 GB）。

**做了哪些決定**
- 取消並刪除 M4-03（回饋匯出，F-MLE-2）、M4-04（盲標，F-MLE-3）、M4-05（模型品質，F-MLE-4）：MLE 不會再拿回饋資料，盲標還要花業務時間。
- M4-02 排除原因報表保留，改為內部的名單品質報表（F-MLE-1）。`gold_label` 表保留不用，不另寫 migration 刪除。
- 依使用者指示刪除 PROGRESS 中原本標成 `[~]` 的任務：M3-01（移到 M4-06）、M3-02（不讀信箱，ADR 0004）、M3-03（移到 M4-07）、M3-05（併入 M3-09），以及「開發中發現」中已改排進 M2-16、M2-17、M3-16、M3-18 的 4 項；另刪「審核 CSV 時間是否要台灣時間給 MLE」。
- 之後不做的任務直接刪除，原因記在 CHANGELOG（CLAUDE.md 第 13 節）。
- 自動化測試仍不連本機 Ollama，只在手動腳本與驗收時連。

**還沒處理的問題**
- 本機 Ollama 服務檢查時沒有回應，M4-06g 前要先啟動。
- 舊日誌與 commit 訊息仍提到已刪除的任務編號，依規定不修改。

**下一步**
- M3-18 取消退訂，接著 M2-17、M3-16；之後 M4-06a。

---

## 2026-11-18｜記錄 M2 待確認的決定；M3-17 退訂只標聯絡人、M2-16 待寄出狀態

**改了哪些檔案**
- `docs/SPEC.md`、`PROGRESS.md`：記錄使用者對 M2 待確認事項的決定（F-MAIL-4、F-MAIL-6、F-CASE-5、取消退訂 API、11-10 GPU、11-11 寄信是否自動認領），新增任務 M2-16、M2-17、M3-16～M3-18
- `CLAUDE.md`：第 3 節 Graph 改成「登入、寄信；不讀業務信箱，ADR 0004」；第 1、4 節的 `sync_replies`／同步回覆改成實際的 `case_daily`（每日催辦）（使用者確認後修改）
- `backend/app/domain/contact_rules.py`、`services/contact_service.py`、`api/v1/contacts.py`、`api/v1/cases.py`：退訂只標記該聯絡人；`whole_company` 或最後一位聯絡人退訂才改公司 `do_not_contact` 並結案（M3-17）
- `frontend/src/pages/recommendations/ContactConfirmDialog.tsx`、`pages/cases/CasePanel.tsx`：退訂對話框加「整家公司不再聯絡」勾選，說明文字依是否還有其他聯絡人改變
- `backend/migrations/versions/0011_campaign_status_ready.py`、`db/schema.sql`：`campaign.status` 加 `ready`（M2-16）
- `backend/app/services/campaign_service.py`：草稿都審完、還沒按寄出時批次狀態是 `ready`；前端 `labels.ts` 顯示「待寄出」，`CampaignsPage.tsx`「我的待辦」也算待寄出
- 測試：`test_contacts`、`test_cases`、`test_schema_0011`、`test_campaigns`；前端 `ContactDialogs`、`Cases`、`Campaigns`、`labels`

**解決了什麼問題**
- 一位聯絡人退訂就讓整家公司不再聯絡，太嚴；現在公司還有其他聯絡人時照常可寄，案件也照常進行。
- 批次全部核准後仍顯示「待審核」，業務看不出來只差按寄出；現在顯示「待寄出」並列在「我的待辦」。

**做了哪些決定**
- 「公司要不要改不再聯絡」規則放在 `domain/contact_rules.company_stops_contact`；前端只依案件聯絡人清單決定說明文字，不重判規則。
- 整家公司不再聯絡時，其他聯絡人不會被標成退訂（取消退訂時只需處理公司狀態）。
- `ready` 不做資料回填：既有批次在下一次草稿動作時才重算（尚未上線，沒有影響）。
- M3-17 時誤用 prettier 重排了 5 個前端檔案，另開 `style:` commit 還原，專案不使用 prettier。

**還沒處理的問題**
- `uv run mypy app` 在 `api/v1/campaigns.py:301` 有 1 個既有錯誤（M3-17 之前就存在），列在 `PROGRESS.md`「開發中發現」。
- 案件聯絡人退訂但公司仍可聯絡時，案件 `contact_id` 仍指向已退訂的人。
- 寄信要不要自動認領公司（SPEC 11-11）、GPU 主機（SPEC 11-10）。

**下一步**
- M3-18 取消退訂，接著 M2-17、M3-16；之後拆 M4。

---

## 2026-11-18｜M3 案件追蹤與總覽（閉環）、CSV 欄位規格 v1

**改了哪些檔案**
- `backend/migrations/versions/0006`～`0010`：案件 `sales_case`／回填 `case_update`、待辦 view `v_case_reminder`、`job.kind` 加 `case_daily`、CSV v1 欄位（`country`、`url_status`、`source`、`fit_stars`、`product_type`、`tags`、批次 `funnel`）、總覽 view `v_case_fact`／`v_company_fact`（`v_kpi_summary` 回覆率改用案件）
- `backend/app/domain/case_rules.py`：案件狀態機、回填驗證、帶動公司狀態（跳級依序走過）
- `backend/app/services/case_service.py`、`reminder_service.py`、`metrics_service.py`：寄出自動開案、加入追蹤、回填、退訂結案、每日催辦、總覽加總
- `backend/app/services/importer.py`、`api/v1/imports.py`：CSV v1 新欄位、`invalid` 網址略過、未知欄位提示、API 匯入帶 `funnel`
- `backend/app/api/v1/cases.py`、`reminders.py`、`overview.py`、`companies.py`（新篩選、`/companies/export`）、`meta.py`（`/dimensions` 回傳國別、來源、標籤）
- `frontend/src/pages/cases/`：`/cases` 列表、各狀態件數、時間軸、回填表單、客戶要求退訂
- `frontend/src/pages/overview/`：`/overview` KPI、名單漏斗、各來源回覆率、待辦提醒
- `frontend/src/pages/recommendations/`：小數星等、CSV v1 篩選、欄位自選（`lib/columns.ts`）、匯出、批次加入追蹤；`AdminImportsPage.tsx` 顯示略過列、提示、漏斗數字
- `docs/samples/import_v1_sample.csv`：給 MLE 的範例（假資料）；`.gitignore` 只放行 `docs/samples/*.csv`
- `docs/SPEC.md` 3.1、8.1、8.4、API 表同步；測試新增 `test_case_rules`、`test_cases`、`test_schema_0006`～`0010`、`test_import_v1`、`test_companies_v1`、`test_overview`，前端 `Cases`、`Overview`、`Recommendations`、`columns` 測試

**解決了什麼問題**
- 閉環完成：寄出 → 自動開案 → 業務人工回填（不讀信箱，ADR 0004）→ 公司狀態跟著走 → 逾期／該追蹤／無回應提醒 → 總覽數字。
- M3-14 示範（sandbox）：API 匯入 100 家假公司 → 審核 → 100 封寄出 → 一件回覆並成交 NT$180,000、一件洽談中設今天追蹤；總覽顯示寄出 100、回覆率 2.0%、成交 1、該追蹤了 1。
- 修 bug（示範時發現，先補測試）：寄信不會認領公司，業務的漏斗「已寄信」用 `company.owner_id` 篩選變成 0；改依案件負責業務計算。
- MLE 漏斗數字存在 JSONB 不保留順序，畫面改成依數字由大到小排。

**做了哪些決定**
- 「寄出」「回覆」「成交」只在 `v_case_fact` 定義：時間軸有 `sent` 才算寄出；回填過 replied／negotiating／won 算回覆。回覆率不再讀 `email_event`。
- 總覽範圍：名單數是共用名單池；寄出／回覆／成交依案件負責業務，業務只看自己的，主管可選業務或全團隊；日期區間套寄出日（台灣時間）。
- migration 編號：0008 給 `job.kind`，0009 給 CSV v1，0010 給總覽 view；已套用的 migration 沒有修改（ruff 對 migrations 關掉 E501）。
- 舊版 Excel 沒有「資料來源」欄照樣匯入並提示；重新匯入不會洗掉已知來源。檔案有來源欄時每列必填。
- 欄位自選和匯出共用同一組欄位 key；畫面的「推薦度」匯出成星等＋優先級兩欄；匯出不含聯絡人 email。

**還沒處理的問題**
- 寄信要不要自動認領公司（目前只有「認領」與「加入追蹤」會），待業務主管決定。
- 先前提出、仍待決定：一位聯絡人退訂就讓整家公司 `do_not_contact` 是否太嚴、取消退訂入口、地端 LLM 的 GPU 主機、`CLAUDE.md` 第 3 節仍寫 Graph「讀回覆」（和 ADR 0004 衝突）、寄送下班時間上限、批次全部核准後的狀態文字、建立批次頁沒有搜尋。
- M2-15 真實 Outlook 驗收（等 SPEC 11-4）、M1-03 Docker 驗證。
- 其他小問題列在 `PROGRESS.md`「開發中發現」：對話框關閉後焦點、篩選列太長、比例門檻寫在兩處。

**下一步**
- 依 CLAUDE.md 第 13 節把 M4 拆成 commit 大小的任務，從 M4-06（地端 LLM 產生郵件，ADR 0006）開始。

---

## 2026-11-18｜M2 寄信：模板、批次、預覽佇列、寄出（sandbox）

**改了哪些檔案**
- `backend/migrations/versions/0005_template_versions_and_text_body.py`：模板版本（`family_id`、同一家族只有一個使用中版本）、純文字內文
- `backend/app/domain/template_rules.py`：變數白名單、渲染、跳脫 HTML、強制附退訂說明
- `backend/app/domain/send_guard.py`、`draft_rules.py`、`send_limits.py`：寄送防呆、草稿狀態機與改稿幅度、每日上限／每分鐘限速排程（台灣時間）
- `backend/app/services/`：`template_service`、`campaign_service`、`generator`、`draft_service`、`send_service`、`mailer`（Sandbox／Graph）、`mail_token`（OBO＋Fernet）、`jobs`（重試與改期）
- `backend/app/workers/`：`python -m app.workers`，LISTEN `job_queued` 立即處理
- `backend/app/api/v1/templates.py`、`campaigns.py`、`mail_connection.py`：模板管理、批次／草稿／寄出、Outlook 連結
- `backend/scripts/seed_templates.py`：初版模板（佔位文字，等 SPEC 11-5）
- `frontend/src/pages/AdminTemplatesPage.tsx`：模板列表、編輯、插入變數、假資料預覽
- `frontend/src/pages/campaigns/`：`/campaigns` 列表、`/campaigns/new` 建立批次、`/campaigns/:id` 預覽佇列與寄出、Outlook 連結提示
- `frontend/src/api/*`、`lib/labels.ts`：批次／草稿型別、hooks（產生中與寄送中每 2 秒更新）、錯誤訊息與狀態中文
- `frontend/src/components/AppLayout.tsx`：導覽列開放「邀請信」；`KpiCards.tsx` 提示文字更新
- 測試：`backend/tests/test_mail_domain.py`、`test_campaigns.py`、`test_mail_connection.py`、`test_templates.py`；`frontend/src/pages/campaigns/Campaigns.test.tsx`、`AdminTemplatesPage.test.tsx`
- `CLAUDE.md` 第 3 節：加上 worker 指令

**解決了什麼問題**
- 業務可以從「已通過」的公司建立批次，產生草稿、逐封修改核准（Ctrl+Enter 核准並跳下一封）、全部核准（要按兩次）、立即或排程寄出。
- 系統不會自動寄信：只有 `approved` 的草稿會排進寄送工作，建立批次、按寄出、worker 真正寄出前各檢查一次防呆。
- sandbox 端到端（M2-13）：10 家 → 產生 → 改一封 → 核准 → 寄出，`email_message` 10 筆、公司都變 `sent`、改過的那封 `edit_ratio` 0.030。
- 修 bug：API 的 `contact_id` 可以不填，但後端判成「沒有聯絡人」；改成用該公司第一位沒退訂的聯絡人（先寫重現測試）。

**做了哪些決定**
- 預覽佇列直接放在 `/campaigns/:id`，不另開 `/review`（SPEC 6.2 已同步）。
- 寄出只限批次負責業務本人（信從本人信箱寄）；主管可以看、可以審，但不能代寄。
- 失敗的草稿要先存一次（回到待審核）才能再核准；防呆沒過的原因存成 `GUARD:代碼` 給前端翻成中文。
- Outlook 權杖失效時暫停（不算失敗），重新連結後自動恢復排程。
- 寄送時間從每天 9 點開始（`SEND_DAY_START_HOUR`），本機端到端測試時用環境變數設成 0。

**還沒處理的問題**
- M2-15 真實 Outlook 驗收：等 Microsoft 365 管理員核准 `Mail.Send`（SPEC 11-4）。
- 模板內文還是佔位文字（SPEC 11-5）。
- 前端 bundle 超過 500 kB 的警告仍在（已列在 PROGRESS）。
- 一位聯絡人退訂就封鎖整家公司是否太嚴、「取消退訂」入口，仍待業務主管決定。
- `CLAUDE.md` 第 3 節外部服務仍寫 Graph「讀回覆」，和 ADR 0004（不讀信箱）不一致，等使用者決定是否修改。

**下一步**
- 把 M3 拆成 commit 大小的任務，從 M3-07 `sales_case` migration、M3-08 案件 domain 規則開始；寄出成功時自動開案接到 M2-07d 的 worker。

---

## 2026-11-17｜M2-10、M2-11、M2-01 聯絡人管理

**改了哪些檔案**
- `docs/adr/0005-outlook-delegated-token.md`：Outlook 寄信權杖用 On-Behalf-Of，Fernet 加密存放（M2-10）
- `backend/migrations/versions/0003_job_queue_and_mail_credential.py`：`job` 佇列、`user_mail_credential`、草稿寄送欄位、`campaign.status` CHECK（M2-11）
- `backend/migrations/versions/0004_contact_source_check.py`：聯絡人來源 CHECK（M2-01a）
- `backend/app/domain/contact_rules.py`：email 正規化與格式、來源白名單、刪除原因
- `backend/app/services/contact_service.py`、`backend/app/api/v1/contacts.py`：`POST /contacts`、`PATCH /contacts/{id}`、`POST /contacts/{id}/unsubscribe`、`DELETE /contacts/{id}`
- `backend/tests/test_contacts.py`、`test_schema_0003.py`、`test_schema_0004.py`
- `frontend/src/pages/recommendations/ContactsSection.tsx`、`ContactDialog.tsx`、`ContactConfirmDialog.tsx`、`Contacts.module.css`：側欄管理聯絡人（M2-01b）
- `frontend/src/api/*`：聯絡人 endpoints／hooks／錯誤訊息；`api()` 支援 204
- `frontend/src/lib/labels.ts`：聯絡人來源與往來紀錄中文
- `docs/SPEC.md`：8.1 資料表、7 API 一覽同步

**解決了什麼問題**
- 寄信前一定要有聯絡人：現在可以在側欄新增、編輯，來源必填，同一家公司 email 不重複（大小寫視為同一個）。
- 退訂（F-CASE-5）：聯絡人改成已退訂，公司同時改成「不再聯絡」；不受認領鎖定限制，任何業務收到都能標記。
- 個資刪除（SPEC 9）：真的刪除聯絡人與寄給他的草稿、信件、事件；`activity_log` 只記原因和刪了幾封，不留姓名或 email。

**做了哪些決定**
- 聯絡人來源固定五種：公司官網、名片、別人介紹、展覽、其他（手動輸入）。
- 個資刪除只有主管／管理員能做，而且一定要填原因；前端再加一個「我了解無法復原」勾選。
- 一位聯絡人退訂就把整家公司改成 `do_not_contact`（依 SPEC F-CASE-5）；公司已成交（won）時只標記聯絡人。
- 已退訂的聯絡人不能改 email，也沒有「取消退訂」的入口。
- 郵件表還沒有 ORM，刪除個資時直接用 SQL；M2-02 之後加 ORM 再改寫。

**還沒處理的問題**
- 「取消退訂」要不要做、由誰做（已記在 PROGRESS 的「開發中發現」）。
- 一位聯絡人退訂就封鎖整家公司，對大公司（多個窗口）可能太嚴，請業務主管確認。
- M1-03 Docker 驗證仍卡在 Docker Desktop。

**下一步**
- M2-02a 郵件模板後端 `/templates`。

---

## 2026-11-17｜M2 拆細、佇列改 PostgreSQL、依會議調整規格

**改了哪些檔案**
- `PROGRESS.md`
  - M2 拆成 a/b/c 子任務，新增 M2-09～15
  - M3 改成「案件追蹤與總覽（閉環）」，新增 M3-06～15
  - M3-01、02、03、05 改成取消或移到 M4，並寫明原因
  - 新增 M5 延伸
- `docs/adr/0003-postgres-job-queue.md`：背景工作改用 PostgreSQL 佇列
- `docs/adr/0004-manual-reply-backfill.md`：回覆改人工回填，每封開發信開一個案件
- `docs/SPEC.md`（v0.2）
  - 新增 4.4 案件追蹤與催辦（F-CASE-1～5）、4.6 總覽（F-DASH-1～4）、4.7 來源與標籤（延伸）
  - 新增 F-REC-7～9
  - 新增 8.4 CSV 欄位規格 v1
  - 路由與 API 補上案件、總覽
  - Graph 只申請 `Mail.Send`
  - 第 10 節階段重排，第 11 節新增 6～9
- `CLAUDE.md`
  - 技術棧拿掉 Redis
  - 專有名詞補上 `fit_stars`、`source`、`sales_case`、`case_update`、`reminder`
- `docker-compose.yml`：拿掉 redis

**解決了什麼問題**
- 這台電腦跑不了 Redis，背景工作改放 PostgreSQL，不必多裝服務。
- 對照 2026-11-17 會議記錄，規格補上這些漏掉的部分：
  - 人工回填與逾期催辦
  - 案件
  - 資料來源、國別、網址狀態、產品類型、命中標籤
  - 小數星等
  - 總覽頁
  - 欄位自選與匯出

**做了哪些決定**
- 佇列用 `SELECT … FOR UPDATE SKIP LOCKED`（ADR 0003）。
- 不讀業務信箱，Graph 只申請 `Mail.Send`；第一版回覆一律人工回填；之後自動化改用專用信箱轉寄（ADR 0004）。
- 星等由 MLE 算好放進 CSV，系統只顯示。
- 階段順序改成：M2 寄信 → M3 案件追蹤與總覽 → M4 AI 寫信與績效 → M5 延伸。

**還沒處理的問題**
- 待確認（SPEC 第 11 節）：
  - 國外公司的唯一鍵（11-6）
  - 星等算法（11-7）
  - 催辦要不要另外寄每日摘要信（11-8）
  - 推薦名單的最小單位（11-9）
- `opportunity`、`sales_case`、CSV v1 新欄位都還只是規劃，migration 還沒寫。

**下一步**
- M2-10：Outlook 委派權杖（只用 `Mail.Send`）的 ADR。
- M2-11：migration 0003，建立 `job`、`user_mail_credential` 和寄送欄位。

---

## 2026-11-17｜M1 MVP：匯入、推薦清單、審核

**改了哪些檔案**
- `backend/`：FastAPI 專案（uv 管理）
  - `app/config.py`、`errors.py`、`db.py`、`main.py`：設定、統一錯誤格式、資料庫連線
  - `app/api/v1/`：users、imports、companies、reviews、meta 路由
  - `app/domain/company_rules.py`：狀態機、排除原因、認領鎖定（純 Python）
  - `app/services/`：importer、company_service、auth（Entra token 驗證）
  - `app/models/`：ORM
  - `migrations/`：0001 初始 schema、0002 回覆率
  - `scripts/pg_local.py`、`scripts/dev_db.py`：內嵌 Postgres
  - `tests/`：78 個測試
- `frontend/`：Vite + React 19 + TS strict
  - `src/api/`：唯一的 fetch 入口、錯誤碼中文化、React Query hook
  - `src/auth/`：dev／Entra 登入
  - `src/components/`：Button、Tag、Stars、StateView、Modal、AppLayout
  - `src/pages/`：推薦清單、公司詳情、名單匯入、登入
  - `scripts/check-styles.mjs`：擋寫死色碼與 px
  - Vitest：15 個測試
- `docs/adr/0001`（內嵌 Postgres）、`0002`（手寫 SQL migration）：新增
- `docs/SPEC.md`：資料表、API 表同步；F-IMP-2 補上錯誤列規則；修正表格跳脫
- `CLAUDE.md`：第 3 節換成實際指令
- `PROGRESS.md`：M1 打勾，新增 6 個待辦

**解決了什麼問題**
- MLE 名單可以用 CSV／XLSX 上傳或 JSON API 匯入，先預覽再確認，以統編去重，每次匯入都是一個模型版本。
- 業務可以在推薦清單上：
  - 依星級篩選與排序
  - 批次通過或排除（排除一定要選原因）
  - 認領公司（鎖定 30 天）
  - 在側欄修正官網與產業
  - 手動加入公司
- 管理員可以下載審核結果 CSV，交給 MLE。
- 用原始 50 家 Excel 在本機走完一輪：49 家匯入、1 列缺統編被擋下，重複匯入 0 新增。資料只在本機資料庫，沒有進 repo。
- 375px 與 1280px 都沒有橫向捲軸，審核流程可以只用鍵盤完成。

**做了哪些決定**
- 開發與測試用內嵌 Postgres，不依賴 Docker（ADR 0001）。
- Migration 手寫 SQL，KPI 只在 view 定義（ADR 0002）。
- 畫面匯入會略過有錯的列、其他照常寫入；API 匯入有錯就整批拒絕（已寫進 SPEC F-IMP-2）。
- 批次審核全有或全無：只要一家不能改，整批都不改，並列出原因。
- 業務修正過的官網，之後的匯入不會覆蓋；產業修正存在 `company.industry_override_id`，不改模型原判。
- 前端版本比較新（TS 6、Vite 8、ESLint 10、Vitest 5、MSAL 5）：
  - MSAL 5 沒有 `createPublicClientApplication`，改用 constructor 加 `initialize()`。
  - `react-hooks/purity` 不允許在 render 時呼叫 `Date.now()`，鎖定判斷抽成 `lib/ownership.ts`。

**還沒處理的問題**
- M1-03：這台電腦的 Docker Desktop 無法啟動，`docker-compose.yml` 還沒驗證。
- Entra 登入只用自簽金鑰做過單元測試，還沒接過真實租用戶（要等 SPEC 11-4 權限核准）。
- 優先級 C 的定義還沒確認（SPEC 11-1）。
- `PROGRESS.md`「開發中發現」新增 6 項：
  - bundle 大小
  - 手機篩選列太長
  - Excel 第 44 列缺統編
  - 側欄初始焦點
  - CSV 時區
  - 頁面元件測試

**下一步**
- 依 CLAUDE.md 第 13 節，先把 M2（寄信）拆成和 M1 一樣細的任務，再從 Graph 寄信（`MAIL_MODE=sandbox`）開始。
- 能用 Docker 的時候補做 M1-03。

---

## 2026-11-17｜M0 規劃與設計完成

**改了哪些檔案**
- `docs/SPEC.md`：新增規格書（目標、角色、流程與狀態機、功能需求和驗收條件、架構、前後端、資料庫、非功能需求、開發階段、待確認事項）
- `backend/db/schema.sql`：新增 PostgreSQL schema，包含 17 張表、4 個指標 view 和 A–D 種子資料
- `frontend/src/styles/design-tokens.css`：新增配色、字級、間距規範
- `frontend/prototypes/recommendations.html`、`.css`：新增推薦清單頁靜態原型
- `CLAUDE.md`：重寫成這個專案的開發規則（原本的內容是別的專案的）
- `.gitignore`、`PROGRESS.md`、`CHANGELOG.md`：新增
- 建立 `frontend/`、`backend/`、`docs/adr/` 資料夾骨架

**解決了什麼問題**
- 原始 Excel 的資料問題：
  - 「端子台使用可能性」混了競合，拆成 `likelihood` 和 `is_competitor` 兩欄。
  - 「建議動作」和優先級重複，改成由優先級推導。
  - 「分類／家數」是混在資料欄裡的圖例，改成獨立的 `dim_priority` 表。
- 定案業務端的完整流程：推薦 → 審核 → 產生草稿 → 預覽核准 → 寄出 → 追蹤 → 回饋給 MLE。

**做了哪些決定**
- 做成 Web，不做桌面軟體。理由是多人共用名單、要有中央紀錄、要串 Outlook。
- 寄信用 Microsoft Graph，不直接用 SMTP。這樣信會從業務本人的信箱寄出，也能讀到回覆。
- 資料夾叫 `frontend` / `backend`。管理頁只是前端裡的 `/admin/*` 路由，不另外做專案。
- 配色：品牌紅降彩度成磚紅 `#B4433A` 當主色，淺色暖白底。
- 前端：無樣式的 Radix UI Primitives 加上 CSS Modules，不使用帶樣式的元件庫。
- 星級對照：A=5 星、B=4 星、C=2 星、D=1 星。

**還沒處理的問題**
- 優先級 C 的定義和「競合」該歸在哪一級，要等業務主管確認（SPEC 11-1）。
- 每日寄送上限、鎖定天數、部署位置、Microsoft 365 權限核准、模板內容都還沒定案（SPEC 11-2 到 11-5）。

**下一步**
- M1-01 建立後端專案骨架，接著依 `PROGRESS.md` 的 M1 順序進行。
