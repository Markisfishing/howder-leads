import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { RecommendationsPage } from "../RecommendationsPage";

let manager = false;
vi.mock("../../auth/AuthProvider", () => ({
  useAuth: () => ({ isManager: manager, isAdmin: manager, user: { user_id: 1 } }),
}));

function setup(total = 5) {
  const fn = vi.fn(async (url: string, _init?: RequestInit) => {
    if (url.startsWith("/api/v1/companies/claim-batch")) return Response.json({ claimed: 20, mine_pending: 20 });
    if (url.startsWith("/api/v1/companies/assign-batch")) return Response.json({ assigned: 4, per_user: { "5": 2, "6": 2 } });
    if (url.startsWith("/api/v1/companies")) return Response.json({ items: [], total, page: 1, page_size: 200 });
    if (url === "/api/v1/dimensions")
      return Response.json({
        industries: [],
        users: [
          { user_id: 5, display_name: "小明", role: "sales" },
          { user_id: 6, display_name: "小華", role: "sales" },
          { user_id: 9, display_name: "主管", role: "manager" },
        ],
        countries: [],
        sources: [],
        tags: [],
      });
    return Response.json({});
  });
  vi.stubGlobal("fetch", fn);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <RecommendationsPage initialView="review" />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return fn;
}

const listUrls = (fn: ReturnType<typeof setup>) =>
  fn.mock.calls.map(([u]) => String(u)).filter((u) => u.startsWith("/api/v1/companies?"));

afterEach(() => {
  vi.unstubAllGlobals();
  manager = false;
});

describe("M5-02 審核佇列分級與分配", () => {
  it("test_m5_02_review_queue_params：審核佇列只要 A/B/C、有聯絡人優先、業務看自己加未指派、預設台灣", async () => {
    const fn = setup();
    await waitFor(() => expect(listUrls(fn).length).toBeGreaterThan(0));
    const url = listUrls(fn)[0] ?? "";
    expect(url).toContain("priority=A&priority=B&priority=C");
    expect(url).toContain("sort=review");
    expect(url).toContain("owner=me_or_none");
    expect(url).toContain("region=tw");
    expect(url).toContain("status=pending_review");
  });

  it("test_m5_02_region_tabs：切到「國外」會改用 region=foreign 重新查詢", async () => {
    const fn = setup();
    fireEvent.click(await screen.findByRole("button", { name: "國外" }));
    await waitFor(() => expect(listUrls(fn).some((u) => u.includes("region=foreign"))).toBe(true));
  });

  it("test_m5_02_claim_batch：「再取 20 家來審核」呼叫 claim-batch 並顯示結果", async () => {
    const fn = setup();
    fireEvent.click(await screen.findByRole("button", { name: "再取 20 家來審核" }));
    expect(await screen.findByText(/已取得 20 家，手上共 20 家待審/)).toBeInTheDocument();
    const call = fn.mock.calls.find(([u]) => String(u).startsWith("/api/v1/companies/claim-batch"));
    expect(String(call?.[0])).toContain("count=20");
    expect(call?.[1]?.method).toBe("POST");
  });

  it("test_ux_claim_disabled_when_pool_empty：名單池 0 家時「再取 20 家」停用並說明原因", async () => {
    setup(0);
    const button = await screen.findByRole("button", { name: "再取 20 家來審核" });
    await waitFor(() => expect(button).toBeDisabled());
    expect(screen.getByText("名單池已空，請管理員匯入新名單")).toBeInTheDocument();
  });

  it("test_m5_02_assign_dialog_manager_only：業務看不到批次分配", async () => {
    setup();
    await screen.findByRole("button", { name: "再取 20 家來審核" });
    expect(screen.queryByRole("button", { name: "批次分配" })).not.toBeInTheDocument();
  });

  it("test_m5_02_assign_batch：主管勾選業務後分配，送出 user_ids 與數量", async () => {
    manager = true;
    const fn = setup();
    fireEvent.click(await screen.findByRole("button", { name: "批次分配" }));
    fireEvent.click(await screen.findByLabelText("小明"));
    fireEvent.click(screen.getByLabelText("小華"));
    expect(screen.queryByLabelText("主管")).not.toBeInTheDocument(); // 只列業務
    fireEvent.click(screen.getByRole("button", { name: "分配 200 家" }));
    expect(await screen.findByText(/已分配 4 家給 2 位業務/)).toBeInTheDocument();
    const call = fn.mock.calls.find(([u]) => String(u).startsWith("/api/v1/companies/assign-batch"));
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({ user_ids: [5, 6], count: 200 });
  });
});
