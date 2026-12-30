/**
 * src/pptx-inplace.ts —— pptx 文本提取与「原地编辑」（v0.9.118，竞品对齐：HumanPen）。
 *
 * 与 docx-inplace 同一思路：只改 ppt/slides/slideN.xml 里 `<a:p>` 段落中的 `<a:t>` 文本节点，
 * 其余 ZIP 条目（主题/母版/图片/图表/动画/批注/备注）解压后逐字节原样回写。
 *
 * 硬约束：
 *  1. 只动 ppt/slides/slideN.xml，不动备注页/母版/版式/图表 XML；
 *  2. 跳过含 `<a:fld>`（页码/日期等域）、`<a:br>`（段内换行）、`<mc:AlternateContent>`（兼容回退块）的段落；
 *  3. 改写单位 = 段落，同段 `<a:t>` 拼接后交给 rewrite；不跨段；
 *  4. 文本未变的段落原样保留（不合并 run、不丢原 XML）；
 *  5. 解析失败/找不到 slide 直接抛错，不产出半改坏的文件；
 *  6. 默认 collapseRuns=true 时，改动段的多 run 文本合并到首 run（run 属性仍在，段内局部加粗可能合并）；
 *     collapseRuns=false 时只改单 run 段，多 run 段跳过。
 */

import { readZipDirectory, readZipEntry, buildZip, type ZipEntry } from "./docx-io";

const ENC = new TextEncoder();
const DEC = new TextDecoder();

const SLIDE_PART_RE = /^ppt\/slides\/slide(\d+)\.xml$/i;

function toUint8(source: Blob | ArrayBuffer | Uint8Array): Promise<Uint8Array> | Uint8Array {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  return source.arrayBuffer().then((b) => new Uint8Array(b));
}

function xmlUnescape(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function xmlEscape(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function slideParts(entries: Map<string, ZipEntry>): { name: string; num: number }[] {
  const parts: { name: string; num: number }[] = [];
  for (const name of entries.keys()) {
    const m = name.match(SLIDE_PART_RE);
    if (m) parts.push({ name, num: Number(m[1]) });
  }
  return parts.sort((a, b) => a.num - b.num);
}

function slideParagraphs(xml: string): string[] {
  const out: string[] = [];
  const paraRe = /<a:p(?:\s[^>]*)?\/>|<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g;
  let pm: RegExpExecArray | null;
  while ((pm = paraRe.exec(xml)) !== null) {
    if (pm[0].endsWith("/>")) continue;
    const body = pm[1] ?? "";
    const tokenRe = /<a:t(?:\s[^>]*)?>[\s\S]*?<\/a:t>|<a:t(?:\s[^>]*)?\/>/g;
    let tm: RegExpExecArray | null;
    let text = "";
    while ((tm = tokenRe.exec(body)) !== null) {
      const raw = tm[0];
      if (raw.endsWith("/>")) continue;
      const inner = raw.replace(/^<a:t(?:\s[^>]*)?>/, "").replace(/<\/a:t>$/, "");
      text += xmlUnescape(inner);
    }
    if (text.trim()) out.push(text);
  }
  return out;
}

/** 读取 pptx 幻灯片文本（按 slide 编号排序；不含备注页/母版） */
export async function readPptxText(source: Blob | ArrayBuffer | Uint8Array): Promise<string> {
  const buf = await toUint8(source);
  const entries = readZipDirectory(buf);
  const parts = slideParts(entries);
  if (!parts.length) throw new Error("不是有效的 .pptx（找不到 ppt/slides/slide*.xml）");
  const lines: string[] = [];
  for (const part of parts) {
    const entry = entries.get(part.name)!;
    const xml = DEC.decode(await readZipEntry(buf, entry));
    lines.push(...slideParagraphs(xml));
  }
  return lines.join("\n");
}

export interface PptxInplaceOptions {
  /** 段落改写函数（调用方注入 humanize） */
  rewrite: (paragraph: string) => string;
  /** 默认 true：多 run 改动段合并到首 run；false：只改单 run 段 */
  collapseRuns?: boolean;
}

export interface PptxInplaceResult {
  /** 实际改写的段数 */
  paragraphs: number;
  /** 跳过（禁区/空段/无文本/改写抛错/多 run 保守跳过）的段数 */
  skipped: number;
  /** 改写的幻灯片文件数（仅统计实际发生改动的 slide） */
  slides: number;
}

export interface SlideRewriteResult {
  xml: string;
  paragraphs: number;
  skipped: number;
}

/** 对单张 slide XML 做段落原地改写（纯函数，便于测试） */
export function rewriteSlideXml(xml: string, opts: PptxInplaceOptions): SlideRewriteResult {
  let paragraphs = 0;
  let skipped = 0;
  const collapse = opts.collapseRuns !== false;
  const paraRe = /<a:p(?:\s[^>]*)?\/>|<a:p(?:\s[^>]*)?>([\s\S]*?)<\/a:p>/g;

  const nextXml = xml.replace(paraRe, (full, bodyRaw: string | undefined) => {
    if (full.endsWith("/>")) return full;
    const body = bodyRaw ?? "";
    // 页码/日期域、段内换行、兼容回退块：整段跳过，避免破坏结构或重复改写
    if (/<a:fld\b|<a:br\b|<mc:AlternateContent\b/i.test(body)) {
      skipped++;
      return full;
    }
    const tokenRe = /<a:t(?:\s[^>]*)?>[\s\S]*?<\/a:t>|<a:t(?:\s[^>]*)?\/>/g;
    const tokens: { start: number; end: number; text: string }[] = [];
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(body)) !== null) {
      const raw = tm[0];
      if (raw.endsWith("/>")) continue;
      const inner = raw.replace(/^<a:t(?:\s[^>]*)?>/, "").replace(/<\/a:t>$/, "");
      tokens.push({ start: tm.index, end: tm.index + raw.length, text: xmlUnescape(inner) });
    }
    if (!tokens.length) {
      skipped++;
      return full;
    }
    const original = tokens.map((t) => t.text).join("");
    if (!original.trim()) {
      skipped++;
      return full;
    }
    let rewritten: string;
    try {
      rewritten = opts.rewrite(original);
    } catch {
      skipped++;
      return full;
    }
    if (rewritten === original) return full;

    if (!collapse) {
      if (tokens.length !== 1) {
        skipped++;
        return full;
      }
      const t = tokens[0];
      const out = `<a:t>${xmlEscape(rewritten)}</a:t>`;
      paragraphs++;
      return full.replace(body, `${body.slice(0, t.start)}${out}${body.slice(t.end)}`);
    }

    const [first, ...rest] = tokens;
    let out = body;
    for (const t of [...rest].reverse()) {
      out = out.slice(0, t.start) + "<a:t></a:t>" + out.slice(t.end);
    }
    out = out.slice(0, first.start) + `<a:t>${xmlEscape(rewritten)}</a:t>` + out.slice(first.end);
    paragraphs++;
    return full.replace(body, out);
  });

  return { xml: nextXml, paragraphs, skipped };
}

/**
 * 原地改写 pptx：只重写 slideN.xml，其余 ZIP 条目解压后逐字节保留。
 * 注意：重建 ZIP 的压缩流字节可能变化，但非 slide 条目的解压内容严格不变。
 */
export async function rewritePptxInplace(
  source: Blob | ArrayBuffer | Uint8Array,
  opts: PptxInplaceOptions,
): Promise<{ blob: Blob; result: PptxInplaceResult }> {
  const buf = await toUint8(source);
  const entries = readZipDirectory(buf);
  const parts = slideParts(entries);
  if (!parts.length) throw new Error("不是有效的 .pptx（找不到 ppt/slides/slide*.xml）");

  const changed = new Map<string, Uint8Array>();
  let paragraphs = 0;
  let skipped = 0;
  let slides = 0;
  for (const part of parts) {
    const entry = entries.get(part.name)!;
    const raw = await readZipEntry(buf, entry as ZipEntry);
    const xml = DEC.decode(raw);
    const r = rewriteSlideXml(xml, opts);
    skipped += r.skipped;
    if (r.paragraphs > 0) {
      paragraphs += r.paragraphs;
      slides++;
      changed.set(part.name, ENC.encode(r.xml));
    }
  }

  const files: { name: string; data: Uint8Array }[] = [];
  for (const [name, entry] of entries) {
    const raw = changed.get(name) ?? (await readZipEntry(buf, entry as ZipEntry));
    files.push({ name, data: raw });
  }
  const zip = await buildZip(files);
  return {
    blob: new Blob([zip as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }),
    result: { paragraphs, skipped, slides },
  };
}
