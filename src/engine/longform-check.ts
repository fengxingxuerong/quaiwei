/**
 * 长文体检（离线、确定性，零模型调用）：把 v0.9.94/v0.9.95 的长文验收口径
 * 收拢成一个共享入口，供 CLI `--long-check` 与 MCP `longform_check` 共用。
 *
 * 四项主指标（与 scripts/long-bench.ts 同源）：
 *  1) 模板标记（templateMarkerStats：29 项词表 + 每千字密度 + 冒号并列句数）
 *  2) 本地 AI 味代理分（detectAI，与引擎共用词表，只在同篇前后对比里有意义）
 *  3) 语体指数（registerIndex，量书面度，不是 AI 味）
 *  4) 段落级定向目标（buildLongEditPlan：哪些段值得动、动什么）
 *
 * 边界：本模块只读不改，不联网、不调模型；它给的是确定性计数与定位，
 * 不是「像不像人写」的结论，也不承诺通过任何检测器。
 */
import type { RewriteStyle } from "./humanize-primitives";
import { detectAI } from "./detector";
import { registerIndex } from "./register-metrics";
import { templateMarkerStats, type TemplateMarkerCount } from "./long-metrics";
import {
  buildLongEditPlan,
  shouldRewritePolicyTerms,
  type LongPlanAction,
  type LongSectionRole,
} from "./long-targets";

/** 长文分块/定向去模板的篇幅门槛（与 src/api/llm-chunk.ts 的 CHUNK_THRESHOLD 同值） */
export const LONGFORM_MIN_VISIBLE_CHARS = 1200;

export interface LongformTargetSummary {
  /** 非空段落序号（1 起，便于人读） */
  paragraph: number;
  /** 空行分割后的块下标（0 起，与 buildLongEditPlan 对齐） */
  blockIndex: number;
  score: number;
  role: LongSectionRole;
  heading: string;
  actions: LongPlanAction[];
  chars: number;
  preview: string;
}

export interface LongformMetrics {
  chars: number;
  visibleChars: number;
  paragraphs: number;
  /** 可见字 > 1200（达到长文分块/定向去模板的触发门槛） */
  longformEligible: boolean;
  templateMarkers: number;
  templatePer1k: number;
  templateBreakdown: TemplateMarkerCount[];
  colonTopicClauses: number;
  proxyScore: number;
  registerIndex: number;
  registerLabel: string;
  candidateCount: number;
  targetCount: number;
  targets: LongformTargetSummary[];
  sections: { heading: string; role: LongSectionRole }[];
}

export interface LongformDelta {
  metric: string;
  label: string;
  before: number;
  after: number;
  delta: number;
  /** lower-better = 数值越低越好；neutral = 只作参考，不能单独当结论 */
  direction: "lower-better" | "neutral";
}

export interface LongformCheckOptions {
  /** 文风，只影响政策固定语是否计入模板标记（academic / 学术文档不计） */
  style?: RewriteStyle;
  /** 显式覆盖 rewritePolicyTerms（对比前后稿时用原文的判定，保证同一把尺子） */
  rewritePolicyTerms?: boolean;
}

const clipPreview = (s: string, n = 48): string => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : t.slice(0, n) + "…";
};

export function longformMetrics(text: string, opts: LongformCheckOptions = {}): LongformMetrics {
  const style = opts.style ?? "plain";
  const rewritePolicyTerms = opts.rewritePolicyTerms ?? shouldRewritePolicyTerms(style, text);
  const stats = templateMarkerStats(text, { rewritePolicyTerms });
  const plan = buildLongEditPlan(text);
  const ordinal = new Map<number, number>();
  let paragraphs = 0;
  plan.blocks.forEach((b, i) => {
    if (b.raw.trim()) ordinal.set(i, ++paragraphs);
  });
  const targets: LongformTargetSummary[] = plan.targets.map((t) => ({
    paragraph: ordinal.get(t.blockIndex) ?? t.blockIndex + 1,
    blockIndex: t.blockIndex,
    score: t.score,
    role: t.role,
    heading: t.heading,
    actions: t.actions,
    chars: t.text.length,
    preview: clipPreview(t.text),
  }));
  const reg = registerIndex(text);
  const visibleChars = text.replace(/\s+/g, "").length;
  return {
    chars: text.length,
    visibleChars,
    paragraphs,
    longformEligible: visibleChars > LONGFORM_MIN_VISIBLE_CHARS,
    templateMarkers: stats.total,
    templatePer1k: stats.per1k,
    templateBreakdown: stats.breakdown,
    colonTopicClauses: stats.colonTopicClauses,
    proxyScore: detectAI(text).probability,
    registerIndex: reg.index,
    registerLabel: reg.label,
    candidateCount: plan.totalCandidates,
    targetCount: targets.length,
    targets,
    sections: plan.sections,
  };
}

/** 改写前后的四项对照（外加可见字数）。delta = after - before。 */
export function compareLongform(before: LongformMetrics, after: LongformMetrics): LongformDelta[] {
  const row = (
    metric: string,
    label: string,
    b: number,
    a: number,
    direction: LongformDelta["direction"],
  ): LongformDelta => ({
    metric,
    label,
    before: b,
    after: a,
    delta: +(a - b).toFixed(1),
    direction,
  });
  return [
    row(
      "templateMarkers",
      "模板标记",
      before.templateMarkers,
      after.templateMarkers,
      "lower-better",
    ),
    row(
      "colonTopicClauses",
      "冒号并列",
      before.colonTopicClauses,
      after.colonTopicClauses,
      "lower-better",
    ),
    row(
      "proxyScore",
      "AI 味检测分（detectAI，同词表，仅参考）",
      before.proxyScore,
      after.proxyScore,
      "neutral",
    ),
    row(
      "registerIndex",
      "语体指数（书面度，非 AI 味）",
      before.registerIndex,
      after.registerIndex,
      "neutral",
    ),
    row("visibleChars", "可见字数", before.visibleChars, after.visibleChars, "neutral"),
  ];
}

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

export function formatLongformMetrics(m: LongformMetrics): string {
  const lines: string[] = [];
  lines.push(
    `可见字 ${m.visibleChars} · 总字符 ${m.chars} · 非空段落 ${m.paragraphs} · 长文门槛(>${LONGFORM_MIN_VISIBLE_CHARS})：${
      m.longformEligible ? "达到" : "未达到（通常不会走长文定向路径）"
    }`,
  );
  const breakdown = m.templateBreakdown.length
    ? `（${m.templateBreakdown.map((b) => `${b.marker}×${b.count}`).join("、")}）`
    : "";
  lines.push(`模板标记 ${m.templateMarkers} 处 · ${m.templatePer1k}/千字${breakdown}`);
  lines.push(
    `冒号并列（主题：说明）${m.colonTopicClauses} 处 · 定向目标段 ${m.targetCount}/${m.candidateCount} 段`,
  );
  lines.push(
    `本地 AI 味检测分（detectAI）${m.proxyScore} / 100 · 语体指数 ${m.registerIndex}（${m.registerLabel}，量书面度不是 AI 味）`,
  );
  if (m.targets.length) {
    lines.push("目标段（按段落序号）：");
    m.targets.forEach((t, i) => {
      const head = t.heading ? ` · 小节「${t.heading}」` : "";
      lines.push(
        `${i + 1}. 第 ${t.paragraph} 段 · 得分 ${t.score} · ${t.role}${head} · 动作 ${t.actions.join("/") || "按去模板规则改写"}`,
      );
      lines.push(`   ${t.preview}`);
    });
  } else {
    lines.push("没有达到阈值的定向目标段（套话/排比密度未到 4 分）。");
  }
  return lines.join("\n");
}

export function formatLongformDelta(deltas: LongformDelta[]): string {
  return deltas.map((d) => `${d.label} ${d.before} → ${d.after}（${signed(d.delta)}）`).join("；");
}
