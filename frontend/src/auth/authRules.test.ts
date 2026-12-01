import { loginErrorMessage, resetErrorMessage, signupErrorMessage, updatePasswordErrorMessage } from "./authErrors";
import { passwordScore } from "./passwordRules";

describe("ADR 0011 密碼規則與 Supabase 錯誤訊息", () => {
  it("test_f_auth_1_password_score：未滿 8 碼一律太短，其餘依符合的規則數計分", () => {
    expect(passwordScore("Ab1!")).toBe(0);
    expect(passwordScore("abcdefgh")).toBe(1);
    expect(passwordScore("abcdefg1")).toBe(2);
    expect(passwordScore("Abcdefg1")).toBe(3);
    expect(passwordScore("Abcdefg1xyz!")).toBe(4);
  });

  it("test_f_auth_2_login_error_does_not_leak_account：帳號不存在和密碼錯誤是同一句話", () => {
    expect(loginErrorMessage({ code: "invalid_credentials" })).toBe("Email 或密碼錯誤");
    expect(loginErrorMessage({ message: "Invalid login credentials" })).toBe("Email 或密碼錯誤");
    expect(loginErrorMessage({ code: "email_not_confirmed" })).toContain("驗證連結");
    expect(loginErrorMessage({ code: "over_request_rate_limit" })).toContain("稍後再試");
    expect(loginErrorMessage({ code: "unexpected_failure" })).toBe("登入失敗，請稍後再試");
  });

  it("test_f_auth_1_signup_errors：不回「已註冊」之類會洩漏帳號的訊息", () => {
    expect(signupErrorMessage({ code: "weak_password" })).toContain("強度不足");
    expect(signupErrorMessage({ code: "user_already_exists" })).toBe("註冊失敗，請稍後再試");
    expect(signupErrorMessage({ code: "over_email_send_rate_limit" })).toContain("太頻繁");
  });

  it("test_f_auth_3_reset_errors：重設密碼的錯誤", () => {
    expect(resetErrorMessage({ code: "over_email_send_rate_limit" })).toContain("太頻繁");
    expect(updatePasswordErrorMessage({ code: "same_password" })).toContain("不能和舊密碼一樣");
    expect(updatePasswordErrorMessage({ status: 401 })).toContain("已失效");
  });
});
