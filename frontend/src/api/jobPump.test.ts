import { QueryClient } from "@tanstack/react-query";

import { kickJobs, resetJobPump } from "./jobPump";

const qc = new QueryClient();

function stubRuns(replies: Array<{ mode: string; ran: number; pending: number } | Error>) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => {
    const next = replies.shift() ?? { mode: "inline", ran: 0, pending: 0 };
    if (next instanceof Error) throw next;
    return Response.json(next);
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

async function settle() {
  await new Promise((r) => setTimeout(r, 50));
}

beforeEach(() => {
  resetJobPump();
  vi.spyOn(qc, "invalidateQueries").mockResolvedValue(undefined);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("M6 前端 pump：排了工作之後自動呼叫 /jobs/run", () => {
  it("test_m6_02_pump_calls_until_no_pending：還有待處理就繼續呼叫，做完就停，並重新整理畫面", async () => {
    const fn = stubRuns([
      { mode: "inline", ran: 1, pending: 2 },
      { mode: "inline", ran: 2, pending: 0 },
    ]);
    kickJobs(qc);
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
    await settle();
    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn.mock.calls[0]?.[0]).toBe("/api/v1/jobs/run");
    expect((fn.mock.calls[0]?.[1] as RequestInit).method).toBe("POST");
    expect(qc.invalidateQueries).toHaveBeenCalledTimes(2);
  });

  it("test_m6_02_pump_stops_forever_in_queue_mode：queue 模式（有常駐 worker）只問一次就不再呼叫", async () => {
    const fn = stubRuns([{ mode: "queue", ran: 0, pending: 0 }]);
    kickJobs(qc);
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    await settle();
    kickJobs(qc);
    await settle();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("test_m6_02_pump_runs_one_loop_at_a_time：連按多次只會有一個迴圈，結束後補跑一次", async () => {
    let release: (() => void) | undefined;
    const gate = new Promise<void>((r) => (release = r));
    const fn = vi.fn(async () => {
      if (fn.mock.calls.length === 1) await gate;
      return Response.json({ mode: "inline", ran: 0, pending: 0 });
    });
    vi.stubGlobal("fetch", fn);
    kickJobs(qc);
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    kickJobs(qc);
    kickJobs(qc);
    await settle();
    expect(fn).toHaveBeenCalledTimes(1); // 第一輪還沒結束，後面兩次不會另開迴圈
    release?.();
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
    await settle();
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("test_m6_02_pump_stops_on_error：呼叫失敗（例如還沒登入）就停，不會一直重試", async () => {
    const fn = stubRuns([new Error("network")]);
    kickJobs(qc);
    await vi.waitFor(() => expect(fn).toHaveBeenCalledTimes(1));
    await settle();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
