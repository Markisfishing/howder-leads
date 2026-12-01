# 開發進度

> 只記「現在和接下來要做的事」。做完的、決定不做的直接刪掉；做過什麼看 `CHANGELOG.md`，規格看 `docs/SPEC.md`，架構決定看 `docs/adr/`。
> 規則（CLAUDE.md 第 13 節）：任務完成就從這裡刪除並在 `CHANGELOG.md` 記一筆；不做的任務也刪除，並在當次日誌寫下編號與原因。

| 項目 | 狀態 |
|---|---|
| 最後更新 | 2026-12-02 |
| 目前階段 | M6 與 Email 註冊／登入都已上線；寄信紀錄（F-MAIL-10）已上線 |
| 下一個任務 | L-06 線上版實測匯入（另一台電腦匯入出現「發生未預期錯誤」，原因是 Vercel 60 秒逾時，已加速）；之後 L-05c（模板可選語言、建立批次依國別配對），之後 L-05d；A-03（中文驗證信模板、自訂 SMTP） |
| 卡住 / 待確認 | 負責人：Excel 第 44 列缺統編；待決：優先級 C 的定義（SPEC 11-1）、公司 Microsoft 365 帳號（SPEC 11-4，之後再說）、「稍後」要不要存進資料庫（L-10） |

---

## 開發環境備忘

- 本機 LLM（Ollama，備用）：這台開發機的 `C:\Users\y7632\.ollama` 是指向不存在路徑的連結，`ollama serve` 要用 `USERPROFILE=C:\howder-wt\ollama-home OLLAMA_MODELS=D:\ollama\models` 啟動；模型 `qwen3:8b`、`qwen3:14b`。
- `start-dev.ps1` 用 Docker 的 PostgreSQL（5432）；`.env` 裡的內嵌資料庫（`scripts.dev_db`）是另一個，兩者資料不同。

## 帳號註冊與登入（編號 A，ADR 0011、`docs/auth-setup.md`）

- [ ] A-03 驗證信、重設密碼信改成中文模板；正式使用前改用自己的 SMTP（Supabase 內建寄信每小時額度很少）

## 名單擴充（編號 L）

- [ ] L-05 國外公司寄信（剩 c～f；已完成 L-05a 寄送防呆、L-05b 國別 → 語言：台灣中文、日本日文、法國法文、其他英文）
  - [ ] L-05c 模板語言：模板編輯頁可選語言、清單顯示語言；建立批次時依公司國別配對同語言模板（一個批次一種語言），候選清單也顯示語言不符
  - [ ] L-05d 初版外語模板：`seed_templates` 加英文版，之後日文、法文（內容請業務確認）
  - [ ] L-05e AI 寫信多語：新增 prompt 版本帶目標語言（不覆蓋 invite_v2），事實規則不變；測試用假 LLM
  - [ ] L-05f 開放國外公司審核：拿掉「審核預設落在台灣」（等 L-05c、L-05d 完成）
- [ ] L-06 整份 Excel（約 3.9 萬列）在線上版（Vercel 函式上限 60 秒）匯入還沒實測（進行中：已完成確認匯入改整批寫入，本機台灣 1.3 萬列 52 秒 → 約 6.5 秒；還要在線上版實際匯入一次，看預覽與確認是否都在 60 秒內，不夠再改成分批確認）
- [ ] L-07 把既有台灣名單的聯絡人補進來：用同一份 Excel 再上傳一次（國別選台灣）並確認匯入，約 2,341 筆聯絡人（公司不會重複）
- [ ] L-08 業務人數確定後，決定要不要改成匯入後自動分配（目前是業務自己領取＋主管批次分配）
- [ ] L-10 「稍後」還只記在畫面上（重新整理就消失）；要不要存進資料庫，請使用者決定

## 開發中發現、還沒排進階段的事

- [ ] 有真實案件與批次後，用 1024×768 再量一次「案件詳情」「批次審核」的版面（開發資料庫沒有資料，沒親眼看過），順便確認績效、匯入紀錄、模板清單有資料時的高度
- [ ] 手機實機尺寸還沒測：目前只用瀏覽器 viewport 模擬（375px）
- [ ] 既有 lint 問題：`ruff check` 有 10 條 E501／SIM105（`reply_rules.py`、`campaign_service.py:21`、多個測試檔）、`mypy` 有 1 條（`reply_service.py:56` 多餘的 type: ignore）、前端 `Campaigns.module.css:60` 寫死 px
- [ ] `backend/.env` 的 `DATABASE_URL` 指向線上 Supabase：本機開發跑 migration 會直接改到線上資料庫，建議本機改用 Docker 或 `scripts.dev_db`
- [ ] `import_batch.status` 沒有 CHECK 約束（CLAUDE.md 第 5 節第 3 點）：另開 migration 補上 previewed／committed／cancelled／reverted
- [ ] 原始 Excel 第 44 列缺統編，匯入時會被略過；請整理 Excel 的人補上
