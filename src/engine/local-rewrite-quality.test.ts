import { describe, expect, it } from "vitest";
import { humanize } from "./humanize";
import { humanizeBestOf } from "./humanize-bestof";
import { replaceTemplates, replaceVocab } from "./humanize-replace";
import { relaxDunhao, splitOnConnectors } from "./shuffle/primitives";
import { shuffleSentencesSafe } from "./shuffle/structure";
import { createBoundaryLedger } from "./sentence-boundary";
import { fragmentFrontCanStand } from "./humanize-primitives";

describe("本地改写保留原文中的逻辑关系", () => {
  it.each([
    "不能据此推断打折活动导致了营业额下降。",
    "这些变化可能使得交付日期延后。",
    "尚无证据表明线路老化导致设备停机。",
    "如果降温导致延期，主办方不得收取额外费用。",
    "调查组仍无法确定连续三天的降雨是否导致部分线路延误。",
  ])("保留因果从句，不登记虚假的切点：%s", (text) => {
    const ledger = createBoundaryLedger();
    expect(splitOnConnectors(text, () => 0, 1, ledger)).toBe(text);
    expect(ledger.cuts).toEqual([]);
  });

  it("保留充分条件", () => {
    const out = replaceTemplates("只要按时提交，就能参加评审。", () => 0, 1);
    expect(out).toMatch(/只要按时提交，[就便]能参加评审/);
  });

  it("保留否定关系的等义改写不被全部淘汰", () => {
    const input = "此次故障并非由操作失误引起，而是源于硬件老化。";
    const result = humanizeBestOf(input, { intensity: 1, seed: 42, candidates: 8, style: "plain" });
    expect(result.keptOriginal).toBeUndefined();
    // 2026-12-20 第五轮：翻案句不再改写成「不是…而是…」而是倒装成正向语序，
    // 既保留否定关系（候选评审已把「而非」归一为「不是」），又拆掉外部检查器硬禁的
    // 「并非/不是…而是…」句式。
    expect(result.text).toBe("此次故障源于硬件老化，而非由操作失误引起。");
  });

  it("保留两个任务的义务语气", () => {
    for (const conjunction of ["也要", "又要"]) {
      const src = "既要核实数据，" + conjunction + "征得同意。";
      for (const rng of [0, 0.9]) {
        expect(replaceTemplates(src, () => rng, 1)).toMatch(/要核实数据，[也又还]要征得同意/);
      }
    }
  });

  it("保留共用中心词的并列修饰语，致辞称呼留在段首", () => {
    for (const phrase of [
      "大会的国际化、专业化水平提高",
      "全方位、一站式的售后服务",
      "多语言、多地区的内容",
    ]) {
      expect(relaxDunhao(phrase, () => 0, 1)).toBe(phrase);
    }
    const sentences = [
      "尊敬的各位来宾，大家好！",
      "今天我们相聚在这里。",
      "现场非常热闹。",
      "活动即将开始。",
    ];
    const values = [0.01, 0.01, 0.9];
    expect(shuffleSentencesSafe(sentences, () => values.shift() ?? 0.9, 1)[0]).toBe(sentences[0]);
  });

  it("不调换分号列举和相邻的独立句", () => {
    const sents = [
      "申请规则如下。",
      "第一步先登记；",
      "第二步再付费；",
      "核验后出发。",
      "其他事项稍后公布。",
    ];
    for (const n of [0.1, 0.45, 0.7, 0.8]) {
      const turns = [n, 0.1, 0.9];
      expect(shuffleSentencesSafe(sents, () => turns.shift() ?? 0.99, 1)).toEqual(sents);
    }
  });

  it("技术与日常表达中的飞轮、护城河不应被当成商业比喻", () => {
    for (const t of [
      "让飞轮转起来",
      "发动机飞轮",
      "飞轮转速",
      "护城河水位",
      "古城的护城河",
      "对齐方式",
      "心智发育",
    ]) {
      expect(replaceVocab(t, () => 0.5, 1)).toBe(t);
    }
  });

  it("商业固定搭配整组改写，不把动词搭配拆成病句", () => {
    const input =
      "我们要构建生态闭环，打造护城河，让飞轮转起来。团队需对齐心智，沉淀经验，反哺业务。";
    for (let seed = 0; seed < 15; seed++) {
      const out = humanize(input, { seed, intensity: 1, style: "plain" });
      expect(out).not.toMatch(/滚雪球转起来|一致思路|建防住|完整回路|倒灌回来|让循环转起来/);
    }
  });

  it("不在介词短语中截断主句", () => {
    expect(fragmentFrontCanStand("通过对需求进行深入分析")).toBe(false);
    expect(fragmentFrontCanStand("通过对比我们发现了差异")).toBe(true);
  });

  it("避免替身与左侧原文重复，保持右侧重复保护", () => {
    expect(replaceVocab("互利共赢", () => 0.9, 1)).not.toContain("互利互利");
    expect(replaceVocab("生态环境", () => 0, 1)).toBe("生态环境");
  });

  it("有助于能接动词短语，通过能接整合动作", () => {
    expect(replaceVocab("有助于进一步改进", () => 0.9, 1)).not.toContain("帮上");
    expect(replaceVocab("通过整合资源", () => 0, 1)).toMatch(/^通过/);
  });

  it("不再把「打造」替换成残缺动词「做/建」", () => {
    const src = "在社区建设中，我们要努力打造更加温暖、更有活力的公共空间。";
    for (const r of [0, 0.3, 0.6, 0.9, 0.99]) {
      const out = replaceVocab(src, () => r, 1);
      expect(out).toContain("打造");
      expect(out).not.toMatch(/[做建]更加温暖/);
    }
    for (let seed = 0; seed < 20; seed++) {
      const out = humanize(src, { seed, intensity: 1, style: "plain" });
      expect(out).toContain("打造");
      expect(out).not.toMatch(/[做建]更加温暖/);
    }
  });

  it("共享接抽象宾语不再变「共用成果」，融合不再变「合在一起」，总而言之不产出残句", () => {
    const shareSrc = "人工智能应当让每一个人都能共享技术进步的成果。";
    for (const r of [0, 0.3, 0.6, 0.9, 0.99]) {
      const out = replaceVocab(shareSrc, () => r, 1);
      expect(out).not.toContain("共用技术进步");
      expect(out).toContain("共享技术进步");
    }
    expect(replaceVocab("知识共享。", () => 0, 1)).toBe("知识共享。");
    expect(replaceVocab("共享单车。", () => 0, 1)).toContain("共用单车");
    for (const r of [0, 0.5, 0.9]) {
      const fused = replaceVocab("推动数字技术与制造业加速融合。", () => r, 1);
      expect(fused).not.toContain("合在一起");
      expect(fused).toContain("交融");
      expect(replaceVocab("总而言之，面对变化要保持冷静。", () => r, 1)).not.toContain(
        "一句话概括",
      );
    }
  });

  it("「不断」接趋势动词时保留原词，不产出「频频」等频次副词病句", () => {
    const trendVerbs =
      "(?:提高|提升|改善|增强|完善|优化|发展|壮大|丰富|满足|推进|加强|深化|创新|突破|扩大|增长|增加|减少|降低|拓展|延伸|夯实|健全|规范|巩固|强化|升级|融合|积累|释放|激发|培育|转变|调整)";
    for (const src of [
      "不断提升居民的获得感与幸福感。",
      "不断完善公共文化服务体系。",
      "不断增强群众的参与热情。",
      "不断发展壮大集体经济。",
      "不断推进改革创新。",
      "不断扩大服务覆盖面。",
    ]) {
      for (const r of [0, 0.3, 0.6, 0.9, 0.99]) {
        const out = replaceVocab(src, () => r, 1);
        expect(out).toContain("不断");
        expect(out).not.toMatch(/频频/);
        expect(out).not.toMatch(new RegExp(`(?:一直|接连|不停)${trendVerbs}`));
      }
    }
    // 「不断」后接非趋势动词仍可替换，但替身表里不再含「频频」
    for (const r of [0, 0.5, 0.9, 0.99]) {
      expect(replaceVocab("新问题不断涌现。", () => r, 1)).not.toContain("频频");
    }
  });

  it("书面搭配和距离单位不能随词汇替换丢失", () => {
    const src = "深入分析业务与技术的深度融合。通过持续优化服务，整合多方资源，打通最后一公里。";
    const out = replaceVocab(src, () => 0.8, 1, "plain", true);
    expect(out).toContain("深入分析");
    expect(out).toContain("深度融合");
    expect(out).toContain("通过持续优化");
    expect(out).toContain("整合多方资源");
    expect(out).toContain("一公里");
    expect(fragmentFrontCanStand("我们将围绕用户需求")).toBe(false);
    expect(replaceVocab("反馈闭环和沉淀物", () => 0, 1)).toBe("反馈闭环和沉淀物");
  });

  it("保留作者本来的复叠和结果了", () => {
    const input = "苹果树终于结果了。我们回家再商量商量。";
    expect(humanizeBestOf(input, { seed: 7, candidates: 3 }).rejected).toBe(0);
  });

  it("单次生成和默认八稿择优都不能再拼出三类病句", () => {
    const input =
      "双方将实现互利共赢。这项措施有助于进一步提高服务质量。不能据此推断打折活动导致了营业额下降。";
    for (const seed of [7, 42, 20261214, 18, 99]) {
      for (const intensity of [0.3, 0.6, 0.9]) {
        const opts = { seed, intensity, style: "plain" as const };
        for (const out of [
          humanize(input, opts),
          humanizeBestOf(input, { ...opts, candidates: 8 }).text,
        ]) {
          expect(out).not.toMatch(/互利互利|帮上进一步|。结果了/);
          expect(out).toMatch(/不能据此推断[^。]*导致了/);
        }
      }
    }
  });
});
