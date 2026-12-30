/**
 * 可选 API 适配器（OpenAI 兼容）· 统一入口
 * 默认不开启；用户填了 baseUrl / apiKey / model 才走 LLM 去味，
 * 失败自动回退本地引擎。所有配置只存在本地，不上传。
 *
 * v0.3 深度去味；v0.5 长文分块。实现已按域拆分到同目录各模块，
 * 本文件保留统一再导出与 runHumanize 分发入口。
 */

export * from "./llm-config";
export * from "./llm-prompts";
export * from "./llm-chat";
export * from "./llm-chunk";
export * from "./llm-quality";
export * from "./llm-humanize";
export * from "./llm-judge";

import { humanize, aiScore, checkFidelityLocal, crossChunkCleanup } from "../engine/humanize";
import { detectAI } from "../engine/detector";
import { humanizeBestOf, type BestOfResult } from "../engine/humanize-bestof";
import { numericFidelityWarning } from "../engine/number-fidelity";
import { aggregateStages, type PipelineTrace } from "../engine/pipeline-trace";
import type { StageTrace } from "../engine/humanize-primitives";
import {
  ApiConfig,
  DEEP_MAX_ROUNDS,
  DEEP_TARGET_SCORE,
  effectiveKeys,
  withApiBudget,
} from "./llm-config";
import { routeAmdModel } from "./model-route";
import { CHUNK_THRESHOLD, splitIntoSectionChunks } from "./llm-chunk";
import {
  humanizeViaApi,
  humanizeViaApiWithContest,
  humanizeViaApiDeep,
  humanizeLongSelective,
  type LongSelectiveOutcome,
  type ContestOutcome,
  buildSystemPrompt,
  FabricationVetoError,
} from "./llm-humanize";
import { chat, resetApiCallCount } from "./llm-chat";
import { chooseQualityCandidate, LLM_SCORE_REGRESSION_THRESHOLD } from "./llm-quality-gate";
import { errMsg } from "./llm-judge";
import { shouldDetemplate } from "./llm-prompts";
import {
  DETEMPLATE_SHRINK_FLOOR,
  llmOutputIssues,
  type LlmOutputGuardOptions,
} from "./llm-output-guard";
import {
  fabricationReview,
  semanticSpecificityIssues,
  semanticAdditionIssues,
} from "./llm-quality";
import { restoreMixedSpacing } from "../engine/humanize-shuffle.ts";

/** 实际产出这一稿的引擎。`usedApi` 只回答"有没有调用过 API"，
 *  分块路径里单块失败会本地补位而 usedApi 仍为 true——它不足以说明
 *  用户手上这稿是谁写的，而深度模式失败回退时恰恰必须说清这件事。 */
export type HumanizeEngine = "llm" | "local" | "mixed" | "passthrough";

export interface RunResult {
  text: string;
  before: ReturnType<typeof aiScore>;
  after: ReturnType<typeof aiScore>;
  usedApi: boolean;
  /** 交付稿的真实来源 */
  engine: HumanizeEngine;
  /** 降级原因（人读文案，供 UI 与历史留痕）；全程走 LLM 时为空 */
  degrade: string[];
  note: string;
  /** 深度模式各轮评分 */
  roundScores: number[];
  /** 多候选择优信息（仅本地引擎路径有） */
  bestOf?: Pick<BestOfResult, "tried" | "rejected" | "seed" | "keptOriginal" | "lowBenefit">;
  /** --api 单轮多候选采样择优（contestSamples≥2 时才有）：选中第几稿、各稿质检与评分 */
  contest?: Pick<ContestOutcome, "picked" | "candidates">;
  /** v0.9.4 P2 压缩率（去空白产出/原文，仅 API 路径）：UI 知情用 */
  shrinkRatio?: number;
  /** v0.9.94 长文段落级定向去模板：命中/改写段数（仅长文单轮路径有） */
  longSelective?: Pick<
    LongSelectiveOutcome,
    | "totalCandidates"
    | "hits"
    | "changed"
    | "skipped"
    | "retried"
    | "secondWaveHits"
    | "secondWaveChanged"
    | "aggressiveApplied"
  >;
  /**
   * v0.9.47 流水线 trace：本地引擎逐步骤的真实执行记录。
   *
   * 仅本地引擎路径有（LLM 路径的执行过程发生在远端，本地无法逐步记录；
   * 多候选择优模式也不产出——那是 N 个候选并行跑，逐步骤记录会混成一本糊涂账）。
   * 为 undefined 时 UI 不显示追踪面板，而不是显示一条假的。
   */
  trace?: PipelineTrace;
}

/** 本地引擎选项：多候选择优 */
export interface LocalOptions {
  onCandidate?: (position: number, total: number) => void;
  bestOf?: boolean;
  candidates?: number;
  /** v0.9.82：受限句序重排（默认关；与 CLI --structural / MCP structural 同一开关） */
  structural?: boolean;
  /** 严格保真兜底：关闭自问自答等新增表达。 */
  conservative?: boolean;
  /** v0.9.120：声线样本——本地引擎按画像调整句长/起伏目标与破折号、省略号上限。 */
  voiceSample?: string;
}

/** 本地引擎统一出口：按是否开启择优分流（API 失败回退同样尊重该设置） */
function runLocal(
  text: string,
  intensity: number,
  enhancementMode: boolean | undefined,
  genre: "main" | "narrative" | "dialogue" | "humanHand" | undefined,
  style: ApiConfig["style"],
  local?: LocalOptions,
  collectTrace?: boolean,
): {
  text: string;
  after: ReturnType<typeof aiScore>;
  bestOf: RunResult["bestOf"];
  trace?: PipelineTrace;
} {
  if (local?.bestOf) {
    const r = humanizeBestOf(text, {
      intensity,
      enhancementMode,
      style,
      genre,
      candidates: local.candidates,
      onCandidate: local.onCandidate,
      structural: local.structural,
      conservative: local.conservative,
      voiceSample: local.voiceSample,
    });
    // 多候选择优：N 个候选各自跑完整条流水线，逐步记录会互相穿插，
    // 这里刻意不产出 trace（UI 侧说明原因，而不是给一份会误导人的合并记录）
    return {
      text: r.text,
      after: r.after,
      bestOf: {
        tried: r.tried,
        rejected: r.rejected,
        seed: r.seed,
        keptOriginal: r.keptOriginal,
        lowBenefit: r.lowBenefit,
      },
    };
  }
  if (collectTrace) {
    const events: StageTrace[] = [];
    const out = humanize(text, {
      intensity,
      enhancementMode,
      style,
      genre,
      structural: local?.structural,
      conservative: local?.conservative,
      voiceSample: local?.voiceSample,
      onStage: (s: StageTrace) => events.push(s),
    });
    return {
      text: out,
      after: aiScore(out),
      bestOf: undefined,
      trace: aggregateStages(events, text.length, out.length),
    };
  }
  const out = humanize(text, {
    intensity,
    enhancementMode,
    style,
    genre,
    structural: local?.structural,
    conservative: local?.conservative,
    voiceSample: local?.voiceSample,
  });
  return { text: out, after: aiScore(out), bestOf: undefined };
}

interface LlmGuardResult {
  text: string;
  issues: string[];
  initialIssues: string[];
  repaired: boolean;
  repairError?: string;
}

export async function enforceLlmOutputGuard(
  original: string,
  candidate: string,
  cfg: ApiConfig,
  intensity: number,
  opts?: LlmOutputGuardOptions,
): Promise<LlmGuardResult> {
  const initialIssues = llmOutputIssues(original, candidate, opts);
  let text = candidate;
  let repaired = false;
  if (initialIssues.length) {
    try {
      const response = await chat(
        cfg,
        [
          { role: "system", content: buildSystemPrompt(cfg, intensity, original) },
          {
            role: "user",
            content:
              `下面这版改写未通过客观保真门禁，请只修复列出的问题，尽量保留其余改写。\n` +
              `问题清单：\n${initialIssues.map((issue) => `- ${issue}`).join("\n")}\n\n` +
              `数字缺失、新增或单位变化必须按原文恢复；语言漂移必须改回原文语言；引语、代码、标题、链接、表格和步骤必须保住原文内容与结构；大写缩写与技术标识符（如 API、QPS、user_id、torch.compile、Wi-Fi）不得丢失或改写；严重缩水或增殖必须恢复到合理篇幅；excessive-shrink 表示压缩过多，须对照原文补回被删的细节，但不得新增事实，也不得把已删掉的「首先/其次/最后」等排比骨架或空泛套话重新写回，补回时用自然句式表达；spacing-added 表示原文没有中英/中数空格排版，改写稿不得自行新增空格。control-token 表示混入了聊天模板控制标记（如 </think>、<|im_end|>），garbled-symbol 表示混入了乱码或异常符号（如 U+27E7），两者都必须删掉标记/符号并把该处恢复成通顺的正常文字；repeated-fragment 表示改写稿新增了重复残片（相邻位置重复出现同一段文字），必须只保留一份通顺表述。dangling-connective 表示删改序数式并列时只删了个别词，留下了语法残句（如「最重要的是一点……」），必须按原意把整句重写成主谓宾完整的通顺句子，不能只补两三个字或改成另一种病句。ai-meta-refusal 表示混入了「作为AI」「我无法改写」「以下是改写后的文本」等拒答或元话语，必须整段删掉只保留正文；markdown-bold-residue 表示原文没有 Markdown 粗体而改写稿新增了 ** 标记，去掉标记保留文字；truncated-ending 表示结尾被截断或丢了句末标点，按原文补完整；repetition 表示新增了重复整句或短语循环，只保留一份；over-edited 表示相对原文改动率超过回退线，须明显更贴近原文、保留原句结构与措辞，只改确有必要的 AI 痕迹，不得整段重写。\n` +
              `如有 fact-conflict，逐项恢复原文中的数字归属、完成状态、前后指代及段落间的因果和转折关系。如有 planned-action-lost，按原文恢复计划或拟议状态，不能改成已决定或已经发生。原文首行独立成行的标题（含通知、简报、报告等）须逐字保留，各条编号及顺序与原文一致。\n` +
              `若因 headings-changed / step-markers-changed 需要恢复标题或编号，只恢复标题/编号文字本身，保留已经改写好的正文，不得因此把全文回退成原文，也不得恢复已删掉的「首先/其次/最后/一是/二是」等排比与套话。\n` +
              `不要新增事实、例子、数据或观点，只输出修复后的全文。\n\n` +
              `【原文】\n${original}\n\n【待修复改写】\n${candidate}`,
          },
        ],
        { temperature: 0.2, maxTokens: 16000 },
      );
      if (!response.content.trim()) {
        return {
          text: original,
          issues: initialIssues,
          initialIssues,
          repaired: false,
          repairError: "模型无输出",
        };
      }
      text = crossChunkCleanup(restoreMixedSpacing(original, response.content));
      const remainingIssues = llmOutputIssues(original, text, opts);
      if (remainingIssues.length) {
        return {
          text: original,
          issues: remainingIssues,
          initialIssues,
          repaired: false,
          repairError: `修复稿仍未通过：${remainingIssues.join("；")}`,
        };
      }
      repaired = true;
    } catch (error) {
      return {
        text: original,
        issues: initialIssues,
        initialIssues,
        repaired: false,
        repairError: errMsg(error),
      };
    }
  }

  if (!cfg.strictFidelity || cfg.deepMode || text.trim() === original.trim()) {
    return { text, issues: [], initialIssues, repaired };
  }

  let semanticIssues = [
    ...semanticSpecificityIssues(original, text).map((issue) => `semantic-specificity:${issue}`),
    ...semanticAdditionIssues(original, text).map((issue) => `semantic-added:${issue}`),
  ];
  try {
    const fabs = await fabricationReview(original, text, cfg, true);
    semanticIssues = [
      ...new Set([...semanticIssues, ...fabs.map((fab) => `semantic-added:${fab}`)]),
    ];
  } catch (error) {
    const message = `semantic-review-error:${errMsg(error)}`;
    const issues = [...semanticIssues, message];
    return {
      text: original,
      issues,
      initialIssues: [...initialIssues, ...issues],
      repaired: false,
      repairError: "语义保真复核未能完成，严格模式拒绝交付",
    };
  }
  if (!semanticIssues.length) return { text, issues: [], initialIssues, repaired };

  try {
    const response = await chat(
      cfg,
      [
        {
          role: "system",
          content:
            buildSystemPrompt(cfg, intensity, original) +
            "\n\n【语义保真修复】只修下列内容性新增，不追降 AI 味。原文没有的观点、评价、建议、因果解释、使用体验和动作细节必须删除或改回原文已有信息；不要用另一处新增替换。",
        },
        {
          role: "user",
          content: `下面这版改写存在原文没有的内容性新增，请逐条修复：\n${semanticIssues
            .map((issue) => `- ${issue}`)
            .join(
              "\n",
            )}\n\n只输出修复后的全文。\n\n【原文】\n${original}\n\n【待修复改写】\n${text}`,
        },
      ],
      { temperature: 0.2, maxTokens: 16000 },
    );
    if (!response.content.trim()) {
      return {
        text: original,
        issues: semanticIssues,
        initialIssues: [...initialIssues, ...semanticIssues],
        repaired: false,
        repairError: "语义修复模型无输出",
      };
    }
    const fixed = crossChunkCleanup(restoreMixedSpacing(original, response.content));
    const remaining = [
      ...semanticSpecificityIssues(original, fixed).map((issue) => `semantic-specificity:${issue}`),
      ...semanticAdditionIssues(original, fixed).map((issue) => `semantic-added:${issue}`),
      ...(await fabricationReview(original, fixed, cfg, true)).map(
        (fab) => `semantic-added:${fab}`,
      ),
    ];
    const uniqueRemaining = [...new Set(remaining)];
    if (!uniqueRemaining.length) {
      return {
        text: fixed,
        issues: [],
        initialIssues: [...initialIssues, ...semanticIssues],
        repaired: true,
      };
    }
    return {
      text: original,
      issues: uniqueRemaining,
      initialIssues: [...initialIssues, ...semanticIssues],
      repaired: false,
      repairError: `语义修复后仍有新增：${uniqueRemaining[0]}`,
    };
  } catch (error) {
    return {
      text: original,
      issues: semanticIssues,
      initialIssues: [...initialIssues, ...semanticIssues],
      repaired: false,
      repairError: errMsg(error),
    };
  }
}

/** 统一分发：优先 API（深度/单轮），失败回退本地引擎 */
export async function runHumanize(
  text: string,
  intensity: number,
  cfgInput: ApiConfig,
  onProgress?: (round: number, score: number | null, stage?: string) => void,
  enhancementMode?: boolean,
  genre?: "main" | "narrative" | "dialogue" | "humanHand",
  local?: LocalOptions,
  /**
   * v0.9.47：收集本地引擎的流水线 trace（默认 false = 不收集，零开销）。
   * UI 要展示"引擎到底做了什么"时传 true；LLM 路径与择优模式不会产出。
   */
  collectTrace?: boolean,
): Promise<RunResult> {
  let cfg = withApiBudget(cfgInput);
  const route = routeAmdModel({
    text,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    autoLlmBudget: cfg.autoLlmBudget,
  });
  let routeNote = "";
  if (cfg.enabled && effectiveKeys(cfg).length > 0 && route.reason) {
    cfg = { ...cfg, model: route.model };
    // 路由到 Qwen 时必须显式关思考：开思考实测 5/6、平均 60 秒、1 篇超时；
    // 关思考 6/6、平均 6 秒。路由到 DeepSeek 时恢复其正常思考行为。
    cfg = { ...cfg, disableThinking: route.reason === "general" };
    routeNote =
      route.reason === "procedure"
        ? `模型路由：步骤说明 → ${route.model}`
        : `模型路由：通用文本 → ${route.model}`;
  }
  const before = aiScore(text);
  const routePrefix = routeNote ? `${routeNote} · ` : "";
  const strictLocal = cfg.strictFidelity ? { ...local, conservative: true } : local;
  // v0.9.4 P1 边界守卫：超短文本透传。实测「短。」发给 LLM 被当成用户指令，
  // 模型回复「好的，请把原文发给我」这类元话语并拿到 3 分"达标"——质检与评判
  // 都识别不了"答非所问"。10 字以内直接跳过 API 路径（本地引擎同样透传）。
  if (text.replace(/\s+/g, "").length < 10 && text.trim()) {
    return {
      text,
      before,
      after: before,
      usedApi: false,
      engine: "passthrough",
      degrade: [],
      note: "文本过短（去空白 <10 字），跳过去味",
      roundScores: [],
    };
  }
  let usedApi = false;
  let engine: HumanizeEngine = "local";
  const degrade: string[] = [];
  let note = "";
  let outText: string;
  let roundScores: number[] = [];
  let bestOf: RunResult["bestOf"];
  let shrinkRatio: number | undefined;
  let trace: PipelineTrace | undefined;
  let contestOutcome: ContestOutcome | undefined;

  if (cfg.enabled && effectiveKeys(cfg).length > 0) {
    try {
      // 长文分块（v0.5.0）：超阈值按段落切块逐块处理再拼接，避免长上下文中段质量衰减
      const visibleLen = text.replace(/\s/g, "").length;
      if (visibleLen > CHUNK_THRESHOLD) {
        outText = "";
        const chunks = splitIntoSectionChunks(text);
        const parts: string[] = [];
        const allScores: number[] = [];
        const allQc: boolean[] = [];
        let anyIssue = false;
        // 被本地引擎补位的块数：混拼时 usedApi 仍为 true，必须单独记账才说得清来源
        let localChunks = 0;
        // v0.8.6 调用预算跨块共享：整篇 reset 一次，各块累计计数，
        // maxApiCalls 语义从"每块一次"修正为"整篇一次"
        resetApiCallCount(cfg);
        let selectiveNote = "";
        let usedSelective = false;
        let selectiveOutcome: LongSelectiveOutcome | undefined;
        // v0.9.94：长文单轮优先段落级定向去模板（只改高模板段落，其余逐字保留）；
        // 没有命中高模板段或全部改写未过守卫时回退到原逐块处理。
        if (!cfg.deepMode && shouldDetemplate(cfg.style, intensity, text, true)) {
          const sel = await humanizeLongSelective(text, cfg, intensity);
          if (sel.hits > 0 && sel.changed > 0) {
            outText = sel.text;
            usedSelective = true;
            selectiveOutcome = sel;
            selectiveNote =
              ` · 段落定向去模板：命中 ${sel.hits}/${sel.totalCandidates} 段，改写 ${sel.changed} 段` +
              (sel.retried > 0 ? `（含返修 ${sel.retried} 段）` : "") +
              (sel.skipped.length ? `（跳过 ${sel.skipped.length} 段：${sel.skipped[0]}）` : "") +
              (sel.secondWaveHits > 0
                ? ` · 第二波补改：命中 ${sel.secondWaveHits} 段，改写 ${sel.secondWaveChanged} 段`
                : "");
          }
        }
        if (!usedSelective) {
          for (let i = 0; i < chunks.length; i++) {
            const stage = `块 ${i + 1}/${chunks.length} `;
            if (cfg.deepMode) {
              // 每块深度闭环但轮数收敛到 2（块多时控制总时长）；
              // budgetShared=true：不清零计数，块间继承已消耗预算
              try {
                const deep = await humanizeViaApiDeep(
                  chunks[i],
                  cfg,
                  (r, sc) => onProgress?.(r, sc, stage),
                  cfg.deepTargetScore ?? DEEP_TARGET_SCORE,
                  2,
                  intensity,
                  true,
                );
                parts.push(deep.text);
                allScores.push(...deep.roundScores);
                allQc.push(...deep.qcPassed);
                if (deep.qcIssues.length) anyIssue = true;
              } catch (e: unknown) {
                // 单块失败（如预算耗尽且该块零产出/各轮质检全挂）只回退该块本地引擎，
                // 不再让整篇抛错丢弃已完成块的 API 成果（v0.8.6 行为修正）
                // v0.9.5 P4：回退块强制温和档（≤0.5、不开本地）——深度稿是自然口语，
                // 全强度机械扰动产物（垫词/语气词/句序打乱）混进来是质量断崖
                // （s7 事故实测：后 1/3 出现"是啊/对哦"堆叠与断引用）。温和档只做
                // 套话与连接词清理，与 LLM 稿的风格落差最小。
                parts.push(humanize(chunks[i], { intensity: Math.min(intensity, 0.5) }));
                anyIssue = true;
                localChunks++;
                // v0.9.14：编造否决要说成"被拒收"，不是"API 失败"——两者对用户是完全
                // 不同的事实（一个是主动拦下有问题的稿，一个是通路坏了）
                degrade.push(
                  `第 ${i + 1}/${chunks.length} 块 ${
                    e instanceof FabricationVetoError ? "LLM 稿编造否决" : "LLM 未产出"
                  }，已由本地引擎温和档补位`,
                );
              }
            } else {
              parts.push(await humanizeViaApi(chunks[i], cfg, intensity, true));
            }
          }
          outText = parts.join("\n\n");
        }
        // 跨块反指纹清理：各块独立去味时"每块各出现一次"的垫词/破折号/段首过渡词
        // 在块边界会累积成新指纹——拼接后做全文级限额去重（零改写）
        outText = crossChunkCleanup(outText);
        usedApi = true;
        // 长文分块同样注入去模板化规则：单轮分块也挂 0.5 压缩率下限，
        // 防止逐块去模板时把整篇删过头（深度分块沿用 40% 口径）。
        const chunkGuardOpts: LlmOutputGuardOptions | undefined =
          !cfg.deepMode && shouldDetemplate(cfg.style, intensity, text, true)
            ? { minLengthRatio: DETEMPLATE_SHRINK_FLOOR }
            : undefined;
        const guarded = await enforceLlmOutputGuard(text, outText, cfg, intensity, chunkGuardOpts);
        outText = guarded.text;
        if (guarded.issues.length) {
          if (cfg.strictFidelity) {
            const r = runLocal(
              text,
              intensity,
              enhancementMode,
              genre,
              cfg.style,
              strictLocal,
              collectTrace,
            );
            outText = r.text;
            bestOf = r.bestOf;
            trace = r.trace;
            engine = "local";
            degrade.push(
              `LLM 保真否决：${guarded.initialIssues[0]}；定向修复失败（${guarded.repairError ?? "仍未通过"}） —— 整稿改由本地引擎产出`,
            );
            note = `LLM 稿未通过保真门禁（${guarded.initialIssues.join("；")}），严格模式已回退本地引擎稿`;
          } else {
            engine = "passthrough";
            shrinkRatio = 1;
            degrade.push(
              `LLM 保真否决：${guarded.initialIssues[0]}；定向修复失败（${guarded.repairError ?? "仍未通过"}） —— 已保留原文`,
            );
            note = `LLM 稿未通过保真门禁（${guarded.initialIssues.join("；")}）；定向修复失败（${guarded.repairError ?? "仍未通过"}），已保留原文`;
          }
          return {
            text: outText,
            before,
            after: aiScore(outText),
            usedApi,
            engine,
            degrade,
            note: routePrefix + (degrade.length ? `⚠️ ${degrade.join("；")}。` : "") + note,
            roundScores: allScores,
            bestOf,
            ...(selectiveOutcome ? { longSelective: selectiveOutcome } : {}),
          };
        }
        engine = localChunks === 0 ? "llm" : "mixed";
        const fid = checkFidelityLocal(text, outText);
        // v0.9.4 P2：整篇压缩率（含单块本地回退的混拼结果，按最终拼稿算）
        const rc = (s: string) => s.replace(/\s+/g, "").length;
        shrinkRatio = rc(text) > 0 ? +(rc(outText) / rc(text)).toFixed(2) : undefined;
        const shrinkNote =
          shrinkRatio !== undefined && shrinkRatio < 0.8
            ? ` · 字数压缩 ${Math.round((1 - shrinkRatio) * 100)}%`
            : "";
        note =
          `长文分块处理（${chunks.length} 块）` +
          selectiveNote +
          (allScores.length
            ? `：各块评分 ${allScores.map((x) => (x < 0 ? "失败" : x)).join("、")}`
            : "") +
          (allQc.length ? ` · 质检 ${allQc.filter(Boolean).length}/${allQc.length} 通过` : "") +
          (fid.pass ? "" : ` · ⚠️忠实度：${fid.problems[0]}`) +
          (anyIssue ? " · 部分块有未修复质检问题" : "") +
          shrinkNote +
          (guarded.repaired ? ` · 保真修复 1 次（${guarded.initialIssues[0]}）` : "");
        // v0.8.6 LLM 主导：API 输出即最终稿，不再叠加本地表达特征（方言/自问自答/错别字
        // 注入会污染 LLM 的语义级改写）。反检测特征由提示词 19 条战术原生产出。
        // 混拼（部分块本地补位）同样要把原因顶到最前，理由同下
        return {
          text: outText,
          before,
          after: aiScore(outText),
          usedApi,
          engine,
          degrade,
          note: routePrefix + (degrade.length ? `⚠️ ${degrade.join("；")}。` : "") + note,
          roundScores: allScores,
          ...(selectiveOutcome ? { longSelective: selectiveOutcome } : {}),
        };
      }
      if (cfg.deepMode) {
        const deep = await humanizeViaApiDeep(
          text,
          cfg,
          onProgress,
          cfg.deepTargetScore ?? DEEP_TARGET_SCORE,
          DEEP_MAX_ROUNDS,
          intensity,
        );
        outText = deep.text;
        roundScores = deep.roundScores;
        usedApi = true;
        engine = "llm";
        const shown = deep.roundScores
          .map((s) => (s < 0 ? "失败" : s))
          .join(deep.firstChoice ? "、" : " → ");
        const qcOk = deep.qcPassed.filter(Boolean).length;
        // 并行生成的首轮候选不是多次修订。问题清单按最终稿归属。
        const qcSummary = deep.qcPassed.length
          ? ` · 质检 ${qcOk}/${deep.qcPassed.length} 稿通过${deep.qcIssues.length ? "（交付稿提示：" + deep.qcIssues[0] + "）" : ""}`
          : "";
        note =
          (deep.hitTarget
            ? `深度去味达标：AI 味评分（越低越好）${shown}`
            : deep.note
              ? `${deep.note}：AI 味评分（越低越好）${shown}`
              : `深度去味完成（未压到 ${deep.targetUsed} 以下）：AI 味评分（越低越好）${shown}`) +
          qcSummary +
          (deep.firstChoice ? " · 首轮选中 " + deep.firstChoice : "");
        shrinkRatio = deep.shrinkRatio;
      } else {
        if ((cfg.contestSamples ?? 1) >= 2) {
          // 2026-12-19：--api 单轮多候选采样择优（复用 --contest）。默认 N=1 走 else 旧路径。
          const c = await humanizeViaApiWithContest(text, cfg, intensity);
          outText = c.text;
          contestOutcome = c.outcome;
          note = `单轮多候选择优：${c.outcome.candidates.length} 稿，选中第 ${c.outcome.picked.index + 1} 稿（质检通过，judge ${c.outcome.picked.score}）`;
        } else {
          outText = await humanizeViaApi(text, cfg, intensity);
        }
        // 单轮 LLM 输出同样过反指纹清理（垫词去重/破折号限额/套话清除/空格清理），
        // 与深度模式的机械扰动层对齐反指纹下限
        outText = crossChunkCleanup(outText);
        usedApi = true;
        engine = "llm";
      }
      // 去模板化提示词会诱发过度压缩（极端可压到原文四成）：仅对启用该规则的
      // 单轮书面短中篇把附加压缩率下限定为 0.5（40%~50% 触发定向补回）；
      // 深度模式与长文分块沿用原有 40% 口径（正常 LLM 改写压缩带 25~44%，
      // 0.75 会误杀去模板化好稿并把它逼回原文模板句——见 DETEMPLATE_SHRINK_FLOOR）。
      const guardOpts: LlmOutputGuardOptions | undefined =
        !cfg.deepMode && shouldDetemplate(cfg.style, intensity, text, false)
          ? { minLengthRatio: DETEMPLATE_SHRINK_FLOOR }
          : undefined;
      const guarded = await enforceLlmOutputGuard(text, outText, cfg, intensity, guardOpts);
      outText = guarded.text;
      if (guarded.issues.length) {
        if (cfg.strictFidelity) {
          const r = runLocal(
            text,
            intensity,
            enhancementMode,
            genre,
            cfg.style,
            strictLocal,
            collectTrace,
          );
          outText = r.text;
          bestOf = r.bestOf;
          trace = r.trace;
          engine = "local";
          degrade.push(
            `LLM 保真否决：${guarded.initialIssues[0]}；定向修复失败（${guarded.repairError ?? "仍未通过"}） —— 整稿改由本地引擎产出`,
          );
          note = `LLM 稿未通过保真门禁（${guarded.initialIssues.join("；")}），严格模式已回退本地引擎稿`;
        } else {
          engine = "passthrough";
          shrinkRatio = 1;
          degrade.push(
            `LLM 保真否决：${guarded.initialIssues[0]}；定向修复失败（${guarded.repairError ?? "仍未通过"}） —— 已保留原文`,
          );
          note = `LLM 稿未通过保真门禁（${guarded.initialIssues.join("；")}）；定向修复失败（${guarded.repairError ?? "仍未通过"}），已保留原文`;
        }
      } else if (guarded.repaired) {
        const rc = (s: string) => s.replace(/\s+/g, "").length;
        shrinkRatio = rc(text) > 0 ? +(rc(outText) / rc(text)).toFixed(2) : undefined;
        note = `${note}${note ? " · " : ""}保真修复 1 次（${guarded.initialIssues[0]}）`;
      }
      /**
       * v0.9.76：数字保真守卫（默认只报不拦，严格保真才回退）。
       *
       * 实测出处（2026-10-24 三体裁 × 五模型）：财经快讯那篇，模型把
       * 「公司总资产达到 126.75 亿元，较上年末上升 6.3%」整句删掉——数字随句子一起没了。
       * 单轮路径没有深度模式的收稿终审与编造复核，所以补一道**确定性**检查。
       * 默认只提示：改写成「一成二」这类合理转述不该被判死。
       *
       * 第十四轮真 LLM 实测：该检查必须在 `enforceLlmOutputGuard` 定向修复之后
       * 对**最终稿**核验——长文首轮丢了数字、定向修复已经补回，旧顺序仍按修复前
       * 稿子写「产出缺少原文中的数字」，提示与事实相反；严格模式也会跳过修复机会。
       */
      if (!guarded.issues.length) {
        const numWarn = numericFidelityWarning(text, outText);
        if (numWarn && cfg.strictFidelity) {
          const r = runLocal(
            text,
            intensity,
            enhancementMode,
            genre,
            cfg.style,
            strictLocal,
            collectTrace,
          );
          outText = r.text;
          bestOf = r.bestOf;
          trace = r.trace;
          engine = "local";
          degrade.push(`数字保真否决：${numWarn} —— 整稿改由本地引擎产出（非 LLM）`);
          note = "严格保真：LLM 稿丢了原文的数字，已回退本地引擎稿";
        } else if (numWarn) {
          note = note ? `${note}；${numWarn}` : numWarn;
        }
      }
      if (engine !== "local" && shrinkRatio !== undefined && shrinkRatio < 0.8) {
        note = `${note}${note ? " · " : ""}字数压缩 ${Math.round((1 - shrinkRatio) * 100)}%`;
      }
    } catch (e: unknown) {
      // 回退本地引擎时同样尊重择优设置
      const r = runLocal(
        text,
        intensity,
        enhancementMode,
        genre,
        cfg.style,
        strictLocal,
        collectTrace,
      );
      outText = r.text;
      bestOf = r.bestOf;
      trace = r.trace;
      engine = "local";
      // v0.9.14：编造否决与"API 失败"是两件事，必须分开说——前者是我们主动拦下
      // 一份有事实性新增的稿（用户该知道 LLM 稿被拒收），后者是通路故障。
      const veto = e instanceof FabricationVetoError;
      const message = errMsg(e);
      const strictReviewFailure = message.startsWith("质检通道异常，严格模式拒绝交付");
      // v0.9.94+：多候选全数未过质检是"我们主动拒收"，不是 API 通路故障。
      const contestReject = message.includes("多候选全部未通过质检");
      // 第十三轮真 LLM 实测：API 已返回，只是自动保真标记丢失且重试未恢复；不能混成通路故障。
      const pinFailure = message.startsWith("自动保真标记未通过");
      const rejected = veto || strictReviewFailure || contestReject || pinFailure;
      degrade.push(
        rejected
          ? `${message}；整稿改由本地引擎产出（非 LLM）`
          : "API 调用失败，整稿由本地引擎产出（非 LLM）",
      );
      note =
        veto && message.startsWith("编造复核否决")
          ? `编造否决，已回退本地引擎：${message}`
          : pinFailure
            ? `LLM 自动保真标记恢复失败，已回退本地引擎：${message}`
            : rejected
              ? `${message}，已回退本地引擎`
              : `API 调用失败，已回退本地引擎：${message}`;
    }
  } else {
    const r = runLocal(
      text,
      intensity,
      enhancementMode,
      genre,
      cfg.style,
      strictLocal,
      collectTrace,
    );
    outText = r.text;
    bestOf = r.bestOf;
    trace = r.trace;
    degrade.push("未启用 API 或无可用 Key，本稿由本地引擎产出（非 LLM）");
  }

  // v0.8.6 LLM 主导：API 输出即最终稿，不再叠加本地表达特征（方言/自问自答/错别字注入
  // 会污染 LLM 的语义级改写并制造新指纹）——反检测特征由提示词 19 条战术原生产出；
  // 表达增强（enhancementMode）仅作用于本地引擎路径（runLocal 内部处理）。

  let after = aiScore(outText);
  // v0.9.103 真实 API 实测：LLM 可能比原文差，也可能 LLM 更好但本地规则更好。
  // 开启自动预算时，两边都跑，再用 detectAI + aiScore/2 择优：
  // · 两边都比原文差 → 保留原文；
  // · 只有一边比原文差 → 用另一边；
  // · LLM 的 detectAI 比原文高 ≥2、本地不差 → 本地，避免 aiScore 抵消可见退步；
  // · 都不差 → 本地领先 1 分以上才切本地，避免 0.x 分抖动。
  if (usedApi && engine === "llm" && cfg.autoLlmBudget === true) {
    const beforeDetect = detectAI(text).probability;
    const llmScore = after.score;
    const llmDetect = detectAI(outText).probability;
    const localFallback = runLocal(
      text,
      intensity,
      enhancementMode,
      genre,
      cfg.style,
      strictLocal,
      collectTrace,
    );
    const localAfter = aiScore(localFallback.text);
    const localDetect = detectAI(localFallback.text).probability;
    const choice = chooseQualityCandidate(
      { ai: before.score, detect: beforeDetect },
      { ai: llmScore, detect: llmDetect },
      { ai: localAfter.score, detect: localDetect },
    );
    if (choice === "original") {
      // AMD 标准档真实场景：LLM 18→32，本地 20/50，原文 18/40，两边都不如原文。
      outText = text;
      bestOf = undefined;
      trace = undefined;
      shrinkRatio = 1;
      usedApi = false;
      engine = "passthrough";
      after = before;
      degrade.push(
        `LLM 代理 ${llmScore} / 检测 ${llmDetect}、本地代理 ${localAfter.score} / 检测 ${localDetect} 都不如原文（代理 ${before.score} / 检测 ${beforeDetect}），已保留原文`,
      );
    } else if (choice === "local") {
      outText = localFallback.text;
      bestOf = localFallback.bestOf;
      trace = localFallback.trace;
      usedApi = false;
      engine = "local";
      after = localAfter;
      const llmWorse =
        llmScore > before.score + LLM_SCORE_REGRESSION_THRESHOLD ||
        llmDetect > beforeDetect + LLM_SCORE_REGRESSION_THRESHOLD;
      degrade.push(
        llmWorse
          ? `LLM 稿变差（代理 ${before.score}→${llmScore} / 检测 ${beforeDetect}→${llmDetect}），已回退本地（代理 ${localAfter.score} / 检测 ${localDetect}）`
          : `本地稿双指标更优（LLM 代理 ${llmScore} / 检测 ${llmDetect}；本地代理 ${localAfter.score} / 检测 ${localDetect}），已采用本地`,
      );
    }
  }
  // v0.9.4 P2 迭代收益提示：实测深度模式对已去味文本（AI 味 <35 分）再处理
  // 收益趋零（31→30）且白烧 5~10 分钟——信息提示不拦截，用户自行决定
  const tip =
    before.score < 35 && usedApi
      ? "（提示：输入 AI 味已较低，本轮收益有限；重复/串联去味不建议）"
      : "";
  // 降级原因前置到 note：这条 note 是 UI 唯一无条件展示的一行，写在末尾会被
  // "深度去味达标…"之类好消息挤下去，而"这稿到底是不是 LLM 写的"恰恰最需要显眼
  const head = degrade.length ? `⚠️ ${degrade.join("；")}。` : "";
  return {
    text: outText,
    before,
    after,
    usedApi,
    engine,
    degrade,
    note: (head + routePrefix + note + (tip ? ` ${tip}` : "")).trim(),
    roundScores,
    bestOf,
    shrinkRatio,
    ...(contestOutcome === undefined ? {} : { contest: contestOutcome }),
    ...(trace === undefined ? {} : { trace }),
  };
}
