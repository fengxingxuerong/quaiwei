/**
 * llm-judge 直接测试（覆盖报告 P2 盲区：reasoning 兜底 / 中位数聚合 / 交叉均值）。
 * mock fetch 按 chat 请求体中的 system 提示词特征返回对应内容。
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import {
  judgeWithCritique,
  judgeScoreStable,
  judgeAiScore,
  errMsg,
  parseJudgeVerdict,
} from "./llm-judge";
import { DEFAULT_API, withApiBudget } from "./llm-config";

afterEach(() => {
  vi.unstubAllGlobals();
});

function okJson(content: string, reasoning = ""): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content, ...(reasoning ? { reasoning_content: reasoning } : {}) } }],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

/** 读 chat 请求里的 system 内容，交给回调生成响应 */
function stubChat(reply: (sys: string) => { content?: string; reasoning?: string }) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const sys = body.messages?.[0]?.content ?? "";
      calls.push(sys);
      const r = reply(sys);
      return okJson(r.content ?? "", r.reasoning ?? "");
    }),
  );
  return { calls: () => calls };
}

describe("judgeWithCritique（痕迹清单 + 末行整数解析）", () => {
  it("标准输出：痕迹在前、独立整数行在后", async () => {
    stubChat(() => ({ content: "句长过于均匀\n过渡词残留\n35" }));
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k" };
    const r = await judgeWithCritique("测试文本", cfg);
    expect(r.score).toBe(35);
    expect(r.critique).toEqual(["句长过于均匀", "过渡词残留"]);
  });

  it("从后往前找分数行（痕迹里含数字不干扰）", async () => {
    stubChat(() => ({ content: "有 3 处过渡词残留\n20 处书面化\n48" }));
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k" };
    const r = await judgeWithCritique("测试文本", cfg);
    expect(r.score).toBe(48);
  });

  it("思考型模型 content 空：reasoning 兜底取最后的数字", async () => {
    stubChat(() => ({ content: "", reasoning: "分析……最终分数是 42，检查完毕 42" }));
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k" };
    const r = await judgeWithCritique("测试文本", cfg);
    expect(r.score).toBe(42);
    expect(r.critique).toEqual([]);
  });

  it("content 与 reasoning 都无数字：抛错", async () => {
    stubChat(() => ({ content: "完全没给出评分", reasoning: "" }));
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k" };
    await expect(judgeWithCritique("测试文本", cfg)).rejects.toThrow(/未给出数字/);
  });
});

describe("judgeScoreStable（中位数 / 交叉均值聚合）", () => {
  it("用本轮相同的三次评分延迟复核串行与双路时间，返回分数和评语保持一致", async () => {
    vi.useFakeTimers();
    try {
      const run = async (baseUrl: string) => {
        const latencies = [3810, 4824, 4834];
        const delays = [...latencies];
        const values = ["评语甲\n8", "评语乙\n16", "评语丙\n12"];
        vi.stubGlobal(
          "fetch",
          vi.fn(() => {
            const ms = delays.shift()!;
            const response = values.shift()!;
            return new Promise<Response>((resolve) =>
              setTimeout(() => resolve(okJson(response)), ms),
            );
          }),
        );
        const start = Date.now();
        const pending = judgeScoreStable("简报", { ...DEFAULT_API, baseUrl, apiKey: "k" }).then(
          (result) => ({ result, elapsed: Date.now() - start }),
        );
        await vi.advanceTimersByTimeAsync(latencies.reduce((a, b) => a + b, 0) + 1);
        return pending;
      };
      const serial = await run("https://example.invalid/v1");
      const parallel = await run("/amd/v1");
      expect(serial.elapsed).toBe(13468);
      expect(parallel.elapsed).toBe(9658);
      expect(parallel.result).toEqual(serial.result);
      expect(serial.result).toEqual({ score: 12, critique: ["评语甲"] });
    } finally {
      vi.useRealTimers();
    }
  });

  it("并发评分不突破共享调用预算", async () => {
    const cfg = withApiBudget({ ...DEFAULT_API, baseUrl: "/amd/v1", apiKey: "k", maxApiCalls: 1 });
    const { calls } = stubChat(() => ({ content: "结构清晰\n16" }));
    expect((await judgeScoreStable("测试文本", cfg)).score).toBe(16);
    expect(calls()).toHaveLength(1);
  });
  it("两票均无评语仍补第三票供修订使用", async () => {
    let index = 0;
    stubChat(() => ({ content: ["16", "16", "仍有赘述\n82"][index++] }));
    expect(
      await judgeScoreStable("测试文本", { ...DEFAULT_API, baseUrl: "/amd/v1", apiKey: "k" }),
    ).toEqual({ score: 16, critique: ["仍有赘述"] });
    expect(index).toBe(3);
  });
  it("同模型两次同分且有评语即可确定三票中位数", async () => {
    const { calls } = stubChat(() => ({ content: "段落组织有重复\n23" }));
    const r = await judgeScoreStable("测试文本", {
      ...DEFAULT_API,
      baseUrl: "/amd/v1",
      enabled: true,
      apiKey: "k",
    });
    expect(r).toEqual({ score: 23, critique: ["段落组织有重复"] });
    expect(calls()).toHaveLength(2);
  });

  it("并行前两票，分数不同时补第三票，按请求次序保留评语", async () => {
    const pending: ((response: Response) => void)[] = [];
    const spy = vi.fn(() => new Promise<Response>((resolve) => pending.push(resolve)));
    vi.stubGlobal("fetch", spy);
    const task = judgeScoreStable("测试文本", {
      ...DEFAULT_API,
      baseUrl: "https://bailucode.com/openapi/v1",
      apiKey: "k",
    });
    await vi.waitFor(() => expect(pending).toHaveLength(2), { timeout: 600 });
    pending[1](okJson("第二条\n77"));
    pending[0](okJson("第一条\n30"));
    await vi.waitFor(() => expect(pending).toHaveLength(3));
    pending[2](okJson("第三条\n34"));
    expect(await task).toEqual({ score: 34, critique: ["第一条"] });
  });

  it("评分遇到其中一票失败，继续取足剩余有效票", async () => {
    let i = 0;
    stubChat(() => ({ content: ["格式错误", "建议分段\n25", "重复\n27"][i++] }));
    const r = await judgeScoreStable("稿件", { ...DEFAULT_API, baseUrl: "/amd/v1", apiKey: "k" });
    expect(r).toEqual({ score: 26, critique: ["建议分段"] });
    expect(i).toBe(3);
  });
  it("单模型 3 次采样取中位数（离群值被吸收）", async () => {
    let i = 0;
    stubChat(() => {
      i++;
      return { content: `${[30, 90, 32][i - 1]}` }; // 中位数 32
    });
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k" };
    const r = await judgeScoreStable("测试文本", cfg);
    expect(r.score).toBe(32);
  });

  it("交叉模型：主 + 交叉各一票取均值，保留交叉模型痕迹", async () => {
    let i = 0;
    const { calls } = stubChat(() => {
      i++;
      // 第 1 次主模型 40，第 2 次交叉模型 70（带痕迹）
      return i === 1 ? { content: "40" } : { content: "对仗过于工整\n70" };
    });
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      model: "main-m",
      judgeModel: "cross-m",
    };
    const r = await judgeScoreStable("测试文本", cfg);
    expect(r.score).toBe(55); // (40+70)/2
    expect(r.critique).toEqual(["对仗过于工整"]); // 交叉模型痕迹优先
    expect(calls().length).toBe(2);
  });

  it("交叉模型部分失败：剩一票也出结果", async () => {
    let i = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        i++;
        if (i === 2) return new Response("no", { status: 404 });
        const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
        void body;
        return okJson("50");
      }),
    );
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      model: "main-m",
      judgeModel: "cross-m",
    };
    const r = await judgeScoreStable("测试文本", cfg);
    expect(r.score).toBe(50);
  });

  it("全部失败：抛最后一次错误", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 404 })),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k" };
    await expect(judgeScoreStable("测试文本", cfg)).rejects.toThrow();
  });
});

describe("judgeAiScore（裸打分 + reasoning 兜底）", () => {
  it("content 首个数字即分数", async () => {
    stubChat(() => ({ content: "72" }));
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k" };
    expect(await judgeAiScore("测试文本", cfg)).toBe(72);
  });

  it("content 空时从 reasoning 尾部数字兜底", async () => {
    stubChat(() => ({ content: "", reasoning: "我认为是 15 分" }));
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k" };
    expect(await judgeAiScore("测试文本", cfg)).toBe(15);
  });
});

describe("errMsg", () => {
  it("Error → message；其他类型 → String", () => {
    expect(errMsg(new Error("boom"))).toBe("boom");
    expect(errMsg(123)).toBe("123");
    expect(errMsg(null)).toBe("null");
  });
});

describe("parseJudgeVerdict（分数行判据）", () => {
  it("合规输出：末行裸数字为分数，上方为痕迹清单", () => {
    const r = parseJudgeVerdict("句长过于均匀\n过渡词残留\n78");
    expect(r?.score).toBe(78);
    expect(r?.critique).toEqual(["句长过于均匀", "过渡词残留"]);
  });

  it("计数行不得被当成分数（旧正则把「残留痕迹2处」读成 2 分）", () => {
    expect(parseJudgeVerdict("句长过于均匀\n残留痕迹2处")).toBeNull();
  });

  it("带标签/带单位/markdown 强调的分数行都认", () => {
    expect(parseJudgeVerdict("清单行\n评分：42 分")?.score).toBe(42);
    expect(parseJudgeVerdict("清单行\n**42**")?.score).toBe(42);
    expect(parseJudgeVerdict("清单行\n42/100")?.score).toBe(42);
    expect(parseJudgeVerdict("清单行\n综合得分 42")?.score).toBe(42);
  });

  it("越界数字跳过，继续向前找合法分数行", () => {
    expect(parseJudgeVerdict("清单行\n42\n999")?.score).toBe(42);
  });

  it("找不到分数行返回 null，交 reasoning 兜底而不猜数字", () => {
    expect(parseJudgeVerdict("只有文字\n没有数字行")).toBeNull();
  });
});
