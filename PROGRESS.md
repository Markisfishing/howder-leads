# 開發進度

> 只記「現在和接下來要做的事」。做完的、決定不做的直接刪掉；做過什麼看 `CHANGELOG.md`，規格看 `docs/SPEC.md`，架構決定看 `docs/adr/`。
> 規則（CLAUDE.md 第 13 節）：任務完成就從這裡刪除並在 `CHANGELOG.md` 記一筆；不做的任務也刪除，並在當次日誌寫下編號與原因。

| 項目 | 狀態 |
|---|---|
| 最後更新 | 2026-12-01 |
| 目前階段 | **M6：Demo 全放 Vercel**（ADR 0010）收尾；**Email 註冊／登入**（ADR 0011）程式完成，待線上設定 |
| 下一個任務 | **A-01**（對 Supabase 套 migration 0021，**做完才能 push**），接著 A-02、M6-09 |
| 卡住 / 待確認 | A-01、A-02 要 Mark 操作線上資料庫與 Supabase／Vercel 後台；負責人：Excel 第 44 列缺統編；待決：優先級 C 的定義（SPEC 11-1）、公司 Microsoft 365 帳號（SPEC 11-4，之後再說）、「稍後」要不要存進資料庫（L-10） |

---

## 開發環境備忘

- 本機 LLM（Ollama，備用）：這台開發機的 `C:\Users\y7632\.ollama` 是指向不存在路徑的連結，`ollama serve` 要用 `USERPROFILE=C:\howder-wt\ollama-home OLLAMA_MODELS=D:\ollama\models` 啟動；模型 `qwen3:8b`、`qwen3:14b`。
- `start-dev.ps1` 用 Docker 的 PostgreSQL（5432）；`.env` 裡的內嵌資料庫（`scripts.dev_db`）是另一個，兩者資料不同。

## M6 Vercel Demo 上線（ADR 0010、`docs/deploy-vercel-demo.md`）

- [ ] M6-09 Vercel 已上線並實測通過（`https://howder-leads.vercel.app`，Demo 密碼在 Vercel 的 `DEMO_PASSWORD`）；剩專案擁有人在 Vercel 後台收尾：刪除多匯入的 `SMTP_*`、`MAIL_TRANSPORT`、`IMPORT_API_KEY`；把 `DATABASE_URL`、`GROQ_API_KEY` 重建為 Sensitive、只勾 Production；完成後推一個 commit 重新部署

## 帳號註冊與登入（編號 A，ADR 0011、`docs/auth-setup.md`）

- [ ] A-01 對線上 Supabase 跑 `alembic upgrade head`（migration 0021：`app_user.approved_at`）。**一定要在 push 之前做**：`main` 會自動部署到 Vercel，新版程式讀不到這個欄位時整站登入失敗（0021 對舊版程式相容，可以先套）
- [ ] A-02 Supabase 後台開 Email 登入＋Confirm email、最短密碼 8、Redirect URLs；Vercel 設 `AUTH_MODE=supabase`、`SUPABASE_URL`、`VITE_AUTH_MODE=supabase`、`VITE_SUPABASE_URL`、`VITE_SUPABASE_PUBLISHABLE_KEY` 後重新部署，照 `docs/auth-setup.md` 的檢查表實測（真的收驗證信、重設信）
- [ ] A-03 驗證信、重設密碼信改成中文模板；正式使用前改用自己的 SMTP（Supabase 內建寄信每小時額度很少）

## 名單擴充（編號 L）

- [ ] L-05 國外公司寄信：郵件模板與 AI 寫信目前只有中文，要先有英文、日文、法文模板，才能開放國外審核後寄信（目前審核預設落在台灣，但沒有擋寄信）
- [ ] L-06 整份 Excel（約 3.9 萬列）一次匯入還沒實測：只測過解析（約 10 秒）與台灣範圍；全部匯入時預覽暫存與確認寫入可能很慢，必要時改成分批寫入
- [ ] L-07 把既有台灣名單的聯絡人補進來：用同一份 Excel 再上傳一次（國別選台灣）並確認匯入，約 2,341 筆聯絡人（公司不會重複）
- [ ] L-08 業務人數確定後，決定要不要改成匯入後自動分配（目前是業務自己領取＋主管批次分配）
- [ ] L-09 登入過期後換不同權限的人登入，可能停在管理員頁而看到「沒有權限」（少見）
- [ ] L-10 「稍後」還只記在畫面上（重新整理就消失）；要不要存進資料庫，請使用者決定

## 開發中發現、還沒排進階段的事

- [ ] 有真實案件與批次後，用 1024×768 再量一次「案件詳情」「批次審核」的版面（開發資料庫沒有資料，沒親眼看過），順便確認績效、匯入紀錄、模板清單有資料時的高度
- [ ] 邀請信批次全部寄完後，草稿區顯示「這個批次沒有草稿」，應改成「全部處理完了」之類的說明（M6 實跑時發現）
- [ ] 手機實機尺寸還沒測：目前只用瀏覽器 viewport 模擬（375px）
- [ ] 原始 Excel 第 44 列缺統編，匯入時會被略過；請整理 Excel 的人補上
