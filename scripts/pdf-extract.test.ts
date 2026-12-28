import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pdfExtract = require("../electron-app/pdf-extract.cjs") as {
  extractTextFromItems: (items: unknown) => string;
  extractPdfBuffer: (buf: Buffer) => Promise<{ text: string; pages: number }>;
  registerPdfExtract: (ipcMain: {
    handle: (channel: string, handler: (event: unknown, arg: unknown) => Promise<unknown>) => void;
  }) => void;
};

describe("electron-app/pdf-extract.cjs", () => {
  it("版面重建：中文标题 + 折行正文 + 两段正文（与渲染层同规则）", () => {
    const items = [
      {
        str: "人工智能与教育数字化转型",
        transform: [24, 0, 0, 24, 63.75, 681.75],
        width: 288,
        height: 24,
      },
      {
        str: "随着人工智能技术的快速发展，教育领域正在经历深刻变革。教师可以利用智能工具优化教",
        transform: [12, 0, 0, 12, 63.75, 638.25],
        width: 480,
        height: 12,
      },
      {
        str: "学设计，学生也能获得更个性化的学习支持。",
        transform: [12, 0, 0, 12, 63.75, 616.5],
        width: 240,
        height: 12,
      },
      {
        str: "本研究基于 2026 年三所学校的调研数据，分析了数字化工具对课堂互动的影响。结果显",
        transform: [12, 0, 0, 12, 63.75, 582.75],
        width: 467,
        height: 12,
      },
      {
        str: "示，合理使用技术能够提升学生的参与度，但也需要关注隐私保护和数字鸿沟问题。",
        transform: [12, 0, 0, 12, 63.75, 561],
        width: 444,
        height: 12,
      },
    ];
    expect(pdfExtract.extractTextFromItems(items)).toBe(
      [
        "人工智能与教育数字化转型",
        "随着人工智能技术的快速发展，教育领域正在经历深刻变革。教师可以利用智能工具优化教学设计，学生也能获得更个性化的学习支持。",
        "本研究基于 2026 年三所学校的调研数据，分析了数字化工具对课堂互动的影响。结果显示，合理使用技术能够提升学生的参与度，但也需要关注隐私保护和数字鸿沟问题。",
      ].join("\n\n"),
    );
  });

  it("空 items / 空文字层返回空串", () => {
    expect(pdfExtract.extractTextFromItems([])).toBe("");
    expect(pdfExtract.extractTextFromItems(null)).toBe("");
    expect(pdfExtract.extractTextFromItems(undefined)).toBe("");
    expect(pdfExtract.extractTextFromItems([{ str: "  ", transform: [1, 0, 0, 1, 0, 0] }])).toBe(
      "",
    );
  });

  it("非法条目被跳过：非对象、缺 transform、非有限坐标、空 str", () => {
    const items = [
      null,
      "text",
      { str: "缺变换" },
      { str: "变换过短", transform: [1, 2, 3] },
      { str: "坐标 NaN", transform: [1, 0, 0, 1, Number.NaN, 10] },
      { str: "坐标无穷", transform: [1, 0, 0, 1, 10, Number.POSITIVE_INFINITY] },
      { str: "  ", transform: [1, 0, 0, 1, 10, 10] },
      { str: "有效", transform: [1, 0, 0, 0, 10, 10], width: 0, height: 0 },
    ];
    expect(pdfExtract.extractTextFromItems(items)).toBe("有效");
  });

  it("同一行碎片按 x 排序拼接：英文补空格、中文不补空格、贴近碎片不补空格", () => {
    const line = [
      { str: "world", transform: [1, 0, 0, 1, 45, 100], width: 28, height: 10 },
      { str: "Hello", transform: [1, 0, 0, 1, 10, 100], width: 30, height: 10 },
    ];
    expect(pdfExtract.extractTextFromItems(line)).toBe("Hello world");
    const cjk = [
      { str: "教育", transform: [1, 0, 0, 12, 10, 200], width: 24, height: 12 },
      { str: "变革", transform: [1, 0, 0, 12, 34, 200], width: 24, height: 12 },
    ];
    expect(pdfExtract.extractTextFromItems(cjk)).toBe("教育变革");
    const tight = [
      { str: "A", transform: [1, 0, 0, 10, 10, 300], width: 10, height: 10 },
      { str: "B", transform: [1, 0, 0, 10, 20, 300], width: 10, height: 10 },
    ];
    expect(pdfExtract.extractTextFromItems(tight)).toBe("AB");
  });

  it("段落规则：短行后大间距、编号条目、无句末标点大间距、连字符折行", () => {
    const shortBreak = pdfExtract.extractTextFromItems([
      {
        str: "这是一段足够长的正文内容用于撑开整体行宽",
        transform: [1, 0, 0, 12, 10, 300],
        width: 400,
        height: 12,
      },
      { str: "短行", transform: [1, 0, 0, 12, 10, 280], width: 60, height: 12 },
      { str: "下一段正文", transform: [1, 0, 0, 12, 10, 261], width: 300, height: 12 },
    ]);
    expect(shortBreak).toContain("短行\n\n下一段正文");
    const itemBreak = pdfExtract.extractTextFromItems([
      {
        str: "这是第一段没有句末标点而且很长很长的说明文字",
        transform: [1, 0, 0, 12, 10, 300],
        width: 400,
        height: 12,
      },
      { str: "1. 第一条", transform: [1, 0, 0, 12, 10, 283.8], width: 300, height: 12 },
    ]);
    expect(itemBreak).toContain("\n\n1. 第一条");
    const bigGap = pdfExtract.extractTextFromItems([
      {
        str: "第一行没有句末标点而且足够长",
        transform: [1, 0, 0, 12, 10, 300],
        width: 400,
        height: 12,
      },
      { str: "第二行", transform: [1, 0, 0, 12, 10, 270], width: 400, height: 12 },
    ]);
    expect(bigGap).toContain("\n\n第二行");
    const hyphen = pdfExtract.extractTextFromItems([
      { str: "inter-", transform: [1, 0, 0, 12, 10, 300], width: 400, height: 12 },
      { str: "national", transform: [1, 0, 0, 12, 10, 288], width: 400, height: 12 },
    ]);
    expect(hyphen).toBe("inter-national");
  });

  it("extractPdfBuffer：空数据与超过 10MB 直接返回/拒绝", async () => {
    expect(await pdfExtract.extractPdfBuffer(Buffer.alloc(0))).toEqual({ text: "", pages: 0 });
    await expect(pdfExtract.extractPdfBuffer(Buffer.alloc(10 * 1024 * 1024 + 1))).rejects.toThrow(
      "超过 10MB",
    );
  });

  it("注册 pdf-extract 通道：空数据与损坏 PDF 都返回 ok:false 而不抛异常", async () => {
    const handlers = new Map<string, (event: unknown, arg: unknown) => Promise<unknown>>();
    pdfExtract.registerPdfExtract({
      handle: (channel, handler) => handlers.set(channel, handler),
    });
    const handler = handlers.get("pdf-extract");
    expect(handler).toBeTruthy();
    expect(await handler!(null, "")).toEqual({ ok: false, error: "PDF 数据为空" });
    expect(await handler!(null, 123)).toEqual({ ok: false, error: "PDF 数据为空" });
    expect(await handler!(null, null)).toEqual({ ok: false, error: "PDF 数据为空" });
    const bad = (await handler!(null, Buffer.from("not a pdf").toString("base64"))) as {
      ok: boolean;
      error?: string;
    };
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toMatch(/PDF|pdf|Invalid|格式|结构/i);
    // 再调用一次：import 已缓存的模块，仍应返回 ok:false 而不是抛异常
    const bad2 = (await handler!(null, Buffer.from("still not a pdf").toString("base64"))) as {
      ok: boolean;
    };
    expect(bad2.ok).toBe(false);
    const huge = (await handler!(null, Buffer.alloc(10 * 1024 * 1024 + 1).toString("base64"))) as {
      ok: boolean;
      error?: string;
    };
    expect(huge).toEqual({ ok: false, error: "PDF 超过 10MB，已拒绝解析" });
  });
});
