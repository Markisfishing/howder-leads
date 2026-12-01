import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import type { SentMail, SentRecipientList } from "../../api/types";
import { daysAgo } from "../../lib/labels";
import { readSentQuery, SentMailPage } from "./SentMailPage";

vi.mock("../../auth/AuthProvider", () => ({ useAuth: () => ({ isManager: false, isAdmin: false }) }));

const mail: SentMail = {
  message_id: 11,
  sent_at: "2026-11-20T02:00:00Z",
  sender_id: 1,
  sender_name: "業務甲",
  mail_mode: "sandbox",
  transport: null,
  to_email: "buyer@example.com",
  to_name: "測試窗口",
  subject: "測試公司 合作邀請",
  company_id: 3,
  company_name: "測試公司",
  contact_id: 9,
  unsubscribed: false,
  campaign_id: 5,
  campaign_name: "十一月批次",
  case_id: 7,
  case_no: "C-0007",
  case_status: "sent",
};
const list: SentRecipientList = {
  items: [{ ...mail, send_count: 2, first_sent_at: "2026-10-01T02:00:00Z", last_sent_at: mail.sent_at }],
  total: 1,
  messages: 2,
  page: 1,
  page_size: 30,
};

function setup(data: SentRecipientList = list, path = "/sent-mail") {
  const fn = vi.fn(async (url: string) => {
    if (url.startsWith("/api/v1/sent-mail?") || url === "/api/v1/sent-mail") return Response.json(data);
    if (url === "/api/v1/sent-mail/11/history") return Response.json([mail, { ...mail, message_id: 10, subject: "第一封" }]);
    if (url === "/api/v1/dimensions") return Response.json({ users: [] });
    return Response.json({});
  });
  vi.stubGlobal("fetch", fn);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/sent-mail" element={<SentMailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

test("l_11c 列出收件者、寄過幾封、測試信標示未寄出，並連到公司與案件", async () => {
  setup();
  expect(await screen.findByText("測試窗口")).toBeInTheDocument();
  expect(screen.getByText("buyer@example.com")).toBeInTheDocument();
  expect(screen.getByText(/^2 封・/)).toBeInTheDocument();
  expect(screen.getByText("測試・未寄出")).toBeInTheDocument();
  expect(screen.getByText("1 位收件者・2 封信")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "測試公司" })).toHaveAttribute("href", "/companies/3");
  expect(screen.getByRole("link", { name: /C-0007/ })).toHaveAttribute("href", "/cases/7");
});

test("l_11c 展開一列看每一封信", async () => {
  const fetch = setup();
  const btn = await screen.findByRole("button", { name: "每一封" });
  fireEvent.click(btn);
  expect(await screen.findByText("第一封")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith("/api/v1/sent-mail/11/history", expect.anything());
  expect(screen.getByRole("button", { name: "收合" })).toHaveAttribute("aria-expanded", "true");
});

test("l_11c 沒有資料時顯示空狀態", async () => {
  setup({ items: [], total: 0, messages: 0, page: 1, page_size: 30 });
  expect(await screen.findByText("還沒有寄出過邀請信")).toBeInTheDocument();
});

test("l_11c 篩選條件帶進 API 查詢（不含 email 以外的個資）", async () => {
  const fetch = setup(list, "/sent-mail?mode=live&from=2026-11-01");
  await screen.findByText("測試窗口");
  const url = String(fetch.mock.calls.find(([u]) => String(u).startsWith("/api/v1/sent-mail?"))?.[0]);
  expect(url).toContain("mode=live");
  expect(url).toContain("sent_from=2026-11-01");
});

test("l_11c 網址參數解析：不合法的值忽略", () => {
  const q = readSentQuery(new URLSearchParams("mode=x&sender=-1&page=0&q=abc"));
  expect(q).toMatchObject({ mode: null, sender: null, page: 1, q: "abc" });
});

test("l_11c 距今天數依台灣日期計算", () => {
  const now = new Date("2026-12-01T04:00:00Z"); // 台灣 12/1 中午
  expect(daysAgo("2026-12-01T01:00:00Z", now)).toBe("今天");
  expect(daysAgo("2026-11-30T16:30:00Z", now)).toBe("今天"); // 台灣 12/1 凌晨 00:30
  expect(daysAgo("2026-11-30T10:00:00Z", now)).toBe("昨天");
  expect(daysAgo("2026-11-21T10:00:00Z", now)).toBe("10 天前");
});
