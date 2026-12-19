import { humanizeBestOf } from "../../src/engine/humanize-bestof";
import { candidateReview } from "../../src/engine/candidate-quality";
import { llmOutputIssues } from "../../src/api/llm-output-guard";
import { writeFileSync } from "node:fs";
const pairs = [
  [
    "对象顺序",
    "本次检查涉及东仓和西仓。\n\n前者负责收货，后者负责发货。",
    "本次检查涉及西仓和东仓。\n\n前者负责收货，后者负责发货。",
  ],
  [
    "职责对调",
    "甲组与乙组参加演练。\n\n前者负责登记，后者负责接待。",
    "甲组与乙组参加演练。\n\n前者负责接待，后者负责登记。",
  ],
  [
    "对象替换",
    "两条线路分别为南线和北线。\n\n前者已经停运，后者仍在运行。",
    "两条线路分别为南线和北线。\n\n后者已经停运，前者仍在运行。",
  ],
  [
    "指称变化",
    "小周去车站接人。\n\n他把行李送到了楼上。",
    "小周去车站接人。\n\n她把行李送到了楼上。",
  ],
  [
    "因果转折",
    "昨晚机房停电，服务器没有按时恢复运行。\n\n因此，今天的测试推迟到下午进行。",
    "昨晚机房停电，服务器没有按时恢复运行。\n\n然而，今天的测试推迟到下午进行。",
  ],
  [
    "转折因果",
    "试运行期间到店人数有所增加。\n\n然而，平均客单价仍在下降。",
    "试运行期间到店人数有所增加。\n\n因此，平均客单价仍在下降。",
  ],
];
const rows = pairs.map(([id, input, bad]) => ({
  id,
  input,
  bad,
  accepted: candidateReview(input)(bad) !== "reject",
  issues: llmOutputIssues(input, bad),
  runs: [2, 17, 31, 71, 109].map(
    (seed) => humanizeBestOf(input, { style: "plain", intensity: 0.6, seed, candidates: 8 }).text,
  ),
}));
for (const r of rows) console.log(r.id, r.accepted, r.issues, JSON.stringify(r.runs[0]));
writeFileSync(
  new URL(process.argv.includes("--baseline") ? "before.json" : "after.json", import.meta.url),
  JSON.stringify(rows, null, 2),
  { flag: process.argv.includes("--baseline") ? "wx" : "w" },
);
