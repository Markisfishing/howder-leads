// Supabase Auth（VITE_AUTH_MODE=supabase，ADR 0011）：Email＋密碼註冊、登入、忘記密碼。
// 這個檔只在 supabase 模式動態載入（AuthProvider 的 loadSupabase），dev／entra 模式不會下載 supabase-js。
// 後端只認 access token（backend/app/services/auth.py 的 verify_supabase_token），帳號開通與角色存在 app_user。
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import {
  loginErrorMessage,
  resetErrorMessage,
  signupErrorMessage,
  updatePasswordErrorMessage,
} from "./authErrors";

let client: SupabaseClient | null = null;

function sb(): SupabaseClient {
  if (!client) {
    const url = import.meta.env.VITE_SUPABASE_URL;
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) throw new Error("缺少 VITE_SUPABASE_URL 或 VITE_SUPABASE_PUBLISHABLE_KEY");
    // detectSessionInUrl：驗證信、重設密碼信的連結回到本站時，自動從網址取出登入狀態
    client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  }
  return client;
}

const origin = () => window.location.origin;

/** 登入狀態改變時通知（第一次訂閱會馬上回報目前狀態）；回傳取消訂閱的函式 */
export function onUserChange(cb: (userId: string | null) => void): () => void {
  const { data } = sb().auth.onAuthStateChange((_event, session) => cb(session?.user.id ?? null));
  return () => data.subscription.unsubscribe();
}

export async function accessToken(): Promise<string | null> {
  const { data } = await sb().auth.getSession();
  return data.session?.access_token ?? null;
}

export async function hasSession(): Promise<boolean> {
  return (await accessToken()) !== null;
}

/** 成功回傳 { userId }，失敗回傳 { error }（中文訊息） */
export async function signIn(email: string, password: string): Promise<{ userId?: string; error?: string }> {
  const { data, error } = await sb().auth.signInWithPassword({ email, password });
  if (error) return { error: loginErrorMessage(error) };
  return { userId: data.user?.id };
}

export async function signUp(email: string, password: string, displayName: string): Promise<string | null> {
  const { error } = await sb().auth.signUp({
    email,
    password,
    options: { emailRedirectTo: `${origin()}/login`, data: { display_name: displayName } },
  });
  return error ? signupErrorMessage(error) : null;
}

export async function requestPasswordReset(email: string): Promise<string | null> {
  const { error } = await sb().auth.resetPasswordForEmail(email, { redirectTo: `${origin()}/reset-password` });
  // 帳號不存在 Supabase 也不會報錯；只有寄太頻繁之類的才顯示
  return error ? resetErrorMessage(error) : null;
}

export async function updatePassword(password: string): Promise<string | null> {
  const { error } = await sb().auth.updateUser({ password });
  return error ? updatePasswordErrorMessage(error) : null;
}

/** 只清這個瀏覽器的登入狀態（不影響同一個帳號在其他裝置的登入） */
export async function signOut(): Promise<void> {
  await sb().auth.signOut({ scope: "local" });
}
