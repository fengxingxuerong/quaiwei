// @vitest-environment happy-dom
import { afterEach, beforeEach, it, expect, vi } from "vitest";
import { render, fireEvent, cleanup, act, waitFor } from "@testing-library/react";
import App from "./App";
import { DEFAULT_API, runHumanize } from "./api/llm";
import { saveProtectedTerms } from "./store";
import { loadHistory } from "./store-history";
import { startLocalJob, type LocalRequest, type LocalMessage } from "./local-job";

const text = "当地企业在市场上获得了新的发展机会。".repeat(240);
const request: LocalRequest = {
  text,
  intensity: 0.6,
  style: "plain",
  enhancementMode: false,
  terms: [],
};
const workers: Stub[] = [];
function currentWorker() {
  return workers[workers.length - 1];
}
class Stub {
  constructor() {
    workers.push(this);
  }
  terminate = vi.fn();
  postMessage = vi.fn();
  onmessage!: (msg: { data: LocalMessage }) => void;
  onerror!: (event: Event) => void;
  onmessageerror!: () => void;
}
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("Worker", Stub);
});
afterEach(() => {
  cleanup();
  workers.length = 0;
  vi.unstubAllGlobals();
  localStorage.clear();
});
it("后台实际候选进度不改变候选数量", async () => {
  const progress = vi.fn();
  await runHumanize(
    "值得注意的是，我们将在下周公布结果。",
    0.6,
    DEFAULT_API,
    undefined,
    false,
    undefined,
    { bestOf: true, candidates: 3, onCandidate: progress },
  );
  expect(progress.mock.calls).toEqual([
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
});
it("不支持 Worker 时可以退回主线程", () => {
  vi.stubGlobal("Worker", undefined);
  expect(startLocalJob(request, vi.fn())).toBeNull();
});
it("启动失败、传输异常和引擎错误均释放线程", async () => {
  const a = startLocalJob(request, vi.fn())!;
  currentWorker().onerror(new Event("error"));
  expect(await a.result).toBeNull();
  expect(currentWorker().terminate).toHaveBeenCalledOnce();
  const b = startLocalJob(request, vi.fn())!;
  currentWorker().onmessageerror();
  expect(await b.result).toBeNull();
  const c = startLocalJob(request, vi.fn())!;
  currentWorker().onmessage({ data: { type: "failed", message: "测试失败" } });
  await expect(c.result).rejects.toThrow("测试失败");
  vi.stubGlobal(
    "Worker",
    class extends Stub {
      override postMessage = vi.fn(() => {
        throw Error("not supported");
      });
    },
  );
  expect(await startLocalJob(request, vi.fn())!.result).toBeNull();
});
it("取消后不覆盖已编辑正文，丢弃迟到的结果，不写历史", async () => {
  saveProtectedTerms("示例术语");
  const ui = render(
    <App initialApi={{ ...DEFAULT_API, enabled: false, apiKey: "not-for-worker" }} />,
  );
  const input = ui.getByRole("textbox", { name: "原文" });
  const output = ui.getByRole("textbox", { name: "去味结果" }) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: text } });
  fireEvent.change(output, { target: { value: "上一份结果" } });
  fireEvent.click(ui.getByText("去味"));
  expect(currentWorker().postMessage.mock.calls[0][0].terms).toEqual(["示例术语"]);
  expect(JSON.stringify(currentWorker().postMessage.mock.calls)).not.toContain("not-for-worker");
  act(() => currentWorker().onmessage({ data: { type: "progress", position: 3, total: 8 } }));
  expect(ui.getByText("3 / 8")).toBeTruthy();
  await act(async () => {
    fireEvent.click(ui.getByRole("button", { name: "取消处理" }));
  });
  expect(currentWorker().terminate).toHaveBeenCalledOnce();
  const stale = await runHumanize("旧结果", 0.6, DEFAULT_API);
  act(() => currentWorker().onmessage({ data: { type: "completed", result: stale } }));
  expect(output.value).toBe("上一份结果");
  expect(ui.getByText(/已取消本次/)).toBeTruthy();
  expect(loadHistory()).toHaveLength(0);
});
it("正常完成后更新结果与历史，修改原文会终止下一轮", async () => {
  const ui = render(<App />);
  const input = ui.getByRole("textbox", { name: "原文" });
  const output = ui.getByRole("textbox", { name: "去味结果" }) as HTMLTextAreaElement;
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(ui.getByText("去味"));
  const result = await runHumanize("真实结果", 0.6, DEFAULT_API);
  await act(async () => currentWorker().onmessage({ data: { type: "completed", result } }));
  await waitFor(() => expect(output.value).toBe(result.text));
  expect(loadHistory()).toHaveLength(1);
  fireEvent.click(ui.getByText("去味"));
  await act(async () => fireEvent.change(input, { target: { value: "换稿" } }));
  expect(currentWorker().terminate).toHaveBeenCalledOnce();
  expect(ui.queryByRole("button", { name: "取消处理" })).toBeNull();
});
