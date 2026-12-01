import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { ImportBatch, ImportBatchDetail } from "../api/types";
import { AdminImportsPage } from "./AdminImportsPage";

const batch: ImportBatch = {
  batch_id: 7,
  file_name: "sample.csv",
  source: "file",
  status: "previewed",
  model_name: null,
  run_id: null,
  rows_total: 3,
  rows_created: 2,
  rows_updated: 0,
  rows_unchanged: 0,
  rows_error: 1,
  created_at: "2026-11-18T02:00:00Z",
};

const detail: ImportBatchDetail = {
  ...batch,
  rows_skipped: 0,
  contacts: { total: 3, matched: 2, companies: 2, invalid: 0, unmatched: 1, duplicate: 0, created: null },
  countries: { TW: 3 },
  preview_limit: 500,
  action_counts: { create: 1, update: 1 },
  rows: [
    {
      row: 2,
      tax_id: "90000101",
      name: "範例自動化",
      priority: "A",
      industry_id: 1,
      likelihood: "高",
      is_competitor: false,
      website_url: null,
      fit_stars: 4.5,
      source: "expo",
      action: "create",
    },
  ],
  errors: [{ row: 4, field: "tax_id", message: "統編格式不正確" }],
  warnings: [{ row: 0, field: "備註", message: "看不懂的欄位會被忽略" }],
};

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function setup(handler: Handler) {
  const fn = vi.fn(async (url: string, init: RequestInit = {}) => handler(url, init));
  vi.stubGlobal("fetch", fn);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AdminImportsPage />
    </QueryClientProvider>,
  );
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe("名單管理頁（F-IMP-1～4）", () => {
  it("test_f_imp_1_upload_button_needs_a_file：沒選檔案時不能上傳", () => {
    setup(() => Response.json([]));
    expect(screen.getByRole("button", { name: "上傳並預覽" })).toBeDisabled();
  });

  it("test_f_imp_2_upload_shows_preview_with_counts_and_errors：上傳後顯示預覽、略過說明與錯誤列", async () => {
    const fn = setup((url, init) =>
      url === "/api/v1/imports" && init.method === "POST" ? Response.json(detail, { status: 201 }) : Response.json([]),
    );
    const file = new File(["tax_id,name"], "sample.csv", { type: "text/csv" });
    fireEvent.change(screen.getByLabelText(/檔案/), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "上傳並預覽" }));

    expect(await screen.findByRole("region", { name: "匯入預覽" })).toBeInTheDocument();
    expect(screen.getByText("範例自動化")).toBeInTheDocument();
    expect(screen.getByText("統編格式不正確")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("匯入時會略過");
    expect(screen.getByText(/看不懂的欄位會被忽略/)).toBeInTheDocument();
    expect(screen.getByLabelText("聯絡人統計")).toHaveTextContent("可匯入 2 位（2 家）");
    expect(screen.getByText(/台灣 3 列/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "略過錯誤列，匯入 2 筆" })).toBeEnabled();
    const upload = fn.mock.calls.find(([u, init]) => u === "/api/v1/imports" && init?.method === "POST");
    expect(upload).toBeDefined();
  });

  it("test_f_imp_3_commit_posts_and_shows_notice：確認匯入會呼叫 commit，並顯示匯入批次編號", async () => {
    const fn = setup((url, init) => {
      if (url === "/api/v1/imports" && init.method === "POST") return Response.json(detail, { status: 201 });
      if (url === "/api/v1/imports/7/commit")
        return Response.json({ ...detail, status: "committed", run_id: 12, rows_created: 2, rows_updated: 0 });
      return Response.json([]);
    });
    fireEvent.change(screen.getByLabelText(/檔案/), {
      target: { files: [new File(["x"], "sample.csv", { type: "text/csv" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "上傳並預覽" }));
    fireEvent.click(await screen.findByRole("button", { name: /略過錯誤列/ }));

    await waitFor(() => expect(screen.getByText(/已匯入：新增/)).toBeInTheDocument());
    expect(fn.mock.calls.some(([u, init]) => u === "/api/v1/imports/7/commit" && init?.method === "POST")).toBe(true);
    expect(screen.queryByRole("region", { name: "匯入預覽" })).not.toBeInTheDocument();
  });

  it("test_f_imp_3_commit_error_shown_in_preview：確認匯入失敗時，錯誤顯示在預覽卡片裡（不是頁面最下方）", async () => {
    setup((url, init) => {
      if (url === "/api/v1/imports" && init.method === "POST") return Response.json(detail, { status: 201 });
      if (url === "/api/v1/imports/7/commit")
        return new Response("timeout", { status: 504, headers: { "x-vercel-error": "FUNCTION_INVOCATION_TIMEOUT" } });
      return Response.json([]);
    });
    fireEvent.change(screen.getByLabelText(/檔案/), {
      target: { files: [new File(["x"], "sample.csv", { type: "text/csv" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "上傳並預覽" }));
    fireEvent.click(await screen.findByRole("button", { name: /略過錯誤列/ }));

    const region = await screen.findByRole("region", { name: "匯入預覽" });
    await waitFor(() => expect(within(region).getByText(/伺服器處理太久/)).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /略過錯誤列/ })).toBeEnabled(); // 失敗後可以再按
  });

  it("test_f_imp_3_all_rows_invalid_cannot_commit：全部列都有錯時不能確認匯入", async () => {
    setup((url, init) =>
      url === "/api/v1/imports" && init.method === "POST"
        ? Response.json({ ...detail, rows_created: 0, rows: [], contacts: null }, { status: 201 })
        : Response.json([]),
    );
    fireEvent.change(screen.getByLabelText(/檔案/), {
      target: { files: [new File(["x"], "bad.csv", { type: "text/csv" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "上傳並預覽" }));
    expect(await screen.findByRole("button", { name: /匯入 0 筆/ })).toBeDisabled();
  });

  it("test_f_imp_4_cancel_posts：取消匯入會呼叫 cancel", async () => {
    const fn = setup((url, init) => {
      if (url === "/api/v1/imports" && init.method === "POST") return Response.json(detail, { status: 201 });
      if (url === "/api/v1/imports/7/cancel") return Response.json({ ...detail, status: "cancelled" });
      return Response.json([]);
    });
    fireEvent.change(screen.getByLabelText(/檔案/), {
      target: { files: [new File(["x"], "sample.csv", { type: "text/csv" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "上傳並預覽" }));
    fireEvent.click(await screen.findByRole("button", { name: "取消" }));
    expect(await screen.findByText("已取消匯入")).toBeInTheDocument();
    expect(fn.mock.calls.some(([u]) => u === "/api/v1/imports/7/cancel")).toBe(true);
  });

  it("test_f_imp_5_continue_jumps_to_preview：匯入紀錄按「繼續」會回到預覽，確認按鈕在清單上方", async () => {
    setup((url) => {
      if (url === "/api/v1/imports/7") return Response.json(detail);
      return Response.json([batch]);
    });
    fireEvent.click(screen.getByRole("button", { name: "匯入紀錄" }));
    fireEvent.click(await screen.findByRole("button", { name: "繼續" }));

    const region = await screen.findByRole("region", { name: "匯入預覽" });
    const commit = screen.getByRole("button", { name: /略過錯誤列/ });
    const table = region.querySelector("table")!;
    expect(commit.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("test_f_imp_5_filter_by_action：篩選會向後端查該動作的列", async () => {
    const fn = setup((url, init) => {
      if (url === "/api/v1/imports" && init.method === "POST") return Response.json(detail, { status: 201 });
      if (url.startsWith("/api/v1/imports/7?action=update"))
        return Response.json({ ...detail, rows: [{ ...detail.rows[0], name: "只看更新公司", action: "update" }] });
      return Response.json([]);
    });
    fireEvent.change(screen.getByLabelText(/檔案/), {
      target: { files: [new File(["x"], "sample.csv", { type: "text/csv" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: "上傳並預覽" }));
    fireEvent.click(await screen.findByRole("button", { name: "更新（1）" }));
    expect(await screen.findByText("只看更新公司")).toBeInTheDocument();
    expect(fn.mock.calls.some(([u]) => String(u).includes("action=update"))).toBe(true);
  });

  it("test_f_imp_5_discard_pending：可以放棄未處理的預覽批次", async () => {
    const fn = setup((url, init) => {
      if (url === "/api/v1/imports/7/cancel" && init.method === "POST") return Response.json({ ...detail, status: "cancelled" });
      return Response.json([batch]);
    });
    fireEvent.click(screen.getByRole("button", { name: "匯入紀錄" }));
    fireEvent.click(await screen.findByRole("button", { name: "放棄" }));
    await waitFor(() => expect(fn.mock.calls.some(([u]) => u === "/api/v1/imports/7/cancel")).toBe(true));
  });

  it("test_f_imp_6_history_states：匯入紀錄的空資料、錯誤與正常三種狀態", async () => {
    setup(() => Response.json([]));
    fireEvent.click(screen.getByRole("button", { name: "匯入紀錄" }));
    expect(await screen.findByText("還沒有匯入紀錄")).toBeInTheDocument();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";

    setup(() => Response.json({ error: { code: "INTERNAL", message: "壞了" } }, { status: 500 }));
    fireEvent.click(screen.getByRole("button", { name: "匯入紀錄" }));
    expect(await screen.findByRole("button", { name: /重試|重新/ })).toBeInTheDocument();
    vi.unstubAllGlobals();
    document.body.innerHTML = "";

    setup(() => Response.json([{ ...batch, status: "committed", run_id: 12 }]));
    fireEvent.click(screen.getByRole("button", { name: "匯入紀錄" }));
    expect(await screen.findByText("sample.csv")).toBeInTheDocument();
    expect(screen.getByText("已匯入")).toBeInTheDocument();
    expect(screen.getByText("#12")).toBeInTheDocument();
  });
  describe("F-IMP-7 撤銷匯入（刪除一律二次確認）", () => {
    const committed = { ...batch, status: "committed" as const, run_id: 12 };
    const revertPreview = {
      batch_id: 7,
      status: "committed",
      companies_removed: 3,
      companies_kept: 1,
      kept: [{ company_id: 9, name: "保留公司", tax_id: "90000102", reasons: ["CLAIMED", "HAS_DRAFT"] }],
      ratings_restored: 1,
      contacts_removed: 2,
      updated_not_restored: 1,
      confirm_word: "撤銷",
    };

    function openRevert() {
      const fn = setup((url, init) => {
        if (url === "/api/v1/imports/7/revert-preview") return Response.json(revertPreview);
        if (url === "/api/v1/imports/7/revert" && init.method === "POST")
          return Response.json({ ...revertPreview, status: "reverted" });
        return Response.json([committed]);
      });
      fireEvent.click(screen.getByRole("button", { name: "匯入紀錄" }));
      return fn;
    }

    it("test_f_imp_7_preview_shows_impact：按撤銷先看影響範圍，還沒輸入確認字不能按", async () => {
      const fn = openRevert();
      fireEvent.click(await screen.findByRole("button", { name: "撤銷" }));
      const dialog = await screen.findByRole("dialog", { name: "撤銷這次匯入" });
      expect(await within(dialog).findByText("3 家")).toBeInTheDocument();
      expect(within(dialog).getByText("保留公司（90000102）")).toBeInTheDocument();
      expect(within(dialog).getByText("已有業務認領、有邀請信草稿")).toBeInTheDocument();
      expect(within(dialog).getByText(/名稱、官網等欄位沒有保存舊值/)).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "撤銷匯入" })).toBeDisabled();
      expect(fn.mock.calls.some(([u]) => u === "/api/v1/imports/7/revert")).toBe(false);
    });

    it("test_f_imp_7_needs_exact_word_then_posts：確認字打錯不能按，打對才送出並帶確認字", async () => {
      const fn = openRevert();
      fireEvent.click(await screen.findByRole("button", { name: "撤銷" }));
      const dialog = await screen.findByRole("dialog", { name: "撤銷這次匯入" });
      const input = await within(dialog).findByLabelText("請輸入「撤銷」確認");
      const go = within(dialog).getByRole("button", { name: "撤銷匯入" });
      fireEvent.change(input, { target: { value: "刪除" } });
      expect(go).toBeDisabled();
      fireEvent.change(input, { target: { value: "撤銷" } });
      expect(go).toBeEnabled();
      fireEvent.click(go);
      await waitFor(() =>
        expect(fn).toHaveBeenCalledWith(
          "/api/v1/imports/7/revert",
          expect.objectContaining({ method: "POST", body: JSON.stringify({ confirm: "撤銷" }) }),
        ),
      );
      expect(await screen.findByText(/已撤銷：刪除 3 家公司/)).toBeInTheDocument();
    });

    it("test_f_imp_7_only_committed_batches：預覽中的批次沒有撤銷按鈕，已撤銷顯示標籤", async () => {
      setup(() => Response.json([batch, { ...committed, batch_id: 8, status: "reverted" }]));
      fireEvent.click(screen.getByRole("button", { name: "匯入紀錄" }));
      expect(await screen.findByText("已撤銷")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "撤銷" })).not.toBeInTheDocument();
    });
  });
});
