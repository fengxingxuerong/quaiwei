import { describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TSX = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const CLI = path.join(ROOT, "scripts", "humanize-cli.ts");

const LONG_TEXT =
  "这款处理器采用了全新的架构设计，整体性能相比上一代提升了大约百分之四十的水平，功耗方面也有明显改善。" +
  "项目团队需要提前确认交付时间，并且把测试环境和验收标准同步给所有协作方，避免后续出现返工。" +
  "综上所述，数字化转型不仅能够提升企业的运营效率，而且能够帮助组织建立长期的数据能力，因此需要持续推进。";

describe("humanize-cli --report 句子切点计量", () => {
  it("本地路径写入逐篇与总计的 boundaryCuts，LLM/apply-only 不伪造数据", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-boundary-report-"));
    const input = path.join(dir, "in.txt");
    const out = path.join(dir, "out");
    const report = path.join(dir, "report.json");
    fs.writeFileSync(input, LONG_TEXT, "utf8");

    const { stdout } = await execFileAsync(
      process.execPath,
      [
        TSX,
        CLI,
        input,
        "--out",
        out,
        "--force-low-risk",
        "--intensity",
        "0.9",
        "--seed",
        "42",
        "--report",
        report,
      ],
      { cwd: ROOT, timeout: 90_000, maxBuffer: 8 * 1024 * 1024 },
    );
    expect(stdout).toContain("完成");

    const parsed = JSON.parse(fs.readFileSync(report, "utf8")) as {
      reports: { boundaryCuts?: { totalCuts: number; byReason: Record<string, number> } }[];
      totals: { boundaryCuts: { totalCuts: number; byReason: Record<string, number> } };
    };
    const cuts = parsed.reports[0].boundaryCuts;
    expect(cuts).toBeDefined();
    expect(cuts!.totalCuts).toBeGreaterThan(0);
    const reasonTotal = Object.values(cuts!.byReason).reduce((a, b) => a + b, 0);
    expect(reasonTotal).toBe(cuts!.totalCuts);
    expect(parsed.totals.boundaryCuts.totalCuts).toBe(cuts!.totalCuts);
    expect(parsed.totals.boundaryCuts.byReason).toEqual(cuts!.byReason);
  }, 120_000);
});
