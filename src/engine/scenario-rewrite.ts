/**
 * 第二十八轮：场景化 AI 口癖确定性收口（小红书营销腔 / 接住体助手腔 / 发布稿套话）。
 *
 * 来源：说人话 `evals/real-samples.md` 20 条高拟真场景样本（README、Release Note、
 * X 短帖、论坛长帖、Issue 回复、Commit Message、Python Docstring、知乎开头、安慰私聊等）。
 * 这些场景的病灶与议论文不同：不是「综上所述/由此可见」这类连接词，而是
 * 「姐妹们/绝绝子/保姆级」「稳稳接住/问到了核心」「面向未来的系统性升级/完美闭环」
 * 这类姿态词和营销套话，旧词表基本未覆盖。
 *
 * 安全边界：
 *  - 只在全文命中 ≥2 处高置信场景标记时启用（或由 humanize() 透传 force 标记），
 *    普通文章偶发一个「好问题」「赋能」不会触发；
 *  - 引号内文字、代码块内文字不改写；
 *  - 只做固定短语删改/替换，不新增事实、数字、专名；找不到安全替身就保留原样；
 *  - 与随机种子无关，确定性输出。
 */
import { fencedCodeSpans, inlineCodeSpans, quotedSpans } from "./text-shield.ts";
import { protectedTermSpans } from "./term-protect.ts";

/** 高置信场景标记：用于判定「整篇是营销/助手/发布稿腔」，不直接决定每条替换。 */
const DETECT_PATTERNS: RegExp[] = [
  // 小红书 / 营销腔
  /姐妹们[！!，,]?/g,
  /宝子们[！!，,]?/g,
  /绝绝子/g,
  /保姆级/g,
  /狠狠(?:地)?(?:提升|提高|安利|种草|爱了|推荐)?/g,
  /谁懂啊/g,
  /强烈建议收藏/g,
  /划重点/g,
  /避坑指南/g,
  /干货来了/g,
  // 接住体 / 客服助手腔
  /稳稳地?接住/g,
  /接住了这个场景/g,
  /稳稳地?兜住/g,
  /深耕细作/g,
  /阶段性成果/g,
  /核心链路/g,
  /方法论闭环/g,
  /真正的竞争力/g,
  /最后想说的是/g,
  /敬请期待/g,
  /深度赋能/g,
  /多元场景/g,
  /核心诉求/g,
  /提出这个深刻的/g,
  /问到了[^。！？\n]{0,12}的核心/g,
  /非常宝贵的反馈|宝贵的反馈/g,
  /如果你愿意[，,]?我(?:也)?可以/g,
  /我必须很认真地说一句/g,
  /我就在这里/g,
  /不躲不藏|不绕不逃/g,
  // 发布稿 / 经典 AI 开头收尾
  /好问题[！!，,]?/g,
  /掰开揉碎/g,
  /先说结论/g,
  /直接封神/g,
  /重新定义/g,
  /本文将深入探讨/g,
  /核心奥秘/g,
  /鲜为人知/g,
  /探索之旅/g,
  /面向未来/g,
  /系统性升级/g,
  /完美闭环/g,
  /质的跃迁/g,
  /不懈努力/g,
  /不容忽视的关键议题/g,
];

const MARKETING_RE =
  /姐妹们|宝子们|绝绝子|保姆级|谁懂啊|强烈建议收藏|划重点|避坑指南|干货来了|狠狠(?:地)?(?:提升|提高|安利|种草|爱了|推荐)/;

function collectSpans(text: string): { start: number; end: number }[] {
  return quotedSpans(text)
    .concat(fencedCodeSpans(text))
    .concat(inlineCodeSpans(text))
    .concat(protectedTermSpans(text))
    .sort((a, b) => a.start - b.start);
}

function protectedMask(text: string): Uint8Array {
  const spans = collectSpans(text);
  const mask = new Uint8Array(text.length);
  for (const s of spans) {
    for (let i = Math.max(0, s.start); i < Math.min(text.length, s.end); i++) mask[i] = 1;
  }
  return mask;
}

function unmaskedText(text: string, mask: Uint8Array): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    if (!mask[i]) out += text[i];
  }
  return out;
}

/** 统计全文（不计引号/代码块）高置信场景标记命中数。 */
export function countScenarioTells(text: string): number {
  const mask = protectedMask(text);
  const plain = unmaskedText(text, mask);
  let count = 0;
  for (const re of DETECT_PATTERNS) {
    re.lastIndex = 0;
    const m = plain.match(re);
    if (m) count += m.length;
  }
  return count;
}

export function hasDenseScenarioSlop(text: string): boolean {
  return countScenarioTells(text) >= 2;
}

function mapOutsideProtected(text: string, fn: (part: string) => string): string {
  if (!text) return text;
  const spans = collectSpans(text);
  const merged: { start: number; end: number }[] = [];
  for (const s of spans) {
    const last = merged[merged.length - 1];
    if (last && s.start < last.end) {
      last.end = Math.max(last.end, s.end);
    } else {
      merged.push({ start: s.start, end: s.end });
    }
  }
  if (!merged.length) return fn(text);
  let out = "";
  let cursor = 0;
  for (const s of merged) {
    out += fn(text.slice(cursor, s.start)) + text.slice(s.start, s.end);
    cursor = s.end;
  }
  return out + fn(text.slice(cursor));
}

function rewritePlain(part: string): string {
  let out = part;
  const replace = (re: RegExp, repl: string | ((...args: string[]) => string)): void => {
    re.lastIndex = 0;
    out = out.replace(re, repl as never);
  };

  // 1) 小红书/营销腔：删掉纯情绪/引流词，保留事实（工具名、耗时、版本号等）
  if (MARKETING_RE.test(part)) {
    replace(/姐妹们[！!，,]?/g, "");
    replace(/宝子们[！!，,]?/g, "");
    replace(/刚刚发现一个/g, "刚发现一个");
    replace(/绝绝子的?/g, "");
    replace(/保姆级(?:干货|教程|指南)?(?:来了)?[！!，,]?/g, "");
    replace(/干货来了[！!，,]?/g, "");
    replace(/狠狠地?/g, "");
    replace(/谁懂啊[，,！!]?/g, "");
    replace(/强烈建议收藏[！!。]?/g, "");
    replace(/划重点[—\-:：，,]*/g, "");
    replace(/避坑指南(?:在|看)?评论区?[！!。]?/g, "");
    replace(/([。！？])[！!]+/g, "$1");
    replace(/[ \t]{2,}/g, " ");
  }

  // 2) 接住体 / 客服助手腔
  replace(/(?:非常)?感谢(?:你|您)?(?:提出)?(?:这个)?(?:非常)?宝贵的反馈[！!。]?/g, "谢谢反馈。");
  replace(/(?:非常)?感谢(?:你|您)?(?:提出)?(?:这个)?深刻的?\s*issue[！!。]?/g, "谢谢反馈。");
  replace(/(?:如有任何问题[，,]?\s*)?(?:欢迎)?随时反馈[！!。]?/g, "有问题随时说。");
  replace(/如有任何问题[，,]?/g, "有问题");
  replace(/(?:让我来)?为您详细解释一下/g, "我来说明一下");
  replace(/你?(?:这个)?问题问到了([^，。！？\n]{0,12}?)的核心/g, (_m, scope) =>
    scope ? `这个问题抓到了${scope}的关键` : "这个问题抓到了关键",
  );
  replace(/你问到了问题的核心/g, "你抓到了关键");
  replace(/我们已经充分接住了这个场景/g, "这个情况我们已经了解");
  replace(/接住了这个场景/g, "了解了这个情况");
  replace(/太久没被稳稳地?接住/g, "太久没被认真对待");
  replace(/被稳稳地?接住/g, "被认真对待");
  replace(/稳稳地?接住了?([^，。；！？\n]{1,60}(?:诉求|需求|场景|问题))/g, "覆盖$1");
  replace(/稳稳地?接住(所有人|大家|每个人|你|你们|用户|读者|需求|情绪)/g, "认真回应$1");
  replace(/稳稳地?接住/g, "认真回应");
  replace(/稳稳地?兜住了?(历史遗留问题|历史问题)/g, "处理了$1");
  replace(/稳稳地?兜住([^，。；！？\n]{1,10})/g, "把$1处理好");
  replace(/稳稳地?兜住/g, "处理好");
  replace(/我必须很认真地说一句[：:，,]?/g, "说句认真的：");
  replace(/绝对是顶刊作者的素养/g, "有专业作者的底子");
  replace(/如果你愿意[，,]?我(?:也)?可以/g, "需要的话，我也可以");
  replace(/更完整的解决方案/g, "更完整的方案");
  replace(/如果你愿意[，,]?我可以/g, "需要的话，我可以");

  // 3) 经典 AI 开头 / 过渡 / 收口
  replace(/好问题[！!，,]?\s*/g, "");
  replace(/(?:首先[，,]?)?(?:我们)?需要了解的是[，,]?/g, "");
  replace(/最后想说的是[，,]?/g, "");
  replace(/让我们?掰开揉碎[，,]?一起深入探讨[！!。]?/g, "下面仔细说。");
  replace(/掰开揉碎(?:地)?(?:给你)?讲/g, "仔细说");
  replace(/掰开揉碎/g, "仔细");
  replace(/先说结论[：:]/g, "简单说：");
  replace(/直接封神/g, "做得很好");
  replace(/重新定义/g, "重新理解");
  replace(/(?:需要说明的是|值得注意的是|需要指出的是|不难看出)[，,]?/g, "");
  replace(/本文将深入探讨/g, "本文聊");
  replace(/深入探讨/g, "聊");
  replace(/核心奥秘/g, "关键");
  replace(/鲜为人知的底层逻辑/g, "背后的基本逻辑");
  replace(/背后背后/g, "背后");
  replace(/充满惊喜的探索之旅/g, "探索");
  replace(/探索之旅/g, "探索");
  replace(/让我们一起踏上[^。！？\n]*[！!。]?/g, "下面开始探索。");
  replace(/让我们共同拭目以待\s*([^。！？\n]*)[！!。]?/g, (_m, tail) =>
    tail.trim() ? `${tail.trim()} 到时候再看。` : "到时候再看。",
  );
  replace(/让我们共同见证([^。！？\n]*)[！!。]?/g, (_m, tail) =>
    tail.trim() ? `等着看${tail.trim()}。` : "等着看。",
  );
  replace(/让我们共同期待/g, "期待");
  replace(/让我们一起/g, "一起");

  // 4) 发布稿 / 商业黑话
  replace(/感谢每一位贡献者的不懈努力/g, "感谢每一位贡献者的付出");
  replace(/不懈努力/g, "付出");
  replace(/面向未来的系统性升级/g, "升级");
  replace(/系统性升级/g, "升级");
  replace(/全面优化/g, "改进");
  replace(/通过对([^，。；！？\n]{1,18})进行改进/g, "通过改进$1");
  replace(/底层冲突/g, "根本冲突");
  replace(/质的跃迁/g, "明显进步");
  replace(/降本增效的完美闭环/g, "降本增效");
  replace(/完美闭环/g, "闭环");
  replace(/价值闭环/g, "实际效果");
  replace(/方法论闭环/g, "方法");
  replace(/可复制、可扩展、可总结的方法/g, "可复用的方法");
  replace(/可复制、可扩展、可总结的/g, "可复用的");
  replace(/系统性重塑/g, "系统调整");
  replace(/根本性重塑/g, "大幅调整");
  replace(/系统性治理/g, "系统治理");
  replace(/通过对([^，。；！？\n]{1,18})进行系统治理/g, "通过改进$1");
  replace(/核心链路/g, "核心流程");
  replace(/核心链条/g, "核心流程");
  replace(/全链路/g, "全流程");
  replace(/链路/g, "流程");
  replace(/全面重塑([^，。；！？\n]{1,10}?)范式/g, "改变$1方式");
  replace(/范式/g, "方式");
  replace(/(?:依托|基于)深度(?:统合|整合|合并)多种前沿技术/g, "用上了多种前沿技术");
  replace(/打造全新/g, "重做");
  replace(/打造一款/g, "做一款");
  replace(/打造一个/g, "做一个");
  replace(/打造/g, "做");
  replace(/真正面向未来的/g, "");
  replace(/真正助力/g, "真正帮到");
  replace(/深度赋能/g, "支撑");
  replace(
    /赋能([^，。；！？\n]{1,18}(?:场景|系统|业务|平台|架构|流程|链路))(?=[，。；！？\n]|$)/g,
    "支撑$1",
  );
  replace(/赋能(开发者|团队|用户|企业|组织|个人)/g, "帮助$1");
  replace(/赋能/g, "帮助");
  replace(/深度(?:助力|帮助)([^，。；！？\n]{1,18}(?:流程|链条|场景|环节))/g, "覆盖$1");
  replace(/深度助力/g, "帮助");
  replace(/以([^，。；：！？\n]{1,14})为底座/g, "基于$1");
  replace(/助力团队实现效率提高与降本增效/g, "帮助团队提高效率、降低成本");
  replace(/先进的/g, "");
  replace(/全方位[、，]?\s*一站式/g, "完整");
  replace(/智能化解决方案/g, "解决方案");
  replace(/不容忽视的关键议题/g, "绕不开的问题");
  replace(/在人工智能飞速发展的今天/g, "如今");
  replace(/在当今快速发展的\s*AI\s*时代/g, "如今");
  replace(/不可忽视的技术浪潮/g, "绕不开的技术趋势");
  replace(/不仅仅是一种工具，更是一种思维方式的革命/g, "作为工具，正在改变做事方式。");
  // 「不只是/不仅仅是…也/更是…」会被 human-writing 判成翻案腔变形；
  // 统一改成正面陈述（「这是…也是…」「X 要…，也关乎…」），保留原意不再立靶子。
  replace(
    /([^，。；！？\n]{1,12}?)(?:也)?不仅仅是([^，。；！？\n]{1,18})，更是(?:一种)?对([^，。；！？\n]{1,20})的([^，。；！？\n]{1,12})/g,
    "$1要$2，也关乎$3的$4",
  );
  replace(/这不仅仅是/g, "这是");
  replace(/不仅仅是/g, "也是");
  replace(/，更是/g, "，也是");
  replace(/深刻意识到/g, "意识到");
  replace(/取得了一些?阶段性成果/g, "有了一些进展");
  replace(/阶段性成果/g, "进展");
  replace(/深耕细作/g, "做实");
  replace(/多元场景/g, "各种场景");
  replace(/核心诉求/g, "实际需求");
  replace(/归根结底/g, "说到底");
  replace(/诚然/g, "当然");
  replace(/充满无限可能的时代/g, "变化很快的时代");
  replace(/无限可能/g, "更多可能");
  replace(/敬请期待/g, "");
  replace(/拭目以待/g, "等着看");
  replace(/希望这对您有帮助[！!。]?/g, "");

  // 清理删词后留下的空句/重复标点（不跨行）。
  // 注意：行首空白/行首标点的清理放到整篇拼接后做——保护词被拆成独立片段时，
  // 后缀片段可能正好是句末「。」，在片段里清行首标点会把句号误删（RS-17 实测）。
  out = out
    .replace(/[ \t]+([，。！？；：])/g, "$1")
    .replace(/([，。！？；：])[ \t]+/g, "$1")
    .replace(/([。！？])[。！？]+/g, "$1")
    .replace(/，([。！？])/g, "$1");
  return out;
}

/** 密集场景口癖改写。force 由 humanize() 按全文判定后透传，避免逐段调用时阈值失明。 */
export function rewriteScenarioSlop(text: string, force = false): string {
  if (!text || (!force && !hasDenseScenarioSlop(text))) return text;
  return mapOutsideProtected(text, rewritePlain)
    .replace(/^[ \t]+/gm, "")
    .replace(/^[，。！？；：]+/gm, "")
    .replace(/\n{3,}/g, "\n\n");
}
