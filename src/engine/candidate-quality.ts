import { reviewRelations } from "./meaning";
import { quantityFacts } from "./number-fidelity";
import { REPLACE_VOCAB_CANDIDATES } from "./humanize-rules";
import { collapsePivotClauses } from "./pivot-collapse";
import { hasDenseFictionTells, rewriteFictionTells } from "./fiction-rewrite";

// 只取含义相对稳定的限制词。不能按单个「不」「未」计数（如「不仅」「未来」）。
const LOGIC_TERMS =
  /没有证据|尚无证据|无证据|尚不足以|不足以|并不能|不能|不得|不予|不允许|不应|不必|无法|并未|尚未|未能|未必|没有|禁止|严禁|不一定|不代表|不等于|不排除|不可能|不会|并非|不是|而非|不再|尚无|未发现|未证明|可能|是否|仅当|只有|只要|除非|否则|如果|一旦|方可|才能|至少|至多|不超过|不少于|不低于|不高于|导致|使得/g;

// 词表里少数口语化改写会带出「不能/不得/可能」字样（不容忽视→不能小看/不能马虎、不可或缺→不能缺、
// 不可否认→不得不承认、不容小觑→不能小看、打开想象空间→带来更多可能）。它们只是同一俗语的
// 口语改写，不是新增限制；比对限制词前把两边都归一回原短语，否则 bestOf 会把整篇候选误杀回原文
// （2026-12-28 实测：一段含「不容忽视」的 181 字 AI 套话，默认 8 候选择优全部被拒 → 界面原样退回）。
const PARAPHRASE_BACK: [RegExp, string][] = [
  [/不能小看|不能马虎|可不能小看/g, "不容忽视"],
  [/不能缺/g, "不可或缺"],
  [/不得不承认/g, "不可否认"],
  [/带来更多可能/g, "打开想象空间"],
];

function canonicalForConstraints(text: string): string {
  let out = text;
  for (const [re, to] of PARAPHRASE_BACK) out = out.replace(re, to);
  return out;
}

// 逐句记录限制词及其作用范围内的因果谓语。允许句子整体移动。
// 例如「无法确定 X 是否导致 Y」不能变成「无法确定 X。Y 导致 Z」。
function constraints(text: string): string {
  const keys: string[] = [];
  for (const clause of canonicalForConstraints(text).split(/[。！？!?；;\n]/)) {
    // 只核对原本出现在同一句中的条件搭配，避免两个词都保留但条件被切开。
    const necessary = clause.indexOf("只有");
    const sufficient = clause.indexOf("只要");
    if (necessary >= 0 && clause.lastIndexOf("才") > necessary) keys.push("只有…才");
    if (
      sufficient >= 0 &&
      Math.max(clause.lastIndexOf("就"), clause.lastIndexOf("便")) > sufficient
    )
      keys.push("只要…就");
    let qualifier = "";
    for (const term of clause.match(LOGIC_TERMS) ?? []) {
      if (term === "导致" || term === "使得") {
        keys.push(term + ":" + qualifier);
      } else {
        // 旧版把「并非 X，而是 Y」倒装成「是 Y，而非 X」（否定关系未变）；
        // 2026-12-21 起改成直接正面陈述 Y、删掉假对比 X，所以候选评审除原限制词外，
        // 也接受「源文先经同一翻案折叠后」的限制词集合（只允许这一种确定性删除）。
        qualifier = term === "并非" || term === "而非" ? "不是" : term;
        keys.push(qualifier);
      }
    }
  }
  return keys.sort().join("|");
}

function quantities(text: string): string {
  // 保留数量的重数。单纯核对数字会放过「12 万元 → 12 亿元」。
  const facts = quantityFacts(text).map(({ value, unit }) => value + ":" + unit);
  // 数值归一化会忽略正负号，单独比对带符号的数字。
  const signed = text.match(/[+＋−-]\s*\d+(?:\.\d+)?/g) ?? [];
  return facts
    .concat(signed.map((x) => x.replace(/\s/g, "")))
    .sort()
    .join("|");
}

// 只检查替换词表可能生成的紧邻复叠，避开原稿本来就有的「商量商量」等口语。
const substitutes = new Set(REPLACE_VOCAB_CANDIDATES.flatMap(([, words]) => words));
function repeated(text: string) {
  const hits = new Map<string, number>();
  for (const [, word] of text.matchAll(/([\u4e00-\u9fff]{2,4})\1/g)) {
    if (substitutes.has(word)) hits.set(word, (hits.get(word) ?? 0) + 1);
  }
  return hits;
}

/** 一篇原文只提取一次。高置信错误淘汰，疑似误切并列项仅降低候选优先级。 */
export function candidateReview(source: string) {
  const relationRisks = reviewRelations(source);
  const qualifiers = constraints(source);
  // 翻案折叠是唯一允许删限制词的确定性变换（且只删可安全折叠的假对比；双否定/含数字不动）。
  const collapsedQualifiers = constraints(collapsePivotClauses(source));
  // 第二十一轮：密集网文套式改写的确定性输出会收掉「不是A而是B」等模板，允许同一变换后的限制词集合。
  const fictionQualifiers = hasDenseFictionTells(source)
    ? constraints(rewriteFictionTells(source))
    : null;
  const amounts = quantities(source);
  const repeats = repeated(source);
  const items = new Set<string>();
  for (const [, left, right] of source.matchAll(
    /([\u4e00-\u9fff]{2})、(?=([\u4e00-\u9fff]{2}))/g,
  )) {
    items.add(left + right);
  }

  return (output: string): "reject" | "fragment" | "ok" => {
    if (output === source) return "ok";
    const outputQualifiers = constraints(output);
    if (
      (outputQualifiers !== qualifiers &&
        outputQualifiers !== collapsedQualifiers &&
        outputQualifiers !== fictionQualifiers) ||
      quantities(output) !== amounts ||
      relationRisks(output).length
    )
      return "reject";
    for (const [word, n] of repeated(output)) {
      if (n > (repeats.get(word) ?? 0)) return "reject";
    }
    if (items.size) {
      for (const [, left, right] of output.matchAll(
        /([\u4e00-\u9fff]{2})。\s*(?=([\u4e00-\u9fff]{2}))/g,
      )) {
        if (items.has(left + right)) return "fragment";
      }
    }
    return "ok";
  };
}
