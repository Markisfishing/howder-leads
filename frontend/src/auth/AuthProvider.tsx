// 登入狀態。dev 模式把 email 存在 localStorage，每個請求帶 X-Dev-User；entra 模式帶 Bearer token。
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

import { useQueryClient } from "@tanstack/react-query";

import { configureAuth } from "../api/client";
import { kickJobs } from "../api/jobPump";
import { getMe } from "../api/endpoints";
import type { User } from "../api/types";
export const AUTH_MODE = import.meta.env.VITE_AUTH_MODE === "entra" ? "entra" : "dev";
const DEV_KEY = "howder.devUser";
const DEMO_KEY = "howder.demoPassword";
// 公開 demo（ADR 0010）：登入要多輸入 demo 密碼，後端 DEMO_PASSWORD 有設才會檢查
export const DEMO_GATE = import.meta.env.VITE_DEMO_PASSWORD === "1";

// MSAL 很大，只有 entra 模式才下載（dev 模式完全不載入）
const loadMsal = () => import("./msal");

type Status = "loading" | "signedOut" | "signedIn";

interface AuthState {
  status: Status;
  user: User | null;
  error: string | null;
  loginDev: (email: string, demoPassword?: string) => Promise<void>;
  loginEntra: () => Promise<void>;
  logout: () => void;
  isManager: boolean;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

function readDevUser(): string | null {
  try {
    return localStorage.getItem(DEV_KEY);
  } catch {
    return null;
  }
}

function readDemoPassword(): string | null {
  try {
    return sessionStorage.getItem(DEMO_KEY); // 只放這個分頁，關掉就要重新輸入
  } catch {
    return null;
  }
}

function writeDevUser(email: string | null, demoPassword?: string): void {
  try {
    if (email) localStorage.setItem(DEV_KEY, email);
    else localStorage.removeItem(DEV_KEY);
    if (!email) sessionStorage.removeItem(DEMO_KEY);
    else if (demoPassword !== undefined) sessionStorage.setItem(DEMO_KEY, demoPassword);
  } catch {
    // 無痕模式等情況存不了，只影響重新整理後要再登入一次
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [devEmail, setDevEmail] = useState<string | null>(() => (AUTH_MODE === "dev" ? readDevUser() : null));

  const signOutLocal = useCallback(() => {
    writeDevUser(null);
    setDevEmail(null);
    setUser(null);
    setStatus("signedOut");
  }, []);

  // 告訴 API client 怎麼附上登入資訊
  useEffect(() => {
    configureAuth(async (): Promise<Record<string, string>> => {
      if (AUTH_MODE === "dev") {
        if (!devEmail) return {};
        const password = DEMO_GATE ? readDemoPassword() : null;
        return password ? { "X-Dev-User": devEmail, "X-Demo-Password": password } : { "X-Dev-User": devEmail };
      }
      return { Authorization: `Bearer ${await (await loadMsal()).entraToken()}` };
    }, signOutLocal);
  }, [devEmail, signOutLocal]);

  const loadMe = useCallback(async () => {
    try {
      setUser(await getMe());
      setStatus("signedIn");
      setError(null);
      kickJobs(queryClient); // 上次沒做完的背景工作（例如關掉頁面前排的），登入後接著做
    } catch (err) {
      setError(err instanceof Error ? err.message : "登入失敗");
      setUser(null);
      // 清掉失敗的 dev 帳號：不然用同一個 email 再試一次時 devEmail 沒變，effect 不會重跑而卡在 loading
      if (AUTH_MODE === "dev") {
        writeDevUser(null);
        setDevEmail(null);
      }
      setStatus("signedOut");
    }
  }, [queryClient]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (AUTH_MODE === "dev") {
        if (devEmail) await loadMe();
        else setStatus("signedOut");
        return;
      }
      const account = await loadMsal()
        .then((m) => m.initEntra())
        .catch(() => null);
      if (cancelled) return;
      if (account) await loadMe();
      else setStatus("signedOut");
    })();
    return () => {
      cancelled = true;
    };
  }, [devEmail, loadMe]);

  const value = useMemo<AuthState>(
    () => ({
      status,
      user,
      error,
      loginDev: async (email: string, demoPassword?: string) => {
        const clean = email.trim().toLowerCase();
        writeDevUser(clean, demoPassword);
        setError(null);
        setStatus("loading");
        setDevEmail(clean);
      },
      loginEntra: async () => (await loadMsal()).entraLogin(),
      logout: () => {
        signOutLocal();
        if (AUTH_MODE === "entra") void loadMsal().then((m) => m.entraLogout());
      },
      isManager: user?.role === "manager" || user?.role === "admin",
      isAdmin: user?.role === "admin",
    }),
    [status, user, error, signOutLocal],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth 必須放在 AuthProvider 裡");
  return ctx;
}
