import { describe, expect, it } from "vitest";
import { auditClaims, formatClaimAudit } from "./claim-audit";

describe("claim-audit（声明层只读审计）", () => {
  it("抓模糊归因；有来源时不报", () => {
    const bad = auditClaims("业内人士普遍认为，这项技术会改变行业。");
    expect(bad.issues.some((x) => x.code === "vague-attribution")).toBe(true);

    const ok = auditClaims("据《2026 年行业报告》，这项技术已覆盖 30 家企业。");
    expect(ok.issues.some((x) => x.code === "vague-attribution")).toBe(false);
  });

  it("抓无证据拔高；有具体数字时不报", () => {
    const bad = auditClaims("这标志着行业进入了新时代。");
    expect(bad.issues.some((x) => x.code === "unsupported-escalation")).toBe(true);

    const ok = auditClaims("用户从 10 万增至 30 万，这标志着产品进入新阶段。");
    expect(ok.issues.some((x) => x.code === "unsupported-escalation")).toBe(false);
  });

  it("抓开头复述、结尾升华和假平衡", () => {
    const opening = auditClaims("本文将分三个方面介绍这次改版。\n\n改版新增了导出功能。");
    expect(opening.issues.some((x) => x.code === "opening-restatement")).toBe(true);

    const closing = auditClaims(
      "项目完成了三项改动。\n\n综上所述，未来可期，让我们携手共进，开创新篇章。",
    );
    expect(closing.issues.some((x) => x.code === "closing-escalation")).toBe(true);

    const balance = auditClaims("项目完成了三项改动。\n\n机遇与挑战并存，既要创新又要稳定。");
    expect(balance.issues.some((x) => x.code === "false-balance")).toBe(true);
  });

  it("抓模型残留，且每条都带保护条件", () => {
    const r = auditClaims("作为一个 AI，我的知识截止到 2024 年。");
    const issue = r.issues.find((x) => x.code === "source-residue");
    expect(issue?.severity).toBe("high");
    expect(issue?.protection).toBeTruthy();
    expect(formatClaimAudit(r)).toContain("只报告");
  });

  it("干净文本不报告", () => {
    const r = auditClaims("团队周三完成了导出功能。测试覆盖 12 个场景，周五上线。");
    expect(r.issues).toEqual([]);
    expect(r.verdict).toContain("未发现");
  });
});
