import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { EmailTemplate } from "../api/types";
import { AdminTemplatesPage } from "./AdminTemplatesPage";

const tpl: EmailTemplate = {
  template_id: 1,
  family_id: 1,
  name: "邀請信",
  version: 1,
  is_active: true,
  subject: "{{company_name}} 合作邀請",
  body_text: "{{contact_name}} 您好\n\n{{unsubscribe}}",
  created_at: "2026-11-17T00:00:00Z",
};

function setup() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/v1/templates" && init?.method === "GET") return Response.json([tpl]);
    if (url === "/api/v1/templates/variables")
      return Response.json([{ name: "company_name", label: "公司名稱", required: false }]);
    if (url.endsWith("/versions")) return Response.json([tpl]);
    if (url === "/api/v1/templates/dm" && init?.method === "POST")
      return Response.json({ attachment_id: 9, file_name: "型錄.pdf", size_bytes: 2048 }, { status: 201 });
    if (url === "/api/v1/templates/preview")
      return Response.json({ subject: "範例 合作邀請", body_text: "王經理 您好", body_html: "<p>王經理 您好</p>" });
    return Response.json({ ...tpl, template_id: 2, version: 2 });
  });
  vi.stubGlobal("fetch", fetchMock);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <AdminTemplatesPage />
    </QueryClientProvider>,
  );
  return fetchMock;
}

describe("M2-02b 郵件模板頁", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("test_m2_02b_edit_saves_new_version：編輯後存成新版本，並能插入變數", async () => {
    const fetchMock = setup();
    fireEvent.click(await screen.findByRole("button", { name: "編輯" }));
    expect(screen.getByText(/存檔會建立第 2 版/)).toBeInTheDocument();
    const previewToggle = screen.getByRole("button", { name: "顯示預覽" });
    expect(previewToggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(previewToggle);
    expect(screen.getByRole("button", { name: "隱藏預覽" })).toHaveAttribute("aria-expanded", "true");

    const body = screen.getByLabelText(/內文/) as HTMLTextAreaElement;
    body.setSelectionRange(0, 0);
    fireEvent.click(await screen.findByRole("button", { name: "公司名稱" }));
    expect(body.value.startsWith("{{company_name}}")).toBe(true);

    expect(await screen.findByText("範例 合作邀請")).toBeInTheDocument(); // 假資料預覽
    fireEvent.click(screen.getByRole("button", { name: "存成新版本" }));
    await waitFor(() => expect(screen.getByText("已儲存「邀請信」第 2 版")).toBeInTheDocument());

    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(put?.[0]).toBe("/api/v1/templates/1");
    expect(JSON.parse(String(put?.[1]?.body)).body_text.startsWith("{{company_name}}")).toBe(true);
  });

  it("DM：上傳 PDF 後存檔會帶 dm_attachment_id，非 PDF 或太大在瀏覽器就擋下", async () => {
    const fetchMock = setup();
    expect(await screen.findByText("未附 DM")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: "編輯" }));
    expect(screen.getByText("目前沒有附 DM。")).toBeInTheDocument();
    const input = screen.getByLabelText("公司 DM（PDF 附件）") as HTMLInputElement;

    fireEvent.change(input, { target: { files: [new File(["x"], "dm.png", { type: "image/png" })] } });
    expect(await screen.findByText("DM 只能上傳 PDF 檔")).toBeInTheDocument();
    const big = new File(["x"], "big.pdf", { type: "application/pdf" });
    Object.defineProperty(big, "size", { value: 3 * 1024 * 1024 + 1 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await screen.findByText(/不能超過 3 MB/)).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([url]) => url === "/api/v1/templates/dm")).toBe(false);

    fireEvent.change(input, { target: { files: [new File(["%PDF-1.4"], "型錄.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText("📎 型錄.pdf")).toBeInTheDocument();
    expect(screen.getByText("存檔後生效")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "存成新版本" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(String(put?.[1]?.body)).dm_attachment_id).toBe(9);
  });

  it("DM：按「不附 DM」存檔會送 null", async () => {
    const withDm = { ...tpl, dm: { attachment_id: 5, file_name: "舊型錄.pdf", size_bytes: 1024 } };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/v1/templates" && init?.method === "GET") return Response.json([withDm]);
      if (url === "/api/v1/templates/variables") return Response.json([]);
      if (url.endsWith("/versions")) return Response.json([withDm]);
      if (url === "/api/v1/templates/preview")
        return Response.json({ subject: "s", body_text: "b", body_html: "<p>b</p>" });
      return Response.json({ ...tpl, template_id: 2, version: 2 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <AdminTemplatesPage />
      </QueryClientProvider>,
    );
    expect(await screen.findByText("附 DM：舊型錄.pdf")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "編輯" }));
    fireEvent.click(screen.getByRole("button", { name: "不附 DM" }));
    expect(screen.getByText("存檔後這份模板不再附 DM。")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "存成新版本" }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([, init]) => init?.method === "PUT")).toBe(true));
    const put = fetchMock.mock.calls.find(([, init]) => init?.method === "PUT");
    expect(JSON.parse(String(put?.[1]?.body)).dm_attachment_id).toBeNull();
  });
});
