/**
 * holdout-eval.ts —— 独立留出语料的双盲人评工具（第二十九轮新增）
 *
 * 为什么单独做：同类检查器分数不等于读者观感，之前出现过代理分上升但人工觉得更顺、
 * 或者为了压检查器把稿子改干的情况。这里用一套**未参与调参**的 24 条新语料，生成
 * 原稿/改写稿的 A/B 盲评包，由人填完评分表后自动汇总。
 *
 * 工作流（必须在人工评分前保持盲态，不要打开 blind-key.json）：
 *   1. npm run eval:heldout:prepare
 *        → 生成 rewrites/（引擎产出）、blind/（A/B 盲评文本，不含体裁提示）、
 *          ratings.csv（待填）、ratings-guide.md、mechanical.json、_blind-key.json
 *   2. 人只看 blind/HE-XX.md，把评分填进 ratings.csv
 *   3. npm run eval:heldout:score
 *        → score-summary.json + score-report.md（改写稿 vs 原稿的配对差值、胜率、硬伤率）
 *
 * 本工具**不会**用 AI 代填评分，也不会用检查器分数替代人评；prepare 阶段的
 * mechanical.json 只记录机械保真（数字/行内代码/URL/门禁），不参与人评打分。
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_CORPUS = path.join(ROOT, "evals", "heldout-human-eval-2026-12-22");
const DEFAULT_RUN = path.join(ROOT, "evidence", "heldout-human-eval-2026-12-22");
const INTENSITY = 0.8;
const SEED = 1;
const SALT = "heldout-2026-12-22";

export interface MetaItem {
  id: string;
  genre: string;
  channel: string;
  focus: string;
  chars: number;
}

export interface MetaFile {
  version: number;
  createdAt?: string;
  status?: string;
  note?: string;
  items: MetaItem[];
}

export interface RatingRow {
  sample_id: string;
  a_natural: string;
  a_fidelity: string;
  a_ai_tone: string;
  a_errors: string;
  b_natural: string;
  b_fidelity: string;
  b_ai_tone: string;
  b_errors: string;
  preference: string;
  notes: string;
}

export interface BlindKeyEntry {
  aIs: "original" | "rewritten";
  originalChars: number;
  rewrittenChars: number;
}

export interface MechanicalRow {
  id: string;
  charsIn: number;
  charsOut: number;
  changedRate: number | null;
  gate: string;
  numbersMissing: string[];
  codeSpansMissing: string[];
  urlsMissing: string[];
  headingKept: boolean;
  listMarkersIn: number;
  listMarkersOut: number;
  sentenceMarksIn: number;
  sentenceMarksOut: number;
  fidelityOk: boolean;
}

const SENTENCE_MARK_RE = /[。！？!?]/g;

const RATING_COLUMNS: (keyof RatingRow)[] = [
  "sample_id",
  "a_natural",
  "a_fidelity",
  "a_ai_tone",
  "a_errors",
  "b_natural",
  "b_fidelity",
  "b_ai_tone",
  "b_errors",
  "preference",
  "notes",
];

/** 宽松 CSV 解析：支持双引号包裹与 "" 转义（足够评分表使用） */
export function parseCsv(text: string): RatingRow[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") cell += ch;
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  if (!rows.length) return [];
  const header = rows[0].map((s) => s.trim());
  return rows
    .slice(1)
    .filter((r) => r.some((s) => s.trim() !== ""))
    .map((r) => {
      const obj: Record<string, string> = {};
      header.forEach((h, i) => (obj[h] = (r[i] ?? "").trim()));
      for (const c of RATING_COLUMNS) if (!(c in obj)) obj[c] = "";
      return obj as unknown as RatingRow;
    });
}

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function serializeRatings(rows: RatingRow[]): string {
  const lines = [RATING_COLUMNS.join(",")];
  for (const r of rows) lines.push(RATING_COLUMNS.map((c) => csvCell(r[c] ?? "")).join(","));
  return lines.join("\n") + "\n";
}

function hashInt(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function extractNumbers(s: string): string[] {
  return s.match(/\d+(?:\.\d+)?/g) ?? [];
}

function extractCodeSpans(s: string): string[] {
  return s.match(/`[^`\n]+`/g) ?? [];
}

function extractUrls(s: string): string[] {
  return (s.match(/https?:\/\/[^\s）)。，,、；;'"”]+/g) ?? []).map((u) => u.replace(/[.,;]+$/, ""));
}

function hasAllMulti(need: string[], got: string[]): string[] {
  const pool = [...got];
  const missing: string[] = [];
  for (const item of need) {
    const idx = pool.indexOf(item);
    if (idx >= 0) pool.splice(idx, 1);
    else missing.push(item);
  }
  return missing;
}

/** 机械保真检查：不评价文采，只查硬事实/结构有没有丢 */
export function mechanicalStats(
  id: string,
  original: string,
  rewritten: string,
  report?: {
    rewriteGate?: { action?: string; change?: { rate?: number } };
  } | null,
): MechanicalRow {
  const numbersMissing = hasAllMulti(extractNumbers(original), extractNumbers(rewritten));
  const codeSpansMissing = hasAllMulti(extractCodeSpans(original), extractCodeSpans(rewritten));
  const urlsMissing = hasAllMulti(extractUrls(original), extractUrls(rewritten));
  const headingIn = (original.match(/^#+\s/gm) ?? []).length;
  const headingOut = (rewritten.match(/^#+\s/gm) ?? []).length;
  const headingKept = headingIn === headingOut;
  const listMarkersIn = (original.match(/^\s*(?:[-*]|\d+\.)\s/gm) ?? []).length;
  const listMarkersOut = (rewritten.match(/^\s*(?:[-*]|\d+\.)\s/gm) ?? []).length;
  const sentenceMarksIn = (original.match(SENTENCE_MARK_RE) ?? []).length;
  const sentenceMarksOut = (rewritten.match(SENTENCE_MARK_RE) ?? []).length;
  return {
    id,
    charsIn: [...original].length,
    charsOut: [...rewritten].length,
    changedRate: report?.rewriteGate?.change?.rate ?? null,
    gate: report?.rewriteGate?.action ?? "unknown",
    numbersMissing,
    codeSpansMissing,
    urlsMissing,
    headingKept,
    listMarkersIn,
    listMarkersOut,
    sentenceMarksIn,
    sentenceMarksOut,
    fidelityOk:
      numbersMissing.length === 0 &&
      codeSpansMissing.length === 0 &&
      urlsMissing.length === 0 &&
      headingKept &&
      listMarkersIn === listMarkersOut,
  };
}

function readMeta(corpusDir: string): MetaFile {
  return JSON.parse(fs.readFileSync(path.join(corpusDir, "meta.json"), "utf8")) as MetaFile;
}

function buildReportByFile(reportPath: string): Map<string, any> {
  const map = new Map<string, any>();
  if (!fs.existsSync(reportPath)) return map;
  const raw = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  const list: any[] = Array.isArray(raw?.reports) ? raw.reports : [];
  for (const r of list) {
    const file = path.basename(String(r?.file ?? ""));
    const id = file.replace(/\.[^.]+$/, "");
    if (id) map.set(id, r);
  }
  return map;
}

function findRewriteOutput(id: string, rewritesDir: string, rec: any): string {
  const tryPaths: string[] = [];
  if (rec?.outPath) {
    const p = String(rec.outPath);
    tryPaths.push(path.isAbsolute(p) ? p : path.resolve(ROOT, p));
  }
  const candidates = [`${id}.humanized.txt`, `${id}.humanized.md`, `${id}.txt`, `${id}.md`];
  for (const c of candidates) tryPaths.push(path.join(rewritesDir, c));
  for (const p of tryPaths) if (fs.existsSync(p)) return p;
  throw new Error(`找不到 ${id} 的改写产物（已查 ${tryPaths.join(", ")}）`);
}

export interface CliRunResult {
  status: number | null;
  stdout?: string;
  stderr?: string;
}

export function commandPrepare(
  corpusDir: string,
  runDir: string,
  opts: { runCli?: (args: string[]) => CliRunResult } = {},
): void {
  const meta = readMeta(corpusDir);
  const cli = path.join(ROOT, "dist-cli", "humanize-cli.mjs");
  if (!opts.runCli && !fs.existsSync(cli)) {
    throw new Error("dist-cli/humanize-cli.mjs 不存在：先跑 npm run build:cli");
  }
  const probesDir = path.join(corpusDir, "probes");
  for (const it of meta.items) {
    if (!fs.existsSync(path.join(probesDir, `${it.id}.md`))) {
      throw new Error(`缺少语料 ${it.id}.md`);
    }
  }

  fs.mkdirSync(runDir, { recursive: true });
  const rewritesDir = path.join(runDir, "rewrites");
  const blindDir = path.join(runDir, "blind");
  fs.rmSync(rewritesDir, { recursive: true, force: true });
  fs.rmSync(blindDir, { recursive: true, force: true });
  fs.mkdirSync(rewritesDir, { recursive: true });
  fs.mkdirSync(blindDir, { recursive: true });

  const reportPath = path.join(runDir, "quaiwei-report.json");
  fs.rmSync(reportPath, { force: true });
  console.log("▶ 调用本地 CLI 生成改写稿（强度 0.8 / seed 1 / plain / --force-low-risk）…");
  const cliArgs = [
    cli,
    probesDir,
    "--out",
    rewritesDir,
    "--intensity",
    String(INTENSITY),
    "--force-low-risk",
    "--seed",
    String(SEED),
    "--style",
    "plain",
    "--report",
    reportPath,
  ];
  const run = opts.runCli
    ? opts.runCli(cliArgs)
    : spawnSync(process.execPath, cliArgs, {
        cwd: ROOT,
        encoding: "utf8",
        maxBuffer: 32 * 1024 * 1024,
      });
  if (run.status !== 0) {
    throw new Error(`CLI 生成失败（exit=${run.status}）：\n${run.stdout}\n${run.stderr}`);
  }
  const byId = buildReportByFile(reportPath);
  const key: Record<string, BlindKeyEntry> = {};
  const mechanical: MechanicalRow[] = [];
  const ratingRows: RatingRow[] = [];

  for (const it of meta.items) {
    const original = fs.readFileSync(path.join(probesDir, `${it.id}.md`), "utf8");
    const rec = byId.get(it.id);
    const outPath = findRewriteOutput(it.id, rewritesDir, rec);
    const rewritten = fs.readFileSync(outPath, "utf8");
    const aIsOriginal = hashInt(`${it.id}|${SALT}`) % 2 === 0;
    key[it.id] = {
      aIs: aIsOriginal ? "original" : "rewritten",
      originalChars: [...original].length,
      rewrittenChars: [...rewritten].length,
    };
    const textA = aIsOriginal ? original : rewritten;
    const textB = aIsOriginal ? rewritten : original;
    const blindDoc = `# 双盲评价 ${it.id}\n\n> 不要打开 \`_blind-key.json\` / \`rewrites/\` / \`mechanical.json\`，只看 A、B 两段文字。\n> 评分填到同目录上一级的 \`ratings.csv\` 对应行。\n\n## A\n\n${textA.trimEnd()}\n\n## B\n\n${textB.trimEnd()}\n`;
    fs.writeFileSync(path.join(blindDir, `${it.id}.md`), blindDoc, "utf8");
    mechanical.push(mechanicalStats(it.id, original, rewritten, rec));
    ratingRows.push({
      sample_id: it.id,
      a_natural: "",
      a_fidelity: "",
      a_ai_tone: "",
      a_errors: "",
      b_natural: "",
      b_fidelity: "",
      b_ai_tone: "",
      b_errors: "",
      preference: "",
      notes: "",
    });
  }

  fs.writeFileSync(
    path.join(runDir, "_blind-key.json"),
    JSON.stringify({ salt: SALT, intensity: INTENSITY, seed: SEED, key }, null, 2) + "\n",
    "utf8",
  );
  fs.writeFileSync(path.join(runDir, "ratings.csv"), serializeRatings(ratingRows), "utf8");
  fs.writeFileSync(
    path.join(runDir, "mechanical.json"),
    JSON.stringify({ generatedAt: new Date().toISOString(), rows: mechanical }, null, 2) + "\n",
    "utf8",
  );

  const fidelityFail = mechanical.filter((m) => !m.fidelityOk);
  const gateCounts = mechanical.reduce<Record<string, number>>((acc, m) => {
    acc[m.gate] = (acc[m.gate] ?? 0) + 1;
    return acc;
  }, {});
  fs.writeFileSync(
    path.join(runDir, "ratings-guide.md"),
    `# 双盲人评填表说明\n\n- 只看 \`blind/HE-XX.md\` 里的 A、B 两段文字，**先不要**打开 \`_blind-key.json\`、\`rewrites/\`、\`mechanical.json\`、\`quaiwei-report.json\`。\n- 打开 \`ratings.csv\`，每行对应一篇；逐列填整数，不要改表头与 sample_id。\n- 量表（1–5 分，越高越好）：\n  - \`natural\`：读起来自然、像人写的（1=很机械，5=很自然）\n  - \`fidelity\`：事实、数字、术语、结构是否保真（1=明显丢/歪曲，5=完全保真）\n  - \`ai_tone\`：AI 味残留程度（1=AI 味很重，5=基本没有）\n  - \`errors\`：硬伤数量（0=无；1=有残句/错别字/标点或格式硬伤；多处以数字填）\n  - \`preference\`：整体更喜欢哪一版，填 \`A\` / \`B\` / \`tie\`\n  - \`notes\`：可选，一句话说明原因（含英文逗号请用双引号包住）\n- 24 条都填完后运行：\n\n\`\`\`powershell\nnpm run eval:heldout:score\n\`\`\`\n`,
    "utf8",
  );

  console.log(`✅ 已生成盲评包：${path.relative(ROOT, runDir)}`);
  console.log(`   语料 ${meta.items.length} 条 · 门禁分布 ${JSON.stringify(gateCounts)}`);
  console.log(
    `   机械保真假阴 ${fidelityFail.length} 条` +
      (fidelityFail.length
        ? `：${fidelityFail
            .map(
              (m) =>
                `${m.id}(${m.numbersMissing.length ? "数字" : ""}${m.codeSpansMissing.length ? "代码" : ""}${m.urlsMissing.length ? "URL" : ""}${m.headingKept ? "" : "标题"}${m.listMarkersIn === m.listMarkersOut ? "" : "列表"})`,
            )
            .join("、")}`
        : ""),
  );
  console.log("   下一步：人工看 blind/ 并填写 ratings.csv，然后跑 npm run eval:heldout:score");
}

export interface ScoreSummary {
  completed: number;
  total: number;
  rewritten: {
    naturalMean: number;
    fidelityMean: number;
    aiToneMean: number;
    errorsTotal: number;
  };
  original: {
    naturalMean: number;
    fidelityMean: number;
    aiToneMean: number;
    errorsTotal: number;
  };
  delta: { natural: number; fidelity: number; aiTone: number };
  preference: { rewrittenWins: number; originalWins: number; ties: number; winRate: number };
  byGenre: Array<{
    id: string;
    genre: string;
    naturalDelta: number;
    aiToneDelta: number;
    preference: "rewritten" | "original" | "tie";
  }>;
}

function toScore(v: string, field: string, id: string): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1 || n > 5) {
    throw new Error(`${id} 的 ${field}=${JSON.stringify(v)} 不是 1–5 的整数`);
  }
  return n;
}

function toErrors(v: string, id: string): number {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0) {
    throw new Error(`${id} 的 errors=${JSON.stringify(v)} 不是非负整数`);
  }
  return n;
}

export function scoreRatings(
  rows: RatingRow[],
  key: Record<string, BlindKeyEntry>,
  meta: MetaFile,
): { summary: ScoreSummary; missing: string[]; invalid: string[] } {
  const metaById = new Map(meta.items.map((i) => [i.id, i]));
  const missing: string[] = [];
  const invalid: string[] = [];
  const parsed: Array<{
    row: RatingRow;
    orig: { natural: number; fidelity: number; aiTone: number; errors: number };
    rew: { natural: number; fidelity: number; aiTone: number; errors: number };
    pref: "rewritten" | "original" | "tie";
  }> = [];

  for (const r of rows) {
    const isBlank = RATING_COLUMNS.every((c) => c === "sample_id" || c === "notes" || r[c] === "");
    if (isBlank) {
      missing.push(r.sample_id);
      continue;
    }
    try {
      const b = key[r.sample_id];
      if (!b) throw new Error(`${r.sample_id} 不在盲评 key 中`);
      const a = {
        natural: toScore(r.a_natural, "a_natural", r.sample_id),
        fidelity: toScore(r.a_fidelity, "a_fidelity", r.sample_id),
        aiTone: toScore(r.a_ai_tone, "a_ai_tone", r.sample_id),
        errors: toErrors(r.a_errors, r.sample_id),
      };
      const bb = {
        natural: toScore(r.b_natural, "b_natural", r.sample_id),
        fidelity: toScore(r.b_fidelity, "b_fidelity", r.sample_id),
        aiTone: toScore(r.b_ai_tone, "b_ai_tone", r.sample_id),
        errors: toErrors(r.b_errors, r.sample_id),
      };
      const prefRaw = r.preference.trim().toLowerCase();
      if (!["a", "b", "tie"].includes(prefRaw)) {
        throw new Error(
          `${r.sample_id} 的 preference=${JSON.stringify(r.preference)} 应为 A/B/tie`,
        );
      }
      const orig = b.aIs === "original" ? a : bb;
      const rew = b.aIs === "original" ? bb : a;
      const pref: "rewritten" | "original" | "tie" =
        prefRaw === "tie"
          ? "tie"
          : (prefRaw === "a") === (b.aIs === "rewritten")
            ? "rewritten"
            : "original";
      parsed.push({ row: r, orig, rew, pref });
    } catch (e) {
      invalid.push(e instanceof Error ? e.message : String(e));
    }
  }

  if (!parsed.length) {
    return {
      summary: {
        completed: 0,
        total: rows.length,
        rewritten: { naturalMean: 0, fidelityMean: 0, aiToneMean: 0, errorsTotal: 0 },
        original: { naturalMean: 0, fidelityMean: 0, aiToneMean: 0, errorsTotal: 0 },
        delta: { natural: 0, fidelity: 0, aiTone: 0 },
        preference: { rewrittenWins: 0, originalWins: 0, ties: 0, winRate: 0 },
        byGenre: [],
      },
      missing,
      invalid,
    };
  }

  const avg = (nums: number[]) => (nums.length ? nums.reduce((s, n) => s + n, 0) / nums.length : 0);
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const rewN = parsed.map((p) => p.rew.natural);
  const rewF = parsed.map((p) => p.rew.fidelity);
  const rewT = parsed.map((p) => p.rew.aiTone);
  const oriN = parsed.map((p) => p.orig.natural);
  const oriF = parsed.map((p) => p.orig.fidelity);
  const oriT = parsed.map((p) => p.orig.aiTone);
  const wins = parsed.filter((p) => p.pref === "rewritten").length;
  const losses = parsed.filter((p) => p.pref === "original").length;
  const ties = parsed.filter((p) => p.pref === "tie").length;
  const byGenre = parsed.map((p) => {
    const item = metaById.get(p.row.sample_id);
    return {
      id: p.row.sample_id,
      genre: item?.genre ?? "unknown",
      naturalDelta: p.rew.natural - p.orig.natural,
      aiToneDelta: p.rew.aiTone - p.orig.aiTone,
      preference: p.pref,
    };
  });
  const summary: ScoreSummary = {
    completed: parsed.length,
    total: rows.length,
    rewritten: {
      naturalMean: round2(avg(rewN)),
      fidelityMean: round2(avg(rewF)),
      aiToneMean: round2(avg(rewT)),
      errorsTotal: parsed.reduce((s, p) => s + p.rew.errors, 0),
    },
    original: {
      naturalMean: round2(avg(oriN)),
      fidelityMean: round2(avg(oriF)),
      aiToneMean: round2(avg(oriT)),
      errorsTotal: parsed.reduce((s, p) => s + p.orig.errors, 0),
    },
    delta: {
      natural: round2(avg(rewN) - avg(oriN)),
      fidelity: round2(avg(rewF) - avg(oriF)),
      aiTone: round2(avg(rewT) - avg(oriT)),
    },
    preference: {
      rewrittenWins: wins,
      originalWins: losses,
      ties,
      winRate: round2(wins / parsed.length),
    },
    byGenre,
  };
  // 只保留被评分过的、确实填了的行才算“完成”；空白行留给 missing 提示
  return { summary, missing, invalid };
}

export function commandScore(runDir: string, corpusDir: string): void {
  const keyPath = path.join(runDir, "_blind-key.json");
  const ratingsPath = path.join(runDir, "ratings.csv");
  if (!fs.existsSync(keyPath) || !fs.existsSync(ratingsPath)) {
    throw new Error(
      `找不到 ${path.relative(ROOT, keyPath)} 或 ratings.csv：先跑 eval:heldout:prepare`,
    );
  }
  const keyJson = JSON.parse(fs.readFileSync(keyPath, "utf8")) as {
    key: Record<string, BlindKeyEntry>;
  };
  const rows = parseCsv(fs.readFileSync(ratingsPath, "utf8"));
  const meta = readMeta(corpusDir);
  const { summary, missing, invalid } = scoreRatings(rows, keyJson.key, meta);
  if (invalid.length) {
    throw new Error(
      `评分表有 ${invalid.length} 处格式错误：\n` + invalid.map((e) => `  · ${e}`).join("\n"),
    );
  }
  if (summary.completed === 0) {
    throw new Error("尚未填写任何评分。请人工查看 blind/ 后填写 ratings.csv 再运行 score。");
  }
  if (missing.length) {
    console.warn(
      `⏳ 还有 ${missing.length} 条未填：${missing.join("、")}（本次先按已填 ${summary.completed} 条汇总）`,
    );
  }
  const md = `# 留出语料双盲人评结果\n\n完成 ${summary.completed}/${summary.total} 条。\n\n| 指标（均值，1–5） | 原稿 | 改写稿 | 改写 − 原稿 |\n|---|---:|---:|---:|\n| 自然度 | ${summary.original.naturalMean} | ${summary.rewritten.naturalMean} | ${summary.delta.natural >= 0 ? "+" : ""}${summary.delta.natural} |\n| 保真度 | ${summary.original.fidelityMean} | ${summary.rewritten.fidelityMean} | ${summary.delta.fidelity >= 0 ? "+" : ""}${summary.delta.fidelity} |\n| 去 AI 味 | ${summary.original.aiToneMean} | ${summary.rewritten.aiToneMean} | ${summary.delta.aiTone >= 0 ? "+" : ""}${summary.delta.aiTone} |\n\n- 硬伤数（errors 合计）：原稿 ${summary.original.errorsTotal} → 改写稿 ${summary.rewritten.errorsTotal}\n- 整体偏好：改写稿胜 ${summary.preference.rewrittenWins} / 原稿胜 ${summary.preference.originalWins} / 平 ${summary.preference.ties}（改写胜率 ${Math.round(summary.preference.winRate * 100)}%）\n\n## 逐篇\n\n| 样本 | 体裁 | 自然度差 | 去 AI 味差 | 偏好 |\n|---|---|---:|---:|---|\n${summary.byGenre.map((r) => `| ${r.id} | ${r.genre} | ${r.naturalDelta >= 0 ? "+" : ""}${r.naturalDelta} | ${r.aiToneDelta >= 0 ? "+" : ""}${r.aiToneDelta} | ${r.preference === "rewritten" ? "改写稿" : r.preference === "original" ? "原稿" : "平"} |`).join("\n")}\n`;
  fs.writeFileSync(
    path.join(runDir, "score-summary.json"),
    JSON.stringify(summary, null, 2) + "\n",
    "utf8",
  );
  fs.writeFileSync(path.join(runDir, "score-report.md"), md, "utf8");
  console.log(`✅ 人评汇总完成：${summary.completed}/${summary.total} 条`);
  console.log(
    `   自然度 ${summary.original.naturalMean} → ${summary.rewritten.naturalMean}（${summary.delta.natural >= 0 ? "+" : ""}${summary.delta.natural}）`,
  );
  console.log(
    `   去 AI 味 ${summary.original.aiToneMean} → ${summary.rewritten.aiToneMean}（${summary.delta.aiTone >= 0 ? "+" : ""}${summary.delta.aiTone}）`,
  );
  console.log(
    `   保真度 ${summary.original.fidelityMean} → ${summary.rewritten.fidelityMean}（${summary.delta.fidelity >= 0 ? "+" : ""}${summary.delta.fidelity}）`,
  );
  console.log(
    `   偏好：改写胜 ${summary.preference.rewrittenWins} / 原稿胜 ${summary.preference.originalWins} / 平 ${summary.preference.ties}`,
  );
  console.log(`   已写：${path.relative(ROOT, path.join(runDir, "score-report.md"))}`);
}

function argValue(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

export function main(): void {
  const args = process.argv.slice(2);
  const cmd = args[0] ?? "help";
  const corpusDir = path.resolve(
    ROOT,
    argValue(args, "--corpus") ?? path.relative(ROOT, DEFAULT_CORPUS),
  );
  const runDir = path.resolve(ROOT, argValue(args, "--run") ?? path.relative(ROOT, DEFAULT_RUN));
  try {
    if (cmd === "prepare") commandPrepare(corpusDir, runDir);
    else if (cmd === "score") commandScore(runDir, corpusDir);
    else {
      console.log(
        "用法：tsx scripts/holdout-eval.ts <prepare|score> [--corpus <dir>] [--run <dir>]",
      );
    }
  } catch (e) {
    console.error(`❌ ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
