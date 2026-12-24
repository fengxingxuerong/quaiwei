/**
 * 长文动作层审计（离线、只读）。
 *
 * 目的：回答两个问题，而不是再拍脑袋加规则：
 *  1) 竞品长文里，计划动作到底有多少真正执行？
 *  2) 没执行的动作，是“该保护的代码/引用/示例”，还是动作层根本没实现？
 *
 * 用法：
 *   npx tsx scripts/audit-longform-actions.ts
 *   npx tsx scripts/audit-longform-actions.ts --root ../_peerrepos-20261223 --full
 *   npx tsx scripts/audit-longform-actions.ts --json evidence/longform-audit.json
 */
import fs from "node:fs";
import path from "node:path";
import { buildLongEditPlan, type LongPlanAction } from "../src/engine/long-targets";
import { applyLongPlanActions, rewriteLongform } from "../src/engine/longform-rewrite";

interface Args {
  root: string;
  json: string;
  full: boolean;
  maxFiles: number;
}

interface TargetAudit {
  blockIndex: number;
  actions: LongPlanAction[];
  changed: boolean;
  beforeChars: number;
  afterChars: number;
  protectedLines: number;
  skipReason: string;
}

interface FileAudit {
  file: string;
  visibleChars: number;
  eligible: boolean;
  targetCount: number;
  actionLayerChangedTargets: number;
  targets: TargetAudit[];
  full?: {
    targetCount: number;
    changedTargets: number;
    actionsApplied: number;
    actionOnlyTargets: number;
    fidelityBlocks: number;
    fidelityReviews: number;
    splitWalls: number;
  };
  error?: string;
}

const SKIP_DIRS = new Set([
  ".git",
  ".github",
  ".box-agent",
  ".workbuddy",
  "node_modules",
  "dist",
  "dist-cli",
  "coverage",
  "evidence",
  "artifacts",
  "logs",
]);

const MD_EXT = new Set([".md", ".markdown", ".txt"]);

function parseArgs(argv: string[]): Args {
  const rootArg = argv.find((a) => a.startsWith("--root="))?.slice("--root=".length);
  const jsonArg = argv.find((a) => a.startsWith("--json="))?.slice("--json=".length);
  const maxArg = argv.find((a) => a.startsWith("--max-files="))?.slice("--max-files=".length);
  return {
    root: path.resolve(rootArg ?? "../_peerrepos-20261223"),
    json: path.resolve(
      jsonArg ?? "evidence/longform-action-audit-20261225/audit-action-layer.json",
    ),
    full: argv.includes("--full"),
    maxFiles: maxArg ? Number(maxArg) : 2000,
  };
}

function walk(dir: string, out: string[]): void {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith(".") && ent.name !== ".") continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (SKIP_DIRS.has(ent.name)) continue;
      walk(p, out);
      continue;
    }
    if (ent.isFile() && MD_EXT.has(path.extname(ent.name).toLowerCase())) out.push(p);
  }
}

function visibleChars(text: string): number {
  return text.replace(/\s+/g, "").length;
}

/** 与引擎里的保护判定同口径的粗计数，只用于解释“为什么没动”，不参与改写。 */
function protectedLineCount(text: string): number {
  return text.split("\n").filter((line) => {
    return (
      /^\s*>/.test(line) ||
      /^\s*\|/.test(line) ||
      /^\s*(?:```|~~~)/.test(line) ||
      /^\s{4,}\S/.test(line) ||
      /^\s*(?:const|let|var|function|import|export|class|if|for|while|return|console)\b/.test(
        line,
      ) ||
      /=>|`|\{|\}|;\s*$/.test(line) ||
      /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\*\*)?(?:改写前|改写后|触发词|原始文本|示例|反例|骨架|触发|保护|动作|复扫|词表|禁用|黑名单|常用词|套话)(?:\*\*)?\s*[:：]/.test(
        line,
      ) ||
      /[（(][^）)]*(?:首先|其次|最后|一是|二是|一方面|综上所述|总而言之|总的来说|总之|由此可见|下一步|将继续|只有这样)[^）)]*[）)]/.test(
        line,
      ) ||
      /[“”"'「」][^“”"'「」]*(?:首先|其次|最后|一是|二是|一方面|综上所述|总而言之|总的来说|总之|由此可见|下一步|将继续|只有这样)[^“”"'「」]*[“”"'「」]/.test(
        line,
      )
    );
  }).length;
}

function hasEnumeration(text: string): boolean {
  return (
    (/一是/.test(text) && /二是/.test(text)) ||
    (/其一/.test(text) && /其二/.test(text)) ||
    (/一方面/.test(text) && /另一方面/.test(text)) ||
    (/首先/.test(text) && /(其次|最后|然后)/.test(text))
  );
}

function skipReason(text: string, actions: LongPlanAction[]): string {
  if (actions.length === 0) return "no-action";
  if (actions.includes("collapse-enumeration") && !hasEnumeration(text)) {
    return "collapse-no-sequence";
  }
  if (actions.includes("collapse-enumeration")) {
    return "collapse-protected-or-unmatched";
  }
  if (
    actions.includes("rewrite-opening") &&
    /^(?:近年来|随着|当前|在当今|下一步)/.test(text.trim())
  ) {
    return "opening-not-implemented";
  }
  if (actions.includes("rewrite-closing") && /(?:下一步|将继续|只有这样)/.test(text)) {
    return "closing-not-implemented";
  }
  if (actions.includes("tighten-formulaic")) return "tighten-only";
  return "no-op";
}

function auditFile(file: string, full: boolean): FileAudit | null {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const visible = visibleChars(text);
  if (visible <= 1200) return null;

  const out: FileAudit = {
    file: path.relative(process.cwd(), file),
    visibleChars: visible,
    eligible: true,
    targetCount: 0,
    actionLayerChangedTargets: 0,
    targets: [],
  };

  try {
    const plan = buildLongEditPlan(text);
    out.targetCount = plan.targets.length;
    for (const target of plan.targets) {
      const acted = applyLongPlanActions(target.text, target.actions);
      const changed = acted !== target.text;
      if (changed) out.actionLayerChangedTargets++;
      out.targets.push({
        blockIndex: target.blockIndex,
        actions: target.actions,
        changed,
        beforeChars: target.text.length,
        afterChars: acted.length,
        protectedLines: protectedLineCount(target.text),
        skipReason: changed ? "changed" : skipReason(target.text, target.actions),
      });
    }

    if (full && out.targetCount > 0) {
      const result = rewriteLongform(text, { maxTargets: plan.targets.length, seed: 20261225 });
      out.full = {
        targetCount: result.report.targetCount,
        changedTargets: result.report.changedTargets,
        actionsApplied: result.report.actionsApplied,
        actionOnlyTargets: result.report.actionOnlyTargets,
        fidelityBlocks: result.report.fidelityBlocks,
        fidelityReviews: result.report.fidelityReviews,
        splitWalls: result.report.splitWalls,
      };
    }
  } catch (err) {
    out.error = err instanceof Error ? err.message : String(err);
  }
  return out;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (!fs.existsSync(args.root)) {
    console.error(`审计根目录不存在：${args.root}`);
    process.exit(2);
  }
  const files: string[] = [];
  walk(args.root, files);
  files.sort();
  const audited: FileAudit[] = [];
  for (const file of files.slice(0, args.maxFiles)) {
    const a = auditFile(file, args.full);
    if (a) audited.push(a);
  }

  const allTargets = audited.flatMap((a) => a.targets);
  const changed = allTargets.filter((t) => t.changed);
  const targetsWithActions = allTargets.filter((t) => t.actions.length > 0);
  const changedActionTargets = targetsWithActions.filter((t) => t.changed);
  const plannedCounts: Record<string, number> = {};
  for (const t of allTargets) {
    for (const action of t.actions) plannedCounts[action] = (plannedCounts[action] ?? 0) + 1;
  }
  const skipCounts: Record<string, number> = {};
  for (const t of allTargets) {
    if (!t.changed) skipCounts[t.skipReason] = (skipCounts[t.skipReason] ?? 0) + 1;
  }

  const summary = {
    root: args.root,
    scannedMarkdown: files.length,
    eligibleDocs: audited.length,
    docsWithTargets: audited.filter((a) => a.targetCount > 0).length,
    docsWithActionChanges: audited.filter((a) => a.actionLayerChangedTargets > 0).length,
    fullRewrite: args.full,
    seed: 20261225,
    totalTargets: allTargets.length,
    changedTargets: changed.length,
    actionLayerChangedTargets: changed.length,
    humanizeOnlyTargets: allTargets.length - targetsWithActions.length,
    targetsWithActions: targetsWithActions.length,
    changedActionTargets: changedActionTargets.length,
    actionExecutionRate: targetsWithActions.length
      ? Number(((changedActionTargets.length / targetsWithActions.length) * 100).toFixed(1))
      : 0,
    fullRewriteTotals: {
      targets: audited.reduce((n, a) => n + (a.full?.targetCount ?? 0), 0),
      changedTargets: audited.reduce((n, a) => n + (a.full?.changedTargets ?? 0), 0),
      actionsApplied: audited.reduce((n, a) => n + (a.full?.actionsApplied ?? 0), 0),
      actionOnlyTargets: audited.reduce((n, a) => n + (a.full?.actionOnlyTargets ?? 0), 0),
      fidelityBlocks: audited.reduce((n, a) => n + (a.full?.fidelityBlocks ?? 0), 0),
      fidelityReviews: audited.reduce((n, a) => n + (a.full?.fidelityReviews ?? 0), 0),
      splitWalls: audited.reduce((n, a) => n + (a.full?.splitWalls ?? 0), 0),
    },
    plannedCounts,
    skipCounts,
    errors: audited.filter((a) => a.error).map((a) => ({ file: a.file, error: a.error })),
    files: audited,
  };

  fs.mkdirSync(path.dirname(args.json), { recursive: true });
  fs.writeFileSync(args.json, `${JSON.stringify(summary, null, 2)}\n`, "utf8");

  console.log("长文动作层审计");
  console.log(`根目录：${args.root}`);
  console.log(`扫描 Markdown：${summary.scannedMarkdown}，>1200 可见字：${summary.eligibleDocs}`);
  console.log(
    `有目标段：${summary.docsWithTargets} 篇，动作实际改动：${summary.docsWithActionChanges} 篇`,
  );
  console.log(
    `目标段：${summary.totalTargets}，其中计划动作段 ${summary.targetsWithActions}，纯 humanize 段 ${summary.humanizeOnlyTargets}`,
  );
  console.log(
    `动作改动：${summary.changedTargets}（占计划动作段 ${summary.actionExecutionRate}%），全目标执行率：${
      summary.totalTargets
        ? ((summary.changedTargets / summary.totalTargets) * 100).toFixed(1)
        : "0.0"
    }%`,
  );
  console.log(`计划动作：${JSON.stringify(summary.plannedCounts)}`);
  console.log(`未改动原因：${JSON.stringify(summary.skipCounts)}`);
  if (args.full) {
    const f = summary.fullRewriteTotals;
    console.log(
      `完整 rewrite：目标段 ${f.targets}，改动 ${f.changedTargets}，动作 ${f.actionsApplied}，actionOnly=${f.actionOnlyTargets}，compare block=${f.fidelityBlocks}，review=${f.fidelityReviews}，切墙=${f.splitWalls}`,
    );
  }
  if (summary.errors.length) console.log(`错误：${summary.errors.length}`);
  console.log(`报告：${args.json}`);
}

main();
