/**
 * 2026-12-25 第 39 轮：AI 引用/聊天残留清理。
 *
 * 来源：humanizer-pro eval 的 `artifact-leakage.md`——模型把网页搜索、引用标记、
 * 聊天包装和 AI 来源追踪参数直接留在正文里。中文稿同样会遇到：
 *   turn0search0 / oai_citation / contentReference[oaicite:4]{index=4}
 *   ?utm_source=chatgpt.com / ?utm_source=claude.ai / ?referrer=grok.com
 *   零宽字符（U+200B/200C/200D/FEFF）
 *
 * 只做确定性删除：不碰普通 URL，只删已知 AI 来源参数；围栏代码与行内代码原样保留。
 */

const ZERO_WIDTH_RE = /[\u200b-\u200d\ufeff]/g;
const AI_SEARCH_TOKEN_RE = /(?:cite)?turn\d+(?:search|news|view)\d+/gi;
const OAICITE_RE = /\s*contentReference\[oaicite:\d+\]\{index=\d+\}/gi;
const OAI_CITATION_RE = /\s*oai_citation(?::[^\s，。；;、)）]*)?/gi;
const AI_REFERRER_RE =
  /([?&])(?:utm_source|utm_medium|utm_campaign|referrer)=(?:chatgpt\.com|claude\.ai|grok\.com|perplexity\.ai)(?=&|[，。；;、)）\s]|$)/gi;

function cleanPlain(part: string): string {
  let out = part.replace(ZERO_WIDTH_RE, "");
  out = out.replace(OAICITE_RE, "");
  out = out.replace(OAI_CITATION_RE, "");
  out = out.replace(AI_SEARCH_TOKEN_RE, "");
  out = out.replace(AI_REFERRER_RE, "$1");
  // 只删 AI 来源参数后可能留下空 `?`；限定在 URL 尾部，避免误删 `a ?? b` 里的问号。
  out = out.replace(/(https?:\/\/[^\s，。；;、)）]+)\?(?=[，。；;、)）\s]|$)/g, "$1");
  return out;
}

/** 清理围栏代码/行内代码之外的 AI 引用残留。 */
export function stripArtifactLeakage(text: string): string {
  if (!text) return text;
  // 缩进代码块 / tab 代码块 / BOM frontmatter 属于结构资产，整篇跳过清理，
  // 避免把代码里的 token、BOM 当成聊天残留删掉（structure-integrity 回归）。
  if (/^(?: {4}|\t)\S/m.test(text) || /^\ufeff?---/.test(text)) return text;
  const parts = text.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
  return parts.map((p, i) => (i % 2 === 1 ? p : cleanPlain(p))).join("");
}
