// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { buildZip, readZipDirectory, readZipEntry } from "./docx-io";
import {
  readPptxText,
  rewritePptxInplace,
  rewriteSlideXml,
  type PptxInplaceResult,
} from "./pptx-inplace";

const ENC = new TextEncoder();
const DEC = new TextDecoder();

const SLIDE1 =
  `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree>` +
  `<p:sp><p:txBody><a:bodyPr/><a:p><a:r><a:rPr lang="zh-CN" b="1"/><a:t>值得注意的是，这套方案</a:t></a:r><a:r><a:t>效果很好。</a:t></a:r></a:p></p:txBody></p:sp>` +
  `<p:sp><p:txBody><a:bodyPr/><a:p><a:r><a:t>第 2 页</a:t></a:r><a:fld id="{1}"><a:t>1</a:t></a:fld></a:p><a:p><a:r><a:t>第一行</a:t></a:r><a:br/><a:r><a:t>第二行</a:t></a:r></a:p></p:txBody></p:sp>` +
  `</p:spTree></p:cSld></p:sld>`;

const SLIDE2 =
  `<p:sld xmlns:a="x" xmlns:p="y"><p:cSld><p:spTree><p:sp><p:txBody><a:bodyPr/>` +
  `<a:p><a:r><a:t>A &amp; B &#x4E2D; &#25991; &lt;tag&gt;</a:t></a:r></a:p>` +
  `</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;

async function makePptx(parts?: Record<string, string>) {
  const p = parts ?? {
    "ppt/slides/slide1.xml": SLIDE1,
    "ppt/slides/slide2.xml": SLIDE2,
    "ppt/slides/_rels/slide1.xml.rels": `<Relationships/>`,
    "ppt/notesSlides/notesSlide1.xml": `<p:notes><a:p><a:r><a:t>备注页不改</a:t></a:r></a:p></p:notes>`,
    "ppt/theme/theme1.xml": `<a:theme name="Office"/>`,
    "ppt/media/image1.png": "PNGDATA-NOT-UTF8",
  };
  const entries = Object.entries(p).map(([name, text]) => ({ name, data: ENC.encode(text) }));
  return { buf: await buildZip(entries), parts: p };
}

describe("readPptxText", () => {
  it("按 slide 编号读取段落文本，跳过域/换行段，不含备注页/主题", async () => {
    const { buf } = await makePptx();
    const text = await readPptxText(buf);
    expect(text).toContain("值得注意的是，这套方案效果很好。");
    expect(text).toContain("A & B 中 文 <tag>");
    expect(text).toContain("第 2 页1");
    expect(text).toContain("第一行第二行");
    expect(text).not.toContain("备注页不改");
    const i1 = text.indexOf("这套方案");
    const i2 = text.indexOf("A & B");
    expect(i1).toBeGreaterThanOrEqual(0);
    expect(i2).toBeGreaterThan(i1);
  });

  it("无效 pptx（没有 slide）明确报错", async () => {
    const buf = await buildZip([{ name: "word/document.xml", data: ENC.encode("<w:document/>") }]);
    await expect(readPptxText(buf)).rejects.toThrow("找不到 ppt/slides/slide");
  });

  it("接受 Blob 输入", async () => {
    const { buf } = await makePptx();
    const text = await readPptxText(new Blob([buf as BlobPart]));
    expect(text).toContain("这套方案");
  });
});

describe("rewriteSlideXml", () => {
  it("改写段内多 run 文本并保留 rPr，文本未变的空段不写坏", () => {
    const r = rewriteSlideXml(SLIDE1, { rewrite: (s) => s.replace("值得注意的是，", "") });
    expect(r.xml).toContain(`<a:rPr lang="zh-CN" b="1"/>`);
    expect(r.xml).toContain("<a:t>这套方案效果很好。</a:t>");
    expect(r.xml).not.toContain("值得注意的是，");
    expect(r.paragraphs).toBe(1);
    // 域段落、含 br 的段落、空/未变段都不改
    expect(r.xml).toContain("<a:fld");
    expect(r.xml).toContain("<a:br/>");
    expect(r.xml).toContain("第一行");
  });

  it("含行内换行/域/兼容回退块的段落整段跳过", () => {
    const xml =
      `<a:p><a:r><a:t>含字段</a:t></a:r><a:fld><a:t>1</a:t></a:fld></a:p>` +
      `<a:p><a:r><a:t>含换行</a:t></a:r><a:br/><a:r><a:t>后</a:t></a:r></a:p>` +
      `<a:p><mc:AlternateContent><a:r><a:t>回退</a:t></a:r></mc:AlternateContent></a:p>` +
      `<a:p><a:r><a:t>正常段</a:t></a:r></a:p>`;
    const r = rewriteSlideXml(xml, { rewrite: (s) => `[改]${s}` });
    expect(r.xml).not.toContain("[改]含字段");
    expect(r.xml).not.toContain("[改]含换行");
    expect(r.xml).not.toContain("[改]回退");
    expect(r.xml).toContain("[改]正常段");
    expect(r.paragraphs).toBe(1);
    expect(r.skipped).toBe(3);
  });

  it("改写函数抛错只跳过该段", () => {
    const xml = `<a:p><a:r><a:t>会炸段</a:t></a:r></a:p><a:p><a:r><a:t>正常段</a:t></a:r></a:p>`;
    const r = rewriteSlideXml(xml, {
      rewrite: (s) => {
        if (s.includes("炸")) throw new Error("boom");
        return `[OK]${s}`;
      },
    });
    expect(r.xml).toContain("会炸段");
    expect(r.xml).toContain("[OK]正常段");
    expect(r.paragraphs).toBe(1);
    expect(r.skipped).toBe(1);
  });

  it("XML 实体解码后交给改写，回写重新转义", () => {
    let seen = "";
    const r = rewriteSlideXml(SLIDE2, {
      rewrite: (s) => {
        seen = s;
        return `${s}!`;
      },
    });
    expect(seen).toBe("A & B 中 文 <tag>");
    expect(r.xml).toContain("A &amp; B 中 文 &lt;tag&gt;!");
  });

  it("文本不变时返回原 XML 字节不变", () => {
    const r = rewriteSlideXml(SLIDE1, { rewrite: (s) => s });
    expect(r.xml).toBe(SLIDE1);
    expect(r.paragraphs).toBe(0);
  });

  it("自闭合段落、空 <a:t/>、纯空白段跳过", () => {
    const xml = `<a:p/><a:p><a:r><a:t/></a:r></a:p><a:p><a:r><a:t>   </a:t></a:r></a:p>`;
    const r = rewriteSlideXml(xml, { rewrite: (s) => `[改]${s}` });
    expect(r.xml).toBe(xml);
    expect(r.paragraphs).toBe(0);
    expect(r.skipped).toBe(2);
  });

  it("collapseRuns:false 只回写单 run，多 run 段跳过", () => {
    const xml =
      `<a:p><a:r><a:t>单段</a:t></a:r></a:p>` +
      `<a:p><a:r><a:t>多</a:t></a:r><a:r><a:t>段</a:t></a:r></a:p>`;
    const r = rewriteSlideXml(xml, { rewrite: (s) => `[改]${s}`, collapseRuns: false });
    expect(r.paragraphs).toBe(1);
    expect(r.skipped).toBe(1);
    expect(r.xml).toContain("<a:t>[改]单段</a:t>");
    expect(r.xml).toContain("<a:t>多</a:t></a:r><a:r><a:t>段</a:t>");
  });
});

describe("rewritePptxInplace（zip 层不变式）", () => {
  it("只改 slide XML；主题/媒体/备注/关系解压后逐字节一致；返回计数正确", async () => {
    const { buf, parts } = await makePptx();
    const res = await rewritePptxInplace(buf, {
      rewrite: (s) => s.replace("值得注意的是，", ""),
    });
    expect(res.result).toEqual({ paragraphs: 1, skipped: 2, slides: 1 } as PptxInplaceResult);
    expect(res.blob.type).toContain("presentationml");
    const outBuf = new Uint8Array(await res.blob.arrayBuffer());
    const entries = readZipDirectory(outBuf);
    for (const [name, text] of Object.entries(parts)) {
      if (name === "ppt/slides/slide1.xml") continue;
      const raw = await readZipEntry(outBuf, entries.get(name)!);
      expect(DEC.decode(raw)).toBe(text);
    }
    const slide1 = DEC.decode(await readZipEntry(outBuf, entries.get("ppt/slides/slide1.xml")!));
    expect(slide1).toContain("<a:t>这套方案效果很好。</a:t>");
    expect(slide1).not.toContain("值得注意的是，");
  });

  it("无 slide 的 zip 明确报错，不产出坏文件", async () => {
    const buf = await buildZip([{ name: "docProps/core.xml", data: ENC.encode("<x/>") }]);
    await expect(rewritePptxInplace(buf, { rewrite: (s) => s })).rejects.toThrow(
      "找不到 ppt/slides/slide",
    );
  });
});
