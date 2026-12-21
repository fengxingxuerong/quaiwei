import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  commandPrepare,
  commandScore,
  main,
  mechanicalStats,
  parseCsv,
  scoreRatings,
  serializeRatings,
  type BlindKeyEntry,
  type MechanicalRow,
  type MetaFile,
  type RatingRow,
} from "./holdout-eval.ts";

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const tmpDirs: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const d of tmpDirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

function makeTmp(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "holdout-test-"));
  tmpDirs.push(d);
  return d;
}

function setupCorpus() {
  const root = makeTmp();
  const corpus = path.join(root, "corpus");
  const run = path.join(root, "run");
  fs.mkdirSync(path.join(corpus, "probes"), { recursive: true });
  fs.writeFileSync(
    path.join(corpus, "meta.json"),
    JSON.stringify({
      version: 1,
      items: [
        { id: "HE-01", genre: "客服回复", channel: "客服", focus: "套话", chars: 10 },
        { id: "HE-02", genre: "朋友圈", channel: "社交", focus: "克制", chars: 10 },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(corpus, "probes", "HE-01.md"),
    "感谢您的反馈，我们非常重视，共处理 3 条问题。",
  );
  fs.writeFileSync(path.join(corpus, "probes", "HE-02.md"), "周末去公园走了一圈，风不大。");
  return { root, corpus, run };
}

const baseRow = (over: Partial<RatingRow> = {}): RatingRow => ({
  sample_id: "HE-01",
  a_natural: "4",
  a_fidelity: "5",
  a_ai_tone: "4",
  a_errors: "0",
  b_natural: "3",
  b_fidelity: "4",
  b_ai_tone: "2",
  b_errors: "1",
  preference: "A",
  notes: "",
  ...over,
});

const meta: MetaFile = {
  version: 1,
  items: [
    { id: "HE-01", genre: "小红书种草", channel: "社交平台", focus: "营销腔", chars: 100 },
    { id: "HE-02", genre: "客服回复", channel: "在线客服", focus: "客服套话", chars: 100 },
  ],
};

describe("holdout-eval：CSV 与机械检查", () => {
  it("评分表序列化后可原样解析（含逗号/引号 notes）", () => {
    const rows = [
      baseRow({ notes: '读起来顺了, 但 "关键数字" 丢了' }),
      baseRow({ sample_id: "HE-02" }),
    ];
    const parsed = parseCsv(serializeRatings(rows));
    expect(parsed).toHaveLength(2);
    expect(parsed[0].notes).toBe('读起来顺了, 但 "关键数字" 丢了');
    expect(parsed[1].sample_id).toBe("HE-02");
  });

  it("机械保真能查出数字/行内代码/标题列表丢失与门禁", () => {
    const original = "# 标题\n\n- 共 200 篇，执行 `git push`。\n- 详见 https://example.com/a";
    const rewritten = "标题\n\n- 共 20 篇，执行 git push。\n- 详见 https://example.com/a";
    const m = mechanicalStats("HE-01", original, rewritten, {
      rewriteGate: { action: "review", change: { rate: 33 } },
    });
    expect(m.numbersMissing).toContain("200");
    expect(m.codeSpansMissing).toEqual(["`git push`"]);
    expect(m.headingKept).toBe(false);
    expect(m.listMarkersIn).toBe(2);
    expect(m.listMarkersOut).toBe(2);
    expect(m.fidelityOk).toBe(false);
    expect(m.gate).toBe("review");
  });

  it("数字齐全、代码保留、结构不变时 fidelityOk", () => {
    const original = "版本 0.9.98 支持一次导出 200 篇，执行 `git revert a1b2c3d`。";
    const rewritten = "0.9.98 版本能一次导出 200 篇，需执行 `git revert a1b2c3d`。";
    const m = mechanicalStats("HE-01", original, rewritten);
    expect(m.fidelityOk).toBe(true);
    expect(m.charsOut).toBeGreaterThan(0);
  });
});

describe("holdout-eval：盲评映射与汇总", () => {
  it("按 blind key 把 A/B 映射回原稿/改写稿并计算配对差值", () => {
    const key: Record<string, BlindKeyEntry> = {
      // HE-01：A=原稿，B=改写稿；A 自然度 4 / 改写稿 3
      "HE-01": { aIs: "original", originalChars: 10, rewrittenChars: 10 },
      // HE-02：A=改写稿，B=原稿；A 自然度 5 / 原稿 3
      "HE-02": { aIs: "rewritten", originalChars: 10, rewrittenChars: 10 },
    };
    const rows = [
      baseRow({ preference: "A" }), // HE-01: A 胜 → 原稿胜
      baseRow({
        sample_id: "HE-02",
        a_natural: "5",
        a_fidelity: "5",
        a_ai_tone: "5",
        a_errors: "0",
        b_natural: "3",
        b_fidelity: "5",
        b_ai_tone: "3",
        b_errors: "0",
        preference: "A", // HE-02: A 胜 → 改写稿胜
      }),
    ];
    const { summary, missing, invalid } = scoreRatings(rows, key, meta);
    expect(invalid).toEqual([]);
    expect(missing).toEqual([]);
    expect(summary.completed).toBe(2);
    expect(summary.original.naturalMean).toBe(3.5);
    expect(summary.rewritten.naturalMean).toBe(4);
    expect(summary.delta.natural).toBe(0.5);
    expect(summary.preference).toEqual({
      rewrittenWins: 1,
      originalWins: 1,
      ties: 0,
      winRate: 0.5,
    });
  });

  it("空白行记为 missing，格式错误记为 invalid", () => {
    const key: Record<string, BlindKeyEntry> = {
      "HE-01": { aIs: "original", originalChars: 10, rewrittenChars: 10 },
      "HE-02": { aIs: "rewritten", originalChars: 10, rewrittenChars: 10 },
    };
    const rows = [
      baseRow({
        a_natural: "",
        a_fidelity: "",
        a_ai_tone: "",
        a_errors: "",
        b_natural: "",
        b_fidelity: "",
        b_ai_tone: "",
        b_errors: "",
        preference: "",
      }),
      baseRow({ sample_id: "HE-02", preference: "C" }),
    ];
    const { summary, missing, invalid } = scoreRatings(rows, key, meta);
    expect(summary.completed).toBe(0);
    expect(missing).toEqual(["HE-01"]);
    expect(invalid.join("\n")).toContain('preference="C"');
  });
});

describe("holdout-eval：边界与回退", () => {
  it("空字符串、BOM/CRLF、缺列与短行都按可解析/可报错处理", () => {
    expect(parseCsv("")).toEqual([]);
    const csv = "\uFEFFsample_id,a_natural\r\nHE-01,4\r\n,,\r\n";
    const rows = parseCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].a_natural).toBe("4");
    expect(rows[0].b_natural).toBe("");
    expect(rows[0].preference).toBe("");
  });

  it("机械检查在无报告、URL 丢失、列表变化、无数字/代码时给出对应结果", () => {
    const noReport = mechanicalStats("HE-09", "共 2 项。", "共 2 项。");
    expect(noReport.changedRate).toBeNull();
    expect(noReport.gate).toBe("unknown");
    expect(noReport.fidelityOk).toBe(true);

    const bad = mechanicalStats(
      "HE-10",
      "访问 https://example.com/a、https://example.com/b。\n1. 第一项\n2. 第二项",
      "访问 https://example.com/a。\n1. 第一项",
    );
    expect(bad.urlsMissing).toEqual(["https://example.com/b"]);
    expect(bad.listMarkersIn).toBe(2);
    expect(bad.listMarkersOut).toBe(1);
    expect(bad.fidelityOk).toBe(false);

    const empty = mechanicalStats("HE-11", "没有数字和代码。", "没有数字和代码。");
    expect(empty.numbersMissing).toEqual([]);
    expect(empty.codeSpansMissing).toEqual([]);
    expect(empty.urlsMissing).toEqual([]);
    expect(empty.fidelityOk).toBe(true);
  });

  it("评分表里的未知样本、非法硬伤数、非法分数都归入 invalid", () => {
    const key: Record<string, BlindKeyEntry> = {
      "HE-01": { aIs: "original", originalChars: 10, rewrittenChars: 10 },
    };
    const unknown = scoreRatings([baseRow({ sample_id: "HE-XX" })], key, meta);
    expect(unknown.invalid.join("\n")).toContain("不在盲评 key");

    const badErrors = scoreRatings([baseRow({ a_errors: "-1" })], key, meta);
    expect(badErrors.invalid.join("\n")).toContain("errors=");

    const badScore = scoreRatings([baseRow({ a_ai_tone: "abc" })], key, meta);
    expect(badScore.invalid.join("\n")).toContain("a_ai_tone=");

    const badFidelity = scoreRatings([baseRow({ b_fidelity: "0" })], key, meta);
    expect(badFidelity.invalid.join("\n")).toContain("b_fidelity=");
  });

  it("全空表且没有已填条目时返回 completed=0 与完整 missing", () => {
    const key: Record<string, BlindKeyEntry> = {
      "HE-01": { aIs: "original", originalChars: 10, rewrittenChars: 10 },
    };
    const blank: RatingRow = {
      sample_id: "HE-01",
      a_natural: "",
      a_fidelity: "",
      a_ai_tone: "",
      a_errors: "",
      b_natural: "",
      b_fidelity: "",
      b_ai_tone: "",
      b_errors: "",
      preference: "",
      notes: "只有备注",
    };
    const { summary, missing, invalid } = scoreRatings([blank], key, meta);
    expect(summary.completed).toBe(0);
    expect(missing).toEqual(["HE-01"]);
    expect(invalid).toEqual([]);
  });

  it("稀疏评分行与不规范 CSV 仍可安全序列化/解析", () => {
    const csv = serializeRatings([{ sample_id: "HE-01" } as RatingRow]);
    expect(csv).toContain("HE-01,,,,,,,,,,");
    const rows = parseCsv("sample_id,a_natural\nHE-01\n\nHE-02,3");
    expect(rows).toHaveLength(2);
    expect(rows[0].a_natural).toBe("");
    expect(rows[1].a_natural).toBe("3");
    expect(parseCsv("sample_id\n")).toEqual([]);
    expect(parseCsv("sample_id\nHE-01")).toHaveLength(1);
  });

  it("mechanicalStats 处理各种 report 形状（有门禁/空门禁/空对象）", () => {
    const full = mechanicalStats("HE-01", "共 3 项。", "共 3 项。", {
      rewriteGate: { action: "pass", change: { rate: 0.5 } },
    });
    expect(full.gate).toBe("pass");
    expect(full.changedRate).toBe(0.5);
    const emptyGate = mechanicalStats("HE-01", "共 3 项。", "共 3 项。", { rewriteGate: {} });
    expect(emptyGate.gate).toBe("unknown");
    expect(emptyGate.changedRate).toBeNull();
    const emptyObj = mechanicalStats("HE-01", "共 3 项。", "共 3 项。", {});
    expect(emptyObj.gate).toBe("unknown");
  });

  it("prepare 处理非数组 report、缺失 file/相对 outPath 时能回退或明确报错", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { root, corpus, run } = setupCorpus();
    const alt = path.join(root, "alt.txt");
    fs.writeFileSync(alt, "来自相对 outPath");
    commandPrepare(corpus, run, {
      runCli: (args) => {
        const out = args[args.indexOf("--out") + 1];
        const reportPath = args[args.indexOf("--report") + 1];
        fs.writeFileSync(path.join(out, "HE-02.humanized.txt"), "改写二");
        fs.writeFileSync(
          reportPath,
          JSON.stringify({
            reports: [
              {
                file: "HE-01.md",
                outPath: path.relative(PROJECT_ROOT, alt),
              },
              {},
              { file: "" },
            ],
          }),
        );
        return { status: 0 };
      },
    });
    expect(fs.readFileSync(path.join(run, "blind", "HE-01.md"), "utf8")).toContain(
      "来自相对 outPath",
    );
    expect(fs.readFileSync(path.join(run, "rewrites", "HE-02.humanized.txt"), "utf8")).toBe(
      "改写二",
    );

    const second = setupCorpus();
    commandPrepare(second.corpus, second.run, {
      runCli: (args) => {
        const out = args[args.indexOf("--out") + 1];
        const reportPath = args[args.indexOf("--report") + 1];
        fs.writeFileSync(path.join(out, "HE-01.humanized.txt"), "甲");
        fs.writeFileSync(path.join(out, "HE-02.humanized.txt"), "乙");
        fs.writeFileSync(reportPath, JSON.stringify(null));
        return { status: 0 };
      },
    });
    expect(fs.existsSync(path.join(second.run, "blind", "HE-01.md"))).toBe(true);

    const third = setupCorpus();
    expect(() =>
      commandPrepare(third.corpus, third.run, {
        runCli: (args) => {
          const reportPath = args[args.indexOf("--report") + 1];
          fs.writeFileSync(reportPath, JSON.stringify({ reports: "bad" }));
          return { status: 0 };
        },
      }),
    ).toThrow(/找不到 HE-01 的改写产物/);
  });

  it("main 处理默认/未知命令/完整参数与错误退出", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(process, "exit").mockImplementation(((code?: number) => {
      throw new Error(`exit:${code}`);
    }) as never);
    const originalArgv = process.argv;
    try {
      process.argv = ["node", "holdout-eval"];
      main();
      process.argv = ["node", "holdout-eval", "--bogus"];
      main();
      process.argv = [
        "node",
        "holdout-eval",
        "unknown-command",
        "--corpus",
        "not-exist-corpus",
        "--run",
        "not-exist-run",
      ];
      main();
      process.argv = [
        "node",
        "holdout-eval",
        "prepare",
        "--corpus",
        "not-exist-corpus",
        "--run",
        "not-exist-run",
      ];
      expect(() => main()).toThrow(/exit:1/);
      process.argv = [
        "node",
        "holdout-eval",
        "score",
        "--corpus",
        "not-exist-corpus",
        "--run",
        "not-exist-run",
      ];
      expect(() => main()).toThrow(/exit:1/);
    } finally {
      process.argv = originalArgv;
    }
  });

  it("prepare 找不到 report 时按候选文件名查找，回退到 .humanized.txt", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { corpus, run } = setupCorpus();
    commandPrepare(corpus, run, {
      runCli: (args) => {
        const out = args[args.indexOf("--out") + 1];
        fs.writeFileSync(path.join(out, "HE-01.humanized.txt"), "改写一");
        fs.writeFileSync(path.join(out, "HE-02.humanized.txt"), "改写二");
        return { status: 0, stdout: "", stderr: "" };
      },
    });
    expect(fs.readFileSync(path.join(run, "rewrites", "HE-01.humanized.txt"), "utf8")).toBe(
      "改写一",
    );
    const key = JSON.parse(fs.readFileSync(path.join(run, "_blind-key.json"), "utf8"));
    expect(Object.keys(key.key)).toHaveLength(2);
  });
});

describe("holdout-eval：prepare → score 端到端", () => {
  it("生成盲评包、空表不伪造分数、填表后可汇总", () => {
    const logs: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a) => logs.push(a.join(" ")));
    vi.spyOn(console, "warn").mockImplementation((...a) => logs.push(a.join(" ")));
    const { root, corpus, run } = setupCorpus();
    const runCli = (args: string[]) => {
      const out = args[args.indexOf("--out") + 1];
      const reportPath = args[args.indexOf("--report") + 1];
      const outs = ["HE-01", "HE-02"].map((id) => {
        const p = path.join(out, `${id}.humanized.txt`);
        fs.writeFileSync(
          p,
          id === "HE-01" ? "谢谢反馈，我们处理了 3 条问题。" : "周末去公园走了一圈，风不大。",
        );
        return {
          file: `${id}.md`,
          outPath: p,
          rewriteGate: { action: "pass", change: { rate: id === "HE-01" ? 24 : 0 } },
        };
      });
      fs.writeFileSync(reportPath, JSON.stringify({ reports: outs }));
      return { status: 0 };
    };
    commandPrepare(corpus, run, { runCli });
    expect(fs.existsSync(path.join(run, "blind", "HE-01.md"))).toBe(true);
    expect(fs.existsSync(path.join(run, "_blind-key.json"))).toBe(true);
    expect(fs.existsSync(path.join(run, "ratings-guide.md"))).toBe(true);
    const mech = JSON.parse(fs.readFileSync(path.join(run, "mechanical.json"), "utf8"));
    expect(mech.rows).toHaveLength(2);
    expect(mech.rows.every((r: MechanicalRow) => r.fidelityOk)).toBe(true);

    // 空评分表：拒绝汇总，不伪造人评
    expect(() => commandScore(run, corpus)).toThrow(/尚未填写任何评分/);

    // 人工填写 1 条（留下 1 条空行）→ 按已填部分汇总并写文件
    const ratingsPath = path.join(run, "ratings.csv");
    const rows = parseCsv(fs.readFileSync(ratingsPath, "utf8"));
    rows[0] = {
      ...rows[0],
      a_natural: "4",
      a_fidelity: "5",
      a_ai_tone: "4",
      a_errors: "0",
      b_natural: "3",
      b_fidelity: "5",
      b_ai_tone: "3",
      b_errors: "0",
      preference: "tie",
      notes: "",
    };
    fs.writeFileSync(ratingsPath, serializeRatings(rows));
    commandScore(run, corpus);
    const summary = JSON.parse(fs.readFileSync(path.join(run, "score-summary.json"), "utf8"));
    expect(summary.completed).toBe(1);
    expect(summary.total).toBe(2);
    expect(Math.abs(summary.delta.natural)).toBe(1);
    expect(fs.existsSync(path.join(run, "score-report.md"))).toBe(true);
    expect(logs.some((l) => l.includes("还有 1 条未填"))).toBe(true);
    expect(root.length).toBeGreaterThan(0);
  });

  it("CLI 失败、缺语料、格式错误与未 prepare 都给出明确报错", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { corpus, run } = setupCorpus();
    expect(() =>
      commandPrepare(corpus, run, { runCli: () => ({ status: 1, stderr: "boom" }) }),
    ).toThrow(/CLI 生成失败/);
    fs.rmSync(path.join(corpus, "probes", "HE-02.md"));
    expect(() => commandPrepare(corpus, run, { runCli: () => ({ status: 0 }) })).toThrow(
      /缺少语料/,
    );
    expect(() => commandScore(path.join(run, "missing"), corpus)).toThrow(/eval:heldout:prepare/);
  });

  it("全部填表时能汇总负向差值并输出原稿偏好", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { corpus, run } = setupCorpus();
    commandPrepare(corpus, run, {
      runCli: (args) => {
        const out = args[args.indexOf("--out") + 1];
        const reportPath = args[args.indexOf("--report") + 1];
        const reports = ["HE-01", "HE-02"].map((id) => {
          const p = path.join(out, `${id}.humanized.txt`);
          fs.writeFileSync(p, "改写稿");
          return { file: `${id}.md`, outPath: p };
        });
        fs.writeFileSync(reportPath, JSON.stringify({ reports }));
        return { status: 0 };
      },
    });
    const key = JSON.parse(fs.readFileSync(path.join(run, "_blind-key.json"), "utf8"))
      .key as Record<string, BlindKeyEntry>;
    const ratingsPath = path.join(run, "ratings.csv");
    const rows = parseCsv(fs.readFileSync(ratingsPath, "utf8")).map((r) => {
      const entry = key[r.sample_id];
      const orig = { natural: "5", fidelity: "5", aiTone: "5", errors: "0" };
      const rew = { natural: "2", fidelity: "4", aiTone: "2", errors: "0" };
      const [a, b] = entry.aIs === "original" ? [orig, rew] : [rew, orig];
      return {
        ...r,
        a_natural: a.natural,
        a_fidelity: a.fidelity,
        a_ai_tone: a.aiTone,
        a_errors: a.errors,
        b_natural: b.natural,
        b_fidelity: b.fidelity,
        b_ai_tone: b.aiTone,
        b_errors: b.errors,
        preference: entry.aIs === "original" ? "A" : "B",
        notes: "",
      };
    });
    fs.writeFileSync(ratingsPath, serializeRatings(rows));
    commandScore(run, corpus);
    const summary = JSON.parse(fs.readFileSync(path.join(run, "score-summary.json"), "utf8"));
    expect(summary.completed).toBe(2);
    expect(summary.delta.natural).toBeLessThan(0);
    expect(summary.delta.aiTone).toBeLessThan(0);
    expect(summary.preference.originalWins).toBe(2);
    const md = fs.readFileSync(path.join(run, "score-report.md"), "utf8");
    expect(md).toContain("原稿");
  });

  it("评分格式错误时汇总直接报错并列出位置", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const { corpus, run } = setupCorpus();
    commandPrepare(corpus, run, {
      runCli: (args) => {
        const out = args[args.indexOf("--out") + 1];
        const reportPath = args[args.indexOf("--report") + 1];
        const reports = ["HE-01", "HE-02"].map((id) => {
          const p = path.join(out, `${id}.humanized.txt`);
          fs.writeFileSync(p, "改写稿");
          return { file: `${id}.md`, outPath: p };
        });
        fs.writeFileSync(reportPath, JSON.stringify({ reports }));
        return { status: 0 };
      },
    });
    const ratingsPath = path.join(run, "ratings.csv");
    const rows = parseCsv(fs.readFileSync(ratingsPath, "utf8"));
    rows[0] = {
      ...rows[0],
      a_natural: "9",
      a_fidelity: "5",
      a_ai_tone: "4",
      a_errors: "0",
      b_natural: "3",
      b_fidelity: "5",
      b_ai_tone: "3",
      b_errors: "0",
      preference: "A",
      notes: "",
    };
    fs.writeFileSync(ratingsPath, serializeRatings(rows));
    expect(() => commandScore(run, corpus)).toThrow(/格式错误/);
  });
});
