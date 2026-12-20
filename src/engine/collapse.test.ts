/**
 * collapseIssues —— 语法塌缩一票否决的判据测试
 * ---------------------------------------------------------
 * 这个检查器存在的唯一理由：aiScore 对"只剩光杆主语"的句子给 0 分，等于**奖励删除**。
 * 不补这道否决，bestOf 与 LLM 择优都会稳定挑出删得最狠的那一稿。
 * 因此两侧都要测：漏（真塌句没抓到）和误杀（正常改写被判坏）同样致命——
 * 误杀会让择优全部淘汰、静默退化成单趟生成。
 */
import { describe, it, expect } from "vitest";
import { collapseIssues, humanize } from "./humanize.ts";

describe("collapseIssues（真塌句必须抓到）", () => {
  it("谓语被删成光杆主语", () => {
    expect(collapseIssues("人工智能技术展望未来。", "人工智能技术。").length).toBeGreaterThan(0);
    expect(collapseIssues("这种技术被广泛使用于医疗诊断。", "这种技术。").length).toBeGreaterThan(
      0,
    );
  });

  it("塌句被垫词补了语气词也要认（'人工智能技术吧。'）", () => {
    expect(collapseIssues("人工智能技术展望未来。", "人工智能技术吧。").length).toBeGreaterThan(0);
    expect(collapseIssues("人工智能技术展望未来。", "人工智能技术呢。").length).toBeGreaterThan(0);
  });

  it("含'在/被'等字的塌句不许漏——deletionStubIssues 正是含这些字就放行的", () => {
    expect(
      collapseIssues("这种技术被广泛应用于医疗诊断。", "这种技术被广泛。").length,
    ).toBeGreaterThan(0);
  });

  it("多句里只塌一句也要报", () => {
    const o = "第一句正常表达完整意思。人工智能技术。第三句也是完整的句子。";
    expect(
      collapseIssues("第一句正常表达完整意思。人工智能技术展望未来。第三句也是完整的句子。", o),
    ).toHaveLength(1);
  });
});

describe("collapseIssues（正常改写不得误杀）", () => {
  it("换词改写（非逐字前缀）不判塌", () => {
    expect(
      collapseIssues("该产品受到广泛关注，并得到广泛认可。", "该产品大家都很关注，口碑也不错。"),
    ).toEqual([]);
  });

  it("原样保留的短句不判塌（差分为 0）", () => {
    expect(collapseIssues("这个功能确实好用。", "这个功能确实好用。")).toEqual([]);
    expect(collapseIssues("说实话，这事不好办。", "说实话，这事不好办。")).toEqual([]);
  });

  it("冒号引导的列举结构两侧口径一致，不得整批误报（历史 bug）", () => {
    expect(
      collapseIssues(
        "这个方案有三个方面需要考量：第一是成本，第二是效率。",
        "这个方案有三个方面需要考量：第一是成本。",
      ),
    ).toEqual([]);
  });

  it("嵌套前缀型文本不误杀：短句恰好是长句的严格前缀时（「字」重复串）", () => {
    // 硬门槛既有测试用的就是这种文本（11/15/19… 个"字"），原样返回时不得报任何问题
    const text = [12, 16, 20, 24].map((n) => "字".repeat(n - 1) + "。").join("");
    expect(collapseIssues(text, text)).toEqual([]);
    // 共享词头的正常改写同理：被截的那句若仍在输出里，就不算塌缩
    const o = "这个方案要考量成本。这个方案要考量成本和效率。";
    expect(collapseIssues(o, o)).toEqual([]);
  });

  it("极短小句（<4 字）不参与判定，避免误杀'脑子木。'这类正常口语", () => {
    expect(collapseIssues("脑子木。", "脑子木。")).toEqual([]);
    expect(collapseIssues("今天周三。", "今天周三。")).toEqual([]);
  });

  it("因果短语被拆成两个完整分句时不判塌缩", () => {
    expect(
      collapseIssues(
        "初步判断为电机散热风扇轴承卡死导致散热失效。",
        "初步判断为电机散热风扇轴承卡死，结果散热失效。",
      ),
    ).toEqual([]);
  });

  it("列表项的破折号被正规化成逗号时不判塌缩", () => {
    expect(collapseIssues("3. 张伟——数据分析师", "3. 张伟，数据分析师")).toEqual([]);
  });

  it("论文关键词短条不按正文前缀误判", () => {
    expect(
      collapseIssues(
        "数字经济已成为重要发动机。关键词：数字经济；县域经济。",
        "数字经济已成为重要发动机。关键词：数字经济；县域经济。",
      ),
    ).toEqual([]);
  });

  it("顿号并列项不当作独立小句误判塌缩", () => {
    const orig =
      "计费结构方面，分段计价的精细化程度大幅提高，换乘优惠普遍实施。永乐年间先后设立镇守中官，宣德以后镇守中官逐步召回。";
    const out =
      "计费结构方面，分段计价、按里程计价在长距离线路上普及。换乘优惠、月票折扣等复合票种不断丰富。永乐年间先后设立镇守总兵、巡抚都御史、镇守中官，成为三堂制度。随着镇守总兵地位下降，镇守中官逐渐召回。";
    expect(collapseIssues(orig, out)).toEqual([]);
  });

  it("省略号改成句号但后续内容仍在，不判塌缩", () => {
    expect(
      collapseIssues("没有人理解我……为什么是背后呢？", "没有人理解我。为什么是背后呢？"),
    ).toEqual([]);
  });

  it("原文即顿号并列项、输出改逗号后不借另一处同名前缀误判塌缩", () => {
    const orig =
      "分段计价的精细化程度大幅提高。计费结构方面，分段计价、按里程计价在长距离线路上普及，而市区线路多维持均一票价。";
    const out =
      "分段计价的精细化程度大幅提高。计费结构方面，分段计价，按里程计价在长距离线路上普及。市区线路多维持均一票价。";
    expect(collapseIssues(orig, out)).toEqual([]);
  });

  it("同义改写/插逗号断句后的原小句不误判为截断塌缩", () => {
    expect(collapseIssues("曹云金表示将加强自我约束。", "曹云金表示，将强化自我约束。")).toEqual(
      [],
    );
    expect(collapseIssues("第二间房子里的猴子再三努力。", "第二间房子里，猴子再三努力。")).toEqual(
      [],
    );
    expect(
      collapseIssues("他决定改变心态，学会感恩与满足。", "他决定改变心态，学会感恩和满足。"),
    ).toEqual([]);
    expect(
      collapseIssues(
        "第一间房子里，食物搁在地上；第二间房子里的猴子再三努力，终因食物放得太高。",
        "第一间房子里，食物搁在地上；第二间房子里，食物悬挂在屋顶上；第二间房子里的猴子再三使劲，终因食物放得太高。",
      ),
    ).toEqual([]);
    expect(
      collapseIssues(
        "和布克赛尔县推出了一项创新举措——养老金领取指纹认证制度的具体实施方式如下。",
        "和布克赛尔县推出了一项创新举措——养老金领取指纹认证制度。养老金领取指纹认证制度的具体执行方式如下。",
      ),
    ).toEqual([]);
  });

  it("闭引号收口后的转述被同义改写，不误判为截断塌缩", () => {
    const orig =
      "信中曾有这句话：“倘当崩溃之际，竟尚幸存，当乞红背心扫上海马路耳”有观点认为是鲁迅预感到的而作出的判断。";
    const out =
      "信中曾有这句话：“倘当崩溃之际，竟尚幸存，当乞红背心扫上海马路耳”，有观点认为是鲁迅所预感的而作出的判断。";
    expect(collapseIssues(orig, out)).toEqual([]);
  });

  it("真实引擎全强度全种子输出零误报（择优不能被掐死）", () => {
    // 语料取自元压测的 corpusA 首三段，跑 60 次确定性改写
    const docs = [
      "高位推动顶层设计，各地压茬推进、挂图作战。我们要锚定目标、紧扣主题，牵住牛鼻子、下好先手棋。",
      "我们拉通底层架构，以增长组合拳打透关键路径，通过复盘收敛打法、拉齐认知，最终击穿痛点。",
      "值得注意的是，在当今社会，随着人工智能技术的快速发展，AI 写作工具应运而生。综上所述，人工智能技术至关重要。",
    ];
    for (const d of docs) {
      for (const intensity of [0.2, 0.5, 0.9, 1.0]) {
        for (let seed = 0; seed < 5; seed++) {
          const out = humanize(d, { intensity, seed });
          expect(collapseIssues(d, out), `${intensity}/${seed}: ${out.slice(0, 40)}`).toEqual([]);
        }
      }
    }
  });
});
