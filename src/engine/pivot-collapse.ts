/**
 * 翻案句收尾（2026-12-21 竞品源码对比后的修正）。
 *
 * 旧实现把「不是 A，而是 B」倒装成「是 B，而非 A」：词面换了，骨架没变。
 * lieflat 的配对复测把翻案腔列为最强写作信号；人类与 AI 的差别不在连接词
 * 是「而是」还是「而非」，而在是否先立一个假靶子再翻案。这里对没有事实信息
 * 的假对比直接收成正面陈述 B：
 *   「成长不是短跑，而是旷日持久的马拉松。」
 * → 「成长是旷日持久的马拉松。」
 *   「她不是害怕，而是愤怒。」→「她愤怒。」
 *   「问题不在于工具，而在于责任边界。」→「问题在于责任边界。」
 * A 含数量或具体事实时不能丢信息，改为句尾「…，而不是 A」：
 *   「成长不是一场百米冲刺，而是一场旷日持久的马拉松。」
 * → 「成长是一场旷日持久的马拉松，而不是一场百米冲刺。」
 *
 * 保守边界（宁可不改，也不改义/造病句）：
 *  · 句首就是「不是 A，而是 B」（前面没有主语/话题）不动，避免产出「是 B。」残句；
 *  · A 以否定词开头（「不是不知道，而是不想说」）不动，双否定有独立语义；
 *  · A 含数字/数量（「百米」「10%」）或具体事实（原因、数据、故障、操作等）时，
 *    不删 A，改成句尾「…，而不是 A」——保留数量与排除信息，只拆「而是」模板；
 *  · B 为状态形容词且主语是代词时省略「是」（「她愤怒」），其余补「是」；
 *  · B 以「源于/由于/因为/由/来自/出于」开头且主语不是代词时，直接接动词（「故障源于硬件老化」）。
 * 调用方只在论说类、非正式/非叙事/非学术稿启用（见 humanizeSingle）。
 */

import { quantityFacts } from "./number-fidelity";

const PIVOT_RE =
  /((?:并)?(?:不是|并非))([^，,。；;！？!?\n]{1,24})[，,]\s*(?:而是|是)([^，。；;！？!?\n]{1,30})(?=[，。；;！？!?]|$)/g;
const NOT_IN_IS_RE =
  /不在于([^，,。；;！？!?\n]{1,24})[，,]\s*而在于([^，,。；;！？!?\n]{1,30})(?=[，。；;！？!?]|$)/g;
// 「表面上看，这是 A，实际上它 B」「这看似是 A，其实是 B」：先立假象再翻案。
// 改成中性的并列陈述「这既是 A，也 B」，不留“表面/实际”骨架。
const SURFACE_PIVOT_RE =
  /(?:表面(?:上)?(?:看)?[，,]?\s*)?(?:这(?:只是|不过是|仅仅是|是)|这看似(?:是)?)([^，,。；;！？!?\n]{1,26})[，,]\s*(?:但)?(?:实际上|其实|实则)[，,]?\s*(?:它|这)?([^，,。；;！？!?\n]{1,34})(?=[，,。；;！？!?]|$)/g;
// 「它是整个研发体系的价值闭环。」——「价值闭环」是硬黑话，且句子骨架空心。
// 只在「X 是 Y 的价值闭环」这个可安全改写的名谓结构里收成「X 让 Y 前后贯通起来」；
// 不再落到「形成闭环」：同类检测器与本地代理分都把「闭环」当套话/语境黑话，
// 换一个同义但非行话的动补说法，语义仍是“把各环节接起来”。
// 「与价值闭环」等其他搭配保持原样（既有回归锁定不许乱替成“用处闭环”）。
// 主语不吃「而/但/可/却」等连词，避免把「而是…的价值闭环」改成「而让…前后贯通」。
const VALUE_LOOP_RE =
  /([^，,。；;！？!?\n而但可却只就不也还都]{1,8}?)是([^，,。；;！？!?\n]{1,16}?)的价值闭环/g;

const STATE_ADJ =
  "愤怒|害怕|恐惧|紧张|焦虑|不安|难过|伤心|高兴|开心|兴奋|激动|失望|无奈|委屈|生气|惊讶|震惊|疲惫|平静|冷静|慌乱|愧疚|后悔|嫉妒|欣慰|满足|轻松|沉重|痛苦|绝望|困惑|迷茫|坚定|犹豫|矛盾|复杂";
const STATE_PREDICATE_RE = new RegExp(
  `^(?:很|非常|十分|格外|异常|无比|有些|有点|稍微|略微|越发|更加|极其|颇为|确实|其实)?(?:${STATE_ADJ})(?:地.{1,4}|了|起来|得.{1,4})?$`,
);
const PRONOUN_PREFIX_RE =
  /(?:^|[，,；;：:\n])\s*(?:她|他|它|我|你|她们|他们|我们|你们|大家|众人|对方|两人)$/;
const VERB_LEAD_RE = /^(?:源于|由于|因为|由|来自|出于)/;
const NEG_START_RE = /^[不没无未非]/;
// A 带数量/单位（含中文数字，如「百米」「三成」）或具体事实时不能整段删，
// 走句尾「而不是 A」保留信息；这是 stress-alltypes 抓出「百米→消失」后补的守卫。
const FACTUAL_A_RE =
  /[\d０-９A-Za-z%％]|由[^，。]{1,8}(?:引起|导致|造成)|导致|造成|引起|因为|由于|发生|位于|来自|包含|包括|涉及|超过|低于|高于|达到|数据|证据|研究|报告|记录|文件|合同|测试|实验|故障|事故|错误|操作|硬件|软件|版本|价格|成本|收入|利润|时间|日期/;

function sentencePrefixBefore(text: string, offset: number): string {
  let i = offset - 1;
  while (i >= 0 && !/[。！？!?；;\n]/.test(text[i])) i--;
  return text.slice(i + 1, offset);
}

/** 把可安全折叠的翻案句改成正面陈述；导出给候选评审复用同一转化。 */
export function collapsePivotClauses(text: string): string {
  return text
    .replace(
      PIVOT_RE,
      (match, _neg: string, a: string, b: string, offset: number, whole: string) => {
        const rawA = a.trim();
        if (!rawA || NEG_START_RE.test(rawA)) return match;
        const prefix = sentencePrefixBefore(whole, offset);
        if (!prefix.trim()) return match;
        const cleanB = b.trim().replace(/^是/, "");
        if (!cleanB) return match;
        const pronounSubject = PRONOUN_PREFIX_RE.test(prefix);
        let lead = "是";
        if (pronounSubject && STATE_PREDICATE_RE.test(cleanB)) lead = "";
        else if (!pronounSubject && VERB_LEAD_RE.test(cleanB)) lead = "";
        const factualA = quantityFacts(rawA).length > 0 || FACTUAL_A_RE.test(rawA);
        if (factualA) return `${lead}${cleanB}，而不是${rawA}`;
        return `${lead}${cleanB}`;
      },
    )
    .replace(NOT_IN_IS_RE, (match, a: string, b: string, offset: number, whole: string) => {
      const rawA = a.trim();
      if (!rawA || NEG_START_RE.test(rawA)) return match;
      const prefix = sentencePrefixBefore(whole, offset);
      if (!prefix.trim()) return match;
      const factualA = quantityFacts(rawA).length > 0 || FACTUAL_A_RE.test(rawA);
      return factualA ? `在于${b.trim()}，而不在于${rawA}` : `在于${b.trim()}`;
    })
    .replace(SURFACE_PIVOT_RE, (match, a: string, b: string) => {
      const rawA = a.trim().replace(/[。；;，,、]+$/, "");
      const rawB = b.trim().replace(/^[，,]\s*/, "");
      if (!rawA || !rawB) return match;
      // B 本身已经是谓语/状态时接「也」；B 是名词判断句时补「是」。
      const bLead = /^(?:也|还|是|能|会|要|需要|可以|关系|涉及|影响|决定|意味着|指向)/.test(rawB)
        ? rawB
        : `是${rawB}`;
      const joiner = bLead.startsWith("也") || bLead.startsWith("还") ? "" : "也";
      return `这既是${rawA}，${joiner}${bLead}`;
    })
    .replace(
      VALUE_LOOP_RE,
      (_match, subj: string, obj: string) => `${subj.trim()}让${obj.trim()}前后贯通起来`,
    );
}
