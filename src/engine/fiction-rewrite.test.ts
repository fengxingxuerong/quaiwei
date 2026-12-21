import { describe, expect, it } from "vitest";
import { rewriteFictionTells, DENSE_FICTION_CHANGE_BUDGET } from "./fiction-rewrite";
import { countFictionTells } from "./fiction-tells";
import { humanize } from "./humanize";
import { humanizeSingle } from "./humanize-enhancement-apply";
import { humanizeBestOf } from "./humanize-bestof";
import { rewriteGate } from "./rewrite-gate";
import { detectAI } from "./detector";
import { replaceVocab } from "./humanize-replace";
import { makeRng } from "./humanize-primitives";

const OHSTORY_DEMO = `从团长办公室出来，江晨的脚步不由自主地转向了排练厅。

排练厅里空无一人，只有一架旧钢琴静静地立在角落，仿佛在等待着什么。

他深吸一口气，缓缓坐下，指尖悬在琴键上方，眼底闪过一丝复杂的情绪。

这一刻，他终于明白了什么叫做命运的安排——不是巧合，而是一种冥冥之中的注定。

指尖落下的瞬间，旋律如流水般倾泻而出，仿佛整个世界都安静了下来。

没有犹豫，没有生涩，没有任何多余的动作，只有最纯粹的音符在空气中缓缓流淌。

走廊上的脚步声戛然而止。

键盘手的喉结滚动了一下，手中的搪瓷杯微微颤抖。

身后的战友们目光渐渐变了，那些原本准备好的调侃，仿佛被一只无形的手扼住了咽喉。

他的声音不大，却像一颗石子投进了平静的湖面：“江导什么时候学的钢琴？”

这不是一次简单的弹奏，而是一场蓄谋已久的惊艳亮相。

而这一切，才刚刚开始。

没人知道，这段旋律将在十四天后，掀起怎样的惊涛骇浪。`;

const FICTION =
  "她指尖微微泛白，声音不大却带着不容置疑的冷意。\n\n“你早就知道了？”他问。\n\n不是害怕，而是愤怒。她深吸一口气，空气仿佛瞬间凝固。她缓缓抬起头，眼底闪过一丝复杂的情绪，嘴角勾起一抹冷笑。这一刻，她终于明白，命运的齿轮已经开始转动。这不是结束，而是新的开始。";

describe("网文/叙事套式自动改写（第二十一轮）", () => {
  it("密集套式段落被改成平实叙述，套式命中清零且保留原意与句界", () => {
    const out = rewriteFictionTells(FICTION);

    expect(out).toContain("她手指发紧，语气很冷。");
    expect(out).toContain("那是愤怒。");
    expect(out).toContain("她吸了口气，周围安静下来。");
    expect(out).toContain("她抬起头，眼神变了变，冷笑了一声。");
    expect(out).toContain("她这才明白，有些事已经变了。");
    expect(out).toContain("这只是开始。");
    // 原稿里的引号台词一字不动
    expect(out).toContain("“你早就知道了？”他问。");

    for (const s of out.split(/\n+/).filter(Boolean)) {
      expect(countFictionTells(s), s).toBe(0);
    }
  });

  it("偶发一句套词的正常叙事不触发改写", () => {
    const normal =
      "她深吸一口气，推开门，问柜台后的店员还有没有靠窗的位置。店员查了查本子，说只剩最后一桌。";
    expect(rewriteFictionTells(normal)).toBe(normal);
  });

  it("覆盖更多高频微动作/反应/收尾套式，改后检测命中为零", () => {
    const dense =
      "他眸色一沉，喉结滚了滚，指节微微泛白，倒吸一口凉气。她肩膀微微颤抖，眉头一紧，下唇抿紧，嘴角微微上扬。";
    const out = rewriteFictionTells(dense);
    expect(out).toContain("他眼神变了变，喉咙动了动，手指发紧，吸了口气。");
    expect(out).toContain("她肩膀抖了一下，皱了皱眉，抿了抿嘴，笑了一下。");
    for (const s of out.split(/[。！？!?]/).filter((x) => x.trim())) {
      expect(countFictionTells(s), s).toBe(0);
    }
  });

  it("引号里的台词与引文原样保留，只改引号外叙述", () => {
    const withQuote =
      "“她深吸一口气，空气仿佛瞬间凝固，眼底闪过一丝复杂的情绪。”他把台词念完。她嘴角勾起一抹冷笑，深吸一口气，空气仿佛瞬间凝固。";
    const out = rewriteFictionTells(withQuote);
    expect(out).toContain("“她深吸一口气，空气仿佛瞬间凝固，眼底闪过一丝复杂的情绪。”");
    expect(out).not.toContain("嘴角勾起一抹冷笑");
    expect(out).not.toContain("空气仿佛瞬间凝固。");
  });

  it("改写不删数字与专名，也不改否定事实", () => {
    const withFact =
      "她深吸一口气，空气仿佛瞬间凝固，桌上的 3 份合同和「星海计划」都还在，金额不是 10% 而是 20%。";
    const out = rewriteFictionTells(withFact);
    expect(out).toContain("3 份合同");
    expect(out).toContain("「星海计划」");
    expect(out).toContain("10%");
    expect(out).toContain("20%");
  });

  it("完整 humanize 流程能清掉探针套式，代理分下降；正式/学术稿不启用该改写", () => {
    const out = humanize(FICTION, { intensity: 0.8, seed: 20261221, style: "plain" });
    expect(out).toContain("她手指发紧，语气很冷。");
    expect(out).toContain("她吸了口气，周围安静下来。");
    expect(out).not.toContain("命运的齿轮");
    expect(out).not.toContain("嘴角勾起一抹冷笑");
    expect(out).toContain("“你早就知道了？”他问。");
    expect(out).not.toMatch(/不是害怕[^。]*而是愤怒/);

    const after = detectAI(out).probability;
    expect(after).toBeLessThan(detectAI(FICTION).probability);
    expect(after).toBeLessThanOrEqual(20);

    const official = humanizeSingle(FICTION, {
      intensity: 0.8,
      seed: 20261221,
      style: "plain",
      officialDoc: true,
    });
    expect(official).toContain("命运的齿轮");
  });

  it("改写率超默认 75% 回退线时，密集网文专用预算放行且默认门禁不放松", () => {
    const out = humanize(FICTION, {
      intensity: 0.8,
      seed: 20261221,
      style: "plain",
      rewriteGate: false,
    });
    const defaultGate = rewriteGate(FICTION, out);
    expect(defaultGate.action).toBe("rollback");
    const fictionGate = rewriteGate(FICTION, out, {
      changeRateBudget: DENSE_FICTION_CHANGE_BUDGET,
    });
    expect(fictionGate.action).toBe("pass");
    expect(fictionGate.change.rollbackAt).toBe(95);
  });

  it("多候选择优接受密集网文改写稿，不再整批淘汰回退原文", () => {
    const result = humanizeBestOf(FICTION, {
      intensity: 0.8,
      seed: 20261221,
      style: "plain",
      candidates: 4,
    });
    expect(result.keptOriginal).toBeUndefined();
    expect(result.rejected).toBe(0);
    expect(result.text).toContain("她吸了口气，周围安静下来。");
    expect(result.text).not.toContain("命运的齿轮");
    expect(result.gate.action).toBe("pass");
  });

  it("第二十七轮：oh-story 官方改前样例跑完整流程后无错换/无残句/无同类套式", () => {
    for (const seed of [1, 2, 3]) {
      const out = humanize(OHSTORY_DEMO, { intensity: 0.8, seed, style: "plain" });
      expect(out, `seed=${seed}`).toContain("脚步声戛然而止。");
      expect(out, `seed=${seed}`).not.toContain("戛可是止");
      expect(out, `seed=${seed}`).not.toContain("戛不过止");
      expect(out, `seed=${seed}`).not.toContain("不由自主地");
      expect(out, `seed=${seed}`).not.toContain("才刚刚开始");
      expect(out, `seed=${seed}`).not.toContain("没人知道");
      expect(out, `seed=${seed}`).not.toContain("不是巧合，而是");
      expect(out, `seed=${seed}`).not.toContain("声音不大，却");
      expect(out, `seed=${seed}`).not.toMatch(/[。！？]\s*(?:仿佛|似乎|好像)整个世界/);
      expect(out, `seed=${seed}`).not.toMatch(/那些原本准备好的调侃。/);
      expect(out, `seed=${seed}`).toContain("“江导什么时候学的钢琴？”");
    }
  });

  it("第二十七轮：全文密集时单句只有 1 处套式的段落也按 force 改写", () => {
    const oneTell = "而这一切，才刚刚开始。";
    expect(rewriteFictionTells(oneTell)).toBe(oneTell);
    expect(rewriteFictionTells(oneTell, true)).toBe("而这一切，才刚开始。");
    expect(rewriteFictionTells("没人知道，这段旋律将在十四天后掀起波澜。", true)).toBe(
      "谁也没料到，这段旋律将在十四天后掀起波澜。",
    );
  });

  it("第二十七轮：「然而」紧贴汉字时保留固定搭配，句首仍可替换", () => {
    expect(replaceVocab("走廊上的脚步声戛然而止。", makeRng(1), 1, "plain")).toBe(
      "走廊上的脚步声戛然而止。",
    );
    expect(replaceVocab("他悄然而至。", makeRng(1), 1, "plain")).toBe("他悄然而至。");
    expect(replaceVocab("然而，问题还在。", makeRng(1), 1, "plain")).not.toContain("然而");
  });
});
