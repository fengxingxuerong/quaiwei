/**
 * 2026-12-25 第 41 轮：长文定向重写（确定性，零模型调用）。
 *
 * 不是整篇重写，而是三步：
 *  1) 用 buildLongEditPlan 挑出模板密度最高的段落，先执行可确定的路标动作
 *     （删“一是/二是/首先/其次”“综上所述”等）；
 *  2) 再逐段 humanize；只有 compareFidelity 无 block/review 才接受，否则保留原段；
 *  3) 把 >420 字、≥6 句的「墙段」在句末切成两段（仅排版，不改字）。
 *
 * 这样结构改动有边界：标题、数字、引用、代码不动；每次改动都能被 compare 复核。
 */
import { humanize, type HumanizeOptions } from "./humanize";
import { compareFidelity, type FidelityReport } from "./fidelity-compare";
import {
  buildLongEditPlan,
  hasEnumerationSequence,
  isHeadingLine,
  joinParagraphBlocks,
  splitParagraphBlocks,
  type LongPlanAction,
} from "./long-targets";

export const LONGFORM_REWRITE_MIN_VISIBLE = 1200;
export const WALL_PARAGRAPH_MIN_CHARS = 420;
export const WALL_PARAGRAPH_MIN_SENTENCES = 6;

export type CollapseStyle = "delete" | "connective";

export interface LongformRewriteOptions extends HumanizeOptions {
  /** 最多改几个模板段；默认沿用 buildLongEditPlan 的 4/5/6/7/8 档 */
  maxTargets?: number;
  /** 是否做墙段切分，默认 true */
  splitWalls?: boolean;
  /** 枚举处理：delete=只删路标；connective=用“同时/此外/最终”保留层次，默认 delete */
  collapseStyle?: CollapseStyle;
}

export interface LongformActionDetail {
  blockIndex: number;
  actions: LongPlanAction[];
  changed: boolean;
  before: string;
  after: string;
}

export interface LongformRewriteReport {
  visibleChars: number;
  eligible: boolean;
  targetCount: number;
  changedTargets: number;
  splitWalls: number;
  rejectedTargets: number;
  actionsApplied: number;
  actionOnlyTargets: number;
  actionDetails: LongformActionDetail[];
  fidelityBlocks: number;
  fidelityReviews: number;
  targetDetails: Array<{
    blockIndex: number;
    accepted: boolean;
    mode: "humanize" | "action-only";
    blocks: number;
    reviews: number;
    before: string;
    after: string;
  }>;
}

export interface LongformRewriteResult {
  text: string;
  report: LongformRewriteReport;
}

const sentenceEnds = (s: string): number => (s.match(/[。！？!?]/g) ?? []).length;

const ENUM_NOUN_AFTER_FINAL = /^(?:阶段|一步|一期|一天|一次|一点|期限|结果|结论|机会|时刻|才|的)/;

/** 这些行是示例/引用/代码/表格，删路标会破坏语义，动作层直接跳过。 */
function isActionProtectedLine(line: string): boolean {
  if (
    /^\s*>/.test(line) ||
    /^\s*\|/.test(line) ||
    /^\s*(?:```|~~~)/.test(line) ||
    /^\s{4,}\S/.test(line) ||
    /^\s*(?:[-*+]\s+|\d+[.)]\s+)?(?:\*\*)?(?:改写前|改写后|触发词|原始文本|示例|反例|骨架|触发|保护|动作|复扫|词表|禁用|黑名单|常用词|套话)(?:\*\*)?\s*[:：]/.test(
      line,
    )
  ) {
    return true;
  }
  // 代码行、模板字符串、行内代码：里面出现的“首先/其次”是数据，不是行文路标。
  if (
    /^\s*(?:const|let|var|function|import|export|class|if|for|while|return|console)\b/.test(line) ||
    /=>|`|\{|\}|;\s*$/.test(line)
  ) {
    return true;
  }
  // 括号/引号里的枚举或套话通常是“举例/词表”，删了会改变示例本身。
  if (
    /[（(][^）)]*(?:首先|其次|最后|一是|二是|一方面|综上所述|总而言之|总的来说|总之|由此可见|下一步|将继续|只有这样)[^）)]*[）)]/.test(
      line,
    )
  ) {
    return true;
  }
  if (
    /[“”"'「」][^“”"'「」]*(?:首先|其次|最后|一是|二是|一方面|综上所述|总而言之|总的来说|总之|由此可见|下一步|将继续|只有这样)[^“”"'「」]*[“”"'「」]/.test(
      line,
    )
  ) {
    return true;
  }
  return false;
}

function applyLineActions(
  line: string,
  actions: LongPlanAction[],
  collapseSequence: boolean,
  collapseStyle: CollapseStyle,
): string {
  let out = line;
  if (actions.includes("collapse-enumeration") && collapseSequence) {
    // 「其次来自…」直接删会变成两个并列的「来自…」，用「也」承接更自然；
    // 后面带逗号的枚举仍走删路标，不插入额外连接词。
    out = out.replace(/其次(?=[\u4e00-\u9fa5])/g, "也");
    if (collapseStyle === "connective") {
      // 带标点的枚举不“全删”，改成有层次的承接：第二项“同时”，第三项“此外”，
      // 收尾“最终”。只处理显式标点，避免把“再次运行”这类副词改成连接词。
      out = out
        .replace(/其次([、，,：:；;]\s*)/g, "同时$1")
        .replace(/再次([、，,：:；;]\s*)/g, "此外$1")
        .replace(/然后([、，,：:；;]\s*)/g, "随后$1")
        .replace(/接着([、，,：:；;]\s*)/g, "随后$1")
        .replace(/最后([、，,：:；;]\s*)/g, "最终$1")
        .replace(/二是([、，,：:；;]\s*)/g, "同时$1")
        .replace(/(?:三是|四是|五是|其三)([、，,：:；;]\s*)/g, "此外$1")
        .replace(/其二([、，,：:；;]\s*)/g, "同时$1")
        .replace(/另一方面([、，,：:；;]\s*)/g, "同时$1");
    } else {
      // 删除模式：「再次」只在带标点时当枚举路标删；「再次运行/再次确认」是
      // 普通副词，不能因为同段有「首先/其次」就被误删。
      out = out.replace(/再次[、，,：:；;]\s*/g, "");
    }
    out = out.replace(
      /(一是|二是|三是|四是|五是|其一|其二|其三|首先|其次|最后|然后|接着|一方面|另一方面)([、，,：:]?\s*)/g,
      (match, marker: string, _tail: string, offset: number, whole: string) => {
        // “最后阶段/最后一步/最后的结果”里的最后是实义词，不是收尾路标。
        if (marker === "最后" && ENUM_NOUN_AFTER_FINAL.test(whole.slice(offset + match.length))) {
          return match;
        }
        return "";
      },
    );
  }
  if (actions.includes("rewrite-opening")) {
    out = out.replace(
      /^\s*(?:首先|其次|再次|最后|此外|另外|总的来说|综上所述|总而言之|总之)[、，,：:]\s*/,
      "",
    );
  }
  if (actions.includes("rewrite-closing")) {
    // 这些是官方腔套式，不是事实本身；替换比删除更稳，时间/动作都保留。
    out = out
      .replace(/下一步/g, "接下来")
      .replace(/将继续/g, "会继续")
      .replace(/只有这样/g, "这样");
    out = out.replace(
      /(^|[。！？]\s*)(?:综上所述|总而言之|总的来说|总之|由此可见)[、，,：:]\s*/g,
      "$1",
    );
  }
  return out;
}

/**
 * 执行长文计划里的确定性动作。
 *
 * 这里只做“删路标、不改命题”的部分：一是/二是、首先/其次、综上所述这类
 * 枚举与收尾标记可以删，事实、数字、断言都保持原样；真正的同义改写仍交给
 * humanize，并由 compareFidelity 兜底。rewrite-opening/tighten-formulaic
 * 目前主要作为 humanize 的选择依据，不在这里做语义级重写。
 */
export function applyLongPlanActions(
  text: string,
  actions: LongPlanAction[],
  opts: { collapseStyle?: CollapseStyle } = {},
): string {
  if (actions.length === 0) return text;
  // 枚举组可能跨行（「其一，…」「其二，…」各占一行）；序列判定必须看整块，
  // 否则单行永远凑不齐一组，动作层会把整块安全地“什么都不做”。
  // 只看未被保护的行，避免引用/示例里的“其一/其二”给正文授权。
  const actionable = text
    .split("\n")
    .filter((line) => !isActionProtectedLine(line))
    .join("\n");
  const collapseSequence =
    actions.includes("collapse-enumeration") && hasEnumerationSequence(actionable);
  const collapseStyle = opts.collapseStyle ?? "delete";
  return text
    .split("\n")
    .map((line) =>
      isActionProtectedLine(line)
        ? line
        : applyLineActions(line, actions, collapseSequence, collapseStyle),
    )
    .join("\n");
}

/** 在句末把墙段切成两段；切点取最接近中点、且两侧各 ≥2 句的位置。 */
function splitWallParagraph(raw: string): string[] | null {
  if (raw.length < WALL_PARAGRAPH_MIN_CHARS) return null;
  if (sentenceEnds(raw) < WALL_PARAGRAPH_MIN_SENTENCES) return null;
  const sentences = raw.match(/[^。！？!?]*[。！？!?]+|[^。！？!?]+$/g) ?? [];
  let best = 2;
  let bestDist = Infinity;
  for (let i = 2; i <= sentences.length - 2; i++) {
    const left = sentences.slice(0, i).join("").trim();
    const dist = Math.abs(left.length - raw.length / 2);
    if (dist < bestDist) {
      best = i;
      bestDist = dist;
    }
  }
  const first = sentences.slice(0, best).join("").trim();
  const second = sentences.slice(best).join("").trim();
  return [first, second];
}

export function rewriteLongform(
  text: string,
  opts: LongformRewriteOptions = {},
): LongformRewriteResult {
  const visibleChars = text.replace(/\s+/g, "").length;
  const { collapseStyle = "delete", ...humanizeOpts } = opts;
  const baseReport: LongformRewriteReport = {
    visibleChars,
    eligible: visibleChars > LONGFORM_REWRITE_MIN_VISIBLE,
    targetCount: 0,
    changedTargets: 0,
    splitWalls: 0,
    rejectedTargets: 0,
    actionsApplied: 0,
    actionOnlyTargets: 0,
    actionDetails: [],
    fidelityBlocks: 0,
    fidelityReviews: 0,
    targetDetails: [],
  };
  if (!baseReport.eligible) return { text, report: baseReport };
  // 强度 0 是明确的“不改”契约：连墙段排版和动作剥离都不做。
  if ((opts.intensity ?? 0.6) <= 0) return { text, report: baseReport };

  const plan = buildLongEditPlan(text, { maxTargets: opts.maxTargets });
  const blocks = splitParagraphBlocks(text);
  baseReport.targetCount = plan.targets.length;

  // 1) 模板段：逐段改，compare 有 block 就整段回退。
  for (const target of plan.targets) {
    const block = blocks[target.blockIndex];
    if (!block || isHeadingLine(block.raw)) continue;
    const before = block.raw;
    const acted = applyLongPlanActions(before, target.actions, { collapseStyle });
    const actionChanged = acted !== before;
    const humanized = humanize(acted, {
      ...humanizeOpts,
      // 目标段脱离全文后没有「复盘/报告」上下文；默认 academic 语体，
      // 确保「不仅」不被降成「不光」、正式名词不被口语化。
      style: opts.style ?? "academic",
      formalRegister: opts.formalRegister ?? true,
      sentenceBoundary: "preserve",
      enhancementMode: false,
      structural: false,
      convergence: false,
    });
    let after = humanized;
    let cmp: FidelityReport = compareFidelity(before, after);
    let mode: "humanize" | "action-only" = "humanize";
    let accepted = cmp.blocks === 0 && cmp.reviews === 0;

    // humanize 没过 compare 时，不要把已经通过 compare 的动作改动一起丢掉。
    // 只回退到“动作层结果”，并再次用同一把尺验收；动作层不通过则整段回退。
    if (!accepted && actionChanged) {
      const actionCmp = compareFidelity(before, acted);
      if (actionCmp.blocks === 0 && actionCmp.reviews === 0) {
        after = acted;
        cmp = actionCmp;
        mode = "action-only";
        accepted = true;
        baseReport.actionOnlyTargets++;
      }
    }
    if (after === before) {
      baseReport.rejectedTargets++;
      continue;
    }
    baseReport.targetDetails.push({
      blockIndex: target.blockIndex,
      accepted,
      mode,
      blocks: cmp.blocks,
      reviews: cmp.reviews,
      before,
      after,
    });
    baseReport.fidelityBlocks += cmp.blocks;
    baseReport.fidelityReviews += cmp.reviews;
    if (accepted) {
      block.raw = after;
      baseReport.changedTargets++;
      if (actionChanged) {
        baseReport.actionsApplied++;
        baseReport.actionDetails.push({
          blockIndex: target.blockIndex,
          actions: target.actions,
          changed: true,
          before,
          after: acted,
        });
      }
    } else {
      baseReport.rejectedTargets++;
    }
  }

  // 2) 墙段切分：只加空行，不改字。
  if (opts.splitWalls !== false) {
    for (const block of blocks) {
      if (isHeadingLine(block.raw)) continue;
      if (/^\s*(?:```|\||>|[-*+]\s|\d+[.)]\s| {4}|\t)/m.test(block.raw)) continue;
      const parts = splitWallParagraph(block.raw.trim());
      if (!parts) continue;
      // 保留原文件换行风格：块内本身通常不含换行，行尾在 sep 或全文里判断。
      const nl = block.sep.includes("\r\n") || text.includes("\r\n") ? "\r\n" : "\n";
      block.raw = parts.join(nl + nl);
      baseReport.splitWalls++;
    }
  }

  return { text: joinParagraphBlocks(blocks), report: baseReport };
}
