import { readFileSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { humanizeBestOf } from "../../src/engine/humanize-bestof";
import { hardFidelityIssues } from "../../scripts/open-source-humanizer-checks";

interface Draft {
  id: string;
  genre: string;
  text: string;
}
interface Output {
  id: string;
  genre: string;
  input: string;
  seed: number;
  intensity: number;
  output: string;
}
const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");
const drafts = read("../../scripts/fixtures/open-source/sgaofen-zh-drafts.jsonl")
  .trim()
  .split("\n")
  .map((s) => JSON.parse(s) as Draft);
// 读完样本后选定的提示词，仅用于在同一批稿件中查找需要通读的片段。
const sampleTests = {
  time: /(?:^|[。！？；\n])(?:本周|下周|上周|本月|下月|上月|昨天|今天|明天|(?:\d{4}年)?\d{1,2}月\d{1,2}日|周[一二三四五六日])(?:[（(][^。()（）\n]{1,32}[）)])?(?:早晨|凌晨|早上|上午|下午|晚上|中午)?(?:\d{1,2}[点时](?:半|许|\d{1,2}分)?)?。/g,
  register:
    /(?:搞定|办妥|啃硬骨头|一拍即合|干出了名堂|聊到|一门心思|说白了就是|收个尾|这事儿|头一件|先说一个|打了底|扎下去|撑了腰|看得出来|打了个底|倒灌回来|调好|这块地盘|不光|没停过)/g,
  particles: /[吧呢嘛呀呗啦哈哦][。！？]/g,
  modal: /。(?:可|能|需要|不得|必须|应当|更存在|确认|却忽略了|但平均)(?=[\u4e00-\u9fff])/g,
  lostNumber: /[一二三四五六七八九十]、/g,
};
const get = (s: string, re: RegExp): string[] => s.match(re) ?? [];

function review(x: Output) {
  const flags = Object.entries(sampleTests)
    .filter(([id, rx]) => {
      const m = get(x.output, rx),
        n = get(x.input, rx);
      if (id === "lostNumber") return n.length >= 2 && m.length < n.length;
      if (
        (id === "register" || id === "particles") &&
        !["paper", "email", "report"].includes(x.genre)
      )
        return false;
      return m.some((w) => !n.includes(w));
    })
    .map(([k]) => k);
  return {
    id: x.id,
    seed: x.seed,
    hash: createHash("sha256").update(x.output).digest("hex"),
    changed: x.input !== x.output,
    fidelity: hardFidelityIssues(x.input, x.output).length,
    flags,
  };
}
type RecordRow = ReturnType<typeof review>;
const inputs = drafts.flatMap((x) =>
  [2, 17, 109].map((seed) => ({ id: x.id, genre: x.genre, input: x.text, seed, intensity: 0.6 })),
);
assert.equal(inputs.length, 306);
const capture = process.argv[2];
if (capture) {
  // 首次归档上版桌面端实测输出，禁止覆盖已冻结的参考数据。
  const saved = JSON.parse(readFileSync(capture, "utf8")) as Output[];
  assert.equal(inputs.length, saved.length);
  const previous = saved.map((r, i) => {
    for (const k of ["id", "genre", "seed", "intensity", "input"] as const)
      assert.equal(r[k], inputs[i][k]);
    return review(r);
  });
  writeFileSync(
    new URL("corpus-before.json", import.meta.url),
    JSON.stringify(previous, null, 2) + "\n",
    { flag: "wx" },
  );
}
const previous = JSON.parse(read("corpus-before.json")) as RecordRow[];
const current = inputs.map((x) =>
  review({
    ...x,
    output: humanizeBestOf(x.input, {
      intensity: x.intensity,
      seed: x.seed,
      candidates: 8,
      style: "plain",
      structural: false,
      enhancementMode: false,
    }).text,
  }),
);
assert.equal(previous.length, current.length);
for (const [i, r] of current.entries()) {
  assert.equal(r.id, previous[i].id);
  assert.equal(r.seed, previous[i].seed);
}
function summarize(data: RecordRow[]) {
  const signals = Object.fromEntries(
    Object.keys(sampleTests).map((k) => {
      const hits = data.filter((r) => r.flags.includes(k));
      return [k, { runs: hits.length, drafts: new Set(hits.map((x) => x.id)).size }];
    }),
  );
  return {
    changed: data.filter((x) => x.changed).length,
    fidelityIssues: data.filter((x) => x.fidelity).length,
    signals,
  };
}
const report = {
  runs: current.length,
  previous: summarize(previous),
  current: summarize(current),
  changedBetweenBuilds: current.filter((x, i) => x.hash !== previous[i].hash).length,
};
console.log(JSON.stringify(report));
writeFileSync(
  new URL("corpus-after.json", import.meta.url),
  JSON.stringify(current, null, 2) + "\n",
);
writeFileSync(
  new URL("corpus-summary.json", import.meta.url),
  JSON.stringify(report, null, 2) + "\n",
);
assert.equal(report.current.fidelityIssues, 0);
