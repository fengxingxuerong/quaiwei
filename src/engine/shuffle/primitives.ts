/**
 * 机械扰动层 · 标点规则 / 垫词标点限额 / 竞品清理原语（自 humanize-shuffle.ts 拆出，逐字搬移）。
 * 导入面兼容由 ../humanize-shuffle.ts 门面统一 re-export。
 */
import {
  PAD_WORDS,
  SENT_STARTERS,
  MECH_CLICHES,
  MECH_CLICHE_REWRITE,
  splitSentences,
  pick,
} from "../humanize-data.ts";

import { EXTRA_SENT_STARTERS, EXTRA_STRIP_CONNECTIVES } from "../humanize-vocab-extra.ts";
import { fragmentCanStand } from "../humanize-vocab.ts";
import { recordBoundaryCut, type BoundaryLedger } from "../sentence-boundary.ts";
import {
  citedTitleSpans,
  codeSpans,
  fencedCodeSpans,
  inlineCodeSpans,
  maskCodeSpans,
  mathSpans,
  quotedSpans,
  spanGuard,
} from "../text-shield.ts";

const ALL_SENT_STARTERS = [...SENT_STARTERS, ...EXTRA_SENT_STARTERS];

/* =========================================================
   标点规则（与 v0.7 保持一致，不重写但保留入口）
   ========================================================= */

/**
 * v0.9.85：破折号是**句内**标点（插入 / 解释 / 转折），绝不能松弛成句末句号。
 *
 * 21 篇真人语料误伤探针（evidence/human-corpus-fidelity-2026-11-07/）的 27 条
 * 截断残留里有 17 条原文带 ——；流水线快照定位到 punct 阶段把
 * 「形式灵活的新文体——“杂文”」改成「形式灵活的新文体。“杂文”」，
 * 一句话被劈成无谓语悬空片段。
 *
 * 保留 3 个槽位与 rng 消耗次数不变，只把中间槽的「。」换成「，」：
 * 原 index0 / index2 分支逐字不变，多种子验收基线的漂移面最小。
 */
export function relaxEmDash(text: string, rng: () => number, p: number): string {
  // 2026-12-20：书名号内的破折号是作品名/条款号的一部分（《追寻历史的真相——毛泽东与鲁迅》），
  // 改成逗号等于篡改标题字面——与 replaceVocab 的 inCitedTitle 同性质，保真优先。
  // ⚠️ 命中书名号内时照常消耗 rng（p 判断 + pick 两次），只丢弃替换结果，
  //    否则随机序列漂移会让本条之外的所有句子跟着变（见 replaceVocab 的 rng 纪律注释）。
  const inTitle = text.includes("《") ? spanGuard(citedTitleSpans(text)) : () => false;
  return text.replace(/——/g, (_, offset: number) => {
    const roll = rng();
    const rep = roll < p ? pick(rng, ["，", "，", "——"]) : "——";
    if (inTitle(offset)) return "——";
    // 2026-12-20 增强模式压测：「苦的，——因为」松成「苦的，，因为」双逗号。
    // 前邻已是逗号时直接去掉破折号，保留单个逗号；rng 消耗次数不变。
    const prev = text[offset - 1];
    if (rep === "，" && (prev === "，" || prev === ",")) return "";
    return rep;
  });
}

export function relaxDunhao(text: string, rng: () => number, p: number): string {
  return text.replace(
    /[^\n，。；！？、]{1,14}(?:、[^\n，。；！？、]{1,14})+/g,
    (run, offset: number) => {
      if (rng() >= p) return run;
      if (
        /^[，,]\s*(?:以及|还有|及其)/.test(
          text.slice(offset + run.length, offset + run.length + 10),
        )
      )
        return run;
      const hasConj = /[与和及]/.test(run);
      const verbish = /[推干办做化走抓建拉提打治整修铺]/.test(run);
      const last = run.lastIndexOf("、");
      // v0.9.34 编号守卫：紧邻最后一个顿号的前一个片段若是纯编号
      // （「一、二、三、」或「1. 2.」），这个顿号是**枚举序列标记**不是并列顿号，
      // 换掉会出「二以及完善制度体系」畸形（实测 _probe-dunhao-min.ts：
      // 修前「二、」被换成「二以及」/「二，」）。
      // 枚举骨架的打散归 breakEnumerationStructure 管（它 v0.9.34 起也认顿号编号），
      // 两层各司其职，不在这里越权。
      // v0.9.51 法条编号守卫（续）：C17 判决书实测「第十条、第八十二条之规定」
      // 被换成「第十条，第八十二条之规定」5/13 seed，且 A/B 证明与体裁无关
      // （auto/forced-main 均 4/12）⇒ 守卫必须认「第X条」。
      // ⚠️ 首版写成「prevSeg **是**编号」（^…$ 全串锚定）不生效——artifacts/
      //    _probe-dunhao-debug.ts 实测：run 的实际匹配是
      //    「人民共和国劳动合同法》第十条、第八十二条之规定」（书名号长名词
      //    也在字符类里），prevSeg 是整条左段而非「第十条」。
      //    改为「左段**以**编号结尾」（只锚 $）：「……》第十条」命中、
      //    「加强制度建设」不命中（普通并列照换，不误伤）。
      const prevSeg = run.slice(0, last).split("、").pop() ?? "";
      // 2026-12-24（102 篇草稿 `zh_report_12_luna`）：带「和」的三项列举是标准汉语并列
      // （「施工班组、监理单位和物业」「高空作业、安全带使用和临时用电」），顿号改逗号
      // 会把名单切成残句。只保护「和」列表；「与/及」列表按原策略放松（12 样本棘轮对之敏感）。
      if (/和/.test(run) && !verbish) return run;
      // 2026-12-24：作者名单「王龔、郭子增（2019）」里的顿号是引用格式，不是并列修辞。
      // 改成「以及/，」会破坏参考文献标注，学术稿判官直接判 fidelity 风险。
      if (/[（(]\s*20\d{2}\s*[）)]/.test(run)) return run;
      if (/(?:第?[一二三四五六七八九十百千零\d]+条?|[一二三四五六七八九十]+|\d+)$/.test(prevSeg))
        return run;
      // 并列修饰语共用后面的中心词。改逗号后，后续切句可能将二者拆成两句。
      const right = run.slice(last + 1);
      // 2026-12-20 新外部语料：三项以上并列（≥2 个顿号）与「…等」收尾的列举
      // 改逗号会直接破坏枚举（「安放、抵达、微光、褶皱等」→「…微光，褶皱等」，
      // 再被句长钳制切成残句）。只放松两项并列，保留「制度建设、能力建设和作风建设」行为。
      // ⚠️ 不能只看 run：run 单段上下限 14 字，长条目会把三项列表拆成两段，
      // 第二段只剩一个顿号（「…抒情借喻、动词名词化」）而躲过计数；要看所在整句/分句。
      {
        const delim = "，。；！？\n";
        let cs = offset;
        while (cs > 0 && !delim.includes(text[cs - 1])) cs--;
        let ce = offset + run.length;
        while (ce < text.length && !delim.includes(text[ce])) ce++;
        const clause = text.slice(cs, ce);
        if ((clause.match(/、/g) ?? []).length >= 2) return run;
        // 「研发流程、发布纪律和责任边界的重新划分」：并列项共用后面的「的 X」，
        // 顿号改逗号会让 A 脱离共用中心词（变成「关系到研发流程，发布纪律和责任边界的重新划分」，
        // 语义从“三者都要重新划分”漂成“只重新划分后两者”）。只拦带「和/与/及」的
        // A、B 和 C 的 X 结构；普通「…、…的 X」仍照常放松（不破坏回归锁定的行为）。
        if (
          /、[^，。；！？\n]{1,24}(?:和|与|及)[^，。；！？\n]{1,16}的/.test(text.slice(offset, ce))
        )
          return run;
        // 2026-12-22 第三十一轮：共用数量/中心词的并列清单（「技术落地、人才培养与生态协作
        // 三个议题」）里顿号改逗号会把并列项变成普通分句（输出「技术落地，人才培养与生态协作」）。
        if (
          /、[^，。；！？\n]{1,24}(?:和|与|及)[^，。；！？\n]{1,20}(?:议题|方面|领域|部分|维度|环节|主题|方向|板块|要点|原则|问题|任务|目标)/.test(
            clause,
          )
        )
          return run;
        if (/等(?:等|之类|[）)]|$)/.test(clause)) return run;
        // 2026-12-20：「句长变异系数过低警告、连词密度过高警告」是并列的规则/指标名，
        // 只有一项顿号（两项列举），改逗号会把术语清单变成普通分句。
        if (
          /(?:警告|提示|检查|规则|阈值|禁令|清单|指标)[、][^，。；！？\n]{0,18}(?:警告|提示|检查|规则|阈值|禁令|清单|指标)/.test(
            clause,
          )
        )
          return run;
        // 「A、B及C」是标准三项列举；「及」在词内（普及/及时）不触发。
        if (/(?:^|[^普])及(?!时)/.test(clause)) return run;
        // 2026-12-20 竞品 three_features：「它新增导出、搜索和批量重命名」——动词后接
        // 「A、B和C」三项列举时，顿号改逗号会破坏宾语并列（「新增导出，搜索和批量重命名」）。
        // 只拦动词带列举宾语的窄形态，保留普通并列「制度建设、能力建设」的既有放松行为。
        if (
          /(?:新增|增加|提供|包括|包含|支持|设有|推出|具备|拥有|采用|实现|达成|形成|提升|覆盖|组织|召集|带领|安排|部署|监督|检查|管理|负责)了?[\u4e00-\u9fff]{1,10}$/.test(
            prevSeg,
          ) &&
          /[\u4e00-\u9fff]{1,10}(?:和|与|及)[\u4e00-\u9fff]{1,10}$/.test(right)
        )
          return run;
      }
      // 「二层、三层连廊」「第2组、第3组成员」等编号共用中心词。
      if (
        /[一二三四五六七八九十百千零两\d]([层楼组号班期次年月日章节目页项])、第?[一二三四五六七八九十百千零两\d]+\1/.test(
          run,
        )
      )
        return run;
      // 「需要学校、家长和社区参与」等并列项同属一个谓语，换成逗号容易误切。
      if (
        /(?:进行|开展|完成|需要)了?[\u4e00-\u9fff]{2,6}$/.test(prevSeg) &&
        /^[\u4e00-\u9fff]{2,5}(?:和|与|及)/.test(right)
      )
        return run;
      // 2026-12-20：「由应试型、学科型向多样化、素养型转变」——「X型/X化」并列定语
      // 共用中心词「转变」，顿号改逗号会被后续切句拆成「多样化，素养型转变」残句。
      if (
        (/[化型式]$/.test(prevSeg) && /^[\u4e00-\u9fff]{1,5}[型化式]/.test(right)) ||
        /^[\u4e00-\u9fff]{1,5}的/.test(right)
      )
        return run;
      // 法条列举的顿号承载并列关系，换成「以及」会改变法条表述。
      if (/停业|关闭|吊销|罚款|处罚|责令|有期徒刑|拘役|罚金/.test(run)) return run;
      // 2026-12-20：「而不是台账是否齐全、打卡是否连续」——「不是/而非/并非」后接
      // 并列谓语宾语，顿号改逗号会被后续句长钳制拆成「…齐全。打卡是否连续」残句。
      if (
        /(?:不是|而非|而不是|不再是|不只是|不仅是|并非)[^，。；！？、]{0,10}$/.test(
          text.slice(Math.max(0, offset - 16), offset + last),
        )
      )
        return run;
      // v0.8.5 去掉"跟"：「X拓宽跟搭台子」式连读拗口且命中接跟探针
      const joint = hasConj || verbish ? "，" : pick(rng, ["以及", "和", "，"]);
      return run.slice(0, last) + joint + run.slice(last + 1);
    },
  );
}

/**
 * 2026-12-21 第二十五轮：五项及以上「A、B、C、D和E」长顿号列举改成分组列举。
 *
 * 同类检测器 lieflat 把「连续三个顿号并列」标为 B 级信号；原句
 * 「命名规范、变更审批、灰度策略、回滚预案和监控告警」会稳定命中。
 * 不改任何一项、不增删事实，只把一个顿号改成「与」并在中间用「，以及」分组：
 *   A、B、C、D和E → A、B与C，以及D和E
 * 保守边界：仅匹配「句首/句末标点开头 + 恰好 4 个顿号 + 和/与 + 逗号收尾」的五项
 * 列举；书名号内不动；六项以上、含「等」、无收尾逗号的长清单一律不碰。
 * 这样不会把法条/参数表/开放列表改坏，普通「A、B和C」三项列举也完全不动。
 */
const FIVE_ITEM_ENUM_RE =
  /(^|[。！？!?\n])([^，。；！？!?\n、]{1,18})、([^，。；！？!?、\n]{1,14})、([^，。；！？!?、\n]{1,14})、([^，。；！？!?、\n]{1,14})(?:和|与)([^，。；！？!?\n、]{1,14})(?=，)/g;

export function groupLongEnumerations(text: string): string {
  const inTitle = text.includes("《") ? spanGuard(citedTitleSpans(text)) : () => false;
  return text.replace(
    FIVE_ITEM_ENUM_RE,
    (
      match: string,
      lead: string,
      a: string,
      b: string,
      c: string,
      d: string,
      e: string,
      offset: number,
    ) => {
      if (inTitle(offset)) return match;
      return `${lead}${a}、${b}与${c}，以及${d}和${e}`;
    },
  );
}

/**
 * 2026-12-21 第二十六轮：把「完整分句；完整分句」的分号并列拆成两个句号句。
 *
 * 同类检测器 human-writing 按「。！？+ 换行」切句，分号并列会被算作一个 40 字长句，
 * 低强度稿因此被判句长分布过平（CV 0.37 < 0.42）；其他同类检查也普遍把长复句视为
 * 机器味来源。正文里两个都能独立成句的并列分句，用句号分开更贴近中文写作习惯。
 *
 * 保守边界：
 * - 只在非学术/非公文/非参数表正文中调用；引号、书名号、代码、公式、URL 内不动；
 * - 两侧各至少 8 个汉字，且都通过 fragmentCanStand 守卫；
 * - 左侧含冒号（列举引导）、左侧悬空（的/和/通过…）、右侧以承前连词/编号开头、
 *   整句是问句时一律不拆；
 * - 只改「；」本身，不增删任何一个字。
 */
const SEMICOLON_CONTINUATION_RE =
  /^(?:以及|及|和|与|或|或者|还有|并|并且|且|而且|而|但|但是|不过|同时(?![，,])|进而|从而|以便|以免|避免|再|又|也|亦)/;
const SEMICOLON_ENUM_START_RE = /^[（(]?[一二三四五六七八九十\d]+[、.)）]/;
const SEMICOLON_DANGLING_END_RE =
  /(?:的|地|得|和|与|及|或|并|且|而|但|因为|由于|如果|虽然|当|为了|通过|对|把|被|将|在|从|向|给|是|包括|例如|比如|如下|：|:)$/;

function hanCharCount(s: string): number {
  return (s.match(/[\u4e00-\u9fff]/g) ?? []).length;
}

export function splitSemicolonClauses(text: string): string {
  if (!text.includes("；")) return text;
  const guarded = spanGuard([
    ...quotedSpans(text),
    ...citedTitleSpans(text),
    ...codeSpans(text),
    ...mathSpans(text),
  ]);
  return text.replace(/；/g, (match: string, offset: number) => {
    if (guarded(offset)) return match;
    let start = offset - 1;
    while (start >= 0 && !"。！？!?…\n".includes(text[start])) start--;
    let end = offset + 1;
    while (end < text.length && !"。！？!?…\n".includes(text[end])) end++;
    if (/[？?]/.test(text[end] ?? "")) return match;
    const sentence = text.slice(start + 1, end);
    // 只拆「恰好一个分号」的二元并列；三项以上分号排比是作者的并列节奏（README 示例即属此类），不动。
    if ((sentence.match(/；/g) ?? []).length !== 1) return match;
    const left = text.slice(start + 1, offset).trim();
    const right = text.slice(offset + 1, end).trim();
    if (hanCharCount(left) < 8 || hanCharCount(right) < 8) return match;
    if (/[：:]/.test(left)) return match;
    if (SEMICOLON_DANGLING_END_RE.test(left)) return match;
    if (SEMICOLON_CONTINUATION_RE.test(right) || SEMICOLON_ENUM_START_RE.test(right)) return match;
    if (!fragmentCanStand(`${left}。`) || !fragmentCanStand(`${right}。`)) return match;
    return "。";
  });
}

export function relaxColon(text: string, rng: () => number, p: number): string {
  // 2026-12-20 全类型语料实测：书名号内冒号是作品名的一部分（《蠶絲：錢學森傳》），
  // 被改成逗号等于篡改标题字面。与 relaxEmDash 同口径：照常消耗 rng，只丢弃替换结果。
  const inTitle = text.includes("《") ? spanGuard(citedTitleSpans(text)) : () => false;
  let out = text.replace(
    /([\u4e00-\u9fa5])：(?=[\u4e00-\u9fa5])/g,
    (_m: string, pre: string, offset: number) => {
      // ⚠️ 死分支（2026-10-05 复核，见 shuffle/primitives.test.ts 同名注释）：
      // offset 是**匹配起点**（pre 那个字的下标），所以 next 恒等于全角冒号本身，
      // 下面这句引号守卫永假；而且正则前瞻 (?=[一-龥]) 早已把「冒号紧跟引号」
      // 排除在匹配之外——两道判据都不可能成立，任何测试都到不了这行。
      // 想让它有意义只有两条路：删掉这两行，或把下标改成 offset+2 并同步放宽前瞻。
      // 现状的引号场景实际由前瞻兜住：`他说：“开始吧”` 整段不匹配、原样返回。
      const next = text[offset + 1];
      if (next === '"' || next === "\u201c" || next === "\u201d") return _m;
      if ((pre === "问" || pre === "答") && (offset === 0 || /[\n。！？]/.test(text[offset - 1])))
        return _m;
      // 第三十一轮：段首标签「背景：/目标：/方案：…」里的冒号是条目分隔符，
      // 换成逗号会把结构化文档改成「背景，近 30 天内…」。只保护行首短标签，
      // 不影响「他说：继续吧」等普通叙述句。
      const lineStart = text.lastIndexOf("\n", offset - 1) + 1;
      const label = text.slice(lineStart, offset + 1).trim();
      if (
        label.length <= 8 &&
        /^(?:背景|目标|方案|原因|结论|注意|说明|备注|提示|问题|答案|步骤|计划|现状|风险|建议|范围|条件|要求|材料|费用|时间|地点)$/.test(
          label,
        )
      )
        return _m;
      const rep = rng() < p ? pre + pick(rng, ["，", "，", "："]) : _m;
      if (inTitle(offset)) return _m;
      return rep;
    },
  );
  out = out.replace(
    /([\u4e00-\u9fa5]):(?=[\u4e00-\u9fa5])/g,
    (_m: string, pre: string, offset: number) => {
      const rep = rng() < p ? pre + "，" : _m;
      if (inTitle(offset)) return _m;
      return rep;
    },
  );
  return out;
}

export function relaxQuotes(text: string, rng: () => number, p: number): string {
  return text.replace(/[\u201c]([^\u201d，。；：]{1,10})[\u201d]/g, (_m: string, inner: string) =>
    rng() < p ? inner : _m,
  );
}

// 「导致」「使得」是谓语。替换成「。结果」会切断主谓关系，甚至将假设或否定改成断言。
const CONNECTOR_RES = new Map(
  ["这样一来", "在此基础上", "与此同时", "正因如此"].map((c) => [
    c,
    new RegExp("([^。，；]{4,28}?)" + c + "([^。]{3,40})", "g"),
  ]),
);
const NOUN_SUBJECT_RE =
  /^(?:部分|一些|多数|少数|许多|不少)?[\u4e00-\u9fa5A-Za-z0-9]{2,12}(?:商户|企业|用户|学生|团队|公司|机构|系统|产品|项目)$/;

export function splitOnConnectors(
  text: string,
  rng: () => number,
  p: number,
  ledger?: BoundaryLedger,
): string {
  for (const [c, re] of CONNECTOR_RES) {
    text = text.replace(re, (match: string, pre: string, post: string, offset: number) => {
      if (rng() >= p || NOUN_SUBJECT_RE.test(pre.trim())) return match;
      recordBoundaryCut(ledger, {
        reason: "connector",
        cutIndex: offset + pre.length,
        sentenceIndex: -1,
      });
      return pre + "。" + c + post;
    });
  }
  return text;
}

/* =========================================================
   垫词 / 标点 限额
   ========================================================= */

export function dedupePadWords(text: string): string {
  // 2026-12-20 docs Markdown 压测：全文垫词去重不能碰围栏代码块里的示例句。
  const masked = maskCodeSpans(text);
  text = masked.text;
  for (const w of PAD_WORDS) {
    const token = w + "，";
    let next = text.indexOf(token, text.indexOf(token) + token.length);
    while (next !== -1) {
      text = text.slice(0, next) + text.slice(next + token.length);
      next = text.indexOf(token, next);
    }
  }
  return masked.restore(text);
}

export function limitPunctuation(
  text: string,
  mark: string,
  limit: number,
  replacement: string,
): string {
  // 2026-12-20 docs 根文档压测：代码块/行内代码/frontmatter 里的标点不占配额、不改写。
  const masked = maskCodeSpans(text);
  text = masked.text;
  // （「翻案腔变形族（以为……其实…、从来都与……无关…）」），整篇限额不能动它们。
  const protectedAt = (s: string, pos: number): boolean => {
    // 2026-12-20 GitHub README 压测：围栏代码块里的示例省略号「写作样本：……」
    // 被整篇硬上限当成超额标点改成「。」。代码块与行内代码必须逐字保真。
    if (spanGuard(fencedCodeSpans(s))(pos) || spanGuard(inlineCodeSpans(s))(pos)) return true;
    let paren = 0;
    let title = 0;
    let corner = 0;
    let curly = 0;
    let straight = 0;
    for (let k = 0; k < pos; k++) {
      const ch = s[k];
      if (ch === "（" || ch === "(") paren++;
      else if (ch === "）" || ch === ")") paren = Math.max(0, paren - 1);
      else if (ch === "《") title++;
      else if (ch === "》") title = Math.max(0, title - 1);
      else if (ch === "「") corner++;
      else if (ch === "」") corner = Math.max(0, corner - 1);
      else if (ch === "“") curly++;
      else if (ch === "”") curly = Math.max(0, curly - 1);
      else if (ch === '"') straight = straight ? 0 : 1;
    }
    // 「」/『』 与弯引号用嵌套深度；直引号在中文文本基本成对出现，用开关即可。
    // 书名号内的破折号/省略号属于作品名或条款号字面，整篇限额不得改写（2026-12-20）。
    void corner;
    return paren > 0 || title > 0 || corner > 0 || curly > 0 || straight > 0;
  };
  let count = 0;
  let idx = 0;
  while ((idx = text.indexOf(mark, idx)) !== -1) {
    if (protectedAt(text, idx)) {
      idx += mark.length;
      continue;
    }
    count++;
    if (count > limit) {
      // 2026-12-20 增强模式压测：前邻已是逗号时（「苦的，——因为」）再把破折号换成
      // 逗号会产出「，，」；改为直接去掉破折号，保留前一个逗号。
      let rep = replacement;
      if (rep === "，" || rep === ",") {
        const prev = idx > 0 ? text[idx - 1] : "";
        if (prev === "，" || prev === ",") rep = "";
      }
      // 2026-12-20 DetectRL 压测：句末「能和谐吗？……」被整篇省略号限额收口成「能和谐吗？。」。
      // 前邻已是句末标点时不再补句号。
      if (rep === "。" || rep === ".") {
        const prev = idx > 0 ? text[idx - 1] : "";
        if ("。！？!?…".includes(prev)) rep = "";
      }
      text = text.slice(0, idx) + rep + text.slice(idx + mark.length);
      idx += rep.length;
    } else {
      idx += mark.length;
    }
  }
  return masked.restore(text);
}

export function dedupeStarters(text: string): string {
  for (const s of ALL_SENT_STARTERS) {
    const first = text.indexOf(s);
    if (first === -1) continue;
    let next = text.indexOf(s, first + s.length);
    while (next !== -1) {
      text = text.slice(0, next) + text.slice(next + s.length);
      next = text.indexOf(s, next);
    }
  }
  return text;
}

/* =========================================================
   竞品移植 & 其他确定性清理
   ========================================================= */

/**
 * v0.8.9 P0：改写为「尊重原文排版习惯」。
 *
 * 原实现无条件删除中英/中数之间的空格，对技术文档是破坏性的：
 *   「从 Webpack 迁移到 Vite」→「从Webpack迁移到Vite」
 *   「第 47 分钟」→「第47分钟」、「手动 scp」→「手动scp」
 * 既毁排版规范，也让 bundle-based / optimizeDeps.include 这类术语的可读性崩掉。
 * 而空格是排版习惯而非 AI 语义特征，删掉对降分的边际收益远小于破坏。
 *
 * 现行规则：原文中英之间带空格 = 作者有排版意识 → 原样保留；
 *           原本就不带空格 → 无空格可删，剥离结果为空操作。
 *
 * v0.8.9 补充：初版按"≥3 处混排空格才算技术排版"分级，但实测豆瓣影评这类短文
 * 只有一两处（"第 47 分钟"）照样会被删。既然空格不是可靠的 AI 语义特征，
 * 分级阈值没有收益，改为完全跟随原文——与 LLM 侧 SYSTEM_PROMPT 第 18 条口径一致。
 */
const TYPED_SPACING_MIN = 1;
/** aggressive=true 恢复无条件剥离（v0.8.8 及之前行为），仅供回归探针使用 */
export function stripCJKEdgeSpaces(text: string, aggressive = false): string {
  const typed = (text.match(/[\u4e00-\u9fa5]\s[A-Za-z0-9]|[A-Za-z0-9]\s[\u4e00-\u9fa5]/g) || [])
    .length;
  if (!aggressive && typed >= TYPED_SPACING_MIN) return text;
  return (
    text
      .replace(/([\u4e00-\u9fa5，。；：、])[ \t]+(?=[A-Za-z0-9])/g, "$1")
      // v0.9.65：`]` 从这一类推里摘出去。它出现的地方几乎都是**结构性标记**：
      //   `- [x] 改造缓存层`（GFM 任务项：`[x]` 后没空格就不再是任务项，勾选框丢掉）
      //   `见附录 [1] 的说明`（引注：吃掉空格把序号粘进正文）
      // 而 `)`/`）`/`%`/字母数字后的中英空格确实属于排版噪声，处置不变。
      .replace(/([A-Za-z0-9%）)])[ \t]+(?=[\u4e00-\u9fa5])/g, "$1")
  );
}

/**
 * v0.8.9：LLM 改写稿的中英/中数空格回填（stripCJKEdgeSpaces 的反操作）。
 *
 * 背景：LLM 改写倾向压掉中英之间的空格（"Webpack是""Vite走""1200个模块"）——
 * 即便把"跟随原文排版"写进提示词铁律，模型仍只对"数字+中文"敏感，英文术语旁照删。
 * 这与本地引擎"尊重原文排版"的口径不一致，也让技术文档可读性受损。
 *
 * 判定：仅当原文本身是"带空格排版"时才回填；原文从不加空格的，原样返回。
 * 幂等：已有空格的位置不会重复插入（正则只匹配紧贴的中英边界）。
 */
export function restoreMixedSpacing(original: string, rewritten: string): string {
  const typed = (original.match(/[\u4e00-\u9fa5]\s[A-Za-z0-9]|[A-Za-z0-9]\s[\u4e00-\u9fa5]/g) || [])
    .length;
  if (typed < 1) return rewritten;
  // 只在「汉字 ↔ 字母/数字」之间插入。中文标点（，。；：、）与括号后
  // 一律不加空格——初版把标点也算进字符类，结果产出"， 1200 个模块""。 Webpack 是"
  // 这类错误空格，比不加还糟。
  //
  // v0.9.97 第十七轮：代码块/行内代码/公式/frontmatter/表格是逐字保真的结构内容，
  // 不能因为改写稿里「代码注释含中文 ↔ 英文」就被插入空格——先挖空再补空格，最后原样放回。
  // 第十八轮：自动保真标记 ⟦逐字保留Qn⟧ 本身含「留Q」汉字↔字母边界，也要先保护，
  // 否则深度模式在 processCandidate 里提前跑 restoreMixedSpacing 会把标记改成「保留 Q0」。
  const markers: string[] = [];
  const withMarkerSlots = rewritten.replace(/⟦逐字保留Q?\d+⟧/g, (m) => {
    markers.push(m);
    return `\uE100${markers.length - 1}\uE101`;
  });
  const masked = maskCodeSpans(withMarkerSlots);
  const spaced = masked.text
    .replace(/([\u4e00-\u9fa5])(?=[A-Za-z0-9])/g, "$1 ")
    .replace(/([A-Za-z0-9])(?=[\u4e00-\u9fa5])/g, "$1 ");
  return masked
    .restore(spaced)
    .replace(/\uE100(\d+)\uE101/g, (_m, i: string) => markers[Number(i)] ?? "");
}

export function reframeConcessives(text: string, rng: () => number, p: number): string {
  const _tpl = (_m: string, inner: string) =>
    rng() < p ? "\u4f60\u53ef\u80fd\u89c9\u5f97" + inner + "\uff1f\u5176\u5b9e" : _m;
  return text.replace(/虽然([^，。！？]{2,16})[，,]?但是/g, _tpl);
}

export function injectHalfWidth(text: string, rng: () => number, p: number): string {
  if (p <= 0) return text;
  const cjk = (text.match(/[\u3400-\u9fff]/g) || []).length;
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  // 2026-12-24（102 篇草稿 `zh_paper_03_luna`）：中英混排的论文里拉丁字符可能多于汉字，
  // 旧判据 `cjk > latin*2` 会放行，把「住院，显示出」换成「住院,显示出」，判官直接判
  // quality worse。只有英文占绝对多数（latin ≥ cjk*2）时才掺半角逗号。
  if (latin < cjk * 2) return text;
  const total = (text.match(/，/g) || []).length;
  if (total < 10) return text;
  const cap = Math.max(1, Math.floor(total * 0.05));
  let injected = 0;
  return text.replace(/，/g, () => {
    if (injected < cap && rng() < p) {
      injected++;
      return ",";
    }
    return "，";
  });
}

export function varyParagraphs(text: string, rng: () => number, p: number): string {
  if (!text.includes("\n\n") && !text.includes("\n")) return text;
  const paras = text.split(/\n{2,}/).filter((s) => s.trim());
  if (paras.length < 2) return text;
  const out: string[] = [];
  for (let i = 0; i < paras.length; i++) {
    const cur = paras[i].trim();
    const next = paras[i + 1]?.trim();
    if (next !== undefined && cur.length < 25 && next.length < 25 && rng() < p) {
      const joiner = /[。！？!?]$/.test(cur) ? "" : "，";
      out.push(cur + joiner + next);
      i++;
      continue;
    }
    if (cur.length > 180 && rng() < p) {
      const sentences = splitSentences(cur);
      if (sentences.length >= 4) {
        const half = Math.ceil(sentences.length / 2);
        out.push(sentences.slice(0, half).join(""));
        out.push(sentences.slice(half).join(""));
        continue;
      }
    }
    out.push(cur);
  }
  return out.join("\n\n");
}

/**
 * v0.9.23 性能：下面三张表都是**静态**常量，原来每次调用都重做一遍
 * 「逐条转义（本身就是一次 replace）+ new RegExp + 一次全文 replace」，
 * 68 条 MECH_CLICHES + 整张 REWRITE 表 + 19 条 EXTRA_STRIP，一条不落。
 * 预编译到模块级即可：转义函数照搬，输出**逐字等价**（实测 md5 一致）。
 * 实测（artifacts/_perf_strip.ts，两段合计 884 字 × 2000 次，输出 md5 前后一致）：
 *   stripAICliches 0.0473 → 0.0150 ms/次（-68.3%）
 *   stripLeadingConnectivesHard 0.0173 → 0.0050 ms/次（-71.1%）
 */
const escapeForRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const CLICHE_LEADING_RES: RegExp[] = MECH_CLICHES.map(
  (c) => new RegExp(`(^|[。！？；，、\\n])${escapeForRe(c)}`, "g"),
);

/** 长键先换（原逻辑：短键先命中会打断长键的匹配），排序保留 */
const CLICHE_REWRITE_RES: [RegExp, string][] = Object.keys(MECH_CLICHE_REWRITE)
  .sort((a, b) => b.length - a.length)
  .map((c) => [new RegExp(escapeForRe(c), "g"), MECH_CLICHE_REWRITE[c]]);

const EXTRA_STRIP_RES: [RegExp, RegExp][] = EXTRA_STRIP_CONNECTIVES.map((w) => [
  new RegExp("([。！？!?\\n])[ \\t]*" + escapeForRe(w) + "[，,]?(?!\\s*[或及和与])", "g"),
  new RegExp("^" + escapeForRe(w) + "[，,]?(?!\\s*[或及和与])"),
]);

const MARKDOWN_OPENER =
  /^(?:此外|另外|还有|再说|综上所述|总而言之|总的来看|归结起来|总的来说)[，,]\s*/;
const MARKDOWN_FILLER =
  /^(?:(?:此外|另外|还有|再说|综上所述|总而言之|总的来看|归结起来|总的来说)[，,]\s*)?需要说明的是[，,]\s*/;
const MARKDOWN_ENUM_FILLER = /^(首先|其次|最后|再者)[，,]\s*需要说明的是[，,]\s*/;

function stripMarkdownFillers(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      if (/^\s*\|/.test(line)) {
        return line
          .replace(
            /(\|[^|\n]*\|\s*)(?:此外|另外|还有|再说|综上所述|总而言之|总的来看|归结起来|总的来说)[，,]\s*/,
            "$1",
          )
          .replace(/(\|[^|\n]*\|\s*)需要说明的是[，,]\s*/, "$1");
      }
      const prefix = /^(\s*(?:>|[-*+]|\d+[.)])\s*)/.exec(line)?.[1];
      if (!prefix) return line;
      const body = line
        .slice(prefix.length)
        .replace(MARKDOWN_ENUM_FILLER, "")
        .replace(MARKDOWN_FILLER, "")
        .replace(MARKDOWN_OPENER, "");
      return prefix + body;
    })
    .join("\n");
}

/**
 * 2026-12-20 第五轮全项目实测：行首枚举脚手架删除。
 *
 * 「首先/其次/最后」在提纲、致辞、Markdown 列表里常以「首先，……」或「首先是……」
 * 出现；结构层只处理同一段内连续的列举句，跨代码块/列表项/独立段时抓不到，
 * 上一轮还出现过只删「最后」留下「也是最关键的一点」的病句。
 * 这里只做最保守的动作：删掉行首（含列表/引用前缀）的枚举词本身，保留后面的
 * 全部内容；并在删后紧跟「也是最关键/最重要/最核心」时去掉悬空「也」。
 * 不替换成「先说一个/收个尾」这类口语，避免正式稿语体崩。
 */
export function stripEnumerativeLead(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      const m =
        /^(\s*(?:>\s*|[-*+]\s+|\d+[.、]\s+)?)(?:首先|其次|最后|再次)(?:[，,]\s*|是\s*)/.exec(line);
      if (!m) return line;
      const rest = line.slice(m[0].length).replace(/^也是?(?=最(?:关键|重要|核心))/, "");
      return m[1] + rest;
    })
    .join("\n");
}

/**
 * 2026-12-20 第五轮：时代套话开头的确定性重写。
 * 删除「众所周知，」后，原本被它挡在句中的「在这个瞬息万变的时代里，」会
 * 暴露成句首，正撞外部检查器的「时代套话开头」。这里统一压成「如今，」，
 * 保留原文的时间落点（不变成「现在」这种更强的今昔对比）。
 */
const ERA_OPENER_RES: RegExp[] = [
  /(^|[。！？!?\n]\s*)在当今[^，。！？!?\n]{0,16}?(?:时代|社会|世界)(?:里|中|下|背景下)?[，,]\s*/g,
  /(^|[。！？!?\n]\s*)在这个[^，。！？!?\n]{0,16}?的(?:时代|年代)(?:里|中|下)?[，,]\s*/g,
];

export function stripEraOpeners(text: string): string {
  let out = text;
  for (const re of ERA_OPENER_RES) out = out.replace(re, "$1如今，");
  return out;
}

export function stripAICliches(text: string): string {
  let out = text;
  // 只在**小句起始位**删除：MECH_CLICHES 里混着两类东西——句首脚手架（综上所述，/在当今社会）
  // 和谓语短语（展望未来/按下了快进键/具有里程碑意义）。后者往往是句子里唯一的谓语，
  // 盲删会留下"人工智能技术。"式光杆主语，再被垫词补成"人工智能技术吧。"的废句
  //（实测谓语类 92~100/100 必塌）。判据与 stripLeadingConnectivesHard 同源：
  // 认边界不认内容，宁可留一个扣分项，也不产出读不通的句子。
  for (const re of CLICHE_LEADING_RES) {
    out = out.replace(re, "$1");
  }
  // 谓语位不能删的，改用口语等价物顶掉，避免把套话原样留在稿里。
  // 长键先换：否则短键会先命中并打断长键的匹配（排序已在 CLICHE_REWRITE_RES 里做掉）。
  for (const [re, to] of CLICHE_REWRITE_RES) {
    out = out.replace(re, to);
  }
  // 2026-12-21 第二十五轮：删掉结尾口号式收尾句（必须位于全文末尾、前面已有句末标点，
  // 避免整篇只有这一句时被删空；引号内收尾因为后面还有引号收束，不会命中）。
  out = out.replace(
    /([。！？!?])\s*(?:让我们一起[^。！？!?\n]{0,48}|(?:让我们携手|让我们共同|携手|共同)[^。！？!?\n]{0,40}(?:新篇章|新的一章|新的篇章|新征程|新一段|新天地|新高度|新局面|美好未来|辉煌明天|新辉煌))[。！?](?=\s*$)/g,
    "$1",
  );
  return stripMarkdownFillers(out);
}

export function stripLeadingConnectivesHard(text: string): string {
  // 2026-12-24 全量复评 B-10：直接删「更重要的是」会把递进强调一起删掉。
  // 换成同义强调「更关键的是」，既保留力度，又不再命中万能过渡词指纹。
  let out = text.replace(
    /([。！？!?]|^)[ \t]*更重要的是[，,]?/g,
    (_m, lead) => `${lead}更关键的是，`,
  );
  out = out
    .replace(
      /([。！？!?\n])[ \t]*(然而|因此|此外|与此同时|更重要的是|另外|而且)[，,]?(?!\s*[或及和与])/g,
      "$1",
    )
    .replace(/^(然而|因此|此外|与此同时|更重要的是)[，,]?(?!\s*[或及和与])/, "");
  for (const [re1, re2] of EXTRA_STRIP_RES) {
    out = out.replace(re1, "$1").replace(re2, "");
  }
  return out;
}
