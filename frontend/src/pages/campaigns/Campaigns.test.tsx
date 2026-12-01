import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import type { Campaign, Candidate, Draft } from "../../api/types";
import { draftErrorText, sentBefore } from "../../lib/labels";
import { CampaignNewPage } from "./CampaignNewPage";
import { CampaignReviewPage, nextToReview } from "./CampaignReviewPage";
import { CampaignsPage, needsAction, progressText } from "./CampaignsPage";
import { MailConnectionBanner } from "./MailConnectionBanner";

const me = { user_id: 1, display_name: "業務甲", role: "sales" as const, email: "sales1@example.com" };
vi.mock("../../auth/AuthProvider", () => ({ useAuth: () => ({ user: me, isAdmin: false }) }));

const progress = {
  total: 2,
  generating: 0,
  pending_review: 2,
  approved: 0,
  scheduled: 0,
  sent: 0,
  failed: 0,
  discarded: 0,
};
const campaign: Campaign = {
  campaign_id: 5,
  name: "測試批次",
  status: "reviewing",
  gen_mode: "template_only",
  template_id: 1,
  template_name: "邀請信",
  template_version: 1,
  owner_id: 1,
  owner_name: "業務甲",
  scheduled_at: null,
  created_at: "2026-11-18T00:00:00Z",
  progress,
};
const draft = (id: number, status: Draft["status"] = "pending_review"): Draft => ({
  draft_id: id,
  campaign_id: 5,
  company_id: id,
  company_name: `公司${id}`,
  contact_id: id,
  contact_name: null,
  contact_email: `buyer${id}@example.com`,
  subject: `主旨${id}`,
  body_text: `內文${id}`,
  status,
  edit_ratio: null,
  scheduled_at: null,
  send_attempts: 0,
  last_error: null,
  approved_at: null,
});

type Handler = (url: string, init: RequestInit) => unknown;
function mockFetch(handler: Handler) {
  const fn = vi.fn(async (url: string, init: RequestInit = {}) => {
    const out = handler(url, init);
    return out instanceof Response ? out : Response.json(out ?? {});
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}
const calls = (fn: ReturnType<typeof mockFetch>, method: string, url: string) =>
  fn.mock.calls.filter(([u, init]) => u === url && init?.method === method);

function renderAt(path: string, element: React.ReactNode, route: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={route} element={element} />
          <Route path="/campaigns/:id" element={<p>到了批次頁</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const sandbox = { mail_mode: "sandbox", status: "not_required", connected_at: null, scopes: [], resumed: 0 };
const reasons = { UNSUBSCRIBED: "聯絡人已退訂", LOCKED_BY_OTHER: "由其他業務負責" };

afterEach(() => vi.unstubAllGlobals());

describe("M2 邀請信純函式", () => {
  it("test_m2_03e_progress_text：只顯示不是 0 的項目", () => {
    expect(progressText({ ...progress, total: 3, pending_review: 1, sent: 2 })).toBe("共 3 封：待審核 1、已寄出 2");
  });

  it("test_m2_16_ready_is_todo：待寄出的批次也算我的待辦，已排程的不算", () => {
    const done = { ...progress, pending_review: 0, failed: 0, approved: 2 };
    expect(needsAction({ ...campaign, status: "ready", progress: done })).toBe(true);
    expect(needsAction({ ...campaign, status: "scheduled", progress: done })).toBe(false);
    expect(needsAction({ ...campaign, status: "reviewing", progress: { ...done, pending_review: 1 } })).toBe(true);
  });

  it("test_m2_05b_next_to_review：跳到下一封待審核或失敗的，最後回頭找", () => {
    const list = [draft(1, "approved"), draft(2), draft(3, "sent"), draft(4, "failed")];
    expect(nextToReview(list, 2)).toBe(4);
    expect(nextToReview(list, 4)).toBe(2);
    expect(nextToReview([draft(1, "approved")], 1)).toBeNull();
  });

  it("test_m2_07e_draft_error_text：防呆代碼翻成中文", () => {
    expect(draftErrorText("GUARD:UNSUBSCRIBED,LOCKED_BY_OTHER", reasons)).toBe(
      "寄出前檢查沒過：聯絡人已退訂、由其他業務負責",
    );
    expect(draftErrorText("MAIL_AUTH_REQUIRED")).toBe("Outlook 連結已失效，請重新連結");
    expect(draftErrorText(null)).toBeNull();
  });
});

describe("邀請信列表預設檢視", () => {
  const done: Campaign = { ...campaign, campaign_id: 8, name: "已寄完的批次", status: "done", progress: { ...progress, pending_review: 0, sent: 2 } };

  function mountList(items: Campaign[]) {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(items)));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CampaignsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  afterEach(() => vi.unstubAllGlobals());

  it("test_ux_campaigns_default_all_when_nothing_to_do：沒有待辦時預設看「全部」，新使用者不會一進來就看到空白", async () => {
    mountList([done]);
    expect(await screen.findByText("已寄完的批次")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /全部/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("test_ux_campaigns_empty_search_has_clear_button：搜尋不到時給「清除搜尋」按鈕", async () => {
    mountList([done]);
    fireEvent.change(await screen.findByRole("searchbox", { name: /搜尋批次/ }), { target: { value: "zzz" } });
    fireEvent.click(await screen.findByRole("button", { name: "清除搜尋" }));
    expect(await screen.findByText("已寄完的批次")).toBeInTheDocument();
  });

  it("test_ux_campaigns_default_todo_when_there_is_work：有待辦時仍預設「我的待辦」", async () => {
    mountList([campaign, done]);
    expect(await screen.findByText("測試批次")).toBeInTheDocument();
    expect(screen.queryByText("已寄完的批次")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /我的待辦/ })).toHaveAttribute("aria-pressed", "true");
  });
});

describe("建立批次的說明與引導", () => {
  function mountNew(candidates: Candidate[]) {
    mockFetch((url) => {
      if (url === "/api/v1/campaigns/candidates") return candidates;
      if (url === "/api/v1/dimensions") return { industries: [], priorities: [] };
      if (url === "/api/v1/templates") return [{ template_id: 1, name: "邀請信", version: 2, body_text: "{{ai_paragraph}}{{unsubscribe}}", subject: "s", is_active: true }];
      if (url === "/api/v1/campaigns/exclusion-reasons") return reasons;
      return {};
    });
    renderAt("/campaigns/new", <CampaignNewPage />, "/campaigns/new");
  }
  afterEach(() => vi.unstubAllGlobals());

  it("test_ux_new_only_template_ai：不再有生成方式選項，固定模板 + AI 段落並提醒核對事實", async () => {
    mountNew([]);
    expect(await screen.findByText(/請核對事實後再核准/)).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("test_ux_new_empty_state_links_to_review：沒有可寄的公司時，給「前往今日審核」連結", async () => {
    mountNew([]);
    expect(await screen.findByRole("link", { name: "前往今日審核" })).toHaveAttribute("href", "/recommendations");
  });

  it("test_ux_new_disabled_reason：按鈕不能按時，旁邊說明原因", async () => {
    mountNew([]);
    expect(await screen.findByText("請先勾選要寄的公司")).toBeInTheDocument();
  });
});

describe("M2-03d 建立批次", () => {
  const ok: Candidate = {
    company_id: 10,
    name: "可寄公司",
    stars: 5,
    priority: "A",
    industry: "電子",
    owner_name: "業務甲",
    contacts: [{ contact_id: 100, name: null, email: "a@example.com", unsubscribed: false }],
    default_contact_id: 100,
    reasons: [],
  };
  const blocked: Candidate = { ...ok, company_id: 11, name: "退訂公司", reasons: ["UNSUBSCRIBED"] };

  it("test_f_mail_1_create_campaign_with_selected_targets：勾選對象後建立，被排除的顯示原因", async () => {
    const fn = mockFetch((url, init) => {
      if (url === "/api/v1/campaigns/candidates") return [ok, blocked];
      if (url === "/api/v1/dimensions") return { industries: [], priorities: [] };
      if (url === "/api/v1/templates") return [{ template_id: 1, name: "邀請信", version: 2, body_text: "{{ai_paragraph}}{{unsubscribe}}", subject: "s", is_active: true }];
      if (url === "/api/v1/campaigns/exclusion-reasons") return reasons;
      if (url === "/api/v1/campaigns" && init.method === "POST")
        return Response.json({ campaign, job_id: 1, excluded: [] }, { status: 201 });
      return {};
    });
    renderAt("/campaigns/new", <CampaignNewPage />, "/campaigns/new");

    expect(await screen.findByText("原因：聯絡人已退訂")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "退訂公司（不能選）" })).toBeDisabled();

    const submit = screen.getByRole("button", { name: "產生 0 封草稿" });
    expect(submit).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /可寄公司/ }));
    await screen.findByRole("option", { name: /邀請信（第 2 版）/ });
    // 收件者要自己填；公司聯絡人只列在旁邊參考
    expect(screen.getByRole("button", { name: "a@example.com" })).toBeInTheDocument();
    expect(screen.getByText("匯入資料中的聯絡資訊")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "產生 1 封草稿" })).toBeDisabled();
    fireEvent.change(screen.getByPlaceholderText("自己填寫收件者 Email"), { target: { value: "buyer@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "產生 1 封草稿" }));

    expect(await screen.findByText("到了批次頁")).toBeInTheDocument();
    const body = JSON.parse(String(calls(fn, "POST", "/api/v1/campaigns")[0]?.[1]?.body));
    expect(body).toMatchObject({ template_id: 1, gen_mode: "template_ai", targets: [{ company_id: 10, email: "buyer@example.com" }] });
  });

  it("test_m3_16_filter_candidates：搜尋、產業、星級會帶進網址，已勾選的公司不會因篩選消失", async () => {
    const other: Candidate = { ...ok, company_id: 12, name: "另一家公司" };
    const fn = mockFetch((url) => {
      if (url.startsWith("/api/v1/campaigns/candidates?q=%E5%8F%A6%E4%B8%80")) return [other];
      if (url === "/api/v1/campaigns/candidates") return [ok];
      if (url === "/api/v1/dimensions") return { industries: [{ industry_id: 3, name: "電子" }], priorities: [] };
      if (url === "/api/v1/templates") return [{ template_id: 1, name: "邀請信", version: 2, body_text: "{{ai_paragraph}}{{unsubscribe}}", subject: "s", is_active: true }];
      if (url === "/api/v1/campaigns/exclusion-reasons") return reasons;
      return {};
    });
    renderAt("/campaigns/new", <CampaignNewPage />, "/campaigns/new");

    fireEvent.click(await screen.findByRole("checkbox", { name: /可寄公司/ }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "另一" } });
    expect(await screen.findByRole("checkbox", { name: /另一家公司/ })).toBeInTheDocument();
    expect(screen.getByText("已選 1 家")).toBeInTheDocument(); // 篩選換了名單，原本勾的還在

    const urls = fn.mock.calls.map(([u]) => String(u));
    expect(urls.some((u) => u.startsWith("/api/v1/campaigns/candidates?q=%E5%8F%A6%E4%B8%80"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "清除篩選" }));
    expect(await screen.findByRole("checkbox", { name: /可寄公司/ })).toBeChecked();
  });

  it("test_m3_16_filter_empty_state：篩選後沒有結果時顯示可以清除篩選的空狀態", async () => {
    mockFetch((url) => {
      if (url === "/api/v1/campaigns/candidates") return [ok];
      if (url.startsWith("/api/v1/campaigns/candidates?")) return [];
      if (url === "/api/v1/dimensions") return { industries: [], priorities: [] };
      if (url === "/api/v1/templates") return [];
      if (url === "/api/v1/campaigns/exclusion-reasons") return reasons;
      return {};
    });
    renderAt("/campaigns/new", <CampaignNewPage />, "/campaigns/new");
    await screen.findByRole("checkbox", { name: /可寄公司/ });
    fireEvent.change(screen.getByLabelText("星級"), { target: { value: "5" } });
    expect(await screen.findByText("沒有符合條件的公司")).toBeInTheDocument();
  });
});

describe("M4-06k AI 生成方式", () => {
  const cand: Candidate = {
    company_id: 10,
    name: "可寄公司",
    stars: 5,
    priority: "A",
    industry: "電子",
    owner_name: null,
    contacts: [{ contact_id: 100, name: null, email: "a@example.com", unsubscribed: false }],
    default_contact_id: 100,
    reasons: [],
  };
  const tpl = (body: string) => ({ template_id: 1, name: "邀請信", version: 2, body_text: body, subject: "s", is_active: true });
  function setup(body: string) {
    const fn = mockFetch((url, init) => {
      if (url === "/api/v1/campaigns/candidates") return [cand];
      if (url === "/api/v1/dimensions") return { industries: [], priorities: [] };
      if (url === "/api/v1/templates") return [tpl(body)];
      if (url === "/api/v1/campaigns/exclusion-reasons") return reasons;
      if (url === "/api/v1/campaigns" && init.method === "POST")
        return Response.json({ campaign, job_id: 1, excluded: [] }, { status: 201 });
      return {};
    });
    renderAt("/campaigns/new", <CampaignNewPage />, "/campaigns/new");
    return fn;
  }

  it("test_m4_06k_sends_template_ai：建立時固定送 gen_mode=template_ai", async () => {
    const fn = setup("{{ai_paragraph}}{{unsubscribe}}");
    fireEvent.click(await screen.findByRole("checkbox", { name: /可寄公司/ }));
    fireEvent.change(screen.getByPlaceholderText("自己填寫收件者 Email"), { target: { value: "buyer@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "產生 1 封草稿" }));
    await waitFor(() => expect(calls(fn, "POST", "/api/v1/campaigns")).toHaveLength(1));
    expect(JSON.parse(String(calls(fn, "POST", "/api/v1/campaigns")[0]?.[1]?.body))).toMatchObject({ gen_mode: "template_ai" });
  });

  it("test_m4_06k_template_ai_needs_ai_paragraph：模板沒有 ai_paragraph 時擋下並說明", async () => {
    setup("{{contact_name}} 您好" + String.fromCharCode(10) + "{{unsubscribe}}");
    expect(await screen.findByRole("alert")).toHaveTextContent("請換一份模板");
    fireEvent.click(await screen.findByRole("checkbox", { name: /可寄公司/ }));
    expect(screen.getByRole("button", { name: "產生 1 封草稿" })).toBeDisabled();
  });

  it("test_m4_06k_template_ai_ok_with_variable：模板有 ai_paragraph 就可以建立", async () => {
    setup("{{ai_paragraph}}" + String.fromCharCode(10) + "{{unsubscribe}}");
    fireEvent.click(await screen.findByRole("checkbox", { name: /可寄公司/ }));
    fireEvent.change(screen.getByPlaceholderText("自己填寫收件者 Email"), { target: { value: "buyer@example.com" } });
    expect(screen.getByRole("button", { name: "產生 1 封草稿" })).toBeEnabled();
  });
});

describe("M4-06k 預覽佇列顯示 AI 資訊", () => {
  function open(item: Draft) {
    mockFetch((url) => {
      if (url === "/api/v1/campaigns/5") return campaign;
      if (url.startsWith("/api/v1/campaigns/5/drafts?"))
        return { items: [item], total: 1, page: 1, page_size: 25, status_counts: { pending_review: 1 } };
      if (url === "/api/v1/campaigns/exclusion-reasons") return reasons;
      if (url === "/api/v1/me/mail-connection") return sandbox;
      return {};
    });
    renderAt("/campaigns/5", <CampaignReviewPage />, "/campaigns/:id");
  }

  it("test_m4_06k_review_shows_model_and_prompt_version：AI 草稿顯示模型與提示詞版本，並提醒核對事實", async () => {
    open({ ...draft(1), gen_provider: "local", gen_model: "qwen3:8b", prompt_version: "invite_v1" });
    fireEvent.click(await screen.findByRole("row", { name: /公司1/ }));
    expect(await screen.findByText(/AI 產生：qwen3:8b（提示詞 invite_v1）/)).toBeInTheDocument();
    expect(screen.getByText(/請核對事實再核准/)).toBeInTheDocument();
  });

  it("test_m4_06k_review_hides_ai_info_for_template_drafts：模板草稿不顯示 AI 資訊", async () => {
    open(draft(2));
    fireEvent.click(await screen.findByRole("row", { name: /公司2/ }));
    await screen.findByDisplayValue("主旨2");
    expect(screen.queryByText(/AI 產生：/)).not.toBeInTheDocument();
  });
});

describe("M2-05 預覽佇列", () => {
  function setupReview(overrides: Partial<Campaign> = {}) {
    let drafts = [draft(1), draft(2)];
    const cp = { ...campaign, ...overrides };
    const fn = mockFetch((url, init) => {
      if (url === "/api/v1/campaigns/5") return cp;
      if (url.startsWith("/api/v1/campaigns/5/drafts?")) return { items: drafts, total: drafts.length, page: 1, page_size: 25, status_counts: { pending_review: drafts.filter((item) => item.status === "pending_review").length, approved: drafts.filter((item) => item.status === "approved").length } };
      if (url === "/api/v1/campaigns/exclusion-reasons") return reasons;
      if (url === "/api/v1/me/mail-connection") return sandbox;
      const m = /\/api\/v1\/drafts\/(\d+)\/approve$/.exec(url);
      if (m && init.method === "POST") {
        drafts = drafts.map((d) => (d.draft_id === Number(m[1]) ? { ...d, status: "approved" } : d));
        return drafts.find((d) => d.draft_id === Number(m[1]));
      }
      if (url === "/api/v1/campaigns/5/approve-all") return cp;
      if (url === "/api/v1/campaigns/5/send") return { scheduled: 2, blocked: [], campaign: cp };
      return {};
    });
    renderAt("/campaigns/5", <CampaignReviewPage />, "/campaigns/:id");
    return fn;
  }

  it("DM：批次摘要顯示這批信會附的 DM，按查看會抓檔案", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);
    // jsdom 沒有 createObjectURL：測試裡暫時補上，結束時拿掉
    URL.createObjectURL = () => "blob:dm";
    URL.revokeObjectURL = () => {};
    onTestFinished(() => {
      Reflect.deleteProperty(URL, "createObjectURL");
      Reflect.deleteProperty(URL, "revokeObjectURL");
    });
    const fn = setupReview({ dm: { attachment_id: 9, file_name: "型錄.pdf", size_bytes: 2048 } });
    expect(await screen.findByText("📎 型錄.pdf（2 KB）")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "查看" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith("blob:dm", "_blank", "noopener"));
    expect(fn.mock.calls.some(([u]) => u === "/api/v1/templates/dm/9")).toBe(true);
  });

  it("DM：模板沒選 DM 時顯示不附", async () => {
    setupReview();
    expect(await screen.findByText("附件 DM")).toBeInTheDocument();
    expect(screen.getByText("不附")).toBeInTheDocument();
  });

  it("test_m2_14_keyboard_approve_and_next：Ctrl+Enter 核准並跳到下一封", async () => {
    const fn = setupReview();
    fireEvent.click(await screen.findByRole("row", { name: /公司1/ }));
    const subject = await screen.findByDisplayValue("主旨1");
    fireEvent.keyDown(subject, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(calls(fn, "POST", "/api/v1/drafts/1/approve")).toHaveLength(1));
    expect(await screen.findByDisplayValue("主旨2")).toHaveFocus(); // 焦點自動放到下一封
    expect(calls(fn, "PATCH", "/api/v1/drafts/1")).toHaveLength(0); // 沒改就不存
  });

  it("test_f_mail_4_approve_all_needs_second_click：全部核准要按兩次", async () => {
    const fn = setupReview();
    fireEvent.click(await screen.findByRole("button", { name: "全部核准…" }));
    expect(calls(fn, "POST", "/api/v1/campaigns/5/approve-all")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "確定全部核准 2 封" }));
    await waitFor(() => expect(calls(fn, "POST", "/api/v1/campaigns/5/approve-all")).toHaveLength(1));
    expect(JSON.parse(String(calls(fn, "POST", "/api/v1/campaigns/5/approve-all")[0]?.[1]?.body))).toEqual({
      confirm: true,
    });
  });

  it("test_f_mail_6_send_confirm_dialog：寄出要在對話框再確認，沒填時間就立即寄", async () => {
    const fn = setupReview({ progress: { ...progress, pending_review: 0, approved: 2 } });
    const sendButton = await screen.findByRole("button", { name: "寄出已核准的 2 封…" });
    await waitFor(() => expect(sendButton).toBeEnabled());
    fireEvent.click(sendButton);
    const dialog = await screen.findByRole("dialog");
    expect(calls(fn, "POST", "/api/v1/campaigns/5/send")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "確定立即寄出" }));
    await waitFor(() => expect(calls(fn, "POST", "/api/v1/campaigns/5/send")).toHaveLength(1));
    expect(await screen.findByText(/已排入寄送 2 封/)).toBeInTheDocument();
  });

  it("test_m2_07d_only_owner_sees_send：不是負責業務就沒有寄出按鈕", async () => {
    setupReview({ owner_id: 99, owner_name: "業務乙", progress: { ...progress, approved: 2 } });
    expect(await screen.findByText(/只有 業務乙 可以寄出/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /寄出已核准/ })).not.toBeInTheDocument();
  });
});

describe("M2-24 共用測試信箱", () => {
  it("test_m2_24_banner_shows_shared_mailbox_without_connect_button：live＋SMTP 不顯示連結 Outlook", async () => {
    mockFetch((url) => {
      if (url === "/api/v1/me/mail-connection") return { ...sandbox, mail_mode: "live" };
      return {};
    });
    renderAt("/", <MailConnectionBanner />, "/");
    expect(await screen.findByText(/共用測試信箱/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /連結 Outlook/ })).not.toBeInTheDocument();
  });

  it("test_m2_24_smtp_error_codes_have_chinese_text：寄信失敗代碼翻成中文", () => {
    expect(draftErrorText("SMTP_AUTH_FAILED")).toMatch(/登入失敗/);
    expect(draftErrorText("SMTP_RECIPIENT_REFUSED")).toMatch(/拒收/);
  });
});

describe("邀請信批次草稿區的空狀態", () => {
  function openWith(cp: Campaign, counts: Partial<Record<Draft["status"], number>>) {
    const fn = mockFetch((url) => {
      if (url === "/api/v1/campaigns/5") return cp;
      if (url.startsWith("/api/v1/campaigns/5/drafts?")) {
        const sent = url.includes("status=sent");
        return { items: sent ? [draft(1, "sent")] : [], total: sent ? 1 : 0, page: 1, page_size: 25, status_counts: counts };
      }
      if (url === "/api/v1/campaigns/exclusion-reasons") return reasons;
      if (url === "/api/v1/me/mail-connection") return sandbox;
      return {};
    });
    renderAt("/campaigns/5", <CampaignReviewPage />, "/campaigns/:id");
    return fn;
  }

  it("test_m6_batch_done_keeps_tabs：全部寄完時說明處理完了，分頁還在，可以切去看已寄出的", async () => {
    const done = { ...campaign, status: "done" as const, progress: { ...progress, pending_review: 0, sent: 2 } };
    openWith(done, { sent: 2 });
    expect(await screen.findByText("這個批次的草稿都處理完了")).toBeInTheDocument();
    expect(screen.queryByText("這個批次沒有草稿")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /已寄出/ }));
    expect(await screen.findByRole("row", { name: /公司1/ })).toBeInTheDocument();
  });

  it("test_m6_batch_pending_empty_but_approved：待審的審完、還有已核准沒寄時，提示去其他分頁", async () => {
    openWith({ ...campaign, progress: { ...progress, pending_review: 0, approved: 2 } }, { approved: 2 });
    expect(await screen.findByText("沒有待審核的草稿")).toBeInTheDocument();
  });

  it("test_m6_batch_really_empty：整個批次一封草稿都沒有才顯示「這個批次沒有草稿」", async () => {
    openWith({ ...campaign, progress: { ...progress, total: 0, pending_review: 0 } }, {});
    expect(await screen.findByText("這個批次沒有草稿")).toBeInTheDocument();
  });
});

describe("L-11d 候選清單標示已寄過", () => {
  it("test_l_11d_candidate_shows_sent_before：寄過的公司顯示封數與距今天數", async () => {
    const cand: Candidate = {
      company_id: 20,
      name: "寄過公司",
      stars: 4,
      priority: "B",
      industry: "電子",
      owner_name: null,
      contacts: [],
      default_contact_id: null,
      reasons: [],
      last_sent_at: "2026-10-01T02:00:00Z",
      sent_count: 2,
    };
    mockFetch((url) => {
      if (url === "/api/v1/campaigns/candidates") return [cand, { ...cand, company_id: 21, name: "沒寄過", last_sent_at: null, sent_count: 0 }];
      if (url === "/api/v1/dimensions") return { industries: [], priorities: [] };
      if (url === "/api/v1/templates") return [];
      if (url === "/api/v1/campaigns/exclusion-reasons") return reasons;
      return {};
    });
    renderAt("/campaigns/new", <CampaignNewPage />, "/campaigns/new");
    expect(await screen.findByText(/已寄過 2 封（最近/)).toBeInTheDocument();
    expect(screen.getAllByText(/已寄過/)).toHaveLength(1);
  });

  it("test_l_11d_sent_before_text", () => {
    expect(sentBefore("2026-11-21T02:00:00Z", 3, new Date("2026-12-01T04:00:00Z"))).toBe("已寄過 3 封（最近 10 天前）");
  });
});
