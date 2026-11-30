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
