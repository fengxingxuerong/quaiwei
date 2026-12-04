/**
 * 21 篇真人长文的句子边界切点聚合分析。
 *
 * 数据来源是真实 humanize() 路径里的 BoundaryLedger，而不是正则扫描猜测：
 *   - cuts.byReason：各阶段实际提交的切点（一刀一条）
 *   - sentenceByStage：trace 中 splitSentences 口径的阶段净变化（含并句/删句）
 *
 * 用法：
 *   npx tsx scripts/diag-sentence-boundary-cuts.ts
 *   npx tsx scripts/diag-sentence-boundary-cuts.ts --intensities=0.6 --limit=3
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { humanize } from "../src/engine/humanize";
import { createBoundaryLedger, type BoundaryCutReason } from "../src/engine/sentence-boundary";
import { aggregateStages } from "../src/engine/pipeline-trace";
import type { StageTrace } from "../src/engine/humanize-primitives";
import { splitSentenceSpans } from "../src/engine/sentence-spans";
import { isLowYieldRisk } from "../src/engine/low-yield";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CORPUS = path.join(ROOT, "artifacts/human-corpus");
const OUT_DIR = path.join(ROOT, "evidence/boundary-ledger-2026-12-04");

const arg = (name: string): string | undefined =>
  process.argv
    .find((a) => a.startsWith(`--${name}=`))
    ?.split("=")
    .slice(1)
    .join("=");
const intensities = (arg("intensities") ?? "0.3,0.6,0.9")
  .split(",")
  .map((x) => Number(x.trim()))
  .filter((x) => Number.isFinite(x));
const limit = Number(arg("limit") ?? 0);
const SEED = 20260905;

const REASONS: BoundaryCutReason[] = [
  "connector",
  "long-sentence",
  "segment-rhythm",
  "global-rhythm",
  "avg-length",
  "final-cv",
];

function emptyReasonCounts(): Record<BoundaryCutReason, number> {
  return Object.fromEntries(REASONS.map((r) => [r, 0])) as Record<BoundaryCutReason, number>;
}

function avgLenBand(avgLen: number): "≤25" | "25–35" | ">35" {
  if (avgLen <= 25) return "≤25";
  if (avgLen <= 35) return "25–35";
  return ">35";
}

function main(): void {
  if (!fs.existsSync(CORPUS)) throw new Error(`找不到语料目录：${CORPUS}`);
  let files = fs
    .readdirSync(CORPUS)
    .filter((f) => f.endsWith(".txt"))
    .sort();
  if (limit > 0) files = files.slice(0, limit);

  const runs: Array<Record<string, unknown>> = [];
  const totals = intensities.map((intensity) => ({
    intensity,
    files: 0,
    chars: 0,
    sentencesBefore: 0,
    sentencesAfter: 0,
    totalCuts: 0,
    byReason: emptyReasonCounts(),
    stageNet: {} as Record<string, number>,
    genre: {} as Record<string, { files: number; cuts: number; chars: number }>,
    avgLenBand: {} as Record<string, { files: number; cuts: number; chars: number }>,
    lowYieldSkippedByCli: 0,
  }));

  for (const file of files) {
    const raw = fs.readFileSync(path.join(CORPUS, file), "utf8");
    if (!raw.trim()) continue;
    const chars = raw.replace(/\s/g, "").length;
    const beforeSpans = splitSentenceSpans(raw);
    const sentencesBefore = beforeSpans.length;
    const originalAvgLen = chars / Math.max(1, sentencesBefore);
    const band = avgLenBand(originalAvgLen);
    const lowYield = isLowYieldRisk(raw);

    for (let ii = 0; ii < intensities.length; ii++) {
      const intensity = intensities[ii];
      const ledger = createBoundaryLedger();
      const events: StageTrace[] = [];
      const out = humanize(raw, {
        intensity,
        seed: SEED,
        style: "plain",
        boundaryLedger: ledger,
        onStage: (e) => events.push(e),
      });
      const afterSpans = splitSentenceSpans(out);
      const trace = aggregateStages(events, raw.length, out.length);
      const genreEvent = events.find((e) => e.id === "genre");
      const genre = genreEvent?.name.includes("→")
        ? genreEvent.name.split("→")[1].trim()
        : "unknown";
      const byReason = emptyReasonCounts();
      for (const cut of ledger.cuts) byReason[cut.reason]++;

      const t = totals[ii];
      t.files++;
      t.chars += chars;
      t.sentencesBefore += sentencesBefore;
      t.sentencesAfter += afterSpans.length;
      t.totalCuts += ledger.cuts.length;
      for (const reason of REASONS) t.byReason[reason] += byReason[reason];
      for (const [id, delta] of Object.entries(trace.sentenceByStage)) {
        t.stageNet[id] = (t.stageNet[id] ?? 0) + delta;
      }
      t.genre[genre] ??= { files: 0, cuts: 0, chars: 0 };
      t.genre[genre].files++;
      t.genre[genre].cuts += ledger.cuts.length;
      t.genre[genre].chars += chars;
      t.avgLenBand[band] ??= { files: 0, cuts: 0, chars: 0 };
      t.avgLenBand[band].files++;
      t.avgLenBand[band].cuts += ledger.cuts.length;
      t.avgLenBand[band].chars += chars;
      if (lowYield) t.lowYieldSkippedByCli++;

      runs.push({
        file,
        intensity,
        genre,
        originalAvgLen: +originalAvgLen.toFixed(2),
        avgLenBand: band,
        lowYield,
        chars,
        sentencesBefore,
        sentencesAfter: afterSpans.length,
        expansion: +(afterSpans.length / Math.max(1, sentencesBefore)).toFixed(3),
        cuts: ledger.cuts.length,
        cutsPer1kChars: +((ledger.cuts.length / Math.max(1, chars)) * 1000).toFixed(2),
        byReason,
        stageNet: trace.sentenceByStage,
      });
      console.log(
        `${file.padEnd(28)} i=${intensity} 句 ${String(sentencesBefore).padStart(4)}→${String(afterSpans.length).padStart(4)} ` +
          `切刀 ${String(ledger.cuts.length).padStart(4)} ` +
          Object.entries(byReason)
            .filter(([, n]) => n > 0)
            .map(([r, n]) => `${r}:${n}`)
            .join(" "),
      );
    }
  }

  const summary = totals.map((t) => ({
    ...t,
    cutsPer1kChars: +((t.totalCuts / Math.max(1, t.chars)) * 1000).toFixed(2),
    expansion: +(t.sentencesAfter / Math.max(1, t.sentencesBefore)).toFixed(3),
    genre: Object.fromEntries(
      Object.entries(t.genre).map(([k, v]) => [
        k,
        { ...v, cutsPer1kChars: +((v.cuts / Math.max(1, v.chars)) * 1000).toFixed(2) },
      ]),
    ),
    avgLenBand: Object.fromEntries(
      Object.entries(t.avgLenBand).map(([k, v]) => [
        k,
        { ...v, cutsPer1kChars: +((v.cuts / Math.max(1, v.chars)) * 1000).toFixed(2) },
      ]),
    ),
  }));

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const payload = {
    generatedAt: new Date().toISOString(),
    seed: SEED,
    corpus: "artifacts/human-corpus/*.txt",
    sentenceCount: "splitSentenceSpans（。！？!?；;，与 --apply-only 同口径；不计换行）",
    cuts: "BoundaryLedger 实际提交的切句点；不含并句、删句和标点替换",
    stageNet: "aggregateStages 的 splitSentences 净变化；只汇总有完整入口/出口文本的事件",
    summary,
    runs,
  };
  const outPath = path.join(
    OUT_DIR,
    `cuts-${intensities.join("-")}${limit ? `-limit${limit}` : ""}.json`,
  );
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), "utf8");

  console.log("\n" + "─".repeat(88));
  for (const t of summary) {
    console.log(
      `强度 ${t.intensity}: ${t.files} 次 · ${t.chars} 非空白字 · ` +
        `${t.sentencesBefore}→${t.sentencesAfter} 句（×${t.expansion}）· ` +
        `切刀 ${t.totalCuts}（${t.cutsPer1kChars}/千字）`,
    );
    console.log("  原因: " + REASONS.map((r) => `${r}=${t.byReason[r]}`).join(" · "));
    console.log(
      "  阶段净变化: " +
        Object.entries(t.stageNet)
          .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
          .map(([id, n]) => `${id}${n >= 0 ? "+" : ""}${n}`)
          .join(" · "),
    );
  }
  console.log(`\nJSON：${outPath}`);
}

main();
