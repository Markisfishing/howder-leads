import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";

import type { CompanyRow } from "../../api/types";
import { ReviewWorkspace } from "./ReviewWorkspace";

vi.mock("../../auth/AuthProvider", () => ({ useAuth: () => ({ user: { user_id: 1 } }) }));

const row = {
  company_id: 1,
  name: "範例自動化",
  stars: 5,
  priority: "A",
  fit_stars: "5.0",
  industry: "工業自動化",
  country: "TW",
  website_url: null,
  owner_id: null,
  owner_name: null,
  contact_count: 0,
  reason: "整機含控制箱",
  tags: [],
} as unknown as CompanyRow;

function mount(snoozedCount = 0) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <ReviewWorkspace
        rows={[row, { ...row, company_id: 2, name: "第二家" }]}
        currentIndex={0}
        onIndexChange={() => {}}
        onApprove={() => {}}
        onReject={() => {}}
        onSnooze={() => {}}
        onOpenDetails={() => {}}
        snoozedCount={snoozedCount}
      />
    </QueryClientProvider>,
  );
}

describe("審核工作台的說明文字", () => {
  it("test_ux_review_position_label：位置寫成「第 1 / 2 筆」，不要和待審總數混在一起", () => {
    mount();
    expect(screen.getByText("第 1 / 2 筆")).toBeInTheDocument();
  });

  it("test_ux_review_shortcut_hint：畫面上直接寫出快速鍵，不用去點「？」才知道", () => {
    mount();
    expect(screen.getByText(/快速鍵/)).toHaveTextContent(/A 通過/);
    expect(screen.getByText(/快速鍵/)).toHaveTextContent(/R 排除/);
    expect(screen.getByText(/快速鍵/)).toHaveTextContent(/S 稍後/);
  });

  it("test_ux_review_snooze_explained：說明「稍後」會怎麼處理", () => {
    mount();
    expect(screen.getByText(/先跳過的公司/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /稍後/ })).toHaveAttribute("title", expect.stringContaining("先跳過"));
  });

  it("test_ux_review_snoozed_count_inline：稍後的家數在位置旁邊也看得到（手機收起工作佇列時用）", () => {
    mount(3);
    expect(screen.getByText("稍後 3")).toBeInTheDocument();
  });

  it("test_ux_review_priority_grade_text：優先級寫成「A 級」", () => {
    mount();
    expect(screen.getByText("A 級")).toBeInTheDocument();
  });
});
