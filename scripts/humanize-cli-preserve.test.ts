import { describe, expect, it } from "vitest";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TSX = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const CLI = path.join(ROOT, "scripts", "humanize-cli.ts");
const TEXT =
  "值得注意的是，随着人工智能技术的快速发展，数字化办公正在改变企业的协作方式。" +
  "综上所述，这套流程不仅提升了信息传递效率，而且降低了沟通成本，因此需要持续推进。";

async function run(args: string[], timeout = 90_000) {
  return execFileAsync(process.execPath, [TSX, CLI, ...args], {
    cwd: ROOT,
    timeout,
    maxBuffer: 8 * 1024 * 1024,
  });
}

describe("humanize-cli --preserve-sentences", () => {
  it("输出文件保持句末边界数，且仍有换词", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-preserve-cli-"));
    const input = path.join(dir, "in.txt");
    const out = path.join(dir, "out");
    fs.writeFileSync(input, TEXT, "utf8");
    await run([
      input,
      "--out",
      out,
      "--force-low-risk",
      "--intensity",
      "0.9",
      "--seed",
      "20260905",
      "--preserve-sentences",
    ]);
    const outputPath = path.join(out, "in.humanized.txt");
    const text = fs.readFileSync(outputPath, "utf8");
    expect(text).not.toBe(TEXT);
    expect((text.match(/[。！？!?；;]/g) ?? []).length).toBe(
      (TEXT.match(/[。！？!?；;]/g) ?? []).length,
    );
  });

  it("stdin 管道同样消费 preserve，正文不混入诊断", async () => {
    const child = spawn(
      process.execPath,
      [TSX, CLI, "-", "--force-low-risk", "--preserve-sentences"],
      {
        cwd: ROOT,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stdin.write(TEXT);
    child.stdin.end();
    const code = await new Promise<number | null>((resolve) => child.on("close", resolve));
    expect(code).toBe(0);
    const text = stdout.trimEnd();
    expect(text).not.toBe(TEXT);
    expect((text.match(/[。！？!?；;]/g) ?? []).length).toBe(
      (TEXT.match(/[。！？!?；;]/g) ?? []).length,
    );
  });

  it("拒绝未知策略值，退出码 1 且不生成产物", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-preserve-bad-"));
    const input = path.join(dir, "in.txt");
    const out = path.join(dir, "out");
    fs.writeFileSync(input, TEXT, "utf8");
    await expect(
      run([input, "--out", out, "--sentence-boundary", "compact"]),
    ).rejects.toMatchObject({ code: 1 });
    expect(fs.existsSync(out)).toBe(false);
  });

  it("默认不传句界参数：低风险纯散文自动保边界；显式 legacy 仍可退回旧路径", async () => {
    const report =
      "本周我主要负责以下三项工作：首先，完成了运营后台权限模块的梳理与优化，覆盖 3 个角色和 12 个权限点；其次，配合产品团队完成新版本灰度发布，收集用户反馈 27 条；最后，针对重点问题进行了专项复盘，形成了后续改进方向。下周计划继续推进数据看板建设，预计完成 2 个核心指标的接入。";
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-auto-boundary-cli-"));
    const input = path.join(dir, "in.txt");
    fs.writeFileSync(input, report, "utf8");

    const outAuto = path.join(dir, "out-auto");
    await run([
      input,
      "--out",
      outAuto,
      "--force-low-risk",
      "--intensity",
      "0.8",
      "--seed",
      "1",
      "--style",
      "plain",
    ]);
    const autoText = fs.readFileSync(path.join(outAuto, "in.humanized.txt"), "utf8");
    expect((autoText.match(/[。！？!?；;]/g) ?? []).length).toBe(
      (report.match(/[。！？!?；;]/g) ?? []).length,
    );
    expect(autoText).toContain("梳理与优化");

    const outLegacy = path.join(dir, "out-legacy");
    await run([
      input,
      "--out",
      outLegacy,
      "--force-low-risk",
      "--intensity",
      "0.8",
      "--seed",
      "1",
      "--style",
      "plain",
      "--sentence-boundary",
      "legacy",
    ]);
    const legacyText = fs.readFileSync(path.join(outLegacy, "in.humanized.txt"), "utf8");
    expect((legacyText.match(/[。！？!?；;]/g) ?? []).length).toBeGreaterThan(
      (report.match(/[。！？!?；;]/g) ?? []).length,
    );
  });
});
