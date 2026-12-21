/**
 * 网文/叙事套式的确定性安全改写（2026-12-21 第二十一轮）。
 *
 * 第二十轮全项目对比暴露的差距：detector 已经能对 124 字网文探针命中 4/8 句、
 * 10 处微动作/情绪反应/预告收尾，但本地改写只拆了两句，套词原样保留。
 * 这里补的是“检测到密集套式之后真的动手改”的最后一公里：
 *   「指尖微微泛白」→「手指发紧」
 *   「声音不大却带着不容置疑的冷意」→「语气很冷」
 *   「深吸一口气，空气仿佛瞬间凝固」→「吸了口气，周围安静下来」
 *   「眼底闪过一丝复杂的情绪，嘴角勾起一抹冷笑」→「眼神变了变，冷笑了一声」
 *   「这一刻，她终于明白，命运的齿轮已经开始转动」→「她这才明白，有些事已经变了」
 *   「这不是结束，而是新的开始」→「这只是开始」
 *   「不是害怕，而是愤怒」→「那是愤怒」
 *
 * 设计约束（宁可不改，也不制造病句或误伤正常叙事）：
 *   1. 只在段内存在「单句 ≥2 处套式」的密集写法时触发（与 detector 的
 *      denseFictionSentences 同一判据）；偶发一句「深吸一口气」不动；
 *   2. 引号台词与引文在本模块内先挖成保护区，只改引号外叙述；
 *   3. 正式公文/学术稿由调用方门控跳过，本模块本身不做体裁判断；
 *   4. 只做保守的固定搭配替换，不删主语、不改数字/专名、不新增评价或情节。
 */

import { collapsePivotClauses } from "./pivot-collapse.ts";
import { countFictionTells } from "./fiction-tells.ts";
import { splitSentences } from "./humanize-data.ts";
import { quotedSpans } from "./text-shield.ts";

/**
 * 密集网文套式稿的改动率预算：124 字满篇套式的样本安全重写也会改动约 80% 内容字符，
 * 沿用默认 75% 回退线会把改写整篇打回原文。这里只放宽到 85/95，且调用方仅在
 * 确认密集套式、非正式/学术稿、强度 ≥0.5 时传入；退化检查仍按原阈值拦截。
 */
export const DENSE_FICTION_CHANGE_BUDGET = { warningAt: 85, rollbackAt: 95 } as const;

/** 句首无主语翻案句「不是 A，而是 B」里可安全转成「那是 B」的状态词。 */
const STATE_B_RE =
  /^(?:很|非常|十分|格外|异常|无比|有些|有点|稍微|略微|越发|更加|极其|颇为|确实)?(?:愤怒|害怕|恐惧|紧张|焦虑|不安|难过|伤心|高兴|开心|兴奋|激动|失望|无奈|委屈|生气|惊讶|震惊|疲惫|平静|冷静|慌乱|愧疚|后悔|嫉妒|欣慰|满足|轻松|沉重|痛苦|绝望|困惑|迷茫|坚定|犹豫|矛盾|复杂)(?:了|起来)?$/;

/** 文本中是否至少有一个段落包含「单句 ≥2 处网文套式」的密集写法。 */
export function hasDenseFictionTells(text: string): boolean {
  if (!text) return false;
  return text
    .split(/\n+/)
    .filter((p) => p.trim())
    .some((p) => splitSentences(p).some((s) => countFictionTells(s) >= 2));
}

function rewriteCore(text: string, force: boolean): string {
  if (!force && !hasDenseFictionTells(text)) return text;

  let out = text
    // 2026-12-21 第二十七轮：oh-story 官方改前样例暴露的套词/句式，优先按整句收口，
    // 避免后面通用词替换把「不由自主地」「仿佛在等待着什么」原样留下或切碎。
    .replace(/不由自主地/g, "")
    .replace(/静静地/g, "")
    .replace(/[，,]\s*仿佛在等待着什么/g, "")
    .replace(/旋律如流水般倾泻而出/g, "旋律响了起来")
    .replace(/仿佛整个世界都安静了下来/g, "周围安静下来")
    .replace(/(?:指尖|手指)落下的瞬间/g, "手指落下")
    .replace(/仿佛被(?:一只)?无形的手扼住了(?:咽喉|喉咙)/g, "到嘴边又咽了回去")
    .replace(
      /没有([^，。！？\n]{1,8})[，,]\s*没有([^，。！？\n]{1,8})[，,]\s*(?:也)?没有([^，。！？\n]{1,12})[，,]\s*只有/g,
      "没有$1、$2和$3，只有",
    )
    .replace(/缓缓(坐下|站起|起身|转身|点头|摇头|开口|走进|走出|靠近|退后)/g, "$1")
    .replace(/在空气中缓缓流淌/g, "在空气中流淌")
    .replace(/喉结(?:滚动|滚)了一下/g, "喉咙动了动")
    .replace(/手中的/g, "手里的")
    .replace(/微微颤抖/g, "抖了一下")
    .replace(/目光(?:渐渐|慢慢)变了/g, "目光变了")
    .replace(/([他她])的声音不大[，,]却像[^：:。！？\n]{1,30}[：:]/g, "$1声音不高：")
    .replace(/声音不大[，,]却像[^：:。！？\n]{1,30}[：:]/g, "声音不高：")
    // 微动作/体态：保留“发紧/攥住”的动作信息，去掉模板化身体部位特写。
    .replace(/(?:指尖|指节|手指|掌心)(?:微微)?泛白/g, "手指发紧")
    // 情绪/反应套式：压成一句直接的状态描述。
    .replace(/声音不大却带着不容置疑的(?:冷意|寒意)/g, "语气很冷")
    .replace(/声音不大却带着不容置疑的/g, "语气很硬，带着")
    .replace(/声音不大却带着/g, "语气不重，却带着")
    .replace(/空气(?:仿佛|似乎|好像)?(?:瞬间|一时)?凝固/g, "周围安静下来")
    .replace(/深吸一口气/g, "吸了口气")
    .replace(/倒吸一口凉气/g, "吸了口气")
    .replace(/心跳漏了一拍/g, "心里一紧")
    .replace(/瞳孔(?:骤缩|微缩|一缩)/g, "眼神一紧")
    .replace(/(?:肩膀)(?:微微)?颤抖/g, "肩膀抖了一下")
    .replace(/肩膀(?:一紧|紧绷)/g, "肩膀动了动")
    .replace(/呼吸(?:一紧|一滞|紧绷)/g, "吸了口气")
    .replace(/喉结滚了滚|喉头滚了滚/g, "喉咙动了动")
    .replace(/眉头(?:微微一?紧|一紧|一皱|紧锁|皱起)/g, "皱了皱眉")
    .replace(/下唇(?:抿紧|一咬)/g, "抿了抿嘴")
    .replace(/咬紧牙关/g, "咬了咬牙")
    .replace(/听不出情绪/g, "语气很淡")
    .replace(/平静无波/g, "很平静")
    .replace(/前所未有的(?=决意|清醒|勇气|力量|恐惧|平静)/g, "少有的")
    // 微动作套式：具体但不过度修饰的动作。
    .replace(/(指尖|指节|手指|掌心)(?:轻轻|缓缓)/g, "$1")
    .replace(/指尖/g, "手指")
    .replace(/缓缓抬起头/g, "抬起头")
    .replace(/(?:眸色|眸光|目光|视线)(?:一沉|一暗|一冷|移开|垂下|躲闪)/g, "眼神变了变")
    .replace(/目光(?:缓缓|慢慢)?移开/g, "移开视线")
    .replace(/眼底闪过一丝(?:复杂(?:的)?)?情绪/g, "眼神变了变")
    .replace(/嘴角(?:勾起|扬起|扯出|浮起)(?:一抹|一丝|几分)?冷笑/g, "冷笑了一声")
    .replace(/嘴角(?:微微)?(?:上扬|翘起|弯起)/g, "笑了一下")
    // 预告收尾：去掉“这一刻/命运的齿轮”这类旁白宣告，保留“明白了什么”。
    .replace(
      /——\s*不是(?:什么)?巧合[，,]\s*(?:而是|是)(?:一种)?[^。！？\n]{0,16}(?:注定|安排)([^。！？\n]{0,6})/g,
      "。这不像是巧合，更像是早就安排好的$1",
    )
    .replace(
      /不是(?:什么)?巧合[，,]\s*(?:而是|是)(?:一种)?[^。！？\n]{0,16}(?:注定|安排)([^。！？\n]{0,6})/g,
      "这不像是巧合，更像是早就安排好的$1",
    )
    .replace(/这一刻[，,]?\s*([^，。！？!?\n]{1,8})(?:终于|才)(明白|意识到|看清)/g, "$1这才$2")
    .replace(/命运的齿轮(?:已经)?(?:开始)?(?:缓缓)?(?:转动|转起来)了?/g, "有些事已经变了")
    .replace(/才刚刚开始/g, "才刚开始")
    .replace(/没人知道|谁也不知道/g, "谁也没料到")
    .replace(/这(?:并)?不是(?:结束|终点)[，,]\s*(?:而是|是)新的开始/g, "这只是开始")
    .replace(/这是新的开始/g, "这只是开始")
    .replace(/全新的开始/g, "全新的开端")
    .replace(/新的开始/g, "新的开端");

  // 有主语的翻案句：只在密集套式段落里复用论说文的既有安全折叠规则
  // （双否定/含数字/句首无主语等仍由 collapsePivotClauses 保守跳过）。
  out = collapsePivotClauses(out);

  // 句首无主语的「不是害怕，而是愤怒。」：只处理状态形容词，改成「那是愤怒。」，
  // 避免留下「是愤怒。」这种残句，也不乱补性别/主语。
  out = out.replace(
    /(^|[。！？!?；;\n]\s*)不是([^，,。！？!?\n]{1,12})[，,]\s*(?:而是|是)([^，。！？!?\n]{1,12})(?=[。！？!?]|$)/g,
    (match, lead: string, _a: string, b: string) => {
      const cleanB = b.trim();
      return STATE_B_RE.test(cleanB) ? `${lead}那是${cleanB}` : match;
    },
  );

  return out;
}

/**
 * 把密集套式段落里的网文套词/套句换成平实叙述。
 * 没有密集套式的段落原样返回（零成本、零随机）；引号内台词/引文原样保留。
 * force=true 时由调用方（humanize 全文判过密集套式）透传，避免逐段处理时
 * 单句只有 1 处套式的段落漏改（第二十七轮 oh-story 对照样例实测）。
 */
export function rewriteFictionTells(text: string, force = false): string {
  if (!text || !text.trim()) return text;

  const spans = quotedSpans(text)
    .filter((s) => s.end > s.start)
    .sort((a, b) => a.start - b.start);
  if (!spans.length) return rewriteCore(text, force);

  let out = "";
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) continue;
    out += rewriteCore(text.slice(cursor, span.start), force);
    out += text.slice(span.start, span.end);
    cursor = span.end;
  }
  out += rewriteCore(text.slice(cursor), force);
  return out;
}
