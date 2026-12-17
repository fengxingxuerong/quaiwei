// 仅复核已记录的数据。不会读取密钥，不访问网络。
const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8");
const results = JSON.parse(read("results.json"));
const samples = JSON.parse(read("samples.json"));
const first = JSON.parse(read("outputs.json")),
  last = JSON.parse(read("outputs-after.json"));
const cases = samples.map((s, i) => {
  const { id } = s;
  const a = first[i],
    b = last[i],
    f = results.fresh[i];
  assert(a.id === id && b.id === id && f.id === id);
  assert.deepEqual(a.amd, b.amd);
  assert.equal(a.amd.engine, "llm");
  assert.equal(b.local.engine, "local");
  const choices = {
    original: s.input,
    local: a.local.output,
    newLocal: b.local.output,
    amd: a.amd.output,
  };
  for (const r of f.reviews) {
    for (const group of r.order) assert(group.every((key) => choices[key] === choices[group[0]]));
  }
  return {
    ...s,
    ...f,
    choices,
    internal: [a.local.before, a.local.after, b.local.after, a.amd.after],
    duration: a.amd.elapsedMs,
  };
});
assert.equal(cases.length, 8);
assert.equal(cases.filter((s) => s.choices.amd === s.input).length, 5);
const rows = results.labeled;
assert.equal(rows.length, 200);
assert.equal(new Set(rows.map((x) => x.hash[0])).size, 200);
for (const r of rows) {
  for (const k of ["internal", "xy", "yb"]) {
    assert.equal(r[k].length, 3);
    assert(r[k].every((n) => Number.isFinite(n) && n >= 0 && n <= 100));
  }
  for (const k of ["xy", "yb"]) {
    if (r.hash[1] === r.hash[2]) assert.equal(r[k][1], r[k][2]);
  }
}
function statistics(subset, key) {
  const mean = (i) => subset.reduce((n, x) => n + x[key][i], 0) / subset.length;
  const count = (i) => subset.filter((x) => x[key][i] >= 50).length;
  const down = (i) => subset.filter((x) => x[key][0] >= 50 && x[key][i] < 50).length;
  const up = (i) => subset.filter((x) => x[key][0] < 50 && x[key][i] >= 50).length;
  const avg = [0, 1, 2].map((i) => +mean(i).toFixed(3));
  return { avg, above: [0, 1, 2].map(count), crossings: [1, 2].map((i) => [down(i), up(i)]) };
}
function summarize(set) {
  return [1, 0].map((label) => {
    const r = set.filter((x) => x.label === label);
    return {
      label,
      n: r.length,
      internal: statistics(r, "internal"),
      xy: statistics(r, "xy"),
      yb: statistics(r, "yb"),
      changedAfter: r.filter((x) => x.hash[0] !== x.hash[2]).length,
      punctuationOnly: r.filter((x) => !x.edits[1] && x.hash[0] !== x.hash[2]).length,
      warnings: r.filter((x) => x.flags[1].some(Boolean)).length,
      disagree: [0, 1, 2].map((i) => r.filter((x) => x.xy[i] >= 50 !== x.yb[i] >= 50).length),
    };
  });
}
const groups = { all: summarize(rows) };
for (const band of [200, 400, 600, 800]) {
  groups[band] = summarize(rows.filter((x) => x.band === band));
  assert(groups[band].every((x) => x.n === 25));
}
const summary = {
  groups,
  unchangedAmd: cases.filter((s) => s.choices.amd === s.input).map((s) => s.id),
  stableBlind: cases.filter((x) => x.matched).map((x) => [x.id, x.reviews[0].winner]),
  changedLocal: rows.filter((x) => x.hash[1] !== x.hash[2]).length,
};
console.log(JSON.stringify(summary.groups.all));
console.log(
  "same text when using AMD",
  summary.unchangedAmd,
  "matched votes",
  summary.stableBlind.length,
);
fs.writeFileSync(path.join(__dirname, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
const data = JSON.stringify({
  cases,
  groups,
  stress: results.stress,
  projector: results.projector,
}).replace(/</g, "\\u003c");
const tmpl = read("report.template.html");
assert.equal(tmpl.split("__DATA__").length, 2);
const target = process.argv[2] || "QuAiWei-实际效果与盲评.html";
assert(target.endsWith(".html"));
fs.writeFileSync(
  target,
  tmpl.replace("__DATA__", () => data),
);
