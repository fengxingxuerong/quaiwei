/**
 * 逐句审阅（共享入口）：把 revision.ts 的「原稿 ↔ 改写稿」句级对齐结果
 * 整理成可序列化的审阅单，供 MCP `review_sentences` 与 CLI `--sentence-review` 共用。
 *
 * 职责边界：
 *  · 只对齐、只提示风险，不改写、不评判文采；
 *  · 风险提示来自 revisionWarnings（数值或单位、作者视角、推测语气、句序与指代、条件或用词）；
 *  · 每组再按确定性信号标「等义 / 猜测 / 删除」，标签不是语义证明；
 *  · restore 里的编号（1 起）表示「这组保留原文」，其余组采用改写稿，拼出组合稿。
 */
import { alignRevisions, composeRevision, revisionWarnings, type Revision } from "./revision";

export type ReviewLabel = "等义" | "猜测" | "删除";

export interface ReviewLabelInfo {
  label: ReviewLabel;
  reason: string;
}

/** 审阅标签：只按确定性信号分级，不声称逐字等价。 */
export function classifyRevision(row: Revision, warnings?: string[]): ReviewLabelInfo {
  const notes = warnings ?? revisionWarnings(row);
  if (row.original.trim() && !row.proposed.trim()) {
    return { label: "删除", reason: "整句删去" };
  }
  if (!row.original.trim() && row.proposed.trim()) {
    return { label: "猜测", reason: "原文无此内容，需核对是否新增" };
  }
  if (notes.length) {
    return { label: "猜测", reason: notes.join("、") };
  }
  return { label: "等义", reason: "未检测到数字/语义风险，仍需人工复核" };
}

export interface SentenceReviewGroup extends Revision {
  /** 1 起的组编号（与 restore 对应） */
  index: number;
  changed: boolean;
  warnings: string[];
  /** 等义 / 猜测 / 删除；只是风险分级，不是语义证明 */
  label: ReviewLabel;
  labelReason: string;
}

export interface SentenceReviewResult {
  total: number;
  changed: number;
  warningsTotal: number;
  groups: SentenceReviewGroup[];
  labelCounts: { equivalent: number; guess: number; delete: number };
  /** 已排序去重后的 restore 编号 */
  restored: number[];
  /** 按 restore 选择后拼出的稿子（不传 restore 时 = 全采用改写稿） */
  composedText: string;
}

export function sentenceReview(
  original: string,
  draft: string,
  restore: number[] = [],
): SentenceReviewResult {
  const raw = alignRevisions(original, draft);
  const groups: SentenceReviewGroup[] = raw.map((g, i) => {
    const warnings = revisionWarnings(g);
    const meta = classifyRevision(g, warnings);
    return {
      index: i + 1,
      first: g.first,
      last: g.last,
      original: g.original,
      proposed: g.proposed,
      ...(g.crossed ? { crossed: true } : {}),
      changed: g.original !== g.proposed,
      warnings,
      label: meta.label,
      labelReason: meta.reason,
    };
  });
  const total = groups.length;
  const count = (label: ReviewLabel) => groups.filter((g) => g.label === label).length;
  const restored = [...new Set(restore)].sort((a, b) => a - b);
  const bad = restored.filter((i) => !Number.isInteger(i) || i < 1 || i > total);
  if (bad.length) {
    throw new RangeError(
      `restore 编号越界：${bad.join(",")}（共 ${total} 组，合法编号 1~${total}）`,
    );
  }
  const composedText = composeRevision(groups, new Set(restored));
  return {
    total,
    changed: groups.filter((g) => g.changed).length,
    warningsTotal: groups.reduce((s, g) => s + g.warnings.length, 0),
    groups,
    labelCounts: {
      equivalent: count("等义"),
      guess: count("猜测"),
      delete: count("删除"),
    },
    restored,
    composedText,
  };
}

const clip = (s: string, n: number): string => (s.length <= n ? s : s.slice(0, n) + "…");

/** 给人/AI 看的文本版审阅单（MCP 工具正文用；结构化数据在 structuredContent） */
export function formatSentenceReview(r: SentenceReviewResult, maxGroups = 80): string {
  const lines: string[] = [];
  lines.push(
    `逐句审阅：共 ${r.total} 组，其中 ${r.changed} 组有改动，风险提示 ${r.warningsTotal} 条` +
      ` · 等义 ${r.labelCounts.equivalent} / 猜测 ${r.labelCounts.guess} / 删除 ${r.labelCounts.delete}` +
      (r.restored.length ? ` · 已指定保留原文的组：${r.restored.join(",")}` : ""),
  );
  const shown = r.groups.slice(0, maxGroups);
  for (const g of shown) {
    const span = g.first === g.last ? `第 ${g.first} 句` : `第 ${g.first}~${g.last} 句`;
    if (!g.changed) {
      lines.push(`${g.index}. [${span}] 未改：${clip(g.original, 60)}`);
      continue;
    }
    lines.push(`${g.index}. [${span}] [${g.label}] 原：${clip(g.original, 60)}`);
    lines.push(`   改：${clip(g.proposed, 60) || "（整句删去）"}`);
    if (g.warnings.length) lines.push(`   ⚠ ${g.warnings.join("、")}`);
  }
  if (r.groups.length > shown.length) {
    lines.push(`…另有 ${r.groups.length - shown.length} 组未列出，见 structuredContent.groups`);
  }
  lines.push("");
  lines.push("组合稿（按 restore 选择；未指定则全采用改写稿）：");
  lines.push(r.composedText);
  return lines.join("\n");
}
