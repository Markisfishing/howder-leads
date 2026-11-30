# 0009 LLM 改用 Groq API；資料庫改用 Supabase；上線方式待決定

- 日期：2026-11-29
- 狀態：LLM 部分已實作（預設仍是 local，填了金鑰才切換）；Supabase、上線平台尚未做
- 相關：ADR 0003、0006、CLAUDE.md 第 6、8 節

## 背景
負責人決定：用到 LLM 的地方（AI 寫信、官網摘要、回覆態度分類）改用 Groq API，資料庫改用 Supabase，之後用 Vercel 上線。
ADR 0006 當初選地端 LLM，理由是公司資料不送外部服務；這次改成雲端，等於推翻那一點。

## 決定
1. 新增 `LLM_PROVIDER=groq`（`GroqClient`，OpenAI 相容 API、Bearer 金鑰、不送 Ollama 專用欄位）。三個用途都走同一個 `get_llm_client`，不用逐一改。
   金鑰只放 `.env` 的 `GROQ_API_KEY`；模型用 `GROQ_MODEL`（預設 `qwen/qwen3.8-27b`，2026-11-30 實測 `llama-3.3-70b-versatile` 已在 Groq 下架（404），以 Groq 主控台列出的為準）。
   `local` 與 `claude` 保留，仍可切換。自動化測試一律用假的實作，不連 Groq。
2. Supabase 只是 PostgreSQL：改 `DATABASE_URL` 即可，但要注意：
   - 背景工作佇列用 `FOR UPDATE SKIP LOCKED` 和 LISTEN/NOTIFY（ADR 0003），**不能走 Transaction pooler（6543）**，要用直連或 Session pooler（5432）。
   - 資料表要開 RLS（不建任何政策），避免 Supabase 預設的 REST 端點把表曝露出去；後端用資料庫連線，不受影響。
   - migration 照舊用 `alembic upgrade head`。
3. 上線：**前端靜態檔可以放 Vercel；後端 API 和 worker 不適合只放 Vercel**。worker 是常駐程式（輪詢、單次 LLM 最長 120 秒、抓官網、寄信），Vercel Functions 不能常駐。
   建議後端與 worker 放可以常駐的主機（例如 Railway、Render、Fly.io 或公司主機）。若一定要全放 Vercel，要把 worker 改成 Cron 觸發的端點，是另一次架構變更（要改 ADR 0003）。

## 風險（負責人已知悉前要再確認）
- 公司名單、推薦理由、官網文字、**客戶回覆內容**會送到 Groq；聯絡人姓名、email 會存在 Supabase。需確認可以接受，並檢查雙方的資料處理條款。
- Groq 免費額度有每分鐘請求與 token 上限（429），大量產生草稿時可能被擋；程式遇到 429 會當作可重試的暫時錯誤。
- 簡體字混入、捏造實績的檢查規則不變（`ai_rules`）；換模型後要重新抽查品質。
