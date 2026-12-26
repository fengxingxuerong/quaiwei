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

describe("humanize-cli --audit-claims", () => {
  it("只报告声明层问题，带保护条件，不落盘", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-claim-audit-"));
    const input = path.join(dir, "in.txt");
    fs.writeFileSync(
      input,
      "业内人士普遍认为，这项技术会改变行业。\n\n综上所述，未来可期，让我们携手开创新篇章。",
      "utf8",
    );
    const r = await run([input, "--audit-claims"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("声明审计");
    expect(r.stdout).toContain("vague-attribution");
    expect(r.stdout).toContain("保护：");
    expect(fs.readdirSync(dir)).toEqual(["in.txt"]);
  }, 120_000);

  it("模型残留算 high，退出码 2", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-claim-residue-"));
    const input = path.join(dir, "in.txt");
    fs.writeFileSync(input, "作为一个 AI，我的知识截止到 2024 年。", "utf8");
    const r = await run([input, "--audit-claims"]);
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("source-residue");
  }, 120_000);

  it("--against 抓证据强度翻转", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-claim-certainty-"));
    const input = path.join(dir, "in.txt");
    const against = path.join(dir, "against.txt");
    fs.writeFileSync(input, "测试尚未完成。", "utf8");
    fs.writeFileSync(against, "测试已经完成。", "utf8");
    const r = await run([input, "--audit-claims", "--against", against]);
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("certainty-strengthened");
  }, 120_000);

  it("--against 抓「才…」结论否定反转", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-claim-polarity-"));
    const input = path.join(dir, "in.txt");
    const against = path.join(dir, "against.txt");
    fs.writeFileSync(
      input,
      "企业只有组织架构、技术能力和数据文化三个维度协同发力，才能真正释放数据的价值。",
      "utf8",
    );
    fs.writeFileSync(
      against,
      "组织架构、技术能力和数据文化三个得一起转起来，数据的价值才出不来。",
      "utf8",
    );
    const r = await run([input, "--audit-claims", "--against", against]);
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("polarity-flipped");
  }, 120_000);

  it("--against 对照改写稿，引用丢失算 high", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-claim-citation-"));
    const input = path.join(dir, "in.txt");
    const against = path.join(dir, "against.txt");
    fs.writeFileSync(input, "结论成立[1]。", "utf8");
    fs.writeFileSync(against, "结论成立。", "utf8");
    const r = await run([input, "--audit-claims", "--against", against]);
    expect(r.code).toBe(2);
    expect(r.stdout).toContain("citation-lost");
  }, 120_000);
});
