// 用产品本地路径跑固定样本，仅冻结择优时取的时钟种子。离线执行，不读取用户设置。
import { runHumanize, DEFAULT_API } from "../../src/api/llm";
import { DEFAULT_LOCAL } from "../../src/store";
import { readFileSync, writeFileSync } from "node:fs";

const samples: [string, string, string[]][] = [
  [
    "周报",
    "值得注意的是，客服团队通过持续优化工单流程，有效提升了整体服务效率。具体而言，平均响应时间从 18 分钟缩短至 12 分钟，重复工单占比从 9.5% 降到 6.2%。综上所述，这一举措为后续工作的顺利开展奠定了坚实的基础。",
    ["18 分钟", "12 分钟", "9.5%", "6.2%"],
  ],
  [
    "宣传稿",
    "在当今快速发展的数字化时代，云桥平台致力于为中小企业提供全方位、一站式的解决方案。通过整合多方资源，平台不仅能够有效降低运营成本，而且能够进一步提升企业的核心竞争力。展望未来，我们将持续赋能合作伙伴，实现互利共赢。",
    ["云桥平台", "中小企业"],
  ],
  [
    "行业评论",
    "毋庸置疑，阅读空间的建设具有十分重要的意义。首先，它能够有效满足居民多元化的阅读需求。其次，它有助于进一步推动社区文化建设。最后，值得强调的是，开放时间比装修预算更值得关注。",
    ["开放时间", "装修预算"],
  ],
  [
    "工作计划",
    "为了进一步提升协作效率，我们将围绕用户需求，打造全链路的反馈闭环。通过对需求进行深入分析，实现业务与技术的深度融合。与此同时，团队还将持续沉淀最佳实践，形成可复制、可推广的方法论。",
    ["团队", "技术"],
  ],
  [
    "对照实验",
    "本研究纳入 240 名参与者，随机分为两组。干预组的平均得分提高了 2.1 分，但组间差异无统计学意义（p = 0.08）[@li2025]。值得注意的是，现有证据尚不足以证明干预有效。",
    ["240", "2.1", "p = 0.08", "[@li2025]", "无统计学意义", "尚不足以证明"],
  ],
  [
    "限制条件",
    "仅当订单尚未发货且未使用优惠券时，买家才可以直接取消订单。已经发货的订单不得取消，但可以申请退货。超过 7 天的申请不予受理，质量问题除外。",
    ["仅当", "尚未发货", "未使用", "不得取消", "7 天", "质量问题除外"],
  ],
  [
    "因果关系",
    "并非因为到店人数减少，营业额才下降。恰恰相反，本周进店人数增加了 12%，但平均客单价从 80 元降至 62 元。不能据此推断打折活动导致了营业额下降。",
    ["并非", "12%", "80 元", "62 元", "不能据此推断"],
  ],
  [
    "技术文档",
    "## 安装说明\n\n请使用 Node.js 22 及以上版本。\n\n- [x] 安装依赖\n- [ ] 运行测试\n\n```sh\nnpm run build\n```\n\n详见 [项目文档](https://example.org/doc?v=2)。",
    [
      "## 安装说明",
      "Node.js 22",
      "- [x] 安装依赖",
      "- [ ] 运行测试",
      "```sh\nnpm run build\n```",
      "[项目文档](https://example.org/doc?v=2)",
    ],
  ],
  [
    "日常叙事",
    "下雨那天我忘了带伞。刚跑到楼下，门卫老周从窗户里探出半个身子，递给我一把伞。伞骨断了两根，撑开以后，雨正好落在我左肩上。",
    ["老周", "两根", "左肩"],
  ],
  [
    "对话",
    "“你几点到的？”\n“九点差五分。”\n“那你怎么不敲门？”\n“我听见你在里头唱歌，想等你唱完。”",
    ["九点差五分", "敲门", "唱完"],
  ],
  [
    "通知",
    "周六 9:30 到 11:00，图书馆二楼停电检修。一楼照常开放。已经预约二楼座位的读者，请到服务台换座，不用重新排队。",
    ["9:30", "11:00", "二楼", "一楼", "不用重新排队"],
  ],
  ["极短输入", "明天见。", ["明天见。"]],
];
const fixture = JSON.parse(
  readFileSync(new URL("../../scripts/realcase/cases.json", import.meta.url), "utf8"),
).cases as { id: string; text: string }[];
async function main() {
  const rows = [];
  const clock = Date.now;
  try {
    for (const [id, input, anchors] of [
      ...samples,
      ...fixture.map(({ id, text }): [string, string, string[]] => [id, text, []]),
    ]) {
      for (const intensity of [0.3, 0.6, 0.9]) {
        for (const seed of [20261214, 42, 7]) {
          Date.now = () => seed;
          const r = await runHumanize(
            input,
            intensity,
            { ...DEFAULT_API, enabled: false },
            undefined,
            false,
            undefined,
            DEFAULT_LOCAL,
            true,
          );
          if (r.usedApi || !r.text.trim()) throw new Error(id);
          const numbers = (s: string) => JSON.stringify((s.match(/\d+(?:\.\d+)?%?/g) ?? []).sort());
          rows.push({
            id,
            intensity,
            seed,
            engine: r.engine,
            before: r.before.score,
            after: r.after.score,
            changed: input !== r.text,
            keptOriginal: r.bestOf?.keptOriginal ?? false,
            rejected: r.bestOf?.rejected ?? 0,
            numbersMatch: numbers(input) === numbers(r.text),
            missing: anchors.filter((a) => !r.text.includes(a)),
            input,
            output: r.text,
          });
        }
      }
    }
  } finally {
    Date.now = clock;
  }
  // results.json 留作 4e295b8 对照，不用新版结果覆盖。
  writeFileSync(
    new URL("./results-after.json", import.meta.url),
    JSON.stringify(rows, null, 2) + "\n",
  );
  const custom = samples.map((x) => x[0]);
  const existing = fixture.map((x) => x.id);
  for (const group of [custom, existing, [...custom, ...existing]]) {
    for (const level of [0.3, 0.6, 0.9]) {
      const set = rows.filter((r) => r.intensity === level && group.includes(r.id));
      const mean = (key: "before" | "after") =>
        (set.reduce((sum, r) => sum + r[key], 0) / set.length).toFixed(2);
      console.log({
        level,
        n: set.length,
        before: mean("before"),
        after: mean("after"),
        down: set.filter((r) => r.after < r.before).length,
        up: set.filter((r) => r.after > r.before).length,
        changed: set.filter((r) => r.changed).length,
        numberDifferences: set.filter((r) => !r.numbersMatch).length,
        missing: set.filter((r) => r.missing.length > 0).length,
        knownPhrases: set.filter((r) =>
          ["互利互利", "结果了", "帮上进一步"].some(
            (p) => r.output.includes(p) && !r.input.includes(p),
          ),
        ).length,
      });
    }
  }
}
void main();
