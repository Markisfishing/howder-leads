# 0010 Demo 全放 Vercel：背景工作改成「用到才呼叫」的 API

- 日期：2026-11-30
- 狀態：已實作（`JOB_MODE=inline`、`/jobs/run`、`/cron/run`、前端 pump、Vercel 設定、RLS migration）；尚未實際部署驗證
- 相關：ADR 0003（PostgreSQL 佇列）、0009（Groq、Supabase、Vercel）、CLAUDE.md 第 4、6 節

## 背景
ADR 0009 說：後端與常駐 worker 不適合只放 Vercel；若一定要全放，要把 worker 改成 Cron 觸發的端點，是另一次架構變更。
負責人決定：**目前離正式上線還早，只要能 demo**；LLM 可以改用雲端（Groq）；Vercel 用免費方案。
所以 demo 用「全部放 Vercel、沒有常駐 worker」的方式，正式上線再依需要回到常駐 worker。

## 決定
1. 五種背景工作的邏輯本來就在 `services/`，worker 只是領工作再呼叫。新增「就地執行」模式：API 直接呼叫同一批函式，不經佇列。
   設定 `JOB_MODE=queue`（預設，維持現在的 worker）或 `inline`（demo 用，Vercel）。兩種模式共用同一份業務邏輯與同一批測試。
2. 各工作在 inline 模式怎麼做：
   - 官網摘要：只在「用到」時做（按「立刻抓取」、公司通過審核、AI 批次寫信前補抓），一次一家，同一個請求做完。匯入時不再一次排上千家。
   - 產生草稿：一次一家公司、一個請求；前端分批逐家呼叫並顯示進度。
   - 寄信：一次一封、一個請求；前端逐封呼叫。後端仍檢查「只有 approved 才能寄」與所有防呆（CLAUDE.md 第 6 節不變）。
   - 回覆態度分類：回填存檔的同一個請求內判斷，失敗就略過，不擋回填。
   - 每日催辦：Vercel Cron 呼叫受 `CRON_SECRET` 保護的端點。
   - 排程寄信（`run_after`）：demo 不支援，只有「核准後立即寄」。
3. Demo 一律 `MAIL_MODE=sandbox`，信只寫進資料庫，不真的寄出（CLAUDE.md 第 6 節第 3 點）。
4. 資料庫用 Supabase（連 Session pooler 5432，不用 6543；ADR 0009），LLM 用 Groq（金鑰放 Vercel 環境變數）。
5. 前端靜態檔與 FastAPI 都部署到 Vercel（Vercel 原生支援 FastAPI 與 Python 函式）。

## 免費方案的限制（以 Vercel 官方文件為準，上線前要再確認）
- 文件寫明 Hobby 的排程「最多每 15 分鐘一次」，所以 demo 不做分鐘級排程寄信。
- 函式有最長執行時間，單一請求不能做太久，所以所有工作都切成「一次一筆」；單次 LLM 呼叫（Groq 通常幾秒）放得進去。
- 免費方案適合 demo、不適合正式商用；正式上線要改付費方案，或回到常駐 worker（`JOB_MODE=queue`）。

## 理由
- 不重寫業務邏輯，只多一條呼叫路徑，風險小，也保留 worker 當日後的加速方式。
- 「一次一筆」讓每個請求都短，才放得進免費方案的時間限制。
- demo 不寄真信，符合不可違反的寄信安全規則。

## 風險
- 官網文字、草稿內容、客戶回覆會送到 Groq（ADR 0009 已知悉）。
- 前端逐家／逐封呼叫時，使用者關掉頁面就會中斷，下次再按會從沒做完的地方繼續（工作要設計成可重複執行）。
- Groq 免費額度有速率上限（429）；程式把 429 當作可重試的暫時錯誤，前端要顯示「稍後再試」。
