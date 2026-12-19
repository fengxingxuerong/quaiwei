/**
 * 趣AI味 · 事实锁（fact lock）· v0.9.97 候选
 *
 * 目的：给「原文 ↔ 改写稿」做一次**双向、分类型、确定性**的事实对照，只作报告，
 * 不参与任何判定（不改 aiScore / localHardGate / processCandidate / 默认出稿）。
 *
 * 为什么单独做一层：既有 `checkFidelityLocal` 是数字/英文术语的**精确多重集**比对，
 * 两个已知缺口——① 看不见「新增」（office-humanizer 实测完整 skill 添加 3/15，
 * verify 循环看不见，因为它只查原文 token 有没有留下）；② 把同义写法当丢事实
 * （尚未→还没、70%→七成、20:00→晚上8点）。本模块补的是观察面，不是门禁。
 *
 * 口径边界（必读）：
 * - 纯字符串 + 固定词表，无模型、无语义推理；名词/引语/因果**不在覆盖范围**。
 * - 强度分组是规则词表，不是语义判断；跨组才叫 strengthChanged，同组替换记 synonymNormalized。
 * - 按「规范值多重集」比对，不按位置；数量不等时无法配对，退回差分。
 * - 结果里的 major/minor 是**提示分级**，不是否决建议；任何调用方都不得据此拦截出稿。
 *
 * 依据：docs/竞品-材料层与保真审计调研-2026-12-19.md（work-humanizer 的确定性清单 +
 * 双向事实审计；office-humanizer 的 minor/major 与添加类型；humanizer-ru 的 fact lock
 * 维度 who / certainty / conditions / numbers with units）。
 */

export type FactKind = "number" | "date" | "qualifier" | "commitment" | "caveat";
export type FactStatus = "kept" | "dropped" | "strengthChanged" | "added";
export type FactSeverity = "major" | "minor";

export interface FactLockItem {
  kind: FactKind;
  /** 归一化后的规范值，同义写法收敛到同一个 key */
  value: string;
  /** 原文中的字面写法（added 项为 undefined） */
  from?: string;
  /** 改写稿中的字面写法（dropped 项为 undefined） */
  to?: string;
  status: FactStatus;
  severity: FactSeverity;
  detail: string;
}

export interface FactLockSummary {
  kept: number;
  dropped: number;
  strengthChanged: number;
  added: number;
  /** 同义写法被归一、未误报为丢事实的次数 */
  synonymNormalized: number;
  major: number;
  minor: number;
}

export interface FactLockResult {
  items: FactLockItem[];
  summary: FactLockSummary;
  note: string;
}

/* ----------------------------- 归一化 ----------------------------- */

const CN_DIGITS: Record<string, string> = {
  零: "0",
  一: "1",
  二: "2",
  两: "2",
  三: "3",
  四: "4",
  五: "5",
  六: "6",
  七: "7",
  八: "8",
  九: "9",
  十: "10",
};

/** 中文数字串 → 阿拉伯数字（只处理两位的十/十几/几十，够覆盖「七成」「二十」这类） */
function cnToNumber(s: string): string | null {
  if (/^\d+$/.test(s)) return s;
  if (s === "十") return "10";
  // Record<string,string> 索引结果是 string，算术前必须显式转数字（pre-commit 的 tsc 抓到）
  const digitAt = (i: number): number => Number(CN_DIGITS[s[i]]);
  if (/^十[一二三四五六七八九]$/.test(s)) return String(10 + digitAt(1));
  if (/^[二三四五六七八九]十$/.test(s)) return String(digitAt(0) * 10);
  if (/^[二三四五六七八九]十[一二三四五六七八九]$/.test(s)) {
    return String(digitAt(0) * 10 + digitAt(2));
  }
  if (/^[零一二两三四五六七八九]$/.test(s)) return CN_DIGITS[s];
  return null;
}

/** 数字写法归一：去千分位；百分之七十/七成 → 70%；晚上8点 → 20:00。
 *  与既有 number fidelity「只查数量型、不校验单位」的口径保持一致。 */
export function normalizeNumber(raw: string): string {
  const s = raw.replace(/[,，]/g, "");
  const pct = s.match(/^百分之(.+)$/);
  if (pct) {
    const n = cnToNumber(pct[1]);
    if (n) return `${n}%`;
  }
  const tenth = s.match(/^([一二两三四五六七八九十]+)成$/);
  if (tenth) {
    const n = cnToNumber(tenth[1]);
    if (n) return `${Number(n) * 10}%`;
  }
  if (s === "一半") return "50%";
  const clock = s.match(/^(上午|早上|中午|下午|晚上)(\d{1,2})点$/);
  if (clock) {
    const h = Number(clock[2]);
    const hour = clock[1] === "下午" || clock[1] === "晚上" ? (h % 12) + 12 : h;
    return `${String(hour).padStart(2, "0")}:00`;
  }
  return s.replace(/^0+(?=\d)/, "");
}

/* ----------------------------- 强度词分组 ----------------------------- */

type StrengthGroup = "hedge" | "pending" | "certain";

interface StrengthTerm {
  word: string;
  group: StrengthGroup;
}

/** 确定程度词表：同组替换 = 同义；跨组替换 = 强度变化。
 *  收词刻意窄：只收能改变承诺/事实强度的，不收纯语气副词（「其实/确实」不进）。 */
const STRENGTH_TERMS: StrengthTerm[] = [
  // hedge：说法留有余地
  ...[
    "可能",
    "或许",
    "大概",
    "大约",
    "估计",
    "预计",
    "有望",
    "似乎",
    "通常",
    "一般",
    "部分",
    "局部",
    "有些",
    "一定程度上",
    "有可能",
  ].map((word) => ({ word, group: "hedge" as const })),
  // pending：还没发生 / 只是安排
  ...["尚未", "还没", "还未", "未完成", "尚未完成", "计划", "拟", "待定", "下一版推出"].map(
    (word) => ({ word, group: "pending" as const }),
  ),
  // certain：说死了
  ...[
    "一定",
    "必然",
    "必定",
    "肯定",
    "确保",
    "保证",
    "已经",
    "已完成",
    "全部",
    "所有",
    "确定",
    "无疑",
    "必将",
  ].map((word) => ({ word, group: "certain" as const })),
];

const STRENGTH_BY_WORD = new Map(STRENGTH_TERMS.map((t) => [t.word, t.group]));

/** 长词优先，避免「未完成」先命中「未」造成重复计数 */
const STRENGTH_RE = new RegExp(
  STRENGTH_TERMS.map((t) => t.word)
    .sort((a, b) => b.length - a.length)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
    .join("|"),
  "g",
);

/** 承诺/义务句式：与强度词分开，避免同一个词记两类 */
const COMMITMENT_RE =
  /我们会|我们将|我们承诺|我们保证|承诺会|承诺将|保证会|保证将|有义务|必须|应当|负责/g;
/** 条件/例外：改变结论适用范围 */
const CAVEAT_RE = /如果|除非|仅限|前提是|条件是|除外|但不代表|并不意味着|在.{1,12}情况下/g;
const DATE_RE = /\d{4}[-年/.]\d{1,2}[-月/.]\d{1,2}日?|\d{1,2}月\d{1,2}日/g;
// 顺序要紧：24 小时制时钟必须先于普通数字，否则「20:00」会被拆成 20 和 00 两个独立数量。
const NUMBER_RE =
  /\d{1,2}:\d{2}|[一二两三四五六七八九十]+成|百分之[一二两三四五六七八九十]+|一半|(?:上午|早上|中午|下午|晚上)\d{1,2}点|\d+(?:[,，]\d{3})*(?:\.\d+)?%?/g;

/* ----------------------------- 抽取 ----------------------------- */

interface Extracted {
  kind: FactKind;
  value: string;
  raw: string;
  group?: StrengthGroup;
}

/** 抽取时先占住日期区间，数字不再重复收同一段（否则「2026-12-19」会同时记 number 和 date） */
function extract(text: string): Extracted[] {
  const out: Extracted[] = [];
  const dateRanges: Array<[number, number]> = [];
  for (const m of text.matchAll(DATE_RE)) {
    const start = m.index ?? 0;
    dateRanges.push([start, start + m[0].length]);
    out.push({ kind: "date", value: m[0].replace(/[年月./]/g, "-").replace(/日$/, ""), raw: m[0] });
  }
  const inDate = (i: number) => dateRanges.some(([a, b]) => i >= a && i < b);
  for (const m of text.matchAll(NUMBER_RE)) {
    const start = m.index ?? 0;
    if (inDate(start)) continue;
    out.push({ kind: "number", value: normalizeNumber(m[0]), raw: m[0] });
  }
  for (const m of text.matchAll(STRENGTH_RE)) {
    out.push({
      kind: "qualifier",
      value: `${STRENGTH_BY_WORD.get(m[0]) ?? "hedge"}:${m[0]}`,
      raw: m[0],
      group: STRENGTH_BY_WORD.get(m[0]),
    });
  }
  for (const m of text.matchAll(COMMITMENT_RE))
    out.push({ kind: "commitment", value: m[0], raw: m[0] });
  for (const m of text.matchAll(CAVEAT_RE)) out.push({ kind: "caveat", value: m[0], raw: m[0] });
  return out;
}

/** 同强度组内归一化：比较时不看具体词，只看组（尚未/还没/未完成 视为同一个值） */
function keyOf(x: Extracted): string {
  return x.kind === "qualifier" ? `qualifier:${x.group ?? "hedge"}` : `${x.kind}:${x.value}`;
}

function multiset(items: Extracted[]): Map<string, Extracted[]> {
  const m = new Map<string, Extracted[]>();
  for (const x of items) {
    const k = keyOf(x);
    const arr = m.get(k);
    if (arr) arr.push(x);
    else m.set(k, [x]);
  }
  return m;
}

const MAJOR_KINDS = new Set<FactKind>(["number", "date", "commitment", "caveat"]);

function severityOf(kind: FactKind): FactSeverity {
  return MAJOR_KINDS.has(kind) ? "major" : "minor";
}

/* ----------------------------- 主入口 ----------------------------- */

/**
 * 双向事实锁。只报告，不判定。
 *
 * 示例：
 *   buildFactLock("尚未完成测试", "还没完成测试")  → kept + synonymNormalized:1
 *   buildFactLock("可能缩减 15%", "一定会缩减 15%") → strengthChanged: hedge→certain
 *   buildFactLock("3 家供应商", "这几家供应商")     → dropped number + added caveat 型描述
 *   buildFactLock("已上线", "已上线，且优先级最高")  → added（新增断言，既有 verify 看不见）
 */
export function buildFactLock(original: string, rewritten: string): FactLockResult {
  const src = extract(original);
  const dst = extract(rewritten);
  const a = multiset(src);
  const b = multiset(dst);
  const items: FactLockItem[] = [];
  let synonymNormalized = 0;

  // ① 保留 + 同义归一：两边都在，按 min(次数) 配对
  const pairedSrc = new Map<string, number>();
  const pairedDst = new Map<string, number>();
  for (const [k, list] of a) {
    const n = Math.min(list.length, b.get(k)?.length ?? 0);
    if (!n) continue;
    pairedSrc.set(k, n);
    pairedDst.set(k, n);
    const srcWords = new Set(list.slice(0, n).map((x) => x.raw));
    const dstWords = new Set((b.get(k) ?? []).slice(0, n).map((x) => x.raw));
    const changed = [...srcWords].filter((w) => !dstWords.has(w)).length;
    synonymNormalized += changed;
    for (let i = 0; i < n; i++) {
      items.push({
        kind: list[0].kind,
        value: k,
        from: list[i].raw,
        to: (b.get(k) ?? [])[i].raw,
        status: "kept",
        severity: "minor",
        detail:
          changed && list[0].kind === "qualifier"
            ? "同强度组内替换，不算确定程度变化"
            : "两侧均存在",
      });
    }
  }

  // ② 强度变化：原文 qualifier 少了、改写 qualifier 多了，且组不同 → 合并成一条
  const srcQual = [...a].filter(([k]) => k.startsWith("qualifier:"));
  const dstQual = [...b].filter(([k]) => k.startsWith("qualifier:"));
  const usedDstGroups = new Set<string>();
  for (const [k, list] of srcQual) {
    const have = list.length - (pairedSrc.get(k) ?? 0);
    if (have <= 0) continue;
    const target = dstQual.find(
      ([k2, l2]) => k2 !== k && !usedDstGroups.has(k2) && l2.length - (pairedDst.get(k2) ?? 0) > 0,
    );
    if (!target) continue;
    usedDstGroups.add(target[0]);
    const from = list[list.length - 1];
    const to = target[1][target[1].length - 1];
    items.push({
      kind: "qualifier",
      value: `${from.group ?? "hedge"}→${to.group ?? "hedge"}`,
      from: from.raw,
      to: to.raw,
      status: "strengthChanged",
      severity: "major",
      detail: `确定程度变化：${from.group ?? "hedge"} → ${to.group ?? "hedge"}（原文强度必须原样保留）`,
    });
  }

  // ③ 丢失：原文有、改写无（扣掉已配对与已合并成 strengthChanged 的）
  for (const [k, list] of a) {
    let remain = list.length - (pairedSrc.get(k) ?? 0);
    if (!remain) continue;
    if (k.startsWith("qualifier:")) {
      const merged = items.filter(
        (i) =>
          i.status === "strengthChanged" &&
          i.from &&
          STRENGTH_BY_WORD.get(i.from) !== undefined &&
          `qualifier:${STRENGTH_BY_WORD.get(i.from)}` === k,
      ).length;
      remain -= merged;
    }
    for (let i = 0; i < remain; i++) {
      const x = list[list.length - 1 - i];
      items.push({
        kind: x.kind,
        value: k,
        from: x.raw,
        status: "dropped",
        severity: severityOf(x.kind),
        detail:
          x.kind === "qualifier"
            ? "原文的确定程度/条件限定在改写稿中消失"
            : "原文该项在改写稿中找不到对应",
      });
    }
  }

  // ④ 新增：改写有、原文无（这是既有精确 token 门禁看不见的那一半）
  for (const [k, list] of b) {
    let remain = list.length - (pairedDst.get(k) ?? 0);
    if (!remain) continue;
    if (k.startsWith("qualifier:")) {
      const merged = items.filter(
        (i) =>
          i.status === "strengthChanged" &&
          i.to &&
          STRENGTH_BY_WORD.get(i.to) !== undefined &&
          `qualifier:${STRENGTH_BY_WORD.get(i.to)}` === k,
      ).length;
      remain -= merged;
    }
    for (let i = 0; i < remain; i++) {
      const x = list[list.length - 1 - i];
      items.push({
        kind: x.kind,
        value: k,
        to: x.raw,
        status: "added",
        severity: severityOf(x.kind),
        detail:
          x.kind === "qualifier"
            ? "改写稿新增了原文没有的确定程度/条件限定"
            : "改写稿出现原文没有的该项（可能是新增断言）",
      });
    }
  }

  const summary: FactLockSummary = {
    kept: items.filter((i) => i.status === "kept").length,
    dropped: items.filter((i) => i.status === "dropped").length,
    strengthChanged: items.filter((i) => i.status === "strengthChanged").length,
    added: items.filter((i) => i.status === "added").length,
    synonymNormalized,
    major: items.filter((i) => i.severity === "major" && i.status !== "kept").length,
    minor: items.filter((i) => i.severity === "minor" && i.status !== "kept").length,
  };

  return {
    items,
    summary,
    note:
      "事实锁只作观察报告，不参与任何门禁或出稿判定。纯字符串 + 固定词表，无语义推理；" +
      "名词、引语、因果关系与「新增叙述但无上述六类标记」的情况不在覆盖范围。" +
      "同强度组内的替换已归一，不报为丢失。major/minor 是提示分级，不是否决建议。",
  };
}
