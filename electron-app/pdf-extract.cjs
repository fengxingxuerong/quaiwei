/**
 * Electron 主进程 PDF 文本提取（v0.9.106）。
 *
 * 为什么放在主进程：桌面版页面是 file:// 加载的，浏览器版 PDF.js 需要的
 * worker / cmaps 走 fetch 会被 file:// 拦截；主进程用 Node 版 PDF.js 直接读
 * 磁盘上的 cmaps，中文 PDF 也能拿到文字层。
 *
 * 只提取文字层：扫描版/纯图片 PDF 返回空文本，由渲染层提示用户先 OCR。
 */
"use strict";

const path = require("path");

const MAX_PDF_BYTES = 10 * 1024 * 1024;

let pdfjsPromise = null;
function loadPdfjs() {
  if (!pdfjsPromise) pdfjsPromise = import("pdfjs-dist/legacy/build/pdf.mjs");
  return pdfjsPromise;
}

const CJK_END = /[\u3000-\u9fff\uff00-\uffef]$/;
const CJK_START = /^[\u3000-\u9fff\uff00-\uffef]/;
const SENTENCE_END = /[。！？!?；;：:…]$|[.!?]["'”’)\]]?$/;

function positive(v, fallback) {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : fallback;
}

function joinLineItems(items) {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let out = "";
  let prev = null;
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

/** 把 PDF.js textContent.items 重建为纯文本（与 src/pdf-io.ts 同一套规则）。 */
function extractTextFromItems(items) {
  const boxes = [];
  for (const raw of items || []) {
    if (!raw || typeof raw !== "object") continue;
    if (typeof raw.str !== "string" || !raw.str.trim()) continue;
    const t = raw.transform;
    if (!Array.isArray(t) || t.length < 6) continue;
    const x = Number(t[4]);
    const y = Number(t[5]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const h = positive(raw.height, positive(Math.abs(Number(t[3])), 10));
    boxes.push({ str: raw.str, x, y, w: positive(raw.width, 0), h });
  }
  if (!boxes.length) return "";

  const sorted = [...boxes].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines = [];
  for (const box of sorted) {
    const last = lines[lines.length - 1];
    const tol = Math.max(1.5, Math.min(last ? last.h : box.h, box.h) * 0.35);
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

  const paras = [];
  let para = "";
  let prev = null;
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

async function extractPdfBuffer(buffer) {
  if (!buffer || !buffer.length) return { text: "", pages: 0 };
  if (buffer.length > MAX_PDF_BYTES) throw new Error("PDF 超过 10MB，已拒绝解析");
  const pdfjs = await loadPdfjs();
  const root = path.dirname(require.resolve("pdfjs-dist/package.json"));
  const pdf = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    cMapUrl: path.join(root, "cmaps") + path.sep,
    cMapPacked: true,
    standardFontDataUrl: path.join(root, "standard_fonts") + path.sep,
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: 0,
  }).promise;
  const pages = pdf.numPages;
  try {
    const chunks = [];
    for (let i = 1; i <= pages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const text = extractTextFromItems(content.items);
      if (text.trim()) chunks.push(text.trim());
      if (typeof page.cleanup === "function") page.cleanup();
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

function registerPdfExtract(ipcMain) {
  ipcMain.handle("pdf-extract", async (_event, base64) => {
    try {
      if (typeof base64 !== "string" || !base64) {
        return { ok: false, error: "PDF 数据为空" };
      }
      const buf = Buffer.from(base64, "base64");
      const res = await extractPdfBuffer(buf);
      return { ok: true, text: res.text, pages: res.pages };
    } catch (e) {
      const raw = e && e.message ? e.message : String(e);
      return { ok: false, error: raw.replace(/^Error:\s*/, "") || "PDF 解析失败" };
    }
  });
}

module.exports = { extractTextFromItems, extractPdfBuffer, registerPdfExtract };