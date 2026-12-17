import { describe, expect, it } from "vitest";
import { alignRevisions, composeRevision, revisionWarnings } from "./revision";
import { diffPassage } from "./diff";

describe("作者视角与语气", () => {
  const check = (original: string, proposed: string) =>
    revisionWarnings({ original, proposed, first: 0, last: 0 });
  it("第一人称被改成机构行为时提示", () =>
    expect(check("我们完成调查。", "中心完成调查。")).toContain("作者视角"));
  it("推测改成肯定时提示", () => expect(check("或许有效。", "有效。")).toContain("推测语气"));
  it("引语和自我评价不算作者称谓", () =>
    expect(check("他说：“我来。”自我评价。", "他答应来。个人评价。")).not.toContain("作者视角"));
  it("同类推测词互换不提示", () =>
    expect(check("我们也许迟到。", "我们可能迟到。")).not.toContain("推测语气"));
});
describe("逐句审阅配对", () => {
  it.each([
    ["  原文。\r\n\t保留文本！  ", "改完了。\n保留文本！"],
    ["重复。重复。\n重复。", "重复。\n改动。重复。重复。"],
    ["", "整段新增"],
    ["全删。", ""],
    ["“第一句话！”\n\n 保留。\n", "“第二句话！”\n 保留。"],
    ["  \n", "\n\n"],
    ["甲方。乙方。", "乙方。甲方。"],
    ["开头重复。".repeat(3500), "开头重复。".repeat(3499) + "最后一句。"],
  ])("选任一整稿都逐字保真 %#", (a, b) => {
    const groups = alignRevisions(a, b);
    expect(composeRevision(groups, new Set())).toBe(b);
    expect(composeRevision(groups, new Set(groups.map((_, i) => i)))).toBe(a);
  });
  it("拆句合句作为整体，不逐个错配，后一处仍可单独撤销", () => {
    const x = "周一开始营业，周二才会发货。\n\n",
      y = "周一开始营业。周二才会发货。\n";
    for (const [a, b] of [
      [x, y],
      [y, x],
    ]) {
      const g = alignRevisions(a + "次日即可收货。", b + "次日就能收货。");
      expect(g).toHaveLength(2);
      expect(composeRevision(g, new Set([0]))).toBe(a + "次日就能收货。");
      expect(composeRevision(g, new Set([1]))).toBe(b + "次日即可收货。");
    }
  });
  it("换序时不能把两条指代句拆成重复句", () => {
    const g = alignRevisions("甲方负责核查。乙方负责收款。", "乙方负责收款。甲方负责核查。");
    expect(g).toHaveLength(1);
    expect(g[0].last).toBe(2);
    expect(revisionWarnings(g[0])).toContain("句序与指代");
  });
  it("相同句子间可单独接受插入或删除", () => {
    const a = "甲方签字。\n\n乙方盖章。";
    const b = "甲方签字。\n\n双方核对。乙方盖章。";
    expect(revisionWarnings(alignRevisions(a, b)[1])).toEqual(["新增内容"]);
    expect(revisionWarnings(alignRevisions(b, a)[1])).toEqual(["整句删去"]);
    expect(composeRevision(alignRevisions(b, a), new Set([1]))).toBe(b);
  });
  it("区域风险提示以及空白保留", () => {
    const check = (a: string, b: string) => revisionWarnings(alignRevisions(a, b)[0]);
    expect(check("甲仓有 8 个，乙仓有 9 个。", "甲仓有 9 个，乙仓有 8 个。")).toContain("数字归属");
    expect(check("销售增长了 7%。", "销售下降了 7%。")).toContain("增减方向");
    expect(check("数量 25 万元。", "数量 25 亿元。")).toContain("数值或单位");
    expect(check("只要申请，就能使用。", "申请后能使用。")).toContain("条件或用词");
    expect(check("API 接口。", "接口。")).toContain("数字或英文术语");
    expect(check("原句。\n", "原句。")).toEqual([]);
    expect(check("原句。", "原句。")).toEqual([]);
    expect(check("图标对齐到网格。", "图标统一到网格。")).toContain("词语搭配");
    expect(check("试点持续了两周。", "试点一直了两周。")).toContain("词语搭配");
  });
  it("代码块和 URL 中的问号不参与断句", () => {
    const a =
      "代码如下。\n```js\nlet a = flag ? '输入。' : '结果。';\n```\n链接 https://example.org/a?b=c。";
    const groups = alignRevisions(a, a);
    expect(groups.some((r) => r.original.includes("flag ? '输入。' : '结果。';"))).toBe(true);
    expect(groups.some((r) => r.original.includes("a?b=c"))).toBe(true);
  });
  it("大段差异保留换行，不建立超大矩阵", () => {
    const a = "  " + "行文".repeat(1200) + "末尾。\n";
    const b = a.replace("末尾", "结尾");
    const diff = diffPassage(a, b);
    expect(diff.left.map((p) => p.text).join("")).toBe(a);
    expect(diff.right.map((p) => p.text).join("")).toBe(b);
  });
});
