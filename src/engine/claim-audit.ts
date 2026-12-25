/**
 * src/engine/claim-audit.ts —— 声明层审计（**只报告，一个字都不改**）
 *
 * 词表规则能抓「值得注意的是」，抓不到「业内人士普遍认为」「这标志着新时代」。
 * 本审计只做确定性线索检查：模糊归因、无证据拔高、开头复述、结尾升华、
 * 模型残留/占位符、假平衡。每条都带「保护条件」——命中不等于必须改。
 */

export type ClaimCode =
  | "vague-attribution"
  | "unsupported-escalation"
  | "opening-restatement"
  | "closing-escalation"
  | "source-residue"
  | "false-balance";

export type ClaimSeverity = "high" | "medium" | "low";

export interface ClaimIssue {
  code: ClaimCode;
  severity: ClaimSeverity;
  where: string;
  evidence: string;
  message: string;
  suggestion: string;
  /** 什么时候不能改；报告必须把它一起给出 */
  protection: string;
}

export interface ClaimAuditReport {
  issues: ClaimIssue[];
  stats: { chars: number; paragraphs: number; sentences: number };
  verdict: string;
}

const RE_VAGUE_ATTR =
  /业内人士|专家(?:表示|认为|指出)|研究表明|研究显示|调查显示|数据显示|普遍认为|众所周知|大家(?:都)?知道|行业(?:普遍|公认)|有观点认为/;
const RE_SOURCE =
  /https?:\/\/|doi:|《[^》]+》|20\d{2}\s*年|[\u4e00-\u9fa5A-Za-z]{2,20}(?:报告|研究|调查|论文|数据|白皮书|年报|统计|公告|文件)|[\u4e00-\u9fa5]{2,10}(?:大学|研究院|研究所|协会|中心|委员会|统计局|公司)/;
const RE_ESCALATION =
  /标志着|彰显了|折射出|开启了|里程碑|划时代|历史性|颠覆性|必然趋势|新时代|新篇章|深刻变革|全方位/;
const RE_CONCRETE = /\d|《[^》]+》|https?:\/\/|[\u4e00-\u9fa5]{2,10}(?:报告|研究|数据|文件)/;
const RE_OPENING =
  /^(?:本文将|下面(?:我们)?(?:将)?(?:从|分|介绍|讨论)|基于你的需求|当我们谈论|在.{0,20}背景下|随着.{0,20}(?:发展|到来))/;
const RE_CLOSING = /总之|综上所述|总而言之|归根结底/;
const RE_FUTURE = /未来可期|相信|必将|让我们|携手|共同|新篇章|更大贡献|注入.{0,8}动力/;
const RE_RESIDUE =
  /作为(?:一个)?AI|知识截止|截止到20\d{2}|\[待补(?:充)?|待补链接|TODO|TBD|https?:\/\/example\.com/i;
const RE_BALANCE = /机遇与挑战并存|挑战与机遇并存|既要.{0,30}又要|一方面.{0,60}另一方面/;
const RE_ACTION = /已经|计划|将(?:在|于|会)?|完成|落地|预算|负责人|截止|下一步|\d/;

const clip = (s: string, n = 46): string => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, n)}…`;
};

const paragraphsOf = (text: string): string[] =>
  text
    .replace(/\r\n?/g, "\n")
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter((p) => p && !/^#{1,6}\s/.test(p) && !/^[>|]/.test(p));

const sentencesOf = (text: string): string[] =>
  text
    .split(/(?<=[。！？!?；;])|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

function hasSource(sentence: string): boolean {
  return RE_SOURCE.test(sentence) || RE_CONCRETE.test(sentence);
}

/**
 * 只做报告，不返回改写建议以外的内容。阈值是启发式的，不声称是概率。
 */
export function auditClaims(text: string): ClaimAuditReport {
  const paragraphs = paragraphsOf(text);
  const sentences = sentencesOf(text);
  const issues: ClaimIssue[] = [];
  const add = (issue: ClaimIssue) => issues.push(issue);

  const paraHasSource = (p: string) => RE_SOURCE.test(p);
  const sentenceHasSource = (s: string) => hasSource(s);

  paragraphs.forEach((p, pi) => {
    const where = `第 ${pi + 1} 段`;
    const sents = sentencesOf(p);

    for (const s of sents) {
      if (RE_RESIDUE.test(s)) {
        add({
          code: "source-residue",
          severity: "high",
          where,
          evidence: clip(s),
          message: "疑似模型残留/占位符/无效链接",
          suggestion: "回到原文核实；缺内容就标【待补】，不要代填。",
          protection: "教学变量、用户要求保留的模板槽位不报。",
        });
        continue;
      }
      if (RE_VAGUE_ATTR.test(s) && !sentenceHasSource(s) && !paraHasSource(p)) {
        add({
          code: "vague-attribution",
          severity: "medium",
          where,
          evidence: clip(s),
          message: "模糊归因/假共识：没有可核对来源",
          suggestion: "补来源、机构、年份或删掉归因；不要替作者补一个来源。",
          protection: "句内或同段有机构/报告/年份/链接时不报；真实引语保留。",
        });
      }
      if (RE_ESCALATION.test(s) && !hasSource(s) && !RE_CONCRETE.test(s)) {
        add({
          code: "unsupported-escalation",
          severity: "medium",
          where,
          evidence: clip(s),
          message: "无证据拔高：从普通事实跳到里程碑/新时代",
          suggestion: "把事实和评价分开；评价保留，但不要替作者加码。",
          protection: "有具体数字、来源或作者明确评价时不报。",
        });
      }
    }
  });

  const first = paragraphs[0];
  if (first && RE_OPENING.test(first.trim())) {
    add({
      code: "opening-restatement",
      severity: "low",
      where: "第 1 段",
      evidence: clip(first),
      message: "开头先复述任务/铺垫背景，正文还没开始",
      suggestion: "直接进入事实、问题或结论；背景只在解释后文条件时保留。",
      protection: "摘要、演讲导读、真实背景条件保留。",
    });
  }

  const last = paragraphs[paragraphs.length - 1];
  if (last) {
    if (RE_CLOSING.test(last) && RE_FUTURE.test(last)) {
      add({
        code: "closing-escalation",
        severity: "medium",
        where: `第 ${paragraphs.length} 段`,
        evidence: clip(last),
        message: "结尾复述后再升华/号召，没有新增结论或行动",
        suggestion: "停在最后一个有信息的事实、判断或行动上。",
        protection: "正式总结、行动项、真实展望保留。",
      });
    }
    if (RE_BALANCE.test(last) && !RE_ACTION.test(last)) {
      add({
        code: "false-balance",
        severity: "low",
        where: `第 ${paragraphs.length} 段`,
        evidence: clip(last),
        message: "假平衡：只写「既要又要/机遇挑战」，没有真实冲突或行动",
        suggestion: "补真实条件、代价和下一步；没有就删掉平衡套话。",
        protection: "真实权衡、计划或行动保留。",
      });
    }
  }

  const rank: Record<ClaimSeverity, number> = { high: 0, medium: 1, low: 2 };
  issues.sort((a, b) => rank[a.severity] - rank[b.severity]);
  const high = issues.filter((x) => x.severity === "high").length;
  const medium = issues.filter((x) => x.severity === "medium").length;
  return {
    issues,
    stats: {
      chars: text.replace(/\s/g, "").length,
      paragraphs: paragraphs.length,
      sentences: sentences.length,
    },
    verdict: issues.length
      ? `声明层 ${issues.length} 处待核对（high ${high} / medium ${medium}）`
      : "未发现声明层问题",
  };
}

export function formatClaimAudit(r: ClaimAuditReport): string {
  const lines = [
    `声明审计：${r.stats.chars} 字 · ${r.stats.paragraphs} 段 · ${r.stats.sentences} 句`,
    `结论：${r.verdict}`,
  ];
  for (const x of r.issues) {
    lines.push(
      `  ${x.severity === "high" ? "⚠" : "·"} [${x.code}] ${x.where}：${x.message}`,
      `      证据：${x.evidence}`,
      `      保护：${x.protection}`,
      `      方向：${x.suggestion}`,
    );
  }
  lines.push("（只报告，未改动任何字。是否修改由人决定。）");
  return lines.join("\n");
}
