import { describe, expect, it } from "vitest";
import { parseProjectProfile } from "./project-profile.ts";

describe("parseProjectProfile", () => {
  it("解析不动术语与语感样本，去重/去列表符号/保留段落", () => {
    const p = parseProjectProfile(`# 项目偏好

## 不动
- 配置中心
- \`链路治理\`
- 配置中心
1. 灰度发布

## 语感样本
我平时写东西不爱绕弯子。先把结论摆出来，再补原因。
句子有长有短。

## 其他
这段不应进入语感样本。
`);
    expect(p.terms).toEqual(["配置中心", "链路治理", "灰度发布"]);
    expect(p.voiceSample).toContain("我平时写东西不爱绕弯子");
    expect(p.voiceSample).toContain("句子有长有短");
    expect(p.voiceSample).not.toContain("这段不应进入");
  });

  it("别名 section、CRLF、注释和代码围栏", () => {
    const p = parseProjectProfile(
      "# x\r\n## Terms\r\n<!-- 注释 -->\r\n`产品名`\r\n## Voice sample\r\n```\r\n样本里的代码\r\n```\r\n",
    );
    expect(p.terms).toEqual(["产品名"]);
    expect(p.voiceSample).toContain("样本里的代码");
  });

  it("没有可识别 section 时返回空配置，不把正文当术语", () => {
    const p = parseProjectProfile("这是一段说明。\n没有 section。");
    expect(p).toEqual({ terms: [], voiceSample: "" });
    expect(parseProjectProfile(undefined as unknown as string)).toEqual({
      terms: [],
      voiceSample: "",
    });
  });

  it("术语 section 里的代码围栏不把后续标题当术语", () => {
    const p = parseProjectProfile("## 不动\n```\n不是术语\n```\n真术语\n");
    expect(p.terms).toContain("真术语");
    expect(p.terms).not.toContain("不是术语");
  });

  it("术语长度/数量上限与声线样本 5000 字上限", () => {
    const terms = Array.from({ length: 220 }, (_, i) => `术语${i}`).join("\n");
    const p = parseProjectProfile(`## 不动\n${terms}\n单\n${"长".repeat(41)}\n`);
    expect(p.terms).toHaveLength(200);
    expect(p.terms).not.toContain("单");
    expect(p.terms.some((t) => t.length > 40)).toBe(false);

    const voice = parseProjectProfile(`## 语感样本\n${"字".repeat(6000)}`);
    expect(voice.voiceSample).toHaveLength(5000);
  });
});
