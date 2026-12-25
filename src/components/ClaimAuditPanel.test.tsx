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
});
