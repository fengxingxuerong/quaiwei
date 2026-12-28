import { describe, it, expect } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const pdfExtract = require("../electron-app/pdf-extract.cjs") as {
  extractTextFromItems: (items: unknown[]) => string;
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
    expect(pdfExtract.extractTextFromItems([{ str: "  ", transform: [1, 0, 0, 1, 0, 0] }])).toBe(
      "",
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
    const bad = (await handler!(null, Buffer.from("not a pdf").toString("base64"))) as {
      ok: boolean;
      error?: string;
    };
    expect(bad.ok).toBe(false);
    expect(String(bad.error)).toMatch(/PDF|pdf|Invalid|格式|结构/i);
  });
});
