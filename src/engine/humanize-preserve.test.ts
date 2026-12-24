import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { humanize } from "./humanize";
import { humanizePreserve } from "./humanize-preserve";
import { createBoundaryLedger, sameSentenceBoundaries } from "./sentence-boundary";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const LONG =
  "随着人工智能技术的快速发展，数字化办公正在改变企业的协作方式。" +
  "值得注意的是，这套流程不仅提升了信息传递的效率，而且降低了跨部门沟通成本。" +
  "综上所述，组织需要在实践中逐步优化相关机制，进而形成可持续的数据能力。";

const RUN = (text: string, intensity = 0.9, extra = {}) =>
  humanize(text, { intensity, seed: 20260905, style: "plain", ...extra });

describe("humanize · sentenceBoundary=preserve", () => {
  it("长稿在高强度、表达增强和结构重排同时开启时仍不增删句界", () => {
    const ledger = createBoundaryLedger();
    const out = RUN(LONG, 0.9, {
      enhancementMode: true,
      structural: true,
      sentenceBoundary: "preserve",
      boundaryLedger: ledger,
    });
    expect(sameSentenceBoundaries(LONG, out)).toBe(true);
    expect(ledger.cuts).toHaveLength(0);
    expect(out).not.toBe(LONG); // 仍做词汇/套话改写，不是原样返回的快捷方式
  });

  it("关闭短句合并与省略号转句号，保留原有终止符数量", () => {
    const text = "第一句很短。第二句也短。第三句需要补充一些背景信息……第四句结束。";
    const out = RUN(text, 0.9, { sentenceBoundary: "preserve" });
    expect(sameSentenceBoundaries(text, out)).toBe(true);
    expect(out.match(/……/g)?.length).toBe(text.match(/……/g)?.length);
  });

  it("不让让步结构注入新的问号句", () => {
    const text = "虽然现有方案已经运行了很长时间，但是仍然存在维护成本偏高的问题。";
    const out = RUN(text, 0.9, { sentenceBoundary: "preserve" });
    expect(sameSentenceBoundaries(text, out)).toBe(true);
    expect(out).not.toContain("？其实");
  });

  it("保留连续句末标点，不把重复句号压缩当作清理", () => {
    const text = "第一句结束。。第二句仍然在这里，而且内容完整。";
    const out = RUN(text, 0.3, { sentenceBoundary: "preserve" });
    expect(sameSentenceBoundaries(text, out)).toBe(true);
  });

  it("保留末尾本来没有句号的句子", () => {
    const text = "这是一个没有末尾标点的长句子，用来验证 preserve 不会偷偷补上句号";
    const out = RUN(text, 0.6, { sentenceBoundary: "preserve" });
    expect(sameSentenceBoundaries(text, out)).toBe(true);
  });

  it("保护围栏代码、frontmatter、表格与 Markdown 前缀", () => {
    const code = '```ts\nconst value = "值得注意的是，这不是普通正文。";\n```';
    const doc =
      "---\ntitle: 项目周报\ndate: 2026-12-04\n---\n\n" +
      "- 值得注意的是，这一项需要持续推进。\n" +
      "| 项目 | 数值 |\n| --- | --- |\n| 预算 | 1,200 |\n\n" +
      code;
    const out = RUN(doc, 0.9, { sentenceBoundary: "preserve" });
    expect(out).toContain('```ts\nconst value = "值得注意的是，这不是普通正文。";\n```');
    expect(out).toContain("title: 项目周报");
    expect(out).toContain("| 预算 | 1,200 |");
    expect(out).toMatch(/^- /m);
    expect(sameSentenceBoundaries(doc, out)).toBe(true);
  });

  it("默认长句保护：正式长句走 preserve，显式 legacy 仍可退回", () => {
    const text = LONG.repeat(4);
    const def = RUN(text, 0.9, { enhancementMode: true, structural: true });
    const preserve = RUN(text, 0.9, {
      enhancementMode: true,
      structural: true,
      sentenceBoundary: "preserve",
    });
    const legacy = RUN(text, 0.9, {
      enhancementMode: true,
      structural: true,
      sentenceBoundary: "legacy",
    });
    expect(def).toBe(preserve);
    expect(def).not.toBe(legacy);
    expect(sameSentenceBoundaries(text, def)).toBe(true);
  });

  it("Markdown 标题+首段跨行 span：保留标题与空行，同时改写首段套话", () => {
    const text =
      "## 项目周报\n\n值得注意的是，团队本周完成了核心模块联调，并且优化了接口文档。\n\n" +
      "## 测试进展\n\n综上所述，测试团队补充了异常场景用例，覆盖登录和支付流程。";
    const out = RUN(text, 0.9, { sentenceBoundary: "preserve" });
    expect(out).not.toBe(text);
    expect(out).toContain("## 项目周报\n\n");
    expect(out).toContain("\n\n## 测试进展\n\n");
    expect(out).not.toContain("值得注意的是");
    expect(out).not.toContain("综上所述");
    expect(out.match(/\n\n/g)?.length).toBe(text.match(/\n\n/g)?.length);
    expect(sameSentenceBoundaries(text, out)).toBe(true);
  });

  it("CRLF 跨行文档保留原始换行序列与段落数", () => {
    const text =
      "## 周报\r\n\r\n值得注意的是，团队本周完成了核心模块联调，并且优化了接口文档。\r\n\r\n收尾。";
    // 底层 preserve 保留 CRLF；humanize() 出口 2026-12-24 起也保留输入的换行风格
    // （humanizer-zh-next structure 夹具要求 frontmatter/代码块字节级一致）。
    const raw = humanizePreserve(text, { intensity: 0.9, seed: 20260905, style: "plain" });
    expect(raw).not.toBe(text);
    expect(raw.match(/\r\n/g)?.length).toBe(text.match(/\r\n/g)?.length);
    expect(raw).not.toMatch(/[^\r]\n/);
    expect(raw.match(/\r\n\r\n/g)?.length).toBe(2);

    const out = RUN(text, 0.9, { sentenceBoundary: "preserve" });
    expect(out).not.toBe(text);
    expect(out).toMatch(/\r\n/);
    expect(out).not.toMatch(/[^\r]\n/);
    expect(out.match(/\r\n\r\n/g)?.length).toBe(2);
  });

  it("跨行块引用与编号列表：保留行首标记与换行，同时改写句内套话", () => {
    const text =
      "> 值得注意的是，团队需要持续跟踪接口文档和测试记录。\n> 综上所述，后续计划在下周安排回归测试。\n\n" +
      "1. 值得注意的是，开发人员需要核对异常场景。\n2. 综上所述，负责人需要同步评审结果。";
    const out = RUN(text, 0.9, { sentenceBoundary: "preserve", seed: 42 });
    expect(out).not.toBe(text);
    expect(out).not.toContain("综上所述");
    expect(out.match(/^> /gm)?.length).toBe(2);
    expect(out.match(/^\d+\. /gm)?.length).toBe(2);
    expect(out.match(/\n/g)?.length).toBe(text.match(/\n/g)?.length);
    expect(sameSentenceBoundaries(text, out)).toBe(true);
  });

  it("硬换行句子内部不拆开改写，换行与原句逐字保留", () => {
    const text = "值得注意的是，团队本周完成了核心模块联调，\n并且优化了接口文档和测试记录。";
    const out = RUN(text, 0.9, { sentenceBoundary: "preserve" });
    expect(out).toBe(text);
  });

  it("21 篇真人语料 × 3 档：句界签名全部保持", () => {
    const dir = path.join(ROOT, "artifacts/human-corpus");
    // 语料 .txt 被 .gitignore 排除（只入库 .ts 脚本），克隆/CI/tarball 里都没有；
    // 只有本地备齐语料时才实际执行，缺语料时跳过而不是误报失败。
    if (!fs.existsSync(dir)) return;
    const files = fs.readdirSync(dir).filter((f) => f.endsWith(".txt"));
    if (files.length === 0) return;
    expect(files).toHaveLength(21);
    for (const file of files) {
      const raw = fs.readFileSync(path.join(dir, file), "utf8");
      for (const intensity of [0.3, 0.6, 0.9]) {
        const out = RUN(raw, intensity, { sentenceBoundary: "preserve" });
        expect(sameSentenceBoundaries(raw, out), `${file} @${intensity}`).toBe(true);
      }
    }
  }, 90_000);
});
