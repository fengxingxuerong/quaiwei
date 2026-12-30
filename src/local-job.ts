import type { ApiConfig, LocalOptions, RunResult, runHumanize } from "./api/llm";

// 只发送本地算法要用的字段，不传 API、检测器或其他设置。
export interface LocalRequest {
  text: string;
  intensity: number;
  style: ApiConfig["style"];
  strictFidelity?: boolean;
  enhancementMode: boolean;
  genre?: Parameters<typeof runHumanize>[5];
  local?: Pick<LocalOptions, "bestOf" | "candidates" | "structural">;
  /** 长文定向：走 rewriteLongform，而不是普通 humanize。 */
  longform?: boolean;
  terms: string[];
  /** v0.9.120：声线样本（本地引擎按画像调句长/起伏目标与标点上限）。 */
  voiceSample?: string;
}

export type LocalMessage =
  | { type: "progress"; position: number; total: number }
  | { type: "completed"; result: RunResult }
  | { type: "failed"; message: string };

export interface LocalJob {
  result: Promise<RunResult | null>;
  cancel: () => void;
}

/** 一次一个独立任务。取消时销毁线程，词表和稿件不留给下一次调用。 */
export function startLocalJob(
  request: LocalRequest,
  progress: (position: number, total: number) => void,
): LocalJob | null {
  let worker: Worker;
  try {
    worker = new Worker(new URL("./local-worker.ts", import.meta.url), { type: "module" });
  } catch {
    return null;
  }
  let cancel: () => void;
  const result = new Promise<RunResult | null>((resolve, reject) => {
    let stopped = false;
    function finish(value: RunResult | null, error?: Error) {
      if (stopped) return;
      stopped = true;
      worker.terminate();
      if (error) reject(error);
      else resolve(value);
    }
    cancel = () => finish(null);
    worker.onmessage = ({ data }: MessageEvent<LocalMessage>) => {
      if (stopped) return;
      if (data.type === "progress") progress(data.position, data.total);
      else if (data.type === "completed") finish(data.result);
      else finish(null, new Error(data.message));
    };
    // 旧版浏览器或离线环境可能无法载入独立脚本，调用方改走同一套本地引擎。
    worker.onerror = (event) => {
      event.preventDefault();
      finish(null);
    };
    worker.onmessageerror = () => finish(null);
    try {
      worker.postMessage(request);
    } catch {
      finish(null);
    }
  });
  return { result, cancel: () => cancel() };
}
