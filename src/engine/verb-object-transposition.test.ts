import { describe, it, expect } from "vitest";
import { humanize } from "./humanize.ts";
import { denominalize } from "./humanize-replace.ts";

describe("「进行 + 对象 + 动作」动宾倒装（竞品对照优化 2026-12-20 第二轮）", () => {
  it("安全搭配改成直接动宾", () => {
    expect(denominalize("并计划在周五进行配置调整。")).toBe("并计划在周五调整配置。");
    expect(denominalize("下周进行系统测试。")).toBe("下周测试系统。");
    expect(denominalize("先进行数据备份，再进行权限设置。")).toBe("先备份数据，再设置权限。");
  });

  it("并列动作、未知对象、培训类不误切", () => {
    const keep = [
      "计划进行系统升级改造。",
      "即将进行性能测试评估。",
      "本周进行压力测试。",
      "下午进行安全培训。",
    ];
    for (const s of keep) expect(denominalize(s)).toBe(s);
  });

  it("humanize 端到端不再留下「进行配置调整」或残句「周五配置调整」", () => {
    const src = "我们正在对系统进行全面测试，并计划在周五进行配置调整。测试尚未完成。";
    for (const seed of [20260905, 20261220]) {
      const out = humanize(src, { intensity: 0.6, style: "plain", seed });
      expect(out).toContain("调整配置");
      expect(out).not.toContain("进行配置调整");
      expect(out).not.toContain("周五配置调整");
    }
  });
});
