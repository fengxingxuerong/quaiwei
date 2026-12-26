// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ClaimAuditPanel } from "./ClaimAuditPanel";
import { auditClaims } from "../engine/claim-audit";

describe("ClaimAuditPanel", () => {
  it("展示声明层问题、保护条件和只读边界", () => {
    const report = auditClaims("业内人士普遍认为，这项技术会改变行业。");
    const onClose = vi.fn();
    const ui = render(<ClaimAuditPanel report={report} mode="审原文" onClose={onClose} />);
    expect(ui.getByText(/声明审计/)).toBeTruthy();
    expect(ui.getByText(/vague-attribution/)).toBeTruthy();
    expect(ui.getByText(/保护：/)).toBeTruthy();
    expect(ui.getByText(/只报告，不改稿/)).toBeTruthy();
    fireEvent.click(ui.getByText("收起"));
    expect(onClose).toHaveBeenCalled();
    cleanup();
  });

  it("没有命中时说明「不代表事实已核验」", () => {
    const report = auditClaims("团队周三完成了导出功能。");
    const ui = render(<ClaimAuditPanel report={report} mode="审原文" onClose={() => {}} />);
    expect(ui.getByText(/这只说明没有命中确定性线索/)).toBeTruthy();
    expect(ui.getByText(/不代表事实已经核验/)).toBeTruthy();
    cleanup();
  });

  it("medium 问题用 medium 标签，不冒充 high", () => {
    const report = auditClaims("业内人士普遍认为，这项技术会改变行业。");
    const ui = render(<ClaimAuditPanel report={report} mode="审原文" onClose={() => {}} />);
    expect(ui.getByText(/medium · vague-attribution/)).toBeTruthy();
    expect(ui.queryByText(/high · vague-attribution/)).toBeNull();
    cleanup();
  });

  it("high 问题用 high 标签和红色调", () => {
    const report = auditClaims("作为一个 AI，我的知识截止到 2024 年。");
    const ui = render(<ClaimAuditPanel report={report} mode="审原文" onClose={() => {}} />);
    expect(ui.getByText(/high · source-residue/)).toBeTruthy();
    cleanup();
  });
});
