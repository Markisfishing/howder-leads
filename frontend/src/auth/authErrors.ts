// Supabase Auth 的錯誤 → 中文訊息（ADR 0011）。
// 原則（照 threads-analyzer 的做法）：不洩漏「這個 email 有沒有註冊過」，登入失敗一律說「Email 或密碼錯誤」。

export interface AuthErrorLike {
  code?: string;
  message?: string;
  status?: number;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const RATE_LIMITED = new Set(["over_request_rate_limit", "over_email_send_rate_limit"]);

export function loginErrorMessage(err: AuthErrorLike): string {
  if (err.code === "email_not_confirmed") return "請先到信箱點驗證連結再登入（找不到信請看垃圾郵件匣）";
  if (err.code && RATE_LIMITED.has(err.code)) return "嘗試次數過多，請稍後再試";
  if (err.code === "invalid_credentials" || /invalid login/i.test(err.message ?? "")) return "Email 或密碼錯誤";
  return "登入失敗，請稍後再試";
}

export function signupErrorMessage(err: AuthErrorLike): string {
  if (err.code === "weak_password") return "密碼強度不足，請用更長或更複雜的密碼";
  if (err.code && RATE_LIMITED.has(err.code)) return "驗證信寄送太頻繁，請稍後再試";
  if (err.code === "signup_disabled") return "目前沒有開放註冊，請聯絡管理員";
  return "註冊失敗，請稍後再試";
}

export function resetErrorMessage(err: AuthErrorLike): string {
  if (err.code && RATE_LIMITED.has(err.code)) return "寄送太頻繁，請稍後再試";
  return "寄送失敗，請稍後再試";
}

export function updatePasswordErrorMessage(err: AuthErrorLike): string {
  if (err.code === "same_password") return "新密碼不能和舊密碼一樣";
  if (err.code === "weak_password") return "密碼強度不足，請用更長或更複雜的密碼";
  if (err.code === "session_not_found" || err.code === "session_expired" || err.status === 401)
    return "重設連結已失效，請重新申請";
  return "更新密碼失敗，請稍後再試";
}

/** 註冊、忘記密碼不論 email 有沒有註冊過都回同一句話 */
export const SIGNUP_SENT =
  "已寄出驗證信，請到信箱點連結完成註冊（找不到信請看垃圾郵件匣）。驗證後，等管理員開通帳號就能登入。";
export const RESET_SENT = "若這個 Email 已註冊，重設密碼的連結已寄出，請到信箱查看（也請看垃圾郵件匣）。";
