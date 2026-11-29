import type { Contact } from "../api/types";
import { isGenericMailbox, sortContacts, usableContacts } from "./contacts";

const c = (email: string, over: Partial<Contact> = {}): Contact => ({
  contact_id: 1, name: null, title: null, email, source: "website", is_verified: false, unsubscribed: false, ...over,
});

describe("聯絡人整理", () => {
  it("通用信箱：info@、sales@ 算，個人信箱不算", () => {
    expect(isGenericMailbox("Info@abc.com")).toBe(true);
    expect(isGenericMailbox("tonykuo@abc.com")).toBe(false);
  });

  it("排序：有姓名 → 個人信箱 → 通用信箱 → 已退訂", () => {
    const sorted = sortContacts([
      c("info@a.com"),
      c("old@a.com", { unsubscribed: true }),
      c("tony@a.com"),
      c("boss@a.com", { name: "王老闆" }),
    ]);
    expect(sorted.map((x) => x.email)).toEqual(["boss@a.com", "tony@a.com", "info@a.com", "old@a.com"]);
  });

  it("能寄信的聯絡人不含已退訂", () => {
    expect(usableContacts([c("a@a.com"), c("b@a.com", { unsubscribed: true })])).toHaveLength(1);
  });
});
