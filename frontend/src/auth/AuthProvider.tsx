// 登入狀態。
// - dev 模式：把 email 存在 localStorage，每個請求帶 X-Dev-User。
// - entra 模式：帶 MSAL 取得的 Bearer token。
// - supabase 模式（ADR 0011）：Email＋密碼登入，帶 Supabase 的 Bearer token；公開 demo（DEMO_GATE）時，
//   快速登入的假帳號仍走 X-Dev-User，兩種並存。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useQueryClient } from "@tanstack/react-query";

import { configureAuth } from "../api/client";
import { kickJobs } from "../api/jobPump";
import { getMe } from "../api/endpoints";
import type { User } from "../api/types";

const MODE = import.meta.env.VITE_AUTH_MODE;
export const AUTH_MODE: "dev" | "entra" | "supabase" =
  MODE === "entra" ? "entra" : MODE === "supabase" ? "supabase" : "dev";
const DEV_KEY = "howder.devUser";
const DEMO_KEY = "howder.demoPassword";
// 公開 demo（ADR 0010）：登入要多輸入 demo 密碼，後端 DEMO_PASSWORD 有設才會檢查
export const DEMO_GATE = import.meta.env.VITE_DEMO_PASSWORD === "1";
// 重設密碼頁：驗證信連結帶來的登入狀態要留著，才能設定新密碼
export const RESET_PATH = "/reset-password";

// MSAL、supabase-js 都很大，只有用到的模式才下載
const loadMsal = () => import("./msal");
const loadSupabase = () => import("./supabase");

type Status = "loading" | "signedOut" | "signedIn";

interface AuthState {
  status: Status;
  user: User | null;
  error: string | null;
  loginDev: (email: string, demoPassword?: string) => Promise<void>;
  loginEntra: () => Promise<void>;
  /** supabase 模式的 Email＋密碼登入；回傳錯誤訊息，成功回傳 null */
  loginPassword: (email: string, password: string) => Promise<string | null>;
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

const usesDevLogin = AUTH_MODE === "dev" || (AUTH_MODE === "supabase" && DEMO_GATE);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [devEmail, setDevEmail] = useState<string | null>(() => (usesDevLogin ? readDevUser() : null));
  // supabase 的登入者：undefined = 還不知道（載入中），null = 沒登入
  const [sbUserId, setSbUserId] = useState<string | null | undefined>(AUTH_MODE === "supabase" ? undefined : null);
  const sbUserRef = useRef(sbUserId);
  useEffect(() => {
    sbUserRef.current = sbUserId;
  }, [sbUserId]);

  const signOutLocal = useCallback(() => {
    writeDevUser(null);
    setDevEmail(null);
    setUser(null);
    setStatus("signedOut");
    if (AUTH_MODE === "supabase") void loadSupabase().then((m) => m.signOut());
  }, []);

  // 告訴 API client 怎麼附上登入資訊
  useEffect(() => {
    configureAuth(async (): Promise<Record<string, string>> => {
      if (devEmail) {
        const password = DEMO_GATE ? readDemoPassword() : null;
        return password ? { "X-Dev-User": devEmail, "X-Demo-Password": password } : { "X-Dev-User": devEmail };
      }
      if (AUTH_MODE === "supabase") {
        const token = await (await loadSupabase()).accessToken();
        return token ? { Authorization: `Bearer ${token}` } : {};
      }
      if (AUTH_MODE === "entra") return { Authorization: `Bearer ${await (await loadMsal()).entraToken()}` };
      return {};
    }, signOutLocal);
  }, [devEmail, signOutLocal]);

  // supabase：訂閱登入狀態（驗證信、重設密碼信的連結回來時也會在這裡收到）
  useEffect(() => {
    if (AUTH_MODE !== "supabase") return;
    let cancelled = false;
    let unsubscribe = () => {};
    loadSupabase()
      .then((m) => {
        if (!cancelled) unsubscribe = m.onUserChange((id) => setSbUserId(id));
      })
      .catch(() => {
        if (!cancelled) setSbUserId(null); // 沒設定 Supabase 環境變數：當作沒登入，登入時再顯示錯誤
      });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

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
      if (usesDevLogin) {
        writeDevUser(null);
        setDevEmail(null);
      }
      // supabase：待開通、已停用的帳號登出，下次登入才會重新檢查；重設密碼頁除外（要用這個登入狀態改密碼）
      if (AUTH_MODE === "supabase" && window.location.pathname !== RESET_PATH) {
        void loadSupabase().then((m) => m.signOut());
      }
      setStatus("signedOut");
    }
  }, [queryClient]);

  // 目前用哪個身分登入：快速登入優先，這時 Supabase 晚一步回報的狀態不影響，避免重複呼叫 /me
  // undefined = 還在讀 Supabase 的登入狀態，null = 沒登入
  const identity: string | null | undefined = devEmail
    ? `dev:${devEmail}`
    : AUTH_MODE === "supabase"
      ? sbUserId && `sb:${sbUserId}`
      : null;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (AUTH_MODE === "dev" || AUTH_MODE === "supabase") {
        if (identity) await loadMe();
        else if (identity === null) setStatus("signedOut");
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
  }, [identity, loadMe]);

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
      loginPassword: async (email: string, password: string) => {
        let result: { userId?: string; error?: string };
        try {
          result = await (await loadSupabase()).signIn(email.trim(), password);
        } catch {
          return "登入服務還沒設定好，請聯絡管理員";
        }
        if (result.error) return result.error;
        writeDevUser(null);
        setDevEmail(null);
        setError(null);
        setStatus("loading");
        // 同一個人重新登入時 userId 沒變，effect 不會重跑，直接檢查一次
        if (result.userId && result.userId === sbUserRef.current) void loadMe();
        else setSbUserId(result.userId ?? null);
        return null;
      },
      logout: () => {
        signOutLocal();
        if (AUTH_MODE === "entra") void loadMsal().then((m) => m.entraLogout());
      },
      isManager: user?.role === "manager" || user?.role === "admin",
      isAdmin: user?.role === "admin",
    }),
    [status, user, error, signOutLocal, loadMe],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth 必須放在 AuthProvider 裡");
  return ctx;
}
