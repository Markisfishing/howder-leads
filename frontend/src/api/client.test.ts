import { ApiError, api, buildUrl, configureAuth } from "./client";

describe("api client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    configureAuth(async () => ({}), () => {});
  });

  it("test_build_url_skips_empty_and_repeats_arrays：空值不帶、陣列重複帶", () => {
    expect(buildUrl("/companies", { stars: [5, 4], q: "", owner: null, page: 2, competitor: false })).toBe(
      "/api/v1/companies?stars=5&stars=4&page=2&competitor=false",
    );
  });

  it("test_error_code_maps_to_chinese：錯誤碼對應到中文訊息", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ error: { code: "COMPANY_EXISTS", message: "exists" } }, { status: 409 }),
      ),
    );
    const err = await api("/companies").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("COMPANY_EXISTS");
    expect((err as ApiError).message).toBe("這個統編已經在名單裡了");
  });

  it("test_unauthorized_triggers_sign_out：401 時通知登出", async () => {
    const onUnauthorized = vi.fn();
    configureAuth(async () => ({ "X-Dev-User": "sales1@example.com" }), onUnauthorized);
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ error: { code: "UNAUTHORIZED", message: "" } }, { status: 401 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(api("/me")).rejects.toBeInstanceOf(ApiError);
    expect(onUnauthorized).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({ "X-Dev-User": "sales1@example.com" });
  });

  it("test_m2_01b_no_content_response：刪除成功（204）不解析 JSON", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 204 })));
    await expect(api("/contacts/1", { method: "DELETE", json: { reason: "客戶要求" } })).resolves.toBeUndefined();
  });

  it("test_network_error：連不到伺服器時給中文訊息", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("failed"))));
    await expect(api("/me")).rejects.toMatchObject({ code: "NETWORK_ERROR" });
  });

  it("test_platform_timeout：Vercel 逾時的純文字錯誤頁顯示明確中文，不是「未預期的錯誤」", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT", {
            status: 504,
            headers: { "x-vercel-error": "FUNCTION_INVOCATION_TIMEOUT", "content-type": "text/plain" },
          }),
      ),
    );
    const err = (await api("/imports/1/commit", { method: "POST" }).catch((e: unknown) => e)) as ApiError;
    expect(err.code).toBe("SERVER_TIMEOUT");
    expect(err.message).toContain("一次只匯入一個國別");
  });

  it("test_platform_payload_too_large：上傳超過平台上限時說明檔案太大", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("Request Entity Too Large", {
            status: 413,
            headers: { "x-vercel-error": "FUNCTION_PAYLOAD_TOO_LARGE" },
          }),
      ),
    );
    await expect(api("/imports", { method: "POST", form: new FormData() })).rejects.toMatchObject({
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  it("test_platform_server_error：其他非 JSON 的 5xx 給一般伺服器錯誤訊息", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 502, statusText: "" })));
    const err = (await api("/me").catch((e: unknown) => e)) as ApiError;
    expect(err.code).toBe("SERVER_ERROR");
    expect(err.message).toBe("伺服器暫時發生錯誤，請稍後再試");
  });
});
