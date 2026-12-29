// @vitest-environment happy-dom
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { cleanup, render, fireEvent } from "@testing-library/react";
import App from "../App";
import { SentenceReview } from "./SentenceReview";
import { aiScore } from "../engine/humanize";

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});
const src = "值得注意的是，甲组完成 16 件。乙组继续跟进。";
const draft = "甲组完成 18 件。乙组明天跟进。";
function ready() {
  const ui = render(<App />);
  const left = ui.getByRole("textbox", { name: "原文" }) as HTMLTextAreaElement;
  const right = ui.getByRole("textbox", { name: "去味结果" }) as HTMLTextAreaElement;
  fireEvent.change(left, { target: { value: src } });
  fireEvent.change(right, { target: { value: draft } });
  fireEvent.click(ui.getByText("逐句审阅"));
  return { ui, left, right, click: (label: string) => fireEvent.click(ui.getByText(label)) };
}
it("单句切换、应用、重新打开与复制", async () => {
  const { ui, left, right, click } = ready();
  expect(ui.getByText(/请核对数字归属/)).toBeTruthy();
  expect(ui.getAllByText("猜测").length).toBeGreaterThan(0);
  expect(ui.getByText(/等义 \d+ · 猜测 \d+ · 删除 \d+/)).toBeTruthy();
  fireEvent.click(ui.getAllByText("保留原文")[0]);
  expect(right.value).toBe(draft);
  click("应用到结果");
  const expected = "值得注意的是，甲组完成 16 件。乙组明天跟进。";
  expect(right.value).toBe(expected);
  expect(left.value).toBe(src);
  expect(ui.container.querySelector(".result-score b:last-of-type")!.textContent).toBe(
    String(aiScore(expected).score),
  );
  click("复制结果");
  await vi.waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(expected));
  click("逐句审阅");
  expect(ui.getByText(/共 2 处改动，保留原文 1 处/)).toBeTruthy();
  fireEvent.click(ui.getAllByText("采用改写")[0]);
  click("应用到结果");
  expect(right.value).toBe(draft);
});
it("取消或 Esc 不修改内容，再编辑后不复用旧选择", () => {
  const { ui, right, click } = ready();
  click("全部原文");
  click("取消");
  expect(right.value).toBe(draft);
  click("逐句审阅");
  click("全部原文");
  click("应用到结果");
  expect(right.value).toBe(src);
  const manual = "我手工改过的内容。";
  fireEvent.change(right, { target: { value: manual } });
  click("逐句审阅");
  expect(ui.getByText(/保留原文 0 处/)).toBeTruthy();
  fireEvent(ui.container.querySelector("dialog")!, new Event("cancel", { cancelable: true }));
  expect(ui.container.querySelector("dialog")).toBeNull();
  expect(right.value).toBe(manual);
});
it("跨页保留决定，全部改写能恢复", () => {
  const a = "写稿。".repeat(18),
    b = "改稿。".repeat(18);
  const apply = vi.fn();
  const ui = render(<SentenceReview input={a} draft={b} onApply={apply} onClose={() => {}} />);
  const click = (s: string) => fireEvent.click(ui.getByText(s));
  fireEvent.click(ui.getAllByText("保留原文")[0]);
  click("下一页");
  fireEvent.click(ui.getAllByText("保留原文")[0]);
  click("上一页");
  click("应用到结果");
  expect(apply.mock.calls[0][0]).toBe(
    "写稿。" + "改稿。".repeat(7) + "写稿。" + "改稿。".repeat(9),
  );
  click("全部改写");
  click("应用到结果");
  expect(apply.mock.calls[1][0]).toBe(b);
});
it("无变化时不误报修改", () => {
  const ui = render(
    <SentenceReview input={src} draft={src} onApply={() => {}} onClose={() => {}} />,
  );
  expect(ui.getByText(/两稿内容一致/)).toBeTruthy();
  expect((ui.getByText("应用到结果") as HTMLButtonElement).disabled).toBe(true);
});
it("只看猜测：隐藏等义改动，仍可保留原文并恢复全部", () => {
  const apply = vi.fn();
  const ui = render(
    <SentenceReview input={src} draft={draft} onApply={apply} onClose={() => {}} />,
  );
  expect(ui.getByText("第 1 句")).toBeTruthy();
  expect(ui.getByText("第 2 句")).toBeTruthy();
  fireEvent.click(ui.getByText("只看猜测 1"));
  expect(ui.getByText("第 1 句")).toBeTruthy();
  expect(ui.queryByText("第 2 句")).toBeNull();
  expect(ui.getByText("显示全部改动")).toBeTruthy();
  fireEvent.click(ui.getByText("保留原文"));
  fireEvent.click(ui.getByText("应用到结果"));
  expect(apply.mock.calls[0][0]).toBe("值得注意的是，甲组完成 16 件。乙组明天跟进。");
  expect(apply.mock.calls[0][1].restored.has(0)).toBe(true);
  fireEvent.click(ui.getByText("显示全部改动"));
  expect(ui.getByText("第 2 句")).toBeTruthy();
});
it("按当前逐句选择实时核对跨段转折，恢复后撤销提醒", () => {
  const ui = render(
    <SentenceReview
      input={"今天下雨了。\n\n因此，活动延期举行。"}
      draft={"今天下雨了。\n\n然而，活动延期举行。"}
      onClose={() => {}}
      onApply={() => {}}
    />,
  );
  expect(ui.getByText(/合并后需核对 · 段落衔接/)).toBeTruthy();
  fireEvent.click(ui.getByText("全部原文"));
  expect(ui.queryByText(/合并后需核对/)).toBeNull();
  fireEvent.click(ui.getByText("全部改写"));
  expect(ui.getByText(/合并后需核对 · 段落衔接/)).toBeTruthy();
});
