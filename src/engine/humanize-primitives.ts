/**
 * 趣AI味 · 共享引擎原语：mulberry32 可复现随机源、句长统计、劈句点查找。
 * 核心替换 / 机械扰动 / 评分三方共用，全部纯函数、零副作用。
 */
import { fragmentCanStand } from "./humanize-vocab";
import { splitSentences } from "./humanize-text";
import type { BoundaryLedger } from "./sentence-boundary";

/* ----------------------------- 共享引擎原语 ----------------------------- */
// 由 humanize.ts（核心替换）、humanize-metrics.ts（评分/指纹）、humanize-shuffle.ts（机械扰动）
// 三方共用，故下沉到此层，避免模块间循环依赖。全部纯函数、零副作用。

/** 文风预设：控制表达增强特征的开关门控 */
export type RewriteStyle = "casual" | "plain" | "academic";

/** 去味参数：核心替换、机械扰动与评分共用 */
export interface HumanizeOptions {
  /** 去味强度 0~1，越大改得越狠（默认 0.6） */
  intensity?: number;
  /** 随机种子，固定后结果可复现 */
  seed?: number;
  /** 表达增强模式：开启后激活额外对抗特征（方言、插入语、句式片段、主观意见、标点不规整等），
   *  针对 AI 文本检测器（本地/知网等）的统计特征做定向干扰。强度 ≥0.5 时自动启用。 */
  enhancementMode?: boolean;
  /** 文风预设：casual=自然口语（表达特征全开）/ plain=平实书面（禁方言/网络梗，保留结构操作）
   *  / academic=学术体（禁方言/网络梗/主观意见，保留结构操作）。 */
  style?: RewriteStyle;
  /**
   * v0.9.82 受限句序重排（默认关）。开启后在结构层（强度 ≥0.55、论说/公文/学术体裁）
   * 末尾对守卫全过的相邻句做**至多一次交换**：产出是原句排列，句多重集逐字不变，
   * "不新增事实"在构造上成立。守卫与翻车模式见 structural-shuffle.ts 头注释。
   * 叙事/人写体裁不受此开关影响（保留作者结构是既有裁决）。
   */
  structural?: boolean;
  /** 严格保真兜底：关闭自问自答等新增表达，只做换词、删套话和受限结构操作。 */
  conservative?: boolean;
  /**
   * 句子边界策略：
   * - legacy（默认）：保持原有切句、并句、结构重切与标点清理行为；
   * - preserve：不新增或删除有效句末边界，只做不改变句界的词汇/套话/搭配修改。
   *
   * preserve 会同时跳过表达增强、结构重排、长短句合并、语气整句删除和
   * 省略号转句号等路径；不是只禁用某一个「切长句」开关。
   */
  sentenceBoundary?: "legacy" | "preserve";
  /**
   * v0.9.85：受限句序重排的生效回报（只读回调，不改变产出）。
   *
   * 只在 `structural: true` 且确实走完结构层时调用一次，参数表示
   * 「本轮是否真的发生了相邻句交换」。守卫全过才为 true；没有可换对
   * （回指/序列/引语/数字/首句/短句任一否决）时为 false。
   * 供 CLI `--report` 的 `structuralApplied` 字段使用，解决「开了开关却看不出变化」
   * 无法自查的问题。不传 = 零开销，且不影响随机序列。
   */
  onStructuralApplied?: (applied: boolean) => void;
  /**
   * v3 P7 引擎级体裁联动：
   *  · main/narrative/dialogue：引擎自动/显式识别后，对应调 avgLen/burst 阈值、P3 结构门控强度
   *  · humanHand：纯人写原稿，强制强度 ≤0.48、关闭表达增强、跳过自问自答/错别字等（负斜率，越去味越升官%）
   *  · undefined（默认）：由 classifyGenre(text) 自动在 main/narrative/dialogue 三选内判定
   */
  genre?: "main" | "narrative" | "dialogue" | "humanHand";
  /**
   * v0.8.9 P0：是否强制剥离中英/中数之间的空格（默认 false = 尊重原文排版）。
   *
   * 背景：无条件剥离会毁掉技术文档的可读性——
   *   「从 Webpack 迁移到 Vite」→「从Webpack迁移到Vite」、「手动 scp」→「手动scp」，
   *   连 optimizeDeps.include 这类标识符都变得难辨认。
   * 而空格是排版习惯，不是可靠的 AI 语义特征：真人写技术博客同样会加空格。
   *
   * 默认 false：成规模的中英空格排版（≥3 处）视为技术/正式文档，原样保留；
   *             零散一两处仍照旧剥离，保留零散场景的降分收益。
   * 传 true：恢复 v0.8.8 及之前的无条件剥离行为（回归探针用，见 scripts/scan-bugs.ts）。
   */
  stripCJKSpaces?: boolean;
  /**
   * v0.9.47 流水线可观测：每跑完一个子步骤回调一次。
   *
   * 默认不传 = 零开销（各插入点都是 `if (onStage)` 短路，不传时连计时都不做）。
   * 传了才会逐阶段计时/取快照 —— UI 要看"引擎到底做了什么"时才付这份成本。
   *
   * ⚠️ 契约：回调只读，且不得改写传入对象。引擎不读回调的返回值，
   * 因此 onStage 的存在**不改变随机序列与输出结果**（runTraced 与普通
   * humanize 的返回值逐字相同，见 pipeline-trace.test.ts）。
   */
  onStage?: (stage: StageTrace) => void;
  /**
   * 内部诊断：句子切点账本。只记录已提交的切点，不参与决策；
   * 未传时零额外分配。暂不对外暴露 CLI/MCP 开关。
   */
  boundaryLedger?: BoundaryLedger;
  /** 段落序号：humanize() 逐段调用 humanizeSingle 时注入，供 trace 标注来源段 */
  para?: number;
  /**
   * v0.9.51：文档签名判定（公文/学术/致辞/诉讼/参数表，即 suppressSelfQA 的返回值），
   * 由 humanize() 对**全文**计算后透传给各段。签名命中的正式稿件里，句首结构标记
   * （首先/其次/最后/第一/第二…）不做口语化替换——那些词在致辞、判项、条款、论文里
   * 是结构标记而非套话，换成「先说一个/末了」是语体崩。
   *
   * ⚠️ 判据取**全文**而非单段：多段致辞只在首段出现「尊敬的」，按段判定会漏掉正文段
   * （与 officialDoc 在 humanize() 主函数里的计算口径一致）。
   * ⚠️ 刻意不用体裁门控（genre==="main"）：v0.9.51 实测宽门控把无签名的普通论说
   * 也一并冻住，detectAI 基线 26→40（见 injection-overlap.test.ts 同 seed 对照）——
   * 「判形态，不判体裁」是本项目两次踩过的钉子，签署文档走签名、观点文/营销文
   * 的口语化替身仍是设计意图。
   */
  officialDoc?: boolean;
  /** 全文书面语体，为标题和称呼与正文分处不同段落的稿件保留上下文。 */
  formalRegister?: boolean;
  /**
   * v0.9.85：按结构目标收敛句读密度（**实验性，默认关**）。
   *
   * 引擎的切句层会把中文复句拆成一串短句（真人原文 20.63 句号/千字 → 产出 37.35，
   * 见 `evidence/structure-metrics-2026-11-07/`）。此开关在流水线末尾把「引擎自己
   * 造出来、原文里没有」的句号还原成逗号，直到句读密度回到目标区间。
   * 只改标点、不新增事实；原文 <1000 字时逐字不变（守住 12 样本棘轮与短文本基线）。
   *
   * ⚠️ 默认关的理由：结构指标达标（37.35 → 24.26/千字），但 2026-11-08 双席异源
   * 配对裁决里收敛稿只赢 8/30 票（0.267，双席一致 0.733）——按项目「能力验收必须
   * 双席配对」的口径属退化，故不推成默认行为。传 `true` 才启用，供复现与后续研究。
   * 这是引擎内部选项，不暴露 CLI / MCP 参数。见
   * `evidence/structure-convergence-2026-11-08/`。
   */
  convergence?: boolean;
}

/**
 * 流水线 trace 的单条记录。
 *
 * 设计原则：**只记真实执行产物，不记估算**。
 *  `ms` 是该步真实耗时（performance.now 差值）；
 *  `charsBefore/charsAfter` 是该步进出文本的真实长度；
 *  `snippet` 是该步**输出**文本的截断快照（不是"预期会变成什么样"）；
 *  `metric` 只填能直接数出来的量（替换处数、句数变化），算不准的一律不填。
 * 因此 trace 里不会出现"命中率""置信度"这类编造数字。
 */
export interface StageTrace {
  /** 稳定阶段 id（跨段落同一步骤共用，聚合器靠它合并） */
  id: string;
  /** 阶段显示名 */
  name: string;
  /** 这一步为什么存在（引擎设计意图，写死常量，不随输入变） */
  why: string;
  /** 真实耗时（毫秒，保留 3 位小数） */
  ms: number;
  charsBefore: number;
  charsAfter: number;
  /** 该步输出的前 N 字快照 */
  snippet: string;
  /** 进入该步时的句数；只有调用方提供 beforeText 时才记录。 */
  sentencesBefore?: number;
  /** 离开该步时的句数；与 sentencesBefore 成对出现。 */
  sentencesAfter?: number;
  /** 本阶段净增加的句数（After − Before）；负数表示并句。 */
  sentenceDelta?: number;
  /** 可观测补充量，如「替换 6 处」「句数 12→14」；算不准时为 undefined */
  metric?: string;
  /** 来源段落序号（段落级步骤才有） */
  para?: number;
  /** 该步被门控跳过（体裁不符 / 强度不够 / 短路返回） */
  skipped?: boolean;
}

/**
 * 句长变异系数最低阈值（节奏兜底与指纹体检共用）。
 * v0.9.1：0.45→0.40。0.45 是旧极短语气锚引擎时代标定的，v0.9.8 废除极短锚后
 * 引擎实际稳定做到 CV≈0.35~0.45（少语气词 vs 低 CV 的设计权衡）。外部口径
 * 的绝对判据（std∈[4.5,8.5]=AI特征带）已在 fingerprintCheck 独立检查，
 * CV 检查是补充判据——0.40 反映新引擎真实能力，仍能抓到 std<4.5 且 CV<0.40 的
 * 真正均匀文本。
 */
export const MIN_BURSTINESS_CV = 0.4;

/* =========================================================
   v0.9.4 P2 跨轮垫词饱和守卫
   ========================================================= */
/**
 * 口语插话/碎片句头共享表：shuffle 碎片、本地模板、方言替换产物的并集。
 * 背景：实测把去味输出再次喂回引擎（串联迭代），垫词 12→22→28→35 线性堆积、
 * 字数注水 +89% 而自检分横盘——三个注入点各自只管"本轮限额"，对输入里
 * 已有的垫词无记忆。守卫口径：文本已有垫词达到上限后，本轮不再注入新的。
 * （只关注入、不禁减法：套话清除/指纹清理等 pass 在饱和文本上照常工作。）
 */
export const PAD_HEADS: string[] = [
  "就这样",
  "你懂的",
  "说白了",
  "差不多得了",
  "哦对",
  "行吧",
  "有一说一",
  "要我说",
  "说起来",
  "据我观察",
  "客观讲",
  "客观来讲",
  "老实讲",
  "话又说回来",
  "话又侃回来",
  "不瞒你说",
  "不吹不黑",
  "讲道理",
  "真的假的",
  "插一句",
  "这有什么要紧的",
  "要紧的在后头",
  "为啥这么说",
  "细想一下还真不是",
  "就这么回事",
  "侃真的",
  "往实了说",
  "往好听了说",
];

/** 单篇垫词注入上限：已有命中 ≥ 此值时跳过所有注入类 pass（实测单次正常去味
 *  的输出垫词数约 10~14 个，取 10 保证"第二次处理"即触发守卫，堵死堆积）。 */
export const PAD_INJECT_CAP = 10;

/** 统计文本中垫词句头出现次数（饱和度估计口径，允许少量跨界误配） */
export function countPadHeads(text: string): number {
  let n = 0;
  for (const p of PAD_HEADS) {
    let i = 0;
    while ((i = text.indexOf(p, i)) !== -1) {
      n++;
      i += p.length;
    }
  }
  return n;
}

/** mulberry32 伪随机源：零依赖、可复现（seed 固定则序列固定） */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 可复现随机源：seed 缺省时按当前时间取种；offset 用于同一流程内互不干扰的多个随机流 */
export function makeRng(seed?: number, offset = 0): () => number {
  return mulberry32((seed ?? Date.now() & 0xffffffff) + offset);
}

export interface SentenceStats {
  count: number;
  lens: number[];
  avg: number;
  std: number;
  cv: number;
}

export function computeStats(lens: number[]): { avg: number; std: number; cv: number } {
  const avg = lens.length ? lens.reduce((a, b) => a + b, 0) / lens.length : 0;
  const std = lens.length
    ? Math.sqrt(lens.reduce((a, b) => a + (b - avg) ** 2, 0) / lens.length)
    : 0;
  return { avg, std, cv: avg > 0 ? std / avg : 0 };
}

/** 句长统计：句子数、句长数组、均值、标准差、变异系数（CV 越大节奏越跳脱）。
 *  评分 / 指纹体检 / 节奏兜底共用，避免多处重复实现。 */
export function sentenceStats(text: string): SentenceStats {
  const sentences = splitSentences(text);
  const lens = sentences.map((s) => s.replace(/[。！？!?；;\n]/g, "").length);
  const { avg, std, cv } = computeStats(lens);
  return { count: lens.length, lens, avg, std, cv };
}

/** 在句中找可安全劈开的位置：30%~70% 区间内的逗号，且后半句能独立成句（fragmentCanStand）。
 *  括号内的逗号不作为切点（v0.8.6 括号守卫：防止「（如中芯国际）」被拆成残段）。
 *  minLen 为最短句长门槛；找不到返回 -1。 */
export function findSplitPoint(s: string, minLen: number): number {
  if (s.length < minLen) return -1;
  // 2026-10-22：问/答标签句不切——C15 法规问答实测「问：企业…污染物。应当承担何种
  // 法律责任？」把一个问题切成半句陈述 + 半句疑问。标点松弛会把「：」换成「，」，
  // 所以标签判据同时认冒号和逗号；另外问句整体不切（半句陈述+半句疑问不是人话）。
  if (/^(?:问|答)[：:，,]/.test(s.trim())) return -1;
  if (/[？?]\s*$/.test(s.trim())) return -1;
  // 括号深度表：切点 depth>0 一律否决
  const depth = new Array<number>(s.length).fill(0);
  {
    let d = 0;
    for (let k = 0; k < s.length; k++) {
      if ("（（《【「".includes(s[k])) d++;
      depth[k] = d;
      if ("））》】」".includes(s[k])) d = Math.max(0, d - 1);
    }
  }
  const commas: number[] = [];
  let ci = s.indexOf("，");
  while (ci !== -1) {
    if (depth[ci] === 0) commas.push(ci);
    ci = s.indexOf("，", ci + 1);
  }
  const mid = commas.find(
    (c) => c > s.length * 0.3 && c < s.length * 0.7 && fragmentFrontCanStand(s.slice(0, c).trim()),
  );
  if (mid === undefined) return -1;
  if (!fragmentCanStand(s.slice(mid + 1).trim())) return -1;
  return mid;
}

/** v0.9 专家修复 P2/P3 配套：在 s 中找离 preferPos 最近、且前后半句均能独立成句的
 *  「，；：」切点。括号内不切、顿号并列不切、状语/名词残片/光杆谓语均否决。无则 -1。 */
export function findGuardedCutNear(s: string, preferPos: number): number {
  if (!s) return -1;
  if (/^(?:问|答)[：:，,]/.test(s.trim())) return -1;
  if (/[？?]\s*$/.test(s.trim())) return -1;
  const depth = new Array<number>(s.length).fill(0);
  {
    let d = 0;
    for (let k = 0; k < s.length; k++) {
      if ("（（《【「".includes(s[k])) d++;
      depth[k] = d;
      if ("））》】」".includes(s[k])) d = Math.max(0, d - 1);
    }
  }
  const cuts: number[] = [];
  for (let k = 0; k < s.length - 1; k++) {
    if ("，；：".includes(s[k]) && depth[k] === 0) cuts.push(k);
  }
  if (cuts.length === 0) return -1;
  cuts.sort((a, b) => Math.abs(a - preferPos) - Math.abs(b - preferPos));
  return (
    cuts.find(
      (k) =>
        fragmentFrontCanStand(s.slice(0, k).trim()) &&
        fragmentCanStand(
          s
            .slice(k + 1)
            .replace(/[。！？!?…]$/, "")
            .trim(),
        ),
    ) ?? -1
  );
}

/**
 * v0.9.36：从属连词开头的小句——切点落在其后必然产生悬空从句残句
 * （「如果你也在为选台灯发愁。」「虽然天气很冷。」）。
 *
 * 实证（2026-10-13，扩 v8.0 语料池时人眼审查抓到）：原有守卫覆盖了「随着/在/根据…」
 * 状语头（ADVERBIAL_HEAD_RE），却没覆盖**从属连词**——「如果你也在为选台灯发愁，
 * 不妨试试这一款」被切成「如果你也在为选台灯发愁。不妨试试这一款」，全种子复现。
 *
 * ⚠️ 只在**从句未闭合**（front 内无逗号）时否决：一旦出现逗号，说明「从句, 主句」
 *   都已就位（「如果 A，B」的 front 含逗号时是完整复合句），切出来合法、不拦。
 */
export const SUBORDINATE_LEAD_RE =
  // v0.9.40：补 **目的连词**（以便/从而/以免/以防/借此）。原表只有「为了」，
  // 而「以便做到快速回滚。」这类目的从句残句在新语料上实测 44/60 命中——
  // 成因与「为了」完全同源（连词引导的成分不能独立成句），只是当时没走到这条分支上。
  // 2026-10-22：补单字「若（非若干）」——C16 实测「若未来主要产品价格出现大幅波动。
  // 将对公司…」被切开；原表只有「若是」。
  /^(?:如果|假如|假设|倘若|若是|若(?!干)|要是|一旦|只要|只有|即使|即便|哪怕|虽然|尽管|固然|因为|由于|鉴于|为了|无论|不管|不论|除非|与其|以便|从而|以免|以防|借此|直至|直到)/;

/**
 * v0.9.36：传信/引述结构收尾——句尾落在「了解到/获悉/表示/指出」这类引述动词上，
 * 说明引述的内容（宾语）还没出现，切点落在其后必然残句
 * （「记者从相关部门了解到。」「有关负责人表示。」）。
 *
 * 实证：同批 news 语料——「记者从相关部门了解到，我市近期将启动…」被切成
 * 「记者从相关部门了解到。我市近期将启动…」，全种子复现。
 *
 * 否定式放行（「我不这么认为。」「他没表示。」是自足的"表态"义，完整句）：
 * 双 lookbehind 排除「否定词 + 0~2 字 + 尾词」形态（`不这么认为`/`没明确表示`）。
 * ⚠️ 本条与 scan-bugs v8.0 探针「引述结构残句」共用（探针在 source 末尾接 `。`），
 *   判据天然对齐：守卫拦掉的 = 探针抓的。
 */
export const REPORTING_TAIL_RE =
  /(?<![不没别无非])(?<![不没别无非][\u4e00-\u9fa5]{2})(?:了解到|获悉|得知|表示|指出|强调|认为|说明|表明|显示|证明|说道|问道|答道|喊道|透露|坦言|发布消息|发布公告|发表声明|发文称|报道称|通报称)$/;

/**
 * v0.9.36：「X道」式引述标记（说道/问道/答道/喊道/笑道/叹道）。两类用法共用同一条正则：
 *  ① 守卫（humanize.ts 句尾软化）：其后不加句尾语气词——「说道吧。」「问道呢。」不通；
 *  ② scan-bugs v8.0 探针「引述动词+语气词」。
 * ⚠️ 不含单字「说」：「就听他说吧」是合法的祈使句，一刀切会误伤。
 */
export const REPORTING_DAO_RE = /[说道问答喊答应笑叹]道$/;

/**
 * v0.9.43：**及物动词收尾** → 切点落在其后必然产生「悬空及物动词」残句。
 *
 * 实证（2026-10-15 真实稿件测试，议论文 × 3 档 × 10 seed：**30/60 必现**）：
 *
 *     原文：我们也必须清醒地认识到，转型过程仍然面临数据孤岛、人才短缺等多重挑战。
 *     旧产出：我们也必须清醒地认识到。转型过程仍然面临数据孤岛、人才短缺等多重挑战。
 *
 * 前半句「…认识到」的宾语（整个从句）被留在后半句 ⇒ 及物动词悬空。
 *
 * 为什么既有守卫漏掉：`REPORTING_TAIL_RE` 收的是**引述**动词
 * （了解到/获悉/表示/指出/强调/认为…），「认识到/意识到/提出/包括/涉及/发现」
 * 不在这个语义类里，一条都没进表。
 *
 * ⚠️ 刻意**不收「要求」「建议」「明确」**——它们有高频名词用法
 *   （「满足要求，」「采纳建议，」），收进来会误伤正常切分（宁可少拦）。
 * ⚠️ `了?` 容差：「提出了，…」同样悬空，只锚定「提出」会漏。
 */
export const TRANSITIVE_TAIL_RE =
  /(?:认识到|意识到|认识到|提出|包括|涵盖|涉及|发现|显示|表明|证明|阐明|揭示|体现)了?$/;

/** v0.9 专家修复 P2（前半句守卫）：切点前半句若以「在/随着/当/根据/通过…下/中/时/后」
 *  收束，说明这是状语从句与主句的分界——句号化后前半句是无谓语残句
 *  （「在28纳米工艺节点下。」），这种切点必须否决。
 *  v0.9 长尾补充：名词残片守卫——前半句末段若是光杆名词短语（「工艺」「一颗采用3D
 *  堆叠封装的处理器」），句号化后同样是残句。 */
// v0.9.40：补**替换后的介词头**（用/靠/借/凭借/基于/依托/经过）。原表只有「通过」，
// 但引擎会先把「通过」替换成「用/靠」，再走切句——替换在前、守卫在后，
// 于是「通过合理配置构建与部署流程，可以有效提高交付质量」被切成
// 「用合理配置构建与部署流程。可以有效提高交付质量。」（新语料实测 18/60）。
// 守卫表若只认替换前的形态，等于给替换开了一道侧门。
//
// ⚠️ scan-bugs 的「介词结构残句」探针**独立抄了一份表**，刻意不引用本常量——
//   v0.9.40 实测：探针与守卫共用同一常量时，变异检验「回退守卫」会连探针一起回退，
//   直接失效（0 命中，看不出探针是否敏感）。两处改动需手工同步（探针在 scan-bugs.ts）。
const ADVERBIAL_HEAD_RE =
  /^(?:在|随着|当|于|对于|根据|通过|由|从|自|沿着|处于|用|靠|借|凭借|基于|依托|经过|受益于|得益于|面对|针对|围绕|以)/;
const ADVERBIAL_TAIL_RE = /[下中时后里间际]$/;
/** 谓语/体态标记：正常分句几乎必含其一（排除「的」——名词短语也常带「的」） */
const CLAUSE_PREDICATE_RE = /[了着过是将有可会为使应需已能得以更很都也还就便再又均亦尚加以]/;
/** 量词开头（同位语名词短语签名：「一颗…处理器」「这项…技术」） */
const QUANTIFIER_HEAD_RE = /^(?:一|两|三|四|五|几|某|该|这|那)?[颗个种项目条台套份位款只张批次家]/;
/**
 * 2026-09-30 C 类：「的 + 名词性中心语」收尾的名词短语（「采用智能化系统的企业」）。
 * 句号化即无谓语残句。中心语取签名（`scan-bugs.ts` v7.0「引导语命题被切开」）里
 * 已验证的名词性后缀白名单——与签名同表，保证"守卫判据 = 签名判据"，
 * 不会出现"守卫否掉的比签名抓的多/少"这种对不齐。
 */
const NP_TAIL_RE =
  /(?:的|之)[\u4e00-\u9fa5]{0,12}(?:人群|人|人士|企业|群体|用户|学生|员工|机构|公司|团队|产品|项目|数量|比例|幅度|水平|速度|规模|情况|因素|问题|方式|机制|过程|结果|能力|需求|成本|效率|难度|标准|体系|模式|路径|目标|价值|意义|关系|结构|内容|形式|条件|环境|阶段|方面|领域|行业|市场|地区|学校|教师|客户|读者)$/;
/**
 * 上条配套的"真谓语"判据：**体标记 + 双字谓词**，一个单字都不收。
 *
 * 为什么连 CLAUSE_PREDICATE_RE 和"单字情态表"都不能用（两次实测踩坑，都写在这里防第三次）：
 *   ① CLAUSE_PREDICATE_RE 是单字符宽表，含「以」→「采**用**…」旁的「以」命中，
 *      名词短语被判成"有谓语"，守卫形同虚设（实测 119/119 不动）；
 *   ② 换成"单字情态窄表"（是|在|有|能|会|要…）仍不行——「智**能**化」含「能」、
 *      「机**会**」含「会」、「现**有**」含「有」，中文名词内部大量嵌这类单字。
 * ⇒ 判据必须是**不可能出现在名词内部**的形式：体标记（着/了/过）与双字谓词。
 *
 * 代价：单字谓词句（「这是最好的方式」的「是」）会被误判成无谓语 → 少切一次句。
 * 这个方向的错误是安全的：少切只损失一次去味机会，多切则产出病句残句。
 */
const NP_PREDICATE_RE =
  /[着了过]|正在|可以|应该|需要|能够|必须|得以|受到|加以|提升|提高|降低|减少|增加|推动|实现|促进|加强|优化|改善|完成|开展|进行|出现|存在|发生|改变|影响|形成|构成|成为|决定|带来|导致|依赖|适用|具备|具有|意味着|表明|显示|说明/;
export function fragmentFrontCanStand(front: string): boolean {
  if (!front) return false;
  // v0.9 长尾：「随着」引导的从句必须挂主句——切点落在其后必然产生
  // 悬空状语（「随着半导体制造工艺进入3纳米节点。」），一律否决
  if (/^随着/.test(front)) return false;
  // 「为此」「为考察两者的关系」引出后续动作，切开会只剩一个目的状语。
  if (
    /^(?:为此|为(?:进一步|更好地|充分|深入)?(?:考察|探讨|探究|研究|分析|核实|核对|验证|比较|确保|了解|检验|查明|评估|降低|提高|避免)[^，,。；;！？\n]{1,40})$/.test(
      front,
    )
  )
    return false;
  // v0.9.36：从属连词开头且从句未闭合（front 内无标点）⇒ 悬空从句残句，否决
  if (SUBORDINATE_LEAD_RE.test(front) && !/[，、；：]/.test(front)) return false;
  // v0.9.36：引述动词收尾（引述内容缺失）⇒ 残句；否定式"表态"义由正则内 lookbehind 放行
  if (REPORTING_TAIL_RE.test(front)) return false;
  if (/(?:提到|想起来|想起|意识到|回忆起|解释说|补充说|接着说|又说|回应说|提醒说)$/.test(front))
    return false;
  // 「采用了…的方式，分析了…」的后半句交代方法对应的动作。
  if (/采用了?[^，,。；;！？\n]{1,22}的(?:方式|方法)$/.test(front)) return false;
  if (/(?:可(?:以)?看出|能看出|看得出|需要说明的是|请注意)$/.test(front)) return false;
  // v0.9.43：及物动词收尾（宾语被留在后半句）⇒ 悬空及物动词残句（见 TRANSITIVE_TAIL_RE）
  if (TRANSITIVE_TAIL_RE.test(front)) return false;
  if (ADVERBIAL_HEAD_RE.test(front) && ADVERBIAL_TAIL_RE.test(front)) return false;
  /**
   * v0.9.88：**致使/给予类悬空**——C 类碎句化里唯一被判定为"真语病"的那一类。
   *
   * 出处（`evidence/collateral-collapse-2026-11-12/`，27 条碎句化逐条归因）：C 类 3 条，
   * 但三条切点位置**各不相同**，不是一条"使得"守卫就能盖住：
   *   ① 「这些电路的小尺寸使得与板级集成相比，」——致使 + 比较状语双重悬空
   *   ② 「则这光子可以给予足够能量来，」——给予 + 目的「来」，后面缺动词
   *   ③ 「更多的蜂窝」——5 字名词残片（归 R3′，见下方"已知未做"）
   * 现有 `fragmentFrontCanStand` 对这三条 **3/3 全放行**。
   *
   * 为什么这两条能进产品、R3′ 不能（`evidence/collateral-c-guard-sim-2026-11-12/report.json`）：
   * 从 21 篇真人长文抽 2306 个候选 front（现有守卫放行 1724 个）做影响面模拟，
   * R1/R2 的**新增否决均为 0**——真实中文里「使得…相比，」后面必然还有谓语，
   * 不会有人这样断句。R3′（短段门槛 4→6 + 双字谓词判据）新增否决 298 个（17.3%），
   * 那 298 个里有多少是误伤必须靠双席 A/B 判，**网关不可用期间不上线**。
   *
   * 已知未做（不要顺手补进去）：R3′；以及 B 类省略号压缩、D 类引号截断。
   */
  if (/(?:使得|致使)[^，。；：]{0,24}(?:相比|相较|而言|来说)$/.test(front)) return false;
  if (/(?:给予|提供|带来)[^，。；：]{0,20}来$/.test(front)) return false;
  // 「…的同时」「…的时候」等复合状语尾
  // 2026-12-18：补「的过程中/过程里/过程当中」——「值得注意的是，在团队协作的过程中，」
  // 曾被切出「在团队协作的过程中。」（「过程」的「过」被 NP_PREDICATE_RE 误当体标记而放行）。
  if (/(?:的同时|的时候|的过程中|的过程里|的过程当中|的情形|的情况下|的基础上)$/.test(front))
    return false;
  // 名词残片：末段过短且无谓语标记（「工艺」）；或量词开头的同位语短语且无谓语标记
  // 分隔符必须含冒号：「…入手：首先」按逗号切只得到 5 字 lastSeg「入手：首先」，
  // 长度门槛(≤4)量不到它，于是切点被放行、产出光杆句「…入手：首先。」
  // （实测 UI 论说样本 69/210 次 = 32.9%，强度 ≥0.5 起）。
  // （split 至少返回一个元素 ⇒ pop() 的 `?? front` 兜底不可达——工程卫生（八）已删；
  //   slice(-1)[0] 类型上就是 string，行为逐位一致）
  const lastSeg = front.split(/[，,、；;：:]/).slice(-1)[0];
  // 2026-10-22：光杆连接词不能独立成句。「所以」只有 2 字，被下面的
  // CLAUSE_PREDICATE_RE 单字宽表里的「以」误判成有谓语，于是切点放行，
  // 产出「所以。我们需要…」（默认档 200 种子实测 1 次）。
  if (
    /^(?:所以|因此|因而|于是|但是|但|不过|然而|而且|并且|而是|接着|然后|总之|综上|首先|其次|最后|此外|另外|同时|可是|当然|其实|由于|因为|还有|再有|再说|再者|与此同时|除此之外|除此以外|换句话说|简而言之|也就是说|总体来看|总的来看|总的说来|总的来说|由此可见|反之|相反|更重要的是|值得一提的是|需要注意的是|换言之)$/.test(
      lastSeg,
    )
  )
    return false;
  if (lastSeg.length <= 4 && !CLAUSE_PREDICATE_RE.test(lastSeg)) return false;
  // 2026-10-22：C1 工作总结实测「首先是制度建设方面。我们先后修订了…」——
  // 「…方面/层面/角度/方向」是话题短语，没有谓语，句号化即残句。
  if (/(?:方面|层面|角度|方向)$/.test(lastSeg) && !NP_PREDICATE_RE.test(lastSeg)) return false;
  // 2026-10-22：C6 学术摘要实测「…关系，发现当标注样本少于 500 条时。对抗训练…」——
  // 「发现当…时」是悬空时间从句，切点落在「时」后必成残句。
  if (/^(?:发现|看到|注意到|观察到)(?:当|在|如果|若)[^。]{0,24}(?:时|的时候)$/.test(lastSeg))
    return false;
  // v0.9.44：裸时间名词残句（第二轮真实案例测试，真实通稿 20/20 复现）：
  //   「本报讯 昨日上午，市轨道交通集团发布消息，…」被劈成
  //   「本报讯 昨日上午。」+「市轨道交通集团发布消息，…」——光杆时间名词不能独立成句。
  //   既有组合抓不住：ADVERBIAL_HEAD_RE 只收介词头（在/随着/当…），不收「昨日」这类
  //   裸时间名词；ADVERBIAL_TAIL_RE 的 [下中时后里间际] 不含「上午/凌晨」等。
  //   判据打在 lastSeg 的**结尾**：「本报讯 昨日上午」以「昨日上午」收束即拦；
  //   「去年冬天很冷」不以时间词收束，照常放行。
  if (
    /(?:^|\s)(?:昨日|今日|当天|当日|近日|日前|目前|当晚|本周|上周|下周|今年|去年|明年|凌晨|清晨|傍晚|深夜)(?:[上中下]午|左右|前后|以来|期间)?$/.test(
      lastSeg,
    )
  )
    return false;
  // 文首时间范围及带时分的日期都必须跟随它们所修饰的事件。
  if (/^(?:本|上|下)(?:周|月|季度)[（(][^()（）\n]{1,36}[）)]$/.test(lastSeg)) return false;
  if (
    /^(?:于|在)?(?:\d{4}年)?(?:\d{1,2}月\d{1,2}日|(?:星期|周)[一二三四五六日天]|今天|昨天|明天)(?:早晨|凌晨|早上|清晨|上午|中午|下午|晚上|傍晚)?(?:\d{1,2}[点时](?:半|许|整|\d{1,2}分)?)?$/.test(
      lastSeg.replace(/\s/g, ""),
    )
  )
    return false;
  if (/^如(?:问题|有|需|未|无|遇|仍|不|再|该|因)/.test(lastSeg)) return false;
  // 编号后也可以跟条件从句，如「三、如设备未能按时恢复，…」。
  if (/^如[^，。！？；\n]{1,20}(?:未能|无法|不能|未按|未在)/.test(lastSeg)) return false;
  // 2026-10-22：C5 新闻通稿实测「本报讯（记者 李明）10 月 12 日。蓝海科技…」——
  // 阿拉伯数字日期收尾同样是光杆时间短语，句号化即残句。
  if (
    /(?:\d{1,2}\s*月\s*\d{1,2}\s*日|\d{4}\s*年(?:度)?|\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日)$/.test(
      lastSeg,
    )
  )
    return false;
  // 2026-10-22：C3 技术科普实测「需要指出的是。并非所有算子…」——
  // 「…的是」是话题框架，必须挂后面的命题；同样收「更重要的是/关键在于」等。
  if (/(?:需要|值得|应该|要|必须)(?:指出|说明|强调|注意|一提)的是$/.test(lastSeg)) return false;
  if (/(?:更重要|关键|核心|本质|根本)的是$/.test(lastSeg)) return false;
  // 2026-10-22：C5 新闻实测「…包含三个型号，分别面向电子制造。汽车零部件…」——
  // 「分别面向/包括…」是列举引导语，后半截还没列完，不能在第一个列举项后断句。
  if (/分别(?:面向|包括|涉及|对应|覆盖|设置|安排|提供)[^，。；：]{0,12}$/.test(lastSeg))
    return false;
  // 2026-09-30 C 类（见 docs/2026-09-30-sentence-defects-report.md §5.3 ②）：
  // 「…的+名词」结尾的**长**名词短语同样是残句——上面那条只管 ≤4 字的短残片，
  // 而「采用智能化系统的企业」有 10 字、全段无谓语标记，得以放行，
  // 于是被劈成「数据显示，采用智能化系统的企业。」+「其生产效率…」（实测 119/120 命中）。
  //
  // 只收"的+名词性中心语"这一形态（而非"任意无谓语长段"）：日常分句里
  // 无谓语的长段还有「通过数据分析」「在这样的背景下」等，那些已由上面的
  // 状语守卫与长度守卫覆盖；这里新增的判据刻意**只**对准签名所指的形态，
  // 以免把正常可切的分句一起否掉（每否决一次 = 白丢一次劈句机会）。
  // 注意：这里**不能**复用 CLAUSE_PREDICATE_RE。它是为"短残片"设计的单字符宽表，
  // 含「能/会/有/要/以…」这类单字——「智**能**化的企业」直接命中「能」，
  // 于是这个纯名词短语被判成"有谓语"（实测：守卫加了却 119/119 一动不动）。
  if (NP_TAIL_RE.test(lastSeg) && !NP_PREDICATE_RE.test(lastSeg)) return false;
  // 2026-10-22：C15 实测「…即擅自开工建设的。依照…处罚」——以「的」收尾的
  // 条件/名物化从句没有谓语，必须挂主句。只看 lastSeg，因为 front 可能含多个逗号分句。
  if (lastSeg.length > 4 && /的$/.test(lastSeg)) return false;
  // 2026-10-22：C20 致辞实测「值此…召开之际。我们欢聚一堂」——
  // 「之际/之时/期间」收尾的时间从句必须挂主句。
  if (/(?:之际|之时|期间)$/.test(lastSeg) && !NP_PREDICATE_RE.test(lastSeg)) return false;
  // 2026-10-22：C13 操作说明实测「需要注意的是，若指示灯转为红色闪烁。请同时按住…」——
  // 从属连词不一定在句首（前面可能有「需要注意的是，」），所以 lastSeg 也要查。
  if (SUBORDINATE_LEAD_RE.test(lastSeg) && !/[，,、；;：:]/.test(lastSeg)) return false;
  // 2026-10-22：C14 业绩快报实测「分业务板块来看。智能制造业务…」——
  // 「…来看/而言/来说」是话题引导语，必须挂后面的主体句。
  if (/(?:来看|而言|来说)$/.test(lastSeg) && !NP_PREDICATE_RE.test(lastSeg)) return false;
  // 2026-10-24：实跑议论文「让我们以开放而审慎的姿态。迎接…」——
  // 「以…姿态/方式/身份/角度」是方式状语，切开后后半没有主语。
  if (
    /以[^。，]{1,20}(?:姿态|方式|身份|名义|角度|态度|立场)$/.test(lastSeg) &&
    !NP_PREDICATE_RE.test(lastSeg)
  )
    return false;
  // 2026-12-18：「以…为抓手/为突破口/为主线…」是主干引子，句号化后成为
  // 「最后，我们以精细化运营为突破口。」残句（真实样本实测 0.6 档必现）。
  // 剥掉「以…为X」后若没有剩余谓语才否决，避免误伤「他以此为目标。」这类完整句。
  {
    const RE_FOCUS =
      /以[^，。；：]{1,20}为(?:抓手|切入点|突破口|着力点|落点|载体|契机|主线|核心|重点|关键|牵引|目标|导向|原则|基础|前提|保障|依托|支撑)$/;
    if (RE_FOCUS.test(lastSeg) && !NP_PREDICATE_RE.test(lastSeg.replace(RE_FOCUS, "")))
      return false;
  }
  // 2026-12-18：「围绕…这一主线/主题/目标…」是状语性宾语，主句谓语还在后面
  // （「…继续围绕高质量发展这一主线。进一步强化技术底座建设」）。
  if (
    /(?:围绕|紧扣|聚焦|立足|着眼|面向|对照)[^，。；：]{1,24}(?:主线|主题|核心|根本|目标|方向|原则|路径|抓手|关键|重点|基础|前提)$/.test(
      lastSeg,
    ) &&
    !/(?:了|着|过|正在|已经|可以|能够|必须|应该|需要)/.test(
      lastSeg.replace(/^.*(?:围绕|紧扣|聚焦|立足|着眼|面向|对照)/, ""),
    )
  )
    return false;
  // 2026-12-18：「从…入手/出发/做起/着手/破题」引导语，主句动作还在后面
  // （「最后，我们从精细化运营入手。不停助力一线业务团队…」）。
  if (/(?:从|以|围绕)[^，。；：]{1,20}(?:入手|出发|做起|着手|破题)$/.test(lastSeg)) return false;
  // 2026-12-18：光杆介词短语没有主句谓语（「其次，通过优化流程。」）。
  // 「通过优化流程」的「优化」被 NP_PREDICATE_RE 当成谓语，此前漏网。
  {
    const RE_PREP =
      /^(?:通过|经过|针对|围绕|面对|基于|依托|借助|凭借|根据|按照|对于|关于|至于|作为)[^，。；：]{1,24}$/;
    if (
      RE_PREP.test(lastSeg) &&
      !/[了着过]|正在|已经|可以|能够|必须|应该|需要/.test(
        lastSeg.replace(
          /^(?:通过|经过|针对|围绕|面对|基于|依托|借助|凭借|根据|按照|对于|关于|至于|作为)/,
          "",
        ),
      )
    )
      return false;
  }
  // 2026-10-24：科普文实测「与传统的集中式存储不同。分布式存储…」——
  // 「与…不同/相同/一致/相比」是比较状语，必须挂主句。
  if (
    /^(?:与|和|跟)[^。，]{1,20}(?:不同|相同|一致|相比)$/.test(lastSeg) &&
    !NP_PREDICATE_RE.test(lastSeg)
  )
    return false;
  // 2026-10-24：科普文实测「…高可靠、高扩展和低成本的特点。已经成为…」——
  // 「凭借…特点/优势/能力/基础」是方式状语，必须挂主句。
  // 判据用 front 而不是 lastSeg：句中有顿号时 lastSeg 只剩「低成本的特点」，看不到「凭借」。
  if (/凭借[^。，；：]{1,40}(?:特点|优势|能力|基础)$/.test(front)) return false;
  // 2026-10-22：C17 实测「本院于…立案后。依法组成合议庭…」——时间/条件从句
  // 以「后/时/前」收尾，切点落在其后必成悬空状语。
  if (/(?:后|时|前|中|下)$/.test(lastSeg) && !NP_PREDICATE_RE.test(lastSeg)) return false;
  // 2026-10-22：C20 致辞实测「我谨代表本次大会的主办方。向…」——
  // 「代表…主办方/承办方」是致谢句的前半截，必须在同一句里。
  if (/(?:主办方|承办方|协办方|主办单位|承办单位)$/.test(lastSeg)) return false;
  // 2026-10-22：C20 致辞实测「…秉持开放合作。互利双赢的理念」——
  // 「开放合作/互利双赢」是并列名词短语，切开后后半失去谓语与话题。
  if (/(?:开放合作|互利双赢|合作共赢)$/.test(lastSeg)) return false;
  // 2026-10-22：C20 致辞实测「回顾过去五年。大会的国际化…」——
  // 回顾/总结/展望 + 时间范围是句首引导语，必须挂后面的主体句。
  if (/^(?:回顾|总结|展望|分析|介绍|讨论|说明|强调)[^。，]{0,12}$/.test(lastSeg)) return false;
  // 2026-10-22：C17 实测「某科技公司上诉请求。撤销一审判决…」——文书标签
  // （上诉请求/诉讼请求/答辩意见…）必须和后面的内容连在一起。
  if (/(?:上诉请求|诉讼请求|事实和理由|答辩意见|请求事项|裁判结果|判决主文)$/.test(lastSeg))
    return false;
  if (QUANTIFIER_HEAD_RE.test(lastSeg) && !CLAUSE_PREDICATE_RE.test(lastSeg)) return false;
  // v0.9.59：末段以「随着」开头 = 从句没等到主句，句号化必成悬空状语。
  // 不能只查 front 的 `^随着`：插入语前缀（「说起来，随着…」）会把 ^ 遮住，
  // 实测默认 0.6/plain seed 2/4 产出「说起来，随着人工智能技术的快速发展。」
  if (/^随着/.test(lastSeg)) return false;
  // v0.9 长尾：末段为悬空状语/时间名词短语（「说到底，在后摩尔时代」切点在时代后）
  // ——以介词/时间词开头且无任何谓语标记，句号化即无谓语残句。
  // ⚠️ 这里必须用 NP_PREDICATE_RE，不能用 CLAUSE_PREDICATE_RE：后者是单字宽表，
  //   「随着人工智能技术的快速发展」会被「智**能**」误判成有谓语。
  //   还要先剥掉状语头再测——「随着」里的「着」会被体标记分支误当成谓语。
  // 「我们将围绕用户需求，制定…」中，围绕引出话题，主句谓语还未出现。
  if (/围绕[^，。；]{1,22}(?:需求|主题|目标|议题|问题|任务)$/.test(lastSeg)) return false;
  // 「通过对…进行分析，…」里的「进行」仍属于介词宾语，不能充当主句谓语。
  if (
    /^通过对.{1,32}(?:进行|开展|深入|全面|详细)[^，。；]{0,12}(?:分析|研究|比较|调查|评估|测试|验证|核对)$/.test(
      lastSeg,
    )
  )
    return false;
  const adverbialBody = lastSeg.replace(ADVERBIAL_HEAD_RE, "");
  if (ADVERBIAL_HEAD_RE.test(lastSeg) && !NP_PREDICATE_RE.test(adverbialBody)) return false;
  if (
    /^(?:前|后)?摩?尔?时代|^(?:古|新|旧|大)?时代$|时期$|阶段$|节点$/.test(lastSeg) &&
    !CLAUSE_PREDICATE_RE.test(lastSeg)
  )
    return false;
  return true;
}

/* --------------------- 流水线可观测：trace 发射器 --------------------- */

/**
 * 计时源：浏览器与 Node 都有 performance；被裁掉的环境退回 Date.now。
 * 只在 opts.onStage 存在时才调用 —— 不传回调时这些代码路径根本不会执行。
 */
export const nowMs = (): number =>
  typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

/** 快照截断长度：够看清这一步动了哪里，又不至于把整篇原文塞进 trace */
const TRACE_SNIPPET_LEN = 120;

/**
 * 发射一条阶段记录（onStage 未传时整体跳过，零开销）。
 * beforeText 可选：只有确实拿得到阶段入口文本时才传，避免用原文长度或
 * 上一阶段猜测值计算出错误的句数变化。
 */
export function emitStage(
  on: ((s: StageTrace) => void) | undefined,
  st: Omit<
    StageTrace,
    "ms" | "charsAfter" | "snippet" | "sentencesBefore" | "sentencesAfter" | "sentenceDelta"
  >,
  t0: number,
  after: string,
  beforeText?: string,
): void {
  if (!on) return;
  const sentencesBefore = beforeText === undefined ? undefined : splitSentences(beforeText).length;
  const sentencesAfter = beforeText === undefined ? undefined : splitSentences(after).length;
  on({
    ...st,
    ms: Math.round((nowMs() - t0) * 1000) / 1000,
    charsAfter: after.length,
    snippet: after.slice(0, TRACE_SNIPPET_LEN),
    ...(sentencesBefore === undefined || sentencesAfter === undefined
      ? {}
      : {
          sentencesBefore,
          sentencesAfter,
          sentenceDelta: sentencesAfter - sentencesBefore,
        }),
  });
}
