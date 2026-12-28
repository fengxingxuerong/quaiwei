import { describe, it, expect, vi, afterEach } from "vitest";
import {
  humanizeViaApi,
  humanizeViaApiDeep,
  humanizeViaApiWithContest,
  FabricationVetoError,
  buildSystemPrompt,
  emptyContentError,
  prepareAutoPins,
  restoreAutoPins,
  pickBestContest,
} from "./llm-humanize.ts";
import { DEFAULT_API } from "./llm-config.ts";
import { AMD_ENDPOINT, AMD_MODEL, AMD_QWEN_MODEL } from "./providers.ts";
import { buildRevisionPrompt } from "./llm-prompts.ts";
import { pinDirectiveBlock } from "./llm-humanize.ts";
import { runHumanize } from "./llm";
describe("书面稿提示", () => {
  it.each(["plain", "academic"] as const)(
    "书面体 %s 不混入随手写、强制口语或删标题要求",
    (style) => {
      const p = buildSystemPrompt({ ...DEFAULT_API, style }, 0.6, "关于延长开放时间的通知");
      expect(p).not.toMatch(/真人随手写|书面词全部换成口语|不要任何解释、标题|对照范例/);
      expect(p).toContain("标题");
      expect(p).toContain("计划");
      expect(p).toContain("引号内的内容必须逐字保留");
      expect(p).toContain("中文数字与量纲必须按原文保留");
      if (style === "academic") expect(p).toContain("统计学");
    },
  );
  it("书面修订带回原文核对事实，跳过强制碎句和口头禅", () => {
    const text = buildRevisionPrompt(
      "下周开放。",
      32,
      10,
      ["遗漏必要条件", "结构工整", "句长平均", "刻意口语"],
      "确认排班后才开放。",
    );
    expect(text).toContain("确认排班后才开放");
    expect(text).toContain("删除新增内容");
    expect(text).toContain("按论点");
    expect(text).toContain("共用主语");
    expect(text).toContain("模板式过渡");
    expect(text).not.toContain("多来几个三五字短句");
    expect(buildRevisionPrompt("已更新。", 30, 10, [], "已调整。")).toContain("检查有无赘述");
  });
  it("长文块拿到改组提示，轻度、短稿和口语保持原策略", () => {
    const prompt = (
      intensity: number,
      chunk: boolean,
      style: "plain" | "academic" | "casual" = "plain",
    ) => buildSystemPrompt({ ...DEFAULT_API, style }, intensity, "这是较短的最后一块。", chunk);
    expect(prompt(0.6, true)).toContain("长文分块");
    expect(prompt(0.8, true, "academic")).toContain("长文分块");
    expect(prompt(0.3, true)).not.toContain("长文分块");
    expect(prompt(0.6, false)).not.toContain("长文分块");
    expect(prompt(0.6, true, "casual")).not.toContain("长文分块");
  });
  it("常规书面短稿要求实质编辑，同时允许保留简练原句", () => {
    const input = "这是测试材料。".repeat(21);
    const prompt = buildSystemPrompt(DEFAULT_API, 0.6, input);
    expect(prompt).toContain("实质编辑");
    expect(prompt).toContain("保留作者自称");
    expect(buildSystemPrompt(DEFAULT_API, 0.3, input)).not.toContain("实质编辑");
    expect(buildSystemPrompt(DEFAULT_API, 0.6, input, true)).not.toContain("实质编辑");
  });
  it("重度书面改写保留条目和论证顺序", () => {
    const p = buildSystemPrompt({ ...DEFAULT_API, style: "academic" }, 0.9);
    expect(p).toContain("保留论证顺序和分条结构");
    expect(p).not.toContain("结构打散越彻底越好");
  });
  it("去模板化硬规则：书面短中篇与长文分块都注入；轻度、超短独立稿、口语不注入", () => {
    const input = "这是测试材料。".repeat(30);
    expect(buildSystemPrompt(DEFAULT_API, 0.6, input)).toContain("去模板化硬规则");
    expect(buildSystemPrompt({ ...DEFAULT_API, style: "academic" }, 0.6, input)).toContain(
      "去模板化硬规则",
    );
    // 2026-12-17：长文分块注入专用「长文去模板改写规则」，不再与短稿规则混用
    const chunkPrompt = buildSystemPrompt(DEFAULT_API, 0.6, input, true);
    expect(chunkPrompt).toContain("长文分块");
    expect(chunkPrompt).toContain("长文去模板改写规则");
    expect(chunkPrompt).toContain("写在段落里的「一是…二是…」一律按行文排比处理");
    expect(chunkPrompt).not.toContain("【去模板化硬规则");
    // 长文分块不受 150 字下限约束：短块也要注入
    expect(buildSystemPrompt(DEFAULT_API, 0.6, "这是长文里的短块。", true)).toContain(
      "长文去模板改写规则",
    );
    expect(buildSystemPrompt(DEFAULT_API, 0.3, input)).not.toContain("去模板化硬规则");
    expect(buildSystemPrompt({ ...DEFAULT_API, style: "casual" }, 0.6, input)).not.toContain(
      "去模板化硬规则",
    );
    expect(buildSystemPrompt({ ...DEFAULT_API, style: "casual" }, 0.6, input, true)).not.toContain(
      "去模板化硬规则",
    );
    expect(buildSystemPrompt(DEFAULT_API, 0.6, "太短。")).not.toContain("去模板化硬规则");
    expect(buildSystemPrompt(DEFAULT_API, 0.6, "这是测试材料。".repeat(21))).not.toContain(
      "去模板化硬规则",
    );
  });
  it("口语模式仍保留原有示例", () => {
    expect(buildSystemPrompt({ ...DEFAULT_API, style: "casual" }, 0.6, "每周开放。")).toContain(
      "对照范例",
    );
  });
  it("政策固定语具体化规则按体裁注入：平实公文启用，学术/学术签名/口语不启用", () => {
    const official =
      "关于城东区公共文化服务体系建设情况的调研报告\n\n" +
      "城东区推动公共文化服务高质量发展，持续完善服务网络。".repeat(12);
    expect(buildSystemPrompt(DEFAULT_API, 0.6, official)).toContain("政策固定语具体化");
    expect(buildSystemPrompt(DEFAULT_API, 0.6, official, true)).toContain("政策固定语具体化");
    expect(buildSystemPrompt({ ...DEFAULT_API, style: "academic" }, 0.6, official)).not.toContain(
      "政策固定语具体化",
    );
    const academic = "本文提出了一种评估方法，实验结果表明该方法有效，数据集来自公开样本。".repeat(
      5,
    );
    expect(buildSystemPrompt(DEFAULT_API, 0.6, academic)).not.toContain("政策固定语具体化");
    expect(buildSystemPrompt({ ...DEFAULT_API, style: "casual" }, 0.6, official)).not.toContain(
      "政策固定语具体化",
    );
  });
  it("长文高强度实验开关：仅长文 + 强度≥0.75 + 可见字>1600 + aggressiveLongRewrite 时注入", () => {
    const longInput = "字".repeat(1601);
    const cfg = { ...DEFAULT_API, aggressiveLongRewrite: true };
    expect(buildSystemPrompt(cfg, 0.8, longInput, true)).toContain("高强度句式重组");
    expect(buildSystemPrompt(cfg, 0.8, "字".repeat(1600), true)).not.toContain("高强度句式重组");
    expect(buildSystemPrompt(cfg, 0.6, longInput, true)).not.toContain("高强度句式重组");
    expect(
      buildSystemPrompt({ ...DEFAULT_API, aggressiveLongRewrite: false }, 0.8, longInput, true),
    ).not.toContain("高强度句式重组");
    expect(buildSystemPrompt(cfg, 0.8, longInput, false)).not.toContain("高强度句式重组");
  });
});
/** 构造 OpenAI 兼容 200 响应 */
function okJson(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 改写稿假人：需通过 localHardGate（指纹/忠实度/连贯性），且不能像原文 */
const GOOD_REWRITE =
  "时间往前倒几年，这类工具还没几个人用，现在情况已经完全不一样了，值得慢慢琢磨。";

/** 按系统提示词角色返回：质检员→PASS，检测员→痕迹+分数 */
function rolePlayFetch(): { fetch: ReturnType<typeof vi.fn>; count: () => number } {
  let n = 0;
  const f = vi.fn(async (_url: string, init?: { body?: string }) => {
    n++;
    const body = JSON.parse(init?.body ?? "{}") as {
      messages: { role: string; content: string }[];
    };
    const sys = body.messages?.[0]?.content ?? "";
    if (sys.includes("质检员")) {
      // 质检通道：PASS 放行
      return okJson({ choices: [{ message: { content: "PASS" } }] });
    }
    if (sys.includes("改写专家")) {
      // 改写通道：返回能过本地硬门槛的正文（须先于评判判定——
      // SYSTEM_PROMPT 正文中提及"本地"，按包含词判定会误入语义层分支）
      return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
    }
    // 评判/语义层检测员通道：痕迹清单 + 末行独立 0-100 整数
    return okJson({
      choices: [{ message: { content: "句长过于均匀\n35" } }],
    });
  });
  return { fetch: f, count: () => n };
}

describe("LLM 空输出防护", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };

  it("单轮：空内容先走 token 翻倍降级，仍空才拒绝并提示回退", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        return okJson({ choices: [{ message: { content: "" } }] });
      }),
    );
    await expect(humanizeViaApi("值得注意的是，人工智能很重要。", cfg)).rejects.toThrow(/空内容/);
    // v0.9.90：单轮从裸调一次改为降级重试（默认 + token 翻倍 = 2 次），与深度路径同款
    expect(calls).toBe(2);
  });

  // v0.9.92：思考型模型把 max_tokens 全烧在 reasoning 上时，正文恒空。
  // 实测 discovery deepseek-v4.1-flash-1017：512 tokens → reasoning 786 字 / 0 正文，
  // 4096 tokens → reasoning 4096 tokens / 仍是 0 正文。翻倍预算只会让思考更长，
  // 白等一轮（单请求 4.1s → 29.9s），所以识别出来后直接跳过翻倍档。
  it("单轮：正文空但 reasoning 非空 → 判为思考吃满，跳过翻倍档（只调 1 次）", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        return okJson({
          choices: [{ message: { content: "", reasoning_content: "先分析原文的机器味特征……" } }],
        });
      }),
    );
    const p = humanizeViaApi("值得注意的是，人工智能很重要。", cfg);
    await expect(p).rejects.toThrow(/思考占满 token 预算/);
    // 只发 1 个请求：翻倍档被跳过，不再白等一轮
    expect(calls).toBe(1);
  });

  it("正文空 + reasoning 非空 + 配了 altModel → 仍试 altModel（换模型才有救）", async () => {
    const models: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { model: string };
        models.push(body.model);
        if (body.model === "alt-model") {
          return okJson({
            choices: [
              {
                message: { content: "改写后的文本，字数足够过本地硬门槛，读起来也不像机器写的。" },
              },
            ],
          });
        }
        return okJson({ choices: [{ message: { content: "", reasoning_content: "思考中……" } }] });
      }),
    );
    const r = await humanizeViaApi("值得注意的是，人工智能很重要。", {
      ...cfg,
      altModel: "alt-model",
    });
    expect(r.length).toBeGreaterThan(10);
    // 主力模型只发 1 次（翻倍档被跳过），然后换 altModel
    expect(models).toEqual([cfg.model, "alt-model"]);
  });

  it("单轮：首轮空、token 翻倍后成功 → 返回改写稿（不再一次失败就回退本地）", async () => {
    const tokens: number[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init?.body)) as { max_tokens?: number };
        tokens.push(body.max_tokens ?? 0);
        // 首轮空；翻倍档返回有效改写
        return okJson({
          choices: [
            { message: { content: tokens.length === 1 ? "" : "值得注意的是，人工智能确实重要。" } },
          ],
        });
      }),
    );
    const out = await humanizeViaApi("值得注意的是，人工智能很重要。", cfg);
    expect(out).toContain("人工智能");
    expect(tokens).toEqual([16000, 32000]); // 验证走的确实是 token 翻倍降级档
  });

  it("深度模式零轮完成：拒绝而不是静默返回空串", async () => {
    // maxRounds=0 直接命中收尾路径（等价于预算耗尽且无任何轮次产出）
    await expect(
      humanizeViaApiDeep("值得注意的是，人工智能很重要。", cfg, undefined, 10, 0),
    ).rejects.toThrow(/本地引擎/);
  });

  // v0.8.9 P0：实测深度闭环第 2 轮拿到空 content 就 break，158~242s 后静默交付
  // 首轮未达标稿。现改为降级重试（token 预算翻倍 → 换备选模型），重试仍空才放弃。
  it("深度：空响应走降级重试，而非一次失败即放弃", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        return okJson({ choices: [{ message: { content: "" } }] });
      }),
    );
    await expect(
      humanizeViaApiDeep(
        "值得注意的是，人工智能正在深刻地改变着我们的生活方式。",
        cfg,
        undefined,
        10,
        1,
      ),
    ).rejects.toThrow(/空内容|本地引擎/);
    // 默认档 + token 预算翻倍档 = 2 次尝试（未配 altModel，故无第三档）
    expect(calls).toBeGreaterThanOrEqual(2);
  });
});

describe("自动钉住引语与中文数字量纲", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };

  it("引语和中文数字量纲被替换为标记，普通‘一下’不误钉", () => {
    const prepared = prepareAutoPins("他说“中台供数、前台用数”，地上落下万千条瀑布，先看一下。");
    expect(prepared.pins).toHaveLength(2);
    expect(prepared.text).toContain("⟦逐字保留Q0⟧");
    expect(prepared.text).toContain("⟦逐字保留Q1⟧");
    expect(prepared.text).not.toContain("中台供数、前台用数");
    expect(prepared.text).not.toContain("万千条");
    expect(prepared.text).toContain("看一下");
  });

  it("书面稿保护作者称谓，引用内的称谓不重复标记", () => {
    const input = "我们做了记录。主任说：“我们已通知。”我方正在核实。";
    const prepared = prepareAutoPins(input, true);
    expect(prepared.pins.map((x) => x.original)).toEqual(["我方", "“我们已通知。”", "我们"]);
    expect(restoreAutoPins(prepared.text, prepared.pins).text).toBe(input);
    expect(prepareAutoPins(input).pins).toHaveLength(1);
  });

  it("已含外部 ⟦逐字保留0⟧ 占位符时仍可叠加内部引语/数字标记", () => {
    const prepared = prepareAutoPins("他说“原话”，然后离开。\n\n⟦逐字保留0⟧\n\n连续失败三次。");
    expect(prepared.pins.map((p) => p.original)).toContain("“原话”");
    expect(prepared.pins.map((p) => p.original)).toContain("三次");
    expect(prepared.text).toContain("⟦逐字保留0⟧");
    expect(prepared.pins.some((p) => p.marker === "⟦逐字保留0⟧")).toBe(false);
  });

  it("只有含作者称谓的书面稿提示不得推断机构身份", () => {
    expect(buildSystemPrompt(DEFAULT_API, 0.6, "我们查阅了记录。")).toContain("不能猜测");
    expect(
      buildSystemPrompt({ ...DEFAULT_API, style: "casual" }, 0.6, "我们查阅了记录。"),
    ).not.toContain("不能猜测");
  });

  it("秒和秒钟两种时长单位均能在长文分块时逐字还原", () => {
    const original = "计时三秒钟，等一秒，再等一秒。";
    const prepared = prepareAutoPins(original, true);
    expect(prepared.pins.map((x) => x.original)).toEqual(["一秒", "一秒", "三秒钟"]);
    expect(restoreAutoPins(prepared.text, prepared.pins).text).toBe(original);
  });

  it("虚指/纯量词的一个、一场、一点不钉住，具体数量与时间仍钉住", () => {
    const input =
      "这是一个清晰的目标，也是一场马拉松，最关键的一点是坚持。一个月后，下午一点开会，三秒钟后出发，有三个项目。";
    const prepared = prepareAutoPins(input, true);
    expect(prepared.pins.map((x) => x.original)).toEqual(["三个", "三秒钟", "一点", "一个"]);
    expect(prepared.text).toContain("这是一个清晰的目标");
    expect(prepared.text).toContain("也是一场马拉松");
    expect(prepared.text).toContain("最关键的一点是坚持");
    expect(prepared.text).toContain("⟦逐字保留Q3⟧月后，下午");
    expect(prepared.text).toContain("下午⟦逐字保留Q2⟧开会");
    expect(restoreAutoPins(prepared.text, prepared.pins).text).toBe(input);
  });

  it("还原要求每个标记恰好出现一次", () => {
    const pins = [
      { marker: "⟦逐字保留Q0⟧", original: "“原话”" },
      { marker: "⟦逐字保留Q1⟧", original: "万千条" },
    ];
    expect(restoreAutoPins("甲⟦逐字保留Q0⟧乙⟦逐字保留Q1⟧丙", pins)).toEqual({
      text: "甲“原话”乙万千条丙",
      missing: [],
      duplicate: [],
    });
    expect(restoreAutoPins("甲⟦逐字保留Q0⟧乙", pins).missing).toEqual([1]);
    expect(restoreAutoPins("⟦逐字保留Q0⟧⟦逐字保留Q0⟧⟦逐字保留Q1⟧", pins).duplicate).toEqual([0]);
  });

  it("单轮 LLM 请求携带自动标记，产出还原后引语和中文数字逐字不变", async () => {
    let requestUser = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        requestUser = body.messages[1].content;
        return okJson({
          choices: [
            {
              message: {
                content: "改写后的正文，保留⟦逐字保留Q0⟧，还有⟦逐字保留Q1⟧，其余表达更自然。",
              },
            },
          ],
        });
      }),
    );
    const out = await humanizeViaApi("他说“中台供数、前台用数”，地上落下万千条瀑布。", cfg);
    expect(requestUser).toContain("⟦逐字保留Q0⟧");
    expect(requestUser).toContain("⟦逐字保留Q1⟧");
    expect(out).toContain("“中台供数、前台用数”");
    expect(out).toContain("万千条");
  });

  it("自动标记丢失时拒绝交付，交由上层回退", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        okJson({ choices: [{ message: { content: "改写后的正文，标记不见了。" } }] }),
      ),
    );
    await expect(humanizeViaApi("他说“中台供数、前台用数”。", cfg)).rejects.toThrow(
      /自动保真标记未通过/,
    );
  });

  it("自动标记丢失时进行一次低温重试，成功后还原", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        calls++;
        const content =
          calls === 1
            ? "改写后的正文，标记不见了。"
            : "改写后的正文，保留⟦逐字保留Q0⟧，其余更自然。";
        return okJson({ choices: [{ message: { content } }] });
      }),
    );
    const out = await humanizeViaApi("他说“中台供数、前台用数”。", cfg);
    expect(calls).toBe(2);
    expect(out).toContain("“中台供数、前台用数”");
  });

  it("围栏代码块与 GFM 表格整块钉为结构标记，还原后逐字不变", () => {
    const code =
      '```js\n// 此外，需要说明的是，这里传的是应用 ID，不是密钥\nconst appId = "demo";\n```';
    const table = "| 参数 | 说明 |\n| --- | --- |\n| timeout | 此外，单位为毫秒，默认三千 |";
    const input = `本次 SDK 接入说明如下：\n\n${code}\n\n参数如下：\n\n${table}\n\n连续失败 3 次后应暂停 10 秒再试。`;
    const prepared = prepareAutoPins(input);
    const blocks = prepared.pins.filter((p) => p.protectedBlock);
    expect(blocks.map((p) => p.original)).toContain(code);
    expect(blocks.map((p) => p.original)).toContain(table);
    expect(prepared.text).not.toContain("```");
    expect(prepared.text).not.toContain("| timeout |");
    expect(restoreAutoPins(prepared.text, prepared.pins).text).toBe(input);
  });

  it("已有外部 ⟦逐字保留0⟧ 占位符时仍可叠加内部自动标记，并在提示词里明确要求原样保留", async () => {
    const input = "首先，值得注意。\n\n⟦逐字保留0⟧\n\n最后，确实如此。";
    let sys = "";
    let user = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        sys = body.messages[0]?.content ?? "";
        user = body.messages[1]?.content ?? "";
        return okJson({
          choices: [{ message: { content: "先看这个例子。\n\n⟦逐字保留0⟧\n\n最后，确实如此。" } }],
        });
      }),
    );
    const out = await humanizeViaApi(input, cfg);
    expect(sys).toContain("已有逐字保留标记");
    expect(sys).toContain("⟦逐字保留0⟧");
    expect(user).toContain("⟦逐字保留0⟧");
    expect(out).toContain("⟦逐字保留0⟧");
    expect(out).not.toContain("保留 0");
  });

  it("单轮 LLM 只改写散文，代码块/表格由标记还原且不被反指纹清理改字", async () => {
    const code =
      '```js\n// 此外，需要说明的是，这里传的是应用 ID，不是密钥\nconst client = new Client({ appId: "demo-app", timeout: 3000 });\n```';
    const table = "| 参数 | 说明 |\n| --- | --- |\n| timeout | 此外，需要说明的是，单位为毫秒 |";
    const input = `首先，需要说明的是，本次升级调整了初始化流程。\n\n${code}\n\n参数如下：\n\n${table}\n\n其次，关于重试，连续失败 3 次后应暂停 10 秒。`;
    let requestUser = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        requestUser = body.messages[1].content;
        const codeMarker = requestUser.match(/调整了初始化流程。\n\n(⟦[^⟧]+⟧)/)?.[1] ?? "";
        const tableMarker = requestUser.match(/参数如下：\n\n(⟦[^⟧]+⟧)/)?.[1] ?? "";
        return okJson({
          choices: [
            {
              message: {
                content: `这次升级调整了初始化流程。\n\n${codeMarker}\n\n参数如下：\n\n${tableMarker}\n\n重试方面，连续失败 3 次后停 10 秒再试。`,
              },
            },
          ],
        });
      }),
    );
    const out = await humanizeViaApi(input, cfg);
    expect(requestUser).not.toContain("```");
    expect(requestUser).not.toContain("| timeout |");
    expect(out).toContain(code);
    expect(out).toContain(table);
    expect(out).not.toContain("⟦逐字保留");
  });

  it("深度模式闭环同样保护代码块：改写/质检/评判只看标记，交付前逐字还原", async () => {
    const code = "```js\nconst timeout = 3000;\n```";
    const input = `首先，我们来看看这个接口的重试策略。\n\n${code}\n\n连续失败三次后应暂停十秒。`;
    const prep = prepareAutoPins(input, false, true);
    const block = prep.pins.find((p) => p.protectedBlock)?.marker ?? "";
    let rewriteUser = "";
    let qcUser = "";
    let judgeUser = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages[0]?.content ?? "";
        const user = body.messages[1]?.content ?? "";
        if (sys.includes("质检员")) {
          qcUser = user;
          return okJson({ choices: [{ message: { content: "PASS" } }] });
        }
        if (sys.includes("改写专家")) {
          rewriteUser = user;
          return okJson({
            choices: [
              {
                message: {
                  content: `先看这个接口的重试策略，重点留意下面的代码。\n\n${block}\n\n连续失败三次后应暂停十秒。`,
                },
              },
            ],
          });
        }
        judgeUser = user;
        return okJson({ choices: [{ message: { content: "句长略均匀\n25" } }] });
      }),
    );
    const out = await humanizeViaApiDeep(input, cfg, undefined, 10, 1, 0.6);
    expect(rewriteUser).not.toContain("```");
    expect(qcUser).toContain(block);
    expect(judgeUser).toContain(block);
    expect(out.text).toContain(code);
    expect(out.text).toContain("三次");
    expect(out.text).toContain("十秒");
    expect(out.text).not.toContain("⟦逐字保留");
  });

  it("深度模式改写丢掉结构标记时拒绝交付，交由上层回退", async () => {
    const input = "首先，我们来看看这个接口的重试策略。\n\n```js\nconst timeout = 3000;\n```";
    const prep = prepareAutoPins(input, false, true);
    const block = prep.pins.find((p) => p.protectedBlock)?.marker ?? "";
    // 把结构标记换成同数字字面量加句号，让本地硬门槛放行，验证交付前标记校验这道独立防线
    const candidate = prep.text.replace(block, "Q0 表示代码示例。");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages[0]?.content ?? "";
        if (sys.includes("质检员")) {
          return okJson({ choices: [{ message: { content: "PASS" } }] });
        }
        if (sys.includes("改写专家")) {
          return okJson({ choices: [{ message: { content: candidate } }] });
        }
        return okJson({ choices: [{ message: { content: "句长略均匀\n20" } }] });
      }),
    );
    await expect(humanizeViaApiDeep(input, cfg, undefined, 10, 1, 0.6)).rejects.toThrow(
      /自动保真标记未通过/,
    );
  });

  it("深度模式对 CLI 外部 ⟦逐字保留0⟧ 占位符下发保留指令，交付时原样带回", async () => {
    const input = "首先，值得注意。\n\n⟦逐字保留0⟧\n\n最后，确实如此。";
    let rewriteSys = "";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages[0]?.content ?? "";
        if (sys.includes("质检员")) {
          return okJson({ choices: [{ message: { content: "PASS" } }] });
        }
        if (sys.includes("改写专家")) {
          rewriteSys = sys;
          return okJson({
            choices: [
              { message: { content: "先看这个例子。\n\n⟦逐字保留0⟧\n\n最后，确实如此。" } },
            ],
          });
        }
        return okJson({ choices: [{ message: { content: "句长略均匀\n25" } }] });
      }),
    );
    const out = await humanizeViaApiDeep(input, cfg, undefined, 10, 1, 0.6);
    expect(rewriteSys).toContain("已有逐字保留标记");
    expect(out.text).toContain("⟦逐字保留0⟧");
    expect(out.text).not.toContain("保留 0");
  });

  it("单轮多候选质检打回后的修复轮也只看结构标记，交付稿保留代码块", async () => {
    const code = "```js\nconst timeout = 3000;\n```";
    const input = `首先，需要说明的是，我们来看看这个接口。\n\n${code}\n\n连续失败三次后再试。`;
    const contestCfg = { ...cfg, contestSamples: 2 };
    let repairUser = "";
    let qcCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages[0]?.content ?? "";
        const user = body.messages[1]?.content ?? "";
        if (user.includes("被质检员打回")) {
          repairUser = user;
          const marker = user.match(/⟦逐字保留Q\d+⟧/)?.[0] ?? "";
          return okJson({
            choices: [
              {
                message: {
                  content: `我们先看这个接口的调用方式，具体如下。\n\n${marker}\n\n连续失败三次后再试。`,
                },
              },
            ],
          });
        }
        if (sys.includes("质检员")) {
          qcCount++;
          return okJson({
            choices: [{ message: { content: qcCount <= 2 ? "FAIL\n句长过于均匀" : "PASS" } }],
          });
        }
        if (sys.includes("改写专家")) {
          return okJson({
            choices: [{ message: { content: user.replace("首先，需要说明的是，", "先说说，") } }],
          });
        }
        return okJson({ choices: [{ message: { content: "句长略均匀\n25" } }] });
      }),
    );
    const out = await humanizeViaApiWithContest(input, contestCfg, 0.6);
    expect(repairUser).toContain("⟦逐字保留Q0⟧");
    expect(repairUser).not.toContain("```");
    expect(repairUser).not.toContain("const timeout");
    expect(out.text).toContain(code);
    expect(out.text).not.toContain("⟦逐字保留");
  });

  it("单轮多候选修复稿丢失结构标记时丢弃修复结果，不交付改坏结构的稿", async () => {
    const code = "```js\n// keep this comment\nconst timeout = 3000;\n```";
    const input = `首先，需要说明的是，我们来看看这个接口。\n\n${code}\n\n连续失败三次后再试。`;
    const contestCfg = { ...cfg, contestSamples: 2 };
    let qcCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages[0]?.content ?? "";
        const user = body.messages[1]?.content ?? "";
        if (user.includes("被质检员打回")) {
          // 模拟修复模型把代码当普通文字改掉，还弄丢了标记
          return okJson({
            choices: [
              {
                message: {
                  content:
                    "我们先看这个接口的调用方式。\n\n```js\n// changed comment\nconst timeout = 3000;\n```\n\n连续失败三次后再试。",
                },
              },
            ],
          });
        }
        if (sys.includes("质检员")) {
          qcCount++;
          return okJson({
            choices: [{ message: { content: qcCount <= 2 ? "FAIL\n句长过于均匀" : "PASS" } }],
          });
        }
        if (sys.includes("改写专家")) {
          return okJson({
            choices: [{ message: { content: user.replace("首先，需要说明的是，", "先说说，") } }],
          });
        }
        return okJson({ choices: [{ message: { content: "句长略均匀\n25" } }] });
      }),
    );
    await expect(humanizeViaApiWithContest(input, contestCfg, 0.6)).rejects.toThrow(
      /多候选全部未通过质检/,
    );
  });

  it("深度模式质检打回后的修复轮同样只看结构标记，修复稿还原代码块后交付", async () => {
    const code = "```js\nconst timeout = 3000;\n```";
    const input = `首先，我们来看看这个接口的重试策略。\n\n${code}\n\n连续失败三次后应暂停十秒。`;
    const prep = prepareAutoPins(input, false, true);
    const block = prep.pins.find((p) => p.protectedBlock)?.marker ?? "";
    let repairUser = "";
    let qcCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages[0]?.content ?? "";
        const user = body.messages[1]?.content ?? "";
        if (user.includes("被质检员打回")) {
          repairUser = user;
          const marker = user.match(/⟦逐字保留Q\d+⟧/)?.[0] ?? "";
          return okJson({
            choices: [
              {
                message: {
                  content: `先看这个接口的重试策略，重点留意下面的代码。\n\n${marker}\n\n连续失败三次后应暂停十秒。`,
                },
              },
            ],
          });
        }
        if (sys.includes("质检员")) {
          qcCount++;
          return okJson({
            choices: [{ message: { content: qcCount === 1 ? "FAIL\n句长过于均匀" : "PASS" } }],
          });
        }
        if (sys.includes("改写专家")) {
          return okJson({
            choices: [
              {
                message: {
                  content: `先看这个接口的重试策略。\n\n${block}\n\n连续失败三次后应暂停十秒。`,
                },
              },
            ],
          });
        }
        return okJson({ choices: [{ message: { content: "句长略均匀\n25" } }] });
      }),
    );
    const out = await humanizeViaApiDeep(input, cfg, undefined, 10, 1, 0.6);
    expect(repairUser).toContain(block);
    expect(repairUser).not.toContain("```");
    expect(repairUser).not.toContain("const timeout");
    expect(out.text).toContain(code);
    expect(out.text).not.toContain("⟦逐字保留");
  });

  it("深度模式候选丢失结构标记且质检打回时跳过修复，不把无标记稿送修", async () => {
    const input = "首先，我们来看看这个接口的重试策略。\n\n```js\nconst timeout = 3000;\n```";
    const prep = prepareAutoPins(input, false, true);
    const block = prep.pins.find((p) => p.protectedBlock)?.marker ?? "";
    const candidate = prep.text.replace(block, "Q0 表示代码示例。");
    let repairCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages[0]?.content ?? "";
        const user = body.messages[1]?.content ?? "";
        if (user.includes("被质检员打回")) {
          repairCalls++;
          return okJson({
            choices: [
              { message: { content: "先看这个接口的重试策略，连续失败三次后应暂停十秒。" } },
            ],
          });
        }
        if (sys.includes("质检员")) {
          return okJson({ choices: [{ message: { content: "FAIL\n句长过于均匀" } }] });
        }
        if (sys.includes("改写专家")) {
          return okJson({ choices: [{ message: { content: candidate } }] });
        }
        return okJson({ choices: [{ message: { content: "句长略均匀\n25" } }] });
      }),
    );
    await expect(humanizeViaApiDeep(input, cfg, undefined, 10, 1, 0.6)).rejects.toThrow(
      /各轮质检均未通过/,
    );
    expect(repairCalls).toBe(0);
  });
});

describe("调用预算跨块共享（v0.8.6 修复）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key", maxApiCalls: 2 };

  it("budgetShared=true：不清零计数，后续块继承已消耗预算", async () => {
    const { fetch, count } = rolePlayFetch();
    vi.stubGlobal("fetch", fetch);
    // 块1：正常跑完（每轮 1 改写 + 1 质检 + 3 评判 = 5 次调用）
    const deep1 = await humanizeViaApiDeep(
      "值得注意的是，人工智能很重要。",
      cfg,
      undefined,
      10,
      1,
      0.6,
    );
    const afterBlock1 = count();
    expect(afterBlock1).toBeGreaterThanOrEqual(2);
    expect(deep1.text).toBe(GOOD_REWRITE);
    // 块2：budgetShared=true 继承累计预算——maxApiCalls=2 已被块1用尽，
    // 不应再发任何请求；无结果时抛错（由上层分块循环捕获回退本地），note 注明超预算
    const callsBefore = count();
    await expect(
      humanizeViaApiDeep(
        "另一段文字同样值得注意，需要认真琢磨。",
        cfg,
        undefined,
        10,
        1,
        0.6,
        true,
      ),
    ).rejects.toThrow(/调用上限/);
    expect(count()).toBe(callsBefore); // 预算未重置：块2 零请求
  });

  it("budgetShared=false（默认）：每次闭环从零计数，行为不变", async () => {
    const { fetch, count } = rolePlayFetch();
    vi.stubGlobal("fetch", fetch);
    const deep = await humanizeViaApiDeep(
      "值得注意的是，人工智能很重要。",
      cfg,
      undefined,
      10,
      1,
      0.6,
    );
    // 独立调用重置计数：本次闭环自身的请求不被历史预算拦截
    expect(count()).toBeGreaterThanOrEqual(2);
    expect(deep.roundScores.length).toBeGreaterThan(0);
    expect(deep.text).toBe(GOOD_REWRITE);
  });
});

describe("评判锚点：达标线宽严自适应（v0.8.8）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };
  /** 改写稿假人：需通过 localHardGate（指纹/忠实度/连贯性），且不能像原文 */
  const GOOD_REWRITE =
    "时间往前倒几年，这类工具还没几个人用，现在情况已经完全不一样了，值得慢慢琢磨。";

  /** 按评判调用序次返回预设分数序列（无交叉评判 → 同模型 3 样本取中位数，
   *  即每轮候选消耗 3 次评判调用） */
  function judgeSeqFetch(scores: number[]): ReturnType<typeof vi.fn> {
    let judgeCalls = 0;
    return vi.fn(async (_url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as {
        messages: { role: string; content: string }[];
      };
      const sys = body.messages?.[0]?.content ?? "";
      if (sys.includes("质检员")) {
        return okJson({ choices: [{ message: { content: "PASS" } }] });
      }
      if (sys.includes("改写专家")) {
        return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
      }
      const s = scores[Math.min(Math.floor(judgeCalls / 3), scores.length - 1)];
      judgeCalls++;
      return okJson({ choices: [{ message: { content: `句长过于均匀\n${s}` } }] });
    });
  }

  it("严评评判员（首轮 86）：目标放宽到 ≤30，30 分即达标提前收手", async () => {
    vi.stubGlobal("fetch", judgeSeqFetch([86, 30]));
    const deep = await humanizeViaApiDeep(
      "值得注意的是，人工智能很重要。",
      cfg,
      undefined,
      10, // 绝对目标：严评下永不达标（这正是被修掉的问题）
      4,
      0.6,
    );
    expect(deep.targetUsed).toBe(Math.max(10, Math.round(86 * 0.35))); // 86×0.35=30.1→30
    expect(deep.roundScores).toEqual([86, 30]); // 第 2 轮 30 ≤ 30 → 提前收手，不白烧 3/4 轮
    expect(deep.hitTarget).toBe(true);
    expect(deep.note).toContain("评判锚点");
  });

  it("首轮已很低（8 分）：维持绝对目标 10 不放宽，立即达标", async () => {
    vi.stubGlobal("fetch", judgeSeqFetch([8]));
    const deep = await humanizeViaApiDeep(
      "值得注意的是，人工智能很重要。",
      cfg,
      undefined,
      10,
      4,
      0.6,
    );
    expect(deep.targetUsed).toBe(10);
    expect(deep.roundScores).toEqual([8]);
    expect(deep.hitTarget).toBe(true);
    expect(deep.note).not.toContain("评判锚点");
  });
});

describe("首轮多候选竞争（v0.8.9）", () => {
  const cfgBase = { ...DEFAULT_API, enabled: true, apiKey: "test-key", maxApiCalls: 0 };
  const text = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  // 依据：实测同一 temperature=0.9 的改写稿质量在 20~88 分间横跳（极差 89），
  // 而评判尺子极稳（同文本重复评判极差 2）——瓶颈是采样运气，多采几稿取最优最直接。
  it("contestSamples=2：同模型采样两稿，note 记录两候选", async () => {
    const { fetch } = rolePlayFetch();
    vi.stubGlobal("fetch", fetch);
    const r = await humanizeViaApiDeep(
      text,
      { ...cfgBase, contestSamples: 2 },
      undefined,
      10,
      1,
      0.6,
    );
    expect(r.note).toContain("#1");
    expect(r.note).toContain("#2");
  });

  it("contestSamples 缺省(=1) 不进竞争段，调用数明显更少", async () => {
    const a = rolePlayFetch();
    vi.stubGlobal("fetch", a.fetch);
    await humanizeViaApiDeep(text, { ...cfgBase }, undefined, 10, 1, 0.6);
    const n1 = a.count();

    vi.unstubAllGlobals();
    const b = rolePlayFetch();
    vi.stubGlobal("fetch", b.fetch);
    await humanizeViaApiDeep(text, { ...cfgBase, contestSamples: 3 }, undefined, 10, 1, 0.6);
    const n3 = b.count();

    expect(n3).toBeGreaterThan(n1);
  });
  // v0.8.9：修订轮实测频繁反向优化（76→88、竞争稿 70 → 修订稿 89）。
  // 分数不优于当前最优即判定修订无收益，立即收手，不再烧完预算。
  it("修订未优于当前最优时提前收手（bestScore 作基线，首轮哨兵 999 不误停）", async () => {
    const { fetch } = rolePlayFetch(); // 所有轮固定判 35 分
    vi.stubGlobal("fetch", fetch);
    const r = await humanizeViaApiDeep(text, { ...cfgBase }, undefined, 10, 4, 0.6);
    expect(r.note).toContain("未优于当前最优");
    expect(r.text).toBe(GOOD_REWRITE); // 仍带最优稿返回，不是空串
  });
});

describe("修订提示词：质检反馈分类（v0.8.9）", () => {
  // 实测问题：质检的「新增表姐、朋友等具体人物，原文无此内容」与评判的「句长过于均匀」
  // 混在一个列表里，模型把前者也当 AI 痕迹去"消除"，结果越改越偏。
  const critique = [
    "句长过于均匀",
    "新增表姐、朋友等具体人物，原文无此内容",
    "遗漏\u201c数据标注师\u201d等专有名词",
  ];
  const p = buildRevisionPrompt("正文内容", 70, 24, critique);

  it("新增/遗漏类识别为事实错误，单独成区且排在 AI 痕迹之前", () => {
    expect(p).toContain("必须先修的事实错误");
    expect(p).toContain("新增表姐");
    expect(p).toContain("遗漏");
    expect(p.indexOf("必须先修的事实错误")).toBeLessThan(p.indexOf("残留 AI 痕迹"));
  });

  it("纯 AI 味痕迹仍留在痕迹区，不被误判成事实错误", () => {
    const tail = p.slice(p.indexOf("残留 AI 痕迹"));
    expect(tail).toContain("句长过于均匀");
    expect(tail).not.toContain("新增表姐");
  });

  it("无质检问题时退化为原行为，不出现事实错误区", () => {
    const q = buildRevisionPrompt("正文内容", 70, 24, ["句长过于均匀"]);
    expect(q).not.toContain("必须先修的事实错误");
  });
});

/**
 * v0.9.13 ① 首轮好区即收手（省掉一半调用）
 *
 * 依据：2026-09-19 四篇真送网关，修订轮 2/2 负收益（15→46/49、89→92）。
 * 旧达标线 `max(绝对目标 10, 首轮×0.35)` 在首轮 15 分时算出目标 10，
 * 于是把一个已经在好区的稿子拖着再改一轮、改坏，再白烧约一半预算。
 */
describe("首轮好区即收手，不再开修订轮（v0.9.13）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";
  const A = "时间往前倒几年，这类工具还没几个人用，现在情况已经完全不一样了，值得慢慢琢磨。";
  const B = "往回看几年，用这东西的没几个，如今完全不同了，值得琢磨琢磨。";

  /** 按调用序打桩：质检员 → 改写专家（第 1 次给 A，其后给 B）→ 评判（每轮 3 样本取中位） */
  function stub(scores: number[], qcVerdicts: string[]) {
    let judge = 0;
    let qc = 0;
    let writer = 0;
    const ok = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    const fetch = vi.fn(async (_url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as {
        messages: { role: string; content: string }[];
      };
      const sys = body.messages?.[0]?.content ?? "";
      if (sys.includes("质检员")) {
        const v = qcVerdicts[Math.min(qc, qcVerdicts.length - 1)];
        qc++;
        return ok(v);
      }
      if (sys.includes("改写专家")) {
        writer++;
        return ok(writer === 1 ? A : B);
      }
      const s = scores[Math.min(Math.floor(judge / 3), scores.length - 1)];
      judge++;
      return ok(`句长过于均匀\n${s}`);
    });
    return { fetch, writers: () => writer, qcCalls: () => qc };
  }

  it("首轮 15 分：好区内，改写调用只有 1 次（修订轮根本没开）", async () => {
    const s = stub([15, 49], ["PASS"]);
    vi.stubGlobal("fetch", s.fetch);
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 4, 0.6);
    expect(s.writers()).toBe(1);
    expect(deep.roundScores).toEqual([15]);
    expect(deep.targetUsed).toBe(15); // 绝不往下追到 10
    expect(deep.hitTarget).toBe(true);
    expect(deep.note).toContain("人写带");
    expect(deep.note).not.toMatch(/^；/); // 追加时不留前导分号
  });

  it("首轮 8 分：绝对目标 10 仍然生效（好区不放宽目标，只停止修订）", async () => {
    const s = stub([8], ["PASS"]);
    vi.stubGlobal("fetch", s.fetch);
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 4, 0.6);
    expect(deep.targetUsed).toBe(10);
    expect(s.writers()).toBe(1);
  });

  it("对照：首轮 86 分不在好区 → 修订轮照开，自适应放宽不受影响", async () => {
    const s = stub([86, 30], ["PASS"]);
    vi.stubGlobal("fetch", s.fetch);
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 4, 0.6);
    expect(s.writers()).toBeGreaterThanOrEqual(2);
    expect(deep.roundScores).toEqual([86, 30]);
    expect(deep.targetUsed).toBe(Math.max(10, Math.round(86 * 0.35)));
    expect(deep.note).toContain("评判锚点");
  });
});

/**
 * v0.9.13 ② 质检结论按稿归属
 *
 * 依据：s3 真跑交付的是过检稿，日志却报着被淘汰候选的两条"谓语丢失"
 * （实测交付稿里根本没有那两处），等于让人去核对一个不存在的缺陷。
 */
describe("质检结论只描述真正交付的那一稿（v0.9.13）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  it("第 2 轮被淘汰稿的问题不算到交付稿头上", async () => {
    let qc = 0;
    let writer = 0;
    const ok = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) {
          qc++;
          // 第 1 稿过检，第 2 稿（修订版）被判塌句 → 本轮弃用
          return ok(qc === 1 ? "PASS" : "FAIL\n人工智能技术。：谓语丢失");
        }
        if (sys.includes("改写专家")) {
          writer++;
          return ok(
            writer === 1
              ? "时间往前倒几年，这类工具还没几个人用，现在情况已经完全不一样了，值得慢慢琢磨。"
              : "人工智能技术。说白了就是这样的。",
          );
        }
        return ok(`句长过于均匀\n60`); // 首轮 60 分：不在好区，才会进修订轮
      }),
    );
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 2, 0.6);
    expect(qc).toBeGreaterThanOrEqual(2); // 确实跑到了被判 FAIL 的那一轮（修复链也调质检，故 ≥2）
    expect(deep.qcPassed).toEqual([true, false]);
    expect(deep.qcIssues, "被淘汰稿的质检问题被算到了交付稿上").toEqual([]);
    expect(deep.text).toContain("时间往前倒几年");
  });

  it("质检通道无输出（异常放行）时不崩，仍交付非空稿", async () => {
    let writer = 0;
    const ok = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) {
          writer++;
          // 第 2 次质检通道无输出 → 走"通道异常放行"，issues 非空但 pass=true
          return ok(writer === 1 ? "PASS" : "");
        }
        if (sys.includes("改写专家")) return ok("人工智能技术。说白了就是这样的。");
        return ok(`句长过于均匀\n60`);
      }),
    );
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 2, 0.6);
    expect(deep.qcPassed.length).toBeGreaterThanOrEqual(1);
    expect(deep.text.length).toBeGreaterThan(0);
  });
});

/**
 * v0.9.14 编造否决：严格保真开启时，收稿终审发现"原文没有的事实性新增"即拒绝交付。
 *
 * 依据（2026-09-19 s2 种草文真跑）：原文"重量仅为450克"→交付稿"**裸机**450克"、
 * "完全满足日常需求"→"**出门一天**够用"、无第一人称→"**我觉得**算省心"。
 * 当时终审抓到了，却只往 note 写一句"请人工核对"，稿子照样交付。
 *
 * 同时锁 v0.9.14 补的不对称：终审原先只在主循环收场那条路径上跑，
 * "竞争段首轮就达标"的稿子反而不过终审——好区收手会让这条路径变多，故必须一致。
 */
describe("编造否决（strictFidelity 下终审不再只警告，v0.9.14）", () => {
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";
  const GOOD = "时间往前倒几年，这类工具还没几个人用，现在情况已经完全不一样了，值得慢慢琢磨。";
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key", strictFidelity: true };
  const fabsJson = (items: string[]) => JSON.stringify({ fabrications: items });

  /** 候选期复核给 clean、终审按需给结果；分数固定 15（好区内，才会走提前收手） */
  function stubStrict(finalReview: string, contest = false) {
    let reviews = 0;
    const calls: string[] = [];
    const ok = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    const fetch = vi.fn(async (_url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as {
        messages: { role: string; content: string }[];
      };
      const sys = body.messages?.[0]?.content ?? "";
      if (sys.includes("事实核查员")) {
        reviews++;
        calls.push("review");
        return ok(reviews === 1 ? fabsJson([]) : finalReview);
      }
      if (sys.includes("质检员")) {
        calls.push("qc");
        return ok("PASS");
      }
      if (sys.includes("改写专家")) {
        calls.push("rewrite");
        return ok(GOOD);
      }
      calls.push("judge");
      return ok("句长过于均匀\n15");
    });
    vi.stubGlobal("fetch", fetch);
    return { reviews: () => reviews, calls, contest };
  }

  it("终审抓到编造 → 拒绝交付（不再只写 note）", async () => {
    const s = stubStrict(fabsJson(["裸机450克：原文只说重量仅为450克"]));
    await expect(humanizeViaApiDeep(TEXT, cfg, undefined, 10, 2, 0.6)).rejects.toThrow(
      /编造复核否决.*裸机450克/,
    );
    expect(s.reviews()).toBe(2); // 候选期一次、终审一次
  });

  it("竞争段首轮即达标同样要过终审（此前这条路径不做终审）", async () => {
    const s = stubStrict(fabsJson(["出门一天够用：原文无时长"]), true);
    await expect(
      humanizeViaApiDeep(TEXT, { ...cfg, contestSamples: 2 }, undefined, 10, 2, 0.6),
    ).rejects.toThrow(/编造复核否决/);
    // 两个候选都判 15 → 提前收手；终审必须仍发生
    expect(s.reviews()).toBeGreaterThan(2);
  });

  it("终审干净 → 正常交付，且好区收手说明照写", async () => {
    stubStrict(fabsJson([]));
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 2, 0.6);
    expect(deep.text).toBe(GOOD);
    expect(deep.hitTarget).toBe(true);
    expect(deep.note).toContain("人写带");
  });

  it("终审通道本身异常（模型没给 JSON）必须拒绝交付，不能带病放行", async () => {
    stubStrict("我不是 JSON");
    await expect(humanizeViaApiDeep(TEXT, cfg, undefined, 10, 2, 0.6)).rejects.toThrow(
      /编造复核未能完成/,
    );
  });

  it("候选质检通道异常时严格模式拒绝交付，不能把未质检稿记为通过", async () => {
    const ok = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const sys = (JSON.parse(init?.body ?? "{}") as { messages: { content: string }[] })
          .messages[0].content;
        if (sys.includes("质检员")) return new Response("not-json", { status: 200 });
        if (sys.includes("改写专家")) return ok(GOOD);
        return ok("句长过于均匀\n15");
      }),
    );
    await expect(humanizeViaApiDeep(TEXT, cfg, undefined, 10, 1, 0.6)).rejects.toThrow(
      /质检通道异常.*严格模式拒绝交付/,
    );
  });
});

/**
 * v0.9.14 竞争段定锚口径回归：锚点必须取各候选有效分里的**最低分**，不是首个过检分。
 * 同一篇两份合格稿判 46 与 15：抢先锚到 46 → 目标 17 → 15 分反而不达标 → 白开一轮修订。
 */
describe("竞争段按最低分定锚（v0.9.14）", () => {
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";
  const GOOD = "时间往前倒几年，这类工具还没几个人用，现在情况已经完全不一样了，值得慢慢琢磨。";

  it("单独回退定锚那一行即红：expected 16 to be 15（12.9 实测见 CHANGELOG）", async () => {
    let judge = 0;
    let writer = 0;
    const seq = [46, 15, 15]; // 每候选 3 次评判取中位 → 首候选 46、次候选 15
    const ok = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("事实核查员") || sys.includes("质检员")) return ok("PASS");
        if (sys.includes("改写专家")) {
          writer++;
          return ok(GOOD);
        }
        const s = seq[Math.min(Math.floor(judge / 3), seq.length - 1)];
        judge++;
        return ok(`句长过于均匀\n${s}`);
      }),
    );
    const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key", contestSamples: 2 };
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 4, 0.6);
    expect(deep.targetUsed).toBe(15); // 锚到首候选 46 会算出 16，15 分反而"不达标"
    expect(deep.hitTarget).toBe(true);
    expect(writer).toBe(2); // 两个竞争者，且没有第三个（修订轮没开）
    expect(deep.note).toContain("人写带");
  });
});

/**
 * v0.9.14 预算到点的收场必须说成"预算"，不能被转述成"复核未完成"——
 * 后者会让用户以为事实核查出了故障，而实际是时间到了、核查根本没排上。
 */
describe("预算到点的收场口径（v0.9.14）", () => {
  it("严格模式超时且无法完成终审时拒绝交付，不能静默放行", async () => {
    const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";
    const GOOD = "时间往前倒几年，这类工具还没几个人用，现在情况已经完全不一样了，值得慢慢琢磨。";
    let clock = 0;
    const realNow = Date.now;
    Date.now = () => clock;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        clock += 30_000; // 每次调用"花掉" 30 秒
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        // 本文件的 okJson 收的是整个响应体，不是 content 字符串
        const content = sys.includes("事实核查员")
          ? '{"fabrications":[]}'
          : sys.includes("质检员")
            ? "PASS"
            : sys.includes("改写专家")
              ? GOOD
              : "句长过于均匀\n45"; // 45 分：不在好区，才会继续要下一轮
        return okJson({ choices: [{ message: { content } }] });
      }),
    );
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "k",
      strictFidelity: true,
      maxWaitSeconds: 100,
      maxApiCalls: 0,
    };
    try {
      await expect(humanizeViaApiDeep(TEXT, cfg, undefined, 10, 4, 0.6)).rejects.toThrow(
        /编造复核未能完成.*(?:预算|时限)/,
      );
    } finally {
      Date.now = realNow;
      vi.unstubAllGlobals();
    }
  });
});

/* ================= 目标行补测（降级链 / 竞争段 / 守卫 / 预算） ================= */

describe("空响应三档降级与长文自适应（目标行 160/362/368）", () => {
  const ALT = "deepseek-v4-pro";
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key", altModel: ALT };

  it("长文(>600字)：主力两档空 → altModel 第三档拿到稿，模型/预算序列与长文 note", async () => {
    // 57 字/句 × 12 = 684 字 > ADAPTIVE_CONTEST_CHARS(600)，触发长文单候选路径
    const base =
      "街边的小店这几年换了一茬又一茬，能活下来的多半是把熟客处成了朋友的那类，" +
      "老板记得你上回买了什么，也记得你嫌哪样太甜。";
    const LONG = base.repeat(12);
    const LONG_ALT =
      base.repeat(11) +
      "街边的小店这几年换了一茬又一茬，能活下来的多半是把熟客处成了朋友的那类，" +
      "老板记得你上回买了什么，也记得你说过不爱吃甜。";
    const rewrites: { model?: string; maxTokens?: number; user?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          model?: string;
          max_tokens?: number;
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        if (sys.includes("改写专家")) {
          rewrites.push({
            model: body.model,
            maxTokens: body.max_tokens,
            user: body.messages?.[1]?.content,
          });
          // 主力（默认档 8000 / 翻倍档 16000）皆空，第三档换 altModel 才拿到正文
          return okJson({
            choices: [{ message: { content: body.model === ALT ? LONG_ALT : "" } }],
          });
        }
        return okJson({ choices: [{ message: { content: "句长过于均匀\n15" } }] });
      }),
    );
    const deep = await humanizeViaApiDeep(LONG, cfg, undefined, 10, 4, 0.6);
    // 三次改写请求：主力 8000 → 主力 16000 → altModel 8000（行 160 第三档入链）
    expect(rewrites.map((r) => r.model)).toEqual([cfg.model, cfg.model, ALT]);
    expect(rewrites.map((r) => r.maxTokens)).toEqual([8000, 16000, 8000]);
    expect(rewrites.every((r) => r.user === LONG)).toBe(true); // 首轮 user 恒为原文
    expect(deep.roundScores).toEqual([15]);
    expect(deep.note).toContain("长文自适应"); // 行 368 预置 note
    expect(deep.note).not.toContain("双模型竞争"); // 行 362：长文不进赛马
  });
});

describe("短文 altModel 竞争：候选空输出可见化（目标行 357/413-414/436-437）", () => {
  const ALT = "deepseek-v4-pro";
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key", altModel: ALT };
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  it("主力两档皆空 → note 记 #1:空输出、#2:15，改写请求恰 3 次", async () => {
    let writes = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          model?: string;
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        if (sys.includes("改写专家")) {
          writes++;
          // 主力两档（8000/16000）全空；altModel 首档即拿到过检稿
          return okJson({
            choices: [{ message: { content: body.model === ALT ? GOOD_REWRITE : "" } }],
          });
        }
        return okJson({ choices: [{ message: { content: "句长过于均匀\n15" } }] });
      }),
    );
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 2, 0.6);
    expect(writes).toBe(3); // 主力 2 档 + altModel 1 档
    expect(deep.note).toContain("双模型竞争");
    expect(deep.note).toContain("#1:空输出"); // 行 413-414 聚合进 contestInfo（436-437）
    expect(deep.note).toContain("#2:15");
    expect(deep.roundScores).toEqual([15]);
  });
});

describe("降级链的预算掐断（目标行 163）", () => {
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  it("maxApiCalls=1：第二档尝试被预算掐断，空内容拒绝且改写恰 1 次", async () => {
    let writes = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        writes++;
        return okJson({ choices: [{ message: { content: "" } }] });
      }),
    );
    const budgetCfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key", maxApiCalls: 1 };
    await expect(humanizeViaApiDeep(TEXT, budgetCfg, undefined, 10, 4, 0.6)).rejects.toThrow(
      /空内容/,
    );
    expect(writes).toBe(1); // 第 2 档在行 163 被 isOverBudget 掐掉，不再发请求
  });
});

describe("修订空响应 → 纯原文重改写兜底（目标行 526/536-538）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  it("兜底拿到内容继续闭环：user===text 恰 2 次，note 记未优于当前最优", async () => {
    let userTextCount = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        if (sys.includes("改写专家")) {
          const user = body.messages?.[1]?.content ?? "";
          if (user === TEXT) {
            userTextCount++;
            return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
          }
          // 修订 prompt（带痕迹清单）两档皆空 → 走行 526 纯原文兜底
          return okJson({ choices: [{ message: { content: "" } }] });
        }
        return okJson({ choices: [{ message: { content: "句长过于均匀\n60" } }] });
      }),
    );
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 4, 0.6);
    expect(userTextCount).toBe(2); // 首轮改写 + 行 526 纯原文兜底（修订 prompt ≠ text）
    expect(deep.note).toContain("未优于当前最优");
    expect(deep.roundScores).toEqual([60, 60]);
  });
});

describe("纯原文兜底也空：带第 1 轮稿收场（目标行 546）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  it("第 2 轮修订与兜底全空 → note 记空内容（降级重试亦为空），交付第 1 轮稿", async () => {
    let writes = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        if (sys.includes("改写专家")) {
          writes++;
          // 仅第 1 次（首轮改写）有正文，其余（修订两档 + 纯原文兜底两档）全空
          return okJson({ choices: [{ message: { content: writes === 1 ? GOOD_REWRITE : "" } }] });
        }
        return okJson({ choices: [{ message: { content: "句长过于均匀\n60" } }] });
      }),
    );
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 4, 0.6);
    expect(deep.note).toContain("第 2 轮模型返回空内容（降级重试亦为空）");
    expect(deep.text).toBe(GOOD_REWRITE);
    expect(deep.roundScores).toEqual([60]);
  });
});

describe("质检全程打回：单轮内直接回退本地（目标行 559）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  it("maxRounds=1 且质检恒 FAIL → rejects /各轮质检均未通过/", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) {
          // 首行 FAIL + 明细 → 修复重试后仍 FAIL，本候选整轮打回
          return okJson({ choices: [{ message: { content: "FAIL\n句长过于均匀" } }] });
        }
        if (sys.includes("改写专家"))
          return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
        return okJson({ choices: [{ message: { content: "句长过于均匀\n50" } }] });
      }),
    );
    await expect(humanizeViaApiDeep(TEXT, cfg, undefined, 10, 1, 0.6)).rejects.toThrow(
      /各轮质检均未通过/,
    );
  });
});

describe("L2 风格回退守卫：修订引入新指纹即停（目标行 571-579）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";
  /** 5 句等长（均 12 字）→ 句长 CV=0，必中「句长节奏过平」（count≥4 且 CV<0.40） */
  const FLAT =
    "算法安排了清晨的信息推送。导航决定了今天出门的路线。" +
    "推荐塑造了晚饭的选择口味。日程被软件划分成若干模块。生活被悄悄整理成固定流程。";

  it("第 2 轮返回等长 FLAT 稿 → note 记风格回退与新指纹，停在第 1 轮稿", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        if (sys.includes("改写专家")) {
          const user = body.messages?.[1]?.content ?? "";
          // 首轮（user=原文）给好稿，修订轮给碎句化的等长稿
          return okJson({
            choices: [{ message: { content: user === TEXT ? GOOD_REWRITE : FLAT } }],
          });
        }
        return okJson({ choices: [{ message: { content: "句长过于均匀\n50" } }] });
      }),
    );
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 4, 0.6);
    expect(deep.roundScores).toEqual([50]); // 第 2 轮在评分前就被守卫拦下
    expect(deep.note).toContain("第 2 轮风格回退");
    expect(deep.note).toContain("句长节奏过平");
    expect(deep.text).toBe(GOOD_REWRITE); // 保留上一轮最优稿
  });
});

describe("L1 痕迹收敛守卫：同两条定罪痕迹不消除即停（目标行 599-603）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  it("两轮评判同两条痕迹同分 50 → note 记痕迹收敛守卫，roundScores=[50,50]", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        if (sys.includes("改写专家"))
          return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
        // 两条痕迹 + 独立分数行（第 2 轮与上轮重合 2 项 → 触发 L1）
        return okJson({ choices: [{ message: { content: "句长过于均匀\n对仗工整\n50" } }] });
      }),
    );
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 4, 0.6);
    expect(deep.roundScores).toEqual([50, 50]);
    expect(deep.note).toContain("痕迹收敛守卫");
    expect(deep.text).toBe(GOOD_REWRITE);
  });
});

describe("评判全失败：评分记 -1 且兜底保留过检稿（目标行 276/619/647-651）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  it("两轮评判都不给数字 → roundScores=[-1,-1]、未达标说明按绝对目标 10 收口", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        if (sys.includes("改写专家"))
          return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
        // 无数字 → parseJudgeVerdict/reasoning 双双落空 → 评判抛错 → score=null
        return okJson({ choices: [{ message: { content: "评判通道异常，暂无分数" } }] });
      }),
    );
    const deep = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 2, 0.6);
    expect(deep.roundScores).toEqual([-1, -1]); // 行 619：评分失败标记 -1
    expect(deep.note).toContain("仅完成 2 轮");
    expect(deep.note).toContain("未达目标 ≤10 分"); // 行 276：anchorScore=null → 绝对目标
    expect(deep.note).not.toContain("评判锚点");
    expect(deep.targetUsed).toBe(10);
    expect(deep.text).toBe(GOOD_REWRITE); // 行 647-651：评分失败但过检 → 兜底保留
  });
});

describe("竞争段预算跳过（目标行 396-397/436-437）", () => {
  const ALT = "deepseek-v4-pro";
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  it("先跑满预算再 budgetShared=true → rejects /已达调用上限/ 且 fetch 零增长", async () => {
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        calls++;
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        if (sys.includes("改写专家"))
          return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
        return okJson({ choices: [{ message: { content: "句长过于均匀\n15" } }] });
      }),
    );
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "test-key",
      altModel: ALT,
      maxApiCalls: 2,
    };
    // 块 1：预算从零起跑（双候选并发，每候选 1 改写 + 1 质检 + 3 评判），烧穿 maxApiCalls=2
    const first = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 2, 0.6);
    expect(first.roundScores.length).toBeGreaterThan(0);
    expect(calls).toBeGreaterThanOrEqual(2);
    // 块 2：budgetShared=true 继承计数 → 竞争段每个候选在开跑前被预算跳过（396-397），
    // 聚合照常记录跳过原因（436-437），主循环收场按"调用上限"措辞拒绝
    const before = calls;
    await expect(humanizeViaApiDeep(TEXT, cfg, undefined, 10, 2, 0.6, true)).rejects.toThrow(
      /已达调用上限/,
    );
    expect(calls).toBe(before); // 零请求增长
  });
});

describe("竞争段单候选质检失败：另一个候选照常交付（目标行 436-440）", () => {
  const ALT = "deepseek-v4-pro";
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";

  /**
   * ⚠️ 这一块试了三版才对，记在这里省后人一遍：
   *
   * v1「让 altModel 的 fetch 返 HTTP 500」——**超时 5s**。chatNonEmpty 逐档
   *    try/catch 把 500 吞掉，转去走「空响应降级重试」，得到的不是干净的失败。
   * v2「让 altModel 的 fetch 直接 throw」——**超时 5s（实测 38s / 13 次请求）**。
   *    抛异常同样进降级链，而且深克隆会跑多轮，一次失败把整场拖满。
   *
   * 结论：**竞争段的 catch（427-428）在纯网络故障下极难干净触发**，
   * 因为降级链会把异常吃掉再重试。真正稳定的入口是「业务层失败」——
   * 让 alt 候选的质检返回 FAIL，而不是让网关挂掉。
   */
  it("alt 候选质检 FAIL + 编造嫌疑 → 仍交付主候选稿，note 里两个候选都有分", async () => {
    let n = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        n++;
        const body = JSON.parse(init?.body ?? "{}") as {
          model?: string;
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) {
          // alt 候选没过检，主候选过检
          return body.model === ALT
            ? okJson({
                choices: [
                  {
                    message: {
                      content: "FAIL\n1. 编造了原文中不存在的量子纠缠实验\n2. 结构与原文差异过大",
                    },
                  },
                ],
              })
            : okJson({ choices: [{ message: { content: "PASS" } }] });
        }
        if (sys.includes("事实核查员"))
          return okJson({ choices: [{ message: { content: '{"fabrications":[]}' } }] });
        if (sys.includes("改写专家"))
          return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
        return okJson({ choices: [{ message: { content: "句长过于均匀\n15" } }] });
      }),
    );
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "test-key",
      altModel: ALT,
      strictFidelity: true,
    };
    const r = await humanizeViaApiDeep(TEXT, cfg, undefined, 10, 1, 0.6);
    // 一个候选没过检，整场仍然交付了主候选的稿子 —— 失败被隔离
    expect((r as { text?: string }).text ?? "").not.toBe("");
    // 两个候选都进了评分序列（note 里两个 tag 都有分）
    expect(r.note).toContain("双模型竞争");
    expect(r.note).toContain(`${ALT}#2`);
    expect(r.roundScores.length).toBeGreaterThan(0);
    expect(n).toBeGreaterThan(1);
  });
});

describe("并发任务调用预算隔离", () => {
  it("两个任务各自只拿到一次调用，后启动任务不能重置先启动任务的预算", async () => {
    const textA = "任务甲需要深度改写，并且保留原文中的事实与顺序。";
    const textB = "任务乙需要深度改写，并且保留原文中的事实与顺序。";
    const cfg = {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "test-key",
      maxApiCalls: 1,
      contestSamples: 1,
      altModel: "",
    };
    let rewriteCalls = 0;
    let totalCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        totalCalls++;
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages[0]?.content ?? "";
        if (sys.includes("改写专家")) {
          rewriteCalls++;
          return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
        }
        throw new Error("预算耗尽后不应再发起质检或评判");
      }),
    );

    const [a, b] = await Promise.all([runHumanize(textA, 0.6, cfg), runHumanize(textB, 0.6, cfg)]);
    expect(rewriteCalls).toBe(2);
    expect(totalCalls).toBe(2);
    expect(a.engine).toBe("llm");
    expect(b.engine).toBe("llm");
    expect(a.note).toContain("已达调用上限 1 次");
    expect(b.note).toContain("已达调用上限 1 次");
  });
});

describe("零可见字符的压缩率口径（目标行 192）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };

  it("原文全是空白字符 → shrinkRatio 定为 1，不产生 NaN/0", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        if (sys.includes("改写专家"))
          return okJson({ choices: [{ message: { content: GOOD_REWRITE } }] });
        return okJson({ choices: [{ message: { content: "句长过于均匀\n15" } }] });
      }),
    );
    const deep = await humanizeViaApiDeep("   ", cfg, undefined, 10, 4, 0.6);
    expect(deep.shrinkRatio).toBe(1); // 原文去空白后 0 字 → 行 192 直接返回 1
    expect(deep.text).toBe(GOOD_REWRITE);
  });
});

/* ─────────── 全链路失败时的对外契约（2026-10-05） ───────────
 *
 * 这条测的是一个**从未被测过的真实用户场景**：配了 Key 但网关全挂，
 * 用户点一次「深度去味」，最后看到什么？
 *
 * 探针实测出的关键事实（写在这里免得后人重走一遍）：
 *  ① chatNonEmpty（行 163-186）把每档的异常**全部吞掉**，全失败时返回
 *     {content:""}。因此**行 516-521 的 catch 在任何 HTTP 失败下都不可达**——
 *     连 BudgetStoppedError 也在 180 的 catch 里被吞了。行 517-521 是死分支。
 *  ② 所以全链路失败的正确出口是行 544 的「模型返回空内容」，
 *     用户看到的是可操作提示（换模型/提 token 预算），不是空稿也不是原始网络错误。
 *  ③ 失败桩必须用 HTTP 401 而不是 fetch 抛异常：后者会走 llm-chat 的
 *     2s+5s+12s 真实退避 sleep（行 107-110），一条用例等 19 秒直接超时。
 *     401 只触发换 Key，单 Key 池零等待。 */
describe("全链路失败时的对外契约（探针实证：行 517-521 是死分支）", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };

  it("改写请求全部 401 → 抛可读提示，不静默返回空稿", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("改写专家")) return new Response("unauthorized", { status: 401 });
        if (sys.includes("质检员")) return okJson({ choices: [{ message: { content: "PASS" } }] });
        return okJson({ choices: [{ message: { content: "句长过于均匀\n15" } }] });
      }),
    );
    // 契约：抛出的必须是「可操作提示」，而不是空稿（用户看不出发生了什么）
    const run = () =>
      humanizeViaApiDeep(
        "值得注意的是，人工智能正在深刻地改变着我们的生活方式。",
        cfg,
        undefined,
        10,
        4,
        0.6,
      );
    await expect(run()).rejects.toThrow(/空内容|回退本地引擎/);
    // 2026-11-05：401 这类网关失败不能被伪装成「思考预算耗尽」，现场必须带状态码
    let msg = "";
    try {
      await run();
    } catch (e) {
      msg = (e as Error).message;
    }
    expect(msg).toContain("401");
  });
});

describe("emptyContentError（空内容错误要带真实网关原因）", () => {
  it("没有失败原因时沿用旧提示", () => {
    const m = emptyContentError().message;
    expect(m).toContain("模型返回空内容");
    expect(m).toContain("思考型模型 token 预算耗尽");
    expect(m).not.toContain("网关失败");
  });

  it("有 429/超时原因时写进错误，而不是让玩家猜", () => {
    const m = emptyContentError("API 返回 429（网关限流）").message;
    expect(m).toContain("模型返回空内容");
    expect(m).toContain("网关失败");
    expect(m).toContain("429");
  });

  it("超长原因截断，避免把整个响应体刷进日志", () => {
    const m = emptyContentError("x".repeat(500)).message;
    expect(m.length).toBeLessThan(300);
  });
});

describe("LLM 层边角：空样例与缺省参数", () => {
  const cfg = { ...DEFAULT_API, enabled: true, apiKey: "test-key" };

  /** 声线样本（>100 可见字符，短路/长句混排） */
  const VOICE_SAMPLE =
    "我写东西不太讲究结构，想到哪写到哪。句子一会儿长一会儿短，偶尔还会冒出一句特别短的，自己看着顺眼就行。" +
    "有时候一句话能绕好几个弯，把前因后果都塞进去。说白了就是随性，写多了自然知道哪里该停，差不多就这样。";

  it("声线样本：达门槛注入画像指令（含标点覆盖声明）；过短/空白不注入且逐字等价于未设样本", () => {
    const p = buildSystemPrompt({ ...cfg, voiceSample: VOICE_SAMPLE }, 0.6);
    expect(p).toContain("声线样本");
    expect(p).toContain("覆盖");
    expect(p).toContain("样本节选");

    const short = buildSystemPrompt({ ...cfg, voiceSample: "太短。" }, 0.6);
    expect(short).not.toContain("声线样本");
    expect(short).toBe(buildSystemPrompt(cfg, 0.6));
    expect(buildSystemPrompt({ ...cfg, voiceSample: "   " }, 0.6)).toBe(
      buildSystemPrompt(cfg, 0.6),
    );
  });

  it("编造否决错误没有样例时也不炸（消息如实写 0 处）", () => {
    const err = new FabricationVetoError([]);
    expect(err.name).toBe("FabricationVetoError");
    expect(err.message).toContain("0 处");
    expect(Array.isArray(err.fabrications)).toBe(true);
    expect(err.fabrications.length).toBe(0);
  });

  it("系统提示词不传 sourceText 与传空串等价 —— 缺省不该改变行为", () => {
    expect(buildSystemPrompt(cfg, 0.5)).toBe(buildSystemPrompt(cfg, 0.5, ""));
  });
});

/**
 * v0.9.55 竞品吸收（四）：回译洗稿（lynote-ai 的"中→外→中"思路）。
 * 契约：默认关=行为不变；开启后收尾多跑两跳且不计分；三道防线
 * （非中文跳过 / 本地保真弃用 / 严格保真事实复核弃用）都只弃用不抛错。
 */
describe("回译洗稿（竞品吸收四）", () => {
  const TEXT = "值得注意的是，人工智能正在深刻地改变着我们的生活方式。";
  /** 兜底英文"译文"（内容不重要，测试只看通道与稿件流向） */
  const EN_OUT =
    "A few years back, hardly anyone used tools like these; today it is a different story, worth a slow look.";

  /**
   * 多角色桩：翻译/回译/事实核查/质检/改写/评判按 system 提示词分流。
   * 事实核查通道按次数：第 1 次（候选期）恒干净；后续按配置给（回译复核 / 终审各占一次）。
   */
  function stubBackTranslate(opts?: {
    backZh?: string;
    finalFab?: string;
    rewrite?: string;
    enEmpty?: boolean;
    zhEmpty?: boolean;
    fabChannelBroken?: boolean;
  }) {
    const calls: string[] = [];
    let fabCalls = 0;
    const ok = (content: string) =>
      new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    const fetch = vi.fn(async (_url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as {
        messages: { role: string; content: string }[];
      };
      const sys = body.messages?.[0]?.content ?? "";
      if (sys.includes("双语翻译引擎")) {
        calls.push("to-en");
        return ok(opts?.enEmpty ? "" : EN_OUT);
      }
      if (sys.includes("回译洗稿")) {
        calls.push("to-zh");
        return ok(opts?.zhEmpty ? "" : (opts?.backZh ?? GOOD_REWRITE));
      }
      if (sys.includes("事实核查员")) {
        calls.push("fab");
        fabCalls++;
        if (fabCalls === 2 && opts?.fabChannelBroken) return ok("我不是 JSON");
        // 第 3 次起是终审（回译稿被弃用时终审对象是原最优稿，必须干净）
        const payload = fabCalls === 2 ? opts?.finalFab : undefined;
        return ok(payload ?? JSON.stringify({ fabrications: [] }));
      }
      if (sys.includes("质检员")) {
        calls.push("qc");
        return ok("PASS");
      }
      if (sys.includes("改写专家")) {
        calls.push("rewrite");
        return ok(opts?.rewrite ?? GOOD_REWRITE);
      }
      calls.push("judge");
      return ok("句长过于均匀\n35");
    });
    vi.stubGlobal("fetch", fetch);
    return calls;
  }

  const BT = { ...DEFAULT_API, enabled: true, apiKey: "test-key", backTranslation: true };

  it("开启：收尾多跑两跳并采用回译稿，note 如实说明；关闭：零额外调用", async () => {
    const on = stubBackTranslate();
    const deep = await humanizeViaApiDeep(TEXT, BT, undefined, 10, 1, 0.6);
    expect(deep.text).toBe(GOOD_REWRITE);
    expect(on.filter((c) => c === "to-en").length).toBe(1);
    expect(on.filter((c) => c === "to-zh").length).toBe(1);
    expect(deep.note).toContain("回译洗稿已采用");

    const off = stubBackTranslate();
    const plain = await humanizeViaApiDeep(
      TEXT,
      { ...BT, backTranslation: false },
      undefined,
      10,
      1,
      0.6,
    );
    expect(off).not.toContain("to-en");
    expect(plain.note).not.toContain("回译洗稿");
  });

  it("本地保真复核不过（回译新增原文没有的数字）→ 弃用并说明，保留原最优稿", async () => {
    stubBackTranslate({
      backZh: "时间往前倒几年，这类工具还没几个人用，现在情况已经完全不一样了，约 42% 的人在用。",
    });
    const deep = await humanizeViaApiDeep(TEXT, BT, undefined, 10, 1, 0.6);
    expect(deep.text).toBe(GOOD_REWRITE); // 未被回译稿接管
    expect(deep.note).toContain("回译洗稿未采用");
    expect(deep.note).toContain("本地保真复核不过");
  });

  it("非中文为主的原文跳过回译：中→英→中会改变语言本身", async () => {
    // 术语密集型原文（过候选门槛：数字与英文术语都保留），但中文字符占比 <50%
    const calls = stubBackTranslate({
      rewrite: "GPT-4 和 Claude 3.5 这两款放在一起比，差别其实挺明显，选哪个看你要什么。",
    });
    const deep = await humanizeViaApiDeep("GPT-4 与 Claude 3.5 对比", BT, undefined, 10, 1, 0.6);
    expect(calls).not.toContain("to-en");
    expect(deep.note).toContain("原文非中文为主");
  });

  it("预算已尽：跳过回译，不追加调用", async () => {
    const calls = stubBackTranslate();
    const deep = await humanizeViaApiDeep(TEXT, { ...BT, maxApiCalls: 3 }, undefined, 10, 1, 0.6);
    expect(calls).not.toContain("to-en");
    expect(deep.note).toContain("预算已尽");
  });

  it("严格保真：回译稿事实复核有编造 → 弃用回译稿（不抛错，正常交付原稿）", async () => {
    // fab 第 1 次=候选期（干净）；第 2 次=回译复核（有编造）；第 3 次=终审（干净）
    stubBackTranslate({ finalFab: JSON.stringify({ fabrications: ["凭空来的例子"] }) });
    const deep = await humanizeViaApiDeep(
      TEXT,
      { ...BT, strictFidelity: true },
      undefined,
      10,
      1,
      0.6,
    );
    expect(deep.text).toBe(GOOD_REWRITE);
    expect(deep.note).toContain("回译洗稿未采用");
    expect(deep.note).toContain("事实复核发现");
  });

  it("翻译通道空产出（降级重试亦空）→ 跳过并说明，不发回译跳", async () => {
    const calls = stubBackTranslate({ enEmpty: true });
    const deep = await humanizeViaApiDeep(TEXT, BT, undefined, 10, 1, 0.6);
    expect(deep.text).toBe(GOOD_REWRITE);
    expect(calls).not.toContain("to-zh");
    expect(deep.note).toContain("翻译通道无产出");
  });

  it("回译通道空产出 → 跳过并说明，保留原稿", async () => {
    const calls = stubBackTranslate({ zhEmpty: true });
    const deep = await humanizeViaApiDeep(TEXT, BT, undefined, 10, 1, 0.6);
    expect(calls).toContain("to-zh");
    expect(deep.text).toBe(GOOD_REWRITE);
    expect(deep.note).toContain("回译通道无产出");
  });

  it("严格保真：回译复核通道异常（模型没给 JSON）→ 疑点未排除即弃用", async () => {
    stubBackTranslate({ fabChannelBroken: true });
    const deep = await humanizeViaApiDeep(
      TEXT,
      { ...BT, strictFidelity: true },
      undefined,
      10,
      1,
      0.6,
    );
    expect(deep.text).toBe(GOOD_REWRITE);
    expect(deep.note).toContain("事实复核未能完成");
  });

  it("空原文（可见字符 0）：回译守卫直接跳过，不发任何翻译调用", async () => {
    const calls = stubBackTranslate();
    const deep = await humanizeViaApiDeep("", BT, undefined, 10, 1, 0.6);
    expect(calls).not.toContain("to-en");
    expect(deep.note).toContain("原文非中文为主");
  });
});

/**
 * v0.9.77：数字保真接进深度模式。
 *
 * 写这三条用例时先被事实打了一次脸：深度模式的**本地质检**本来就有一条
 * 「数字 X 出现次数减少（1→0）」的检查，丢数字的候选根本走不到交付
 * （`各轮质检均未通过（数字 126.75 出现次数减少（1→0））`）。
 * 所以深度模式的真实契约是"**不会交付丢数字的稿**"，而不是"交付了再提示"。
 *
 * 那 deliver 里的守卫还有什么用？两点：① 回译洗稿那一轮是**在质检之后**才改写的，
 * 它引入的数字丢失没有经过 QC；② 严格保真时把这件事升级成与编造同级的否决。
 */
describe("数字保真（深度模式，v0.9.77）", () => {
  const TEXT =
    "报告期内，公司实现营业收入 48.62 亿元，同比增长 12.7%，期末总资产达到 126.75 亿元。";
  /** 丢了 126.75 —— 模拟实测里"整句连数字一起删" */
  const LOSSY = "报告期内，公司营业收入 48.62 亿元，同比增长 12.7%，整体规模继续扩大。";
  /** 数字都在，只是换了句式与位置 */
  const KEEP = "报告期内营收 48.62 亿元、同比 +12.7%；期末总资产 126.75 亿元。";

  function stubDeep(outText: string) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        const ok = (content: string) =>
          new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        if (sys.includes("事实核查员")) return ok(JSON.stringify({ fabrications: [] }));
        if (sys.includes("质检员")) return ok("PASS");
        if (sys.includes("改写专家")) return ok(outText);
        return ok("句长过于均匀\n15");
      }),
    );
  }

  it("严格保真：丢数字的稿不会交付（错误里点名缺了哪个数字）", async () => {
    stubDeep(LOSSY);
    await expect(
      humanizeViaApiDeep(
        TEXT,
        { ...DEFAULT_API, enabled: true, apiKey: "k", strictFidelity: true },
        undefined,
        10,
        2,
        0.6,
      ),
    ).rejects.toThrow(/126\.75/);
  });

  it("非严格：同样不会交付（本地质检先把关，不靠事后提示）", async () => {
    stubDeep(LOSSY);
    await expect(
      humanizeViaApiDeep(
        TEXT,
        { ...DEFAULT_API, enabled: true, apiKey: "k" },
        undefined,
        10,
        2,
        0.6,
      ),
    ).rejects.toThrow(/质检|126\.75/);
  });

  it("数字都在（只是换了位置与句式）：正常交付且不报数字告警", async () => {
    stubDeep(KEEP);
    const deep = await humanizeViaApiDeep(
      TEXT,
      { ...DEFAULT_API, enabled: true, apiKey: "k" },
      undefined,
      10,
      2,
      0.6,
    );
    expect(deep.text).toBe(KEEP);
    expect(deep.note).not.toContain("产出缺少原文中的数字");
  });
});

describe("pinDirectiveBlock（v0.9.89 事实钉住 LLM 指令）", () => {
  it("count<=0 不注入；正数给出逐字保留硬指令", () => {
    expect(pinDirectiveBlock(0)).toBe("");
    expect(pinDirectiveBlock(undefined)).toBe("");
    const s = pinDirectiveBlock(2);
    expect(s).toContain("2 个");
    expect(s).toContain("⟦逐字保留0⟧");
    expect(s).toContain("不得改写");
  });
});

describe("--api 单轮多候选采样择优（2026-12-19）", () => {
  const cfg = {
    ...DEFAULT_API,
    enabled: true,
    apiKey: "test-key",
    maxApiCalls: 0,
    strictFidelity: false,
    deepMode: false,
  };
  const text = "值得注意的是，人工智能很重要。";
  // 改写稿保留原文全部实词（过本地硬门槛），只删套话引导词；无数字/专名避免触发逐字保留标记。
  const GOOD = "时间往前倒几年，这类工具还没几个人用，现在情况已经完全不一样了，值得慢慢琢磨。";
  const contestFetch = () => {
    let n = 0;
    const f = vi.fn(async (_url: string, init?: { body?: string }) => {
      n++;
      const body = JSON.parse(init?.body ?? "{}") as {
        messages: { role: string; content: string }[];
      };
      const sys = body.messages?.[0]?.content ?? "";
      const j = (content: string) => okJson({ choices: [{ message: { content } }] });
      if (sys.includes("质检员")) return j("PASS");
      if (sys.includes("改写专家") || sys.includes("书面") || sys.includes("去味")) return j(GOOD);
      return j("句长过于均匀\n35");
    });
    return { fetch: f, count: () => n };
  };

  it("pickBestContest：只认质检通过且有分的稿，取最低分；全不合格返回 null", () => {
    const c = (index: number, qcPass: boolean, score: number | null) => ({
      index,
      text: `稿${index}`,
      qcPass,
      score,
    });
    expect(pickBestContest([c(0, true, 35), c(1, true, 12), c(2, false, 5)])?.index).toBe(1);
    // 未过质检的稿分数再低也不能赢（5 分那稿 qcPass=false）
    expect(pickBestContest([c(0, false, 5), c(1, true, 40)])?.index).toBe(1);
    expect(pickBestContest([c(0, false, 5), c(1, true, null)])).toBeNull();
    expect(pickBestContest([c(0, true, 30), c(1, true, 30)])?.index).toBe(0); // 同分取靠前，可复现
    expect(pickBestContest([])).toBeNull();
  });

  it("contestSamples=1 走旧路径：runHumanize 不产出 contest 字段、不调多候选", async () => {
    const { fetch, count } = contestFetch();
    vi.stubGlobal("fetch", fetch);
    const r = await runHumanize(text, 0.6, { ...cfg, contestSamples: 1 });
    expect(r.contest).toBeUndefined();
    expect(r.engine).toBe("llm");
    expect(count()).toBeGreaterThan(0);
  });

  it("contestSamples=3：产出 contest 字段，选中稿质检通过、note 标记选中序号", async () => {
    const { fetch } = contestFetch();
    vi.stubGlobal("fetch", fetch);
    const r = await runHumanize(text, 0.6, { ...cfg, contestSamples: 3 });
    expect(r.contest).toBeDefined();
    expect(r.contest!.candidates.length).toBe(3);
    expect(r.contest!.picked.qcPass).toBe(true);
    expect(r.contest!.picked.score).not.toBeNull();
    expect(r.note).toContain("单轮多候选择优");
    expect(r.note).toContain("3 稿");
    expect(r.engine).toBe("llm");
  });

  it("多候选调用数 > 单候选（同 mock，N 路各自改写+质检+评分）", async () => {
    const a = contestFetch();
    vi.stubGlobal("fetch", a.fetch);
    await runHumanize(text, 0.6, { ...cfg, contestSamples: 1 });
    const n1 = a.count();
    vi.unstubAllGlobals();
    const b = contestFetch();
    vi.stubGlobal("fetch", b.fetch);
    await runHumanize(text, 0.6, { ...cfg, contestSamples: 3 });
    const n3 = b.count();
    expect(n3).toBeGreaterThan(n1);
  });
});

describe("LLM 自动预算出口质量闸（v0.9.103）", () => {
  it("LLM 与本地回退都不如原文时，保留原文", async () => {
    const input =
      "团队围绕增长目标，持续赋能业务协同，构建闭环链路，沉淀可复用的方法，提升整体势能。同时保持务实。";
    const aiHeavy =
      "在当今快速变化的时代，团队围绕增长目标，持续赋能业务协同，构建高效闭环链路，沉淀可复用的方法论，对齐关键抓手，提升整体势能，形成可复制的增长飞轮。";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("改写专家"))
          return okJson({ choices: [{ message: { content: aiHeavy } }] });
        return okJson({ choices: [{ message: { content: "PASS" } }] });
      }),
    );
    const r = await runHumanize(input, 0.6, {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "test-key",
      autoLlmBudget: true,
      deepMode: false,
      strictFidelity: false,
      maxApiCalls: 1,
    });
    expect(r.engine).toBe("passthrough");
    expect(r.usedApi).toBe(false);
    expect(r.note).toContain("保留原文");
  });

  it("代理分没升、但 detectAI 明显上升时，也回退本地", async () => {
    const input =
      "数字化时代，企业必须构建高效协同的组织体系，持续赋能业务增长。首先，完善制度流程；其次，加强能力建设；最后，通过数据驱动实现闭环管理，提升整体竞争力。";
    const aiHeavy =
      "数字化时代，企业必须构建高效协同的组织体系，持续赋能业务增长。企业应首先完善制度流程，其次加强能力建设，最后通过数据驱动实现闭环管理，提升整体竞争力。";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: { body?: string }) => {
        const body = JSON.parse(init?.body ?? "{}") as {
          messages: { role: string; content: string }[];
        };
        const sys = body.messages?.[0]?.content ?? "";
        if (sys.includes("改写专家"))
          return okJson({ choices: [{ message: { content: aiHeavy } }] });
        return okJson({ choices: [{ message: { content: "PASS" } }] });
      }),
    );
    const r = await runHumanize(input, 0.9, {
      ...DEFAULT_API,
      enabled: true,
      apiKey: "test-key",
      autoLlmBudget: true,
      deepMode: false,
      strictFidelity: false,
      maxApiCalls: 2,
      maxWaitSeconds: 150,
    });
    expect(r.engine).toBe("local");
    expect(r.usedApi).toBe(false);
    expect(r.note).toContain("LLM 稿变差");
    expect(r.note).toContain("检测 58→66");
  });
});

describe("AMD 自动预算按体裁路由（2026-12-28）", () => {
  const C13 =
    "按照以下步骤完成设备的首次配置：第一步，长按机身右侧的电源键 3 秒，直至指示灯呈蓝色常亮状态。第二步，打开手机端的「智联」App，点击首页右下角的【添加设备】按钮，允许应用获取蓝牙权限。第三步，在可用设备列表中选择「X200-XXXXX」，输入家庭 Wi-Fi 密码后点击【确定】。第四步，等待约 20 秒，界面提示绑定成功即可开始使用。需要注意的是，若指示灯转为红色闪烁，请同时按住音量键与电源键 8 秒以恢复出厂设置，该操作不会清除云端数据。";
  const GENERAL =
    "团队围绕增长目标，持续梳理业务协同的链路，沉淀可复用的方法，并把阶段结果同步给相关同事，方便后续复盘和调整。";

  function routeFetch(models: string[]) {
    const base = rolePlayFetch();
    const baseFetch = base.fetch as unknown as (
      url: string,
      init?: { body?: string },
    ) => Promise<Response>;
    return vi.fn(async (url: string, init?: { body?: string }) => {
      const body = JSON.parse(init?.body ?? "{}") as {
        model?: string;
        messages?: { content?: string }[];
      };
      const sys = body.messages?.[0]?.content ?? "";
      if (sys.includes("改写专家") && body.model) models.push(body.model);
      return baseFetch(url, init);
    });
  }

  it("步骤说明 → DeepSeek，即使当前选的是 Qwen", async () => {
    const models: string[] = [];
    vi.stubGlobal("fetch", routeFetch(models));
    const r = await runHumanize(C13, 0.7, {
      ...DEFAULT_API,
      enabled: true,
      baseUrl: AMD_ENDPOINT,
      apiKey: "test-key",
      model: AMD_QWEN_MODEL,
      autoLlmBudget: true,
      deepMode: false,
      strictFidelity: false,
      maxApiCalls: 1,
      maxWaitSeconds: 150,
    });
    expect(models[0]).toBe(AMD_MODEL);
    expect(r.note).toContain("模型路由：步骤说明");
  });

  it("当前已是 DeepSeek 时，步骤说明仍标记路由", async () => {
    const models: string[] = [];
    vi.stubGlobal("fetch", routeFetch(models));
    const r = await runHumanize(C13, 0.7, {
      ...DEFAULT_API,
      enabled: true,
      baseUrl: AMD_ENDPOINT,
      apiKey: "test-key",
      model: AMD_MODEL,
      autoLlmBudget: true,
      deepMode: false,
      strictFidelity: false,
      maxApiCalls: 1,
      maxWaitSeconds: 150,
    });
    expect(models[0]).toBe(AMD_MODEL);
    expect(r.note).toContain("模型路由：步骤说明");
  });

  it("普通文本 → Qwen，即使当前选的是 DeepSeek；并标记模型路由", async () => {
    const models: string[] = [];
    vi.stubGlobal("fetch", routeFetch(models));
    const r = await runHumanize(GENERAL, 0.7, {
      ...DEFAULT_API,
      enabled: true,
      baseUrl: AMD_ENDPOINT,
      apiKey: "test-key",
      model: AMD_MODEL,
      autoLlmBudget: true,
      deepMode: false,
      strictFidelity: false,
      maxApiCalls: 1,
      maxWaitSeconds: 150,
    });
    expect(models[0]).toBe(AMD_QWEN_MODEL);
    expect(r.note).toContain("模型路由：通用文本");
  });

  it("关掉自动预算时保持用户选的模型，不路由", async () => {
    const models: string[] = [];
    vi.stubGlobal("fetch", routeFetch(models));
    await runHumanize(GENERAL, 0.7, {
      ...DEFAULT_API,
      enabled: true,
      baseUrl: AMD_ENDPOINT,
      apiKey: "test-key",
      model: AMD_MODEL,
      autoLlmBudget: false,
      deepMode: false,
      strictFidelity: false,
      maxApiCalls: 1,
      maxWaitSeconds: 150,
    });
    expect(models[0]).toBe(AMD_MODEL);
  });

  it("API 关闭时不显示模型路由", async () => {
    const models: string[] = [];
    vi.stubGlobal("fetch", routeFetch(models));
    const r = await runHumanize(C13, 0.7, {
      ...DEFAULT_API,
      enabled: false,
      baseUrl: AMD_ENDPOINT,
      apiKey: "test-key",
      model: AMD_MODEL,
      autoLlmBudget: true,
      deepMode: false,
      strictFidelity: false,
      maxApiCalls: 1,
      maxWaitSeconds: 150,
    });
    expect(models).toHaveLength(0);
    expect(r.note).not.toContain("模型路由");
  });
});

describe("约束优先级总纲（2026-12-19，blader/op7418 竞品吸收）", () => {
  const src = "这是关于延长开放时间的通知，请各部门按计划执行。";
  it("默认关：系统提示词不含总纲，行为不变", () => {
    const p = buildSystemPrompt(DEFAULT_API, 0.6, src);
    expect(p).not.toContain("改写约束的优先级");
    expect(p).not.toContain("低优先级不得覆盖高优先级");
  });
  it("开启：总纲置于 base 之后、具体战术之前，且声明保真最高优先级", () => {
    const p = buildSystemPrompt({ ...DEFAULT_API, priorityPreamble: true }, 0.6, src);
    expect(p).toContain("改写约束的优先级");
    expect(p).toContain("低优先级不得覆盖高优先级");
    expect(p).toContain("可能/尚未确认/计划");
    // 总纲必须在具体战术（styleDirective 的内容）之前
    expect(p.indexOf("改写约束的优先级")).toBeLessThan(p.indexOf("文风要求（平实书面）"));
  });
});
