/**
 * PDF 文本导入（PDF.js）。
 *
 * 桌面版优先把字节交给 Electron 主进程提取（Node 侧读本机 cmaps，不受 file://
 * 的 fetch 限制）；Web 版走浏览器 worker，cmaps/standard_fonts 由 public/pdfjs/
 * 提供。两条路径都只做「文字层提取」——扫描版/纯图片 PDF 没有文字层，会明确提示。
 *
 * 版面重建：按 y 坐标聚行、按 x 排序拼行，再根据行距/是否句末/短行判断段落。
 * 不做多栏、表格、图注还原——输出是纯文本，格式不保留。
 */

export interface PdfTextItemLike {
  str?: unknown;
  transform?: number[];
  width?: number;
  height?: number;
}

export interface PdfExtractResult {
  text: string;
  pages: number;
}

interface BoxItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LineBox {
  y: number;
  h: number;
  items: BoxItem[];
  text: string;
  width: number;
}

const CJK_END = /[\u3000-\u9fff\uff00-\uffef]$/;
const CJK_START = /^[\u3000-\u9fff\uff00-\uffef]/;
const SENTENCE_END = /[。！？!?；;：:…]$|[.!?]["'”’)\]]?$/;

function positive(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
}

function joinLineItems(items: BoxItem[]): string {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let out = "";
  let prev: BoxItem | null = null;
  for (const it of sorted) {
    const s = it.str;
    if (!out) {
      out = s;
    } else if (prev) {
      const gap = it.x - (prev.x + prev.w);
      const unit = Math.min(prev.h || 10, it.h || 10);
      const needsGap = gap > unit * 0.35 && !CJK_END.test(out) && !CJK_START.test(s);
      out += (needsGap ? " " : "") + s;
    }
    prev = it;
  }
  return out.replace(/[ \t\u00a0]+/g, " ").trim();
}

/**
 * 把 PDF.js 的 textContent.items 重建为可读纯文本。
 * 纯函数，便于单测；算法见文件头。
 */
export function extractTextFromPdfItems(items: readonly unknown[]): string {
  const boxes: BoxItem[] = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const it = raw as PdfTextItemLike;
    if (typeof it.str !== "string" || !it.str.trim()) continue;
    const t = it.transform;
    if (!Array.isArray(t) || t.length < 6) continue;
    const x = Number(t[4]);
    const y = Number(t[5]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const h = positive(it.height, positive(Math.abs(Number(t[3])), 10));
    boxes.push({
      str: it.str,
      x,
      y,
      w: positive(it.width, 0),
      h,
    });
  }
  if (!boxes.length) return "";

  const sorted = [...boxes].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: LineBox[] = [];
  for (const box of sorted) {
    const last = lines[lines.length - 1];
    const tol = Math.max(1.5, Math.min(last?.h ?? box.h, box.h) * 0.35);
    if (last && Math.abs(last.y - box.y) <= tol) {
      last.items.push(box);
      last.h = Math.max(last.h, box.h);
    } else {
      lines.push({ y: box.y, h: box.h, items: [box], text: "", width: 0 });
    }
  }

  for (const line of lines) {
    line.text = joinLineItems(line.items);
    const xs = line.items.map((it) => it.x);
    const ends = line.items.map((it) => it.x + it.w);
    line.width = Math.max(0, Math.max(...ends) - Math.min(...xs));
  }
  const nonEmpty = lines.filter((l) => l.text);
  if (!nonEmpty.length) return "";
  const maxWidth = Math.max(...nonEmpty.map((l) => l.width || l.text.length * 10), 1);

  const paras: string[] = [];
  let para = "";
  let prev: LineBox | null = null;
  for (const line of nonEmpty) {
    if (!prev) {
      para = line.text;
    } else {
      const gap = prev.y - line.y;
      const h = Math.max(prev.h, line.h, 6);
      const ratio = gap / h;
      const prevEndsSentence = SENTENCE_END.test(prev.text);
      const prevShort = prev.width > 0 && prev.width < maxWidth * 0.72;
      const nextStartsItem =
        /^(?:[一二三四五六七八九十百]+、|（[一二三四五六七八九十\d]+）|\(?[0-9]+[.、)]|第[一二三四五六七八九十百\d]+[章节条])/.test(
          line.text,
        );
      const shouldBreak =
        (prevShort && ratio > 1.3) ||
        (nextStartsItem && ratio > 1.25) ||
        (prevEndsSentence && ratio > 1.55) ||
        (!prevEndsSentence && ratio > 2.2);
      if (shouldBreak) {
        paras.push(para);
        para = line.text;
      } else {
        const joinWithSpace =
          !prev.text.endsWith("-") && !CJK_END.test(prev.text) && !CJK_START.test(line.text);
        para += (joinWithSpace ? " " : "") + line.text;
      }
    }
    prev = line;
  }
  if (para) paras.push(para);
  return paras.join("\n\n").trim();
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const chunk = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function extractPdfInBrowser(buf: ArrayBuffer): Promise<PdfExtractResult> {
  const [pdfjs, workerMod] = await Promise.all([
    import("pdfjs-dist"),
    import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default;
  const base = typeof document !== "undefined" ? document.baseURI : "http://localhost/";
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(buf),
    cMapUrl: new URL("pdfjs/cmaps/", base).href,
    cMapPacked: true,
    standardFontDataUrl: new URL("pdfjs/standard_fonts/", base).href,
    useSystemFonts: true,
    isEvalSupported: false,
  }).promise;
  try {
    const pages = pdf.numPages;
    const chunks: string[] = [];
    for (let i = 1; i <= pages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const text = extractTextFromPdfItems(content.items as unknown[]);
      if (text.trim()) chunks.push(text.trim());
    }
    return { text: chunks.join("\n\n").trim(), pages };
  } finally {
    try {
      await pdf.destroy();
    } catch {
      /* 清理失败不影响已取到的文本 */
    }
  }
}

/** 从 PDF 字节提取文本：桌面走主进程，Web 走 PDF.js worker。 */
export async function extractPdfTextFromArrayBuffer(buf: ArrayBuffer): Promise<PdfExtractResult> {
  const desktop = typeof window !== "undefined" ? window.pdfExtract : undefined;
  if (desktop?.extract) {
    const res = await desktop.extract(arrayBufferToBase64(buf));
    if (!res.ok) throw new Error(res.error || "PDF 解析失败");
    return {
      text: String(res.text ?? "").trim(),
      pages: Number(res.pages) || 0,
    };
  }
  return extractPdfInBrowser(buf);
}
