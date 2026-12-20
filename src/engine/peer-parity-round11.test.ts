import { describe, it, expect } from "vitest";
import { humanize } from "./humanize.ts";
import { denominalize, stripWhenFrame } from "./humanize-replace.ts";
import { condensePlain } from "./plain-writing.ts";
import { isHardWrappedBlock } from "./text-shield.ts";

/**
 * 第十一轮：同类精品机制对齐
 *  - lieflat-less-ai-tone 规则 4：去掉「当 X 时，」的翻译腔配对壳（保守版只删「当」）
 *  - shuorenhua / human-writing 名词化层：对 X 进行调整、起到…作用、具有…意义/价值、双提升
 *  - human-writing short_streak 审计暴露的高强度回归：单换行紧排元数据头/硬换行不得被拉成空行
 */
describe("第十一轮 · 翻译腔「当 X 时」壳", () => {
  it("去掉句首「当」但保留「X 时，」的时间关系", () => {
    expect(stripWhenFrame("当车辆停驶或行驶速度低于每小时12公里时，系统会自动报警。")).toBe(
      "车辆停驶或行驶速度低于每小时12公里时，系统会自动报警。",
    );
    expect(stripWhenFrame("当问题出现时，先排查配置。")).toBe("问题出现时，先排查配置。");
  });

  it("不误伤词内「当」和「当……的时候」", () => {
    for (const s of [
      "每当遇到困难时，他都会想起这句话。",
      "正当我准备出门时，电话响了。",
      "他当时没有回答，当然也没有否认。",
      "当今社会，信息传播很快。",
      "当天气冷的时候，记得加衣服。",
    ]) {
      expect(stripWhenFrame(s), s).toBe(s);
    }
  });

  it("humanize 主路径与 preserve 路径都能生效，且引号内不动", () => {
    const src = "当用户从一个蜂窝移动到另一个蜂窝时，设备会自动切换。";
    const main = humanize(src, { intensity: 0.9, seed: 42, style: "plain" });
    expect(main).toContain("用户从一个蜂窝移动到另一个蜂窝时，");
    expect(main).not.toContain("当用户");
    const preserve = humanize(src, { intensity: 0.3, seed: 42, style: "plain" });
    expect(preserve).toContain("用户从一个蜂窝移动到另一个蜂窝时，");
    expect(preserve).not.toContain("当用户");
    const quoted = humanize("他说：“当用户登录时，系统会发邮件。”", {
      intensity: 0.9,
      seed: 42,
      style: "plain",
    });
    expect(quoted).toContain("当用户登录时");
  });
});

describe("第十一轮 · 名词化还原扩展", () => {
  it("对 X 进行了 Y → Y 了 X（报告体动宾还原）", () => {
    expect(condensePlain("明朝对成祖的政策进行了调整。", 0.9)).toContain("调整了成祖的政策");
    const out = humanize("对成祖的政策进行了调整，起到了决定性的作用。", {
      intensity: 0.9,
      seed: 42,
      style: "plain",
    });
    expect(out).toContain("调整了成祖的政策");
    expect(out).not.toContain("起到了");
    expect(out).toContain("起了");
  });

  it("起到…作用 / 具有…意义 / 具有…价值 / 双提升", () => {
    expect(denominalize("这项举措起到了决定性的作用。")).toBe("这项举措起了决定性的作用。");
    expect(denominalize("这项举措起到示范作用。")).toBe("这项举措起示范作用。");
    expect(denominalize("工程具有重要的科学与现实意义。")).toBe("工程科学与现实意义重大。");
    expect(denominalize("这项技术具有重要的应用价值。")).toBe("这项技术应用价值很高。");
    expect(denominalize("实现了效率与质量的双提升。")).toBe("效率与质量都提升了。");
  });

  it("收口只在句读处，不拆定语或并列结构", () => {
    expect(denominalize("这是一份具有重要意义的文件。")).toBe("这是一份具有重要意义的文件。");
    expect(denominalize("具有重要的理论意义和实践价值。")).toBe("具有重要的理论意义和实践价值。");
  });
});

describe("第十一轮 · 紧排硬换行与元数据头保真", () => {
  it("isHardWrappedBlock 识别元数据头/硬换行，放过普通整行段落与场景块", () => {
    expect(isHardWrappedBlock("来源：本机网关\n体裁：技术方案\n生成时间：2026-11-10")).toBe(true);
    expect(isHardWrappedBlock("第一行没有句号\n第二行也没有句号。")).toBe(true);
    expect(isHardWrappedBlock("第一段有句号。\n第二段也有句号。")).toBe(false);
    expect(isHardWrappedBlock("【场景：会议室】\n张总：开始吧？")).toBe(false);
    expect(isHardWrappedBlock("单行没有句号")).toBe(false);
  });

  it("高强度主路径保留元数据头单换行，不制造四个短促单句段", () => {
    const src =
      "来源：本机网关\n体裁：技术方案体\n目标长度：1200 字；主题：数据中台建设\n生成时间：2026-11-10T19:39:54.341Z\n\n值得注意的是，对政策进行了调整，具有重要的现实意义。";
    const out = humanize(src, { intensity: 0.9, seed: 42, style: "plain" });
    expect(out).toContain(
      "来源：本机网关\n体裁：技术方案体\n目标长度：1200 字；主题：数据中台建设\n生成时间：2026-11-10T19:39:54.341Z\n\n",
    );
    expect(out).toContain("调整了政策");
    expect(out).toContain("现实意义重大");
    // 原文 4 行元数据头被保持为 1 个紧排块；输出按空行切段不应把它拆成 4 段
    expect(out.split(/\n\n+/)[0].split("\n")).toHaveLength(4);
  });

  it("硬换行块保留单换行；正常每行一段（行末句号）仍拉成空行；场景块仍分段", () => {
    const hard = humanize(
      "第一行没有句号\n第二行也没有句号。\n\n第三段值得注意的是，团队本周完成了联调。",
      { intensity: 0.9, seed: 42, style: "plain" },
    );
    expect(hard).toContain("第一行没有句号\n第二行也没有句号。");
    expect(hard).not.toContain("第一行没有句号\n\n第二行");

    const lines = humanize("第一段值得注意的是，这里有个问题。\n第二段综上所述，这里也有个问题。", {
      intensity: 0.9,
      seed: 42,
      style: "plain",
    });
    expect(lines).toContain("。\n\n");

    const dialog = humanize("【场景：会议室】\n张总：开始吧？\n李工：好的。", {
      intensity: 0.9,
      seed: 42,
      genre: "dialogue",
    });
    expect(dialog.split(/\n\n+/).filter((p) => p.trim())).toHaveLength(3);
  });
});
