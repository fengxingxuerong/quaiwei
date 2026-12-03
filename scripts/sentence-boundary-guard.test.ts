import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { humanize } from "../src/engine/humanize.ts";
import { createBoundaryLedger } from "../src/engine/sentence-boundary.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIGRATED = [
  "src/engine/shuffle/burstiness.ts",
  "src/engine/shuffle/structure.ts",
  "src/engine/humanize-enhancement-apply.ts",
];

describe("句子边界统一提交入口", () => {
  it("已迁移模块不再直接用 slice + 句号提交切点", () => {
    for (const rel of MIGRATED) {
      const source = fs.readFileSync(path.join(ROOT, rel), "utf8");
      expect(source, rel).not.toMatch(/\.slice\([^\n]*\)\.trim\(\)\s*\+\s*"。"/);
      expect(source, rel).not.toMatch(/\bfront\s*\+\s*"。"/);
    }
  });

  it("真实主流程把多个阶段的切点记到同一账本", () => {
    const text =
      "这款处理器采用了全新的架构设计，整体性能相比上一代提升了大约百分之四十的水平，功耗方面也有明显改善。" +
      "项目团队需要提前确认交付时间，并且把测试环境和验收标准同步给所有协作方，避免后续出现返工。" +
      "综上所述，数字化转型不仅能够提升企业的运营效率，而且能够帮助组织建立长期的数据能力，因此需要持续推进。";
    const ledger = createBoundaryLedger();
    humanize(text, { intensity: 0.9, seed: 42, boundaryLedger: ledger });
    expect(ledger.cuts.length).toBeGreaterThan(0);
    for (const cut of ledger.cuts) {
      expect(cut.reason).toMatch(
        /^(connector|long-sentence|segment-rhythm|global-rhythm|avg-length|final-cv)$/,
      );
      expect(Number.isInteger(cut.cutIndex)).toBe(true);
    }
  });
});
