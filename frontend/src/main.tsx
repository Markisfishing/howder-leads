import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import { ApiError } from "./api/client";
import { kickJobs } from "./api/jobPump";
import { App } from "./App";
import { AuthProvider } from "./auth/AuthProvider";
import "./styles/global.css";

const queryClient: QueryClient = new QueryClient({
  // 任何動作成功後都問一次有沒有工作要做（沒有常駐 worker 的部署才會真的做事，見 api/jobPump.ts）
  mutationCache: new MutationCache({ onSuccess: () => kickJobs(queryClient) }),
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      // 4xx 是資料或權限問題，重試也沒用
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
});

// 部署新版後，還開著的舊分頁會找不到舊的程式檔（動態載入失敗）：自動重新整理一次拿到新版，不讓畫面空白
window.addEventListener("vite:preloadError", () => {
  const key = "howder.reloadedAt";
  const last = Number(sessionStorage.getItem(key) ?? 0);
  if (Date.now() - last > 10_000) {
    sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
