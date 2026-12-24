/**
 * 长文去模板：段落级定向目标选取（纯确定性，零模型调用）。
 *
 * 背景（2026-12-17 实测）：长文整篇/逐块改写时模型倾向保守，只删虚词；
 * 04 长调研改后「一是/二是/三是/四是」和公式化段首全部保留。改为只挑
 * 套话/排比密度最高的段落做定向改写，其余段落逐字保留，既能真正动结构
 * 骨架，又避免整篇重写引入风险与耗时。
 */

import type { RewriteStyle } from "./humanize-primitives";
import { ACADEMIC_DOC_RE } from "./classify-genre.ts";

/**
 * 政策固定语强制改写闸门：只在平实书面的公文/调研稿启用，把「以人民为中心」
 * 「高质量发展」按语境具体化；学术文风、学术/技术文档签名或口语体保留术语原样，
 * 避免改坏经济/政策类严谨表述。
 */
export function shouldRewritePolicyTerms(style: RewriteStyle, text = ""): boolean {
  if (style !== "plain") return false;
  return !ACADEMIC_DOC_RE.test(text);
}

/** 长文 aggressive 模式的最小可见字数：实测 1200~1300 字文档收益不稳定，仅对 >1600 字长文启用。 */
export const AGGRESSIVE_LONG_MIN_VISIBLE_CHARS = 1600;

/** 可见字（去空白）是否达到长文 aggressive 模式的篇幅门槛。 */
export function isAggressiveLongEligible(text: string): boolean {
  return text.replace(/\s+/g, "").length > AGGRESSIVE_LONG_MIN_VISIBLE_CHARS;
}

export interface ParagraphBlock {
  raw: string;
  /** 段后分隔符（保留原文 \n\n / \n 等排版） */
  sep: string;
}

export type LongSectionRole = "basic" | "problem" | "suggestion" | "general";
export type LongPlanAction =
  "collapse-enumeration" | "rewrite-opening" | "rewrite-closing" | "tighten-formulaic";

export interface LongParagraphTarget {
  blockIndex: number;
  text: string;
  score: number;
  heading: string;
  before: string;
  after: string;
  role: LongSectionRole;
  actions: LongPlanAction[];
}

/** 短长文单次最多定向改写多少段（控制调用次数与时长） */
export const LONG_SELECTIVE_MAX_TARGETS = 4;
/** 超长文按篇幅放宽目标段上限（最多 8 段），避免只改前 4 段留下大量模板段落 */
export function maxLongTargetsFor(text: string): number {
  const visible = text.replace(/\s+/g, "").length;
  if (visible <= 1600) return LONG_SELECTIVE_MAX_TARGETS;
  if (visible <= 2000) return 5;
  if (visible <= 2600) return 6;
  if (visible <= 3400) return 7;
  return 8;
}

/** 第二波补改：首波未覆盖的次高模板段落（最多 2 段），阈值放宽到 score>=2 */
export const LONG_SECOND_WAVE_MAX = 2;
export const LONG_SECOND_WAVE_THRESHOLD = 2;
/** 入选阈值：至少 1 个排比/套话骨架 + 1 处公式化词，或累积足够模板词 */
export const LONG_TARGET_THRESHOLD = 4;
/** 向上找所属小标题的最大回溯段数 */
const HEADING_LOOKBACK = 3;

export function splitParagraphBlocks(text: string): ParagraphBlock[] {
  // Windows CRLF（\r\n\r\n）也必须算空行；旧版只认 \n\n，整篇会被当成一个块，
  // 长文定向改写/墙段切分在 CRLF 文档上直接失效（2026-12-25 竞品 real 报告实测）。
  const parts = text.split(/(\r?\n(?:[ \t]*\r?\n)+)/);
  const out: ParagraphBlock[] = [];
  for (let i = 0; i < parts.length; i += 2) {
    out.push({ raw: parts[i] ?? "", sep: parts[i + 1] ?? "" });
  }
  return out;
}

export function joinParagraphBlocks(blocks: ParagraphBlock[]): string {
  return blocks.map((b) => b.raw + b.sep).join("");
}

const PARALLEL_MARKERS =
  /(?:首先|其次|再次|最后|一是|二是|三是|四是|五是|一方面|另一方面|不仅|与此同时|此外|综上所述|总而言之|总之|由此可见|值得注意的是)/g;
const FORMULAIC_WORDS =
  /(?:紧紧围绕|持续加大|不断完善|取得(?:了)?(?:阶段性|显著|明显)?(?:的)?成效|进一步|切实|积极|努力|深入推进|下一步|将继续|坚定不移|以人民为中心|高质量发展|全面提升|助力|赋能|打造|构建|持续优化|不断提升|统筹推进|聚焦发力|迈上新台阶)/g;
const FORMULAIC_OPENING = /^(?:近年来|随着|当前|在当今|首先|一是|下一步)/;

/** 独立成行的小节标题/编号标题（如「一、基本情况」「## 二、问题」）——永不作为改写目标 */
export function isHeadingLine(raw: string): boolean {
  const t = raw.trim();
  if (!t || t.includes("\n") || t.length > 40) return false;
  return /^(?:#{1,6}\s|[一二三四五六七八九十]+、|（[一二三四五六七八九十]+）|\d+[.、)）])/.test(t);
}

export function isParagraphTargetCandidate(raw: string): boolean {
  const t = raw.trim();
  if (t.length < 50) return false;
  if (!/[。！？；.!?]/.test(t)) return false;
  if (isHeadingLine(t)) return false;
  // YAML frontmatter / 分隔线块不是正文段落，改写会破坏元数据。
  if (/^---(?:\r?\n|$)/.test(t)) return false;
  // 代码块 / 表格 / Markdown 标题行不碰
  if (/^(?:```|\|)/.test(t) || /^#{1,6}\s/m.test(t)) return false;
  // 目录、章节清单、列表块不是“段落”：整块重写会把结构拆坏。
  if (looksLikeOutlineBlock(t)) return false;
  return true;
}

/** 多行目录/清单/列表块：行首是章节号、编号或项目符号，且有足够多的短行。 */
export function looksLikeOutlineBlock(raw: string): boolean {
  const t = raw.trim();
  if (!t.includes("\n")) return false;
  const lines = t
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 4) return false;
  const outline = lines.filter(
    (line) =>
      /^(?:第[一二三四五六七八九十百]+[章节]|[一二三四五六七八九十]+、|（[一二三四五六七八九十]+）|\d+(?:[.、)）]|-\s)|[-*+]\s)/.test(
        line,
      ) ||
      /\t/.test(line) ||
      /\s{2,}\d+$/.test(line),
  ).length;
  return outline >= 3 && outline / lines.length >= 0.5;
}

/** 只有成组的枚举/分点才值得 collapse；孤立的“再次”“最后”不是路标。 */
export function hasEnumerationSequence(text: string): boolean {
  const has = (re: RegExp): boolean => re.test(text);
  return (
    (has(/一是/) && has(/二是/)) ||
    (has(/其一/) && has(/其二/)) ||
    (has(/一方面/) && has(/另一方面/)) ||
    (has(/首先/) && (has(/其次/) || has(/最后/) || has(/然后/)))
  );
}

export function scoreLongParagraph(raw: string): number {
  const t = raw.trim();
  const parallel = (t.match(PARALLEL_MARKERS) ?? []).length;
  const formulaic = (t.match(FORMULAIC_WORDS) ?? []).length;
  const opening = FORMULAIC_OPENING.test(t) ? 1 : 0;
  return parallel * 3 + formulaic + opening * 2;
}

/** 排比骨架组：模型常把「一是…」整组换成「首先…」；残留检测按骨架族判定，防止跨组换皮逃逸。 */
const PARALLEL_FAMILIES: { label: string; re: RegExp }[] = [
  { label: "首先/其次/最后排比", re: /(?:首先|其次|再次|最后)/ },
  { label: "一是/二是/三是/四是排比", re: /(?:一是|二是|三是|四是|五是)/ },
  { label: "一方面/另一方面", re: /一方面|另一方面/ },
];

/** 序数/对举枚举骨架：只认成组枚举词，不把「此外」「与此同时」这类普通连接词算进来。 */
const ENUM_PARALLEL_RE = /首先|其次|再次|最后|一是|二是|三是|四是|五是|一方面|另一方面/g;

/**
 * 「主题：说明」式冒号并列句数（结构性模板残留，v0.9.95）。
 * 实测 2026-12-17 v12 输出：模型把「一是布局不均。二是供给不足。…」换成
 * 「布局不均：…。供给不足：…。」——词表标记清零，骨架原封不动。
 * 只数句首 2~24 字主题短语后紧跟冒号的句子；是否算残留由调用方加
 * 「原段有 ≥2 个枚举词」的前提（避免误伤「他说：…」这类正常用法）。
 */
const COLON_TOPIC_RE = /(?:^|[。！？\n])\s*[^。！？；\n：:]{2,24}[：:]/gm;
export function countColonTopicClauses(text: string): number {
  return (text.match(COLON_TOPIC_RE) ?? []).length;
}
export const COLON_PARALLEL_RESIDUAL = "冒号并列（主题：说明）";

const RESIDUAL_CHECKS: { label: string; re: RegExp; policy?: boolean }[] = [
  { label: "值得注意的是/综上所述/总而言之", re: /值得注意的是|综上所述|总而言之|总之|由此可见/ },
  { label: "紧紧围绕", re: /紧紧围绕/ },
  { label: "持续加大", re: /持续加大/ },
  { label: "不断完善", re: /不断完善/ },
  { label: "取得…成效", re: /取得(?:了)?(?:阶段性|显著|明显)?(?:的)?成效/ },
  { label: "下一步/将继续", re: /下一步|将继续/ },
  { label: "以人民为中心", re: /以人民为中心/, policy: true },
  { label: "高质量发展", re: /高质量发展/, policy: true },
];

/** 残留模板词的参考改法：返修提示里逐项给出，降低模型原样保留的概率。 */
export const RESIDUAL_REWRITE_HINTS: Record<string, string> = {
  "首先/其次/最后排比": "删去序数词，合并成有主次的一句或按因果/时间自然衔接",
  "一是/二是/三是/四是排比": "删去「一是/二是…」，合并成有主次的陈述",
  "一方面/另一方面": "改为顺承或转折句，不保留对举结构",
  "值得注意的是/综上所述/总而言之": "删去引子/总结套话，直接写信息",
  紧紧围绕: "改为「围绕」「紧扣」等",
  持续加大: "改为「加大」「增加」等",
  不断完善: "改为「完善」「健全」「补齐」等，去掉「不断」",
  "取得…成效": "删去空泛评价，改为具体结果；不要整句删掉事实",
  "下一步/将继续": "改为「接下来」「后续」或直接交代要做的事",
  以人民为中心: "改为「以群众需求为导向」「把群众需求放在首位」等",
  高质量发展: "改为「提质增效」「提升服务质量」等",
  [COLON_PARALLEL_RESIDUAL]:
    "不要用「主题：说明」的冒号并列顶替序数词；把并列项合并成有主次、有因果或时间衔接的连贯陈述，主题词融进句子里",
};

/** 返回原段与改写后段落共同残留的模板表达（用于触发定向返修）。 */
export function residualTemplateMarkers(
  original: string,
  rewritten: string,
  opts?: { rewritePolicyTerms?: boolean },
): string[] {
  const rewritePolicy = opts?.rewritePolicyTerms ?? true;
  const labels: string[] = [];
  // 原段存在任一排比骨架时，改写稿只要仍出现任一族排比（哪怕换了一组词）都算残留。
  if (PARALLEL_FAMILIES.some((f) => f.re.test(original))) {
    for (const family of PARALLEL_FAMILIES) {
      if (family.re.test(rewritten)) labels.push(family.label);
    }
  }
  // 序数排比换成「主题：说明」的冒号并列：词表标记没了，骨架还在（2026-12-17 实测）。
  if (
    (original.match(ENUM_PARALLEL_RE) ?? []).length >= 2 &&
    countColonTopicClauses(rewritten) >= 2
  ) {
    labels.push(COLON_PARALLEL_RESIDUAL);
  }
  for (const c of RESIDUAL_CHECKS) {
    if (c.policy && !rewritePolicy) continue;
    if (c.re.test(original) && c.re.test(rewritten)) labels.push(c.label);
  }
  return labels;
}

function headingOf(blocks: ParagraphBlock[], idx: number): string {
  for (let j = idx - 1; j >= Math.max(0, idx - HEADING_LOOKBACK); j--) {
    const t = blocks[j].raw.trim();
    if (!t) continue;
    if (isHeadingLine(t)) return t;
  }
  const first = blocks[0]?.raw.trim() ?? "";
  if (
    first &&
    first !== blocks[idx]?.raw.trim() &&
    !first.includes("\n") &&
    first.length <= 40 &&
    !/[。！？]$/.test(first)
  ) {
    return first;
  }
  return "";
}

export function sectionRoleOf(heading: string): LongSectionRole {
  const h = heading.trim();
  if (/(问题|不足|短板|挑战|困难|隐患)/.test(h)) return "problem";
  if (/(建议|措施|下一步|对策|打算|计划|展望|安排)/.test(h)) return "suggestion";
  if (/(基本情况|现状|概况|背景|成效|做法|情况)/.test(h)) return "basic";
  return "general";
}

export function plannedActionsOf(text: string): LongPlanAction[] {
  const t = text.trim();
  const actions: LongPlanAction[] = [];
  // 计划动作必须和动作层可执行条件一致：只有“一是/二是”“首先/其次”这类
  // 成组枚举才排 collapse；否则会把「不仅…与此同时…」误报成可折叠排比。
  if (hasEnumerationSequence(t)) actions.push("collapse-enumeration");
  if (FORMULAIC_OPENING.test(t)) actions.push("rewrite-opening");
  if (/(?:下一步|将继续|综上所述|总而言之|只有这样)/.test(t)) actions.push("rewrite-closing");
  if ((t.match(FORMULAIC_WORDS) ?? []).length >= 2) actions.push("tighten-formulaic");
  return actions;
}

export function selectLongParagraphTargets(
  text: string,
  opts?: { threshold?: number; maxTargets?: number },
): { blocks: ParagraphBlock[]; targets: LongParagraphTarget[]; totalCandidates: number } {
  const blocks = splitParagraphBlocks(text);
  const threshold = opts?.threshold ?? LONG_TARGET_THRESHOLD;
  const maxTargets = opts?.maxTargets ?? maxLongTargetsFor(text);
  const candidates: LongParagraphTarget[] = [];
  let totalCandidates = 0;
  blocks.forEach((b, idx) => {
    if (!isParagraphTargetCandidate(b.raw)) return;
    totalCandidates++;
    const score = scoreLongParagraph(b.raw);
    if (score < threshold) return;
    const heading = headingOf(blocks, idx);
    candidates.push({
      blockIndex: idx,
      text: b.raw.trim(),
      score,
      heading,
      before: (blocks[idx - 1]?.raw.trim() ?? "").slice(-220),
      after: (blocks[idx + 1]?.raw.trim() ?? "").slice(0, 220),
      role: sectionRoleOf(heading),
      actions: plannedActionsOf(b.raw),
    });
  });
  candidates.sort((a, b) => b.score - a.score || a.blockIndex - b.blockIndex);
  const targets = candidates
    .slice(0, Math.max(0, maxTargets))
    .sort((a, b) => a.blockIndex - b.blockIndex);
  return { blocks, targets, totalCandidates };
}

/* ----------------------------- P1：全局改造计划（确定性生成，零模型调用） ----------------------------- */

export interface LongEditPlan {
  title: string;
  blocks: ParagraphBlock[];
  sections: { heading: string; role: LongSectionRole }[];
  targets: LongParagraphTarget[];
  totalCandidates: number;
}

export function buildLongEditPlan(
  text: string,
  opts?: { threshold?: number; maxTargets?: number },
): LongEditPlan {
  const { blocks, targets, totalCandidates } = selectLongParagraphTargets(text, opts);
  const first = blocks[0]?.raw.trim() ?? "";
  const title =
    first && !first.includes("\n") && first.length <= 40 && !/[。！？]$/.test(first) ? first : "";
  const sections: { heading: string; role: LongSectionRole }[] = [];
  for (const b of blocks) {
    if (isHeadingLine(b.raw)) {
      const heading = b.raw.trim();
      sections.push({ heading, role: sectionRoleOf(heading) });
    }
  }
  return { title, blocks, sections, targets, totalCandidates };
}

const ROLE_LABEL: Record<LongSectionRole, string> = {
  basic: "基本情况/成效",
  problem: "存在问题",
  suggestion: "建议/下一步",
  general: "一般段落",
};

const ACTION_LABEL: Record<LongPlanAction, string> = {
  "collapse-enumeration":
    "把段内「一是…二是…三是…」「首先…其次…最后…」等并列排比合并成有主次的句子，不得保留整组排比",
  "rewrite-opening": "改写公式化段首/空泛铺垫，直接落到具体主语和动作",
  "rewrite-closing": "收紧升华式收尾/总结式套话，不删事实",
  "tighten-formulaic": "删去空泛评价与模板化措辞，保留举措、对象与数据",
};

export function formatLongPlanBlock(plan: LongEditPlan, target: LongParagraphTarget): string {
  const outline = plan.sections
    .map((s, i) => `${i + 1}. ${s.heading}（${ROLE_LABEL[s.role]}）`)
    .join("\n");
  const tasks =
    target.actions.map((a) => `- ${ACTION_LABEL[a]}`).join("\n") || "- 按去模板规则做实质句式改写";
  return (
    `【全文改造计划 · 仅供理解，绝不输出】\n` +
    `文档标题：${plan.title || "（无）"}\n` +
    `全文章节：\n${outline || "（无独立小节）"}\n` +
    `当前小节：${target.heading || "（无）"}（${ROLE_LABEL[target.role]}）\n` +
    `本文段改造任务：\n${tasks}\n` +
    `全局一致性：各改写段都用自然句式表达，不得跨小节移动事实，不得改动标题/编号/数字/引文。`
  );
}
