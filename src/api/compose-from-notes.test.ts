import { describe, expect, it } from "vitest";
import { composeFromNotes, extractPendingMarkers } from "./compose-from-notes";
import { buildComposeFromNotesUser, COMPOSE_FROM_NOTES_SYSTEM } from "./llm-prompts";
import type { ApiConfig } from "./llm-config";

/** 网络调用不进单测：只锁纯函数与「空材料必须抛错」这条不可退让的边界。 */
describe("extractPendingMarkers", () => {
  it("提取多个【待补】，去掉首尾空白", () => {
    const text = "第一段【待补：当时的具体数字】。第二段【待补: 是谁做的 】。";
    expect(extractPendingMarkers(text)).toEqual(["当时的具体数字", "是谁做的"]);
  });

  it("没有标记时返回空数组", () => {
    expect(extractPendingMarkers("这是一篇完整稿。")).toEqual([]);
  });

  it("空的【待补：】不算有效标记", () => {
    expect(extractPendingMarkers("这里【待补：】。")).toEqual([]);
  });
});

describe("buildComposeFromNotesUser", () => {
  it("作者材料排在最前，AI 草稿标注为「仅要点清单」", () => {
    const p = buildComposeFromNotesUser("我的笔记", "AI 草稿", [], []);
    expect(p.indexOf("【作者材料（主材料）】")).toBeLessThan(p.indexOf("【AI 草稿"));
    expect(p).toContain("仅要点清单");
  });

  it("answers 与 skippedQuestions 都进 user prompt，且编号", () => {
    const p = buildComposeFromNotesUser("笔记", "", ["答了一"], ["缺了啥"]);
    expect(p).toContain("1. 答了一");
    expect(p).toContain("1. 缺了啥");
    expect(p).toContain("不要编");
  });

  it("没有草稿时不出现草稿段（避免模型把它当骨架）", () => {
    expect(buildComposeFromNotesUser("笔记", "", [], [])).not.toContain("【AI 草稿");
  });
});

describe("COMPOSE_FROM_NOTES_SYSTEM", () => {
  it("明确禁止借 AI 骨架、禁止编造经历、要求双向事实审计", () => {
    expect(COMPOSE_FROM_NOTES_SYSTEM).toContain("绝不当骨架");
    expect(COMPOSE_FROM_NOTES_SYSTEM).toContain("不得新增");
    expect(COMPOSE_FROM_NOTES_SYSTEM).toContain("不要刻意制造人味");
    expect(COMPOSE_FROM_NOTES_SYSTEM).toContain("【待补");
  });
});

describe("composeFromNotes · 不可退让的边界", () => {
  const cfg = {
    enabled: true,
    baseUrl: "http://127.0.0.1:1/v1",
    apiKey: "unused",
    model: "mock",
    temperature: 0.6,
    deepMode: false,
    judgeModel: "",
    altModel: "",
    style: "plain",
  } as unknown as ApiConfig;

  it("作者材料为空直接抛错，不发起网络请求", async () => {
    await expect(composeFromNotes({ notes: "   ", draft: "AI 草稿" }, cfg)).rejects.toThrow(
      /作者材料为空/,
    );
  });

  it("未配置 Key 时错误向上传播，不静默退回 AI 草稿改写", async () => {
    await expect(
      composeFromNotes({ notes: "我的笔记" }, { ...cfg, apiKey: "", apiKeys: "" }),
    ).rejects.toThrow(/未配置 API Key/);
  });
});

import http from "node:http";

/** 覆盖率补测：content/reasoning 兜底与空输出抛错。用本地 mock 网关，不依赖外部 Key。 */
describe("composeFromNotes · 输出解析分支", () => {
  async function withMockGateway(
    payload: unknown,
    fn: (baseUrl: string) => Promise<void>,
  ): Promise<void> {
    const server = http.createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    try {
      await fn(`http://127.0.0.1:${port}/v1`);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  const cfgWith = (baseUrl: string) =>
    ({
      enabled: true,
      baseUrl,
      apiKey: "sk-test",
      apiKeys: "sk-test",
      model: "mock",
      temperature: 0.6,
      deepMode: false,
      judgeModel: "",
      altModel: "",
      style: "plain",
    }) as unknown as ApiConfig;

  it("content 为空时读 reasoning 兜底，并提取【待补】", async () => {
    await withMockGateway(
      {
        choices: [
          {
            message: {
              content: "",
              reasoning: "我们上周改了三处。【待补：具体是哪三处】",
            },
          },
        ],
      },
      async (baseUrl) => {
        const r = await composeFromNotes({ notes: "我们上周改了三处。" }, cfgWith(baseUrl));
        expect(r.text).toContain("上周改了三处");
        expect(r.pending).toEqual(["具体是哪三处"]);
      },
    );
  });

  it("content 与 reasoning 都空 → 抛错，不返回空稿", async () => {
    await withMockGateway(
      { choices: [{ message: { content: "", reasoning: "" } }] },
      async (baseUrl) => {
        await expect(composeFromNotes({ notes: "我的笔记" }, cfgWith(baseUrl))).rejects.toThrow(
          /模型无输出/,
        );
      },
    );
  });
});
