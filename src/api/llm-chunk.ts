/**
 * 趣AI味 · 长文分块：超过阈值直送 LLM 会质量衰减（中段注意力稀释）
 */

import { isHeadingLine } from "../engine/long-targets.ts";

/* ----------------------------- 长文分块（v0.5.0） ----------------------------- */

/** 超过阈值的整篇直送 LLM 会质量衰减（长上下文中段注意力稀释），
 *  按段落边界切成 ~1000 字的块逐块处理再拼接。纯确定性切分，可独立测试。 */
export const CHUNK_THRESHOLD = 1200;
/** 单块目标字数（splitIntoChunks 的分块粒度） */
export const CHUNK_SIZE = 1000;

export function splitIntoChunks(text: string, size = CHUNK_SIZE): string[] {
  const paras = text.split(/\n{2,}/).filter((p) => p.trim());
  const units: string[] = [];
  for (const para of paras) {
    if (para.length <= size) {
      units.push(para);
      continue;
    }
    // 超长段落再按句边界切
    const sentences = para.split(/(?<=[。！？!?])/);
    let cur = "";
    for (const sent of sentences) {
      if ((cur + sent).length > size && cur) {
        units.push(cur);
        cur = sent;
      } else {
        cur += sent;
      }
    }
    if (cur.trim()) units.push(cur);
  }
  const chunks: string[] = [];
  let cur = "";
  for (const u of units) {
    if ((cur + "\n\n" + u).length > size && cur) {
      chunks.push(cur);
      cur = u;
    } else {
      cur = cur ? cur + "\n\n" + u : u;
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

/**
 * P1-2 按小节切块：优先在「一、/（一）/## 标题」处切分，同一小节（含其下所有
 * 段落）尽量落在同一块，避免机械 1000 字阈值把小节和「一是…二是…」列表劈开。
 * 没有任何小节标题时回退 splitIntoChunks（行为与旧版逐字一致，既有测试口径不变）。
 * 单个小节超过目标粒度时仍回退段落/句子切分，保证不丢内容。
 */
export function splitIntoSectionChunks(text: string, size = CHUNK_SIZE): string[] {
  if (!text.trim()) return [];
  const paras = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!paras.some((p) => isHeadingLine(p))) return splitIntoChunks(text, size);

  const sections: string[] = [];
  let cur: string[] = [];
  let curHasHeading = false;
  for (const para of paras) {
    if (isHeadingLine(para)) {
      if (cur.length && curHasHeading) {
        sections.push(cur.join("\n\n"));
        cur = [para];
      } else {
        // 首个标题前的文档标题/导语并入第一节，避免产生碎块
        cur.push(para);
        curHasHeading = true;
      }
    } else {
      cur.push(para);
    }
  }
  if (cur.length) sections.push(cur.join("\n\n"));

  const chunks: string[] = [];
  let curChunk = "";
  const pushPiece = (piece: string) => {
    if (!curChunk) {
      curChunk = piece;
    } else if ((curChunk + "\n\n" + piece).length > size) {
      chunks.push(curChunk);
      curChunk = piece;
    } else {
      curChunk = curChunk + "\n\n" + piece;
    }
  };
  for (const section of sections) {
    if (section.length <= size) {
      pushPiece(section);
    } else {
      for (const piece of splitIntoChunks(section, size)) pushPiece(piece);
    }
  }
  if (curChunk) chunks.push(curChunk);
  return chunks;
}
