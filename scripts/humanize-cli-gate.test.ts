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

const AI_TEXT =
  "值得注意的是，随着人工智能技术的快速发展，AI 写作工具应运而生。综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本。然而，技术的变革也带来了一系列值得关注的挑战。与此同时，如何平衡创新与风险，成为至关重要的课题。";

async function run(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const r = await execFileAsync(process.execPath, [TSX, CLI, ...args], {
      cwd: ROOT,
      timeout: 90_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { code: 0, stdout: r.stdout, stderr: r.stderr };
  } catch (e) {
    const err = e as { code?: number; stdout?: string; stderr?: string };
    return { code: err.code ?? 1, stdout: err.stdout ?? "", stderr: err.stderr ?? "" };
  }
}

describe("humanize-cli --gate 门禁", () => {
  it("产出低于阈值通过，高于阈值退出码 1；只比较 detectAI", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-gate-"));
    const input = path.join(dir, "in.txt");
    const out = path.join(dir, "out");
    fs.writeFileSync(input, AI_TEXT, "utf8");

    const pass = await run([input, "--out", out, "--gate", "99", "--force-low-risk"]);
    expect(pass.code).toBe(0);
    expect(pass.stdout).toContain("门禁通过");

    const fail = await run([
      input,
      "--out",
      path.join(dir, "out2"),
      "--gate",
      "0",
      "--force-low-risk",
    ]);
    expect(fail.code).toBe(1);
    expect(fail.stderr).toContain("门禁未过");
  }, 120_000);

  it("--detect-only 按审题分门禁，不改稿", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-gate-detect-"));
    const input = path.join(dir, "in.txt");
    fs.writeFileSync(input, AI_TEXT, "utf8");
    const r = await run([input, "--detect-only", "--gate", "0"]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("门禁未过");
    expect(r.stdout).toContain("审题模式");
  }, 120_000);
});
