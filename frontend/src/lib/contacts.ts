import type { Contact } from "../api/types";

/** 公司通用信箱（info@、sales@…）：寄得到，但不是找到特定的人 */
const GENERIC_LOCAL_PARTS = new Set([
  "info", "sales", "service", "contact", "careers", "hr", "admin", "support", "webmaster", "mail", "office",
  "enquiries", "enquiry", "hello", "marketing", "contactus", "customerservice",
]);

export function isGenericMailbox(email: string): boolean {
  const local = email.split("@")[0]?.toLowerCase() ?? "";
  return GENERIC_LOCAL_PARTS.has(local);
}

/** 排序：沒退訂的在前；有姓名、非通用信箱的優先當收件人 */
export function sortContacts(contacts: Contact[]): Contact[] {
  const rank = (c: Contact) => (c.unsubscribed ? 3 : c.name ? 0 : isGenericMailbox(c.email) ? 2 : 1);
  return [...contacts].sort((a, b) => rank(a) - rank(b));
}

/** 能寄信的聯絡人：沒退訂 */
export const usableContacts = (contacts: Contact[]): Contact[] => contacts.filter((c) => !c.unsubscribed);
