/**
 * 趣AI味 · 访谈缺口探测 · v0.9.97 候选
 *
 * 回答 work-humanizer 的触发问题：「任何人拿同一句 prompt 都能写出这篇吗？」
 * 能 → 改写无用，缺的是只有作者知道的材料，要先问再写。
 *
 * 本模块**离线、确定性、零成本**：只找「缺具体锚点」的句子并生成问题清单，
 * 不调用模型、不替作者回答、不改写任何文字。问题交给调用方（CLI / UI / 后续 API）
 * 呈给用户；答完的素材如何重组是 `compose_from_notes` 的事，不在这里。
 *
 * 与既有模板词表的关系（不要混为一谈）：
 * - `long-metrics.ts` 的模板标记数的是「套话残留」（有没有这些词）；
 * - 本模块数的是「具体锚点缺失」（有这些词**且句内没有数字/专名/日期/主体**）。
 *   前者是表达层，后者是材料层。两者可以同篇共存，互不替代。
 *
 * 口径边界：
 * - 判据刻意窄：只收有明确泛化信号且无锚点的句子，宁可漏报不可误报。
 *   词表宽泛会让「真人写的正常评价」被当成缺材料——项目历史上这类误伤判退化多次。
 * - 每篇最多 5 问，每问引用它要替换的原句（cut 到 60 字），答案必须能一句话说完。
 * - 不问语气、受众、格式：那些是可以推断的，问了就是浪费作者时间。
 * - 不承诺过任何检测器；AI 味检测分与本模块无关。
 *
 * 依据：docs/竞品-材料层与保真审计调研-2026-12-19.md
 * （work-humanizer interview mode / renhua「先问细节，最多 3 问，答不上标【待补】」/
 * tramstop「人味不是删出来的，是用真实素材换出来的」）。
 */
import { isLowYieldRisk } from "./low-yield.ts";

export type GapKind =
  "unquantified-change" | "vague-evaluation" | "generic-opener" | "missing-actor" | "stock-closer";

export interface InterviewGap {
  /** 它要替换的原句（截断到 60 字，保留上下文可定位） */
  quote: string;
  kind: GapKind;
  /** 命中的泛化信号，便于用户知道为什么被问 */
  signal: string;
  /** 问题本身：叙述式、一句话能答、不问语气受众格式 */
  question: string;
}

export interface InterviewGapReport {
  shouldInterview: boolean;
  /** 是否该按常规改写：直接复用 isLowYieldRisk，不新增阈值 */
  shouldChange: boolean;
  gaps: InterviewGap[];
  /** 判定理由，写进报告便于审计 */
  reason: string;
  note: string;
}

interface GapRule {
  kind: GapKind;
  re: RegExp;
  /** 从命中片段里取信号词 */
  signal: (m: RegExpMatchArray) => string;
  question: (signal: string) => string;
}

const RULES: GapRule[] = [
  {
    kind: "unquantified-change",
    re: /显著|大幅|明显|极大|质的(?:飞跃|提升|改变)|跨越式|成倍|翻番/g,
    signal: (m) => m[0],
    question: (s) => `「${s}」具体是多少、发生在哪次？用两三句说说你当时看到的情况。`,
  },
  {
    kind: "vague-evaluation",
    re: /非常重要|至关重要|意义重大|效果良好|运行高效|表现优秀|体验出色|体系完善|全面升级|稳健发展|有力保障|扎实推动|行业领先/g,
    signal: (m) => m[0],
    question: (s) => `「${s}」换成一件你能核对的事：当时做了什么、结果是什么？`,
  },
  {
    kind: "generic-opener",
    re: /^(?:随着|在).{0,16}(?:发展|背景|时代|浪潮|进程)|^(?:当今|如今|当下|事实上|众所周知|不难看出|显而易见)/,
    signal: (m) => m[0].slice(0, 12),
    question: (s) => `「${s}」这句的前提能说具体吗——哪一年、什么场景、谁遇到的？`,
  },
  {
    kind: "missing-actor",
    re: /有助于|有利于|能够|可以提供|实现了|赋能|助力|带来了/g,
    signal: (m) => m[0],
    question: (s) => `「${s}」这句话里，是谁做了这件事？直接说人、团队或你自己的名字就行。`,
  },
  {
    kind: "stock-closer",
    re: /综上所述|总而言之|总的来说|未来可期|值得期待|拭目以待|让我们共同/g,
    signal: (m) => m[0],
    question: (s) => `「${s}」删掉之后，你最想让读者记住的一件具体事是什么？`,
  },
];

/** 具体锚点：有这些就不算「任何人都能写」——别把真人的具体评价误报成缺材料 */
const HAS_ANCHOR = /\d|「|」|《|》|"|'|https?:|@/;
/** 明确主体：作者/团队/客户等已点名时，missing-actor 不报 */
const HAS_ACTOR = /我们|我方|本人|作者|我|团队|公司|部门|客户|用户|供应商|校方|医院/;

/** 一句里 charge 得太满又没有任何锚点，才是「换个人也能照抄」 */
function isGenericSentence(s: string): boolean {
  return !HAS_ANCHOR.test(s);
}

function splitSentences(text: string): string[] {
  return text
    .split(/[。！？!?\n；;]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8 && s.length <= 160);
}

const MAX_GAPS = 5;
const QUOTE_MAX = 60;

function clip(s: string): string {
  return s.length <= QUOTE_MAX ? s : `${s.slice(0, QUOTE_MAX)}…`;
}

/**
 * 探测访谈缺口。只报告，不改写、不落盘、不问模型。
 *
 * shouldInterview 的触发：命中 ≥1 个无锚点泛化句即建议补料。
 * 门槛刻意低——它只是「建议先问」，不自动改变任何出稿行为；判据本身已经收窄到
 * 有明确信号词且无数字/专名/主体，单句触发不会把真人具体写作误报成缺材料。
 * `shouldChange` 单独报告（复用 isLowYieldRisk），两者并列供调用方决策。
 */
export function detectInterviewGaps(text: string): InterviewGapReport {
  const shouldChange = !isLowYieldRisk(text);
  const sentences = splitSentences(text);
  const gaps: InterviewGap[] = [];
  const usedKinds = new Set<GapKind>();
  let genericCount = 0;

  for (const s of sentences) {
    if (gaps.length >= MAX_GAPS) break;
    for (const rule of RULES) {
      if (usedKinds.has(rule.kind)) continue;
      const m = s.match(rule.re);
      if (!m) continue;
      if (rule.kind === "missing-actor" && HAS_ACTOR.test(s)) continue;
      if (!isGenericSentence(s)) continue;
      const signal = rule.signal(m as RegExpMatchArray);
      gaps.push({
        quote: clip(s),
        kind: rule.kind,
        signal,
        question: rule.question(signal),
      });
      usedKinds.add(rule.kind);
      genericCount++;
      break; // 一句只出一个问题，避免同一句被反复追问
    }
  }

  const shouldInterview = genericCount >= 1;
  const reason = shouldInterview
    ? `命中 ${genericCount} 类无锚点泛化句；${shouldChange ? "同时有套话可改，两手可并行" : "低收益风险稿，改写救不了缺材料"}`
    : "未发现无锚点的泛化句，无需补料";

  return {
    shouldInterview,
    shouldChange,
    gaps,
    reason,
    note:
      "缺口探测是离线规则模板，不是模型判断；只提示「哪里缺材料」，不替作者回答，" +
      "也不承诺改写后更像人或能过任何检测器。问题最多 5 条，跳过的问题请用【待补】标记，不要编造细节。",
  };
}
