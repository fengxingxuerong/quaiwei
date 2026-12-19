/**
 * v0.9.95：CLI 面向 AI/脚本的新调用面端到端测试
 *   · stdin + --api（LLM 通道走 stdin）
 *   · --long-check [--against]（长文体检 JSON）
 *   · --sentence-review --against [--restore]（逐句审阅 JSON）
 *   · --plain-writing（精简书面表达：stdin 与文件落盘）
 *   · `batch` 子命令（JSON 进 / JSON 出）
 * 不走 mock 引擎；LLM 通道用本地 127.0.0.1 mock 网关（不碰外网、不用真 Key）。
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TSX = path.join(ROOT, "node_modules", "tsx", "dist", "cli.mjs");
const CLI = path.join(ROOT, "scripts", "humanize-cli.ts");

interface RunResult {
  stdout: string;
  stderr: string;
  code: number;
}

function resolveBash(): string {
  const explicit = process.env.QUAIWEI_BASH?.trim();
  if (explicit) return explicit;
  if (process.platform !== "win32") return "bash";
  const candidates = [
    "C:\\Program Files\\Git\\bin\\bash.exe",
    "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
    "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, "Programs", "Git", "bin", "bash.exe")
      : "",
  ];
  return candidates.find((p) => p && fs.existsSync(p)) ?? "bash";
}
const BASH = resolveBash();

async function runCli(argv: string[], input: string): Promise<RunResult> {
  const script = 'printf %s "$CLI_STDIN" | "$NODE_BIN" "$TSX_BIN" "$CLI_BIN" "$@"';
  try {
    const { stdout, stderr } = await execFileAsync(BASH, ["-c", script, "ai-humanizer", ...argv], {
      env: {
        ...process.env,
        CLI_STDIN: input,
        NODE_BIN: process.execPath,
        TSX_BIN: TSX,
        CLI_BIN: CLI,
      },
      cwd: ROOT,
      timeout: 90_000,
      maxBuffer: 8 * 1024 * 1024,
    });
    return { stdout, stderr, code: 0 };
  } catch (e) {
    const err = e as Error & { code?: number; stderr?: string; stdout?: string };
    return { stdout: err.stdout ?? "", stderr: err.stderr ?? "", code: err.code ?? 1 };
  }
}

const AI_TEXT =
  "本文首先阐述了人工智能技术的发展现状，其次分析了其在各行各业中的广泛应用。综上所述，人工智能技术具有广阔的发展前景，值得我们高度重视。";

const LONG = [
  "一、总体情况",
  "本季度，公司围绕重点任务，坚持高位推动，一是强化顶层设计，持续完善工作机制，二是聚焦关键环节，不断完善制度体系，三是压实工作责任，确保各项部署落地见效。",
  "同时，在快速迭代的行业背景下，团队通过系统性的实践，进一步赋能了组织协同。",
  "综上所述，这一系列举措不仅提升了交付效率，更标志着研发体系迈入了新的阶段。",
].join("\n\n");

describe("CLI --long-check（长文体检 JSON）", () => {
  it("stdin 输入：输出四项指标、目标段与 summary", async () => {
    const r = await runCli(["--long-check"], LONG);
    expect(r.code).toBe(0);
    const j = JSON.parse(r.stdout);
    expect(j.targets).toHaveLength(1);
    const m = j.targets[0].metrics;
    expect(m.templateMarkers).toBeGreaterThan(0);
    expect(typeof m.proxyScore).toBe("number");
    expect(typeof m.registerIndex).toBe("number");
    expect(Array.isArray(m.targets)).toBe(true);
    expect(m.targets.length).toBeGreaterThan(0);
    expect(j.targets[0].summary).toContain("长文门槛");
    expect(j.against).toBeUndefined();
  }, 60_000);

  it("--against 给出改写前后 delta（deltaVsFirst）", async () => {
    const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "quaiwei-long-"));
    const orig = path.join(dir, "orig.txt");
    const draft = path.join(dir, "draft.txt");
    fs.writeFileSync(orig, LONG, "utf8");
    fs.writeFileSync(
      draft,
      "一、总体情况\n\n本季度公司抓了几件重点工作，设计、机制和责任安排都落了地。",
      "utf8",
    );
    try {
      const r = await runCli(["--long-check", orig, "--against", draft], "");
      expect(r.code).toBe(0);
      const j = JSON.parse(r.stdout);
      expect(j.targets[0].label).toBe("orig.txt");
      expect(j.against.label).toBe("draft.txt");
      const tm = j.against.deltaVsFirst.find(
        (d: { metric: string }) => d.metric === "templateMarkers",
      );
      expect(tm.delta).toBe(tm.after - tm.before);
      expect(tm.delta).toBeLessThan(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("CLI --sentence-review（逐句审阅 JSON）", () => {
  const ORIG = "第一句保持不变。团队完成了验收工作。";
  const DRAFT = "第一句保持不变。团队完成了全面验收工作。";

  it("对齐原稿与改写稿，--restore 全选复现原文", async () => {
    const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "quaiwei-review-"));
    const orig = path.join(dir, "orig.txt");
    const draft = path.join(dir, "draft.txt");
    fs.writeFileSync(orig, ORIG, "utf8");
    fs.writeFileSync(draft, DRAFT, "utf8");
    try {
      const r0 = await runCli(["--sentence-review", orig, "--against", draft], "");
      expect(r0.code).toBe(0);
      const j = JSON.parse(r0.stdout);
      expect(j.total).toBeGreaterThanOrEqual(1);
      expect(j.changed).toBeGreaterThanOrEqual(1);
      expect(j.composedText).toBe(DRAFT);
      const all = j.groups.map((g: { index: number }) => g.index).join(",");
      const r1 = await runCli(
        ["--sentence-review", orig, "--against", draft, "--restore", all],
        "",
      );
      expect(r1.code).toBe(0);
      expect(JSON.parse(r1.stdout).composedText).toBe(ORIG);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it("缺 --against → 退出码 1 并说明用法", async () => {
    const r = await runCli(["--sentence-review", "-"], ORIG);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("--against");
  }, 60_000);

  it("--restore 越界 → 退出码 1 并报越界", async () => {
    const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "quaiwei-review-"));
    const orig = path.join(dir, "orig.txt");
    const draft = path.join(dir, "draft.txt");
    fs.writeFileSync(orig, ORIG, "utf8");
    fs.writeFileSync(draft, DRAFT, "utf8");
    try {
      const r = await runCli(
        ["--sentence-review", orig, "--against", draft, "--restore", "99"],
        "",
      );
      expect(r.code).toBe(1);
      expect(r.stderr).toContain("越界");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("CLI --plain-writing（精简书面表达）", () => {
  it("stdin：吐精简稿到 stdout，诊断到 stderr", async () => {
    const r = await runCli(["--plain-writing"], "我们对仓库进行了检查。");
    expect(r.code).toBe(0);
    expect(r.stdout.trim()).toBe("我们检查了仓库。");
    expect(r.stderr).toContain("精简书面表达");
  }, 60_000);

  it("文件模式：按 --out 落盘并保留 --suffix", async () => {
    const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "quaiwei-plain-"));
    const out = path.join(dir, "out");
    fs.writeFileSync(path.join(dir, "a.txt"), "我们对仓库进行了检查。", "utf8");
    try {
      const r = await runCli(["--plain-writing", dir, "--out", out], "");
      expect(r.code).toBe(0);
      expect(fs.readFileSync(path.join(out, "a.humanized.txt"), "utf8")).toBe("我们检查了仓库。");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("CLI batch 子命令（JSON 进 / JSON 出）", () => {
  it("stdin 喂 {items:[{id,text}]}：逐篇返回改后正文与分数", async () => {
    const payload = JSON.stringify({
      items: [
        { id: "a", text: AI_TEXT },
        { id: "b", text: "打开软件，在设置里登录账号。" },
      ],
    });
    const r = await runCli(["batch"], payload);
    expect(r.code).toBe(0);
    const j = JSON.parse(r.stdout);
    expect(j.engine).toBe("local");
    expect(j.count).toBe(2);
    expect(j.results).toHaveLength(2);
    expect(j.results[0].id).toBe("a");
    expect(j.results[0].text).not.toBe(AI_TEXT);
    expect(j.results[0].fidelityPass).toBe(true);
    expect(typeof j.results[0].scoreBefore).toBe("number");
    expect(j.results[1].id).toBe("b");
  }, 60_000);

  it("错误输入：非法 JSON / 空数组 → 退出码 1", async () => {
    const bad = await runCli(["batch"], "{not json");
    expect(bad.code).toBe(1);
    expect(bad.stderr).toContain("不是合法 JSON");
    const empty = await runCli(["batch"], "[]");
    expect(empty.code).toBe(1);
    expect(empty.stderr).toContain("至少 1 篇");
  }, 60_000);

  it("batch + --api → 明确拒绝（只走本地引擎）", async () => {
    const r = await runCli(["batch", "--api"], JSON.stringify([AI_TEXT]));
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("只走本地引擎");
  }, 60_000);

  it("低收益风险稿默认原样退回（skippedLowRisk=true）；--force-low-risk 才改写", async () => {
    const human =
      "昨天下午去修了那台用了快六年的老笔记本。店里师傅拆开后盖，吹了半天灰，说风扇轴承有点响，换一个要180，我想了想还是换了。回来路上顺便买了杯美式，18块钱，味道一般，不过好歹没有踩雷。晚上把系统重装了一下，开机从原来的一分多钟缩到二十来秒，感觉这钱花得还行。";
    const payload = JSON.stringify([{ id: "h", text: human }]);
    const r = await runCli(["batch"], payload);
    expect(r.code).toBe(0);
    const j = JSON.parse(r.stdout);
    expect(j.skippedLowRisk).toBe(1);
    expect(j.results[0].lowYieldRisk).toBe(true);
    expect(j.results[0].skippedLowRisk).toBe(true);
    expect(j.results[0].text).toBe(human);
    expect(j.results[0].changed).toBe(false);

    const forced = await runCli(["batch", "--force-low-risk"], payload);
    expect(forced.code).toBe(0);
    const fj = JSON.parse(forced.stdout);
    expect(fj.skippedLowRisk).toBe(0);
    expect(fj.results[0].skippedLowRisk).toBe(false);
    expect(fj.results[0].text).not.toBe(human);
  }, 60_000);
});

describe("CLI stdin + --api（LLM 通道）", () => {
  let server: http.Server;
  let baseUrl = "";
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [
              {
                // 原文「值得我们」会被 prepareAutoPins 钉成 ⟦逐字保留Q0⟧，模型输出必须原样带回
                message: {
                  content:
                    "这段文字讲的是人工智能的现状和它在各个领域的使用，前景不错，值得⟦逐字保留Q0⟧重视。",
                },
              },
            ],
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  }, 30_000);
  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("stdin 走单轮 LLM 改写：正文 stdout、诊断 stderr、engine=llm", async () => {
    const r = await runCli(
      [
        "-",
        "--api",
        "--base-url",
        baseUrl,
        "--api-key",
        "sk-test",
        "--model",
        "mock-model",
        "--no-deep",
      ],
      AI_TEXT,
    );
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("人工智能的现状");
    expect(r.stdout).toContain("值得我们重视");
    expect(r.stdout).not.toContain("⟦逐字保留");
    expect(r.stdout).not.toContain("✅");
    expect(r.stderr).toContain("stdin LLM 通道");
    expect(r.stderr).toContain("engine=llm");
  }, 60_000);

  it("v0.9.98 BUG-01/02：--notes 在前且省略位置参数时 stdin 仍作为 AI 草稿（不再把笔记当草稿）", async () => {
    const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "quaiwei-notes-stdin-"));
    const notes =
      "作者笔记：去年十月小区加装电梯征求意见，三楼以上都同意，一楼二楼担心采光和噪音。";
    const draft =
      "值得注意的是，随着城市化进程的不断推进，老旧小区加装电梯已经成为重要的民生工程。综上所述，这一举措不仅能够提升居民的幸福感，更能够促进社区的和谐发展。";
    const notesFile = path.join(dir, "notes.txt");
    fs.writeFileSync(notesFile, notes, "utf8");
    let captured = "";
    const srv = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        captured += body;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: "模拟成稿：电梯的事，楼上楼下各有顾虑。" } }],
          }),
        );
      });
    });
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${(srv.address() as { port: number }).port}/v1`;
    try {
      const r = await runCli(
        [
          "--notes",
          notesFile,
          "--api",
          "--base-url",
          url,
          "--api-key",
          "sk-test",
          "--model",
          "mock-model",
          "--no-deep",
        ],
        draft,
      );
      expect(r.code).toBe(0);
      expect(r.stderr).toContain(`作者材料 ${notes.length} 字`);
      expect(r.stderr).toContain(`AI 草稿 ${draft.length} 字`);
      expect(captured).toContain("城市化进程的不断推进");
      expect(captured).toContain("加装电梯");
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
