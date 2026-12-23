import { describe, expect, it } from "vitest";
import { collapsePivotClauses } from "./pivot-collapse";
import { candidateReview } from "./candidate-quality";

describe("翻案句收成正面陈述（第六轮）", () => {
  it("删除假对比 A，只保留正面命题 B", () => {
    expect(collapsePivotClauses("成长不是短跑，而是旷日持久的马拉松。")).toBe(
      "成长是旷日持久的马拉松。",
    );
    expect(collapsePivotClauses("问题不在于工具，而在于责任边界。")).toBe("问题在于责任边界。");
  });

  it("A 含数量或具体事实时改句尾「而不是」，保留事实不被删掉", () => {
    expect(collapsePivotClauses("成长不是一场百米冲刺，而是一场旷日持久的马拉松。")).toBe(
      "成长是一场旷日持久的马拉松，而不是一场百米冲刺。",
    );
    expect(collapsePivotClauses("这不是增长10%，而是增长20%。")).toBe(
      "这是增长20%，而不是增长10%。",
    );
    expect(collapsePivotClauses("此次故障并非由操作失误引起，而是源于硬件老化。")).toBe(
      "此次故障源于硬件老化，而不是由操作失误引起。",
    );
  });

  it("代词主语 + 情绪/状态形容词时省略系词", () => {
    expect(collapsePivotClauses("她不是害怕，而是愤怒。")).toBe("她愤怒。");
    expect(collapsePivotClauses("他并非紧张，而是很疲惫。")).toBe("他很疲惫。");
  });

  it("双否定与句首无主语两类保守跳过", () => {
    expect(collapsePivotClauses("她不是不知道，而是不想说。")).toBe("她不是不知道，而是不想说。");
    expect(collapsePivotClauses("不是害怕，而是愤怒。")).toBe("不是害怕，而是愤怒。");
  });

  it("表面/看似翻案收成中性并列陈述，不留「表面……实际……」骨架", () => {
    expect(
      collapsePivotClauses(
        "表面上看，这是一次工具升级，实际上它关系到研发流程、发布纪律和责任边界的重新划分。",
      ),
    ).toBe("这既是一次工具升级，也关系到研发流程、发布纪律和责任边界的重新划分。");
    expect(collapsePivotClauses("这看似是一次例行检查，其实是压力测试。")).toBe(
      "这既是一次例行检查，也是压力测试。",
    );
    // 非「这是/看似」开头保持不动，避免误伤普通转折
    expect(collapsePivotClauses("表面上看，方案可行，实际上成本太高。")).toBe(
      "表面上看，方案可行，实际上成本太高。",
    );
  });

  it("翻案句收束为「是…的价值闭环」后再收成「让…前后贯通起来」，不再落到「闭环」", () => {
    expect(collapsePivotClauses("它不是简单的参数存储，而是整个研发体系的价值闭环。")).toBe(
      "它让整个研发体系前后贯通起来，而不是简单的参数存储。",
    );
    expect(collapsePivotClauses("这是整个研发体系的价值闭环。")).toBe(
      "这让整个研发体系前后贯通起来。",
    );
  });

  it("「价值闭环」非「是…的」结构保持不动，避免“用处闭环”式乱替", () => {
    expect(collapsePivotClauses("这个机制能够形成业务闭环，并沉淀价值闭环。")).toBe(
      "这个机制能够形成业务闭环，并沉淀价值闭环。",
    );
  });

  it("候选评审只放行与源文同口径的翻案折叠，不允许顺手删别的限制词", () => {
    const source = "此次故障并非由操作失误引起，而是源于硬件老化，不能继续拖延。";
    const collapsed = collapsePivotClauses(source);
    expect(candidateReview(source)(collapsed)).toBe("ok");
    // 翻案折叠之外再删一个限制词（不能）必须被拒。
    expect(candidateReview(source)(collapsed.replace("不能", ""))).toBe("reject");
  });
});
