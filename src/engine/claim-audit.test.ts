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

  it("抓体裁/读者失配：客服腔进技术稿、营销腔进通知", () => {
    const customer = auditClaims("API 接口和部署参数见文档。亲，记得给五星好评哦。");
    expect(customer.issues.some((x) => x.code === "register-mismatch")).toBe(true);

    const marketing = auditClaims("请各部门于周五前回执。本项目将赋能业务闭环。");
    expect(marketing.issues.some((x) => x.code === "register-mismatch")).toBe(true);
  });

  it("对照改写稿检查引用丢失、新增和漂移", () => {
    const lost = auditClaims("结论成立[1]。", { against: "结论成立。" });
    expect(lost.issues.some((x) => x.code === "citation-lost" && x.severity === "high")).toBe(true);

    const added = auditClaims("结论成立。", { against: "结论成立[2]。" });
    expect(added.issues.some((x) => x.code === "citation-added")).toBe(true);

    const drift = auditClaims("原句支持[1]。", { against: "完全不同的结论也支持[1]。" });
    expect(drift.issues.some((x) => x.code === "citation-drift")).toBe(true);
  });

  it("有参考文献段时不报 citation-unbound", () => {
    const ok = auditClaims("结论成立[1]。\n\n参考文献\n[1] 某研究，2026。");
    expect(ok.issues.some((x) => x.code === "citation-unbound")).toBe(false);
  });

  it("有引用但没有参考文献段时报 citation-unbound", () => {
    const r = auditClaims("结论成立[1]。");
    expect(r.issues.some((x) => x.code === "citation-unbound")).toBe(true);
  });

  it("长证据会截断并带省略号", () => {
    const r = auditClaims("业内人士普遍认为，" + "这是一段用于拉长证据的补充说明，".repeat(3));
    const issue = r.issues.find((x) => x.code === "vague-attribution");
    expect(issue?.evidence.endsWith("…")).toBe(true);
    expect(issue?.evidence.length).toBeLessThanOrEqual(47);
  });

  it("空文本不崩，也不报告", () => {
    const r = auditClaims("");
    expect(r.issues).toEqual([]);
    expect(r.stats).toEqual({ chars: 0, paragraphs: 0, sentences: 0 });
  });

  it("正式稿里出现多处口语词时报 register-mismatch", () => {
    const r = auditClaims("本文依据条款作出说明。说白了，其实这事挺简单吧。");
    expect(r.issues.some((x) => x.code === "register-mismatch" && /口语腔/.test(x.message))).toBe(
      true,
    );
  });

  it("多引用漂移只报前三条，避免刷屏", () => {
    const r = auditClaims("甲[1] 乙[2] 丙[3] 丁[4]。", { against: "戊[1] 己[2] 庚[3] 辛[4]。" });
    expect(r.issues.filter((x) => x.code === "citation-drift")).toHaveLength(3);
  });

  it("极短引用句也能判漂移，不因 4-gram 为空而崩", () => {
    const r = auditClaims("甲[1]。", { against: "乙[1]。" });
    expect(r.issues.some((x) => x.code === "citation-drift")).toBe(true);
  });

  it("引用句原样保留时不报 citation-drift", () => {
    const r = auditClaims("原句支持[1]。", { against: "原句支持[1]。" });
    expect(r.issues.some((x) => x.code === "citation-drift")).toBe(false);
  });

  it("干净文本不报告", () => {
    const r = auditClaims("团队周三完成了导出功能。测试覆盖 12 个场景，周五上线。");
    expect(r.issues).toEqual([]);
    expect(r.verdict).toContain("未发现");
  });
});
