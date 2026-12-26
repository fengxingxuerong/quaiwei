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
  | "false-balance"
  | "register-mismatch"
  | "citation-lost"
  | "citation-added"
  | "citation-drift"
  | "citation-unbound"
  | "certainty-strengthened"
  | "certainty-weakened"
  | "polarity-flipped";

export interface ClaimAuditOptions {
  /** 可选：拿改写稿对照，检查引用标记是否丢失/新增/漂移，以及证据强度是否翻转 */
  against?: string;
  /**
   * `text` 的角色。默认 `text-is-original`（CLI/MCP：text=原稿，against=改写稿）；
   * Web 审现成产出时传 `text-is-rewrite`（text=产出，against=原稿），
   * 否则“丢失/新增/强度方向”会全反。
   */
  direction?: "text-is-original" | "text-is-rewrite";
}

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
const RE_CUSTOMER =
  /亲[，,！!]|宝子|小可爱|感谢您的耐心等待|为您服务|么么哒|希望(?:能)?帮到您|五星好评/;
const RE_MARKETING = /赋能|闭环|引爆|种草|天花板|王炸|颠覆|降维打击|流量密码|破圈/;
const RE_TECH = /API|SDK|CLI|参数|部署|依赖|版本|报错|接口|配置|安装/;
const RE_INSTRUCTION = /请(?:大家|您|各)|步骤|点击|安装|配置|回执|于.{0,12}前/;
const RE_FORMAL = /本文|本研究|数据|政策|办法|通知|报告|综上|依据|条款/;
const RE_COLLOQUIAL = /说白了|其实|真的|搞|咋|啥|挺|吧|啊|嘛|玩意儿/g;
const RE_REFERENCE_SECTION = /(?:^|\n)\s*(?:参考文献|引用文献|参考资料|references?)\s*(?:\n|$)/im;
const RE_CITATION =
  /\[\d{1,3}(?:\s*[-,–]\s*\d{1,3})*\]|【[^】\n]{1,20}】|\\cite\{[^}\n]+\}|\([A-Za-z\u4e00-\u9fa5][^()\n]{0,30},\s*(?:19|20)\d{2}[a-z]?\)/g;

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

function citationCounts(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const m of text.matchAll(RE_CITATION)) {
    const key = m[0].replace(/\s/g, "");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function citationSentence(text: string, marker: string): string {
  return sentencesOf(text).find((s) => s.replace(/\s/g, "").includes(marker)) ?? "";
}

function normForOverlap(s: string): string {
  return s.replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, "").toLowerCase();
}

function grams4(s: string): Set<string> {
  const t = normForOverlap(s);
  const out = new Set<string>();
  for (let i = 0; i + 4 <= t.length; i++) out.add(t.slice(i, i + 4));
  return out;
}

function overlap(a: string, b: string): number {
  const x = grams4(a);
  const y = grams4(b);
  if (!x.size || !y.size) return 0;
  let hit = 0;
  for (const g of x) if (y.has(g)) hit++;
  return hit / (x.size + y.size - hit);
}

/**
 * 确定性「证据强度」对照：只抓明确的弱→强/强→弱翻转，不做语义推断。
 * 只报告，不进入改写或守卫；同一句必须先在改写稿里找到足够重合的承接句。
 */
const RE_CERTAINTY_NEGATED = /尚未|还没|还未|未完成|未上线|未发布|未通过|未落地|未能|没有完成/;
const RE_CERTAINTY_HEDGE =
  /可能|也许|或许|大概|恐怕|有望|未必|不一定|通常|一般而言|多数情况下|视.{0,8}而定|取决于/;
const RE_CERTAINTY_PLAN = /计划|拟|打算|预计|将于|将在/;
const RE_CERTAINTY_PARTIAL = /部分|个别|少数|一些|局部/;
const RE_CERTAINTY_UNIVERSAL = /全部|所有|普遍|一律|全都|无一例外|均(?:已|为|是)/;
const RE_CERTAINTY_OBLIGATION = /必须|务必|应当|应该|要求/;
const RE_CERTAINTY_SUGGEST = /建议|可以|可考虑|不妨|可选|允许/;
const RE_CERTAINTY_COMPLETION =
  /已经|已(?:经)?(?:完成|上线|发布|通过|落地)|完成了|上线了|发布了|通过了|落地了/;
const RE_CERTAINTY_STRONG = /一定|必然|肯定|确定|无疑|必将|势必|证明|证实/;
/** 「才…」小句里的否定：只抓 才 + 否定词，且中间不能先出现能/可/会/让/使/把（防止“才能让数据不丢”误报） */
const RE_CAI_NEGATED = /才(?:(?!能|可|会|让|使|把)[^。！？!?；;]){0,8}(?:不|没|未|无法|难以)/;
const RE_CAI_CLAUSE = /才([^。！？!?；;]{0,18})/;
const RE_NEG_MARK = /不|没|未|无法|难以/;

interface CertaintyCues {
  negated: boolean;
  hedge: boolean;
  plan: boolean;
  partial: boolean;
  universal: boolean;
  obligation: boolean;
  suggest: boolean;
  completion: boolean;
  strong: boolean;
}

function certaintyCues(s: string): CertaintyCues {
  return {
    negated: RE_CERTAINTY_NEGATED.test(s),
    hedge: RE_CERTAINTY_HEDGE.test(s),
    plan: RE_CERTAINTY_PLAN.test(s),
    partial: RE_CERTAINTY_PARTIAL.test(s),
    universal: RE_CERTAINTY_UNIVERSAL.test(s),
    obligation: RE_CERTAINTY_OBLIGATION.test(s),
    suggest: RE_CERTAINTY_SUGGEST.test(s),
    completion: RE_CERTAINTY_COMPLETION.test(s),
    strong: RE_CERTAINTY_STRONG.test(s),
  };
}

function bestAlignedSentence(source: string, after: string): string {
  const src = normForOverlap(source);
  const bigrams = (s: string): Set<string> => {
    const out = new Set<string>();
    for (let i = 0; i + 2 <= s.length; i++) out.add(s.slice(i, i + 2));
    return out;
  };
  const a = bigrams(src);
  let best = "";
  let bestScore = 0;
  for (const s of sentencesOf(after)) {
    const b = bigrams(normForOverlap(s));
    if (!a.size || !b.size) continue;
    let hit = 0;
    for (const g of a) if (b.has(g)) hit++;
    const charScore = hit / (a.size + b.size - hit);
    const score = Math.max(overlap(source, s), charScore);
    if (score > bestScore) {
      bestScore = score;
      best = s;
    }
  }
  return bestScore >= 0.12 ? best : "";
}

/**
 * 只做报告，不返回改写建议以外的内容。阈值是启发式的，不声称是概率。
 */
export function auditClaims(text: string, options: ClaimAuditOptions = {}): ClaimAuditReport {
  const paragraphs = paragraphsOf(text);
  const sentences = sentencesOf(text);
  const issues: ClaimIssue[] = [];
  const add = (issue: ClaimIssue) => issues.push(issue);
  const against = options.against?.trim() ? options.against : undefined;
  const textIsRewrite = options.direction === "text-is-rewrite" && Boolean(against);
  const originalText = textIsRewrite ? against! : text;
  const rewriteText = textIsRewrite ? text : against;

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

  const customer = RE_CUSTOMER.test(text);
  const tech = RE_TECH.test(text);
  const marketing = RE_MARKETING.test(text);
  const instruction = RE_INSTRUCTION.test(text);
  const formal = RE_FORMAL.test(text);
  const colloquial = text.match(RE_COLLOQUIAL)?.length ?? 0;
  const firstMatching = (re: RegExp): string => sentences.find((s) => s.match(re)) ?? "";
  if (customer && tech) {
    add({
      code: "register-mismatch",
      severity: "medium",
      where: "全文",
      evidence: clip(firstMatching(RE_CUSTOMER) || text),
      message: "客服腔混入技术稿：技术参数里出现亲/宝子/五星好评",
      suggestion: "技术稿保留问题、版本和参数，删掉客服寒暄；真实用户支持场景除外。",
      protection: "真实客服、用户支持、社群回复保留；体裁混合可能是有意。",
    });
  }
  if (marketing && instruction) {
    add({
      code: "register-mismatch",
      severity: "medium",
      where: "全文",
      evidence: clip(firstMatching(RE_MARKETING) || text),
      message: "营销腔混入通知/教程：步骤里出现赋能/闭环/引爆",
      suggestion: "通知先写谁在什么时候做什么；宣传语留给营销稿。",
      protection: "真实营销稿、活动文案、品牌稿保留；不要为去味删掉必要号召。",
    });
  }
  if (formal && colloquial >= 2) {
    add({
      code: "register-mismatch",
      severity: "medium",
      where: "全文",
      evidence: clip(firstMatching(RE_COLLOQUIAL) || text),
      message: `口语腔混入正式稿：正式文本里出现 ${colloquial} 处口语词`,
      suggestion: "正式稿保留术语和条件，把口语词换成中性表达；个人叙述/访谈除外。",
      protection: "演讲、访谈、个人叙述、社群稿保留；口语不等于 AI 味。",
    });
  }

  const auditedCitations = citationCounts(text);
  if (auditedCitations.size && !RE_REFERENCE_SECTION.test(text)) {
    add({
      code: "citation-unbound",
      severity: "low",
      where: "全文",
      evidence: [...auditedCitations.keys()].slice(0, 6).join("、"),
      message: "有引用标记，但没看到参考文献段",
      suggestion: "核对是行内引用还是漏了参考文献；不要替作者补一条不存在的来源。",
      protection: "行内引用、脚注、外部文献库编号可以没有文末列表；有真实来源时不报。",
    });
  }
  if (against) {
    const originalCitations = citationCounts(originalText);
    const rewriteCitations = citationCounts(rewriteText!);
    const lost = [...originalCitations].filter(([m, n]) => (rewriteCitations.get(m) ?? 0) < n);
    if (lost.length) {
      add({
        code: "citation-lost",
        severity: "high",
        where: "全文",
        evidence: lost.map(([m]) => m).join("、"),
        message: "改写后引用标记丢失",
        suggestion: "把引用和被支持的句子一起保留；不要输出没有引用的“研究表明”。",
        protection: "原文本来就没有引用、或引用在代码/表格里时，先人工核对再判。",
      });
    }
    const added = [...rewriteCitations].filter(([m, n]) => (originalCitations.get(m) ?? 0) < n);
    if (added.length) {
      add({
        code: "citation-added",
        severity: "medium",
        where: "全文",
        evidence: added.map(([m]) => m).join("、"),
        message: "改写稿新增了原文没有的引用标记",
        suggestion: "确认每个新增引用都能落到真实来源；否则删掉。",
        protection: "作者在改写时补的真实引用不算问题；需人工确认来源。",
      });
    }
    const common = [...originalCitations.keys()].filter((m) => rewriteCitations.has(m));
    let drift = 0;
    for (const m of common) {
      if (drift >= 3) break;
      const a = citationSentence(originalText, m);
      const b = citationSentence(rewriteText!, m);
      if (a && b && overlap(a, b) < 0.2) {
        drift++;
        add({
          code: "citation-drift",
          severity: "low",
          where: "全文",
          evidence: `${m}：${clip(a)} → ${clip(b)}`,
          message: "同一引用标记所在句改动较大，核对引文是否仍支持该句",
          suggestion: "把引用和被支持的陈述一起移动；不要让引用只留在标题或结尾。",
          protection: "正常调序/缩写可能降低字面重合；引用仍有效时不报。",
        });
      }
    }

    // 证据强度对照：只在原文有明确限定、改写稿有高重合承接句时报告。
    // 这是报告层，不进守卫；不能拿它自动否决或改写。
    let certaintyCount = 0;
    for (const s of sentencesOf(originalText)) {
      if (certaintyCount >= 4) break;
      if (/^(?:#{1,6}\s|\||>)/.test(s)) continue;
      const src = certaintyCues(s);
      if (!(src.negated || src.hedge || src.plan || src.partial || src.strong || src.suggest))
        continue;
      const dst = bestAlignedSentence(s, rewriteText!);
      if (!dst || dst === s) continue;
      const out = certaintyCues(dst);
      const evidence = `${clip(s)} → ${clip(dst)}`;
      const base = {
        where: "对照改写稿",
        evidence,
        suggestion: "核对限定词/完成状态是否被改写；不确定就保留原文的强度。",
      } as const;
      if (src.negated && out.completion && !out.negated) {
        add({
          ...base,
          code: "certainty-strengthened",
          severity: "high",
          message: "否定/未完成被改成了已完成：事实状态可能被写反",
          protection: "原文是计划/预测、或改写稿明确保留「尚未/未完成」时不报。",
        });
        certaintyCount++;
      } else if (src.partial && !src.universal && out.universal && !out.partial) {
        add({
          ...base,
          code: "certainty-strengthened",
          severity: "high",
          message: "部分/少数被扩大成了全部/普遍：范围被放大",
          protection: "原文有「总体/多数」等限定，或改写稿保留范围词时不报。",
        });
        certaintyCount++;
      } else if ((src.suggest || src.hedge) && out.obligation && !src.obligation) {
        add({
          ...base,
          code: "certainty-strengthened",
          severity: "high",
          message: "建议/可能被升级成了必须/要求：义务强度被抬高",
          protection: "原文是明确要求、合同义务或安全规范时不报。",
        });
        certaintyCount++;
      } else if (src.plan && !src.completion && out.completion) {
        add({
          ...base,
          code: "certainty-strengthened",
          severity: "high",
          message: "计划/拟议被写成了已经完成：时态或承诺状态被改写",
          protection: "原文另有明确完成表述，或改写稿只是省略「计划」但仍是未来时不报。",
        });
        certaintyCount++;
      } else if (
        src.hedge &&
        !out.hedge &&
        (out.strong || out.obligation || out.universal || out.completion)
      ) {
        add({
          ...base,
          code: "certainty-strengthened",
          severity: "medium",
          message: "可能/或许被改成了确定/必然：证据强度被抬高",
          protection: "原文在同一句另有条件、范围或来源时不报。",
        });
        certaintyCount++;
      } else if (src.strong && !src.hedge && out.hedge && !out.strong) {
        add({
          ...base,
          code: "certainty-weakened",
          severity: "low",
          message: "确定/必然被改成了可能/或许：结论被削弱",
          protection: "原文本身是推测、转述或带条件时不报。",
        });
        certaintyCount++;
      }
    }

    // 因果结论的肯定/否定翻转：专抓「只有…才能…」被写成「…才出不来」这类
    // 高风险改义。只报「才」小句的极性变化，不把普通否定句增多当成问题。
    let polarityCount = 0;
    for (const s of sentencesOf(originalText)) {
      if (polarityCount >= 3) break;
      const srcClause = s.match(RE_CAI_CLAUSE)?.[1];
      if (!srcClause || RE_NEG_MARK.test(srcClause)) continue;
      const dst = bestAlignedSentence(s, rewriteText!);
      if (!dst || dst === s) continue;
      const dstClause = dst.match(RE_CAI_CLAUSE)?.[1];
      if (!dstClause || !RE_CAI_NEGATED.test(dst)) continue;
      add({
        code: "polarity-flipped",
        severity: "high",
        where: "对照改写稿",
        evidence: `${clip(s)} → ${clip(dst)}`,
        message: "「才…」后的结果被改成否定：因果结论可能被写反",
        suggestion: "把结论的肯定/否定改回原文方向；确实要改结论时，请作者确认后再落稿。",
        protection: "原文本身是否定、或改写稿是转述/引用时不报；只报告，不改稿。",
      });
      polarityCount++;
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
