/**
 * 主界面文件导入/导出的纯逻辑层（自 App.tsx 抽出，行为逐字保留）。
 *
 * 背景（v0.9.15/16/17 UI 能力）：此前 UI 只有「粘贴进 → 复制出」，改一篇
 * 3000 字论文要先从编辑器复制、改完再粘回去。.txt/.md 零依赖直接读；
 * .docx 走零依赖 OOXML 提取（src/docx-io.ts）；.pdf 走 PDF.js 提取文字层（src/pdf-io.ts）。
 */
import { readDocxText, writeDocxText } from "./docx-io";
import { readPptxText } from "./pptx-inplace";
import { extractPdfTextFromArrayBuffer } from "./pdf-io";

/** 2MB 上限：引擎是纯字符串操作，超大文本会卡住 UI（长文本应走 CLI 批量） */
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

export interface ImportOutcome {
  /** 提取出的正文；空串表示未导入（输入面板保持原样） */
  text: string;
  name: string;
  note: string;
}

/** 导出文件名：去味-YYYYMMDD-HHMM.ext（分钟粒度，与原实现逐字一致） */
/**
 * 导出文件名：去味-YYYYMMDD-HHMM.ext（分钟粒度，与原实现逐字一致）。
 *
 * v0.9.64：加可选 `label`——批量导出原先是 `makeDatedName("zip").replace("去味-", "去味-批量-")`，
 * 靠字符串手术拼名字：这个函数的前缀格式一改，批量包就**静默**退回普通名字（不报错）。
 * 现在把「去味-<label>-日期」写进函数本身。
 */
export function makeDatedName(ext: string, label = ""): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const mid = label ? `${label}-` : "";
  return `去味-${mid}${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.${ext}`;
}

/** 浏览器下载：createObjectURL → 隐形 <a> 点击 → 立即 revoke（原实现顺序） */
export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * 导入 .txt/.md/.docx/.pptx/.pdf 并归一化为「文本 + 提示」结果。
 * 分支：超 2MB 拒绝（提示走 CLI）/ pdf 文字层提取 / docx 空文档 / pptx 空文档 /
 * docx/pptx 解析失败（报真实原因）/ txt FileReader 空 / 成功 / 读取失败。不碰 React 状态，App 只负责接线。
 */
export function importFileToText(f: File): Promise<ImportOutcome> {
  // v0.9.109：只接受界面承诺的 4 类扩展名；此前未知扩展名会落到 FileReader 分支，
  // 把 .json 当纯文本、把 .png 二进制读成乱码并显示「已导入」。拖拽可绕过文件选择框的 accept，
  // 必须在导入入口拦截，并让批量处理复用同一条校验。
  if (!/\.(txt|md|markdown|docx|pptx|pdf)$/i.test(f.name)) {
    return Promise.resolve({
      text: "",
      name: f.name,
      note: `不支持的文件类型：${f.name}（仅支持 .txt / .md / .markdown / .docx / .pptx / .pdf），未导入。`,
    });
  }
  if (f.size > MAX_IMPORT_BYTES) {
    return Promise.resolve({
      text: "",
      name: f.name,
      note: "文件超过 2MB，请拆分后再导入（更大批量请用 CLI：scripts/humanize-cli.ts）。",
    });
  }
  if (/\.pdf$/i.test(f.name)) {
    return f
      .arrayBuffer()
      .then((buf) => extractPdfTextFromArrayBuffer(buf))
      .then(({ text, pages }) => {
        if (!text.trim()) {
          return {
            text: "",
            name: f.name,
            note: "PDF 里没有可提取的文字（可能是扫描版/纯图片 PDF，请先 OCR 或直接复制文字），未导入。",
          };
        }
        const pagePart = pages > 0 ? `，共 ${pages} 页` : "";
        return {
          text,
          name: f.name,
          note: `已导入 ${f.name}（${text.length} 字${pagePart}，格式/图片/表格不保留），点「去味」开始。`,
        };
      })
      .catch((err: unknown) => ({
        text: "",
        name: f.name,
        note: `PDF 解析失败：${err instanceof Error ? err.message : String(err)}`,
      }));
  }
  if (/\.pptx$/i.test(f.name)) {
    return readPptxText(f)
      .then((t) => {
        if (!t.trim()) {
          return {
            text: "",
            name: f.name,
            note: "pptx 里没有可提取的文字（可能是纯图片/空幻灯片），未导入。",
          };
        }
        return {
          text: t,
          name: f.name,
          note: `已导入 ${f.name}（${t.length} 字，编辑区为纯文本；去味后可点「保格式导出」保留原版式）。`,
        };
      })
      .catch((err: unknown) => ({
        text: "",
        name: f.name,
        note: `pptx 解析失败：${err instanceof Error ? err.message : String(err)}`,
      }));
  }
  if (/\.docx$/i.test(f.name)) {
    return readDocxText(f)
      .then((t) => {
        if (!t.trim()) {
          return {
            text: "",
            name: f.name,
            note: "docx 里没有可提取的文字（可能是纯图片/空文档），未导入。",
          };
        }
        return {
          text: t,
          name: f.name,
          note: `已导入 ${f.name}（${t.length} 字，编辑区为纯文本；去味后可点「保格式导出」保留原样式）。`,
        };
      })
      .catch((err: unknown) => ({
        text: "",
        name: f.name,
        note: `docx 解析失败：${err instanceof Error ? err.message : String(err)}`,
      }));
  }
  return new Promise((resolve) => {
    const r = new FileReader();
    r.onload = () => {
      const t = String(r.result ?? "");
      if (!t.trim()) {
        resolve({ text: "", name: f.name, note: "文件内容为空，未导入。" });
        return;
      }
      resolve({
        text: t,
        name: f.name,
        note: `已导入 ${f.name}（${t.length} 字），点「去味」开始。`,
      });
    };
    r.onerror = () => resolve({ text: "", name: f.name, note: "读取文件失败，请重试或改用粘贴。" });
    r.readAsText(f, "utf-8");
  });
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* 降级到 textarea */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

/** 导出 .docx：纯文本按段落生成最小合法 OOXML（富文本格式不保留——引擎输出本就是纯文本） */
export async function exportDocxBlob(output: string): Promise<Blob> {
  return writeDocxText(output);
}

/** 导出 .txt：Blob 内容与去味输出逐字一致 */
export function makeTxtBlob(output: string): Blob {
  return new Blob([output], { type: "text/plain;charset=utf-8" });
}
