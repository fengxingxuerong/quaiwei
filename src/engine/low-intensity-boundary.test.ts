import { describe, it, expect } from "vitest";
import { humanize } from "./humanize.ts";

describe("低强度（<0.35）默认保句界（2026-12-20 第三轮优化）", () => {
  // 2026-12-24：原样本「该空间作为展览场地…」加入「作为+身份」与总量名词切句守卫后，
  // legacy 也不再从这两处切开（Humanizer-zh `bounds_negation` 判官指出否定范围漂移）。
  // 换一条不含这两种结构的长句，继续验证 legacy 的旧切句行为本身没被删掉。
  const splittingSample =
    "这套系统上线已经三个月，覆盖了大部分门店，但仍有不少员工反映操作步骤偏多，培训成本也一直降不下来。管理方表示，后续会视情况调整。";
  const changingSample =
    "值得注意的是，这套方案在实践中仍然存在不少问题。综上所述，团队需要统一思路，狠抓落实。";
  const count = (s: string) => (s.match(/[。！？!?]/g) || []).length;

  it("0.3 档默认与 preserve 逐字一致，不再把逗号长句切成多句", () => {
    const auto = humanize(splittingSample, { intensity: 0.3, style: "plain", seed: 20261220 });
    const preserve = humanize(splittingSample, {
      intensity: 0.3,
      style: "plain",
      seed: 20261220,
      sentenceBoundary: "preserve",
    });
    expect(auto).toBe(preserve);
    expect(count(auto)).toBe(count(splittingSample));
    // 显式 legacy 仍保留旧行为（用于回归/高级场景）
    const legacy = humanize(splittingSample, {
      intensity: 0.3,
      style: "plain",
      seed: 20261220,
      sentenceBoundary: "legacy",
    });
    expect(count(legacy)).toBeGreaterThan(count(splittingSample));
  });

  it("保边界不等于不改：0.3 档仍执行词汇/套话级润色", () => {
    const out = humanize(changingSample, { intensity: 0.3, style: "plain", seed: 1 });
    expect(out).not.toBe(changingSample);
    expect(count(out)).toBe(count(changingSample));
  });

  it("0.6 档默认回退纯标点切碎，显式 legacy 仍保留旧行为", () => {
    const def = humanize(splittingSample, { intensity: 0.6, style: "plain", seed: 20261220 });
    const legacy = humanize(splittingSample, {
      intensity: 0.6,
      style: "plain",
      seed: 20261220,
      sentenceBoundary: "legacy",
    });
    expect(count(def)).toBe(count(splittingSample));
    expect(count(legacy)).toBeGreaterThan(count(splittingSample));
  });

  it("保边界路径不改句中的 URL / 邮箱（含链接的句子整句冻结）", () => {
    const withUrl =
      "信息来源见中文百科条目正文 https://example.com/wiki/item?x=1&y=2 ，联系邮箱 dev-support@example.com 。\n\n值得注意的是，综上所述，团队需要统一思路，狠抓落实。";
    const out = humanize(withUrl, { intensity: 0.3, style: "plain", seed: 1 });
    expect(out).toContain("https://example.com/wiki/item?x=1&y=2");
    expect(out).toContain("dev-support@example.com");
    expect(count(out)).toBe(count(withUrl));
    expect(out).not.toBe(withUrl);
  });
});
