import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import type { Overview } from "../../api/types";
import { formatRate, OverviewPage, readOverviewQuery, REMINDER_LINKS } from "./OverviewPage";

vi.mock("../../auth/AuthProvider", () => ({ useAuth: () => ({ isManager: true, isAdmin: false }) }));

const data: Overview = {
  scope_owner_id: null,
  kpis: {
    companies: 120,
    high_priority: 30,
    pending_review: 7,
    sent: 16,
    replied: 4,
    reply_rate: "0.2500",
    won: 1,
    won_amount_twd: "50000",
  },
  funnel: [
    { key: "list", label: "名單", count: 120, rate: null },
    { key: "approved", label: "審核通過", count: 60, rate: "0.5000" },
    { key: "sent", label: "已寄信", count: 16, rate: "0.2667" },
    { key: "replied", label: "回覆", count: 4, rate: "0.2500" },
    { key: "won", label: "成交", count: 1, rate: "0.2500" },
  ],
  by_source: [
    { source: "expo", sent: 12, replied: 4, reply_rate: "0.3333", insufficient: false },
    { source: "b2b", sent: 3, replied: 0, reply_rate: null, insufficient: true },
  ],
  reminders: [
    { kind: "overdue_report", label: "逾期未回報", count: 2 },
    { kind: "pending_review", label: "新名單待審核", count: 5 },
  ],
};

function setup(path = "/overview", overview: Overview = data) {
  const fn = vi.fn(async (url: string) => {
    if (url.startsWith("/api/v1/metrics/overview")) return Response.json(overview);
    if (url === "/api/v1/dimensions")
      return Response.json({ industries: [{ industry_id: 3, name: "配電盤與電機控制", is_prospect: true }], users: [] });
    return Response.json({});
  });
  vi.stubGlobal("fetch", fn);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <OverviewPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("M3-12b 總覽純函式", () => {
  it("test_f_dash_1_query_from_url：網址參數轉成篩選，不合法的值忽略", () => {
    expect(readOverviewQuery(new URLSearchParams("from=2026-11-01&industry=3&owner=x&product=盤"))).toEqual({
      from: "2026-11-01",
      to: null,
      industry: 3,
      product_type: "盤",
      owner: null,
    });
    expect(readOverviewQuery(new URLSearchParams("from=11/01")).from).toBeNull();
  });

  it("test_f_dash_3_rate_format：比例轉百分比，樣本不足顯示 —", () => {
    expect(formatRate("0.2667")).toBe("26.7%");
    expect(formatRate(null)).toBe("—");
  });
});

describe("M3-12b 總覽頁", () => {
  it("test_f_dash_1_kpis_and_funnel：顯示 KPI 與漏斗留存率（不在前端重算）", async () => {
    const fn = setup("/overview?from=2026-11-01");
    expect(await screen.findByText("已寄出")).toBeInTheDocument();
    expect(screen.getByText("25.0%")).toBeInTheDocument();
    expect(screen.getByText("· 50.0%")).toBeInTheDocument();
    expect(screen.queryByText(/資料庫總數 39,000/)).not.toBeInTheDocument();
    expect(String(fn.mock.calls[0]?.[0])).toContain("from=2026-11-01");
  });

  it("test_f_dash_1_empty_funnel：漏斗後段都是 0 時顯示「尚無資料」，不顯示 0.0%", async () => {
    setup("/overview", {
      ...data,
      funnel: data.funnel.map((f, i) => (i === 0 ? f : { ...f, count: 0, rate: "0.0000" })),
    });
    expect(await screen.findByText("名單")).toBeInTheDocument();
    expect(screen.getAllByText("尚無資料")).toHaveLength(4);
    expect(screen.queryByText(/0\.0%/)).not.toBeInTheDocument();
  });

  it("test_ux_overview_reply_rate_explains_dash：回覆率是 — 時要說明是樣本不足，不是壞掉", async () => {
    setup("/overview", { ...data, kpis: { ...data.kpis, sent: 3, replied: 1, reply_rate: null } });
    expect(await screen.findByText(/樣本不足，暫不計算/)).toBeInTheDocument();
  });

  it("test_ux_overview_first_use_guide：還沒寄過信時顯示「怎麼開始」四步驟，寄過之後不再顯示", async () => {
    setup("/overview", { ...data, kpis: { ...data.kpis, sent: 0, replied: 0, reply_rate: null } });
    const guide = await screen.findByRole("region", { name: "怎麼開始" });
    expect(within(guide).getAllByRole("listitem")).toHaveLength(4);
    expect(within(guide).getByRole("link", { name: /今日審核/ })).toHaveAttribute("href", "/recommendations");
    expect(within(guide).getByRole("link", { name: /建立邀請信批次/ })).toHaveAttribute("href", "/campaigns/new");
  });

  it("test_ux_overview_guide_hidden_after_first_send：已經寄過信就不顯示新手引導", async () => {
    setup();
    await screen.findByText("已寄出");
    expect(screen.queryByRole("region", { name: "怎麼開始" })).not.toBeInTheDocument();
  });

  it("test_ux_overview_pool_not_counted_as_my_todo：名單池待審不算「今天需要處理」的件數，另列在下面", async () => {
    setup();
    expect(await screen.findByText("2 件")).toBeInTheDocument(); // 只算逾期未回報 2 件，不含名單池待審 5 家
    expect(screen.getByRole("link", { name: /名單池.*新名單待審核/ })).toBeInTheDocument();
  });

  it("test_ux_overview_won_amount_featured_only_with_amount：成交金額是 0 時不強調（粉紅色像警示）", async () => {
    setup("/overview", { ...data, kpis: { ...data.kpis, won_amount_twd: "0" } });
    expect((await screen.findByRole("link", { name: /成交金額/ })).className).not.toMatch(/featuredKpi/);
  });

  it("test_ux_overview_won_amount_featured_when_positive：有成交金額時才強調", async () => {
    setup();
    expect((await screen.findByRole("link", { name: /成交金額/ })).className).toMatch(/featuredKpi/);
  });

  it("test_ux_overview_inventory_explains_when_all_pending：公司都還沒審核時，待審核卡片說明「全部都還沒審核」", async () => {
    setup("/overview", { ...data, kpis: { ...data.kpis, companies: 120, pending_review: 120 } });
    expect(await screen.findByText("全部都還沒審核")).toBeInTheDocument();
  });

  it("test_f_dash_3_insufficient_sample_tag：寄出少於 10 封標「樣本不足」", async () => {
    setup();
    const row = (await screen.findByText("B2B 平台")).closest("tr") as HTMLElement;
    expect(within(row).getByText("樣本不足")).toBeInTheDocument();
  });

  it("test_f_dash_4_reminders_link_to_lists：待辦件數可以點進對應清單", async () => {
    setup();
    const link = await screen.findByRole("link", { name: /新名單待審核/ });
    expect(link).toHaveAttribute("href", REMINDER_LINKS.pending_review);
    expect(screen.getByRole("link", { name: /逾期未回報/ })).toHaveAttribute("href", REMINDER_LINKS.overdue_report);
  });

  it("首頁連結帶著篩選：推薦清單帶產業與產品，案件看全部並帶日期", async () => {
    setup("/overview?from=2026-11-01&to=2026-11-29&industry=3&product=盤");
    const total = await screen.findByRole("link", { name: /公司總數/ });
    expect(total).toHaveAttribute("href", "/recommendations?view=list&industry=3&product=%E7%9B%A4");
    expect(screen.getByRole("link", { name: /高優先名單/ })).toHaveAttribute(
      "href",
      "/recommendations?view=list&stars=5&industry=3&product=%E7%9B%A4",
    );
    // 名單概況的待審核用跟著篩選的數字，不是今日待辦
    expect(screen.getByRole("link", { name: /待審核\s*7/ })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^成交/ })[0]).toHaveAttribute(
      "href",
      "/cases?queue=all&status=won&from=2026-11-01&to=2026-11-29",
    );
  });

  it("篩選標籤按 × 會移除那個篩選", async () => {
    setup("/overview?from=2026-11-01&to=2026-11-29&industry=3");
    fireEvent.click(await screen.findByRole("button", { name: "移除篩選：配電盤與電機控制" }));
    expect(screen.queryByRole("button", { name: /移除篩選/ })).not.toBeInTheDocument();
  });

  it("選自訂範圍會打開篩選，看得到日期欄位；副標顯示實際日期", async () => {
    setup("/overview?from=2026-11-01&to=2026-11-29");
    fireEvent.change(await screen.findByLabelText("日期區間"), { target: { value: "custom" } });
    expect(await screen.findByText("寄出日起")).toBeInTheDocument();
    expect(screen.getByText(/11\/1–11\/29/)).toBeInTheDocument();
  });
});
