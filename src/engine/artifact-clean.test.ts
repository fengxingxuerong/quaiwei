/**
 * 2026-12-25 第 39 轮：AI 引用/聊天残留回归。
 *
 * 来源：humanizer-pro `eval/fixtures/artifact-leakage.md`。中文稿同样会出现
 * turn0search0 / oaicite / AI 来源 utm 参数 / 零宽字符；这些不是文风问题，
 * 是模型把工具痕迹留在了正文里，必须在改写前清掉。
 */
import { describe, it, expect } from "vitest";
import { stripArtifactLeakage } from "./artifact-clean";
import { humanize } from "./humanize";

describe("stripArtifactLeakage", () => {
  it("删除搜索引用、引用标记与零宽字符", () => {
    const src = "结论如下turn0search0，见 contentReference[oaicite:4]{index=4}。\u200b";
    const out = stripArtifactLeakage(src);
    expect(out).not.toMatch(/turn0search0|oaicite|\u200b/);
    expect(out).toContain("结论如下");
  });

  it("只删 AI 来源参数，保留普通 URL 参数", () => {
    const src =
      "详见 https://example.org/a?utm_source=chatgpt.com 和 https://example.org/b?id=42&page=2";
    const out = stripArtifactLeakage(src);
    expect(out).toContain("https://example.org/a");
    expect(out).not.toContain("utm_source=chatgpt.com");
    expect(out).toContain("https://example.org/b?id=42&page=2");
  });

  it("围栏代码与行内代码原样保留", () => {
    const src = "说明：\n```\nconst x = 'turn0search0';\n```\n行内 `oai_citation` 也不动。";
    expect(stripArtifactLeakage(src)).toBe(src);
  });

  it("humanize 入口先清残留，正文不再带 AI 引用 token", () => {
    const src = "值得注意的是，这项研究由某团队完成turn0search0，数据来源可靠。\u200b";
    const out = humanize(src, { intensity: 0.8, seed: 1 });
    expect(out).not.toMatch(/turn0search0|\u200b/);
    expect(out).toContain("这项研究");
  });
});
