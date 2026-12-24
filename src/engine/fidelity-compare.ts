/**
 * 2026-12-25 第 40 轮：改写前后保真对比。
 *
 * 来源：humanizer-pro 的 `--compare` 契约：
 *   original vs revised-good  → 干净
 *   original vs revised-drift → 数字/日期/URL/引用/代码漂移
 *   meaning-original vs meaning-revised → hedge/否定/因果/让步四项 review
 *
 * 这里做确定性 token 对比，不判断文风，不调模型：
 *  - 数字（含区间与百分号）、引用标记、引语、URL、围栏代码：缺失/新增 = block；
 *  - hedge / 否定 / 因果 / 让步：数量减少 = review（不是硬错，但必须人工复核）。
 */

export type FidelitySeverity = "block" | "review";
export interface FidelityIssue {
  code: string;
  severity: FidelitySeverity;
  message: string;
  before?: string;
  after?: string;
}
export interface FidelityReport {
  ok: boolean;
  issues: FidelityIssue[];
  blocks: number;
  reviews: number;
}

const NUMBER_RE = /\d+(?:[.,]\d+)*(?:\s*[-–—]\s*\d+(?:[.,]\d+)*)?\s*(?:%|％)?/g;
const URL_RE = /https?:\/\/[^\s)\]>}"'|{}，。；、]+/g;
const CITATION_RE = /\[\^?\d+\]/g;
const QUOTE_RE = /["“]([^"”\n]{4,})["”]/g;
const CODE_RE = /```[\s\S]*?```/g;

const HEDGE_RE =
  /\b(?:may|might|could|possibly|perhaps|probably|likely)\b|可能|也许|或许|大概|大约|恐怕|似乎|看起来/gi;
const NEGATION_RE =
  /\b(?:not|no|never|none|without|cannot|can't|don't|doesn't|didn't|isn't|aren't|wasn't|weren't)\b|不|未|没|无|并非|禁止/gi;
const CAUSAL_RE =
  /\b(?:because|since|therefore|thus|hence|due to|as a result)\b|因为|由于|因此|所以|导致|从而|进而/gi;
const CONCESSION_RE =
  /\b(?:although|though|even though|despite|while|however|but)\b|虽然|尽管|但是|然而|不过/gi;

const norm = (s: string): string => s.replace(/\s+/g, "").trim();

function countMatches(text: string, re: RegExp): number {
  re.lastIndex = 0;
  return (text.match(re) ?? []).length;
}

function multisetDiff(before: string[], after: string[]): { missing: string[]; added: string[] } {
  const b = new Map<string, number>();
  const a = new Map<string, number>();
  for (const x of before) b.set(x, (b.get(x) ?? 0) + 1);
  for (const x of after) a.set(x, (a.get(x) ?? 0) + 1);
  const missing: string[] = [];
  const added: string[] = [];
  for (const [k, n] of b) {
    const got = a.get(k) ?? 0;
    for (let i = 0; i < n - got; i++) missing.push(k);
  }
  for (const [k, n] of a) {
    const got = b.get(k) ?? 0;
    for (let i = 0; i < n - got; i++) added.push(k);
  }
  return { missing, added };
}

function normalizeUrl(u: string): string {
  let s = u;
  // 去掉 AI 来源参数，保留普通业务参数（humanizer-pro revised-good 只删 utm_source）。
  s = s.replace(
    /([?&])(?:utm_source|utm_medium|utm_campaign|referrer)=[^&]*(?=&|$)/g,
    (_m, sep: string) => (sep === "?" ? "?" : ""),
  );
  s = s.replace(/[?&]$/, "");
  return s;
}

function urlsOf(text: string): string[] {
  return (text.match(URL_RE) ?? []).map((u) => normalizeUrl(u.replace(/[.,;:!?]+$/, "")));
}

function quotesOf(text: string): string[] {
  const out: string[] = [];
  QUOTE_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = QUOTE_RE.exec(text))) out.push(norm(m[1]));
  return out;
}

function codesOf(text: string): string[] {
  return (text.match(CODE_RE) ?? []).map((c) => c.replace(/\r\n/g, "\n").trim());
}

function meaningIssue(
  code: string,
  label: string,
  before: number,
  after: number,
): FidelityIssue | null {
  if (before === after) return null;
  return {
    code,
    severity: "review",
    message: `${label}信号 ${before} → ${after}，需人工复核是否改变原意`,
  };
}

export function compareFidelity(original: string, revised: string): FidelityReport {
  const issues: FidelityIssue[] = [];

  const numbers = multisetDiff(
    (original.match(NUMBER_RE) ?? []).map(norm),
    (revised.match(NUMBER_RE) ?? []).map(norm),
  );
  for (const n of numbers.missing)
    issues.push({
      code: "number.missing",
      severity: "block",
      message: `数字/日期丢失：${n}`,
      before: n,
    });
  for (const n of numbers.added)
    issues.push({
      code: "number.introduced",
      severity: "block",
      message: `新增原文没有的数字：${n}`,
      after: n,
    });

  const cites = multisetDiff(original.match(CITATION_RE) ?? [], revised.match(CITATION_RE) ?? []);
  for (const c of cites.missing)
    issues.push({
      code: "citation.missing",
      severity: "block",
      message: `引用标记丢失：${c}`,
      before: c,
    });
  for (const c of cites.added)
    issues.push({
      code: "citation.introduced",
      severity: "block",
      message: `新增引用标记：${c}`,
      after: c,
    });

  const quotes = multisetDiff(quotesOf(original), quotesOf(revised));
  for (const q of quotes.missing)
    issues.push({
      code: "quote.missing",
      severity: "block",
      message: `引语丢失或改写：${q}`,
      before: q,
    });
  for (const q of quotes.added)
    issues.push({
      code: "quote.introduced",
      severity: "block",
      message: `新增原文没有的引语：${q}`,
      after: q,
    });

  const urls = multisetDiff(urlsOf(original), urlsOf(revised));
  for (const u of urls.missing)
    issues.push({
      code: "url.missing",
      severity: "block",
      message: `URL 丢失或改址：${u}`,
      before: u,
    });
  for (const u of urls.added)
    issues.push({
      code: "url.introduced",
      severity: "block",
      message: `新增原文没有的 URL：${u}`,
      after: u,
    });

  const code = multisetDiff(codesOf(original), codesOf(revised));
  if (code.missing.length || code.added.length)
    issues.push({
      code: "code.changed",
      severity: "block",
      message: "围栏代码块被改写或增删",
      before: code.missing.join("\n---\n"),
      after: code.added.join("\n---\n"),
    });

  const meanings: Array<[string, string, RegExp]> = [
    ["meaning.hedge_dropped", "不确定/推测", HEDGE_RE],
    ["meaning.negation_changed", "否定", NEGATION_RE],
    ["meaning.causal_dropped", "因果", CAUSAL_RE],
    ["meaning.concession_dropped", "让步", CONCESSION_RE],
  ];
  for (const [codeName, label, re] of meanings) {
    const issue = meaningIssue(
      codeName,
      label,
      countMatches(original, re),
      countMatches(revised, re),
    );
    if (issue) issues.push(issue);
  }

  const blocks = issues.filter((i) => i.severity === "block").length;
  const reviews = issues.filter((i) => i.severity === "review").length;
  return { ok: blocks === 0, issues, blocks, reviews };
}

export function formatFidelityReport(r: FidelityReport): string {
  if (!r.issues.length) return "✅ 保真对比通过：未发现数字/引用/URL/代码/语义漂移。";
  const lines = [`保真对比：${r.blocks} 项阻断，${r.reviews} 项需复核`];
  for (const i of r.issues) {
    lines.push(`${i.severity === "block" ? "⛔" : "⚠️"} [${i.code}] ${i.message}`);
  }
  return lines.join("\n");
}
