import { describe, expect, it } from "vitest";
import { humanize } from "./humanize";
import { humanizeBestOf } from "./humanize-bestof";
import { editScopeViolations } from "./edit-scope";
import { sameSentenceBoundaries } from "./sentence-boundary";
import { splitParasOutsideFences } from "./text-shield";
import type { EditScopeReport } from "./humanize";
import type { RewriteGateReport } from "./rewrite-gate";

const CLICHE = "值得注意的是，综上所述，毋庸置疑。";
const LONG_PARA =
  "随着数字化转型不断推进，企业内部的协作方式正在发生深刻变化。" +
  "值得注意的是，跨部门信息流转仍然存在不少堵点，需要通过制度和技术手段协同解决。" +
  "综上所述，团队应当建立清晰的责任边界，并且持续优化流程细节，以提升整体执行效率。" +
  "毋庸置疑，只有把数据治理和人员培训结合起来，才能真正形成可持续的运营能力。";
const MULTI_PARA = LONG_PARA + "\n\n" + LONG_PARA.replace("随着", "在") + "\n\n" + "收尾说明。";

const paraCount = (s: string) => splitParasOutsideFences(s).filter((p) => p.trim()).length;

describe("编辑范围契约接入 humanize（v0.9.97 第九轮）", () => {
  it("低强度 0.3 与显式 preserve 路径不再绕过 rewriteGate", () => {
    for (const opts of [
      { intensity: 0.3, sentenceBoundary: "preserve" as const },
      { intensity: 0.3 },
    ]) {
      let gate: RewriteGateReport | undefined;
      const out = humanize(CLICHE, {
        ...opts,
        seed: 42,
        style: "plain",
        onRewriteGate: (g) => {
          gate = g;
        },
      });
      expect(gate?.action, JSON.stringify(opts)).toBe("rollback");
      expect(out).toBe(CLICHE);
    }
  });

  it("显式 preserve 高强度下同样受门禁保护", () => {
    let gate: RewriteGateReport | undefined;
    const out = humanize(CLICHE, {
      intensity: 0.9,
      sentenceBoundary: "preserve",
      seed: 42,
      style: "plain",
      onRewriteGate: (g) => {
        gate = g;
      },
    });
    expect(gate?.action).toBe("rollback");
    expect(out).toBe(CLICHE);
  });

  it("bounded：主流程若拆段/删句则回退逐句保边界稿，并回报 onEditScope", () => {
    let scope: EditScopeReport | undefined;
    const out = humanize(MULTI_PARA, {
      intensity: 0.9,
      seed: 1,
      style: "plain",
      editScope: "bounded",
      onEditScope: (r) => {
        scope = r;
      },
    });
    expect(scope?.scope).toBe("bounded");
    expect(scope?.enforced).toBe(true);
    expect(scope?.ok).toBe(false);
    expect(scope?.fallback).toBe("preserve");
    expect(out).not.toBe(MULTI_PARA);
    expect(editScopeViolations(MULTI_PARA, out, "bounded")).toEqual([]);
    expect(paraCount(out)).toBe(paraCount(MULTI_PARA));
  });

  it("in-place：忽略 structural 重排开关，句界、段落与句序全部保持不变", () => {
    let scope: EditScopeReport | undefined;
    const structuralApplied: boolean[] = [];
    const out = humanize(MULTI_PARA, {
      intensity: 0.9,
      seed: 1,
      style: "plain",
      structural: true,
      editScope: "in-place",
      onStructuralApplied: (v) => structuralApplied.push(v),
      onEditScope: (r) => {
        scope = r;
      },
    });
    expect(structuralApplied).not.toContain(true);
    expect(scope?.scope).toBe("in-place");
    expect(scope?.enforced).toBe(true);
    expect(out).not.toBe(MULTI_PARA);
    expect(sameSentenceBoundaries(MULTI_PARA, out)).toBe(true);
    expect(splitParasOutsideFences(out).filter((p) => p.trim()).length).toBe(
      splitParasOutsideFences(MULTI_PARA).filter((p) => p.trim()).length,
    );
    expect(editScopeViolations(MULTI_PARA, out, "in-place")).toEqual([]);
  });

  it("humanizeBestOf 只在最终中选稿回调一次 onEditScope，交付稿满足范围契约", () => {
    const reports: EditScopeReport[] = [];
    const res = humanizeBestOf(MULTI_PARA, {
      intensity: 0.9,
      seed: 1,
      style: "plain",
      candidates: 4,
      editScope: "in-place",
      onEditScope: (r) => reports.push(r),
    });
    expect(reports).toHaveLength(1);
    expect(reports[0].scope).toBe("in-place");
    expect(reports[0].enforced).toBe(true);
    expect(editScopeViolations(MULTI_PARA, res.text, "in-place")).toEqual([]);
  });

  it("默认 structural 输出保持旧行为（不启用范围兜底）", () => {
    const legacy = humanize(MULTI_PARA, { intensity: 0.9, seed: 1, style: "plain" });
    const explicitStructural = humanize(MULTI_PARA, {
      intensity: 0.9,
      seed: 1,
      style: "plain",
      editScope: "structural",
    });
    expect(explicitStructural).toBe(legacy);
  });
});
