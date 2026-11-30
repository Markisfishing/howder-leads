// 沒有常駐 worker 的部署（ADR 0010）：排了工作之後，由前端「用到才呼叫」/jobs/run 把工作做完。
// queue 模式（有常駐 worker）第一次呼叫就會得知，之後不再呼叫。
import type { QueryClient } from "@tanstack/react-query";

import { runJobs } from "./endpoints";

const MAX_ROUNDS = 200; // 安全上限：一次連續最多呼叫幾次
const IDLE_WAIT_MS = 1000; // 有待處理但這次沒做到（例如被重試排到稍後）時，先等一下再問

let disabled = false;
let running = false;
let again = false;

export function resetJobPump(): void {
  disabled = false;
  running = false;
  again = false;
}

/** 有動作排了工作（或剛登入）時呼叫；同時只會有一個迴圈在跑，不會重複打 API。 */
export function kickJobs(queryClient: QueryClient): void {
  if (disabled) return;
  if (running) {
    again = true; // 迴圈結束前又有新工作：跑完這一輪再補一次
    return;
  }
  running = true;
  void loop(queryClient).finally(() => {
    running = false;
    if (again && !disabled) {
      again = false;
      kickJobs(queryClient);
    }
  });
}

async function loop(queryClient: QueryClient): Promise<void> {
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    let result;
    try {
      result = await runJobs();
    } catch {
      return; // 沒登入、網路斷了：不重試，下一次有動作時再試
    }
    if (result.mode === "queue") {
      disabled = true;
      return;
    }
    if (result.ran > 0) void queryClient.invalidateQueries();
    if (result.pending === 0) return;
    if (result.ran === 0) await new Promise((resolve) => setTimeout(resolve, IDLE_WAIT_MS));
  }
}
