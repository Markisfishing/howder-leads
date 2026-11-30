import { fireEvent, render, screen } from "@testing-library/react";

import type { CompanyRow } from "../../api/types";
import { CompanyList } from "./CompanyList";

const row = {
  company_id: 1,
  tax_id: "90000101",
  name: "範例自動化",
  website_url: null,
  status: "pending_review",
  stars: 5,
  priority: "A",
  fit_stars: "4.5",
  owner_id: null,
  owner_name: null,
  reason: "整機含控制箱與 PLC，端子台用量大",
  tags: [],
  contact_count: 0,
} as unknown as CompanyRow;

function mount(extra: Partial<Parameters<typeof CompanyList>[0]> = {}) {
  return render(
    <CompanyList rows={[row]} selected={new Set()} onToggle={() => {}} onToggleAll={() => {}} onOpen={() => {}} {...extra} />,
  );
}

describe("推薦完整清單：密度與排序", () => {
  it("test_ux_list_density_attribute：密度會標在清單上，樣式依它縮短行高", () => {
    const { container } = mount({ density: "compact" });
    expect(container.querySelector("section")).toHaveAttribute("data-density", "compact");
  });

  it("test_ux_list_default_density_comfortable：沒指定就是舒適", () => {
    const { container } = mount();
    expect(container.querySelector("section")).toHaveAttribute("data-density", "comfortable");
  });

  it("test_ux_list_sortable_headers：表頭可以點來排序，目前的排序標示 aria-pressed", () => {
    const onSort = vi.fn();
    mount({ sort: "recommended", onSort });
    expect(screen.getByRole("button", { name: "依推薦度排序" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "依公司名稱排序" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "依公司名稱排序" }));
    expect(onSort).toHaveBeenCalledWith("name");
    fireEvent.click(screen.getByRole("button", { name: "依最近更新排序" }));
    expect(onSort).toHaveBeenCalledWith("updated");
  });

  it("test_ux_list_headers_plain_without_sort_handler：沒有傳排序處理時表頭維持純文字", () => {
    mount();
    expect(screen.queryByRole("button", { name: /依.*排序/ })).not.toBeInTheDocument();
  });
});
