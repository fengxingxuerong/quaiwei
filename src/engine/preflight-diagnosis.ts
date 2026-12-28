/**
 * 改前诊断（preflight diagnosis）：先告诉用户「哪里像 AI、为什么、建议怎么改」，
 * 再决定要不要动稿。对标 lieflat 的「先报告后改写」，但只做 6 个可解释信号，
 * 不追求 100+ 指标，也不假装是检测器。
 *
 * 数据全部来自本地确定性统计：aiScore / templateMarkerStats / 标点 / 段落结构。
 * 不调用 LLM，不读外部检测器，不落盘。
 */
import { FORMULAIC } from "./detect-lexicon.ts";
import { aiScore, type ScoreBreakdown } from "./humanize-metrics.ts";
import { templateMarkerStats, type TemplateMarkerStats } from "./long-metrics.ts";

export type DiagnosisLevel = "ok" | "watch" | "risk";
export type DiagnosisAction = "skip" | "light" | "standard" | "deep";

export interface DiagnosisSignal {
  key: string;
  label: string;
  value: string;
  level: DiagnosisLevel;
  detail: string;
  advice: string;
}

export interface DiagnosisExample {
  reason: string;
  sentence: string;
}

export interface PunctuationStats {
  colon: number;
  dash: number;
  semicolon: number;
  exclamation: number;
  per1k: number;
}

export interface StructureStats {
  paragraphs: number;
  headings: number;
  listItems: number;
  visibleChars: number;
}

export interface PreflightDiagnosis {
  score: number;
  band: "低" | "临界" | "高";
  breakdown: ScoreBreakdown;
  template: TemplateMarkerStats;
  punctuation: PunctuationStats;
  structure: StructureStats;
  signals: DiagnosisSignal[];
  examples: DiagnosisExample[];
  action: { id: DiagnosisAction; intensity: number; label: string; reason: string };
  caveat: string;
}

const visibleLen = (text: string) => text.replace(/\s+/g, "").length;
const per1k = (n: number, chars: number) => (chars > 0 ? +((n * 1000) / chars).toFixed(1) : 0);

function countPunctuation(text: string): PunctuationStats {
  const colon = (text.match(/：/g) ?? []).length;
  const dash = (text.match(/——/g) ?? []).length;
  const semicolon = (text.match(/；/g) ?? []).length;
  const exclamation = (text.match(/[!！]/g) ?? []).length;
  return {
    colon,
    dash,
    semicolon,
    exclamation,
    per1k: per1k(colon + dash + semicolon, visibleLen(text)),
  };
}

function countStructure(text: string): StructureStats {
  const lines = text.split(/\r?\n/);
  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim()).length;
  const headings = lines.filter((l) => /^#{1,6}\s+/.test(l)).length;
  const listItems = lines.filter((l) => /^\s*(?:[-*+]|\d+[.)])\s+/.test(l)).length;
  return { paragraphs, headings, listItems, visibleChars: visibleLen(text) };
}

/**
 * 「首先/其次/最后」在正常叙事里也常见（“最后一个会”），不能像模板统计那样
 * 见词就算。诊断口径只认它们后面紧跟逗号/冒号/分号的模板用法，避免把
 * 干净短文的“最后”误报成 AI 模板。
 */
const AMBIGUOUS_TEMPLATE = new Set(["首先", "其次", "最后"]);

function effectiveTemplate(text: string, raw: TemplateMarkerStats): TemplateMarkerStats {
  const breakdown = raw.breakdown
    .map((b) => ({
      marker: b.marker,
      count: AMBIGUOUS_TEMPLATE.has(b.marker)
        ? (text.match(new RegExp(`${b.marker}[，,：:；;]`, "g")) ?? []).length
        : b.count,
    }))
    .filter((b) => b.count > 0);
  const total = breakdown.reduce((n, b) => n + b.count, 0);
  const visible = visibleLen(text);
  return {
    total,
    per1k: per1k(total, visible),
    breakdown,
    colonTopicClauses: raw.colonTopicClauses,
  };
}

function findExamples(text: string, template: TemplateMarkerStats): DiagnosisExample[] {
  const sentences = text
    .split(/(?<=[。！？!?])|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 8);
  const templateNames = template.breakdown.map((b) => b.marker);
  const out: DiagnosisExample[] = [];
  const seen = new Set<string>();
  for (const sentence of sentences) {
    if (out.length >= 3) break;
    if (seen.has(sentence)) continue;
    let reason = "";
    for (const p of FORMULAIC) {
      try {
        const m = new RegExp(p).exec(sentence);
        if (m) {
          reason = `套话「${m[0]}」`;
          break;
        }
      } catch {
        // 词表里的正则理论上都合法；单条坏模式不应拖垮整个诊断
      }
    }
    if (!reason) {
      const t = templateNames.find((name) => sentence.includes(name));
      if (t) reason = `模板标记「${t}」`;
    }
    if (!reason) continue;
    seen.add(sentence);
    out.push({ reason, sentence: sentence.slice(0, 120) });
  }
  return out;
}

function signal(
  key: string,
  label: string,
  value: string,
  level: DiagnosisLevel,
  detail: string,
  advice: string,
): DiagnosisSignal {
  return { key, label, value, level, detail, advice };
}

function chooseAction(
  score: number,
  template: TemplateMarkerStats,
  burstiness: number,
  punctPer1k: number,
): PreflightDiagnosis["action"] {
  if (score >= 30 || template.per1k >= 8 || punctPer1k >= 12) {
    return {
      id: "deep",
      intensity: 0.9,
      label: "深改",
      reason: "代理分/模板密度/标点密度至少一项在高位，建议 0.9 强度并逐句复核。",
    };
  }
  if (score < 10 && template.total === 0) {
    return {
      id: "skip",
      intensity: 0.4,
      label: "先别改",
      reason: "代理分低、模板标记为 0；先人工确认是否真需要改，避免把正常文字改坏。",
    };
  }
  if (score >= 18 || template.total > 0 || burstiness < 0.48) {
    return {
      id: "standard",
      intensity: 0.7,
      label: "标准",
      reason: "有明确 AI 痕迹，但没到重写程度；建议 0.7 强度，先删模板句再调句长。",
    };
  }
  return {
    id: "light",
    intensity: 0.55,
    label: "轻改",
    reason: "只有少量痕迹；建议 0.55 强度，小步改，改完对照原文。",
  };
}

export function diagnoseBeforeRewrite(text: string): PreflightDiagnosis {
  const breakdown = aiScore(text);
  const template = effectiveTemplate(text, templateMarkerStats(text));
  const punctuation = countPunctuation(text);
  const structure = countStructure(text);
  const score = breakdown.score;
  const band: PreflightDiagnosis["band"] = score >= 30 ? "高" : score >= 28 ? "临界" : "低";

  const signals: DiagnosisSignal[] = [
    signal(
      "score",
      "本地代理分",
      `${score}/100（${band}）`,
      score >= 30 ? "risk" : score >= 28 ? "watch" : "ok",
      `套话命中 ${breakdown.formulaicHits} 处；这只是本地词表代理分，不是 AI 检测器。`,
      score >= 30 ? "先处理套话和模板句，再复测。" : "不要为了压分硬改；以读起来是否自然为准。",
    ),
    signal(
      "rhythm",
      "句长节奏",
      `变异系数 ${breakdown.burstiness}`,
      breakdown.burstiness < 0.48 ? "risk" : breakdown.burstiness < 0.55 ? "watch" : "ok",
      `${breakdown.sentenceCount} 句，平均 ${breakdown.avgLen} 字；越低越像均匀排布。`,
      breakdown.burstiness < 0.55
        ? "挑 2–3 处把长句拆短/短句合并，不要全篇机械改句长。"
        : "节奏正常，不必为了‘参差’硬拆句。",
    ),
    signal(
      "template",
      "模板标记",
      `${template.total} 处（${template.per1k}/千字）`,
      template.per1k >= 8 ? "risk" : template.total > 0 ? "watch" : "ok",
      template.breakdown.length
        ? `主要是：${template.breakdown
            .slice(0, 6)
            .map((b) => `${b.marker}×${b.count}`)
            .join("、")}`
        : "没有命中‘首先/其次/综上所述’这类模板标记。",
      template.total > 0 ? "优先删总结句和序号壳，保留事实与论证。" : "无需处理。",
    ),
    signal(
      "punct",
      "标点密度",
      `${punctuation.per1k}/千字`,
      punctuation.per1k >= 12 ? "risk" : punctuation.per1k >= 8 ? "watch" : "ok",
      `冒号 ${punctuation.colon}、破折号 ${punctuation.dash}、分号 ${punctuation.semicolon}、感叹号 ${punctuation.exclamation}。`,
      punctuation.per1k >= 8 ? "冒号/破折号改句号要克制；一句话能说完就别拆成三句。" : "标点正常。",
    ),
    signal(
      "structure",
      "段落结构",
      `${structure.paragraphs} 段 / ${structure.headings} 个标题 / ${structure.listItems} 个列表项`,
      structure.visibleChars > 1200 && structure.paragraphs < 4 ? "watch" : "ok",
      structure.visibleChars > 1200 && structure.paragraphs < 4
        ? `可见字 ${structure.visibleChars}；段落偏少，长文容易整块。`
        : `可见字 ${structure.visibleChars}；段落数量正常。`,
      structure.visibleChars > 1200 && structure.paragraphs < 4
        ? "按语义断成 4–6 段，不要按字数机械切。"
        : "结构正常。",
    ),
  ];

  const action =
    structure.visibleChars === 0
      ? {
          id: "skip" as const,
          intensity: 0.4,
          label: "先别改",
          reason: "输入没有可见正文；先给稿子，再诊断。",
        }
      : chooseAction(score, template, breakdown.burstiness, punctuation.per1k);
  return {
    score,
    band,
    breakdown,
    template,
    punctuation,
    structure,
    signals,
    examples: findExamples(text, template),
    action,
    caveat: "改前诊断是本地结构检查，不判断事实真假，也不等于 AI 检测结果；改完仍需人工复核。",
  };
}

export function formatDiagnosis(d: PreflightDiagnosis, label = "输入"): string {
  const lines = [
    `改前诊断 · ${label}`,
    `代理分 ${d.score}/100（${d.band}）｜${d.breakdown.sentenceCount} 句｜均长 ${d.breakdown.avgLen} 字｜节奏 ${d.breakdown.burstiness}`,
    "",
    ...d.signals.map(
      (s) =>
        `[${s.level === "risk" ? "!" : s.level === "watch" ? "·" : "✓"}] ${s.label}：${s.value} — ${s.detail}`,
    ),
    "",
    `建议：${d.action.label}（强度 ${d.action.intensity}）`,
    `理由：${d.action.reason}`,
  ];
  if (d.examples.length) {
    lines.push("", "先看这几句：");
    d.examples.forEach((e, i) => lines.push(`${i + 1}. [${e.reason}] ${e.sentence}`));
  }
  lines.push("", d.caveat);
  return lines.join("\n");
}
