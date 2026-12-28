// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { EditOverview } from "./EditOverview";
afterEach(cleanup);
describe("改写概览", () => {
  it("原文未变时不用分数暗示有改动", () => {
    const { getByText, queryByText } = render(
      <EditOverview input="原稿。" output="原稿。" style="plain" onReview={() => {}} />,
    );
    expect(getByText("与原文逐字相同")).toBeTruthy();
    expect(queryByText("下一处")).toBeNull();
  });
  it("显示差异并允许逐项查看", () => {
    const { getByText, container } = render(
      <EditOverview
        input="首先，查阅原稿。其次，核对数字。"
        output="查阅原稿。核对数字。"
        style="plain"
        onReview={() => {}}
      />,
    );
    expect(getByText("2 → 0")).toBeTruthy();
    fireEvent.click(getByText("下一处"));
    expect(container.querySelector(".eo-text")?.textContent).toContain("其次");
    fireEvent.click(getByText("上一处"));
    expect(container.querySelector(".eo-text")?.textContent).toContain("首先");
  });
  it("提示原文与结果的视角不一致", () => {
    const go = vi.fn();
    const { getByText } = render(
      <EditOverview input="我们提交报告。" output="公司提交报告。" style="plain" onReview={go} />,
    );
    fireEvent.click(getByText(/打开审阅 · 核对作者视角/));
    expect(go).toHaveBeenCalledOnce();
  });
  it("脚注不点名具体检测器品牌（v0.9.103）", () => {
    const { getByText, container } = render(
      <EditOverview input="原稿。" output="改写。" style="plain" onReview={() => {}} />,
    );
    expect(getByText("仅本地分析 · 不代表任何外部检测器结果")).toBeTruthy();
    expect(container.textContent).not.toContain("朱雀");
  });
});
