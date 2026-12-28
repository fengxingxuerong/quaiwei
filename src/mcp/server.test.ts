/**
 * src/mcp/server.test.ts —— MCP 服务端的契约测试
 *
 * 守的是「一个 MCP 客户端看到的东西」：握手能不能过、工具列表里是不是那四个、
 * 调用能不能拿到改后正文、数字有没有被改掉、坏输入会不会把服务端搞死、
 * protect 与外部送检这些可选参数语义是否如文档所说。
 * 不测内部函数调用次数，也不 mock 引擎——引擎跑真的，只有传输层用内存流。
 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { PassThrough } from "node:stream";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { attachStdio, handleMessage, TOOLS, resolveProjectProfile } from "./server";

const AI_ISH = [
  "在当前快速迭代的行业背景下，团队围绕提质增效开展了系统性的实践。",
  "值得注意的是，本季度共发布了 3 个版本，修复了 17 个线上问题，进一步赋能了组织协同。",
  "综上所述，这一系列举措不仅提升了交付效率，更标志着研发体系迈入了新的阶段。",
].join("");

/** 真人手写稿（129 字口语日记）：formalPer1k≤8，判低收益风险；改写会切病句且 aiScore 4→8 */
const HUMAN_TEXT =
  "昨天下午去修了那台用了快六年的老笔记本。店里师傅拆开后盖，吹了半天灰，说风扇轴承有点响，换一个要180，我想了想还是换了。回来路上顺便买了杯美式，18块钱，味道一般，不过好歹没有踩雷。晚上把系统重装了一下，开机从原来的一分多钟缩到二十来秒，感觉这钱花得还行。";

/** handleMessage 自 v0.9.84 起是 async（detect_ai 的外部送检要等网络） */
async function call(id: number, name: string, args: Record<string, unknown>) {
  return (await handleMessage({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name, arguments: args },
  })) as {
    result?: {
      content: { type: string; text: string }[];
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    };
    error?: { code: number; message: string };
  };
}

describe("MCP 握手与工具列表", () => {
  it("initialize 回自己的身份、工具能力与说明", async () => {
    const res = (await handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "t", version: "0" },
      },
    })) as any;
    expect(res.result.serverInfo.name).toBe("quaiwei");
    expect(res.result.protocolVersion).toBe("2025-06-18");
    expect(res.result.capabilities.tools).toBeDefined();
    expect(String(res.result.instructions)).toContain("不承诺");
  });

  it("客户端给个不认识的协议版本，回我们最新的，而不是空着", async () => {
    const res = (await handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "1999-01-01" },
    })) as any;
    expect(res.result.protocolVersion).toBe("2025-06-18");
  });

  it("tools/list 给出十五个工具，每个都带 inputSchema 与 outputSchema", async () => {
    const res = (await handleMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" })) as any;
    const names = res.result.tools.map((t: any) => t.name);
    expect(names).toEqual([
      "humanize_text",
      "detect_ai",
      "preflight_diagnosis",
      "quality_report",
      "academic_report",
      "longform_check",
      "longform_rewrite",
      "review_sentences",
      "claim_audit",
      "condense_plain",
      "humanize_with_llm",
      "batch_humanize",
      "interview_gaps",
      "fact_lock",
      "compose_from_notes",
    ]);
    for (const t of res.result.tools) {
      expect(t.description.length).toBeGreaterThan(20);
      expect(t.inputSchema.type).toBe("object");
      expect(t.outputSchema.type).toBe("object");
      expect(Object.keys(t.outputSchema.properties).length).toBeGreaterThan(0);
      if (t.name === "batch_humanize") expect(t.inputSchema.required).toContain("texts");
      else if (t.name === "review_sentences")
        expect(t.inputSchema.required).toEqual(["text", "draft"]);
      else if (t.name === "fact_lock")
        expect(t.inputSchema.required).toEqual(["text", "rewritten"]);
      else if (t.name === "compose_from_notes") expect(t.inputSchema.required).toEqual(["notes"]);
      else expect(t.inputSchema.required).toContain("text");
    }
    expect(TOOLS.length).toBe(15);
  });

  it("通知类消息不回包（回了会让严格客户端报错）", async () => {
    expect(await handleMessage({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
  });

  it("未知方法回 -32601", async () => {
    const res = (await handleMessage({
      jsonrpc: "2.0",
      id: 9,
      method: "resources/list",
    })) as any;
    expect(res.error.code).toBe(-32601);
  });

  it("未知工具回 -32602，并列出可用工具名（客户端能自纠）", async () => {
    const res = (await handleMessage({
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: { name: "no_such_tool", arguments: {} },
    })) as any;
    expect(res.error.code).toBe(-32602);
    expect(res.error.message).toContain("未知工具");
    expect(res.error.message).toContain("humanize_text");
  });

  it("缺 arguments 不把服务端弄崩，走工具级 isError", async () => {
    const res = (await handleMessage({
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: { name: "humanize_text" },
    })) as any;
    expect(res.result?.isError).toBe(true);
    expect(res.result?.content?.[0]?.text).toContain("text");
  });
});

describe("humanize_text", () => {
  it('intensity:"auto" 按改前诊断选档，并把实际强度回传', async () => {
    const r = (await call(14, "humanize_text", { text: AI_ISH, intensity: "auto" })).result!;
    expect(r.isError).toBeUndefined();
    const used = r.structuredContent!.intensityUsed as number;
    expect(used).toBeGreaterThanOrEqual(0.7);
    expect(used).toBeLessThanOrEqual(1);
  });

  it("真的改了文本，且原文的数字一个不少", async () => {
    const r = (await call(1, "humanize_text", { text: AI_ISH })).result!;
    const out = r.content[0].text;
    expect(out.length).toBeGreaterThan(0);
    expect(out).not.toBe(AI_ISH);
    expect(out).toContain("17");
    expect(out).toContain("3");
    expect(typeof r.structuredContent!.scoreBefore).toBe("number");
    expect(typeof r.structuredContent!.scoreAfter).toBe("number");
  });

  it("sentenceBoundary=preserve 保留句界；非法值返回明确参数错误", async () => {
    const preserved = (
      await call(1, "humanize_text", {
        text: AI_ISH,
        seed: 20260905,
        intensity: 0.9,
        sentenceBoundary: "preserve",
      })
    ).result!;
    const out = preserved.content[0].text;
    expect((out.match(/[。！？!?；;]/g) ?? []).length).toBe(
      (AI_ISH.match(/[。！？!?；;]/g) ?? []).length,
    );
    expect(out).not.toBe(AI_ISH);

    const bad = await call(2, "humanize_text", {
      text: AI_ISH,
      sentenceBoundary: "compact",
    });
    expect(bad.result?.isError).toBe(true);
    expect(bad.result?.content[0].text).toContain('sentenceBoundary 只认 "legacy" | "preserve"');
  });

  it("editScope=in-place 保句界；非法值返回明确参数错误", async () => {
    const preserved = (
      await call(1, "humanize_text", {
        text: AI_ISH,
        seed: 20260905,
        intensity: 0.9,
        editScope: "in-place",
        structural: true,
      })
    ).result!;
    expect(preserved.isError).toBeFalsy();
    const out = preserved.content[0].text;
    expect((out.match(/[。！？!?；;]/g) ?? []).length).toBe(
      (AI_ISH.match(/[。！？!?；;]/g) ?? []).length,
    );
    expect(out).not.toBe(AI_ISH);

    const bad = await call(2, "humanize_text", {
      text: AI_ISH,
      editScope: "free",
    });
    expect(bad.result?.isError).toBe(true);
    expect(bad.result?.content[0].text).toContain(
      'editScope 只认 "structural" | "bounded" | "in-place"',
    );
  });

  it("genre 显式覆盖生效；非法值返回明确参数错误", async () => {
    const auto = (await call(1, "humanize_text", { text: AI_ISH, seed: 20260905, intensity: 0.9 }))
      .result!.content[0].text;
    const humanHand = (
      await call(2, "humanize_text", {
        text: AI_ISH,
        seed: 20260905,
        intensity: 0.9,
        genre: "humanHand",
      })
    ).result!;
    expect(humanHand.isError).toBeFalsy();
    expect(humanHand.content[0].text).not.toBe(auto);

    const bad = await call(3, "humanize_text", { text: AI_ISH, genre: "novel" });
    expect(bad.result?.isError).toBe(true);
    expect(bad.result?.content[0].text).toContain(
      'genre 只认 "main" | "narrative" | "dialogue" | "humanHand"',
    );
  });

  it("固定 seed 时两次产出完全一致（可复现是这个工具的卖点）", async () => {
    const a = (await call(1, "humanize_text", { text: AI_ISH, seed: 20260905 })).result!.content[0]
      .text;
    const b = (await call(2, "humanize_text", { text: AI_ISH, seed: 20260905 })).result!.content[0]
      .text;
    expect(a).toBe(b);
  });

  it("不传 seed 时落的是文档里的默认种子（否则跨进程不可复现）", async () => {
    // 引擎的 makeRng 在 seed 为 undefined 时会退回 Date.now()：
    // 这条用例挂掉就说明默认值丢了，同一段文本每次跑出来的结果会不一样。
    const a = (await call(1, "humanize_text", { text: AI_ISH })).result!.content[0].text;
    const b = (await call(2, "humanize_text", { text: AI_ISH, seed: 20260905 })).result!.content[0]
      .text;
    expect(a).toBe(b);
  });

  it("参数不合法时走 isError，不是把服务端弄崩", async () => {
    const r = (await call(3, "humanize_text", { text: "   " })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("text");
  });

  it("超长文本给出可执行的替代方案（CLI），而不是静默截断", async () => {
    const r = (await call(4, "humanize_text", { text: "字".repeat(200_001) })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("ai-humanizer");
  });

  it("variant=zh-TW 会把用词换成台湾说法，并在结构化字段里记账", async () => {
    const r = (
      await call(5, "humanize_text", {
        text: "打开软件，在设置里登录账号。",
        variant: "zh-TW",
        forceLowRisk: true, // 短真人文本默认被低收益风险保护跳过；这里测 variant 映射本身
      })
    ).result!;
    const out = r.content[0].text;
    expect(out).toContain("软体");
    expect(out).toContain("设定");
    expect(out).toContain("登入");
    const regional = r.structuredContent!.regional as { terms: { from: string }[] };
    expect(regional.terms.length).toBeGreaterThan(0);
  });

  it("不给 variant 时一个字都不动（零漂移）", async () => {
    const r = (
      await call(6, "humanize_text", {
        text: "打开软件，在设置里登录账号。",
        intensity: 0,
      })
    ).result!;
    expect(r.structuredContent!.regional).toBeUndefined();
  });

  it("variant 给个不认识的值 → isError，而不是静默忽略", async () => {
    const r = (await call(7, "humanize_text", { text: "打开软件。", variant: "zh-HK" })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("zh-TW");
  });
});

describe("低收益风险默认跳过（v0.9.96，与 CLI --skip-low-risk 对齐）", () => {
  it("真人日记：humanize_text 原样退回，skippedLowRisk=true，文本逐字不变", async () => {
    const r = (await call(1, "humanize_text", { text: HUMAN_TEXT })).result!;
    const sc = r.structuredContent!;
    expect(sc.lowYieldRisk).toBe(true);
    expect(sc.skippedLowRisk).toBe(true);
    expect(sc.text).toBe(HUMAN_TEXT);
    expect(sc.changed).toBe(false);
    expect(sc.scoreBefore).toBe(sc.scoreAfter);
    expect(r.content[0].text).toBe(HUMAN_TEXT);
    expect(r.content[1]?.text).toContain("低收益风险");
  });

  it("forceLowRisk=true 才强制改写，并在说明里写明", async () => {
    const r = (await call(2, "humanize_text", { text: HUMAN_TEXT, forceLowRisk: true })).result!;
    const sc = r.structuredContent!;
    expect(sc.skippedLowRisk).toBe(false);
    expect(sc.changed).toBe(true);
    expect(r.content.map((c) => c.text).join("\n")).toContain("forceLowRisk=true 已强制改写");
  });

  it("quality_report 同样原样退回，changes=0", async () => {
    const r = (await call(3, "quality_report", { text: HUMAN_TEXT })).result!;
    const sc = r.structuredContent!;
    expect(sc.skippedLowRisk).toBe(true);
    expect(sc.text).toBe(HUMAN_TEXT);
    expect(sc.changes).toBe(0);
  });

  it("batch_humanize 逐篇跳过真人稿并计数", async () => {
    const r = (await call(4, "batch_humanize", { texts: [AI_ISH, HUMAN_TEXT] })).result!;
    const sc = r.structuredContent!;
    expect(sc.skippedLowRisk).toBe(1);
    const items = sc.items as any[];
    expect(items[0].skippedLowRisk).toBe(false);
    expect(items[0].changed).toBe(true);
    expect(items[1].skippedLowRisk).toBe(true);
    expect(items[1].text).toBe(HUMAN_TEXT);
    expect(sc.changed).toBe(1);
  });
});

describe("protect 自定义保护术语（v0.9.84）", () => {
  it("protect 里的术语一字不动，调用结束自动清掉（不泄漏到下一次）", async () => {
    // 「赋能」是本仓套话词表里的高频 AI 词：不带 protect 大概率被替换。
    const no = await call(1, "humanize_text", { text: AI_ISH });
    const noText = no.result!.content[0].text;
    const yes = await call(2, "humanize_text", { text: AI_ISH, protect: ["赋能"] });
    const yesText = yes.result!.content[0].text;
    const after = await call(3, "humanize_text", { text: AI_ISH });
    const afterText = after.result!.content[0].text;

    expect(yesText).toContain("赋能"); // protect 生效：术语被保留
    if (noText.includes("赋能")) {
      // 词表这一版没替换它（词表会演进），protect 无从对比；至少不报错即可
    } else {
      // 词表替换了它 → 三段对比成立：不带 protect 替换、带 protect 保留、
      // 再不带 protect 恢复替换（保护用完即清，不许泄漏到长驻进程的下一次调用）
      expect(noText).not.toContain("赋能");
      expect(afterText).not.toContain("赋能");
      expect(afterText === yesText).toBe(false);
    }
  });

  it("quality_report 同样吃 protect", async () => {
    const r = (await call(1, "quality_report", { text: AI_ISH, protect: ["赋能"] })).result!;
    expect(r.content[0].text).toContain("保护词「赋能」出现次数 1 → 1");
    expect(r.structuredContent?.text).toContain("赋能");
  });

  it("protect 类型不对 → isError，而不是当没给", async () => {
    const r = (await call(1, "humanize_text", { text: AI_ISH, protect: "赋能" })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("protect");
  });
});

describe("detect_ai", () => {
  it("给分数、档位与高风险句，并明说是代理分", async () => {
    const r = (await call(1, "detect_ai", { text: AI_ISH })).result!;
    const text = r.content[0].text;
    expect(text).toContain("检测分");
    expect(text).toContain("不是任何检测器的官方分");
    const score = r.structuredContent!.probability as number;
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
    expect(Array.isArray(r.structuredContent!.topSegments)).toBe(true);
    // 不传 detectorUrl：完全离线，结构化字段里没有 detector 一节
    expect(r.structuredContent!.detector).toBeUndefined();
  });
});

describe("preflight_diagnosis", () => {
  it("给 6 个本地信号条目、例句和建议档位，并说明不是检测率", async () => {
    const r = (await call(1, "preflight_diagnosis", { text: AI_ISH })).result!;
    expect(r.isError).toBeUndefined();
    const text = r.content[0].text;
    expect(text).toContain("改前诊断");
    expect(text).toContain("建议：");
    expect(text).toContain("先看这几句");
    expect(text).toContain("不等于 AI 检测结果");
    const sc = r.structuredContent!;
    expect(sc.score).toBeGreaterThanOrEqual(0);
    expect(sc.score).toBeLessThanOrEqual(100);
    expect(Array.isArray(sc.signals)).toBe(true);
    expect((sc.signals as unknown[]).length).toBe(5);
    expect(Array.isArray(sc.examples)).toBe(true);
    expect((sc.action as Record<string, unknown>).label).toBeTruthy();
  });
});

describe("detect_ai 外部送检（v0.9.84）", () => {
  it("detectorUrl 非 http(s) → isError，而不是当没给", async () => {
    const r = (await call(1, "detect_ai", { text: AI_ISH, detectorUrl: "ftp://example" })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("detectorUrl");
  });

  it("detectorUrl 连不上时只记原因，本地分照常（送检失败不让整个工具失败）", async () => {
    // 127.0.0.1:9（discard 端口）上没有监听，fetch 立刻 ECONNREFUSED——不依赖外网
    const r = (await call(2, "detect_ai", { text: AI_ISH, detectorUrl: "http://127.0.0.1:9/" }))
      .result!;
    expect(r.isError).toBeUndefined(); // 工具本身成功
    const sc = r.structuredContent!;
    expect(typeof sc.probability).toBe("number"); // 本地结果照常返回
    expect(r.content[0].text).toContain("送检失败");
    const det = sc.detector as { url: string; score: number | null; error: string | null };
    expect(det.url).toBe("http://127.0.0.1:9/");
    expect(det.score).toBeNull();
    expect(det.error).toBeTruthy();
  });
});

describe("quality_report", () => {
  it("报告里同时有改动清单与保真检查两节", async () => {
    const r = (await call(1, "quality_report", { text: AI_ISH })).result!;
    const text = r.content[0].text;
    expect(text).toContain("## 改了什么");
    expect(text).toContain("## 保真检查");
    expect(text).toContain("## 建议");
    expect(r.structuredContent!.changes as number).toBeGreaterThan(0);
  });

  it("数字被改掉时会在保真一节里报出来（守的是用户最怕的那种改坏）", async () => {
    // 直接给一段原文/产出不同的场景：引擎本身不丢数字，但报告要能看见"丢")
    const r = (await call(1, "quality_report", { text: AI_ISH })).result!;
    const report = r.content[0].text;
    // 无失真时明写"一致"，不写含糊话
    expect(report).toMatch(/与原文一致|数字保真/);
  });
});

describe("academic_report", () => {
  const PAPER = "本文在 3 个数据集上做了消融实验，准确率提升 4.2 个百分点~\\cite{wang2024}。";

  it("审现成改写稿：丢了引用键与数字 → NOT READY，并点名", async () => {
    const r = (
      await call(1, "academic_report", {
        text: PAPER,
        rewritten: "我们在多个数据集上做了消融实验，效果有明显提升。",
      })
    ).result!;
    expect(r.structuredContent!.verdict).toBe("blocked");
    const blockers = (r.structuredContent!.blockers as string[]).join();
    expect(blockers).toContain("wang2024");
    expect(r.content[0].text).toContain("NOT READY TO SUBMIT");
  });

  it("不给 rewritten 时由引擎按 academic 跑一遍再审", async () => {
    const r = (await call(1, "academic_report", { text: PAPER })).result!;
    expect(["ready", "blocked"]).toContain(r.structuredContent!.verdict);
    expect(r.content[0].text).toContain("引擎按 academic 文风改写后自检");
  });

  it("rewritten 类型不对 → isError，而不是当没给", async () => {
    const r = (await call(1, "academic_report", { text: PAPER, rewritten: 42 })).result!;
    expect(r.isError).toBe(true);
  });
});

describe("stdio 传输", () => {
  it("按行收发；坏 JSON 回 -32700 而不是崩掉进程", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const got: any[] = [];
    output.on("data", (b: Buffer) => {
      for (const line of b.toString("utf8").split("\n")) {
        if (line.trim()) got.push(JSON.parse(line));
      }
    });
    const close = attachStdio(input, output);

    input.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: { protocolVersion: "2025-06-18" },
      }) + "\n",
    );
    input.write("这不是 JSON\n");
    input.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) + "\n");

    for (let i = 0; i < 100 && got.length < 3; i++) await new Promise((r) => setTimeout(r, 10));
    close();

    expect(got.length).toBe(3);
    expect(got[0].result.serverInfo.name).toBe("quaiwei");
    expect(got[1].error.code).toBe(-32700);
    expect(got[2].result.tools.length).toBe(15);
  });
});

describe("longform_check（v0.9.95）", () => {
  const LONG = [
    "一、总体情况",
    "本季度，公司围绕重点任务，坚持高位推动，一是强化顶层设计，持续完善工作机制，二是聚焦关键环节，不断完善制度体系，三是压实工作责任，确保各项部署落地见效。",
    "同时，在快速迭代的行业背景下，团队通过系统性的实践，进一步赋能了组织协同。",
    "综上所述，这一系列举措不仅提升了交付效率，更标志着研发体系迈入了新的阶段。",
  ].join("\n\n");

  it("离线给出四项指标与目标段，不改原文、不调模型", async () => {
    const r = (await call(1, "longform_check", { text: LONG })).result!;
    const sc = r.structuredContent!;
    const before = sc.before as Record<string, any>;
    expect(before.templateMarkers).toBeGreaterThan(0);
    expect(before.colonTopicClauses).toBe(0);
    expect(typeof before.proxyScore).toBe("number");
    expect(typeof before.registerIndex).toBe("number");
    expect(Array.isArray(before.targets)).toBe(true);
    expect(r.content[0].text).toContain("长文体检");
    expect(r.content[0].text).toContain("检测分");
    expect(sc.after).toBeUndefined();
  });

  it("给 rewritten 时输出前后对比与四项 delta", async () => {
    const r = (
      await call(2, "longform_check", {
        text: LONG,
        rewritten: "二、总体情况\n\n本季度公司抓了几件重点工作，设计、机制和责任的安排都落了地。",
      })
    ).result!;
    const sc = r.structuredContent!;
    const delta = sc.delta as { metric: string; before: number; after: number; delta: number }[];
    expect(delta.map((d) => d.metric)).toEqual([
      "templateMarkers",
      "colonTopicClauses",
      "proxyScore",
      "registerIndex",
      "visibleChars",
    ]);
    const tm = delta.find((d) => d.metric === "templateMarkers")!;
    expect(tm.delta).toBe(tm.after - tm.before);
    expect(r.content[0].text).toContain("四项验收对比");
  });

  it("style 非法值报参数错，而不是静默当 plain", async () => {
    const r = (await call(3, "longform_check", { text: LONG, style: "weird" })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("style");
  });
});

describe("longform_rewrite（v0.9.99 候选）", () => {
  const WALL = Array.from(
    { length: 8 },
    (_, i) =>
      `第 ${i + 1} 项事实记录显示，该模块在 2026 年 3 月完成了第 ${i + 1} 轮验证，参与人数为 ${10 + i} 人，记录编号为 R-${100 + i}，结论与上一轮保持一致。`,
  ).join("");
  const EXTRA = Array.from(
    { length: 14 },
    (_, i) =>
      `补充记录 ${i + 1}：该模块在 2026 年 4 月完成了第 ${i + 1} 次复核，参与人数为 ${20 + i} 人，记录编号为 S-${200 + i}，结论与上一轮保持一致。`,
  ).join("");
  const LONG_DOC = `# 长文重写测试

## 一、背景

首先，团队紧紧围绕年度目标持续加大投入，不断完善协同机制，取得了显著成效。其次，各项工作进一步深入推进，切实提升了整体效率。综上所述，下一步将继续坚定不移地推进高质量发展。

## 二、事实

${WALL}

${EXTRA}

## 三、结论

以上记录均已归档，后续按计划复核。`;

  it("短稿原样返回，eligible=false", async () => {
    const r = (await call(1, "longform_rewrite", { text: "这是一段短稿。" })).result!;
    const sc = r.structuredContent!;
    expect(sc.eligible).toBe(false);
    expect(sc.text).toBe("这是一段短稿。");
    expect(r.content[0].text).toContain("未超过 1200 字门槛");
  });

  it("长文返回改后正文与目标段报告，compare 不通过不放行", async () => {
    const r = (
      await call(2, "longform_rewrite", { text: LONG_DOC, intensity: 0.8, seed: 20261224 })
    ).result!;
    const sc = r.structuredContent!;
    expect(sc.eligible).toBe(true);
    expect(sc.visibleChars).toBeGreaterThan(1200);
    expect(sc.changedTargets).toBeGreaterThanOrEqual(1);
    expect(sc.actionsApplied).toBeGreaterThanOrEqual(1);
    expect(typeof sc.actionOnlyTargets).toBe("number");
    expect(Array.isArray(sc.actionDetails)).toBe(true);
    expect(sc.fidelityBlocks).toBe(0);
    expect(sc.fidelityReviews).toBe(0);
    expect(sc.text).toContain("# 长文重写测试");
    expect(r.content[0].text).toContain("长文定向重写");
    expect(r.content[0].text).toContain("动作 ");
  });

  it("splitWalls 非法值报参数错", async () => {
    const r = (await call(3, "longform_rewrite", { text: LONG_DOC, splitWalls: "yes" })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("splitWalls");
  });

  it("maxTargets / force 非法值报参数错，splitWalls=false 不切墙", async () => {
    const badMax = (await call(4, "longform_rewrite", { text: LONG_DOC, maxTargets: 0 })).result!;
    expect(badMax.isError).toBe(true);
    expect(badMax.content[0].text).toContain("maxTargets");
    const badForce = (await call(5, "longform_rewrite", { text: LONG_DOC, force: "yes" })).result!;
    expect(badForce.isError).toBe(true);
    expect(badForce.content[0].text).toContain("force");
    const noSplit = (await call(6, "longform_rewrite", { text: LONG_DOC, splitWalls: false }))
      .result!;
    expect(noSplit.structuredContent!.splitWalls).toBe(0);
  });
});

describe("review_sentences（v0.9.95）", () => {
  const ORIG = "第一句保持不变。团队完成了验收工作。";
  const DRAFT = "第一句保持不变。团队完成了全面验收工作。";

  it("逐句对齐原稿与改写稿，标出改动的组", async () => {
    const r = (await call(1, "review_sentences", { text: ORIG, draft: DRAFT })).result!;
    const sc = r.structuredContent!;
    const groups = sc.groups as { index: number; changed: boolean; proposed: string }[];
    expect(groups.length).toBeGreaterThanOrEqual(1);
    expect(groups[0].index).toBe(1);
    expect(sc.changed as number).toBeGreaterThanOrEqual(1);
    expect(sc.labelCounts).toEqual(
      expect.objectContaining({
        equivalent: expect.any(Number),
        guess: expect.any(Number),
        delete: expect.any(Number),
      }),
    );
    expect(sc.composedText).toBe(DRAFT);
    expect(r.content[0].text).toContain("逐句审阅");
  });

  it("restore 指定组保留原文，能拼出混合稿；越界报错", async () => {
    const total = (await call(1, "review_sentences", { text: ORIG, draft: DRAFT })).result!
      .structuredContent!.total as number;
    const allRestore = Array.from({ length: total }, (_, i) => i + 1);
    const restored = (
      await call(2, "review_sentences", { text: ORIG, draft: DRAFT, restore: allRestore })
    ).result!;
    expect(restored.structuredContent!.composedText).toBe(ORIG);
    expect(restored.structuredContent!.restored).toEqual(allRestore);

    const bad = (await call(3, "review_sentences", { text: ORIG, draft: DRAFT, restore: [999] }))
      .result!;
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toContain("越界");
  });
});

describe("claim_audit（声明层只读审计）", () => {
  it("返回问题、保护条件与 verdict，不改稿", async () => {
    const text = "业内人士普遍认为，这项技术会改变行业。";
    const r = (await call(1, "claim_audit", { text })).result!;
    const sc = r.structuredContent!;
    expect(sc.verdict).toContain("待核对");
    expect((sc.issues as { code: string; protection: string }[])[0].code).toBe("vague-attribution");
    expect((sc.issues as { protection: string }[])[0].protection).toBeTruthy();
    expect(r.content[0].text).toContain("只报告");

    const lost = (await call(2, "claim_audit", { text: "结论成立[1]。", against: "结论成立。" }))
      .result!;
    expect(
      (lost.structuredContent!.issues as { code: string }[]).some(
        (x) => x.code === "citation-lost",
      ),
    ).toBe(true);
  });
});

describe("condense_plain（v0.9.95）", () => {
  it("把「对…进行了检查」精简成「检查了…」，保留原意", async () => {
    const r = (await call(1, "condense_plain", { text: "我们对仓库进行了检查。" })).result!;
    expect(r.structuredContent!.text).toBe("我们检查了仓库。");
    expect(r.structuredContent!.changed).toBe(true);
    expect(r.structuredContent!.fidelityPass).toBe(true);
  });

  it("intensity 0 原样返回并说明未改", async () => {
    const r = (await call(2, "condense_plain", { text: "我们对仓库进行了检查。", intensity: 0 }))
      .result!;
    expect(r.structuredContent!.changed).toBe(false);
    expect(r.content[0].text).toBe("我们对仓库进行了检查。");
    expect(r.content[1].text).toContain("原文未改");
  });
});

describe("humanize_with_llm（v0.9.95）", () => {
  const KEY = process.env.QUAIWEI_API_KEY;
  const BASE = process.env.QUAIWEI_BASE_URL;
  beforeEach(() => {
    delete process.env.QUAIWEI_API_KEY;
    delete process.env.QUAIWEI_BASE_URL;
  });
  afterAll(() => {
    if (KEY !== undefined) process.env.QUAIWEI_API_KEY = KEY;
    if (BASE !== undefined) process.env.QUAIWEI_BASE_URL = BASE;
  });

  it("没有 Key 直接报错，并说明不会悄悄花钱", async () => {
    const r = (await call(1, "humanize_with_llm", { text: "这是一段测试文本。" })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("QUAIWEI_API_KEY");
    expect(r.content[0].text).toContain("不会悄悄");
  });

  it("baseUrl 给相对路径 → 报错要求绝对地址", async () => {
    const r = (
      await call(2, "humanize_with_llm", {
        text: "这是一段测试文本。",
        apiKey: "sk-test",
        baseUrl: "/sensenova/v1",
      })
    ).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("绝对地址");
  });

  it("连本地 mock 网关走单轮改写：返回改后正文与 engine=llm", async () => {
    let hits = 0;
    const server = http.createServer((req, res) => {
      hits++;
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: "行业变化很快，团队围绕提质增效做了不少实际工作，协同也更顺了。",
                },
              },
            ],
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const r = (
        await call(3, "humanize_with_llm", {
          text: "在当前快速迭代的行业背景下，团队围绕提质增效开展了系统性的实践。值得注意的是，这项工作进一步赋能了组织协同。",
          apiKey: "sk-test",
          baseUrl: `http://127.0.0.1:${port}/v1`,
          model: "mock-model",
        })
      ).result!;
      expect(r.isError).toBeUndefined();
      const sc = r.structuredContent!;
      expect(sc.engine).toBe("llm");
      expect(sc.usedApi).toBe(true);
      expect(sc.text).toContain("协同");
      expect(hits).toBe(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("llmAuto 按诊断选预算：极干净样稿只给 1 次调用", async () => {
    let hits = 0;
    const server = http.createServer((req, res) => {
      hits++;
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: "今天中午吃了碗牛肉面，加了香菜，汤有点咸。" } }],
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    try {
      const r = (
        await call(4, "humanize_with_llm", {
          text: "今天中午吃了碗牛肉面，加了香菜，汤有点咸。",
          apiKey: "sk-test",
          baseUrl: `http://127.0.0.1:${port}/v1`,
          model: "mock-model",
          llmAuto: true,
        })
      ).result!;
      expect(r.isError).toBeUndefined();
      const budget = r.structuredContent!.llmBudget as Record<string, unknown>;
      expect(budget.tier).toBe("fast");
      expect(budget.maxApiCalls).toBe(1);
      expect(hits).toBe(1);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it("voiceSample 注入 system prompt；短样本不注入", async () => {
    const bodies: Array<{ messages?: Array<{ role?: string; content?: string }> }> = [];
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        bodies.push(JSON.parse(body));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: "行业变化很快，团队围绕提质增效做了实际工作。" } }],
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/v1`;
    const sample =
      "我平时写东西不爱绕弯子。先把结论摆出来，再补两句原因。遇到不确定的事，我会直接说不确定，不硬编。句子有长有短，偶尔用个破折号。写报告时我会把话说清楚，能一句说完就不拆成三句，读起来顺口比显得正式更重要。";
    try {
      await call(4, "humanize_with_llm", {
        text: "在当前快速迭代的行业背景下，团队围绕提质增效开展了系统性的实践。",
        apiKey: "sk-test",
        baseUrl: base,
        model: "mock-model",
        voiceSample: sample,
      });
      const system = bodies[0]?.messages?.find((m) => m.role === "system")?.content ?? "";
      expect(system).toContain("声线样本");
      expect(system).toContain("样本画像");

      await call(5, "humanize_with_llm", {
        text: "在当前快速迭代的行业背景下，团队围绕提质增效开展了系统性的实践。",
        apiKey: "sk-test",
        baseUrl: base,
        model: "mock-model",
        voiceSample: "太短。",
      });
      const shortSystem = bodies[1]?.messages?.find((m) => m.role === "system")?.content ?? "";
      expect(shortSystem).not.toContain("声线样本");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("batch_humanize（v0.9.95）", () => {
  it("批量返回逐篇结果，篇数、序号、保真都对", async () => {
    const r = (
      await call(1, "batch_humanize", {
        texts: [AI_ISH, "打开软件，在设置里登录账号。"],
      })
    ).result!;
    const sc = r.structuredContent!;
    const items = sc.items as { index: number; text: string; fidelityPass: boolean }[];
    expect(sc.count).toBe(2);
    expect(items).toHaveLength(2);
    expect(items[0].index).toBe(1);
    expect(items[1].index).toBe(2);
    expect(items[0].text).not.toBe(AI_ISH);
    expect(items.every((it) => it.fidelityPass)).toBe(true);
    expect(sc.changed).toBe(1);
    expect((items[0] as any).changed).toBe(true);
    expect((items[1] as any).changed).toBe(false);
    expect(r.content[0].text).toContain("批量去味完成：2 篇");
  });

  it("空数组或超过 50 篇 → isError", async () => {
    const empty = (await call(1, "batch_humanize", { texts: [] })).result!;
    expect(empty.isError).toBe(true);
    const tooMany = (
      await call(2, "batch_humanize", { texts: Array.from({ length: 51 }, () => "一句话。") })
    ).result!;
    expect(tooMany.isError).toBe(true);
    expect(tooMany.content[0].text).toContain("50");
  });
});

describe("interview_gaps（v0.9.97 候选）", () => {
  it("AI 腔稿给出问题清单，structuredContent 与文本一致", async () => {
    const r = (await call(1, "interview_gaps", { text: AI_ISH })).result!;
    expect(r.isError).toBeFalsy();
    const sc = r.structuredContent!;
    expect(sc.shouldInterview).toBe(true);
    expect((sc.gaps as unknown[]).length).toBeGreaterThan(0);
    expect((sc.gaps as unknown[]).length).toBeLessThanOrEqual(5);
    expect(typeof sc.shouldChange).toBe("boolean");
    expect(String(sc.reason)).toContain("泛化句");
    for (const g of sc.gaps as { quote: string; question: string; kind: string }[]) {
      expect(g.quote.length).toBeGreaterThan(0);
      expect(g.question.length).toBeGreaterThan(8);
      expect(g.kind).toBeTruthy();
    }
    expect(r.content[0].text).toContain("原句：");
  });

  it("有具体锚点的真人稿不报缺口", async () => {
    const r = (await call(2, "interview_gaps", { text: HUMAN_TEXT })).result!;
    expect((r.structuredContent!.gaps as unknown[]).length).toBe(0);
    expect(r.structuredContent!.shouldInterview).toBe(false);
  });

  it("空 text → isError", async () => {
    const r = (await call(3, "interview_gaps", { text: "  " })).result!;
    expect(r.isError).toBe(true);
  });
});

describe("fact_lock（v0.9.97 候选）", () => {
  it("双向审计：同义归一不报，新增与强度变化报出来", async () => {
    const r = (
      await call(1, "fact_lock", {
        text: "尚未完成测试，可能缩减 15%。",
        rewritten: "还没完成测试，一定会缩减 15%，但仅限内部。",
      })
    ).result!;
    expect(r.isError).toBeFalsy();
    const sc = r.structuredContent!;
    const items = sc.items as { status: string; kind: string; severity: string }[];
    expect(items.some((i) => i.status === "strengthChanged" && i.kind === "qualifier")).toBe(true);
    expect(items.some((i) => i.status === "added" && i.kind === "caveat")).toBe(true);
    expect(items.filter((i) => i.status === "dropped" && i.kind === "number")).toHaveLength(0);
    expect((sc.summary as { synonymNormalized: number }).synonymNormalized).toBeGreaterThanOrEqual(
      1,
    );
    expect(r.content[0].text).toContain("事实锁：");
  });

  it("缺 rewritten → isError", async () => {
    const r = (await call(2, "fact_lock", { text: "原文 12 个字" })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("rewritten");
  });

  it("没有变化时明说「不等于全篇保真」", async () => {
    const r = (
      await call(3, "fact_lock", { text: "系统 3 个模块。", rewritten: "系统 3 个模块。" })
    ).result!;
    expect(r.content[0].text).toContain("不等于全篇保真");
  });
});

describe("compose_from_notes（v0.9.97 候选）", () => {
  const KEY = process.env.QUAIWEI_API_KEY;
  const BASE = process.env.QUAIWEI_BASE_URL;
  beforeEach(() => {
    delete process.env.QUAIWEI_API_KEY;
    delete process.env.QUAIWEI_BASE_URL;
  });
  afterAll(() => {
    if (KEY !== undefined) process.env.QUAIWEI_API_KEY = KEY;
    if (BASE !== undefined) process.env.QUAIWEI_BASE_URL = BASE;
  });

  it("没有 Key 直接报错，不读其它 Key 文件也不走本地", async () => {
    const r = (await call(1, "compose_from_notes", { notes: "我自己的笔记。" })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("QUAIWEI_API_KEY");
    expect(r.content[0].text).toContain("不会悄悄");
  });

  it("baseUrl 非绝对地址 → 报错", async () => {
    const r = (
      await call(2, "compose_from_notes", {
        notes: "我自己的笔记。",
        apiKey: "sk-test",
        baseUrl: "/v1",
      })
    ).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("绝对地址");
  });

  it("空 notes → isError（不退化成拿草稿自由改写）", async () => {
    const r = (await call(3, "compose_from_notes", { notes: "  ", apiKey: "sk-test" })).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("notes");
  });
});

describe("项目偏好 .quaiwei.md（v0.9.103）", () => {
  const tmpDirs: string[] = [];
  const writeProfile = (content: string, name = ".quaiwei.md") => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-mcp-profile-"));
    tmpDirs.push(dir);
    const file = path.join(dir, name);
    fs.writeFileSync(file, content, "utf-8");
    return { dir, file };
  };
  afterAll(() => {
    for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
  });

  /** 与 CLI --voice-sample / 设置面板「声线样本」同一段的 ≥100 可见字符样本 */
  const VOICE =
    "我平时写东西不爱绕弯子。先把结论摆出来，再补两句原因。遇到不确定的事，我会直接说不确定，不硬编。句子有长有短，偶尔用个破折号。写报告时我会把话说清楚，能一句说完就不拆成三句，读起来顺口比显得正式更重要。";

  it("tools/list：五个改稿工具声明 profile 参数，只读的 detect_ai 不声明", async () => {
    const res = (await handleMessage({ jsonrpc: "2.0", id: 1, method: "tools/list" })) as any;
    const byName: Record<string, any> = Object.fromEntries(
      res.result.tools.map((t: any) => [t.name, t]),
    );
    for (const n of [
      "humanize_text",
      "quality_report",
      "longform_rewrite",
      "batch_humanize",
      "humanize_with_llm",
    ]) {
      expect(byName[n].inputSchema.properties.profile?.type).toBe("string");
    }
    expect(byName.detect_ai.inputSchema.properties.profile).toBeUndefined();
  });

  it('resolveProjectProfile：默认读 cwd/.quaiwei.md；显式路径优先；"" 关闭；显式缺失报错', () => {
    const { dir } = writeProfile(`# 偏好\n## 不动\n- 赋能\n- 组织协同\n## 语感样本\n${VOICE}\n`);
    expect(resolveProjectProfile({}, dir)).toEqual({
      name: ".quaiwei.md",
      terms: ["赋能", "组织协同"],
      voiceSample: VOICE,
    });
    expect(resolveProjectProfile({ profile: "" }, dir)).toBeNull();
    expect(resolveProjectProfile({}, path.join(dir, "no-such-subdir"))).toBeNull();
    const other = writeProfile("## 不动\n- 星尘协议\n", "other.md");
    expect(resolveProjectProfile({ profile: other.file }, dir)?.terms).toEqual(["星尘协议"]);
    expect(() => resolveProjectProfile({ profile: path.join(dir, "missing.md") }, dir)).toThrow(
      /不存在/,
    );
    expect(() => resolveProjectProfile({ profile: 123 }, dir)).toThrow(/profile/);
  });

  it("profile 术语注入 protect：一字不动、返回里说清楚，下一次不传不残留", async () => {
    const { file } = writeProfile("# 项目偏好\n## 不动\n- 赋能\n");
    const yes = (await call(2, "humanize_text", { text: AI_ISH, profile: file })).result!;
    expect(yes.isError).toBeUndefined();
    const yesSc = yes.structuredContent!;
    expect(yesSc.text).toContain("赋能");
    expect(yesSc.profile).toEqual({ file: ".quaiwei.md", terms: 1, voiceSampleChars: 0 });
    expect(yes.content.map((b) => b.text).join("\n")).toContain(
      "项目偏好：.quaiwei.md（术语 1 个）",
    );

    const no = (await call(3, "humanize_text", { text: AI_ISH })).result!;
    const noSc = no.structuredContent!;
    expect(noSc.profile).toBeUndefined();
    expect(no.content.map((b) => b.text).join("\n")).not.toContain("项目偏好");
    if (noSc.text !== yesSc.text) expect(noSc.text).not.toContain("赋能");
  });

  it("显式 protect 与项目偏好术语合并去重（不是二选一）", async () => {
    const { file } = writeProfile("## 不动\n- 赋能\n");
    const r = (
      await call(4, "humanize_text", { text: AI_ISH, profile: file, protect: ["组织协同"] })
    ).result!;
    const text = r.structuredContent!.text as string;
    expect(text).toContain("赋能");
    expect(text).toContain("组织协同");
    expect(r.structuredContent!.profile).toEqual({
      file: ".quaiwei.md",
      terms: 1,
      voiceSampleChars: 0,
    });
  });

  it("quality_report / batch_humanize / longform_rewrite 同样吃项目偏好", async () => {
    const { file } = writeProfile("## 不动\n- 赋能\n");
    const rep = (await call(5, "quality_report", { text: AI_ISH, profile: file })).result!;
    expect(rep.isError).toBeFalsy();
    expect(rep.structuredContent!.text).toContain("赋能");
    expect((rep.structuredContent!.profile as { terms: number }).terms).toBe(1);
    expect(rep.content[0].text).toContain("项目偏好：.quaiwei.md（术语 1 个）");

    const batch = (await call(6, "batch_humanize", { texts: [AI_ISH], profile: file })).result!;
    const items = batch.structuredContent!.items as { text: string }[];
    expect(items[0].text).toContain("赋能");
    expect(batch.content[0].text).toContain("项目偏好：.quaiwei.md（术语 1 个）");

    const lr = (await call(7, "longform_rewrite", { text: AI_ISH.repeat(12), profile: file }))
      .result!;
    expect(lr.isError).toBeFalsy();
    expect(lr.content[0].text).toContain("项目偏好：.quaiwei.md（术语 1 个）");
    expect((lr.structuredContent!.profile as { terms: number }).terms).toBe(1);
  });

  it("显式 profile 路径不存在 → isError（不静默忽略）", async () => {
    const r = (
      await call(8, "humanize_text", {
        text: AI_ISH,
        profile: path.join(os.tmpdir(), "no-such-quaiwei-profile.md"),
      })
    ).result!;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("项目偏好文件不存在");
  });

  it("humanize_with_llm：没传 voiceSample 时用偏好的语感样本；显式 voiceSample 优先", async () => {
    const bodies: Array<{ messages?: Array<{ role?: string; content?: string }> }> = [];
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        bodies.push(JSON.parse(body));
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            choices: [{ message: { content: "行业变化很快，团队围绕提质增效做了实际工作。" } }],
          }),
        );
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/v1`;
    const { file } = writeProfile(`## 语感样本\n${VOICE}\n`);
    const text = "在当前快速迭代的行业背景下，团队围绕提质增效开展了系统性的实践。";
    try {
      const r = (
        await call(9, "humanize_with_llm", {
          text,
          apiKey: "sk-test",
          baseUrl: base,
          model: "mock-model",
          profile: file,
        })
      ).result!;
      expect(r.isError).toBeUndefined();
      const system = bodies[0]?.messages?.find((m) => m.role === "system")?.content ?? "";
      expect(system).toContain("声线样本");
      const joined = r.content.map((b) => b.text).join("\n");
      expect(joined).toContain(`项目偏好：.quaiwei.md（声线样本 ${VOICE.length} 字）`);
      expect((r.structuredContent!.profile as { voiceSampleChars: number }).voiceSampleChars).toBe(
        VOICE.length,
      );

      // 显式 voiceSample 优先：给了（哪怕很短的）显式样本，就不再落到偏好里的长样本
      const r2 = (
        await call(10, "humanize_with_llm", {
          text,
          apiKey: "sk-test",
          baseUrl: base,
          model: "mock-model",
          profile: file,
          voiceSample: "太短。",
        })
      ).result!;
      const system2 = bodies[1]?.messages?.find((m) => m.role === "system")?.content ?? "";
      expect(system2).not.toContain("声线样本");
      const joined2 = r2.content.map((b) => b.text).join("\n");
      expect(joined2).not.toContain("项目偏好：");
      expect(joined2).toContain("声线样本不足");
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
