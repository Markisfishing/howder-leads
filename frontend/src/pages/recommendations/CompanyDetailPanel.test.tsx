import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import type { CompanyDetail, Contact } from "../../api/types";
import { CompanyDetailPanel } from "./CompanyDetailPanel";

vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => ({ user: { user_id: 1 }, isManager: false, isAdmin: false }),
}));

const contact = (over: Partial<Contact>): Contact => ({
  contact_id: 1, name: null, title: null, email: "info@a.com", source: "website", is_verified: false, unsubscribed: false, ...over,
});

const detail = (contacts: Contact[]): CompanyDetail =>
  ({
    company_id: 3, tax_id: "22061310", name: "範例自動化", website_url: null, website_verified: false, status: "pending_review",
    owner_id: null, owner_name: null, owner_locked_until: null, added_manually: false, priority: "A", stars: 5,
    likelihood: "高", is_competitor: false, industry_id: 1, industry: "工業自動化與機械設備", customer_type: null,
    reason: "整機含控制箱與 PLC", registered_products: null, model_industry_id: 1, run_id: 1, priority_label: null,
    priority_definition: null, suggested_action: null, contacts, reviews: [], activities: [], site_summary: null,
    country: "TW", url_status: "valid", source: null, fit_stars: "5.0", product_type: null, tags: [], contact_count: contacts.length,
  }) as unknown as CompanyDetail;

function mount(c: CompanyDetail, props: { showPageLink?: boolean; wide?: boolean }) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/v1/dimensions"
        ? Response.json({ industries: [], users: [], countries: [], sources: [], tags: [], priorities: [], reject_reasons: [], statuses: [] })
        : Response.json(c),
    ),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CompanyDetailPanel companyId={3} {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("公司詳情：概覽分頁桌機兩欄", () => {
  it("test_ux_company_overview_two_columns：概覽分頁分左右兩欄（左：推薦理由、基本資料；右：能不能聯絡、官網摘要）", async () => {
    const { container } = mount(detail([]), { wide: true });
    await screen.findByText("基本資料");
    const left = container.querySelector('[data-column="left"]') as HTMLElement;
    const right = container.querySelector('[data-column="right"]') as HTMLElement;
    expect(left).not.toBeNull();
    expect(right).not.toBeNull();
    expect(left).toHaveTextContent("推薦理由");
    expect(left).toHaveTextContent("基本資料");
    expect(right).toHaveTextContent("能不能聯絡");
    expect(right).toHaveTextContent("官網摘要");
  });

  it("test_ux_company_other_tabs_single_column：聯絡人、紀錄分頁維持單欄", async () => {
    const { container } = mount(detail([contact({})]), { wide: true });
    fireEvent.click(await screen.findByRole("button", { name: "聯絡人（1）" }));
    expect(container.querySelector('[data-column="left"]')).toBeNull();
  });

  it("test_ux_company_side_panel_not_columns：側欄不分欄", async () => {
    const { container } = mount(detail([]), { showPageLink: true });
    await screen.findByText("整機含控制箱與 PLC");
    expect(container.querySelector('[data-column="left"]')).toBeNull();
  });
});

describe("公司詳情：官網只出現一次", () => {
  const withSite = (): CompanyDetail => ({ ...detail([]), website_url: "https://www.example.com" }) as CompanyDetail;

  it("test_ux_company_page_site_link_once：完整頁面的「能不能聯絡」只標示有官網，連結只留在「基本資料」", async () => {
    mount(withSite(), { wide: true });
    expect(await screen.findByText("基本資料")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /example\.com/ })).toHaveLength(1);
    expect(screen.getByText("有官網")).toBeInTheDocument();
  });

  it("test_ux_company_side_panel_site_link：側欄沒有「基本資料」，官網連結照舊放在「能不能聯絡」", async () => {
    mount(withSite(), { showPageLink: true });
    expect(await screen.findByRole("link", { name: /example\.com/ })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /example\.com/ })).toHaveLength(1);
  });
});

describe("M5-03 公司詳情", () => {
  it("test_m5_03_side_panel_is_summary_only：側欄只放理由與「能不能聯絡」，缺聯絡人直接給新增按鈕，細節到完整頁面", async () => {
    mount(detail([]), { showPageLink: true });
    expect(await screen.findByText("整機含控制箱與 PLC")).toBeInTheDocument();
    expect(screen.getByText("缺聯絡人")).toBeInTheDocument();
    expect(screen.getByText("沒有官網")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "新增聯絡人" })).toBeEnabled();
    expect(screen.getByRole("link", { name: /看完整資料/ })).toHaveAttribute("href", "/companies/3");
    expect(screen.queryByText("基本資料")).not.toBeInTheDocument();
    expect(screen.queryByText("往來紀錄")).not.toBeInTheDocument();
  });

  it("test_m5_03_page_tabs：完整頁面分三個分頁，聯絡人把有姓名的排前面並標示公司信箱", async () => {
    mount(
      detail([contact({ contact_id: 1, email: "info@a.com" }), contact({ contact_id: 2, name: "王小明", email: "wang@a.com" })]),
      { wide: true },
    );
    expect(await screen.findByText("基本資料")).toBeInTheDocument();
    expect(screen.queryByText("往來紀錄")).not.toBeInTheDocument(); // 在「紀錄」分頁
    fireEvent.click(screen.getByRole("button", { name: "聯絡人（2）" }));
    const items = await screen.findAllByRole("listitem");
    expect(items[0]).toHaveTextContent("王小明");
    expect(screen.getByText("公司信箱")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "紀錄" }));
    expect(await screen.findByText("往來紀錄")).toBeInTheDocument();
  });
});
