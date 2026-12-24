/**
 * 生成长文“人工盲评包”：原文 / 全删 / 承接增强 三份稿，甲乙丙随机。
 *
 * 只读竞品语料，不调用模型，不写仓库外内容；输出：
 *   blind-kit-short.md / blind-kit-full.md  给评审人看（不含身份）
 *   score-sheet.md                           评分表
 *   answer-key.json                          评审结束后再看的对照表
 *   README.md                                操作说明
 *
 * 用法：npx tsx scripts/make-longform-blind-kit.ts [--out 目录] [--seed 20261225]
 */
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { rewriteLongform } from "../src/engine/longform-rewrite";

const SOURCES = [
  "D:/projects/_peerrepos-20261223/humanize-cn/test/paper.txt",
  "D:/projects/_peerrepos-20261223/humanize-cn/test/轻资产运营模式下M公司财务风险管理研究（最新版完整版）.txt",
];
const SHORT_IDS = new Set([
  "paper.txt#21",
  "paper.txt#28",
  "轻资产运营模式下M公司财务风险管理研究（最新版完整版）.txt#17",
  "轻资产运营模式下M公司财务风险管理研究（最新版完整版）.txt#332",
  "轻资产运营模式下M公司财务风险管理研究（最新版完整版）.txt#437",
  "轻资产运营模式下M公司财务风险管理研究（最新版完整版）.txt#518",
]);
const LABELS = ["甲", "乙", "丙"] as const;
type VariantName = "original" | "delete" | "connective";

interface Variant {
  name: VariantName;
  text: string;
  hash: string;
}

interface Item {
  id: string;
  file: string;
  blockIndex: number;
  visibleChars: number;
  variants: Variant[];
}

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback;
}

const outDir = path.resolve(arg("--out", "evidence/longform-human-blind-20261225"));
const seed = Number(arg("--seed", "20261225")) || 20261225;

function sha(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

/** 用哈希排序做确定性随机，避免 Math.random 复跑结果漂移。 */
function shuffled<T>(rows: T[], salt: string): T[] {
  return [...rows].sort((a, b) => {
    const ha = sha(`${salt}|${JSON.stringify(a)}`);
    const hb = sha(`${salt}|${JSON.stringify(b)}`);
    return ha.localeCompare(hb);
  });
}

function collect(): Item[] {
  const items: Item[] = [];
  for (const source of SOURCES) {
    if (!fs.existsSync(source)) throw new Error(`源文件不存在：${source}`);
    const text = fs.readFileSync(source, "utf8");
    const del = rewriteLongform(text, { seed, collapseStyle: "delete" });
    const con = rewriteLongform(text, { seed, collapseStyle: "connective" });
    const delMap = new Map(
      del.report.targetDetails
        .filter((t) => t.mode === "action-only")
        .map((t) => [t.blockIndex, t]),
    );
    const conMap = new Map(
      con.report.targetDetails
        .filter((t) => t.mode === "action-only")
        .map((t) => [t.blockIndex, t]),
    );
    const file = path.basename(source);
    for (const [blockIndex, target] of delMap) {
      const candidate = conMap.get(blockIndex);
      if (!candidate) continue;
      const variants: Variant[] = [
        { name: "original", text: target.before, hash: sha(target.before) },
        { name: "delete", text: target.after, hash: sha(target.after) },
        { name: "connective", text: candidate.after, hash: sha(candidate.after) },
      ];
      items.push({
        id: `${file}#${blockIndex}`,
        file,
        blockIndex,
        visibleChars: target.before.replace(/\s+/g, "").length,
        variants,
      });
    }
  }
  return items;
}

function renderItem(item: Item, index: number): string {
  const order = shuffled(item.variants, `${item.id}|${seed}`);
  return [
    `## 第 ${index + 1} 项 · ${item.id} · ${item.visibleChars} 可见字`,
    "",
    "> 下面三段是同一段的三种处理稿；请独立判断，不要参考其他项。",
    "",
    ...order.flatMap((variant, i) => [
      `### ${LABELS[i]}`,
      "",
      variant.text
        .split("\n")
        .map((line) => `> ${line}`)
        .join("\n"),
      "",
    ]),
    "---",
    "",
  ].join("\n");
}

function renderKit(items: Item[]): string {
  return [
    "# 长文改写人工盲评（匿名）",
    "",
    "评审人：____________　日期：____________",
    "",
    "## 怎么评",
    "",
    "1. 每项有甲、乙、丙三段，身份已打乱；不要打开 `answer-key.json`。",
    "2. 先通读三段，再按“更像真人”“事实/数字/条件是否完整”“有没有指代不清或语义断裂”判断。",
    "3. 在 `score-sheet.md` 填排名：1=最好，2=中间，3=最差；允许并列（如 1/1/3）。",
    "4. 综合最佳填“甲/乙/丙/平”；如果三段差不多，填“平”。",
    "5. 至少评短集 6 项；有时间再评全集 9 项。",
    "",
    "> 注意：不要因为某段更长、更完整就默认选它；这次比较的是“删套话后的自然度”，不是字数。",
    "",
    "---",
    "",
    ...items.map((item, i) => renderItem(item, i)),
  ].join("\n");
}

function renderScoreSheet(shortItems: Item[], fullItems: Item[]): string {
  const row = (item: Item) => `| ${item.id} |  |  |  |  |  |`;
  return [
    "# 长文盲评评分表",
    "",
    "评审人：____________　日期：____________",
    "",
    "排名：1=最好，2=中间，3=最差；可并列。breaks 填 `none/minor/major`。",
    "",
    "## 短集（建议至少评这 6 项）",
    "",
    "| 项目 | 更像真人（甲/乙/丙） | 事实保真（甲/乙/丙） | 语义断裂（甲/乙/丙） | 综合最佳 | 备注 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...shortItems.map(row),
    "",
    "## 全集（9 项，可选）",
    "",
    "| 项目 | 更像真人（甲/乙/丙） | 事实保真（甲/乙/丙） | 语义断裂（甲/乙/丙） | 综合最佳 | 备注 |",
    "| --- | --- | --- | --- | --- | --- |",
    ...fullItems.map(row),
    "",
  ].join("\n");
}

function main(): void {
  const all = collect();
  if (all.length < 9) throw new Error(`只收集到 ${all.length} 段，预期 9 段`);
  const shortItems = all.filter((item) => SHORT_IDS.has(item.id));
  const fullItems = all;
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, "blind-kit-short.md"), renderKit(shortItems), "utf8");
  fs.writeFileSync(path.join(outDir, "blind-kit-full.md"), renderKit(fullItems), "utf8");
  fs.writeFileSync(
    path.join(outDir, "score-sheet.md"),
    renderScoreSheet(shortItems, fullItems),
    "utf8",
  );
  fs.writeFileSync(
    path.join(outDir, "answer-key.json"),
    `${JSON.stringify(
      {
        seed,
        sets: { short: shortItems.map((i) => i.id), full: fullItems.map((i) => i.id) },
        items: Object.fromEntries(
          all.map((item) => {
            const order = shuffled(item.variants, `${item.id}|${seed}`);
            return [
              item.id,
              {
                file: item.file,
                blockIndex: item.blockIndex,
                visibleChars: item.visibleChars,
                labels: Object.fromEntries(order.map((v, i) => [LABELS[i], v.name])),
                hashes: Object.fromEntries(order.map((v, i) => [LABELS[i], v.hash])),
              },
            ];
          }),
        ),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  fs.writeFileSync(
    path.join(outDir, "README.md"),
    [
      "# 长文人工盲评包",
      "",
      "这是“语义合并前”的人工 gate：同一段原文、全删稿、承接增强稿，甲乙丙随机。",
      "",
      "## 文件",
      "",
      "- `blind-kit-short.md`：6 项短集，建议先评这一份；",
      "- `blind-kit-full.md`：9 项全集，含两篇长论文的长段；",
      "- `score-sheet.md`：评分表；",
      "- `answer-key.json`：身份对照，**评完再看**，否则盲评失效。",
      "",
      "## 建议",
      "",
      "- 1~2 名评审独立评，不要互相讨论；",
      "- 至少评短集 6 项；",
      "- 评完把 `score-sheet.md` 填好回传，我再按评审结果决定是否做语义合并。",
      "",
      `生成 seed：\`${seed}\`；重新生成：\`npx tsx scripts/make-longform-blind-kit.ts\`。`,
      "",
    ].join("\n"),
    "utf8",
  );
  console.log(`已生成 ${outDir}`);
  console.log(`短集 ${shortItems.length} 项，全集 ${fullItems.length} 项`);
}

main();
