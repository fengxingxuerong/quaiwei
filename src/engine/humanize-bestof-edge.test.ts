/**
 * humanizeBestOf 边界行为锁（v0.9.16 长尾清扫）：
 *  - 空候选计入 tried，跳过择优
 *  - 保真、长度和病句检查淘汰候选
 *  - 全部不合格时保留原文
 *
 * humanize 整体 mock（返回序列可控），候选质量检查走真实实现。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { humanizeBestOf } from "./humanize-bestof";
import { aiScore } from "./humanize";

const TEXT =
  "值得注意的是，随着人工智能技术的快速发展，AI 写作工具应运而生。综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本。然而，技术的变革也带来了一系列值得关注的挑战。与此同时，如何平衡创新与风险，成为至关重要的课题。";

const { humanizeMock } = vi.hoisted(() => ({ humanizeMock: vi.fn() }));

vi.mock("./humanize", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./humanize")>()),
  humanize: humanizeMock,
}));

// 合格候选 = 原文本身（保真 pass、长度比 1、无塌陷）
const GOOD = TEXT;

beforeEach(() => {
  humanizeMock.mockReset();
});

describe("humanizeBestOf（多候选择优）", () => {
  it("无关稿被三重门槛淘汰、合格稿入选：rejected=1", () => {
    humanizeMock.mockImplementationOnce(() => "完全无关的另一段话，跟原文没有任何关系。");
    humanizeMock.mockImplementationOnce(() => GOOD);
    const r = humanizeBestOf(TEXT, { candidates: 2, seed: 42 });
    expect(r.rejected).toBe(1);
    expect(r.tried).toBe(2);
    expect(r.text).toBe(GOOD);
    expect(r.seed).toBe((42 + 1 * 7919) & 0xffffffff); // 中选的是第 2 个候选
    expect(r.fingerprint).toBeDefined();
  });

  it("空候选被跳过（不产出即不计入择优）", () => {
    humanizeMock.mockImplementationOnce(() => "   ");
    humanizeMock.mockImplementationOnce(() => GOOD);
    const r = humanizeBestOf(TEXT, { candidates: 2, seed: 42 });
    expect(r.text).toBe(GOOD);
    expect(r.tried).toBe(2); // 两次都执行了（空候选算尝试）
    expect(r.rejected).toBe(0); // 空候选走 continue，不算淘汰
  });

  it("全部候选被淘汰：保留原文，不能重新放行首稿", () => {
    // 两次都返回无关稿，任何一稿都不能交付。
    humanizeMock.mockImplementation(() => "无关稿内容，必然被保真检查淘汰。");
    const r = humanizeBestOf(TEXT, { candidates: 2, seed: 42 });
    expect(r.text).toBe(TEXT);
    expect(r.keptOriginal).toBe(true);
    expect(r.rejected).toBe(2);
    expect(r.after).toEqual(r.before);
    expect(humanizeMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["只有复核通过，才能退款。", "复核通过，才能退款。"],
    ["只有全部复核通过，客户才能收到退款。", "只有通过全部复核。客户才能收到退款。"],
    ["目前的环境不会导致这一变化。", "目前的环境会导致这一变化。"],
    ["研究不可能证明这一观点。", "研究可能证明这一观点。"],
    ["此次故障并非由操作失误引起。", "此次故障是由操作失误引起。"],
    ["实验温度稳定在 -12 ℃。", "实验温度稳定在 12 ℃。"],
    ["我们走了 3 步。", "我们走了 3 步 3 步。"],
    ["研究尚不足以证明措施有效。", "研究已经足以证明措施有效。"],
    ["没有证据表明改动导致复测失败。", "没有证据表明改动。复测导致失败。"],
    ["各区预算为 12 万元，去年也是 12 万元。", "各区预算为 12 亿元，去年也是 12 万元。"],
    ["本周通过率从 50% 升至 75%。", "本周通过率从 50 升至 75%。"],
    ["成本降低约 5%，需复核。", "成本降低约 5%，需复核 5%。"],
    ["甲乙双方实现互利共赢。", "甲乙双方实现互利互利。"],
    ["没有证据表明促销导致了亏损。", "没有证据表明促销。结果了亏损。"],
  ])("不选数字、逻辑或搭配受损的候选：%s", (src, bad) => {
    humanizeMock.mockReturnValueOnce(bad).mockReturnValueOnce(src);
    const r = humanizeBestOf(src, { seed: 42, candidates: 2 });
    expect(r.rejected).toBe(1);
    expect(r.text).toBe(src);
    expect(r.seed).toBe(42 + 7919);
  });

  it("原文的并列项不应断成两句，即使断句稿的套话分更低", () => {
    const src = "值得注意的是，平台提供多语言、多地区服务。";
    const broken = "平台提供多语言。多地区服务。";
    expect(aiScore(broken).score).toBeLessThan(aiScore(src).score);
    humanizeMock.mockReturnValueOnce(broken).mockReturnValueOnce(src);
    const r = humanizeBestOf(src, { seed: 7, candidates: 2 });
    expect(r.text).toBe(src);
  });

  it("全为空稿时原文空格和换行保持不变，不再生成未审稿", () => {
    humanizeMock.mockReturnValue(" ");
    const src = "  甲方\n乙方  ";
    const r = humanizeBestOf(src, { candidates: 2, seed: 70 });
    expect(r.text).toBe(src);
    expect(r.keptOriginal).toBe(true);
    expect(humanizeMock).toHaveBeenCalledTimes(2);
  });

  it("确定性：同 seed 同输入，中选稿一致", () => {
    humanizeMock.mockImplementation((t: string) => t);
    const a = humanizeBestOf(TEXT, { candidates: 3, seed: 7 });
    const b = humanizeBestOf(TEXT, { candidates: 3, seed: 7 });
    expect(a.text).toBe(b.text);
    expect(a.seed).toBe(b.seed);
  });
});
