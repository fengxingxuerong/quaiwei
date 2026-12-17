// 额外的定向压力样本，避开首轮 35 篇原文。按关键短语和断句核对，不能估计总体错误率。
import { humanizeBestOf } from "../../src/engine/humanize-bestof";
import { writeFileSync } from "node:fs";

const cases: [string, string, RegExp][] = [
  [
    "因果否定",
    "没有证据表明短期内的温度波动导致了样本损坏。调查组将继续复核记录。",
    /没有证据表明[^。！？]*导致了样本损坏/,
  ],
  [
    "因果推测",
    "无法确定前一周的连续降雨是否导致部分线路延误，运营部门仍在核实。",
    /无法确定[^。！？]*是否导致/,
  ],
  ["可能性", "此次政策调整可能使得供应周期延长，但具体影响仍需观察。", /可能使得供应周期延长/],
  [
    "条件否定",
    "如果投入不足导致项目暂停，管理方不得直接扣除全部款项。",
    /如果[^。！？]*导致[^。！？]*不得/,
  ],
  ["名词主语", "这次排班变动使得夜班工人的休息时间缩短了两个小时。", /排班变动使得/],
  [
    "充分条件",
    "只要在周三之前提交资料，就能参加本轮评审。每人仅有一次机会。",
    /只要[^。！？]*[就便]能/,
  ],
  ["必要条件", "只有仓库完成清点并确认无误，财务部门才能办理退款。", /只有[^。！？]*才能/],
  [
    "搭配",
    "这项服务有助于缩短现场办理时间，还有助于减少纸张浪费。",
    /^(?!.*帮上)(?=.*利于|.*有助于)/,
  ],
  [
    "固定短语",
    "社区和学校应共同探索互利共赢的合作方案，争取实现长期稳定的合作。",
    /互利(?:共赢|双赢)/,
  ],
  [
    "数量与单位",
    "初检合格率为 92.6%，复检后为 96.1%，两次相差 3.5 个百分点。",
    /92\.6%[\s\S]*96\.1%[\s\S]*3\.5 个百分点/,
  ],
  [
    "原有复叠",
    "春天栽下的苹果树终于结果了。爷爷说，周末回家再一起商量商量。",
    /果树终于结果了[\s\S]*商量商量/,
  ],
  [
    "并列",
    "项目要求平台提供多语言、多地区的售后服务，并设立统一的服务热线。",
    /多语言[^。！？]*多地区/,
  ],
];
const rows = [];
for (const [id, input, check] of cases) {
  for (const intensity of [0.3, 0.6, 0.9]) {
    for (const seed of [11, 29, 53, 101, 613]) {
      const r = humanizeBestOf(input, { intensity, seed, style: "plain", candidates: 8 });
      rows.push({
        id,
        input,
        intensity,
        seed,
        output: r.text,
        match: check.test(r.text),
        changed: input !== r.text,
        fallback: "keptOriginal" in r && r.keptOriginal === true,
      });
    }
  }
}
for (const [id] of cases) {
  const row = rows.filter((x) => x.id === id);
  console.log(
    id,
    row.filter((x) => !x.match).length,
    "misses;",
    row.filter((x) => x.changed).length,
    "changed",
    row.find((x) => !x.match)?.output ?? "",
  );
}
const file = process.argv.includes("--baseline") ? "holdout-before.json" : "holdout-after.json";
writeFileSync(new URL(file, import.meta.url), JSON.stringify(rows, null, 2) + "\n", {
  flag: file.includes("before") ? "wx" : "w",
});
