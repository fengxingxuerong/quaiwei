/**
 * 长文去模板验收指标（P0-4）：模板标记密度 / 计数。
 *
 * 长文（尤其公文/调研）不能只看 detectAI.probability：基线常落在低位，
 * 且对骨架排比/段首公式化不敏感。这里提供可复核的确定性计数，供 CLI
 * report、回归脚本与人工验收对照。
 *
 * 独立成行的小节标题（如「三、下一步工作建议」）按骨架逐字保留，不参与
 * 改写目标选取，也不计入正文模板标记——否则会把受保护的标题词误报成残留。
 */

import { countColonTopicClauses, isHeadingLine } from "./long-targets.ts";

export interface TemplateMarkerCount {
  marker: string;
  count: number;
}

export interface TemplateMarkerStats {
  total: number;
  /** 每千可见字命中数（保留 1 位小数） */
  per1k: number;
  breakdown: TemplateMarkerCount[];
  /** 「主题：说明」式冒号并列句数（结构性残留，不计入 total；v0.9.95） */
  colonTopicClauses: number;
}

const TEMPLATE_MARKERS: { marker: string; re: RegExp; policy?: boolean }[] = [
  { marker: "首先", re: /首先/g },
  { marker: "其次", re: /其次/g },
  { marker: "最后", re: /最后/g },
  { marker: "一是", re: /一是/g },
  { marker: "二是", re: /二是/g },
  { marker: "三是", re: /三是/g },
  { marker: "四是", re: /四是/g },
  { marker: "五是", re: /五是/g },
  { marker: "一方面", re: /一方面/g },
  { marker: "另一方面", re: /另一方面/g },
  { marker: "不仅", re: /不仅/g },
  { marker: "与此同时", re: /与此同时/g },
  { marker: "此外", re: /此外/g },
  { marker: "值得注意的是", re: /值得注意的是/g },
  { marker: "综上所述", re: /综上所述/g },
  { marker: "总而言之", re: /总而言之/g },
  { marker: "总之", re: /总之/g },
  { marker: "由此可见", re: /由此可见/g },
  { marker: "紧紧围绕", re: /紧紧围绕/g },
  { marker: "持续加大", re: /持续加大/g },
  { marker: "不断完善", re: /不断完善/g },
  { marker: "取得…成效", re: /取得(?:了)?(?:阶段性|显著|明显)?(?:的)?成效/g },
  { marker: "下一步", re: /下一步/g },
  { marker: "将继续", re: /将继续/g },
  { marker: "坚定不移", re: /坚定不移/g },
  { marker: "以人民为中心", re: /以人民为中心/g, policy: true },
  { marker: "高质量发展", re: /高质量发展/g, policy: true },
  { marker: "切实", re: /切实/g },
  { marker: "深入推进", re: /深入推进/g },
];

/** 模板标记统计；opts.rewritePolicyTerms=false（学术/严谨体裁）时政策固定语不计入。 */
export function templateMarkerStats(
  text: string,
  opts?: { rewritePolicyTerms?: boolean },
): TemplateMarkerStats {
  const rewritePolicy = opts?.rewritePolicyTerms ?? true;
  const body = text
    .split(/\r?\n/)
    .filter((line) => !isHeadingLine(line))
    .join("\n");
  const visible = body.replace(/\s+/g, "").length;
  const breakdown: TemplateMarkerCount[] = [];
  let total = 0;
  for (const { marker, re, policy } of TEMPLATE_MARKERS) {
    if (policy && !rewritePolicy) continue;
    const count = (body.match(re) ?? []).length;
    if (count > 0) {
      breakdown.push({ marker, count });
      total += count;
    }
  }
  return {
    total,
    per1k: visible > 0 ? +((total * 1000) / visible).toFixed(1) : 0,
    breakdown,
    colonTopicClauses: countColonTopicClauses(body),
  };
}
