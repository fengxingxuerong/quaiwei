// @vitest-environment happy-dom
import { describe, it, expect, vi, afterEach } from "vitest";
import { extractTextFromPdfItems, extractPdfTextFromArrayBuffer } from "./pdf-io";

afterEach(() => {
  delete window.pdfExtract;
  vi.restoreAllMocks();
});

const heading = {
  str: "人工智能与教育数字化转型",
  transform: [24, 0, 0, 24, 63.75, 681.75],
  width: 288,
  height: 24,
};
const p1a = {
  str: "随着人工智能技术的快速发展，教育领域正在经历深刻变革。教师可以利用智能工具优化教",
  transform: [12, 0, 0, 12, 63.75, 638.25],
  width: 480,
  height: 12,
};
const p1b = {
  str: "学设计，学生也能获得更个性化的学习支持。",
  transform: [12, 0, 0, 12, 63.75, 616.5],
  width: 240,
  height: 12,
};
const p2a = {
  str: "本研究基于 2026 年三所学校的调研数据，分析了数字化工具对课堂互动的影响。结果显",
  transform: [12, 0, 0, 12, 63.75, 582.75],
  width: 467,
  height: 12,
};
const p2b = {
  str: "示，合理使用技术能够提升学生的参与度，但也需要关注隐私保护和数字鸿沟问题。",
  transform: [12, 0, 0, 12, 63.75, 561],
  width: 444,
  height: 12,
};

function decodeBase64(b64: string): string {
  return Buffer.from(b64, "base64").toString("utf8");
}

describe("extractTextFromPdfItems", () => {
  it("中文字段：大标题与两段正文按版面还原，折行正文不被拆成独立段落", () => {
    const out = extractTextFromPdfItems([heading, p1a, p1b, p2a, p2b]);
    expect(out).toBe(
      [
        "人工智能与教育数字化转型",
        "随着人工智能技术的快速发展，教育领域正在经历深刻变革。教师可以利用智能工具优化教学设计，学生也能获得更个性化的学习支持。",
        "本研究基于 2026 年三所学校的调研数据，分析了数字化工具对课堂互动的影响。结果显示，合理使用技术能够提升学生的参与度，但也需要关注隐私保护和数字鸿沟问题。",
      ].join("\n\n"),
    );
  });

  it("同一行的英文碎片按 x 顺序拼接并补空格", () => {
    const out = extractTextFromPdfItems([
      { str: "world", transform: [1, 0, 0, 1, 45, 100], width: 28, height: 10 },
      { str: "Hello", transform: [1, 0, 0, 1, 10, 100], width: 30, height: 10 },
    ]);
    expect(out).toBe("Hello world");
  });

  it("英文折行按空格拼接，句末标点 + 大行距断段", () => {
    const out = extractTextFromPdfItems([
      { str: "This is the first", transform: [1, 0, 0, 1, 10, 100], width: 90, height: 10 },
      { str: "wrapped line.", transform: [1, 0, 0, 1, 10, 88], width: 70, height: 10 },
      { str: "Second paragraph.", transform: [1, 0, 0, 1, 10, 68], width: 90, height: 10 },
    ]);
    expect(out).toBe("This is the first wrapped line.\n\nSecond paragraph.");
  });

  it("空数组、空串、非法条目都返回空串（扫描版 PDF 的文字层为空）", () => {
    expect(extractTextFromPdfItems([])).toBe("");
    expect(
      extractTextFromPdfItems([null, 1, "x", {}, { str: "  ", transform: [1, 0, 0, 1, 0, 0] }]),
    ).toBe("");
  });

  it("编号条目另起段", () => {
    const out = extractTextFromPdfItems([
      {
        str: "第一段说明文字写得比较长，用于占满整行宽度以便识别短行。",
        transform: [12, 0, 0, 12, 10, 200],
        width: 400,
        height: 12,
      },
      { str: "1. 第一条要求", transform: [12, 0, 0, 12, 10, 178], width: 120, height: 12 },
      { str: "2. 第二条要求", transform: [12, 0, 0, 12, 10, 156], width: 120, height: 12 },
    ]);
    expect(out).toContain("\n\n1. 第一条要求");
    expect(out).toContain("\n\n2. 第二条要求");
  });
});

describe("extractPdfTextFromArrayBuffer 桌面桥", () => {
  it("有 window.pdfExtract 时把字节转 base64 交给主进程并回传文本/页数", async () => {
    const extract = vi.fn(async (b64: string) => {
      expect(decodeBase64(b64)).toBe("%PDF-demo");
      return { ok: true as const, text: "  提取正文  ", pages: 3 };
    });
    window.pdfExtract = { extract };
    const buf = new TextEncoder().encode("%PDF-demo").buffer;
    const res = await extractPdfTextFromArrayBuffer(buf);
    expect(extract).toHaveBeenCalledTimes(1);
    expect(res).toEqual({ text: "提取正文", pages: 3 });
  });

  it("主进程返回 ok:false → 抛出可读错误", async () => {
    window.pdfExtract = {
      extract: async () => ({ ok: false as const, error: "不是有效的 PDF" }),
    };
    await expect(extractPdfTextFromArrayBuffer(new ArrayBuffer(4))).rejects.toThrow(
      "不是有效的 PDF",
    );
  });

  it("主进程返回缺省字段 → 安全归一为空文本/0 页", async () => {
    window.pdfExtract = {
      extract: async () => ({ ok: true as const, text: undefined as unknown as string, pages: 0 }),
    };
    const res = await extractPdfTextFromArrayBuffer(new ArrayBuffer(2));
    expect(res).toEqual({ text: "", pages: 0 });
  });
});
