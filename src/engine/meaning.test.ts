import { describe, expect, it } from "vitest";
import { candidateReview } from "./candidate-quality";
import { humanize } from "./humanize";
import { humanizeBestOf } from "./humanize-bestof";
import { sentenceShuffleParagraph } from "./structural-shuffle";

describe("约束、对象与顺序", () => {
  it.each([
    ["东仓现有 36 箱，西仓现有 52 箱。", "东仓现有 52 箱，西仓现有 36 箱。"],
    ["甲组不能提前入场，乙组可以提前入场。", "甲组可以提前入场，乙组不能提前入场。"],
    ["净收入上升了 4%。", "净收入下降了 4%。"],
    ["东仓：36 箱，西仓：52 箱。", "东仓：52 箱，西仓：36 箱。"],
    ["周一收货。周二发货。", "周二发货。周一收货。"],
    ["报销额不得高于 50 元。", "报销额不得少于 50 元。"],
    ["小林负责排版。小孙负责校对。前者到场。", "小孙负责校对。小林负责排版。前者到场。"],
    ["报销金额不得超过 400 元。", "报销金额不得低于 400 元。"],
    ["请先断开同步，再删除本地副本。", "请先删除本地副本，再断开同步。"],
    ["库存积压导致采购减少。", "采购减少导致库存积压。"],
    ["活动期间全部场次免费，夜场除外。", "活动期间全部场次免费，包括夜场。"],
    [
      "只有本周新登记的用户才能领取，老用户不得领取。",
      "只有老用户才能领取，本周新登记的用户不得领取。",
    ],
    [
      "甲店的销售额增长了 10%，乙店的销售额下降了 10%。",
      "甲店的销售额下降了 10%，乙店的销售额增长了 10%。",
    ],
    ["首先检查门票。然后登记姓名。", "首先登记姓名。然后检查门票。"],
  ])("淘汰改错关系的稿子 %s", (before, after) =>
    expect(candidateReview(before)(after)).toBe("reject"),
  );

  it.each([
    ["东仓现有 36 箱，西仓现有 52 箱。", "西仓现有 52 箱。东仓现有 36 箱。"],
    ["甲组不能提前入场，乙组可以提前入场。", "乙组可以提前入场，甲组不能提前入场。"],
    ["今年成本下降了 3%，收入上升了 4%。", "今年成本降低了 3%。收入增加了 4%。"],
    ["会议时长不得超过 30 分钟。", "会议时长不得超过30分钟。"],
    ["上限为 25 人。", "报名上限为 25 人。"],
  ])("放行等义调整 %s", (a, b) => expect(candidateReview(a)(b)).toBe("ok"));

  it("默认关闭换序时也锁住称谓、时间和总结位置", () => {
    const text =
      "青枫小学在城南。白鹭书屋在江边。小河车站在山脚。松木公园在北面。综上所述，这几个地方都可以步行到达。";
    for (const seed of [13, 34, 55, 610]) {
      const o = humanize(text, { intensity: 0.9, seed, style: "plain", structural: false });
      expect(o).toMatch(/青枫.*白鹭.*小河.*松木.*步行/s);
    }
  });
  it.each([
    "王敏负责撰写报告。李明负责整理数据。前者将在周一提交初稿。后者将在周三交付表格。两人的任务不能互换。",
    "印刷厂周一收到初稿。编辑周二交回校样。设计师周三改完封面。校对员周四确认页码。样书周五送达。",
  ])("显式开启重排也不移动有依赖的段落 %s", (input) => {
    expect(sentenceShuffleParagraph(input, () => 0.35, 0.9)).toBe(input);
    for (const structural of [false, true]) {
      const out = humanizeBestOf(input, {
        intensity: 0.6,
        seed: 34,
        candidates: 8,
        style: "plain",
        structural,
      }).text;
      expect(out).toMatch(
        input.includes("王敏") ? /王敏.*李明.*前者.*后者/s : /周一.*周二.*周三.*周四.*周五/s,
      );
    }
  });
  it("保留时长、程度、排版用词，区分管理语境", () => {
    for (const seed of [13, 21, 34, 55, 89]) {
      const o = humanize(
        "图标对齐到网格。对齐文本后请保存。试点仅持续了两周，在一定程度上缓解了压力。",
        { intensity: 1, seed },
      );
      expect(o).toContain("对齐到网格");
      expect(o).toContain("持续了两周");
      expect(o).not.toMatch(/说不好缓解|在有些方面缓解/);
    }
  });
});
