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
const PARA =
  "随着数字化转型不断推进，企业内部的协作方式正在发生深刻变化。" +
  "值得注意的是，跨部门信息流转仍然存在不少堵点，需要通过制度和技术手段协同解决。" +
  "综上所述，团队应当建立清晰的责任边界，并且持续优化流程细节，以提升整体执行效率。" +
  "毋庸置疑，只有把数据治理和人员培训结合起来，才能真正形成可持续的运营能力。";
const TEXT = PARA + "\n\n" + PARA.replace("随着", "在") + "\n\n" + "收尾说明。";

async function run(args: string[], timeout = 90_000) {
  return execFileAsync(process.execPath, [TSX, CLI, ...args], {
    cwd: ROOT,
    timeout,
    maxBuffer: 8 * 1024 * 1024,
  });
}

const paraCount = (s: string) =>
  s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean).length;

describe("humanize-cli --edit-scope", () => {
  it("bounded 文件处理保持段落数，--report 记录 editScope 契约", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-scope-cli-"));
    const input = path.join(dir, "in.txt");
    const out = path.join(dir, "out");
    const report = path.join(dir, "report.json");
    fs.writeFileSync(input, TEXT, "utf8");
    await run([
      input,
      "--out",
      out,
      "--force-low-risk",
      "--intensity",
      "0.9",
      "--seed",
      "1",
      "--edit-scope",
      "bounded",
      "--structural",
      "--report",
      report,
    ]);
    const text = fs.readFileSync(path.join(out, "in.humanized.txt"), "utf8");
    expect(text).not.toBe(TEXT);
    expect(paraCount(text)).toBe(paraCount(TEXT));
    const rep = JSON.parse(fs.readFileSync(report, "utf8"));
    const item = rep.reports?.[0] ?? rep.files?.[0] ?? rep[0];
    expect(item.editScope.scope).toBe("bounded");
    expect(item.editScope.enforced).toBe(true);
    expect(item.editScope.ok).toBe(false);
    expect(item.editScope.fallback).toBe("preserve");
    expect(item.structuralApplied).not.toBe(true);
  });

  it("stdin 消费 in-place：句界数量不变，stdout 不混入诊断", async () => {
    const child = spawn(
      process.execPath,
      [
        TSX,
        CLI,
        "-",
        "--force-low-risk",
        "--intensity",
        "0.9",
        "--seed",
        "1",
        "--edit-scope",
        "in-place",
      ],
      { cwd: ROOT, stdio: ["pipe", "pipe", "pipe"] },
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
    expect(paraCount(text)).toBe(paraCount(TEXT));
  });

  it("拒绝未知范围值，退出码 1 且不生成产物", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-scope-bad-"));
    const input = path.join(dir, "in.txt");
    const out = path.join(dir, "out");
    fs.writeFileSync(input, TEXT, "utf8");
    await expect(run([input, "--out", out, "--edit-scope", "free"])).rejects.toMatchObject({
      code: 1,
    });
    expect(fs.existsSync(out)).toBe(false);
  });
});
