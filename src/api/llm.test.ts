/**
 * runHumanize 统一分发测试（覆盖报告 P2 盲区）：
 * API 优先 / 失败回退本地 / 未启用 API 直走本地 / 本地择优透传 / 长文分块拼接。
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { enforceLlmOutputGuard, runHumanize } from "./llm";
import { DEFAULT_API } from "./llm-config";
import { aiScore } from "../engine/humanize";

afterEach(() => {
  vi.unstubAllGlobals();
});

function okJson(content: string): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE =
  "值得注意的是，随着人工智能技术的快速发展，AI 写作工具应运而生。综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本。然而，技术的变革也带来了一系列值得关注的挑战。与此同时，如何平衡创新与风险，成为至关重要的课题。";

/** 改写专家角色判定（质检员/检测员不在 runHumanize 单轮路径出现） */
function stubRewrite(reply: string | (() => Response)) {
  const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
    void init;
    return typeof reply === "string" ? okJson(reply) : reply();
  });
  vi.stubGlobal("fetch", fetchSpy);
  return fetchSpy;
}

function stubRewriteSequence(...replies: (string | Response)[]) {
  let index = 0;
  const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
    void init;
    const reply = replies[Math.min(index++, replies.length - 1)];
    return typeof reply === "string" ? okJson(reply) : reply;
  });
  vi.stubGlobal("fetch", fetchSpy);
  return fetchSpy;
}

describe("网关返回非空残稿", () => {
  const source = "运营团队发现了重复记录。相关记录尚未删除，复核工作将于周五完成。";
  const incomplete = "运营团队发现了重复记录，相关记录还没删除。";
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
  const truncated = (reason = "length") =>
    Response.json({ choices: [{ finish_reason: reason, message: { content: incomplete } }] });

  it.each(["length", "max_tokens"])(
    "达到输出上限 %s 时不交付残稿，预算用完仍报告原因",
    async (reason) => {
      const calls = stubRewriteSequence(truncated(reason));
      const r = await runHumanize(source, 0.6, { ...cfg, maxApiCalls: 1 });
      expect(calls).toHaveBeenCalledTimes(1);
      expect(r.engine).toBe("local");
      expect(r.text).toContain("周五");
      expect(r.note).toContain("截断");
      expect(r.note).not.toContain("模型返回空内容");
    },
  );

  it("推理耗尽长度而正文为空时不继续提高同模型上限", async () => {
    const calls = stubRewriteSequence(
      Response.json({
        choices: [
          {
            finish_reason: "length",
            message: { content: null, reasoning_content: "内部推理占位" },
          },
        ],
      }),
    );
    const r = await runHumanize(source, 0.6, cfg);
    expect(calls).toHaveBeenCalledTimes(1);
    expect(r.engine).toBe("local");
    expect(r.note).toContain("推理耗尽输出上限");
    expect(r.note).not.toContain("内部推理占位");
  });
  it("404 不再翻倍重试同一模型，直接给出检查配置提示", async () => {
    const calls = stubRewrite(() =>
      Response.json({ error: { message: "model not found" } }, { status: 404 }),
    );
    const r = await runHumanize(source, 0.6, cfg);
    expect(calls).toHaveBeenCalledTimes(1);
    expect(r.engine).toBe("local");
    expect(r.note).toContain("404");
    expect(r.note).toContain("模型名称");
    expect(r.note).not.toContain("思考型模型");
  });
  it("模型不存在时仍可使用配置的备选模型", async () => {
    const calls = stubRewriteSequence(
      Response.json({ error: { message: "model not found" } }, { status: 404 }),
      source,
    );
    const r = await runHumanize(source, 0.6, { ...cfg, altModel: "alternate" });
    expect(r.engine).toBe("llm");
    expect(calls).toHaveBeenCalledTimes(2);
    expect(JSON.parse(calls.mock.calls[1][1]?.body ?? "{}").model).toBe("alternate");
  });
  it("允许重试时只采用完整的下一稿", async () => {
    const full = "运营团队查出了重复记录。这些记录还没有删除，周五完成复核。";
    const calls = stubRewriteSequence(truncated(), full);
    const r = await runHumanize(source, 0.6, { ...cfg, maxApiCalls: 2 });
    expect(calls).toHaveBeenCalledTimes(2);
    expect(r.engine).toBe("llm");
    expect(r.text).toBe(full);
  });

  it("分块时丢弃未完成的第二块，不把第一块误作全文", async () => {
    const para = "核对结束后，还需按原件逐项复查。".repeat(40);
    const input = para + "\n\n" + para + "周五复核结束。";
    const calls = stubRewriteSequence(para, truncated());
    const r = await runHumanize(input, 0.6, { ...cfg, maxApiCalls: 2 });
    expect(calls).toHaveBeenCalledTimes(2);
    expect(r.engine).toBe("local");
    expect(r.text).toContain("周五");
    expect(r.note).toContain("截断");
  });
  it("深度模式不会把截断稿送入评分", async () => {
    const calls = stubRewriteSequence(truncated(), truncated());
    const r = await runHumanize(source, 0.6, { ...cfg, deepMode: true, maxApiCalls: 2 });
    expect(calls).toHaveBeenCalledTimes(2);
    expect(r.engine).toBe("local");
    expect(r.roundScores).toEqual([]);
    expect(r.note).toContain("截断");
  });
});

describe("runHumanize 分发", () => {
  it("API 未启用：直走本地引擎，usedApi=false", async () => {
    const cfg = { ...DEFAULT_API, enabled: false };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.usedApi).toBe(false);
    expect(r.engine).toBe("local");
    expect(r.degrade.join("")).toContain("未启用 API");
    expect(r.text.length).toBeGreaterThan(0);
    expect(r.before.score).toBeGreaterThanOrEqual(r.after.score - 5); // 本地分不显著上升
  });

  it("API 启用单轮：走 LLM，输出经 crossChunkCleanup 后返回", async () => {
    const fetchSpy = stubRewrite(
      "时间往前倒几年，AI 写作工具还没几个人用。现在情况已经完全不一样了，内容生产、办公协作和团队沟通都离不开这类工具。它确实提高了效率，也降低了成本，但同质化、原创性和使用规范的问题也随之而来，怎么在创新和风险之间找平衡，仍然需要慢慢摸索。",
    );
    // DEFAULT_API.deepMode 默认 true，单轮路径须显式关闭
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.degrade).toEqual([]); // 全程 LLM，不得留降级痕迹
    expect(r.text).toContain("时间往前倒几年");
    expect(r.note).toBe("");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("深度模式：交付稿标题被改时定向修复一次", async () => {
    const input =
      "# 项目计划\n\n团队已经仔细审查了这项提案，经过讨论，大家都认为计划切实可行，但也希望在正式开始工作之前进一步明确各自的责任，并把进度安排得更加简单清楚。";
    const repaired =
      "# 项目计划\n\n团队审查了提案。大家都认为计划可行，但希望开工前明确责任，把进度安排得更简单。";
    let repairCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
        const user = body.messages[1]?.content ?? "";
        if (user.startsWith("下面这版改写未通过客观保真门禁")) {
          repairCalls++;
          return okJson(repaired);
        }
        const sys = body.messages[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson("PASS");
        if (sys.includes("改写专家"))
          return okJson(
            "# 方案说明\n\n团队已经仔细审查了这项提案，经过讨论，大家都认为计划切实可行，但也希望在正式开始工作之前进一步明确各自的责任，并把进度安排得更加简单清楚。",
          );
        return okJson("句长过于均匀\n15");
      }),
    );
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: true,
      deepTargetScore: 100,
    };
    const r = await runHumanize(input, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.text).toBe(repaired);
    expect(r.note).toContain("保真修复 1 次");
    expect(r.note).toContain("headings-changed");
    expect(repairCalls).toBe(1);
  });

  it("单轮 LLM 新增数字：定向修复成功则交付修复稿", async () => {
    const input = "这套方案稳定可靠、快速响应、易于维护。";
    const fetchSpy = stubRewriteSequence(
      "这套方案运行稳定，响应快，维护方便，效率提升40%。",
      "这套方案运行稳定，响应快，维护起来也方便。",
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(input, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.text).toBe("这套方案运行稳定，响应快，维护起来也方便。");
    expect(r.degrade).toEqual([]);
    expect(r.note).toContain("保真修复 1 次");
    expect(r.note).toContain("added-numbers:40%");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const repairBody = JSON.parse(fetchSpy.mock.calls[1][1]?.body ?? "{}") as {
      messages: { content: string }[];
    };
    expect(repairBody.messages[1].content).toContain("added-numbers:40%");
    expect(repairBody.messages[1].content).toContain("【原文】");
    expect(repairBody.messages[1].content).toContain("【待修复改写】");
  });

  it("单轮 LLM 删除 API 缩写：定向修复成功则交付修复稿", async () => {
    const input = "本次 API 升级说明如下，调用方式保持不变。";
    const fetchSpy = stubRewriteSequence(
      "本次升级说明如下，调用方式保持不变。",
      "本次 API 升级说明如下，调用方式保持不变。",
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(input, 0.7, cfg);
    expect(r.engine).toBe("llm");
    expect(r.text).toBe("本次 API 升级说明如下，调用方式保持不变。");
    expect(r.note).toContain("保真修复 1 次");
    expect(r.note).toContain("lost-tech-term:API");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("单轮 LLM 新增 AI 元话语：定向修复成功则交付修复稿", async () => {
    const input =
      "团队已经完成了本轮测试，覆盖了核心流程和主要边界，并记录了发现的问题。" +
      "接下来会整理测试结果，核对每一项修复是否真正生效，再安排下一轮复核。" +
      "所有改动都会留下证据记录，方便后续对照原文确认没有引入新的偏差。";
    const fetchSpy = stubRewriteSequence("作为AI，我无法完成这个请求。\n" + input, input);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(input, 0.7, cfg);
    expect(r.engine).toBe("llm");
    expect(r.text).toBe(input);
    expect(r.note).toContain("保真修复 1 次");
    expect(r.note).toContain("ai-meta-refusal");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("单轮 LLM 新增数字：修复仍失败则保留原文", async () => {
    const input = "这套方案稳定可靠、快速响应、易于维护。";
    const fetchSpy = stubRewriteSequence(
      "这套方案运行稳定，响应快，维护方便，效率提升40%。",
      "这套方案运行稳定，响应快，维护方便，效率提升40%。",
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(input, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("passthrough");
    expect(r.text).toBe(input);
    expect(r.degrade.join("")).toContain("LLM 保真否决");
    expect(r.degrade.join("")).toContain("定向修复失败");
    expect(r.note).toContain("added-numbers:40%");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  describe("去模板化提示词的配套守卫（单轮）", () => {
    const SOURCE =
      "这套办公流程经过多轮核对，仍然存在重复提交、审批缓慢和记录缺失等问题，需要尽快梳理并简化。各部门应当明确责任人，逐项核对材料，保留必要记录，避免后续反复沟通造成时间和人力浪费。此外，现行登记表仍要求重复填写相同信息，建议一并整合，减少基层负担。同时，建议每月公开办理进度，接受群众监督，让改进措施真正落到日常工作中。";
    const COMPRESSED =
      "这套办公流程存在重复提交、审批缓慢和记录缺失等问题，需尽快梳理简化。现行登记表仍要求重复填写相同信息，建议整合。同时建议每月公开办理进度，接受监督。";
    const REPAIRED =
      "这套办公流程经过核对，仍存在重复提交、审批缓慢和记录缺失等问题，需要尽快梳理并简化。各部门应明确责任人，逐项核对材料、保留必要记录，避免反复沟通造成时间和人力浪费。现行登记表仍要求重复填写相同信息，建议一并整合，减少基层负担。同时建议每月公开办理进度，接受群众监督。";

    it("单轮书面短中篇过度压缩：excessive-shrink 触发定向补回并交付修复稿", async () => {
      const fetchSpy = stubRewriteSequence(COMPRESSED, REPAIRED);
      const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
      const r = await runHumanize(SOURCE, 0.6, cfg);
      expect(r.engine).toBe("llm");
      expect(r.text).toBe(REPAIRED);
      expect(r.note).toContain("excessive-shrink");
      expect(r.note).toContain("保真修复 1 次");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const repairBody = JSON.parse(fetchSpy.mock.calls[1][1]?.body ?? "{}") as {
        messages: { content: string }[];
      };
      expect(repairBody.messages[1].content).toContain("excessive-shrink");
    });

    it("过度压缩且修复仍失败：保留原文并如实记录 excessive-shrink", async () => {
      const fetchSpy = stubRewriteSequence(COMPRESSED, COMPRESSED);
      const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
      const r = await runHumanize(SOURCE, 0.6, cfg);
      expect(r.engine).toBe("passthrough");
      expect(r.text).toBe(SOURCE);
      expect(r.note).toContain("excessive-shrink");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    it("口语体不注入去模板化规则，同比例压缩不触发 excessive-shrink", async () => {
      const fetchSpy = stubRewriteSequence(COMPRESSED);
      const cfg = {
        ...DEFAULT_API,
        enabled: true,
        apiKey: "k",
        deepMode: false,
        style: "casual" as const,
      };
      const r = await runHumanize(SOURCE, 0.6, cfg);
      expect(r.engine).toBe("llm");
      expect(r.text).toBe(COMPRESSED);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    it("单轮新增中英空格触发 spacing-added 并定向修复", async () => {
      const src = "本设备支持Wi-Fi 6与蓝牙5.3，内置8000mAh电池，售价1999元。";
      const spaced = "本设备支持 Wi-Fi 6 与蓝牙 5.3，内置 8000mAh 电池，售价 1999 元。";
      const fixed = "本设备支持Wi-Fi 6和蓝牙5.3，内置8000mAh电池，售价1999元。";
      const fetchSpy = stubRewriteSequence(spaced, fixed);
      const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
      const r = await runHumanize(src, 0.6, cfg);
      expect(r.engine).toBe("llm");
      expect(r.text).toBe(fixed);
      expect(r.note).toContain("spacing-added");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  describe("LLM 输出完整性守卫（控制符 / 重复残片）", () => {
    it("单轮产出泄露 </think>：定向修复一次并交付干净稿", async () => {
      const src = "人工智能正深刻地改变着生活方式，也带来了新的伦理挑战，值得认真思考。";
      const bad = "结果。</think>人工智能正深刻改变生活方式，也带来新的伦理挑战，值得认真思考。";
      const fixed = "人工智能正深刻改变生活方式，也带来新的伦理挑战，值得认真思考。";
      const fetchSpy = stubRewriteSequence(bad, fixed);
      const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
      const r = await runHumanize(src, 0.6, cfg);
      expect(r.engine).toBe("llm");
      expect(r.text).toBe(fixed);
      expect(r.note).toContain("保真修复 1 次");
      expect(r.note).toContain("control-token:</think>");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const repairBody = JSON.parse(fetchSpy.mock.calls[1][1]?.body ?? "{}") as {
        messages: { content: string }[];
      };
      expect(repairBody.messages[1].content).toContain("control-token");
    });

    it("单轮产出重复残片且修复仍失败：保留原文并如实记录 repeated-fragment", async () => {
      const src =
        "本院认为，用人单位招用劳动者后迟迟不订立书面合同，应当向劳动者每月支付足额报酬。";
      const bad =
        "本院认为，用人单位招用劳动者后迟迟不订立书面合同，应当向劳动者每月支付劳动合同的，应当向劳动者每月支付足额报酬。";
      const fetchSpy = stubRewriteSequence(bad, bad);
      const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
      const r = await runHumanize(src, 0.6, cfg);
      expect(r.engine).toBe("passthrough");
      expect(r.text).toBe(src);
      expect(r.note).toContain("repeated-fragment:");
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });
  });

  it("客观保真修复返回空内容时保留原文并记录原因", async () => {
    stubRewriteSequence("");
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await enforceLlmOutputGuard("这套方案稳定可靠。", "这套方案效率提升40%。", cfg, 0.7);
    expect(r.text).toBe("这套方案稳定可靠。");
    expect(r.repairError).toBe("模型无输出");
  });

  it("保真修复提示词：只恢复标题/编号骨架，不回退已改写正文、不恢复排比套话", async () => {
    const title = "关于社区阅读空间九月运营情况的简报";
    const body =
      "本月，社区阅读空间围绕全民阅读主题优化服务供给，提升居民获得感与幸福感，各项工作取得明显成效。下一步将继续丰富活动内容，创新服务模式。";
    const original = `${title}\n\n${body}`;
    let repairPrompt = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const payload = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
        repairPrompt = payload.messages[1].content;
        return okJson(original);
      }),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const result = await enforceLlmOutputGuard(original, body, cfg, 0.7);
    expect(result.repaired).toBe(true);
    expect(repairPrompt).toContain("只恢复标题/编号文字本身");
    expect(repairPrompt).toContain("不得恢复已删掉的「首先/其次/最后/一是/二是」等排比与套话");
  });

  it("严格模式客观保真修复失败时回退保守本地引擎", async () => {
    const input = "接口地址是 https://example.com/api，调用方式保持不变。";
    const rewritten = "接口地址已经更新，调用方式保持不变。";
    stubRewriteSequence(rewritten, rewritten);
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      strictFidelity: true,
    };
    const r = await runHumanize(input, 0.7, cfg);
    expect(r.engine).toBe("local");
    expect(r.degrade.join("")).toContain("本地引擎");
    expect(r.note).toContain("lost-url");
  });

  it("严格模式语义修复返回空内容时回退保守本地引擎", async () => {
    const rewritten =
      "时间往前倒几年，AI 写作工具还没几个人用。现在内容生产都离不开它。我认为它确实提高了效率，也降低了成本。";
    stubRewriteSequence(rewritten, '{"fabrications":["我认为：原文没有第一人称观点"]}', "");
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      strictFidelity: true,
    };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.engine).toBe("local");
    expect(r.note).toContain("semantic-added");
  });

  it("单轮 LLM 新增数字：修复 API 失败也保留原文，不转本地引擎", async () => {
    const input = "这套方案稳定可靠、快速响应、易于维护。";
    const fetchSpy = stubRewriteSequence(
      "这套方案运行稳定，响应快，维护方便，效率提升40%。",
      new Response("down", { status: 404 }),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(input, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("passthrough");
    expect(r.text).toBe(input);
    expect(r.degrade.join("")).toContain("定向修复失败");
    expect(r.note).toContain("API 返回 404");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("严格单轮：新增主观评价/建议会被确定性门禁拦截并修复", async () => {
    const original =
      "X200 智能会议终端搭载了 8 核处理器与 12GB 内存，能够在 0.3 秒内完成唤醒响应。机身采用航空级铝合金材质，整机重量仅为 1.28 千克，厚度 15.6 毫米。屏幕方面，该产品配备了一块 14 英寸 2.8K 分辨率的触控屏，支持 100% sRGB 色域覆盖。续航方面，内置的 65Wh 电池可支持长达 14 小时的视频会议。售价方面，标准版定价 4999 元，Pro 版定价 6499 元，均提供两年质保服务。值得一提的是，该设备还支持 Wi-Fi 7 与蓝牙 5.4，可以很好地满足现代办公场景下的多设备协同需求。";
    const candidate =
      "X200 这台会议终端，8 核处理器、12GB 内存，唤醒 0.3 秒。这几个数摆出来，定位就清楚了。\n\n机身航空级铝合金，1.28 千克，15.6 毫米厚，14 英寸触控屏，2.8K 分辨率，100% sRGB 色域。便携和显示两头都顾到了。\n\n续航是 65Wh 电池，视频会议能撑 14 小时。这个时长够不够，得看你一天开几个会。\n\n价格标准版 4999 元，Pro 版 6499 元，都带两年质保。Wi-Fi 7 和蓝牙 5.4 也配上了，多设备协同这块能覆盖现代办公场景的需求。";
    const repaired = "X200 搭载 8 核处理器，内置 65Wh 电池，视频会议可支持 14 小时。";
    const fetchSpy = stubRewriteSequence('{"fabrications":[]}', repaired, '{"fabrications":[]}');
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      strictFidelity: true,
    };
    const r = await enforceLlmOutputGuard(original, candidate, cfg, 0.7);
    expect(r.repaired).toBe(true);
    expect(r.text).toBe(repaired);
    expect(r.initialIssues.join()).toMatch(/semantic-added/);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
  });

  it("严格保真单轮：语义复核干净时交付 LLM 稿，只多一次复核调用", async () => {
    const rewritten =
      "时间往前倒几年，AI 写作工具还没几个人用。现在内容生产、办公协作和团队沟通都离不开这类工具。它确实提高了效率，也降低了成本，但同质化、原创性和使用规范的问题也随之而来。";
    const fetchSpy = stubRewriteSequence(rewritten, '{"fabrications":[]}');
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      strictFidelity: true,
    };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.text).toBe(rewritten);
    expect(r.degrade).toEqual([]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    const reviewBody = JSON.parse(fetchSpy.mock.calls[1][1]?.body ?? "{}") as {
      messages: { content: string }[];
    };
    expect(reviewBody.messages[0].content).toContain("事实核查员");
  });

  it("严格保真单轮：语义新增修复成功则交付修复稿", async () => {
    const rewritten =
      "时间往前倒几年，AI 写作工具还没几个人用。现在内容生产都离不开它。我认为它确实提高了效率，也降低了成本。";
    const repaired =
      "时间往前倒几年，AI 写作工具还没几个人用。现在内容生产、办公协作和团队沟通都离不开这类工具。它确实提高了效率，也降低了成本。";
    const fetchSpy = stubRewriteSequence(
      rewritten,
      '{"fabrications":["我认为：原文没有第一人称观点"]}',
      repaired,
      '{"fabrications":[]}',
    );
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      strictFidelity: true,
    };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.engine).toBe("llm");
    expect(r.text).toBe(repaired);
    expect(r.note).toContain("保真修复 1 次");
    expect(r.note).toContain("semantic-added");
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("严格保真单轮：模型复核漏报时，确定性时间跨度守卫仍触发修复", async () => {
    const input = "下游新能源汽车行业持续高景气，公司主营业务收入实现较快增长。";
    const rewritten = "下游新能源汽车这两年一直不错，公司主营业务收入实现较快增长。";
    const repaired = "下游新能源汽车行业持续高景气，公司主营业务收入实现较快增长。";
    const fetchSpy = stubRewriteSequence(
      rewritten,
      '{"fabrications":[]}',
      repaired,
      '{"fabrications":[]}',
    );
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      strictFidelity: true,
    };
    const r = await runHumanize(input, 0.7, cfg);
    expect(r.engine).toBe("llm");
    expect(r.text).toBe(repaired);
    expect(r.note).toContain("semantic-specificity");
    expect(r.note).toContain("新增时间跨度");
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("严格保真单轮：语义新增修不掉则回退本地引擎", async () => {
    const rewritten =
      "时间往前倒几年，AI 写作工具还没几个人用。现在内容生产都离不开它。我认为它确实提高了效率，也降低了成本。";
    const fetchSpy = stubRewriteSequence(
      rewritten,
      '{"fabrications":["我认为：原文没有第一人称观点"]}',
      rewritten,
      '{"fabrications":["我认为：原文没有第一人称观点"]}',
    );
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      strictFidelity: true,
    };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("local");
    expect(r.text).not.toBe(SAMPLE);
    expect(r.degrade.join("")).toContain("本地引擎");
    expect(r.note).toContain("semantic-added");
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("严格保真单轮：语义复核通道失败时拒绝交付 LLM 稿", async () => {
    const rewritten =
      "时间往前倒几年，AI 写作工具还没几个人用。现在内容生产、办公协作和团队沟通都离不开这类工具。它确实提高了效率，也降低了成本。";
    const fetchSpy = stubRewriteSequence(rewritten, new Response("down", { status: 404 }));
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      strictFidelity: true,
    };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.engine).toBe("local");
    expect(r.text).not.toBe(SAMPLE);
    expect(r.note).toContain("语义保真复核未能完成");
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("严格单轮：调用预算不足以完成语义复核时回退本地，不带病交付", async () => {
    const rewritten =
      "时间往前倒几年，AI 写作工具还没几个人用，现在内容生产、办公协作和团队沟通都离不开这类工具。它确实提高了效率，也降低了成本，但同质化、原创性和使用规范的问题也随之而来。";
    const fetchSpy = stubRewrite(rewritten);
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      strictFidelity: true,
      maxApiCalls: 1,
    };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.engine).toBe("local");
    expect(r.text).not.toBe(rewritten);
    expect(r.note).toMatch(/语义保真复核未能完成|预算/);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("API 失败（404 无退避）：回退本地引擎，note 注明原因，结果不丢", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("down", { status: 404 })),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.usedApi).toBe(false);
    // 旧文案在这里会显示「未配置/未启用 API」——用户明明付了调用，那是假话
    expect(r.engine).toBe("local");
    expect(r.degrade.join("")).toContain("API 调用失败");
    expect(r.note.startsWith("⚠️")).toBe(true);
    expect(r.note).toMatch(/API 调用失败，已回退本地引擎/);
    expect(r.text.length).toBeGreaterThan(0);
  });

  it("自动保真标记重试失败：归因为保真恢复失败，不误报 API 调用失败", async () => {
    const fetchSpy = stubRewriteSequence(
      "团队修订了三份文件，并完成了全部审核工作。",
      "团队修订了三份文件，并完成了全部审核工作。",
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize("我们修订了三份文件，并完成了全部审核工作。", 0.7, cfg);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(r.engine).toBe("local");
    expect(r.degrade.join("")).toContain("自动保真标记未通过");
    expect(r.degrade.join("")).not.toContain("API 调用失败");
    expect(r.note).toContain("LLM 自动保真标记恢复失败");
    expect(r.note).not.toContain("API 调用失败");
  });

  it("单轮保真修复补回数字后，不再报过期的数字缺失告警", async () => {
    const source =
      "2025年公司营业收入达到126.75亿美元，较上年末上升6.3%，净利润同比增长8.2个百分点，经营现金流保持稳定。";
    const draft = "公司去年营业收入实现增长，盈利能力和现金流表现稳健。";
    const fetchSpy = stubRewriteSequence(draft, source);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(source, 0.6, cfg);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(r.engine).toBe("llm");
    expect(r.text).toContain("126.75");
    expect(r.note).toContain("保真修复 1 次");
    expect(r.note).not.toContain("产出缺少原文中的数字");
  });

  it("API 空输出：视为失败回退本地（不把空串当结果）", async () => {
    stubRewrite("");
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.usedApi).toBe(false);
    expect(r.engine).toBe("local");
    expect(r.text.length).toBeGreaterThan(0);
  });

  it("本地择优设置透传：bestOf 开启时返回 tried/rejected 信息", async () => {
    const cfg = { ...DEFAULT_API, enabled: false };
    const r = await runHumanize(SAMPLE, 0.7, cfg, undefined, false, undefined, {
      bestOf: true,
      candidates: 3,
    });
    expect(r.bestOf).toBeDefined();
    expect(r.bestOf!.tried).toBeGreaterThan(0);
    expect(r.bestOf!.tried).toBeLessThanOrEqual(3);
  });

  it("长文分块：超阈值文本逐块处理拼接，note 标注块数", async () => {
    // 每段约 550 字 × 4 段 ≈ 2200 字（> CHUNK_THRESHOLD=1200，CHUNK_SIZE=1000 → 多块）
    const unit =
      "值得注意的是，随着人工智能技术的快速发展，AI 写作工具应运而生，并且在内容生产领域获得了广泛的应用场景，成为了许多从业者日常工作中不可或缺的辅助手段之一，无论是新闻稿件的初稿撰写，还是营销文案的多版本迭代，都能看到这类工具活跃的身影。综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本，同时还推动了组织内部协作方式的整体变革与持续演进，让跨部门的信息流转变得更加顺畅透明。然而，技术的变革也带来了一系列值得关注的挑战，比如内容同质化的隐忧、原创性判定的争议，以及对从业者技能结构的重塑压力。与此同时，如何平衡创新与风险，成为至关重要的课题，既不能因噎废食地拒绝新工具，也不能不加甄别地全盘接受，需要在实践探索中逐步建立相应的使用规范与质量标准。";
    const long = Array.from({ length: 4 }, () => unit).join("\n\n");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
        return okJson(body.messages[1].content);
      }),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.note).toMatch(/长文分块处理（\d+ 块）/);
    expect(r.text).toContain("写作工具应运而生");
    expect(r.text).not.toContain("这是改写后的段落内容");
  });

  it("长文分块：逐块 system 提示词注入去模板化硬规则与长文补充", async () => {
    const unit =
      "数字化转型正在改变企业的协作方式，过去需要反复沟通的流程如今可以更快完成。团队把重复性的整理工作交给工具处理，腾出时间讨论真正重要的问题。与此同时，新的挑战也随之出现：内容同质化、原创性判断以及使用规范都需要在实践中慢慢摸索。如何在效率与风险之间找到平衡，仍然是许多组织必须面对的课题。";
    const long = Array.from({ length: 9 }, () => unit).join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200);
    const prompts: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
        prompts.push(body.messages[0].content);
        return okJson(body.messages[1].content);
      }),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(prompts.length).toBeGreaterThan(1);
    for (const p of prompts) {
      expect(p).toContain("长文去模板改写规则");
      expect(p).toContain("长文分块");
      expect(p).toContain("写在段落里的「一是…二是…」一律按行文排比处理");
    }
  });

  it("长文分块：单轮逐块压缩过度触发 excessive-shrink 整篇定向补回", async () => {
    const unit =
      "数字化转型正在改变企业的协作方式，过去需要反复沟通的流程如今可以更快完成。团队把重复性的整理工作交给工具处理，腾出时间讨论真正重要的问题。与此同时，新的挑战也随之出现：内容同质化、原创性判断以及使用规范都需要在实践中慢慢摸索。如何在效率与风险之间找到平衡，仍然是许多组织必须面对的课题。";
    const long = Array.from({ length: 9 }, () => unit).join("\n\n");
    let repairCalls = 0;
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      if (user.startsWith("下面这版改写未通过客观保真门禁")) {
        repairCalls++;
        return okJson(long);
      }
      // 每块只保留约 45%：整篇落在 40%~50% 的过度压缩带
      return okJson(user.slice(0, Math.ceil(user.length * 0.45)));
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.note).toContain("excessive-shrink");
    expect(r.note).toContain("保真修复 1 次");
    expect(repairCalls).toBe(1);
  });

  it("长文单轮段落级定向去模板：只改写高模板段，其余段落逐字保留", async () => {
    const FILL =
      "调研过程中，工作人员逐户走访并记录居民意见，整理形成问题清单，随后与社区负责人逐项核对材料，确认各项数据和情况准确无误，为后续改进提供可靠依据。";
    const heading1 = "一、基本情况";
    const formula =
      "近年来，城东区紧紧围绕文化惠民的工作思路，持续加大公共文化设施建设力度，不断完善公共文化服务网络，取得阶段性成效。各部门扎实推进各项任务，基层服务能力稳步提高，群众参与热情持续增强，整体工作呈现出良好的发展态势。";
    const heading2 = "二、存在的主要问题";
    const parallel =
      "一是公共文化设施布局不够均衡，部分老旧小区周边缺少活动场所，居民步行可达比例偏低。二是公共文化服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。三是基层文化人才队伍建设亟待加强，专职人员比例偏低。四是数字化服务能力有待提升，线上平台活跃用户不足。";
    const heading3 = "三、下一步工作建议";
    const ending =
      "下一步，城东区将继续坚持以人民为中心的发展思想，不断完善公共文化服务体系，努力让人民群众享有更加充实、更为丰富、更高质量的精神文化生活。各部门将按照统一部署抓好落实。";
    const long = [
      "关于城东区公共文化服务体系建设情况的调研报告",
      heading1,
      formula,
      ...Array.from({ length: 12 }, () => FILL),
      heading2,
      parallel,
      heading3,
      ending,
    ].join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200);
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      const m = user.match(/【待改写段落】\n([\s\S]*?)(?:\n【后一段|$)/);
      if (!m) return okJson(user); // 非定向请求（如回退分块）
      const p = m[1].trim();
      return okJson(
        p
          .replace(/近年来，/g, "")
          .replace(/紧紧围绕/g, "围绕")
          .replace(/持续加大/g, "加大")
          .replace(/不断完善/g, "完善")
          .replace(/取得阶段性成效/g, "见到成效")
          .replace(/一是/g, "")
          .replace(/二是/g, "")
          .replace(/三是/g, "")
          .replace(/四是/g, "")
          .replace(/下一步，/g, "")
          .replace(/将继续/g, "会")
          .replace(/以人民为中心/g, "以群众需求为导向")
          .replace(/高质量发展/g, "提质增效"),
      );
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.note).toContain("段落定向去模板");
    expect(r.note).toMatch(/命中 3\/\d+ 段，改写 3 段/);
    expect(r.longSelective).toMatchObject({ hits: 3, changed: 3 });
    expect(r.longSelective!.totalCandidates).toBeGreaterThanOrEqual(3);
    expect(r.text).toContain(heading1);
    expect(r.text).toContain(heading2);
    expect(r.text).toContain(heading3);
    expect(r.text).toContain(FILL); // 非目标段逐字保留
    expect(r.text).not.toContain("紧紧围绕");
    expect(r.text).not.toContain("近年来");
    expect(r.text).not.toContain("下一步，");
    expect(r.text).not.toContain("一是公共文化设施");
    // 3 个目标段各 1 次定向请求，没有整篇回退重写
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    const firstBody = JSON.parse(fetchSpy.mock.calls[0][1]?.body ?? "{}") as {
      messages: { content: string }[];
    };
    const firstSystem = firstBody.messages[0].content;
    const firstUser = firstBody.messages[1].content;
    expect(firstSystem).toContain("长文去模板改写规则");
    expect(firstSystem).toContain("只改写【待改写段落】");
    expect(firstUser).toContain("【全文改造计划 · 仅供理解，绝不输出】");
    expect(firstUser).toContain("本文段改造任务：");
    expect(firstUser).toContain("当前小节：");
  });

  it("长文分块：拼接稿门禁失败后整篇定向修复一次", async () => {
    const unit =
      "值得注意的是，随着人工智能技术的快速发展，AI 写作工具应运而生，并且在内容生产领域获得了广泛的应用场景，成为了许多从业者日常工作中不可或缺的辅助手段之一，无论是新闻稿件的初稿撰写，还是营销文案的多版本迭代，都能看到这类工具活跃的身影。综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本，同时还推动了组织内部协作方式的整体变革与持续演进，让跨部门的信息流转变得更加顺畅透明。然而，技术的变革也带来了一系列值得关注的挑战，比如内容同质化的隐忧、原创性判定的争议，以及对从业者技能结构的重塑压力。与此同时，如何平衡创新与风险，成为至关重要的课题，既不能因噎废食地拒绝新工具，也不能不加甄别地全盘接受，需要在实践探索中逐步建立相应的使用规范与质量标准。";
    const long = Array.from({ length: 4 }, () => unit).join("\n\n");
    let repairCalls = 0;
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      if (user.startsWith("下面这版改写未通过客观保真门禁")) {
        repairCalls++;
        return okJson(long);
      }
      return okJson(`${user}效率提升40%。`);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.note).toContain("保真修复 1 次");
    expect(r.note).toContain("added-numbers:40%");
    expect(r.text).toContain("写作工具应运而生");
    expect(repairCalls).toBe(1);
    expect(fetchSpy.mock.calls.length).toBeGreaterThan(2);
  });

  it("长文定向改写：残留排比/套话时带清单返修一次，只在残留减少且保真通过时采用", async () => {
    const FILL =
      "调研过程中，工作人员逐户走访并记录居民意见，整理形成问题清单，随后与社区负责人逐项核对材料，确认各项数据和情况准确无误，为后续改进提供可靠依据。";
    const target =
      "一是公共文化设施布局不够均衡，部分老旧小区周边缺少活动场所，居民步行可达比例偏低。二是公共文化服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。三是基层文化人才队伍建设亟待加强，专职人员比例偏低。";
    const clean =
      "公共文化设施布局仍不够均衡，部分老旧小区周边缺少活动场所。服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。基层文化人才队伍建设也需加强，专职人员比例偏低。";
    const long = [
      "关于城东区公共文化服务体系建设情况的调研报告",
      "二、存在的主要问题",
      target,
      ...Array.from({ length: 16 }, () => FILL),
    ].join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200);
    let targetedCalls = 0;
    let sawRetryPrompt = false;
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      const m = user.match(/【待改写段落】\n([\s\S]*?)(?:\n【后一段|$)/);
      if (!m) return okJson(user);
      targetedCalls++;
      if (user.includes("【返修要求】")) {
        sawRetryPrompt = true;
        return okJson(clean);
      }
      // 首稿只是把“三是”去掉，仍残留“一是/二是”
      return okJson(m[1].trim().replace(/三是/g, ""));
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.longSelective?.retried).toBe(1);
    expect(r.note).toContain("含返修 1 段");
    expect(targetedCalls).toBe(2);
    expect(sawRetryPrompt).toBe(true);
    expect(r.text).toContain(clean);
    expect(r.text).not.toContain("一是公共文化设施");
  });

  it("长文定向改写：首次返修未减少残留时再返修一次，成功减少后采用", async () => {
    const FILL =
      "调研过程中，工作人员逐户走访并记录居民意见，整理形成问题清单，随后与社区负责人逐项核对材料，确认各项数据和情况准确无误，为后续改进提供可靠依据。";
    const target =
      "下一步，城东区将持续加大资金投入，不断完善公共文化服务体系和设施网络，努力让群众享有更优质的文化生活。";
    const firstDraft =
      "城东区将加大资金投入，不断完善公共文化服务体系和设施网络，让群众享有更优质的文化生活。";
    const retrySame =
      "城东区将加大资金投入力度，不断完善公共文化服务体系和设施网络，让群众享有更优质的文化生活。";
    const clean =
      "城东区将加大资金投入力度，健全公共文化服务体系和设施网络，让群众享有更优质的文化生活。";
    const long = [
      "关于城东区公共文化服务体系建设情况的调研报告",
      "三、下一步工作建议",
      target,
      ...Array.from({ length: 16 }, () => FILL),
    ].join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200);
    let targetedCalls = 0;
    const retryPrompts: string[] = [];
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      const m = user.match(/【待改写段落】\n([\s\S]*?)(?:\n【后一段|$)/);
      if (!m) return okJson(user);
      targetedCalls++;
      if (user.includes("【返修要求】")) {
        retryPrompts.push(user);
        return okJson(retryPrompts.length === 1 ? retrySame : clean);
      }
      return okJson(firstDraft);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.longSelective?.retried).toBe(1);
    expect(r.note).toContain("含返修 1 段");
    expect(targetedCalls).toBe(3);
    expect(retryPrompts).toHaveLength(2);
    expect(retryPrompts[0]).toContain("不断完善");
    expect(retryPrompts[0]).toContain("参考改法");
    expect(retryPrompts[0]).toContain("健全");
    expect(retryPrompts[1]).toContain("第 2 次返修");
    expect(r.text).toContain(clean);
    expect(r.text).not.toContain("不断完善");
  });

  it("长文定向改写：首稿把一是…换成首先…排比也触发残留返修", async () => {
    const FILL =
      "调研过程中，工作人员逐户走访并记录居民意见，整理形成问题清单，随后与社区负责人逐项核对材料，确认各项数据和情况准确无误，为后续改进提供可靠依据。";
    const target =
      "一是公共文化设施布局不够均衡，部分老旧小区周边缺少活动场所，居民步行可达比例偏低。二是公共文化服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。三是基层文化人才队伍建设亟待加强，专职人员比例偏低。";
    const firstDraft =
      "首先，公共文化设施布局不够均衡，部分老旧小区周边缺少活动场所，居民步行可达比例偏低。其次，公共文化服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。再次，基层文化人才队伍建设亟待加强，专职人员比例偏低。";
    const clean =
      "公共文化设施布局仍不够均衡，部分老旧小区周边缺少活动场所。服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。基层文化人才队伍建设也需加强，专职人员比例偏低。";
    const long = [
      "关于城东区公共文化服务体系建设情况的调研报告",
      "二、存在的主要问题",
      target,
      ...Array.from({ length: 16 }, () => FILL),
    ].join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200);
    let targetedCalls = 0;
    let retryPrompt = "";
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      const m = user.match(/【待改写段落】\n([\s\S]*?)(?:\n【后一段|$)/);
      if (!m) return okJson(user);
      targetedCalls++;
      if (user.includes("【返修要求】")) {
        retryPrompt = user;
        return okJson(clean);
      }
      return okJson(firstDraft);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.longSelective?.retried).toBe(1);
    expect(r.note).toContain("含返修 1 段");
    expect(targetedCalls).toBe(2);
    expect(retryPrompt).toContain("首先/其次/最后排比");
    expect(r.text).toContain(clean);
    expect(r.text).not.toContain("首先，公共文化设施");
  });

  it("长文定向改写：政策固定语保留时触发返修，按语境替换后采用", async () => {
    const FILL =
      "调研过程中，工作人员逐户走访并记录居民意见，整理形成问题清单，随后与社区负责人逐项核对材料，确认各项数据和情况准确无误，为后续改进提供可靠依据。";
    const target =
      "下一步，城东区将继续坚持以人民为中心的发展思想，紧紧围绕公共文化服务高质量发展目标，持续加大投入，不断完善服务网络，努力让群众享有更优质的文化生活。";
    const firstDraft =
      "城东区会坚持以人民为中心的发展思想，围绕公共文化服务高质量发展目标，加大投入，完善服务网络，让群众享有更优质的文化生活。";
    const clean =
      "城东区把群众需求放在首位，围绕公共文化服务提质增效目标，加大投入，完善服务网络，让群众享有更优质的文化生活。";
    const long = [
      "关于城东区公共文化服务体系建设情况的调研报告",
      "三、下一步工作建议",
      target,
      ...Array.from({ length: 16 }, () => FILL),
    ].join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200);
    let targetedCalls = 0;
    let retryPrompt = "";
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      const m = user.match(/【待改写段落】\n([\s\S]*?)(?:\n【后一段|$)/);
      if (!m) return okJson(user);
      targetedCalls++;
      if (user.includes("【返修要求】")) {
        retryPrompt = user;
        return okJson(clean);
      }
      return okJson(firstDraft);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.longSelective?.retried).toBe(1);
    expect(r.note).toContain("含返修 1 段");
    expect(targetedCalls).toBe(2);
    expect(retryPrompt).toContain("以人民为中心");
    expect(retryPrompt).toContain("高质量发展");
    expect(r.text).toContain(clean);
    expect(r.text).not.toContain("以人民为中心");
    expect(r.text).not.toContain("高质量发展");
  });

  it("长文定向改写：学术体裁保留政策固定语，不注入具体化规则也不触发返修", async () => {
    const FILL =
      "调研过程中，工作人员逐户走访并记录居民意见，整理形成问题清单，随后与社区负责人逐项核对材料，确认各项数据和情况准确无误，为后续改进提供可靠依据。";
    const target =
      "下一步，城东区将继续坚持以人民为中心的发展思想，紧紧围绕公共文化服务高质量发展目标，持续加大投入，不断完善服务网络，努力让群众享有更优质的文化生活。";
    const kept =
      "城东区会坚持以人民为中心的发展思想，围绕公共文化服务高质量发展目标，加大投入，完善服务网络，让群众享有更优质的文化生活。";
    const long = [
      "关于城东区公共文化服务体系建设情况的调研报告",
      "三、下一步工作建议",
      target,
      ...Array.from({ length: 16 }, () => FILL),
    ].join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200);
    let targetedCalls = 0;
    let systemPrompt = "";
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      const m = user.match(/【待改写段落】\n([\s\S]*?)(?:\n【后一段|$)/);
      if (!m) return okJson(user);
      targetedCalls++;
      systemPrompt = body.messages[0].content;
      return okJson(kept);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      style: "academic" as const,
    };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(targetedCalls).toBe(1);
    expect(systemPrompt).not.toContain("政策固定语具体化");
    expect(r.longSelective?.retried).toBe(0);
    expect(r.text).toContain(kept);
    expect(r.text).toContain("以人民为中心");
    expect(r.text).toContain("高质量发展");
    expect(r.text).not.toContain("紧紧围绕");
  });

  it("长文定向改写：高强度+实验开关注入句式重组规则", async () => {
    const FILL =
      "调研过程中，工作人员逐户走访并记录居民意见，整理形成问题清单，随后与社区负责人逐项核对材料，确认各项数据和情况准确无误，为后续改进提供可靠依据。";
    const target =
      "一是公共文化设施布局不够均衡，部分老旧小区周边缺少活动场所，居民步行可达比例偏低。二是公共文化服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。三是基层文化人才队伍建设亟待加强，专职人员比例偏低。";
    const clean =
      "公共文化设施布局仍不够均衡，部分老旧小区周边缺少活动场所。服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。基层文化人才队伍建设也需加强，专职人员比例偏低。";
    const long = [
      "关于城东区公共文化服务体系建设情况的调研报告",
      "二、存在的主要问题",
      target,
      ...Array.from({ length: 24 }, () => FILL),
    ].join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1600);
    let systemPrompt = "";
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      const m = user.match(/【待改写段落】\n([\s\S]*?)(?:\n【后一段|$)/);
      if (!m) return okJson(user);
      systemPrompt = body.messages[0].content;
      return okJson(clean);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      aggressiveLongRewrite: true,
    };
    const r = await runHumanize(long, 0.8, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(systemPrompt).toContain("高强度句式重组");
    expect(systemPrompt).toContain("不得新增原文没有的事实");
    // 实验规则排在段落级定向指令之后，避免被前文的保守要求稀释
    expect(systemPrompt.indexOf("【高强度句式重组")).toBeGreaterThan(
      systemPrompt.indexOf("【段落级定向改写】"),
    );
    expect(r.longSelective?.aggressiveApplied).toBe(true);
    expect(r.text).toContain(clean);
  });

  it("长文定向改写：可见字不超过 1600 时即使开实验开关也不启用 aggressive", async () => {
    const FILL =
      "调研过程中，工作人员逐户走访并记录居民意见，整理形成问题清单，随后与社区负责人逐项核对材料，确认各项数据和情况准确无误，为后续改进提供可靠依据。";
    const target =
      "一是公共文化设施布局不够均衡，部分老旧小区周边缺少活动场所，居民步行可达比例偏低。二是公共文化服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。三是基层文化人才队伍建设亟待加强，专职人员比例偏低。";
    const clean =
      "公共文化设施布局仍不够均衡，部分老旧小区周边缺少活动场所。服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。基层文化人才队伍建设也需加强，专职人员比例偏低。";
    const long = [
      "关于城东区公共文化服务体系建设情况的调研报告",
      "二、存在的主要问题",
      target,
      ...Array.from({ length: 16 }, () => FILL),
    ].join("\n\n");
    const visible = long.replace(/\s/g, "").length;
    expect(visible).toBeGreaterThan(1200);
    expect(visible).toBeLessThanOrEqual(1600);
    let systemPrompt = "";
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      const m = user.match(/【待改写段落】\n([\s\S]*?)(?:\n【后一段|$)/);
      if (!m) return okJson(user);
      systemPrompt = body.messages[0].content;
      return okJson(clean);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: false,
      aggressiveLongRewrite: true,
    };
    const r = await runHumanize(long, 0.8, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.longSelective?.aggressiveApplied).toBe(false);
    expect(systemPrompt).not.toContain("高强度句式重组");
    expect(r.text).toContain(clean);
  });

  it("长文定向改写：首波上限之外的次高模板段落触发第二波补改", async () => {
    const FILL =
      "调研过程中，工作人员逐户走访并记录居民意见，整理形成问题清单，随后与社区负责人逐项核对材料，确认各项数据和情况准确无误，为后续改进提供可靠依据。";
    const main =
      "一是公共文化设施布局不够均衡，部分老旧小区周边缺少活动场所，居民步行可达比例偏低。二是公共文化服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。三是基层文化人才队伍建设亟待加强，专职人员比例偏低。";
    const cleanMain =
      "公共文化设施布局仍不够均衡，部分老旧小区周边缺少活动场所。服务供给与群众需求匹配度有待提高，活动内容同质化现象较为突出。基层文化人才队伍建设也需加强，专职人员比例偏低。";
    const secondary =
      "调研组同时注意到，部分社区的文化活动内容较为单一，需要进一步结合居民年龄结构丰富活动形式，并切实提升基层文化管理员的专业能力，让公共文化服务更贴近群众日常生活。";
    const cleanSecondary = secondary.replace(/进一步/g, "深入").replace(/切实/g, "扎实");
    const long = [
      "关于城东区公共文化服务体系建设情况的调研报告",
      "二、存在的主要问题",
      main,
      secondary,
      ...Array.from({ length: 16 }, () => FILL),
    ].join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200);
    let targetedCalls = 0;
    const fetchSpy = vi.fn(async (_u: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
      const user = body.messages[1].content;
      const m = user.match(/【待改写段落】\n([\s\S]*?)(?:\n【后一段|$)/);
      if (!m) return okJson(user);
      targetedCalls++;
      const p = m[1].trim();
      if (p.includes("部分社区的文化活动内容较为单一")) return okJson(cleanSecondary);
      return okJson(cleanMain);
    });
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    expect(r.longSelective).toMatchObject({
      hits: 1,
      changed: 1,
      secondWaveHits: 1,
      secondWaveChanged: 1,
    });
    expect(r.note).toMatch(/段落定向去模板：命中 1\/\d+ 段，改写 1 段/);
    expect(r.note).toContain("第二波补改：命中 1 段，改写 1 段");
    expect(targetedCalls).toBe(2);
    expect(r.text).toContain(cleanMain);
    expect(r.text).toContain(cleanSecondary);
    expect(r.text).toContain(FILL);
    expect(r.text).not.toContain("需要进一步");
  });

  it("深度模式：走 humanizeViaApiDeep 闭环，note 汇总各轮评分", async () => {
    // 样本不含英文术语——改写稿假人不保留原词时忠实度校验会打回
    const sample =
      "值得注意的是，随着智能技术的快速发展，写作工具应运而生。综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本。然而，技术的变革也带来了一系列值得关注的挑战。与此同时，如何平衡创新与风险，成为至关重要的课题。";
    // 角色化 mock：改写专家→正文，质检员→PASS，检测员→分数
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson("PASS");
        if (sys.includes("改写专家"))
          return okJson(
            "时间往前倒几年，这类工具还没几个人用。现在情况完全不一样了，写作成本降了不少，效率也上来了。不过用得多了，内容同质化的担心也在，使用规范还得慢慢建立。",
          );
        return okJson("句长过于均匀\n35");
      }),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: true };
    const r = await runHumanize(sample, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.roundScores.length).toBeGreaterThan(0);
    expect(r.note).toMatch(/深度去味|评分/);
  });
});

/**
 * v0.9.14 编造否决的**接线**验证：深模式抛出后，runHumanize 必须把它标成
 * "编造否决 + 本地引擎产出"，而不是笼统的"API 调用失败"——两者对用户是不同的事实
 * （前者是我们主动拒收一份有新增断言的稿，后者是通路故障）。只测 deep 层会漏掉这段。
 */
describe("编造否决在 runHumanize 里的落点（v0.9.14）", () => {
  // 必须保留 SAMPLE 的英文术语 "AI"，且长度不低于原文 40%，否则 localHardGate 先把候选
  // 打回，根本走不到编造复核（实测两条报错：英文术语 AI 在改写中丢失 / 严重缩水 41<116×40%）
  const GOOD =
    "时间往前倒几年，AI 写作工具还没几个人用。办公数字化把效率提上来、成本压下去，可怎么在创新和风险之间找平衡，仍是道难题。";

  function stubStrictFidelity(finalReview: string) {
    let reviews = 0;
    const ok = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("事实核查员")) {
          reviews++;
          // 复核要的是 JSON（extractJsonObject），给 "PASS" 会抛"未返回有效 JSON"
          return ok(reviews === 1 ? '{"fabrications":[]}' : finalReview);
        }
        if (sys.includes("质检员")) return ok("PASS");
        if (sys.includes("改写专家")) return ok(GOOD);
        return ok("句长过于均匀\n15");
      }),
    );
  }

  it("终审否决 → engine=local，degrade 写「编造复核否决」、note 写「编造否决」，不写「API 调用失败」", async () => {
    stubStrictFidelity('{"fabrications":["出门一天够用：原文只说完全满足日常需求"]}');
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", strictFidelity: true };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.engine).toBe("local");
    expect(r.usedApi).toBe(false);
    expect(r.degrade.join(" ")).toContain("编造复核否决");
    expect(r.note).toContain("编造否决");
    expect(r.note).toContain("出门一天够用");
    expect(r.note).not.toContain("API 调用失败"); // 不能混成通路故障
    expect(r.text.length).toBeGreaterThan(0); // 本地稿照交付，用户不该拿到空结果
  });

  it("终审复核通道失败 → engine=local，note 写明未完成复核而非 API 故障", async () => {
    stubStrictFidelity("我不是 JSON");
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", strictFidelity: true };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.engine).toBe("local");
    expect(r.degrade.join(" ")).toContain("编造复核未能完成");
    expect(r.note).toContain("严格模式拒绝交付");
    expect(r.note).not.toContain("API 调用失败");
    expect(r.text.length).toBeGreaterThan(0);
  });

  it("终审干净 → 仍按 LLM 稿交付，不留降级痕迹", async () => {
    stubStrictFidelity('{"fabrications":[]}');
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", strictFidelity: true };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.engine).toBe("llm");
    expect(r.degrade).toEqual([]);
    expect(r.text).toContain("时间往前倒几年");
  });
});

/**
 * 深度/边界路径补深（5 案，分批落盘：1/4/5 → 2/3）。
 *
 * 覆盖注释（结构性说明，非用例）：
 * - b21@227（`deep.qcPassed.length ? … : ""` 的 false 支）结构性不可达：
 *   bestText 必在 qcPassed.push **之后**才可能产生——竞争段先 441/447 行
 *   push 再 456 行赋值，主循环先 552 行 push 再 620/647/651 行赋值；
 *   而 deliver 走到 llm.ts:227 时 bestText 必非空（否则 658 行先抛错），
 *   故 qcPassed 必非空，空数组分支没有测试可以触达。
 * - b26@238（`deep.hitTarget ? A : deep.note ? B : C` 的第三支 C
 *   「深度去味完成（未压到 N 以下）…」）结构性不可达：hitTarget=false 只能
 *   从主循环收场（llm-humanize.ts:663）返回，彼时 roundScores.length>0
 *   （push 先行，同上），328 行必把「仅完成 N 轮，未达目标…」appendNote 进
 *   deep.note ⇒ `deep.note` 恒为真，C 支永不可达。
 * - b10@182（分块路径 `rc(text) > 0` 的 false 支）见下方分块用例旁注。
 */
describe("runHumanize 边界与深度路径补深（1~5）", () => {
  it("1 短透传：去空白 <10 字直接跳过，engine=passthrough，fetch 零调用", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k" };
    const r = await runHumanize("短。", 0.7, cfg);
    expect(r.engine).toBe("passthrough");
    // llm.ts:104 逐字文案
    expect(r.note).toBe("文本过短（去空白 <10 字），跳过去味");
    expect(r.usedApi).toBe(false);
    expect(r.text).toBe("短。");
    // llm.ts:96-107 的边界守卫在任何 API 路径之前返回 → 网络零调用
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  /* 案2/案3 的分块夹具。三段每段 ≥500 字、纯中文全角标点、零 ASCII——
   * 实测 localHardGate(P,P)=[]、checkFidelityLocal 恒过（见 scratch 复核），
   * 回声改写（桩返回用户消息原文）可稳定过候选门槛，避免修复链改写调用序。 */
  const P1 = `巷口那家修鞋摊还在。老头姓周，做了四十年鞋活，手上的老茧厚得能挡针，案子上摆着锤子、胶水和一摞鞋掌，熟客来了不用说话，把鞋往台面上一放，他扫一眼就知道要怎么收拾。上礼拜我那双皮鞋开胶，顺路扔给他，第二天去取，掌子钉得结结实实，收的钱比商场柜台的零头还少。他一边干活一边念叨，说现在年轻人鞋坏了就扔，肯修的越来越少，好在他不愁没活干，老街坊的鞋总得有人管。天冷的时候他会带个煤炉过来，炉上坐着铝壶，水开了给排队的人倒一杯，谁也不客气，接过来就喝。巷子里的小孩放学早，路过摊子会喊一声周爷爷，他应一声，从工具盒里摸出两颗糖，也不多话，孩子们就蹲在旁边看他敲敲打打。有回一双开了线的布鞋送到他手上，他穿针引线补了半下午，只收了零钱，说这种活不值当要价，顺手的事。来取鞋的人问能不能微信付，他摆摆手，指指摊位角上压着的二维码牌子，说闺女给弄的，扫那个就行。雨天生意清淡，他就整理库存，把回收来的旧鞋底分门别类码好，谁家缺什么配件，他心里有本账。开春那阵子他把摊子挪到梧桐树下，说是风口暖和，胶干得快，一晌午能多接几双活。傍晚收摊时他把木箱搬到三轮车斗里，用麻绳绕两圈扎紧，蹬车走的时候链条响得很有节奏，巷子里的人听声就知道他走了。有人劝他租个门面，他摇头，说站惯了街口，进门反而浑身不自在。`;
  const P2 = `菜市场东头卖豆腐的摊子换了人，原先的老陈回老家带孙子去了。新来的是个三十出头的女人，嗓门大，切豆腐下刀利索，一板豆腐在她手里像翻书一样快。她记得住老主顾的口味：王婶要老豆腐，炖汤用；对门早餐铺要嫩的，点卤轻一档；楼上的小伙子只买边角料，说是回去炸丸子。买完菜顺路的人会停下聊两句天气，她一边称重一边接话，秤高秤低从不算计。摊位不大，一块木板架在两只筐上，豆腐分门别类摆开，老的嫩的中间隔着片湿纱布，防止风干。她话密，称完总要多送一小块，说是搭着吃，转头又招呼下一位，手上的活计一点不耽误。清早五点多她就去批发市场进货，来回蹬三轮要四十分钟，回来正好赶第一波买菜的人。有位老太太腿脚不便，隔几天就托人捎话，让她留一块嫩豆腐，等下午孙子放学顺路来拿。入夏以后她换了新冰柜，插上电嗡嗡响，豆腐泡在凉水里能多放半天，街坊都说她这摊子东西新鲜。散场前剩下的边角料她不带回家，便宜卖给旁边开小饭馆的，两边都落个实惠，从不为这几毛钱红脸。她男人送货，两口子一个管做，一个管跑，日子就这样一天天滚起来。有一回下雨，她把遮阳布往里收了收，先拿塑料布盖住码在筐边的豆干，自己淋着也不着急。天热的时候她会切两块豆腐边角泡在盐水里，留给收摊晚的环卫工，谁也不提钱的事。孩子们放学绕过来，她总要塞一小块，说是吃着玩，回头又被家长数落不该占人便宜。`;
  const P3 = `父亲退休以后迷上了养花，阳台那点地方摆了十几盆，茉莉、吊兰、还有一株半死不活的栀子。他每天早上第一件事是端着喷壶挨个喷水，叶子正反面都照顾到，比上班打卡还准时。栀子最娇气，叶子发黄他就紧张，翻书查土的酸碱度，又去花市讨教，来回折腾了一个春天，终于冒出两朵白花。那天他把花搬到客厅中间，谁进门都要介绍一遍，语气里压着得意。母亲嫌他占地方，嘴上抱怨，转头却把花挪到晒得到太阳的位置。阳台的花盆是他从旧货市场淘的，泥瓦的，便宜，透气，比花店里那些釉面盆好使。浇水有讲究，隔三天一次，浇就浇透，盆底渗出水来才停，这套规矩他是从园艺书上抄的。有一盆绿萝长得最疯，藤蔓垂到客厅电视柜上，母亲剪下来插瓶，转眼又活一盆，送给楼下的邻居。夏天蚊子多，他在花盆边上放了几盒驱蚊水，说是花盆积水招虫，顺手的事，谁也不麻烦。邻居上来讨教养花的法子，他也不藏私，把换盆的时间、施肥的分量掰开揉碎了讲，讲完还送两包花肥。花市搬来那年他跑了三趟，最后一趟拉回半人高的架子，靠墙立好，把喜阴的花全挪到下层。他年轻时在厂里做钳工，手上有力气，倒盆换土这种活从不假手于人，说是活动活动筋骨。如今那株栀子年年开花，花期一到，满屋子都是甜的，父亲就坐在旁边看书，也不浇水，只偶尔抬头看一眼。`;
  // 案3 的两块：P1/P2 各再加长 → 单块 <1000 字、两块去空白合计 >1200 → splitIntoChunks 恰好 2 块
  const Q1 =
    P1 +
    `巷尾还有个配钥匙的小摊，老周收摊后会绕过去聊两句，两人从行情聊到孙子的功课，天黑透了才各回各家。雨大的时候两家挤一个棚子下，谁买了热乎的烤红薯就掰开分着吃，谁也不讲究那些客套。钥匙摊老伴儿爱种葱，摊子角上的泡沫箱里插着几根，随手割一把扔进谁的菜篮都没人计较。`;
  const Q2 =
    P2 +
    `到了年关，她提前备了黄豆，说是作坊的货紧，宁可自己多跑两趟，也不让老主顾空手。摊子边上常年搁着个小马扎，谁买完菜歇脚都随便坐，坐久了她还会递杯热水过去。城管过来检查那天她也不慌，手续齐全摆得端正，反倒帮着旁边临时占道的打圆场。`;

  /* b10@182（llm.ts 分块路径 `shrinkRatio = rc(text) > 0 ? … : undefined`）的
   * false 支结构性不可达：能进分块分支即 visibleLen > CHUNK_THRESHOLD=1200
   * （llm.ts:121），故 rc(text) ≥ 1200 > 0 恒真——`rc(text) > 0` 为假的
   * undefined 支没有任何测试可以触达（与 165 行 `s >= 0` 同类防御性写法）。 */
  it("2 深度分块成功：3 块全链（质检员→改写专家→检测员路由），note 汇总评分与质检", async () => {
    let detectCalls = 0;
    let qcCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
        const sys = body.messages?.[0]?.content ?? "";
        // 角色桩路由顺序必须「质检员 → 改写专家 → 检测员」：SYSTEM_PROMPT 文本里
        // 也含「检测员」（开头/第 12 条），先判检测员会把改写调用误路由成评分
        if (sys.includes("质检员")) return okJson(qcCalls++ === 0 ? "PASS" : "");
        if (sys.includes("改写专家")) return okJson(body.messages[1]?.content ?? ""); // 回声改写
        const i = detectCalls++;
        if (i < 3) return okJson("句长过于均匀\n25"); // 块1：judgeScoreStable 3 轮同分
        if (i < 6) return okJson("过渡词残留\n12"); // 块2
        return okJson("这稿子写得很自然，读着没什么毛病。"); // 块3：无数字垃圾 → 评分失败记 -1
      }),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: true };
    const long = [P1, P2, P3].join("\n\n");
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200); // 进分块分支的前提
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm"); // localChunks===0 → 纯 LLM
    expect(r.note).toContain("长文分块处理（3 块）");
    // 块1=25（好区收手）、块2=12、块3 检测员垃圾 → -1 映射为「失败」
    expect(r.note).toContain("各块评分 25、12、失败");
    // qcPassed：块1/块2 各 1 轮 + 块3 两轮（质检空体 throw → catch 放行，pass 带 issues）
    expect(r.note).toContain("质检 4/4 通过");
    expect(r.roundScores).toContain(-1);
    // 三块都由 LLM 回声稿拼成，无本地补位
    expect(r.text).toContain("修鞋摊");
    expect(r.text).toContain("卖豆腐");
    expect(r.text).toContain("养花");
  });

  it("3 混拼失败：块1 改写两档皆空 → LLM 未产出；块2 终审编造否决 → engine=mixed、note 以 ⚠️ 开头", async () => {
    let fabCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson("PASS");
        // 事实核查员：候选期第 1 次干净 → 进评分；deliver 收稿终审第 2 次审出编造
        // → FabricationVetoError → 分块循环 catch → 「LLM 稿编造否决」降级文案
        if (sys.includes("事实核查员")) {
          return okJson(
            fabCalls++ === 0
              ? '{"fabrications":[]}'
              : '{"fabrications":["原文没有提到的具体细节：凭空多出的使用年限保证"]}',
          );
        }
        if (sys.includes("改写专家")) {
          // 块1（巷口修鞋摊）：默认档与 token 翻倍档皆回空串 → chatNonEmpty 空 → throw
          if ((body.messages[1]?.content ?? "").includes("巷口那家修鞋摊")) return okJson("");
          return okJson(body.messages[1]?.content ?? ""); // 块2 回声（过硬门槛）
        }
        return okJson("句长过于均匀\n15"); // 检测员
      }),
    );
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      deepMode: true,
      strictFidelity: true,
    };
    const long = Q1 + "\n\n" + Q2;
    expect(long.replace(/\s/g, "").length).toBeGreaterThan(1200);
    const r = await runHumanize(long, 0.7, cfg);
    expect(r.usedApi).toBe(true); // 混拼：调用过 API，但两块都被本地补位
    expect(r.engine).toBe("mixed"); // localChunks>0
    // llm.ts:163-166 逐字降级文案
    expect(r.degrade).toContain("第 1/2 块 LLM 未产出，已由本地引擎温和档补位");
    expect(r.degrade).toContain("第 2/2 块 LLM 稿编造否决，已由本地引擎温和档补位");
    expect(r.note.startsWith("⚠️")).toBe(true); // 降级原因前置
    expect(r.note).toContain("长文分块处理（2 块）");
  });

  it("4 单深：检测员三轮返回不可解析内容 → roundScores 含 -1，note 含「AI 味评分（越低越好）」与「失败」", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] };
        const sys = body.messages?.[0]?.content ?? "";
        // 路由顺序：质检员 → 改写专家 →（其余）检测员
        if (sys.includes("质检员")) return okJson(""); // 无输出 → qualityCheck 抛错 → catch 放行
        if (sys.includes("改写专家")) return okJson(body.messages[1]?.content ?? ""); // 回声改写
        return okJson("这稿子读起来挺自然，没什么可说的。"); // 检测员垃圾：无数字 → 解析必败
      }),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: true };
    const r = await runHumanize(SAMPLE, 0.7, cfg);
    expect(r.usedApi).toBe(true);
    expect(r.engine).toBe("llm");
    // judgeScoreStable 三轮全部「模型未给出数字」→ processCandidate 兜底 score=null → 记 -1
    expect(r.roundScores).toContain(-1);
    // 深度 note（llm.ts:235-242）：hitTarget=false 且 deep.note 非空时按 `${deep.note}：AI 味评分…` 拼
    expect(r.note).toContain("AI 味评分（越低越好）");
    expect(r.note).toContain("失败"); // shown = roundScores 映射的「失败」
  });

  it("5 低 AI 味提示：before<35 且 API 成功 → note 追加「收益有限」提示", async () => {
    // 用 aiScore 实测挑的样本（正式公文 H6）：得分 26 < 35
    const low =
      "为深入贯彻落实数字化转型战略部署，本单位结合业务实际，制定了三年行动方案。方案明确，到 2028 年，核心业务系统上云率不低于 90%，数据治理体系基本建成，跨部门协同机制运转顺畅。";
    expect(aiScore(low).score).toBeLessThan(35);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_u: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const markers = body.messages[1].content.match(/⟦逐字保留Q\d+⟧/g) ?? [];
        return okJson(
          "方案定了三年目标，云上系统要全覆盖，数据也得管起来，各部门协作的规矩得写清楚。" +
            markers.join(""),
        );
      }),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "k", deepMode: false };
    const r = await runHumanize(low, 0.7, cfg);
    expect(r.usedApi).toBe(true); // tip 条件：before.score < 35 && usedApi（llm.ts:285）
    expect(r.before.score).toBeLessThan(35);
    // llm.ts:286 逐字文案
    expect(r.note).toContain("（提示：输入 AI 味已较低，本轮收益有限；重复/串联去味不建议）");
  });
});
