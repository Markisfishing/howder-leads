/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 專案沒有安裝 @types/node，只宣告會用到的環境變數
declare const process: { env: Record<string, string | undefined> };

// 開發時 /api 轉給後端（uvicorn 預設 8000）
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: { "/api": process.env.VITE_API_TARGET ?? "http://127.0.0.1:8000" }, // 要連別的後端（例如另開埠的 inline 模式）時設 VITE_API_TARGET
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["src/test/setup.ts"],
    css: { modules: { classNameStrategy: "non-scoped" } },
  },
});
