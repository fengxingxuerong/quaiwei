/**
 * 趣AI味 · 替换层：VOCAB 词汇替换 / 开头替换 / 模板替换 / 松弛类精修
 * （relaxLe / softenPassive / relaxIntensifierVerb / relaxRedundantVerb）。
 *
 * v0.9.53 拆分阶段 1b 第 2 步（docs/humanize-split-plan.md）：
 * 原为 humanize.ts 内联区块（301–823 行）。实测该层只被
 * humanizeSingle() 与 applyExpressionFeatures() 调用，humanize() 主流程不直接用——
 * 因此可整体下沉，两个调用方（humanize.ts / humanize-enhancement-apply.ts）单向 import。
 *
 * 依赖方向（无环）：本模块 → humanize-data / humanize-rules / text-shield / term-protect
 */

import {
  INFORMAL_ONLY_KEYS,
  LE_VERBS,
  MEDIUM_NOUN_AFTER,
  OPENERS,
  guardBlocks,
  pick,
  RewriteStyle,
} from "./humanize-data.ts";
import { collapsePivotClauses } from "./pivot-collapse.ts";

import {
  ABSTRACT_OBJECT_RE,
  COLLOQUIAL_RESULT_VERBS,
  DIR_MODIFIER_VERB_CLASH_RE,
  DROP_CONNECTIVE_INTENSITY_THRESHOLD,
  FORMAL_FORBIDDEN_SUBSTITUTES,
  PARTICLE_PREFIX_BLOCK,
  REPLACE_VOCAB_BASE,
  REPLACE_VOCAB_CANDIDATES,
  REPLACE_VOCAB_SLOPE,
  VOCAB_KEY_SET,
  wouldCascade,
} from "./humanize-rules.ts";

// v0.9.50 书名号/结构化串区间保护（URL、邮箱、文件标题一律不改写）
import { citedTitleSpans, spanGuard } from "./text-shield.ts";
// v0.8.6 术语保护：受保护术语位置禁止替换/拆句
import { isProtectedTerm } from "./term-protect.ts";

/* ------------------------------------------------------------------
  v0.9.50 试错存档：SCORING_EXCLUDE 派生冻结（已废弃，保留理由）
  ------------------------------------------------------------------
  思路曾很漂亮：SCORING_EXCLUDE 是项目自己认定的「正常书面语、不计 aiScore」名单，
  那么在正式语体下把它换成口语词的收益恒为 0、风险恒为正 ⇒ 一律冻结。
  实测（scripts/realcase 10 篇 × 12 seed）**确实一分 aiScore 都没掉**。

  但 verify-quality 的门禁全线报警，所以它错在用 aiScore 当唯一代价函数：
    · H0 纯人稿 6 → 7、O1 论说原文检出力 44 → 43、N1 叙事基础档 3 → 8
    · 分离度 min(AI原文)-H0 = 26 < 27（D 组绝对刻度守卫红）
    · 8 条单测红，多数以「提升 → 提高」为载体——这个词被冻掉后，
      宁定语感的去味收益实实在在少了一块。
  ⇒ 正式体裁下**看得过时而被视为 written-language 的词**（提升→提高、显著→明显）
    正是去味的主力，不能因为"不算分"就否掉。
  教训再记一条：**「替换不改善某个指标」不等于「替换没有价值」**。
  aiScore 是本地代理分，拿它当唯一代价函数会把路线带偏（与 memory 里
  「aiScore 不与外部分标定」同源）。
  处置：回到"见一个冻一个"，但必须有**多种子实测证据**才收录，见 INFORMAL_ONLY_KEYS 注释。
------------------------------------------------------------------ */

/** v0.9 专家修复 P5：academic 文风下禁止的口语替身（书面语体错位签名）。
 *  按源词建白名单表——源词在这些学术语义词上不得替换成口语替身。 */
const ACADEMIC_FROZEN = new Set([
  "改善",
  "持续",
  "推动",
  "认知",
  "总而言之",
  "综上所述",
  "本质上",
  "值得注意的是",
  "由此可见",
  "事实上",
  "此外",
  "因此",
  "然而",
  "从而",
  "进而",
  "逐步",
  "日益",
  "愈发",
  "亟需",
  "亟待",
  "尚待",
  "已然",
  "不容忽视",
  "不容小觑",
  "至关重要",
  // v0.9 长尾：书面连接词的口语替身在学术体里同样错位（与此同时→这期间/另一头）
  "与此同时",
  "伴随着",
  "具体而言",
  "换言之",
  "不仅",
  "而且",
  "诸如",
  "诸如",
]);

// 2026-12-23 横评第三轮：「核心链路/查询链路」这类工程搭配即使不在技术稿里也不换
const CHAIN_KEEP_PREFIX_RE =
  /(?:核心|查询|内容生产|整条|业务|数据|调用|服务|这轮|本轮|全|长|短|上下游)$/;

/** 替换文本里命中 VOCAB 的词（单趟收集命中、每词条一次线性拼接，避免逐命中整串重建） */
export function replaceVocab(
  text: string,
  rng: () => number,
  intensity: number,
  style: RewriteStyle = "casual",
  /** 正式语体（main / academic）：VOCAB 的口语替身在替换阶段直接否掉，见 FORMAL_FORBIDDEN_SUBSTITUTES */
  formal = false,
  /** 技术/文档稿：工程名词（目前是「链路」）不走口语替身，见 pivot-collapse.looksTechnicalDoc */
  technical = false,
): string {
  const p = intensity <= 0 ? 0 : Math.min(1, REPLACE_VOCAB_BASE + REPLACE_VOCAB_SLOPE * intensity);
  const academic = style === "academic";
  // 2026-12-24（humanize-zh 200 条学术摘要）：科研语料里「针对→就」「此外→还有」
  // 「增强→变强」都是语体崩。研究文本即使调用方没显式传 academic，也必须冻结口语替身。
  const research =
    /研究(?:表明|发现|显示)|实验(?:结果|表明)|试验(?:表明|结果|研究|分析)|结果表明|结果显示|调研(?:发现|表明|显示)|文献(?:记载|研究|综述|分析)|本文(?:研究|分析|综述|以|通过|基于|提出)|本研究|摘要[：:]|\[\d+\]/.test(
      text,
    );
  const formalSubstituteBlocked = formal || academic || research;
  // v0.9.50 书名号保护：《…》内的字面不得改写（文件标题改一个字就是篡改事实，
  // 比语体崩严重一档，与 URL 不得丢同性质）。
  // ⚠️ 每个词条重算一次：替换会平移下标，用循环外的旧区间会错位。
  //    代价 O(词条数 × 文本长)，实测单篇亚毫秒，不值得为它维护增量结构。
  const hasTitle = text.includes("《");
  // 「让飞轮转起来」也可能是字面的设备操作，商业语境下才整组改写。
  const business = /(?:业务|客户|增长|市场|运营|营销|商业|品牌|对齐心智|生态闭环)/.test(text);
  let inCitedTitle: (idx: number) => boolean = () => false;
  let base = text;
  // 2026-12-21 第二十四轮：plain/casual 的议论文里「的 + 黑话名词」很常见
  //（「数字化转型的关键命题」「业务创新的底层逻辑」）。它们处在名词位，被
  // guardBlocks 的「的」前缀守卫整类拦下；这里只对两个高置信度固定名词做软化，
  // 避开书名号、正式体与学术语境，不动「价值闭环」等已有回归锁定的词。
  // 2026-12-25 第二十五轮：同类检测器 `human-writing` 把「真正」「关键在于」计为
  // 洞察路标（soft markers），且「真正价值 / 才能真正」在议论文里几乎总成组出现。
  // 继续在同一确定性块里做窄口径软化（只在非学术、非 research 时；跳过书名号）：
  // 「真正价值→实际价值」「才能真正→才能」「关键在于→要紧的是」。
  if (!academic && !research) {
    const softReplace = (
      src: string,
      re: RegExp,
      repl: (match: string, ...groups: string[]) => string,
    ): string => {
      re.lastIndex = 0;
      if (!src.includes("《")) {
        return src.replace(re, (match: string, ...rest: unknown[]) =>
          repl(match, ...(rest.slice(0, -2) as string[])),
        );
      }
      const inTitle = spanGuard(citedTitleSpans(src));
      let out = "";
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src)) !== null) {
        if (inTitle(m.index)) continue;
        out += src.slice(last, m.index) + repl(m[0], ...m.slice(1));
        last = m.index + m[0].length;
      }
      return last > 0 ? out + src.slice(last) : src;
    };
    base = softReplace(base, /关键命题|底层逻辑/g, (m) =>
      m === "关键命题" ? "关键问题" : "基本逻辑",
    );
    base = softReplace(base, /真正价值/g, () => "实际价值");
    // 2026-12-24 全量复评：`真正` 是程度/确认强调，删掉会改变语义（B-10/B-122、
    // sgaofen「带薪休假真正落地」、swaylq「真正解决用户的问题」都被判保真失败）。
    // 只保留「才/就真正能…」这种冗余副词删除，其余「真正」原样保留。
    base = softReplace(base, /([才就])真正(?=[能可])/g, (_m, lead) => lead);
    base = softReplace(base, /关键在于/g, () => "要紧的是");
    // 「全链路」在同类 human-writing 黑话表与本地 register-metrics 里都算行话；
    // 概率替换在 0.6 档会漏，这里在非学术/非 research 语境确定性收成「全流程」。
    // 2026-12-24 草稿复评：「全链路压测/带宽」是技术限定，泛化成「全流程」会丢范围。
    if (!/(?:压测|带宽|时延|丢包|链路追踪)/.test(base))
      base = softReplace(base, /全链路/g, () => "全流程");
  }
  for (const [from, candidates] of REPLACE_VOCAB_CANDIDATES) {
    if (from === "让飞轮转起来" && !business) continue;
    // 2026-12-23 竞品测试集横评：技术稿里的「链路」是工程名词，不换「流程/链条」
    if (technical && from === "链路") continue;
    if (hasTitle) inCitedTitle = spanGuard(citedTitleSpans(base));
    let idx = base.indexOf(from);
    if (idx === -1) continue;
    // P5：academic 冻结表——学术语义词的口语替身（调顺/推一把/没停过/拉总账）
    // 是书面语体 + 口语词的错位签名，学术体下直接跳过替换
    const frozen = academic && ACADEMIC_FROZEN.has(from);
    const hits: { at: number; rep: string }[] = [];
    while (idx !== -1) {
      const end = idx + from.length;
      // 与原实现一致：每个命中位置无条件消耗一次 rng
      if (
        !frozen &&
        rng() < p &&
        // v0.8.6 术语保护：命中位置落在受保护术语内则跳过（不影响 rng 消耗节奏）
        !isProtectedTerm(base, idx, end) &&
        // v0.9.50 书名号保护：文件/作品标题内部的字样一个都不能改
        //（C11 实测：《…评估实施细则》→《…评估执行细则》，等于编了一份不存在的文件）
        !inCitedTitle(idx) &&
        // 前窗取 6 字而非 3 字：够着"受到广泛"这类隔了状语的搭配。
        // judgeGuardBlocks 里所有前缀判据都是尾锚定（endsWith / /…$/），加宽不改变既有行为。
        !guardBlocks(from, base.slice(end, end + 8), base.slice(Math.max(0, idx - 6), idx)) &&
        // 2026-12-23 横评第三轮：「核心/查询…+链路」是工程搭配，不换流程/链条
        !(from === "链路" && CHAIN_KEEP_PREFIX_RE.test(base.slice(Math.max(0, idx - 4), idx))) &&
        // v0.9.24 前缀闭包：本词条是某个「助词结尾词条」的前缀 → 一起让位。
        // 见 PARTICLE_PREFIX_BLOCK 注释：不加这条，守卫拦住「取得了」的那一刻，
        // 「取得」会立刻在同一位置顶上来，替换词干并把助词留成病句。
        !PARTICLE_PREFIX_BLOCK.has(from)
      ) {
        // v0.9.49 正式语体候选**预滤**：被否决的替身在 pick 之前就滤出候选池，
        // 而不是 v0.9.46 的"挑了再毙"。后者在强度 1.0（p=1.0，每个命中都过门）
        // 等于按池子比例直接不换——实测赋能（池 4 个毙 3 个）19/25 seed 泄漏、
        // 心智 16/25，verify-quality 的零泄漏门禁当场红。预滤后 pick 永远落在
        // 安全候选上，强度 1.0 恢复 100% 替换。
        // ⚠️ 不违反 rng 纪律：pick 固定只调一次 rng()，滤池子不改变消耗次数，
        //    随机序列与此前逐位一致（变的是"这次挑中谁"，不是"何时挑"）。
        // 整池口语词条（INFORMAL_ONLY_KEYS）不走预滤——它们在下面 clashInformalEntry
        // 整条否决；那些池子里剩下的"次口语"替身（围着/下功夫）同样不许上场。
        const formalPool =
          formalSubstituteBlocked && !INFORMAL_ONLY_KEYS.has(from)
            ? candidates.filter((c) => !FORMAL_FORBIDDEN_SUBSTITUTES.has(c))
            : candidates;
        let rep = formalPool.length ? pick(rng, formalPool) : "";
        if (!formalPool.length) rng();
        // 工作稿不宜在数据前插入「说具体点」等聊天式过渡。
        if (style === "plain" && from === "具体而言" && rep) rep = "具体来说";
        // v0.9.60：「推动→拉动」只对经济/需求类宾语成立。接「可持续发展/技术进步」
        // 会产出搭配病句（默认档实测 12/40），回退到同样正式的「推进」。
        if (from === "推动" && rep === "拉动" && !PULL_OBJECT_RE.test(base.slice(end, end + 12))) {
          rep = "推进";
        }
        // 基石 → 固定「根基」：底子/地基在技术/公文体里是口语降级，
        // 而体裁判定可能把科普文判成 narrative（formal 门控失效），所以在这里兜底。
        if (from === "基石") rep = "根基";
        // 2026-12-24 复评：「通过…验收/评审」是固定流程表述，换成「用…验收」丢状态（300b 报告稿）。
        if (
          from === "通过" &&
          /^[^，。；！？\n]{0,20}(?:验收|评审|审核|审批|认证|鉴定)/.test(base.slice(end, end + 20))
        )
          rep = from;
        // 2026-12-24（humanize-zh SFT 语料 row 30）：「通过将 BOOST 与 CHEMKIN 耦合」
        // 被换成「靠将…」，介词后直接挂「将/把/对/在」时口语替身全部不成立。
        if (
          from === "通过" &&
          /^(?:将|把|对|在|与|以|使|进行|采用|利用)/.test(base.slice(end, end + 4))
        )
          rep = from;
        if (from === "力求") rep = "力求";
        // 2026-12-24 草稿复评：「确保」是承诺/目标语气，降成「保证」会弱化（两篇报告稿）。
        if (from === "确保") rep = "确保";
        if (
          from === "改善" &&
          /(?:有|有所|明显|显著|轻微|小幅|持续)$/.test(base.slice(Math.max(0, idx - 3), idx))
        )
          rep = from;
        // 2026-12-24 全量草稿：名词性搭配不换口语词（数据协同平台/场景生态/红系增强子/与努力相称）。
        if (
          from === "协同" &&
          /^(?:平台|机制|办公|治理|创新|发展|育人|会议)/.test(base.slice(end, end + 8))
        )
          rep = from;
        if (from === "共享" && base.slice(end, end + 3) === "文件夹") rep = from;
        if (from === "稳步") rep = from;
        if (
          from === "生态" &&
          /(?:场景|产业|行业|商业|内容|平台|应用|学术)$/.test(base.slice(Math.max(0, idx - 2), idx))
        )
          rep = from;
        if (
          from === "增强" &&
          (base.slice(end, end + 1) === "子" ||
            /[与和]$/.test(base.slice(Math.max(0, idx - 1), idx)))
        )
          rep = from;
        if (from === "努力" && /[与和的靠凭]$/.test(base.slice(Math.max(0, idx - 1), idx)))
          rep = from;
        // 「能力/学历/水平提升」是名词性宾语，补成「提高了」会破坏比较结构（知乎稿实测）。
        if (
          from === "提升" &&
          /(?:能力|学历|水平|技术|质量|效率)$/.test(base.slice(Math.max(0, idx - 2), idx))
        )
          rep = from;
        // 「人才价值/学历价值」是名词中心语，换成「意义」改变原意（草稿复评实测）。
        if (
          from === "价值" &&
          /(?:人才|学历|核心|社会|经济|文化)$/.test(base.slice(Math.max(0, idx - 2), idx))
        )
          rep = from;
        // 2026-12-24 复评：「亟需」是紧迫性限定，随机落到「需要」会弱化（paper_chunk）。
        if (from === "亟需") rep = "急需";
        // 2026-12-18：「产品矩阵→产品排布」搭配生硬，产品/品牌/渠道/内容等具体名词统一落到「组合」。
        if (
          from === "矩阵" &&
          rep === "排布" &&
          /(?:产品|品牌|业务|服务|渠道|内容|课程|门店)$/.test(base.slice(Math.max(0, idx - 2), idx))
        ) {
          rep = "组合";
        }
        // 2026-12-24 复评：领域术语不能拆。「协同过滤」被换成「配合过滤」、
        // 「数据驱动」被换成「数据拉动」，都是把技术名词改成了错误事实。
        if (from === "协同" && base.startsWith("过滤", end)) rep = from;
        // 2026-12-24 复评：「多维度评价体系」是评价方法术语，不降成「多侧面」。
        if (from === "维度" && /多$/.test(base.slice(Math.max(0, idx - 1), idx))) rep = from;
        // 「个性化模型/推荐/算法」是技术术语，不泛化成「有针对性的」。
        if (from === "个性化" && /^(?:模型|推荐|算法|服务)/.test(base.slice(end, end + 2)))
          rep = from;
        // 2026-12-24 收紧：「行业/产业/业务生态」是生态位概念，不降成「体系」。
        if (
          from === "生态" &&
          /(?:行业|产业|业务|内容|技术|商业|平台|创新|开发者|应用)$/.test(
            base.slice(Math.max(0, idx - 4), idx),
          )
        )
          rep = from;
        // 「有效地协调/推进」里的「有效」是效果评价，不降成「顺利地」。
        if (
          from === "有效地" &&
          /^(?:协调|推进|落实|执行|保障|支撑|组织|管理|沟通|配合)/.test(base.slice(end, end + 2))
        )
          rep = from;
        if (
          from === "整合" &&
          /(?:资源|业务|系统|数据|组织|渠道|团队|供应链)$/.test(
            base.slice(Math.max(0, idx - 5), idx),
          )
        ) {
          rep = from;
        }
        if (
          from === "驱动" &&
          (base.startsWith("的", end) ||
            /(?:数据|技术|创新|业务|模型|算法|学习|需求|市场|智能|产品|价值|AI)$/.test(
              base.slice(Math.max(0, idx - 4), idx),
            ))
        ) {
          rep = from;
        }
        if (research && style !== "casual" && from === "不仅" && rep === "不光") rep = "不但";
        // 2026-12-20 全项目黑盒实测：此前只保护「持续优化/完善…」等 26 个动词，
        // 「持续投入/探索/关注/增长/跟进/学习」仍被换成「连续投入/连续探索…」——
        // 现代汉语里「连续」强调次数相接，不能通用修饰持续动作（搭配病句）。
        // 既有 26 个趋势动词在书面体继续保留「持续」（既有产品口径与语料实测）；
        // 其余搭配改「继续」（搭配自然、非 VOCAB 源词、不触发套话计分）；academic
        // 全保留原词；「持续地/持续性/持续了」及天气/状态形容词（持续高温）保留原词。
        if (from === "持续") {
          const next = base.slice(end, end + 2);
          const protectedVerb =
            /^(?:优化|改进|改善|完善|健全|提升|提高|增强|加强|强化|深化|推进|推动|助力|赋能|积累|总结|沉淀|拓展|壮大|丰富|夯实|巩固|规范|升级|激发|培育|发展|加速|专注|投喂|写作|跟踪)/.test(
              next,
            );
          const keepOriginal =
            style === "academic" ||
            (protectedVerb && style !== "casual") ||
            /^(?:地|性|了|过|着|时间|时长|高温|低温|干旱|降雨|降水|大风|大雾|阴雨|高湿|紧张|繁荣|低迷|稳定|健康|快速|平稳|高速)/.test(
              next,
            );
          rep = keepOriginal ? from : "继续";
        }
        // 「稳步达成/稳步推进」换成「一步步达成」搭配生硬；书面体保留「稳步」。
        if (
          from === "稳步" &&
          /^(?:达成|实现|推进|增长|提升|提高|发展|恢复|向好|前行|扩大|改善|增加|下降|减少|建设|落地)/.test(
            base.slice(end, end + 2),
          )
        ) {
          rep = style === "casual" ? "一步步" : from;
        }
        // 「沉淀经验」可换成「积累经验」，「沉淀最佳实践」宜用「总结」。
        if (from === "沉淀" && base.startsWith("最佳实践", end)) rep = "总结";
        // 「提升→拔高」在技术/说明文里是语体崩（拔高系统可用性），全体裁兜底到「提高」。
        if (from === "提升" && rep === "拔高") rep = "提高";
        // v0.9.41 替身降级（MEDIUM_DOWNGRADE）：「通过」后紧邻媒介/渠道名词时，
        // 「靠/借」崩坏（"靠短信通知"×）——但与 VERB_PHRASE_AFTER 的处置不同：
        // 那条是「跳过替换」（宁保留原词），本条**降级到「用」**（"用短信通知"√），
        // 保留去味收益。候选里没有「用」时不动（宁保留原选，不引入未验证的替身）。
        // 实证：操作说明语料 × 20 seed，"靠短信通知/靠邮件发送"稳定复现；
        // 判据必须紧邻（8 字窗口会把"通过各部门协作，用短信通知"误算）。
        if (
          (rep === "靠" || rep === "借") &&
          candidates.includes("用") &&
          MEDIUM_NOUN_AFTER.test(base.slice(end, end + 8))
        ) {
          rep = "用";
        }
        // v0.9.22 级联守卫（见 VOCAB_KEY_SET 注释）：替身本身是源词 → 会被下一轮
        // 词条循环再替一次（「实现→落地」后再「落地→真正做出来」）。作废该次替换。
        // v0.8.9 叠字守卫（右侧）：替换词尾字与右侧首字相同时将产生叠字——
        // 「彰显着」→「透着着」、「不仅是」→「不只是是」。
        // v0.9.22 补**左侧**：原守卫只查了右侧，漏了"替身首字撞左侧末字"。
        // 实测「从X的角度」模板先产出"从X看"，随后词条「审视→看看」再命中
        // → **"从治理与合规看看看"**。两侧都要查，缺一边就仍有三连字。
        // 作废时 rng 已消耗，不改变后续随机节奏。
        // ⚠️ 这里不能用 continue —— 循环末尾的 `idx = base.indexOf(from, end)` 是推进语句，
        // continue 会跳过它导致死循环。判定一律并入下面这一个 if。
        const nextCh = base.charAt(end);
        const prevCh = base.charAt(idx - 1);
        const cascade = wouldCascade(rep);
        const clashRight = nextCh !== "" && rep.endsWith(nextCh);
        const clashLeft = prevCh !== "" && rep.startsWith(prevCh);
        // v0.9.22 类别级：口语结果动词接抽象名词宾语 = 搭配不当（见 COLLOQUIAL_RESULT_VERBS）
        const clashAbstract =
          // 窗口必须与 ABSTRACT_OBJECT_RE 的 {0,12} 同宽再加一点余量（宾语词本身也要进得来）
          COLLOQUIAL_RESULT_VERBS.has(rep) && ABSTRACT_OBJECT_RE.test(base.slice(end, end + 14));
        // v0.9.24 类别级：替身**末字或倒数第二字**是助词，且右邻也是助词 = 助词连用。
        //
        // 「抱着」+「了」→「抱着了」；「就出现了」+「地」→「就出现了地」。
        //
        // 为什么 clashRight 拦不住：它查**单字碰撞**，「着」≠「了」⇒ 放行。
        // 与「不光仅」同型——各部分都没问题，合起来才成病（**第三类盲区**）。
        //
        // 全表实测 48 处，分三轮收敛：
        //   v1 只判「着尾+了」     → 48 → 41（漏 着+地/得/着）
        //   v2 「着尾+任一助词」   → 48 → 27（漏 了尾的动补短语）
        //   v3 +「了尾+地得着」    → 48 → 15（漏 源词自身残留助词的）
        //
        // ⚠️ 只看倒数第二字（不是全串扫助词）：替身中间带助词但句尾干净的
        //   情况很少见，全串扫会误伤「得到了成果」这类正常搭配。
        //
        // 注：源词自身以助词结尾的那 15 处（发挥着/取得了/展现出了…）
        // 由 `guardBlocks` 里的**类别规则**拦——只有那里能覆盖前缀链。
        const clashParticle =
          "了地得着".includes(nextCh) &&
          ("了地得着".includes(rep[rep.length - 1]) || "了地得着".includes(rep[rep.length - 2]));
        /**
         * v0.9.50 叠字守卫：替身与**紧随其后的原文**相同 ⇒ 换成重复两遍。
         *
         * 真实案例 C15 政策问答实测：「**生态环境**主管部门」→ 生态→环境 ⇒「**环境环境**主管部门」。
         * 这条比前面几条都便宜，因为它不需要语言知识：产出的前 n 字 == 紧邻原文的前 n 字，
         * 就是字面意义上的"写了两遍"，任何语体都不通。
         *
         * ⚠️ 只比**紧邻窗口**（rep 自身长度），不做全句搜重：
         * 远距离重复是作者自己的行文问题，不该由替换层背锅。
         */
        // 两侧都比较整段替身。单字检查发现不了「互利 + 共赢 → 互利互利」。
        const clashDuplicate = base.startsWith(rep, end) || base.endsWith(rep, idx);
        // v0.9.31：方向修饰语 + 行为动词 = 搭配不当（见 DIR_MODIFIER_VERB_CLASH_RE 注释）。
        // 只测 `替身 + 右邻 2 字`：够判定"正向"后面接的是不是行为动词。
        const clashDirVerb = DIR_MODIFIER_VERB_CLASH_RE.test(rep + base.slice(end, end + 2));
        // v0.9.46 正式语体守卫：口语替身在替换阶段就否掉（详见 FORMAL_FORBIDDEN_SUBSTITUTES）。
        // ⚠️ v0.9.49 起这条是**兜底**：正式体的候选池已在 pick 前预滤（见上方 formalPool），
        //    正常路径走不到这里；留着是防将来有人改预滤条件时静默失效。
        const clashFormalSub = formalSubstituteBlocked && FORMAL_FORBIDDEN_SUBSTITUTES.has(rep);
        // v0.9.49 词条级正式语体守卫：整池口语的词条（数据见 humanize-vocab.ts 的
        // INFORMAL_ONLY_KEYS）在正式体裁下不发起替换——治本替代身级逐条打补丁。
        // 位置刻意放在 pick **之后**：pick 消耗的 rng 必须照常发生，否则正式体裁下的
        // 随机序列与 v0.9.48 不同，全仓 seed 敏感断言整体漂移（与 clashFormalSub 同哲学）。
        const clashInformalEntry = formalSubstituteBlocked && INFORMAL_ONLY_KEYS.has(from);
        if (
          rep &&
          !cascade &&
          !clashRight &&
          !clashLeft &&
          !clashAbstract &&
          !clashParticle &&
          !clashDuplicate &&
          !clashDirVerb &&
          !clashFormalSub &&
          !clashInformalEntry
        )
          hits.push({ at: idx, rep });
      }
      idx = base.indexOf(from, end);
    }
    // 同一词条内各命中互不重叠，一次线性拼接完成全部替换
    if (hits.length) {
      let out = "";
      let cursor = 0;
      for (const { at, rep } of hits) {
        out += base.slice(cursor, at) + rep;
        cursor = at + from.length;
      }
      base = out + base.slice(cursor);
    }
  }
  return base;
}

/**
 * 「拉动」只接经济/需求类宾语（拉动经济、拉动消费、拉动内需）。
 * 「推动可持续发展」「推动技术进步」换成「拉动」是搭配病句
 * （2026-10-22 默认档实测「拉动可持续发展」12/40）。不在名单里的宾语回退到「推进」。
 */
const PULL_OBJECT_RE =
  /^(?:经济|消费|内需|需求|增长|就业|GDP|投资|出口|进口|市场|销售|营收|业绩|旅游|客流|销量)/;

/** 处理 "随着……的发展" 套话 */
export function replaceWithDevelopment(text: string, rng: () => number, intensity: number): string {
  // 2026-12-29：并列谓语「随着 X 的不断发展和普及，」以前只吃到「发展」，
  // 留下「X 不断发展，和普及，」。把并列的第二个谓语一起纳入改写范围。
  const COORD_PRED =
    "(?:[和与及、](?:发展|进步|普及|应用|到来|推进|变革|升级|推广|深化|完善|成熟|壮大|提高|提升|优化|转型))*";
  const re = new RegExp(`随着([\\s\\S]{0,18}?)(?:的)?发展${COORD_PRED}[，,]?`, "g");
  const timeTail = /(?:如今|现在|眼下|后来)[，,]?$/;
  /**
   * 2026-10-22 行为修正：原实现把整个「随着X的发展，」删成「如今/现在/空」，
   * 默认档 40 种子实测 **28 次**丢掉「随着人工智能技术的快速发展」这段实义内容，
   * 留下「AI 写作工具应运而生。」或「现在AI…」（还制造了中英间空格）。
   * 现在只剥「随着」和「的」、保留 X + 发展，改写成「X快速发展，」——
   * 套话外壳没了，内容与因果还在。
   */
  const rewrite = (m: string, offset: number, str: string): string => {
    const subject = m
      .replace(/^随着/, "")
      .replace(/[，,]\s*$/, "")
      .replace(
        /的(?=(?:快速|迅速|高速|持续|不断)?(?:发展|进步|普及|到来|推进|应用|变革|升级|推广|深化|完善|成熟|壮大|提高|提升|优化|转型))/,
        "",
      );
    const next = str.charAt(offset + m.length);
    if (/[。！？!?]/.test(next)) return subject;
    if (next === "" || next === "\n" || next === "\r") return subject;
    return subject + "，";
  };
  return text.replace(re, (m: string, _g: string, offset: number, str: string) => {
    // v0.9.31：这条套话的删除会**连坐后句的主语**——「随着人工智能技术的不断发展，其在…」
    // 里「其」的先行词正是"人工智能技术"，状语一删，「其」就无所指（实测 6/30 命中
    // 「现在其在各个领域的应用越来越广泛。」，scan-bugs v8.0「代词主语悬空」）。
    // 现在 X 会保留下来，代词仍有先行词；守卫保留是为了不改动已验证安全的旧路径。
    // rng() 照常消耗一次：守卫若少抽一次，后续所有随机步骤整体错位，
    // 等于用"改不改病句"顺手改了一遍全局随机序列——那是另一类不可控。
    if (/^(?:其|它|它们|该|此|这|那)/.test(str.slice(offset + m.length))) {
      rng();
      return m;
    }
    if (timeTail.test(str.slice(0, offset))) {
      rng(); // 原实现在这一分支抽一次；保持既有种子序列
      return rewrite(m, offset, str);
    }
    if (rng() >= intensity) return m;
    rng(); // 原实现在 pick 时抽一次；保持既有种子序列
    return rewrite(m, offset, str);
  });
}

/** 句首连接词替换 */
export function replaceOpener(
  sentence: string,
  rng: () => number,
  p: number,
  style: RewriteStyle = "casual",
): string {
  for (const [from, tos] of Object.entries(OPENERS)) {
    if (sentence.startsWith(from)) {
      if (!"，、。：；".includes(sentence.charAt(from.length))) continue;
      if (rng() < p) {
        const chosen = pick(rng, tos);
        if (style !== "casual" && /^(?:首先|其次|最后|第一|第二)$/.test(from)) return sentence;
        return chosen + sentence.slice(from.length);
      }
    }
  }
  return sentence;
}

/** 预编译：冗余动词前缀正则（热路径免循环内重复构造） */
const RELAX_REDUNDANT_RES = ["进行", "予以", "加以"].map(
  (pre) =>
    // 2026-12-24：「高效地进行任务规划」删掉「进行」会留下「高效地任务规划」，
    // 副词「地」后必须有动词。前置「地」时不拆。
    new RegExp(
      "(?<![正在未不没有地])" +
        pre +
        "(?![了到下])([\\u4e00-\\u9fa5]{2,3})(?![\\u4e00-\\u9fa5]{0,4}(?:实验|自查|检测|检查|评估|测试))",
      "g",
    ),
);

/**
 * 第十一轮（lieflat-less-ai-tone 规则 4「当……时」前置从句）：
 * 只删句首衬词「当」，保留「……时，」里的时间关系——同行规则建议同时删「当」和「时」，
 * 但中文里「X时，Y」本身自然且不丢时点；保守版只去掉最明显的翻译腔配对壳。
 * 排除「每当/正当/当时/当今/当然/当作/当成」等词内「当」，以及「当……的时候」。
 */
const WHEN_FRAME_RE =
  /(?<![正每凡任充相上恰便只当担承应视权属勾典])当(?![今时年然真作成心铺量地家班值众道红季期即口权儿世庭午先选政中天日晚月周早晨])([^，。！？；\n]{2,24}?)时(?=$|[，,])/g;

export function stripWhenFrame(text: string): string {
  return text.replace(WHEN_FRAME_RE, "$1时");
}

/**
 * 2026-12-24（102 篇草稿 `zh_paper_03_luna`）：长稿切句后可能留下「可是。其伦理争议…」，
 * 孤立的转折/因果连词不能独立成句；接回逗号。只处理后接正文的窄形态，
 * 不动引语里的「可是。」。
 */
/**
 * 2026-12-24（humanize-zh SFT 学术摘要 row 4）：科研语料的“方法/结果”句常被切成
 * 「…奶牛。随机分为三组。」「…趋势。在产后14天达到峰值。」「…表达。提示…」。
 * 这些句首是光杆谓语/时间状语，不能独立成句。只在研究/试验语料里并回前句，
 * 避免把正常议论文的短句也合并。
 */
export function mergeResearchFragments(text: string): string {
  // 「其中」不能起句；科研结果里「…呈现多样性。其中闪烁噪声…」必须并回。
  const merged = text.replace(/([。！？])\s*其中(?![，,])/g, "，其中");
  return merged.replace(
    /。((?:提示|其中(?!，)|在[^，。]{0,12}(?:达到|呈现|显示|出现|保持|升高|降低)|正逐渐|正逐步|已逐步|最终|随机|分别|共同|进而|从而|以期|以便)[^。！？]{0,40})。/g,
    "，$1。",
  );
}

/**
 * 2026-12-24（humanize-zh 农林经济管理摘要）：政策/报告体里的并列谓语链
 * 「…借鉴这一经验。坚持城乡一体化发展，夯实物质基础。强化农民主体地位…」
 * 被逐项切成短句后，主语只在第一句，后面全是光杆谓语。只在政策词密度足够高的
 * 文本里，把「坚持/夯实/强化/着力/重点/…」开头的短句并回前句。
 */
const FORMAL_PARALLEL_VERBS =
  "坚持|夯实|强化|着力|重点|创新|选准|扎实|加快|完善|提升|推动|落实|健全|构建|打造|统筹|加强|优化|深化|扩大|促进|保障|维护|推进|实施|建立|形成";
export function mergeFormalParallelFragments(text: string): string {
  const re = new RegExp(`。((?:${FORMAL_PARALLEL_VERBS})[^。！？]{4,40})。`, "g");
  let out = text;
  // 并列链可能有三四段，单次 replace 只能并一段；循环到不再变化。
  for (let i = 0; i < 8; i++) {
    const next = out.replace(re, "，$1。");
    if (next === out) break;
    out = next;
  }
  return out;
}

export function repairOrphanConjunctions(text: string): string {
  // 2026-12-24（humanize-zh SFT 语料 row 57）：「…积极作用。及其在构建…」
  // 「及其」不能起句，句号切开后必须并回前句；用「以及其」保持“及其”的原义。
  const merged = text.replace(/([。！？])\s*及其/g, "，以及其");
  return merged.replace(
    /(可是|但是|然而|不过|所以|因此|而且|并且|同时|此外|另外)。(?=[^”"」』\s])/g,
    "$1，",
  );
}

/**
 * 2026-12-20 第四轮竞品横比（human-writing check_prose 名词化项）：
 * 只收「报告/摘要里高频且改写后语义等价」的固定名词化结构：
 *   - 实现稳健增长 → 保持稳健增长（把空壳动词「实现」还原为实义动词）
 *   - 进行联合优化 → 联合优化（去掉冗余「进行」）
 * 第十一轮（shuorenhua hard_metrics 名词化层）：再补「起到……作用」「具有……意义/价值」
 * 「实现……双提升」三类高频报告体；只在句读处收口，避免把「具有重要意义的文件」这种
 * 定语从句改坏。
 * 不做「实现+任意名词」泛化，避免改到「实现营收」这类正确搭配。
 */
const DE_NOMINALIZE_RULES: [RegExp, string][] = [
  [/(实现)(稳健|较快|平稳|快速|持续|健康|良性)(增长|发展)/g, "保持$2$3"],
  [/进行(联合|协同)(优化|训练|建模|分析|研究|评估|开发|攻关)/g, "$1$2"],
  [/起到了([^，。；！？\n]{0,12}?)(的?)作用/g, "起了$1$2作用"],
  [/起到([^，。；！？\n]{0,12}?)(的?)作用/g, "起$1$2作用"],
  [/具有(重要|重大)的?([^，。；！？\n]{0,8}?)意义(?=[，。；！？\n]|$)/g, "$2意义重大"],
  [/具有深远的?([^，。；！？\n]{0,8}?)意义(?=[，。；！？\n]|$)/g, "$1意义深远"],
  [
    /具有重要的?(?![^，。；！？\n]*意义)([^，。；！？\n]{0,8}?)价值(?=[，。；！？\n]|$)/g,
    "$1价值很高",
  ],
  [/(?:实现了|实现)([^，。；！？\n]{2,12}?)的?双提升/g, "$1都提升了"],
  // 2026-12-21 第二十五轮：同类检测器 human-writing 把「实现了研发效率的显著提升」
  // 判为名词化；还原成「显著提升了研发效率」（程度词 + 动词 + 了 + 宾语）。
  [
    /(?:实现了|实现)([^，。；！？\n]{2,12}?)的(显著|明显|大幅|有效|持续)(提升|提高|改善|优化|增长|降低|减少)/g,
    "$2$3了$1",
  ],
];

/**
 * 2026-12-20 第二轮竞品对照优化：`进行 + 双音节对象 + 双音节动词` 的动宾倒装。
 *
 * 实证：竞品 Humanizer-zh `ongoing_planned` 用例的本地输出
 *   「并计划在周五进行配置调整」在 0.6/0.9 档要么原样残留，要么被
 *   relaxRedundantVerb 单删「进行」成「周五配置调整」（名词短语当谓语，读着缺动词）。
 * 这里按固定安全搭配改成直接动宾「调整配置」。
 *
 * 保守边界：只收有限的具体对象词 × 动作词组合；后缀后紧跟并列动作
 * （升级改造/测试评估/调整优化…）时整组不动，避免切出「升级系统改造」。
 */
const VERB_OBJECT_PREFIX =
  "配置治理|数据治理|权限治理|流程治理|配置|参数|权限|结构|布局|流程|策略|字段|接口|数据|代码|日志|缓存|账号|订单|库存|预算|排班|设备|系统|功能|性能";
const VERB_OBJECT_ACTION =
  "调整|优化|测试|备份|检查|设置|升级|改造|排查|评估|维护|部署|清理|修复|更新|处理";
const VERB_OBJECT_RULE = new RegExp(
  `进行(${VERB_OBJECT_PREFIX})的?(${VERB_OBJECT_ACTION})(?!(?:改造|优化|调整|测试|评估|检查|保养|整治|升级|更新|部署|维护|处理))`,
  "g",
);

export function denominalize(text: string): string {
  let out = text;
  for (const [re, to] of DE_NOMINALIZE_RULES) out = out.replace(re, to);
  return out.replace(VERB_OBJECT_RULE, "$2$1");
}

export function relaxRedundantVerb(text: string, rng: () => number, p: number): string {
  for (const re of RELAX_REDUNDANT_RES) {
    text = text.replace(re, (match, verb: string, at: number, full: string) => {
      if (rng() >= p) return match;
      // 「对文件进行核对」若不能整组调整，单删「进行」会留下「对文件核对」。
      if (
        match.startsWith("进行") &&
        /[对就][^，。；！？\n]{0,30}$/.test(full.slice(Math.max(0, at - 29), at))
      )
        return match;
      return verb;
    });
  }
  return text;
}

/**
 * 被动软化白名单：AI 稿爱堆无施事被动（被广泛使用于 / 受到广泛关注 / 被认为是），
 * 人写稿通常把施事补出来或干脆说主动。
 *
 * 只做**固定搭配整块替换**，不做切词式泛化：非白名单的"得到提高""受到启发"一律不碰，
 * 按"被+V于X"通用捕获重排会把主语边界切错（历史版本实测切出"人工智能技在…中，术…"）。
 */
const PASSIVE_REWRITES: { re: RegExp; variants: string[]; formal: string[] }[] = [
  {
    re: new RegExp("被广泛使用于([^\\n，。！？；]{2,20})", "g"),
    variants: ["在$1用得很广", "在$1到处都在用"],
    formal: ["广泛应用于$1"],
  },
  {
    re: /受到广泛关注/g,
    variants: ["大家都很关注", "被不少人盯着看", "挺受看重"],
    formal: ["广受关注", "备受关注"],
  },
  {
    re: /得到广泛认可/g,
    variants: ["大家都很认可", "口碑不错", "普遍叫好"],
    formal: ["广受认可", "获得普遍认可"],
  },
  // 必须保留系词"是"；且替身要能直接接在原主语后面——"大家普遍觉得是"会留下
  // "这大家普遍觉得是行业趋势"这种悬空话题，"公认是/大家都说是"才读得通。
  {
    re: /被认为是/g,
    variants: ["公认是", "大家都说是"],
    formal: ["公认是", "通常被认为是"],
  },
  // "大家管它叫"要不得：原句式是「主语 + 被称之为 + 宾」，换完变"它大家管它叫里程碑"，
  // 主语与"管它"重复。只有能直接跟在主语后的谓语性说法才安全。
  {
    re: /被称之为/g,
    variants: ["人称", "俗称"],
    formal: ["被称为", "人称"],
  },
];

export function softenPassive(text: string, rng: () => number, p: number, formal = false): string {
  for (const { re, variants, formal: formalVariants } of PASSIVE_REWRITES) {
    const pool = formal ? formalVariants : variants;
    text = text.replace(re, (...args: unknown[]) => {
      const matched = args[0] as string;
      if (rng() >= p) return matched;
      const g1 = args[1];
      return pick(rng, pool).replace(/\$1/g, typeof g1 === "string" ? g1 : "");
    });
  }
  return text;
}

/** 强化副词+动词搭配修残 */
// 2026-12-24 全量复评：`大幅/不断` 是程度与连续性标记，不属于「语气强度副词」。
// 旧表把它俩按概率拆掉，产出「显著提升→提升」「不断优化迭代→优化迭代」，
// 判官按保真记 fail（B-25/swaylq sample_social）。只保留纯语气类。
const INTENSIFIER_ADV = ["非常", "特别", "极为", "格外", "十分", "高度"];
const INTENSIFIER_VERB = ["提高", "提升", "增强", "加强", "降低", "减少", "优化"];
/** 预编译：强化副词+动词搭配正则（热路径免 join 重组） */
const INTENSIFIER_RE = new RegExp(
  "(" + INTENSIFIER_ADV.join("|") + ")(" + INTENSIFIER_VERB.join("|") + ")(?!了)",
  "g",
);

export function relaxIntensifierVerb(text: string, rng: () => number, p: number): string {
  const re = INTENSIFIER_RE;
  return text.replace(re, (_m, _adv: string, verb: string) => (rng() < p ? verb : _m));
}

/**
 * v0.9.33：目的/未然从句里的完成态动词**不许补「了」**。
 *
 * 实测：政务短章 30 次运行命中 16 次「以保证其在健康有序的轨道上踏实推进了。」
 * ——「以确保/为了/需要/应当」引导的从句，动作**尚未发生**，补上「了」就把它标成
 * 已完成，是时态错误（不是语感问题，是语法错误）。
 *
 * 守卫与探针（`scan-bugs` v8.0「未然从句补了」）**共用这一条正则**：
 *   守卫侧测 `从句头…动词 + 句末标点`，探针侧测整段输出——同一形态、同一条判据。
 * ⚠️ 不含「使得」：「这使得效率提升了。」是**合法**完成态，人写也这么说。
 */
export const PURPOSE_LE_RE =
  /(?:\u4ee5\u786e\u4fdd|\u4ee5\u4fdd\u8bc1|\u4e3a\u4e86|\u4ee5\u4fbf|\u65e8\u5728|\u529b\u6c42|\u4ee5\u671f|\u624d\u80fd|\u9700\u8981|\u5e94\u5f53|\u5e94\u8be5|\u5fc5\u9808|\u6709\u5f85|\u5373\u5c06|\u5c06\u8981)[^\u3002\uff01\uff1f\n]{2,40}\u4e86[\u3002\uff01\uff1f]/;

/**
 * v0.9.50：规范性/祈使性子句里的完成态动词**不许补「了」**。
 *
 * 与 PURPOSE_LE_RE 同机制、另一类形态：那条守的是"动作尚未发生"，这条守的是
 * "子句所述动作是**规定**，不是已发生的事实"。
 *
 * 实测（scripts/realcase C11 行政通知，本次扩语料抓到）：
 *   「请结合实际认真贯彻落实。」→「请结合实际认真贯彻落实**了**。」
 * 一纸尚未执行的规定，被改写成一件已完成的事。
 *
 * 为什么**不**按体裁一刀切（这是一个 v0.9.50 试过又放弃的方案）：
 *   正式体裁里也有完全正常的完成态——论文「本文提出该方法并验证了其效果」里的
 *   「了」正是人写的样子；按 genre 关掉会把这一类时态一并砍掉。
 *   ⇒ 与项目一贯口径一致：**判形态，不判体裁**（同界线：坏替身还原被体裁门控
 *     这个坑已经踩过一次，见 anti-fingerprint.ts 的 fixBrokenCollocations 注释）。
 */
export const NORMATIVE_LE_RE =
  /(?:\u8bf7|\u5e94\u5f53|\u4e0d\u5f97|\u4e25\u7981|\u7981\u6b62|\u987b|\u5e94|\u6309\u7167|\u4f9d\u636e|\u53c2\u7167|\u9002\u7528\u4e8e|\u81ea[^\u3002\uff01\uff1f\n]{0,12}\u8d77|\u7b2c[\u4e00\u4e8c\u4e09\u56db\u4e94\u516d\u4e03\u516b\u4e5d\u5341\u767e\u5343]+\u6761)[^\u3002\uff01\uff1f\n]{2,40}\u4e86[\u3002\uff01\uff1f]/;

/** 预编译：补"了"口语化正则（依赖导入的 LE_VERBS） */
const LE_RE = new RegExp(
  "(?<!\u7684[\\u4e00-\\u9fa5]{0,3})(?<!\u4e86[\\u4e00-\\u9fa5]{0,3})(?<![\u4e0e\u548c])(?<!\u80fd\u529b)(?<!\u5b66\u5386)(?<!\u6c34\u5e73)(" +
    LE_VERBS.join("|") +
    ")([\u3002\uff01\uff1f!?])",
  "g",
);

export function relaxLe(text: string, rng: () => number, p: number): string {
  const re = LE_RE;
  return text.replace(re, (m: string, verb: string, end: string, offset: number, str: string) => {
    // v0.9.33：从句头到动词之间若出现过目的/未然引导词，这一句整体不补「了」。
    // 测的形态是"补了之后"的样子（clause + verb + 了 + end）——PURPOSE_LE_RE 要的正是
    // "引导词…了。"这个完整形态，少了「了」永远匹配不上（第一版就这么漏的，一条不减）。
    const clauseStart = Math.max(
      str.lastIndexOf("\u3002", offset),
      str.lastIndexOf("\uff01", offset),
      str.lastIndexOf("\uff1f", offset),
      str.lastIndexOf("\n", offset),
      -1,
    );
    const candidateClause = str.slice(clauseStart + 1, offset) + verb + "\u4e86" + end;
    const beforeClause = str.slice(clauseStart + 1, offset);
    // 2026-12-24 全量草稿：计划/目标/预计/仍需等未完成语境不补「了」
    //（「确保目标顺利达成」「预计12月5日前修复」「仍需进一步突破」被误写成完成态）。
    if (
      /(?:预计|计划|目标|力争|争取|确保|将于|年底前|之前|日前|截至|下一步|仍需|尚需|有待|亟待)/.test(
        beforeClause,
      )
    )
      return m;
    if (
      // 2026-12-21 第二十八轮场景样本：「本次提交是一次升级。」「交付效率可得到 3-5 倍提升。」
      // 句末的「升级/提升」是名词或数量补语，补「了」会变成「是一次升级了」「倍提升了」。
      /(?:是|成为|作为)(?:一次|一种|一个|一场|一段|一套|一项|一批)?$/.test(beforeClause.trim()) ||
      /(?:\d+(?:\.\d+)?(?:\s*[-~—到至]\s*\d+(?:\.\d+)?)?\s*(?:倍|%|％|成|个百分点)|翻倍)$/.test(
        beforeClause.trim(),
      ) ||
      // 「质量没有增加」「尚未明显提高」中的谓语不表示已完成。只看最近分句。
      /(?:没有|并未|尚未|未能|未曾|从未|还没|未|没)(?:再|能|继续|进一步|明显|显著|大幅|有效|完全|得到|有所){0,2}$/.test(
        str.slice(Math.max(clauseStart + 1, offset - 16), offset),
      ) ||
      // 第三十一轮：「实现数字化升级。」「实现效率提升。」里的「升级/提升」是
      // 「实现」的宾语中心语，补「了」会变成「实现数字化升级了」这类时态错位。
      (/^(?:升级|提升|增长|发展|转型|改造|优化|突破|跨越)$/.test(verb) &&
        /(?:实现|完成|达成|达到)[^。！？!?\n]{0,12}$/.test(beforeClause.trim())) ||
      // 2026-12-20（竞品测试集）：让步/否定（「不代表/不等于/并不意味着…」）后接
      // 「已经完成」时不再补「了」——「审阅完成不代表迁移已经完成。」不能被改成
      // 「……已经完成了。」。只拦否定/让步标记后的完成态，不碰 O2/O3 论说文
      // 里正常的「已经…了」补完成态路径（否则 12 样本回归 O2/O3 会退化）。
      /(?:不代表|不等于|并不意味着|并不|并非|不是|不算)[^。！？!?\n]{0,20}(?:已经|已|曾|曾经|刚刚)$/.test(
        str.slice(Math.max(clauseStart + 1, offset - 28), offset),
      ) ||
      PURPOSE_LE_RE.test(candidateClause) ||
      // v0.9.50 规范性子句：与上面同一机制，只多一类引导形态（见 NORMATIVE_LE_RE 注释）
      NORMATIVE_LE_RE.test(candidateClause)
    ) {
      rng(); // 守卫命中也抽一次：少抽会让后续随机序列整体错位（同 replaceWithDevelopment 的做法）
      return m;
    }
    return rng() < p ? verb + "\u4e86" + end : m;
  });
}

/** 结构级去味：句/段首过渡词直接删除 */
export function dropLeadingConnectives(text: string, rng: () => number, intensity: number): string {
  if (intensity <= DROP_CONNECTIVE_INTENSITY_THRESHOLD) return text;
  const re =
    /([。！？!?\n])(\s*)(然而|因此|此外|与此同时|同时|另外|而且|更重要的是|综上所述|总而言之|总的说来|总的来说)(，|、)?(?!\s*[或及和与])/g;
  // 2026-12-20 多档压测：「。与此同时或稍后，埃及…」的「与此同时」与「或稍后」构成
  // 复合时间状语，旧版会把连接词单独删掉，只剩「。或稍后」残句。
  // 只拦连接词后接并列连词（或/及/和/与）的形态，其余保持原行为与随机序列。
  return text.replace(re, (m, end: string, ws: string) =>
    rng() < 0.35 * (intensity - DROP_CONNECTIVE_INTENSITY_THRESHOLD) ? end + ws : m,
  );
}

/**
 * 模板规则。written 供 plain 和 academic 使用，null 表示保留原文，缺省表示共用候选。
 *
 * 原因：原先每次调用都重建规则数组和其中的正则。
 * 与 `shuffle/primitives.ts` 的同款先例一致——表是常量，编译一次即可。
 * 安全性：全部带 `g` 标志、只用于 `String.replace`（replace 会先重置 lastIndex），
 * 共享实例无状态残留，行为与现场构造逐字等价。
 */
const TEMPLATE_RULES: { re: RegExp; tos: string[]; written?: string | null }[] = [
  {
    re: /以([\u4e00-\u9fa5A-Za-z0-9]{1,12}?)为抓手/g,
    tos: ["拿$1当发力点", "靠$1发力", "用$1当突破口"],
    written: "从$1入手",
  },
  {
    re: /在([\u4e00-\u9fa5A-Za-z0-9]{1,12}?)的(背景|大环境)下/g,
    tos: ["借着$1的风", "在$1当口", "赶上$1这波"],
    written: "在$1$2下",
  },
  {
    re: /为([\u4e00-\u9fa5A-Za-z0-9]{1,12}?)注入(?:了|了一)?(?:新|强劲|强大|新的)?(动能|活力|动力|血液)/g,
    // v0.9 专家修复 P6：原正则缺「了/强劲」可选组，「为经济增长注入了强劲动力」
    // 整句漏匹配（专家实测 0.9 档原样存活）
    tos: ["给$1添了把劲", "让$1更有劲", "给$1加了把火", "带动了$1"],
    written: null,
  },
  {
    re: /为([\u4e00-\u9fa5A-Za-z0-9]{1,12}?)提供了(有力|坚实|重要)?(支撑|保障)/g,
    tos: ["给$1撑了腰", "为$1兜了底"],
    written: null,
  },
  {
    re: /成为([\u4e00-\u9fa5A-Za-z0-9]{1,12}?)的重要组成部分/g,
    tos: ["成了$1里重要的一块", "变$1里少不了的部分"],
    written: "成为$1的重要部分",
  },
  {
    re: /以([^，,。；;：:！？!?\n]{1,12}?)为契机/g,
    tos: ["借着$1的机会", "趁$1"],
    written: "借$1的机会",
  },
  // 保留作用的性质与程度，例如「发挥着抑制作用」不能写成「很重要」。
  { re: /发挥着([^，,。；;：:！？!?\n]{1,12}?)作用/g, tos: ["起着$1作用"] },
  {
    re: /为([^，,。；;：:！？!?\n]{1,10}?)奠定了(坚实|良好|重要)?基础/g,
    tos: ["给$1打了底", "为$1铺了路", "给$1垫了基"],
    written: "为$1打下了$2基础",
  },
  {
    re: /在([^，,。；;：:！？!?\n]{1,12}?)方面取得(了)?(显著|明显|良好|阶段性)?成效/g,
    tos: ["在$1上见到了真章", "在$1上干出了名堂"],
    written: null,
  },
  {
    re: /以([^，,。；;：:！？!?\n]{1,10}?)为(引领|统领|指导|核心)/g,
    tos: ["由$1带着", "拿$1当头", "以$1为主心骨"],
    written: null,
  },
  {
    // v0.9.22：末尾补一段可选的"看类动词"。原正则只吃到"...的角度"，后面的动词
    // （审视/观察/考量/分析）会被留在原地 → 实测「从治理与合规的角度审视」
    // → 模板产出"从治理与合规看" + 残留"审视" = **"从治理与合规看审视"**。
    // 这些动词正是"从X的角度"这个套话的谓语，套话要整块替换，不能只换半截。
    re: /(?:从|站在)([^，,。；;：:！？!?\n]{1,10}?)的(?:角度|视角)(?:来看|出发|讲)?(?:审视|观察|考量|分析|考察)?/g,
    tos: ["搁$1看", "站$1这边看", "从$1看"],
    written: "从$1看",
  },
  {
    re: /不仅([^，,。；;：:！？!?\n]{1,16}?)，而且([^，,。；;：:！？!?\n]{1,16}?)(?=[。，；;])/g,
    tos: ["$1，也$2", "$1，还$2", "不但$1，还$2"],
  },
  {
    re: /不但([^，,。；;：:！？!?\n]{1,16}?)，而且([^，,。；;：:！？!?\n]{1,16}?)(?=[。，；;])/g,
    tos: ["$1，也$2", "$1，还$2", "不但$1，还$2"],
  },
  {
    re: /一方面([^，,。；;：:！？!?\n]{1,16}?)，另一方面([^，,。；;：:！？!?\n]{1,16}?)(?=[。，；;])/g,
    tos: ["先说$1，再说$2", "一头$1，另一头$2"],
    written: null,
  },
  {
    re: /既要([^，。；\n]{1,16}?)，也要([^，。；\n]{1,16}?)(?=[。，；;])/g,
    tos: ["要$1，也要$2", "既要$1，也要$2"],
  },
  {
    re: /既要([^，。；\n]{1,16}?)，又要([^，。；\n]{1,16}?)(?=[。，；;])/g,
    tos: ["要$1，也要$2", "既要$1，也要$2"],
  },
  { re: /只要([^，。；\n]{1,16}?)，就([^，。；\n]{1,16}?)(?=[。，；;])/g, tos: ["只要$1，便$2"] },
  {
    re: /无论([^，。；\n]{1,16}?)，都([^，。；\n]{1,16}?)(?=[。，；;])/g,
    tos: ["不管$1，都$2", "不论$1，都$2"],
  },
  { re: /不管([^，。；\n]{1,16}?)，都([^，。；\n]{1,16}?)(?=[。，；;])/g, tos: ["不论$1，都$2"] },
  {
    re: /并非([^，。；\n]{1,16}?)，而是([^，。；\n]{1,16}?)(?=[。，；;])/g,
    // 保留转折和否定的强度，避免「压根」等额外判断。
    tos: ["不是$1，而是$2"],
  },
  {
    re: /与其(?!说)([^，。；\n]{1,16}?)，不如([^，。；\n]{1,16}?)(?=[。，；;])/g,
    tos: ["与其$1，还不如$2"],
  },
  {
    re: /这说明([^，。；\n]{1,20}?)(?=[。，；;])/g,
    tos: ["这其实意味着$1", "说白了就是$1"],
    written: "这表明$1",
  },
  {
    re: /由此(?:可见|可以看出)([^，。；\n]{1,20}?)(?=[。，；;])/g,
    tos: ["这么看$1", "照这么说$1"],
    written: "由此可见$1",
  },
  {
    re: /可以看出([^，。；\n]{1,20}?)(?=[。，；;])/g,
    tos: ["能瞅出$1", "看得出$1"],
    written: null,
  },
  {
    re: /通过([^，,。；;：:！？!?\n]{1,8}?)(可以)?看出/g,
    tos: ["从$1能看出", "拿$1说，能看出"],
    written: null,
  },
  // 不删「关于…的研究表明」等归因。研究结论不能变成作者的断言。
  { re: /充分发(挥了|挥)/g, tos: ["用足了", "用足"], written: null },
];

/**
 * 2026-12-21 第六轮（竞品源码对比后）：翻案句收尾。
 *
 * 旧实现把「不是 A，而是 B」倒装成「是 B，而非 A」，词面换了、骨架没变，
 * 实际测试里还会产出「是愤怒，而非害怕」这种仍然模板腔的句子。现改为
 * 直接正面陈述 B、删掉假对比 A；具体守卫与语法规则见 `pivot-collapse.ts`。
 * 调用方只在非正式、非叙事/对话的论说类稿件里启用（见 humanizeSingle），
 * 避免改动法律/公文/小说里对否定关系的刻意强调。
 */
export function reframePivotClauses(text: string): string {
  return collapsePivotClauses(text);
}

/**
 * 2026-12-20 竞品对照优化：删除**独立成句的空泛赞美**。
 *
 * 竞品 Humanizer-zh 的 31 个检查点把「充分彰显了团队的创新精神」这类无信息增量的
 * 升华句列为典型 AI 痕迹；本地词表把「彰显」列入正式体冻结（避免「显出/透着」造成
 * 搭配病句），结果整句原样残留。这里不换词，只在**句级**删掉整句空泛评价：
 *   「这次更新充分彰显了团队的创新精神。它新增导出、搜索和批量重命名。」
 * → 「它新增导出、搜索和批量重命名。」
 *
 * 保守边界（宁可不删）：
 *  · 只认指示代词主语（这次/此次/本次/该/此/这一/这些/上述）+ 评价动词 + 抽象对象；
 *  · 句长 ≤48 字，且不含数字/拉丁字母（避免带走事实、版本号、产品名）；
 *  · 含否定/存疑/归因词（未必/不一定/是否/不能/并非/所谓/没有/尚未）不动；
 *  · 删除后整行不足 4 个实义字符（即独立成段/唯一一句）不动，防止清空段落。
 * 调用方另加体裁/强度门控（见 humanizeSingle 的 cliche 收尾层）。
 */
const PRAISE_OBJECT =
  "创新精神|奋斗精神|团队精神|工匠精神|企业精神|精神风貌|时代风采|责任担当|使命担当|初心使命|初心|使命|追求|情怀|决心|担当|作为";

/**
 * 删升华句前先补先行词： 「这次更新充分彰显了…。它新增…」若直接删前半句，
 * 「它」就失去指代（Humanizer-zh fixture `three_features` 判官指出）。
 * 只处理「指示主语 + 升华 + 句号 + 它/他/她 + 具体动作」这一种紧邻结构。
 */
const PRAISE_THEN_PRONOUN = new RegExp(
  `((?:这次|此次|本次|该|此|这一|这些|上述)[^，,。！？!?\\n]{1,16}?)(?:充分|生动|有力|集中|全面|深刻|极大(?:地)?)?(?:彰显|体现|展现|展示)了[^，,。！？!?\\n]{1,24}?(?:${PRAISE_OBJECT})[。！？!?]\\s*(?:它|他|她)(?=[^。！？!?\\n]{0,24}(?:新增|推出|上线|支持|提供|采用|完成|实现|发布))`,
  "g",
);

const VACUOUS_PRAISE_RE = new RegExp(
  `^(?:这次|此次|本次|该|此|这一|这些|上述)[^，,。！？!?\\n]{1,16}?(?:充分|生动|有力|集中|全面|深刻|极大(?:地)?)?(?:彰显|体现|展现|展示)了[^，,。！？!?\\n]{1,24}?(?:${PRAISE_OBJECT})[。！？!?]?$`,
);

export function stripVacuousPraiseSentences(text: string): string {
  const withAntecedent = text.replace(PRAISE_THEN_PRONOUN, (m, subject: string) => {
    if (/[\d０-９A-Za-z]/.test(m)) return m;
    if (/(?:未必|不一定|是否|不能|并非|所谓|否认|质疑|没有|尚未)/.test(m)) return m;
    return subject;
  });
  return withAntecedent.replace(
    /[^\n。！？!?]+[。！？!?]?/g,
    (sentence, offset: number, whole: string) => {
      const trimmed = sentence.trim();
      if (!trimmed || trimmed.replace(/\s/g, "").length > 48) return sentence;
      if (!VACUOUS_PRAISE_RE.test(trimmed)) return sentence;
      if (/[\d０-９A-Za-z]/.test(trimmed)) return sentence;
      if (/(?:未必|不一定|是否|不能|并非|所谓|否认|质疑|没有|尚未)/.test(trimmed)) return sentence;
      const lineStart = whole.lastIndexOf("\n", offset) + 1;
      const nextNl = whole.indexOf("\n", offset);
      const lineEnd = nextNl === -1 ? whole.length : nextNl;
      const rest = whole.slice(lineStart, offset) + whole.slice(offset + sentence.length, lineEnd);
      if (rest.replace(/[\s，,。！？!?；;：:、]/g, "").length < 4) return sentence;
      return "";
    },
  );
}

/** 处理带"……"通配的套话模板 */
export function replaceTemplates(
  text: string,
  rng: () => number,
  intensity: number,
  style: RewriteStyle = "casual",
): string {
  let result = text;
  for (const { re, tos, written } of TEMPLATE_RULES) {
    // 保留每次命中的随机数消耗，切换书面模板不会错开后续词表的种子。
    result = result.replace(re, (...args) => {
      if (rng() >= intensity) return args[0] as string;
      const groups = args.slice(1, args.length - 2);
      let out = pick(rng, tos);
      if (style !== "casual" && written !== undefined) {
        if (written === null) return args[0] as string;
        out = written;
      }

      for (let i = 0; i < groups.length; i++) {
        out = out.split("$" + (i + 1)).join(groups[i] ?? "");
      }
      // 模板自带副词（「，还$2」/「，也$2」）撞上 $2 本就以同一副词开头
      // （原文「而且还能够…」/「而且也很…」）→「，还还能够」/「，也也很」。
      // 2026-12-13 真实能力实测：4 句样本 × 200 seed，105/200 产出叠副词。
      // 只折叠模板在逗号后新造的这一处，不动原文其它位置；「还钱」类
      // 动词义也安全（「，还」+「还钱」折叠回「，还钱」，语义不变）。
      return out.replace(/，(还|也)\1/g, "，$1");
    });
  }
  return result;
}

/**
 * 词表命中计数：统计文本里出现的所有 VOCAB 词表词的总次数。
 * 只在开 trace 时调用（全表扫描有成本），用来给出「本步替换了几处」的真实数字。
 */
export function countVocabTokens(text: string): number {
  let n = 0;
  for (const k of VOCAB_KEY_SET) {
    let i = text.indexOf(k);
    while (i !== -1) {
      n++;
      i = text.indexOf(k, i + k.length);
    }
  }
  return n;
}
