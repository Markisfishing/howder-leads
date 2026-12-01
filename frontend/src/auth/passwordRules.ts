// 密碼規則（照 threads-analyzer）：至少 8 碼是必要條件，其餘是建議，用來算強度。
// Supabase 後台的最短密碼長度也要設成 8（docs/auth-setup.md）。

export const PASSWORD_MIN = 8;

export const PASSWORD_RULES = [
  { label: `至少 ${PASSWORD_MIN} 個字元`, test: (p: string) => p.length >= PASSWORD_MIN, required: true },
  { label: "同時有英文字母與數字", test: (p: string) => /[a-z]/i.test(p) && /\d/.test(p), required: false },
  { label: "有大寫字母或符號", test: (p: string) => /[A-Z]/.test(p) || /[^a-z0-9]/i.test(p), required: false },
  { label: "12 個字元以上更安全", test: (p: string) => p.length >= 12, required: false },
] as const;

export const STRENGTH_LABELS = ["太短", "弱", "普通", "強", "很強"] as const;

/** 0（太短）～ 4（很強） */
export function passwordScore(p: string): number {
  if (p.length < PASSWORD_MIN) return 0;
  return PASSWORD_RULES.filter((r) => r.test(p)).length;
}
