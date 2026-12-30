import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import {
  runHumanize,
  ApiConfig,
  judgeScoreStable,
  effectiveKeys,
  DEEP_MAX_ROUNDS,
  DEEP_TARGET_SCORE,
} from "./api/llm";
import { fingerprintCheck, checkFidelityLocal, aiScore, humanize } from "./engine/humanize";
import { rewriteDocxInplace } from "./docx-inplace";
import { rewritePptxInplace } from "./pptx-inplace";
import { LONGFORM_REWRITE_MIN_VISIBLE } from "./engine/longform-rewrite";
import { runLongformLocal } from "./api/longform-local";
import { applyRegionalVariant, formatRegionalSummary } from "./engine/regional-zh";
import { academicAudit, type AcademicAudit } from "./engine/academic-check";
import { auditClaims, type ClaimAuditReport } from "./engine/claim-audit";
import type { FingerprintReport, ScoreBreakdown } from "./engine/humanize";
import { registerIndex, type RegisterReport } from "./engine/register-metrics";
import { detectAI, type DetectReport } from "./engine/detector";
import { DetectorConfig, scoreViaDetector } from "./api/detector";
import {
  loadApi,
  loadDetector,
  saveDetector,
  loadEnhancementMode,
  saveEnhancementMode,
  loadStructuralMode,
  saveStructuralMode,
  loadLongformMode,
  saveLongformMode,
  loadVariant,
  saveVariant,
  savePplEnabled,
  hasSecureStore,
  persistApiConfig,
  saveDetectorKeySecure,
  loadLocal,
  saveLocal,
  loadProtectedTerms,
  saveProtectedTerms,
  parseProtectedTerms,
  loadDraft,
  saveDraft,
  clearDraft,
  loadPrivacyMode,
  savePrivacyMode,
  loadViewMode,
  saveViewMode,
  loadDetectorPresets,
  type LocalSettings,
  type ViewMode,
  type DetectorPreset,
} from "./store";
import { setProtectedTerms } from "./engine/term-protect";
import { parseApiConfigLink, readApiConfigParam } from "./api-config-link";
import { explainChanges, type ExplainItem } from "./engine/explain";
import {
  importFileToText,
  makeDatedName,
  downloadBlob,
  exportDocxBlob,
  makeTxtBlob,
  copyText,
} from "./app-fileio";
import { SettingsModal } from "./components/SettingsModal";
import { InstallAppButton } from "./components/InstallAppButton";
import { ScoreBadge } from "./components/ScoreBadge";
import { Icon } from "./components/Icon";
import { startLocalJob, type LocalJob } from "./local-job";
import { TextPane } from "./components/TextPane";
import { EditOverview } from "./components/EditOverview";
import { DiffView } from "./components/DiffView";
import { SentenceReview, type ReviewSelection } from "./components/SentenceReview";
import { HistoryPanel } from "./components/HistoryPanel";
import { FingerprintPanel } from "./components/FingerprintPanel";
import { BenchmarkPanel } from "./components/BenchmarkPanel";
import { BatchModal } from "./components/BatchModal";
import { LocalDetectPanel } from "./components/LocalDetectPanel";
import { ExplainPanel } from "./components/ExplainPanel";
import { AcademicPanel } from "./components/AcademicPanel";
import { ClaimAuditPanel } from "./components/ClaimAuditPanel";
import { ReviewPanel } from "./components/ReviewPanel";
import { reviewText, type ReviewReport } from "./engine/review";
import { routeIntensity, type AutoIntensityRoute } from "./engine/intensity-route";
import { planLlmBudget } from "./engine/llm-budget";
import { cleanInputJunk } from "./engine/input-hygiene";
import {
  loadHistory,
  saveHistory,
  clearHistory,
  makeHistoryEntry,
  type HistoryEntry,
} from "./store-history";
import { PipelineTracePanel } from "./components/PipelineTrace";
import type { PipelineTrace } from "./engine/pipeline-trace";
import { usePplFlow } from "./hooks/usePplFlow";
import { buildHumanizeNote, describeEdit, formatRestoredNote } from "./app-messages";
import {
  findScenarioPreset,
  matchScenarioPreset,
  scenarioPresetTitle,
  SCENARIO_PRESETS,
  type ScenarioPreset,
  type ScenarioPresetId,
} from "./scenario-presets";

type Score = ScoreBreakdown;

/**
 * 把 AI 味分数翻译成一句结论。
 *
 * ⚠️ v0.9.49 措辞降调（原措辞「已经落在人写区间」超出证据，已改）：
 * aiScore 是**套话命中计数器**，不是人写度标尺。项目自己的审计
 * （artifacts/human-corpus，21 篇维基真人正文 17.2 万字）实测：
 * 真人文本 aiScore **中位 35、最高 95，10/21 篇超过 27**——
 * 而 27 这条线（AI_SCORE_HUMAN_MAX）来自 H6/H8 两个小样本（公文/技术说明），
 * 换个体裁就不成立。因此只描述套话命中情况，
 * 另行提醒用户复核原意。
 * 分档数值仍沿用引擎口径（12 / 27 / 45），只改说法，不改判据。
 */
function scoreVerdict(score: number): string {
  if (score <= 12) return "套话命中较少，请核对断句和原意";
  if (score <= 27) return "仍有部分套话，请核对改写内容";
  if (score <= 45) return "仍有多处套话，可用「审题」定位原句";
  return "套话较多，建议逐句检查";
}

/** 「示例」按钮载入的样例文本 */
const SAMPLE_TEXT = `值得注意的是，随着人工智能技术的快速发展，AI 写作工具应运而生。
综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本。
然而，技术的变革也带来了一系列值得关注的挑战。与此同时，如何平衡创新与风险，成为至关重要的课题。
从长远来看，建立完善的监管体系，推动可持续发展，具有十分重要的意义。
因此，我们需要在实践中逐步优化相关流程，进而实现更高质量的发展。`;

export default function App({
  initialApi,
  initialDetector,
}: {
  initialApi?: ApiConfig;
  initialDetector?: DetectorConfig;
}) {
  // 草稿恢复：刷新/误关标签页后把上次编辑中的内容拿回来（v0.9.15）。
  // v0.9.54 修正：改用惰性 useState —— 原先 `useRef(loadDraft())` 的参数在**每次
  // 渲染都会求值**（useRef 只丢弃返回值，不延迟参数），长文下每个按键都要同步
  // localStorage.getItem + JSON.parse 一份草稿（上限 1MB）。惰性初始化只在首渲染跑一次。
  const [privacyMode, setPrivacyMode] = useState<boolean>(loadPrivacyMode);
  const privacyModeRef = useRef(privacyMode);
  privacyModeRef.current = privacyMode;
  const [restoredDraft] = useState(() => (privacyMode ? null : loadDraft()));
  const [input, setInput] = useState(() => restoredDraft?.input ?? "");
  const [output, setOutput] = useState(() => restoredDraft?.output ?? "");
  // 界面不再暴露去味强度调节；固定默认档 0.6 作为非主流程兜底。
  // 主流程「去味」按改前诊断自动选快速/标准/严格（只影响本地力度，不自动开 LLM）。
  const intensity = 0.6;
  const [autoRoute, setAutoRoute] = useState<AutoIntensityRoute | null>(null);
  const [enhancementMode, setEnhancementMode] = useState<boolean>(loadEnhancementMode());
  // v0.9.82：受限句序重排开关（pro 视图 chip，默认关）。与 --structural / MCP 同一开关
  const [structuralMode, setStructuralMode] = useState<boolean>(loadStructuralMode());
  // v0.9.99：长文定向开关（pro 视图 chip，默认关）。只对可见字 >1200 的长稿生效，
  // 走本地长文引擎（目标段动作 + 保真比较），不调用 API。
  const [longformMode, setLongformMode] = useState<boolean>(loadLongformMode);
  // v0.9.81：地区用词校正开关（pro 视图里的 chip）。默认 "none"
  const [variant, setVariant] = useState<"none" | "zh-TW">(loadVariant());
  // v0.9.81：学术自检结果（两种视图共用）。null = 面板没开
  const [academic, setAcademic] = useState<{ audit: AcademicAudit; mode: string } | null>(null);
  // 声明层审计结果；null = 面板没开
  const [claims, setClaims] = useState<{ report: ClaimAuditReport; mode: string } | null>(null);
  const [genreOverride, setGenreOverride] = useState<
    "main" | "narrative" | "dialogue" | "humanHand" | null
  >(null);
  const [api, setApi] = useState<ApiConfig>(initialApi ?? loadApi());
  /**
   * 当前高亮的场景预设：显式记录「用户点了哪个」，不靠四项开关反推。
   * 反推会让手动关掉「句序重排」的工作周报瞬间跳到公文通知；显式记录后，
   * 手工改任一预设相关开关就清空高亮，直到用户再点一个预设。
   */
  const [scenarioId, setScenarioId] = useState<ScenarioPresetId | null>(() => {
    const matched = matchScenarioPreset({
      style: api.style,
      strictFidelity: api.strictFidelity ?? false,
      enhancementMode,
      structuralMode,
    });
    return matched?.id ?? null;
  });
  const [detector, setDetector] = useState<DetectorConfig>(initialDetector ?? loadDetector());
  /** v0.9.72：多档检测器预设（设置里存的），批量面板用来挑「哪些档参与对比」 */
  const detectorPresets: DetectorPreset[] = loadDetectorPresets();
  const [judgeScore, setJudgeScore] = useState<number | null>(null);
  const [judgeCritique, setJudgeCritique] = useState<string[]>([]);
  const [detectorScore, setDetectorScore] = useState<number | null>(null);
  const [judging, setJudging] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [buildTag, setBuildTag] = useState("");
  const [before, setBefore] = useState<Score | null>(null);
  const [after, setAfter] = useState<Score | null>(null);
  /** v0.9.82：语体指数前后对比（独立维度）。null = 本轮没跑 */
  const [registerCompare, setRegisterCompare] = useState<{
    before: RegisterReport;
    after: RegisterReport;
  } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [roundScores, setRoundScores] = useState<number[]>([]);
  const [fingerprint, setFingerprint] = useState<FingerprintReport | null>(null);
  const [fidelity, setFidelity] = useState<{ pass: boolean; problems: string[] } | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  // 在本次编辑过程中可以反复切回生成稿。换稿或手动编辑会使原先的分句位置失效。
  const [selection, setSelection] = useState<ReviewSelection>();
  const [showHistory, setShowHistory] = useState(false);
  const [batchFiles, setBatchFiles] = useState<File[] | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());
  // ---- 本地 AI 检测（14 特征离线启发式） ----
  const [detectIn, setDetectIn] = useState<DetectReport | null>(null);
  const [detectOut, setDetectOut] = useState<DetectReport | null>(null);
  const [showDetectFeatures, setShowDetectFeatures] = useState(false);
  // ---- 「为什么这么改」清单（事后比对，随任一稿更新而失效） ----
  const [explainItems, setExplainItems] = useState<ExplainItem[] | null>(null);
  /** v0.9.52：审题模式的痕迹地图。null = 没在审题 */
  const [review, setReview] = useState<ReviewReport | null>(null);
  // 流水线追踪：本地引擎这一稿真实跑过的步骤（LLM 路径为 null，面板不渲染）
  const [trace, setTrace] = useState<PipelineTrace | null>(null);
  // 上一稿的来源元信息：面板用它解释「为什么没有逐步记录」（LLM 远端执行 / 多候选择优）
  const [lastRun, setLastRun] = useState<{ bestOfTried?: number; llm: boolean } | null>(null);
  const [local, setLocal] = useState<LocalSettings>(() => loadLocal());
  // 自定义保护术语（原文）。term-protect 的保护集是模块级全局，挂载时注入一次；
  // 设置里改完由 handleSaveSettings 再注入。
  const [protectedTermsRaw, setProtectedTermsRaw] = useState<string>(() => loadProtectedTerms());
  // 视图模式：simple=只给主流程（默认），pro=追加工程面板。
  const [view, setView] = useState<ViewMode>(() => loadViewMode());
  const simple = view === "simple";

  function switchView(v: ViewMode) {
    setView(v);
    saveViewMode(v);
  }

  const {
    pplEnabled,
    setPplEnabled,
    pplState,
    pplFeature,
    pplIssues,
    pplProgress,
    pplNote,
    setPplNote,
    setPplFeature,
    setPplIssues,
    runPplFeature,
    ensurePpl,
  } = usePplFlow({
    getAnalysisTarget: () => (output.trim() ? output : input),
  });

  /** v0.9.110：检查类面板互斥，避免审题/学术/声明/为什么/指纹/本地检测堆叠 */
  function closeToolPanels() {
    setReview(null);
    setAcademic(null);
    setClaims(null);
    setExplainItems(null);
    setFingerprint(null);
    setFidelity(null);
    setDetectIn(null);
    setDetectOut(null);
    setShowDetectFeatures(false);
  }

  function handleFingerprint() {
    const target = output.trim() ? output : input;
    if (!target.trim()) return;
    const fid = output.trim() ? checkFidelityLocal(input, output) : null;
    closeToolPanels();
    setFingerprint(fingerprintCheck(target));
    setFidelity(fid);
    setPplNote(null);
    const seq = analysisSeqRef.current;
    void runPplFeature(target, () => analysisSeqRef.current === seq);
  }

  // v0.9.54：去味任务令牌。热键此前不检查 loading（按钮 disabled 挡不住 Ctrl+Enter），
  // 且「清空/示例/导入」不使在途任务失效——后完成的旧任务会把整轮结果（output/note/历史）
  // 回写到已被用户清掉的界面上。每次发起任务自增令牌，await 回来后令牌不匹配即丢弃结果。
  const runSeqRef = useRef(0);
  const analysisSeqRef = useRef(0);
  const localJob = useRef<LocalJob | null>(null);
  const [progress, setProgress] = useState("");
  // v0.9.111：改写/LLM 等待期间显示已等待秒数，慢网下避免界面像卡死
  const [runElapsed, setRunElapsed] = useState(0);
  useEffect(() => {
    if (!loading) {
      setRunElapsed(0);
      return;
    }
    setRunElapsed(0);
    const timer = window.setInterval(() => setRunElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [loading]);
  useEffect(
    () => () => {
      runSeqRef.current++;
      localJob.current?.cancel();
    },
    [],
  );

  /** 作废在途去味任务（清空/示例/导入时调用），并复位 loading，避免旧任务 finally 不再清它 */
  function cancelPendingRun() {
    runSeqRef.current += 1;
    localJob.current?.cancel();
    localJob.current = null;
    setProgress("");
    setLoading(false);
  }

  /** 任一稿变化后，旧稿的评分、检测与流水线结论都不得继续显示或回写。 */
  function invalidateAnalysis() {
    analysisSeqRef.current += 1;
    setSelection(undefined);
    setReviewOpen(false);
    setBefore(null);
    setAfter(null);
    setRegisterCompare(null);
    setJudgeScore(null);
    setJudgeCritique([]);
    setDetectorScore(null);
    setRoundScores([]);
    setFingerprint(null);
    setFidelity(null);
    setDetectIn(null);
    setDetectOut(null);
    setShowDetectFeatures(false);
    setTrace(null);
    setLastRun(null);
    setExplainItems(null);
    setReview(null);
    setAcademic(null);
    setClaims(null);
    setJudging(false);
    setDetecting(false);
    setPplFeature(null);
    setPplIssues(null);
    setPplNote(null);
    setNote("");
  }

  async function handleHumanize(recheck = false) {
    if (loading) return; // 并发守卫：热键绕过按钮 disabled 的路径必须自己拦
    if (!input.trim()) return;
    const route = routeIntensity(input);
    const runIntensity = route.intensity;
    const llmBudget = api.autoLlmBudget ? planLlmBudget(route.tier) : null;
    const runApi = llmBudget
      ? {
          ...api,
          deepMode: llmBudget.deepMode,
          strictFidelity: llmBudget.strictFidelity,
          maxApiCalls: llmBudget.maxApiCalls,
          maxWaitSeconds: llmBudget.maxWaitSeconds,
          contestSamples: 1,
        }
      : api;
    setAutoRoute(route);
    const seq = ++runSeqRef.current;
    invalidateAnalysis();
    const analysisSeq = analysisSeqRef.current;
    setLoading(true);
    setNote("");
    setRoundScores([]);
    setFingerprint(null);
    setFidelity(null);
    setTrace(null);
    try {
      const localOptions =
        local.bestOf || structuralMode || api.voiceSample?.trim()
          ? {
              ...(local.bestOf ? { bestOf: true, candidates: local.candidates } : {}),
              ...(structuralMode ? { structural: true } : {}),
              ...(api.voiceSample?.trim() ? { voiceSample: api.voiceSample } : {}),
            }
          : undefined;
      const visibleChars = input.replace(/\s+/g, "").length;
      const useLongform = longformMode && visibleChars > LONGFORM_REWRITE_MIN_VISIBLE;
      let backgroundResult = null;
      if (
        (useLongform || (!api.enabled && input.length >= 4000)) &&
        typeof Worker !== "undefined"
      ) {
        const job = startLocalJob(
          {
            text: input,
            intensity: runIntensity,
            style: api.style,
            strictFidelity: api.strictFidelity,
            enhancementMode,
            genre: genreOverride ?? undefined,
            local: localOptions,
            longform: useLongform,
            terms: parseProtectedTerms(protectedTermsRaw),
            voiceSample: api.voiceSample?.trim() ? api.voiceSample : undefined,
          },
          (position, total) => {
            if (runSeqRef.current === seq) setProgress(position + " / " + total);
          },
        );
        if (job) {
          localJob.current = job;
          setProgress("处理中");
          backgroundResult = await job.result;
          if (runSeqRef.current !== seq || analysisSeqRef.current !== analysisSeq) return;
          localJob.current = null;
          setProgress("");
        }
      }
      // Worker 不可用/启动失败时才在主线程跑；长文 60k 字也不让 UI 卡死是首选。
      const directLongform =
        useLongform && !backgroundResult
          ? runLongformLocal(input, {
              intensity: runIntensity,
              style: api.style,
              strictFidelity: api.strictFidelity,
              enhancementMode,
              voiceSample: api.voiceSample?.trim() ? api.voiceSample : undefined,
            })
          : null;
      const r =
        backgroundResult ??
        directLongform ??
        (await runHumanize(
          input,
          runIntensity,
          runApi,
          (round, score, stage) => {
            if (runSeqRef.current !== seq) return; // 已被新一轮/清空取代：进度文案不再回写
            setNote(
              score !== null && score >= 0
                ? `${stage ?? ""}深度去味第 ${round} 轮完成，LLM 评分 ${score}${score <= (runApi.deepTargetScore ?? DEEP_TARGET_SCORE) ? "（已达标）" : "，继续压…"}`
                : `${stage ?? ""}深度去味第 ${round} 轮完成，本轮评分失败，继续…`,
            );
          },
          enhancementMode,
          genreOverride ?? undefined,
          localOptions,
          true, // collectTrace：本地引擎路径下收集逐步执行记录
        ));
      if (runSeqRef.current !== seq || analysisSeqRef.current !== analysisSeq) return; // 结果已被作废（用户点了清空/导入了新稿）：整轮丢弃
      /**
       * v0.9.81：地区用词校正（开了才跑）。后处理，不进去味管线——引擎与标定都不动。
       * 改的是 r.text 本体：下游的检测、指纹、历史、复制都读同一份产出，
       * 不出现"界面上是软体、历史里是软件"这种两个版本并存的事。
       */
      let regionalNote = "";
      if (!r.bestOf?.keptOriginal && variant !== "none") {
        const regional = applyRegionalVariant(r.text, variant);
        if (regional.text !== r.text) {
          r.text = regional.text;
          r.after = aiScore(r.text);
          regionalNote = ` · 地区用词已校正（${formatRegionalSummary(regional)}）`;
        }
      }
      setTrace(r.trace ?? null);
      setLastRun({
        bestOfTried: r.bestOf?.tried,
        llm: r.engine !== "local" && r.engine !== "passthrough",
      });
      setOutput(r.text);
      if (recheck) {
        setAcademic({ audit: academicAudit(input, r.text), mode: "已复查本轮去味结果" });
      }
      setExplainItems(null);
      setReview(null); // 已经决定改写，痕迹地图退场（它是"改之前看"的东西）
      setBefore(r.before);
      setAfter(r.after);
      // v0.9.82：语体指数前后对比（独立维度，量书面度不量 AI 味）。
      // 地区校正之后取终稿，保证与界面展示的产出同一份。
      setRegisterCompare({
        before: registerIndex(input),
        after: registerIndex(r.text),
      });
      setJudgeScore(null);
      setJudgeCritique([]);
      setDetectorScore(null);
      setRoundScores(r.roundScores || []);
      // 闭环复检：本地 AI 检测（原文 vs 去味稿降档对照）
      const din = detectAI(input);
      const dout = detectAI(r.text);
      setDetectIn(din);
      setDetectOut(dout);
      // 结果文案组装已抽纯函数（src/app-messages.ts）：按真实产出引擎如实标注，
      // 回归防护见 src/app-messages.test.ts
      let detectorNote: string | undefined;
      // v0.9.68：把当次外部分也带进历史（本地分是代理分，外部分是唯一真值）
      let detectorHit: { url: string; score: number } | undefined;
      // 检测器自动闭环：已配置外部检测器时，去味后自动送检一次（真实分回显，
      // 形成"改写→检测"闭环的一部分），不再需要手动点「用外部检测器」
      if (detector.enabled && detector.url.trim() && r.text.trim()) {
        try {
          const s = await scoreViaDetector(r.text, detector);
          if (runSeqRef.current !== seq || analysisSeqRef.current !== analysisSeq) return;
          setDetectorScore(s);
          detectorNote = ` · 检测器自动送检：${s} 分`;
          detectorHit = { url: detector.url, score: s };
        } catch (de: unknown) {
          if (runSeqRef.current !== seq || analysisSeqRef.current !== analysisSeq) return;
          detectorNote = " · 检测器送检失败：" + (de instanceof Error ? de.message : String(de));
        }
      }
      if (runSeqRef.current !== seq || analysisSeqRef.current !== analysisSeq) return;
      const msg = buildHumanizeNote({ r, din, dout, detectorNote });
      const longformNote =
        longformMode && !useLongform
          ? ` · 长文定向未生效：可见 ${visibleChars} 字，需 > ${LONGFORM_REWRITE_MIN_VISIBLE}`
          : "";
      const routeNote = ` · 自动选档：${route.tierLabel}（${runIntensity.toFixed(2)}）`;
      setNote(msg + regionalNote + longformNote + routeNote);
      // 隐私模式只阻止后续正文落盘，已有历史仍可在历史面板手动清空。
      if (!privacyModeRef.current) {
        const entry = makeHistoryEntry(
          input,
          r.text,
          r.before,
          r.after,
          runIntensity,
          r.usedApi,
          r.engine,
          detectorHit,
        );
        saveHistory(entry);
        setHistory(loadHistory());
      }
    } catch (e: unknown) {
      if (runSeqRef.current === seq) {
        setNote("出错了：" + (e instanceof Error ? e.message : String(e)));
      }
    } finally {
      if (runSeqRef.current === seq) {
        localJob.current = null;
        setProgress("");
        setLoading(false);
      }
    }
  }

  function copy() {
    if (!output) return;
    // v0.9.54：统一走 copyText（clipboard 失败自动降级 textarea+execCommand），
    // 并如实反馈成败——原先 `navigator.clipboard?.writeText` 在非安全上下文/无权限时
    // 静默失败却仍提示"已复制"，且 rejection 无人处理（unhandled rejection）。
    void copyText(output).then((ok) => {
      setNote(ok ? "已复制到剪贴板" : "复制失败：浏览器未授予剪贴板权限，请手动选择复制");
    });
  }

  async function handleJudge() {
    if (!api.enabled || effectiveKeys(api).length === 0 || !output) return;
    const seq = ++analysisSeqRef.current;
    const target = output;
    setJudging(true);
    try {
      const r = await judgeScoreStable(target, api);
      if (analysisSeqRef.current !== seq) return;
      setJudgeScore(r.score);
      setJudgeCritique(r.critique);
    } catch (e: unknown) {
      if (analysisSeqRef.current !== seq) return;
      setNote("LLM 评判失败：" + (e instanceof Error ? e.message : String(e)));
    } finally {
      if (analysisSeqRef.current === seq) setJudging(false);
    }
  }

  async function handleDetect() {
    if (!detector.enabled || !detector.url || !output) return;
    const seq = ++analysisSeqRef.current;
    const target = output;
    setDetecting(true);
    try {
      const s = await scoreViaDetector(target, detector);
      if (analysisSeqRef.current !== seq) return;
      setDetectorScore(s);
    } catch (e: unknown) {
      if (analysisSeqRef.current !== seq) return;
      setNote("检测器调用失败：" + (e instanceof Error ? e.message : String(e)));
    } finally {
      if (analysisSeqRef.current === seq) setDetecting(false);
    }
  }

  /* ---- 本地 AI 检测（14 特征离线启发式，原文 vs 去味稿降档对照） ---- */

  function handleLocalDetect() {
    const target = output.trim() ? output : input;
    if (!target.trim()) return;
    closeToolPanels();
    setDetectIn(detectAI(input));
    setDetectOut(output.trim() ? detectAI(output) : null);
    // closeToolPanels 已把展开明细复位，这里再显式写一次保持语义清晰
    setShowDetectFeatures(false);
  }

  /**
   * v0.9.107 场景预设：只改文风与三个开关，不碰 API 启用状态、原文和已有结果。
   * 文风/严格保真走 persistApiConfig（桌面版 Key 仍留在 safeStorage，不会被写成明文）。
   */
  function handleScenarioPreset(preset: ScenarioPreset) {
    const nextApi: ApiConfig = {
      ...api,
      style: preset.style,
      strictFidelity: preset.strictFidelity,
    };
    setApi(nextApi);
    void persistApiConfig(nextApi);
    setEnhancementMode(preset.enhancementMode);
    saveEnhancementMode(preset.enhancementMode);
    setStructuralMode(preset.structuralMode);
    saveStructuralMode(preset.structuralMode);
    setScenarioId(preset.id);
    setNote(
      `已应用场景预设「${preset.label}」：${preset.summary}。不会自动开启 API，点「去味」生效。`,
    );
  }

  async function handleSaveSettings(
    a: ApiConfig,
    d: DetectorConfig,
    enhancement: boolean,
    ppl: boolean,
    l: LocalSettings,
    terms: string,
    privacy: boolean,
  ) {
    // 桌面版：主 API Key 与 Key 池都经 safeStorage 加密落盘（persistApiConfig 里判定，
    // 只有两个字段都确实写进加密存储才抹 localStorage 明文）；Web 版仍走 localStorage
    await persistApiConfig(a);
    if (hasSecureStore()) {
      const okDet = await saveDetectorKeySecure(d.apiKey);
      if (okDet) saveDetector({ ...d, apiKey: "" });
      else saveDetector(d);
    } else {
      saveDetector(d);
    }
    saveEnhancementMode(enhancement);
    savePplEnabled(ppl);
    saveLocal(l);
    saveProtectedTerms(terms);
    savePrivacyMode(privacy);
    if (privacy) clearDraft();
    // 术语保护是模块级全局（term-protect 的 userTerms），存盘之外必须当场注入才生效
    setProtectedTerms(parseProtectedTerms(terms));
    setApi(a);
    setDetector(d);
    setEnhancementMode(enhancement);
    setPplEnabled(ppl);
    setLocal(l);
    setProtectedTermsRaw(terms);
    setPrivacyMode(privacy);
    // 设置里改了文风/严格保真/表达增强才清掉预设高亮；只保存 Key、检测器或术语时保留
    if (
      a.style !== api.style ||
      (a.strictFidelity ?? false) !== (api.strictFidelity ?? false) ||
      enhancement !== enhancementMode
    ) {
      setScenarioId(null);
    }
    setShowSettings(false);
    setNote(
      privacy
        ? "设置已保存；隐私模式已开启，不再保存历史或草稿。已有历史请在历史面板清空。"
        : "设置已保存（仅存本地）",
    );
  }

  // 挂载时提示草稿已恢复（只跑一次）；时长文案见 src/app-messages.ts
  useEffect(() => {
    const d = restoredDraft;
    if (!d || (!d.input.trim() && !d.output.trim())) return;
    setNote(formatRestoredNote(d.ts, d.input.length));
    // eslint 依赖仅为稳定值（惰性 state 首渲染即定），不需要重跑
  }, [restoredDraft]);

  // v0.9.81 一键配置：启动链接带 #api=<base64url 配置> 时自动填入并保存。
  // 「一键配置API.bat」收集完三项（网关/Key/模型）后带着 hash 打开页面，这里消费。
  // 走与设置面板相同的 persistApiConfig 落盘（桌面版自动进 safeStorage），然后立刻
  // 抹掉 hash——凭证不留在地址栏与历史里。hash 已清，StrictMode 双跑是空操作。
  useEffect(() => {
    const raw = readApiConfigParam(window.location.hash);
    try {
      if (raw !== null && window.history?.replaceState) {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
      }
    } catch {
      // file:// 等环境 replaceState 可能被拒：只影响地址栏观感，不影响配置
    }
    if (raw === null) return;
    const link = parseApiConfigLink(raw);
    if (!link) {
      setNote("⚠️ 启动链接带了 API 配置但无法识别（可能不完整）。请重新运行「一键配置API.bat」。");
      return;
    }
    void (async () => {
      const merged: ApiConfig = {
        ...loadApi(),
        baseUrl: link.baseUrl,
        apiKey: link.apiKey,
        model: link.model,
        enabled: true,
      };
      if (link.judgeModel) merged.judgeModel = link.judgeModel;
      if (link.altModel) merged.altModel = link.altModel;
      await persistApiConfig(merged);
      setApi(merged);
      setNote(
        `✅ 已一键配置 API：模型 ${link.model} @ ${link.baseUrl}。去味时将调用该模型（调用失败会自动回退本地引擎）；可在「设置」里修改。`,
      );
    })();
    // 只在挂载时消费一次；hash 在 effect 内已被清掉，依赖留空是刻意的
  }, []);

  // 草稿防抖落盘：每次键入都写会让长文手感变卡
  const draftSaveRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    window.clearTimeout(draftSaveRef.current);
    if (privacyMode) {
      clearDraft();
      return;
    }
    draftSaveRef.current = window.setTimeout(() => {
      if (!input.trim() && !output.trim()) clearDraft();
      else saveDraft(input, output);
    }, 500);
    return () => window.clearTimeout(draftSaveRef.current);
  }, [input, output, privacyMode]);

  // 挂载时把持久化的自定义术语注入引擎（否则刷新后保护集只剩内置 58 项）
  useEffect(() => {
    setProtectedTerms(parseProtectedTerms(protectedTermsRaw));
  }, [protectedTermsRaw]);

  // 非空判定派生为布尔值：渲染体里只比布尔，避免每次按键对全文做 trim() 拷贝
  const inputHasText = useMemo(() => input.trim().length > 0, [input]);
  const outputHasText = useMemo(() => output.trim().length > 0, [output]);
  const longformEligible = useMemo(
    () => longformMode && input.replace(/\s+/g, "").length > LONGFORM_REWRITE_MIN_VISIBLE,
    [input, longformMode],
  );
  const llmBudgetPlan =
    autoRoute && api.autoLlmBudget && api.enabled && effectiveKeys(api).length > 0
      ? planLlmBudget(autoRoute.tier)
      : null;
  const effectiveDeepMode = llmBudgetPlan ? llmBudgetPlan.deepMode : api.deepMode;

  // ---- 稳定回调（供 memo 化的 TextPane 使用，避免右侧面板随左侧输入重渲） ----
  const hotkeyRef = useRef<() => void>(() => {});
  hotkeyRef.current = handleHumanize;
  const handleInputHotkey = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && !e.nativeEvent.isComposing) {
      e.preventDefault();
      hotkeyRef.current();
    }
  }, []);
  const handleInputChange = useCallback((v: string) => {
    cancelPendingRun();
    invalidateAnalysis();
    setInput(v);
    setSourceOffice(null);
    setAutoRoute(null);
  }, []);
  const handleOutputChange = useCallback((v: string) => {
    cancelPendingRun();
    invalidateAnalysis();
    setOutput(v);
  }, []);
  function applySelection(text: string, next: ReviewSelection) {
    if (text !== output) {
      cancelPendingRun();
      invalidateAnalysis();
      setOutput(text);
      setBefore(aiScore(input));
      setAfter(aiScore(text));
      setRegisterCompare({ before: registerIndex(input), after: registerIndex(text) });
    }
    setSelection(next);
    setReviewOpen(false);
    setNote(`已应用逐句选择，保留原文 ${next.restored.size} 处。可重新打开「逐句审阅」调整。`);
  }
  const openSettings = useCallback(() => setShowSettings(true), []);

  /**
   * v0.9.81：学术自检。有产出就审产出（引擎不参与改写），没产出就先按 academic 文风
   * 在本地跑一遍再审——与 MCP 的 academic_report 同一个口径。
   * 判定全在 engine 里，这里只管把两份文本凑齐。
   */
  function handleAcademicCheck() {
    if (!input.trim()) return;
    const hasOutput = Boolean(output.trim());
    const candidate = hasOutput ? output : humanize(input, { style: "academic", intensity });
    closeToolPanels();
    setAcademic({
      audit: academicAudit(input, candidate),
      mode: hasOutput ? "审现成产出（引擎未参与改写）" : "本地引擎按 academic 文风改写后自检",
    });
  }

  /**
   * 声明层审计：有产出就审产出，没产出就审原文；只报告，不改稿。
   */
  function handleClaimAudit() {
    if (!input.trim()) return;
    const hasOutput = Boolean(output.trim());
    closeToolPanels();
    setClaims({
      report: auditClaims(
        hasOutput ? output : input,
        hasOutput ? { against: input, direction: "text-is-rewrite" } : undefined,
      ),
      mode: hasOutput ? "审现成产出（对照原文）" : "审原文（尚未去味）",
    });
  }

  function handleClear() {
    cancelPendingRun(); // 在途任务作废：清空后旧产出不许再写回
    invalidateAnalysis();
    setInput("");
    setOutput("");
    setSourceOffice(null);
    setNote("");
    setExplainItems(null);
    setReview(null);
    setClaims(null);
    setBefore(null);
    setAfter(null);
    setAutoRoute(null);
    setRegisterCompare(null);
    setJudgeScore(null);
    setJudgeCritique([]);
    setDetectorScore(null);
    setRoundScores([]);
    setFingerprint(null);
    setFidelity(null);
    setDetectIn(null);
    setDetectOut(null);
    setTrace(null);
    setLastRun(null);
    clearDraft(); // 显式清空：草稿随之丢弃，下次打开是干净的
  }

  function handleSample() {
    cancelPendingRun();
    invalidateAnalysis();
    setInput(SAMPLE_TEXT);
    setOutput("");
    setSourceOffice(null);
    closeToolPanels();
    setAutoRoute(null);
    setNote("已载入示例文本，点「去味」试一把。");
  }

  /* 「为什么这么改」：引擎没有 trace，这里是事后比对，
   * 所以每次都要拿当前的两稿重算，没有缓存态。 */
  function handleExplain() {
    if (!input.trim() || !output.trim()) return;
    closeToolPanels();
    setExplainItems(explainChanges(input, output));
  }

  /**
   * 审题（detector-only）：只跑一次本地 heuristic，出一个只读的痕迹地图。
   * 刻意不去碰 input / output / note——这是「看看」不是「改」，用户的稿一个字都不许动。
   */
  function handleReview() {
    if (!input.trim()) return;
    closeToolPanels();
    setReview(reviewText(input));
  }

  /* ---------------- 文件导入 / 导出（v0.9.15） ----------------
   * 纯逻辑已抽到 src/app-fileio.ts（导入分支/导出文件名/下载），
   * 这里只做状态接线；行为与文案逐字保留。
   */
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingDownloadRef = useRef<{
    kind: "txt" | "docx" | "office-inplace";
    name: string;
  } | null>(null);
  const [dragActive, setDragActive] = useState(false);
  /** v0.9.118：单篇导入的原始 .docx/.pptx，用于「保格式导出」（只改文本节点，保留样式/图片/表格）。 */
  const [sourceOffice, setSourceOffice] = useState<{
    name: string;
    kind: "docx" | "pptx";
    bytes: Uint8Array;
  } | null>(null);

  async function handleImportFiles(files: File[]) {
    if (!files.length) return;
    // 多选 = 批量面板；单选保持原来的「导入到左侧编辑区」路径。
    if (files.length > 1) {
      setBatchFiles(files);
      return;
    }
    const f = files[0];
    const res = await importFileToText(f);
    if (res.text) {
      cancelPendingRun();
      invalidateAnalysis();
      setInput(res.text);
      setOutput("");
      setAutoRoute(null);
      if (/\.(docx|pptx)$/i.test(f.name)) {
        try {
          setSourceOffice({
            name: f.name,
            kind: /\.pptx$/i.test(f.name) ? "pptx" : "docx",
            bytes: new Uint8Array(await f.arrayBuffer()),
          });
        } catch {
          setSourceOffice(null);
        }
      } else {
        setSourceOffice(null);
      }
    }
    setNote(
      res.text && scenarioId
        ? `${res.note} 当前仍沿用场景预设「${findScenarioPreset(scenarioId).label}」，稿型不同可重新选择。`
        : res.note,
    );
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = ""; // 清空 value，否则连选两次同一文件不会触发 change
    void handleImportFiles(files);
  }

  const hasDraggedFiles = (e: React.DragEvent) =>
    Array.from(e.dataTransfer?.types ?? []).includes("Files");

  function handleDragEnter(e: React.DragEvent<HTMLDivElement>) {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    setDragActive(true);
  }

  function handleDragOver(e: React.DragEvent<HTMLDivElement>) {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    if (!dragActive) setDragActive(true);
  }

  function handleDragLeave(e: React.DragEvent<HTMLDivElement>) {
    if (!hasDraggedFiles(e)) return;
    const next = e.relatedTarget;
    if (next instanceof Node && e.currentTarget.contains(next)) return;
    setDragActive(false);
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!files.length && !hasDraggedFiles(e)) return;
    e.preventDefault();
    setDragActive(false);
    if (files.length) void handleImportFiles(files);
  }

  // v0.9.16：导出 .docx——纯文本按段落生成最小合法 OOXML（零依赖，src/docx-io.ts）。
  // 富文本格式（加粗/公式/图片）不保留——引擎输出本就是纯文本。
  async function handleExportDocx() {
    if (!output) return;
    try {
      const name = makeDatedName("docx");
      const blob = await exportDocxBlob(output);
      pendingDownloadRef.current = { kind: "docx", name };
      const desktop = Boolean(window.downloads?.onDone);
      downloadBlob(blob, name);
      // 桌面版保存框要等用户选位置：先报「正在导出」，完成后由主进程事件回填真实结果
      setNote(
        desktop
          ? `正在导出 ${name}…请在弹窗里选择保存位置`
          : "已导出 .docx（纯文本内容，Word/WPS 可打开）。",
      );
    } catch (err: unknown) {
      setNote(`docx 导出失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * v0.9.117/118：保留原格式导出 .docx/.pptx（竞品对齐：HumanPen / sgaofen 的原地编辑）。
   * .docx 只改 word/document.xml 文本节点，.pptx 只改 ppt/slides/slideN.xml 的 <a:t>；
   * 样式、表格、图片、批注、公式/动画原样保留。仅使用当前本地设置，不调用 API；
   * 若要用 LLM 结果请用普通「导出 .docx」。
   */
  async function handleExportOfficeInplace() {
    if (!sourceOffice || !input.trim()) return;
    try {
      const route = autoRoute ?? routeIntensity(input);
      const rewrite = (para: string) =>
        humanize(para, {
          intensity: route.intensity,
          style: api.style,
          conservative: api.strictFidelity,
          enhancementMode,
          genre: genreOverride ?? undefined,
        });
      const rewritten =
        sourceOffice.kind === "pptx"
          ? await rewritePptxInplace(sourceOffice.bytes, { rewrite })
          : await rewriteDocxInplace(sourceOffice.bytes, { rewrite });
      const ext = sourceOffice.kind === "pptx" ? "pptx" : "docx";
      const name = makeDatedName(ext, "保格式");
      pendingDownloadRef.current = { kind: "office-inplace", name };
      const desktop = Boolean(window.downloads?.onDone);
      downloadBlob(rewritten.blob, name);
      setNote(
        desktop
          ? `正在导出 ${name}…请在弹窗里选择保存位置`
          : `已保格式导出 ${name}（改写 ${rewritten.result.paragraphs} 段，跳过 ${rewritten.result.skipped} 段；保留原样式/图片/表格）。`,
      );
    } catch (err: unknown) {
      setNote(`保格式导出失败：${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function handleExport() {
    if (!output) return;
    const name = makeDatedName("txt");
    pendingDownloadRef.current = { kind: "txt", name };
    const desktop = Boolean(window.downloads?.onDone);
    downloadBlob(makeTxtBlob(output), name);
    setNote(desktop ? `正在导出 ${name}…请在弹窗里选择保存位置` : `已导出 ${name}`);
  }

  const checkPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (academic || review || claims) checkPanel.current?.scrollIntoView?.({ block: "nearest" });
  }, [academic, review, claims]);

  // 桌面版导出：主进程在保存框确认/取消后回报 done，避免保存框还没选就谎报「已导出」
  useEffect(() => {
    if (!window.downloads?.onDone) return;
    return window.downloads.onDone((info) => {
      const pending = pendingDownloadRef.current;
      if (!pending) return;
      pendingDownloadRef.current = null;
      if (info.state === "completed") {
        const savedName = info.filename || pending.name;
        setNote(
          pending.kind === "office-inplace"
            ? `已导出 ${savedName}（保留原格式，Office/WPS 可打开）。`
            : pending.kind === "docx"
              ? `已导出 ${savedName}（纯文本内容，Word/WPS 可打开）。`
              : `已导出 ${savedName}`,
        );
      } else if (info.state === "cancelled") {
        setNote("已取消导出");
      } else {
        setNote(`导出中断：${pending.name}`);
      }
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    window.appInfo
      ?.get()
      .then((info) => {
        if (cancelled || !info.head) return;
        setBuildTag(info.head);
      })
      .catch(() => {
        /* 桌面桥不可用：只显示 package.json 版本号 */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div
      className={`app${dragActive ? " drag-over" : ""}`}
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {dragActive && (
        <div className="drop-overlay" role="status" aria-live="polite">
          <div className="drop-card">
            <strong>松开即可导入文件</strong>
            <span>
              支持 .txt / .md / .docx / .pptx / .pdf，单文件 ≤2MB；一次拖多个会进入批量处理
            </span>
          </div>
        </div>
      )}
      <header className="topbar">
        <h1 className="brand">
          <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden="true">
            <path
              d="M8 2h20a6 6 0 0 1 6 6v16l-10 10H8a6 6 0 0 1-6-6V8a6 6 0 0 1 6-6Z"
              fill="var(--cyan)"
            />
            <path d="M20.5 6 8 20h8l-1.5 10L28 15h-9Z" fill="var(--bg)" />
          </svg>
          趣AI味 <span>QuAiWei</span>
          <span className="brand-version" title="当前构建版本与源码提交">
            v{typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "dev"}
            {buildTag ? ` · ${buildTag}` : ""}
          </span>
        </h1>
        <div className="topbar-right">
          <div className="viewswitch" role="group" aria-label="视图模式">
            <button
              aria-pressed={simple}
              onClick={() => switchView("simple")}
              title="显示正文和常用工具"
            >
              简洁
            </button>
            <button
              aria-pressed={!simple}
              onClick={() => switchView("pro")}
              title="查看对比、检测、历史和流水线记录"
            >
              专业
            </button>
          </div>
          <InstallAppButton />
          <button className="gear" onClick={openSettings} aria-label="设置" title="设置">
            <Icon name="settings" size={19} />
            <span>设置</span>
          </button>
        </div>
      </header>
      <div className="workspace-head">
        {simple && !outputHasText ? (
          <ol className="guide" aria-label="使用步骤">
            <li aria-current={!inputHasText ? "step" : undefined}>
              <span>{inputHasText ? <Icon name="check" size={14} /> : "1"}</span>输入原文
            </li>
            <li aria-current={inputHasText ? "step" : undefined}>
              <span>2</span>点击去味
            </li>
            <li>
              <span>3</span>复制结果
            </li>
          </ol>
        ) : simple ? (
          <span className="workspace-title">原文与结果</span>
        ) : (
          <div className="options">
            <label
              className={`mode-tag ${enhancementMode ? "active" : ""} ${longformEligible ? "disabled" : ""}`}
              title={
                longformEligible
                  ? "长文定向下不参与表达增强；关掉长文定向或把稿子降到 1200 字以内即可使用"
                  : "表达增强：叠加方言/插入语/句式片段/主观意见/括号自语等表达特征；可能新增原文没有的口语插话或自问自答，要严格保原意请开启严格保真或选论文/周报/公文预设"
              }
            >
              <input
                type="checkbox"
                checked={enhancementMode}
                disabled={longformEligible}
                onChange={(e) => {
                  setEnhancementMode(e.target.checked);
                  saveEnhancementMode(e.target.checked);
                  setScenarioId(null);
                }}
              />
              表达增强
            </label>

            <label
              className={`mode-tag ${variant === "zh-TW" ? "active" : ""}`}
              title="台湾用词：软件→软体、信息→资讯，顺手把中文里的半角标点转全角。不做简繁转换（字形请过 OpenCC），代码块与链接不动"
            >
              <input
                type="checkbox"
                checked={variant === "zh-TW"}
                onChange={(e) => {
                  const v = e.target.checked ? "zh-TW" : "none";
                  setVariant(v);
                  saveVariant(v);
                }}
              />
              台湾用词
            </label>

            <label
              className={`mode-tag ${structuralMode ? "active" : ""} ${longformEligible ? "disabled" : ""}`}
              title={
                longformEligible
                  ? "长文定向下不参与句序重排；关掉长文定向或把稿子降到 1200 字以内即可使用"
                  : "受限句序重排（默认关）：论说/公文/学术体裁时，对守卫全过的相邻句做至多一次交换——产出是原句排列，不新增任何内容；叙事/人写体裁不受影响"
              }
            >
              <input
                type="checkbox"
                checked={structuralMode}
                disabled={longformEligible}
                onChange={(e) => {
                  setStructuralMode(e.target.checked);
                  saveStructuralMode(e.target.checked);
                  setScenarioId(null);
                }}
              />
              句序重排
            </label>

            <label
              className={`mode-tag ${longformMode ? "active" : ""}`}
              title="长文定向（本地，默认关）：只对可见字 >1200 的长稿生效，按目标段做枚举/收尾动作并逐段保真比较；不调用 API，短稿仍走原来的去味路径。长文生效时表达增强/句序重排/体裁覆盖不参与，前两个开关会置灰"
            >
              <input
                type="checkbox"
                checked={longformMode}
                onChange={(e) => {
                  setLongformMode(e.target.checked);
                  saveLongformMode(e.target.checked);
                }}
              />
              长文定向
            </label>
          </div>
        )}
        <div className="engine-info">
          {longformMode && longformEligible && (
            <span className="mode-tag" title="本轮走本地长文定向（不调用 API）">
              长文定向 · 本地
            </span>
          )}
          {(!longformMode || !longformEligible) &&
            (api.enabled && effectiveKeys(api).length > 0 ? (
              <span
                className="mode-tag"
                title={
                  effectiveDeepMode
                    ? `改写 → LLM评分 → 未达标自动再改写，最多 ${DEEP_MAX_ROUNDS} 轮`
                    : "单次 LLM 改写（设置里可开深度模式）"
                }
              >
                {effectiveDeepMode ? "深度模式" : "LLM 单轮"}
              </span>
            ) : (
              <span className="local-mode">本地引擎</span>
            ))}
          {autoRoute && (
            <span
              className="mode-tag"
              title={`按改前诊断自动选档：${autoRoute.actionLabel}；${autoRoute.reason}。决定本地改写力度；若开启 API 自动预算，也决定 1/3/12 次调用上限，但不会自动启用 LLM。`}
            >
              自动 · {autoRoute.tierLabel} {autoRoute.intensity.toFixed(2)}
            </span>
          )}
          {llmBudgetPlan && (
            <span
              className="mode-tag"
              title={`${llmBudgetPlan.reason} 仅 API 模式生效；不会自动开启 API。`}
            >
              LLM 预算 · {llmBudgetPlan.summary}
            </span>
          )}
          {detector.enabled && detector.url.trim() && (
            <span className="external-mode">自动送检</span>
          )}
          {privacyMode && <span>隐私模式</span>}
        </div>
      </div>
      {(() => {
        const activeScenario = scenarioId ? findScenarioPreset(scenarioId) : null;
        return (
          <div className="scenario-bar" role="group" aria-label="场景预设">
            <span className="scenario-label">场景预设</span>
            <div className="scenario-list">
              {SCENARIO_PRESETS.map((preset) => {
                const active = activeScenario?.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`scene-chip${active ? " active" : ""}`}
                    aria-pressed={active}
                    title={scenarioPresetTitle(preset)}
                    onClick={() => handleScenarioPreset(preset)}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <span className="scenario-hint">
              {activeScenario ? activeScenario.summary : "一键切文风与保真开关，不会自动开启 API"}
            </span>
          </div>
        );
      })()}
      <main className="grid">
        <TextPane
          label="原文"
          value={input}
          onChange={handleInputChange}
          onHotkey={handleInputHotkey}
          placeholder="把 AI 写的文章粘进来，或导入文件…"
          actions={
            <>
              <button onClick={handleSample}>
                <Icon name="example" />
                示例
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".txt,.md,.markdown,.docx,.pptx,.pdf,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                onChange={handleImportFile}
                hidden
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                title="导入 .txt / .md / .docx / .pptx / .pdf，可多选批量处理，单文件 ≤2MB；也可直接拖文件到窗口"
              >
                <Icon name="upload" />
                导入
              </button>
            </>
          }
          footer={
            <button onClick={handleClear} title="清空原文和结果" disabled={!input && !output}>
              <Icon name="clear" size={15} />
              清空
            </button>
          }
        />
        <div className="controls">
          <div className="main-actions">
            <button
              className="ghost"
              onClick={handleReview}
              disabled={!inputHasText}
              title="列出命中套话的句子和修改建议，保留原文"
            >
              <Icon name="search" />
              审题
            </button>
            <button
              className="ghost"
              onClick={handleAcademicCheck}
              disabled={!inputHasText}
              title="核对数字、引用、结构和断言。没有结果时先在本地生成学术稿。"
            >
              <Icon name="school" size={19} />
              学术自检
            </button>
            <button
              className="ghost"
              onClick={handleClaimAudit}
              disabled={!inputHasText}
              title="只报告模糊归因、无证据拔高、开头/结尾套路、模型残留和假平衡，不改稿。"
            >
              声明审计
            </button>
            {progress ? (
              <button
                className="primary run cancel-run"
                aria-label="取消处理"
                onClick={() => {
                  cancelPendingRun();
                  setNote("已取消本次改写，原文和现有结果已保留。");
                }}
              >
                <span>取消</span>
                <small aria-live="polite">
                  {progress}
                  {runElapsed > 0 ? ` · 已等待 ${runElapsed} 秒` : ""}
                </small>
              </button>
            ) : (
              <button
                className="primary run"
                onClick={() => void handleHumanize()}
                disabled={loading || !inputHasText}
                aria-busy={loading}
                title="按改前诊断自动选强度后去味；Ctrl + Enter 或 ⌘ + Enter 也可触发"
              >
                <Icon name="bolt" size={19} />
                <span>{loading ? "处理中…" : "去味"}</span>
                {loading && runElapsed > 0 && (
                  <small className="run-elapsed" aria-live="polite">
                    已等待 {runElapsed} 秒
                  </small>
                )}
                {!loading && <kbd aria-hidden="true">Ctrl ↵</kbd>}
              </button>
            )}
          </div>
        </div>
        <TextPane
          result
          label="去味结果"
          value={output}
          onChange={handleOutputChange}
          busy={loading}
          placeholder="点击「去味」生成结果"
          actions={
            <>
              {inputHasText && outputHasText && (
                <button
                  className="review-trigger"
                  disabled={loading}
                  onClick={() => setReviewOpen(true)}
                >
                  <Icon name="edit" size={16} />
                  逐句审阅
                </button>
              )}
              <button onClick={copy} disabled={!output}>
                <Icon name="copy" />
                复制
              </button>
            </>
          }
          footer={
            <span className="edit-tip">
              <Icon name="edit" size={14} />
              可直接编辑
            </span>
          }
        />
      </main>

      {!simple && (
        <div className="tools">
          <button
            className="ghost"
            onClick={handleExport}
            disabled={!output}
            title="把去味结果下载为 .txt"
          >
            <Icon name="download" />
            导出 .txt
          </button>
          {sourceOffice && (
            <button
              className="ghost"
              onClick={() => void handleExportOfficeInplace()}
              disabled={!output}
              title="按当前本地设置改写原始 .docx/.pptx，保留原样式、图片、表格、批注、公式/动画；不调用 API；LLM 结果请用「导出 .docx」"
            >
              <Icon name="download" />
              保格式导出
            </button>
          )}
          <button
            className="ghost"
            onClick={handleExportDocx}
            disabled={!output}
            title="把去味结果下载为 .docx（纯文本内容，Word/WPS 可打开）"
          >
            <Icon name="download" />
            导出 .docx
          </button>
          <button
            className="ghost"
            onClick={() => setShowDiff(true)}
            disabled={!inputHasText || !outputHasText}
          >
            对比
          </button>
          <details className="tools-more">
            <summary>更多工具</summary>
            <div className="tools-more-menu">
              <button
                className="ghost"
                onClick={handleExplain}
                disabled={!inputHasText || !outputHasText}
                title="逐条列出这次改动属于哪类规则、依据是哪张表"
              >
                为什么这么改
              </button>
              <button className="ghost" onClick={() => setShowHistory(true)}>
                <Icon name="history" />
                历史
              </button>
              <button
                className="ghost"
                onClick={handleFingerprint}
                disabled={!outputHasText && !inputHasText}
              >
                指纹体检
              </button>
              <button className="ghost" onClick={handleLocalDetect} disabled={!inputHasText}>
                本地检测
              </button>
            </div>
          </details>
        </div>
      )}

      {inputHasText && outputHasText && !loading && (
        <EditOverview
          input={input}
          output={output}
          style={api.style}
          onReview={() => setReviewOpen(true)}
        />
      )}
      {/* 结果条：简洁档的「交稿动作」集中在这里。
          分数给结论（不只是数字），按钮给下一步（复制 / 导出）。 */}
      {simple && outputHasText && (
        <div className="resultbar">
          <div className="result-score">
            {before && after ? (
              <>
                <span
                  className="result-label"
                  title="本地规则命中分，只能比较同一篇稿子的前后变化，不能据此判断是否像人写"
                >
                  套话指数
                </span>
                <b className="result-num">{before.score}</b>
                <span className="result-arrow">→</span>
                <b className={after.score > before.score ? "result-num higher" : "result-num"}>
                  {after.score}
                </b>
                <span className="result-hint">
                  {describeEdit(input, output)} · {scoreVerdict(after.score)}
                </span>
              </>
            ) : (
              <span className="result-hint">当前文本没有对应评分，请核对原文与结果</span>
            )}
          </div>
          {registerCompare && (
            <div
              className="result-score"
              title="语体指数：量的是书面度，不是 AI 味。真人公文会得高分；与上面的套话指数互补着看"
            >
              <span className="result-label">语体</span>
              <b className="result-num">{registerCompare.before.index}</b>
              <span className="result-arrow">→</span>
              <b className="result-num">{registerCompare.after.index}</b>
              <span className="result-hint">{registerCompare.after.label}</span>
            </div>
          )}
          <div className="result-actions">
            <button className="primary" onClick={copy}>
              <Icon name="copy" />
              复制结果
            </button>
            {sourceOffice && (
              <button
                className="ghost"
                onClick={() => void handleExportOfficeInplace()}
                title="按当前本地设置改写原始 .docx/.pptx，保留原样式、图片、表格、批注、公式/动画；不调用 API；LLM 结果请用「导出 .docx」"
              >
                <Icon name="download" />
                保格式导出
              </button>
            )}
            <button className="ghost" onClick={handleExportDocx}>
              <Icon name="download" />
              导出 .docx
            </button>
            <button className="ghost" onClick={handleExport}>
              <Icon name="download" />
              导出 .txt
            </button>
          </div>
        </div>
      )}

      {note && (
        <div className="note" role="status">
          {note}
        </div>
      )}

      <div ref={checkPanel}>
        {academic && (
          <AcademicPanel
            audit={academic.audit}
            mode={academic.mode}
            onClose={() => setAcademic(null)}
            onRun={() => void handleHumanize(true)}
          />
        )}
        {claims && (
          <ClaimAuditPanel
            report={claims.report}
            mode={claims.mode}
            onClose={() => setClaims(null)}
          />
        )}
        {/* 审题面板不藏进简洁档——它就是给"只想看看问题在哪"的人用的 */}
        {review && (
          <ReviewPanel
            report={review}
            text={input}
            onClose={() => setReview(null)}
            onRun={() => {
              setReview(null);
              void handleHumanize();
            }}
            onClean={(cleaned) => {
              const r = cleanInputJunk(input);
              handleInputChange(cleaned); // 原文一改：旧 diff 归因与痕迹地图一并作废（内含 setReview(null)）
              setNote(
                `输入清洗完成：隐形字符 ${r.removed.invisible} · 聊天残渣 ${r.removed.chatbot} · 重复标点 ${r.removed.punct}（共 ${r.total} 处）。`,
              );
            }}
          />
        )}
      </div>
      {!simple && (
        <FingerprintPanel
          fingerprint={fingerprint}
          fidelity={fidelity}
          checkingOutput={outputHasText}
          pplEnabled={pplEnabled}
          pplState={pplState}
          pplFeature={pplFeature}
          pplIssues={pplIssues}
          pplProgress={pplProgress}
          pplNote={pplNote}
          onDownloadPpl={() => void ensurePpl()}
        />
      )}

      {!simple && before && after && (
        <div className="scores">
          <ScoreBadge label="去味前 · 套话指数" s={before} tone="before" />
          <ScoreBadge label="去味后 · 套话指数" s={after} tone="after" />
          <div className="delta">
            <div className="delta-label">风险分差</div>
            <div
              className="delta-value"
              style={{ color: after.score <= before.score ? "#3ddc97" : "#ff5d6c" }}
            >
              {before.score - after.score > 0 ? "−" : "+"}
              {Math.abs(before.score - after.score)}
            </div>
          </div>
          {registerCompare && (
            <div
              className="delta"
              title="语体指数：量的是书面度，不是 AI 味。真人公文会得高分；与套话指数互补着看"
            >
              <div className="delta-label">语体（书面度）</div>
              <div className="delta-value" style={{ color: "#8ab4f8" }}>
                {registerCompare.before.index}→{registerCompare.after.index}
              </div>
              <div className="delta-label">{registerCompare.after.label}</div>
            </div>
          )}
        </div>
      )}

      {!simple && (
        <PipelineTracePanel
          trace={trace}
          bestOfTried={lastRun?.bestOfTried}
          llmPath={lastRun?.llm}
        />
      )}

      {!simple && (
        <BenchmarkPanel
          output={output}
          after={after}
          roundScores={roundScores}
          judging={judging}
          detecting={detecting}
          api={api}
          detector={detector}
          judgeScore={judgeScore}
          judgeCritique={judgeCritique}
          detectorScore={detectorScore}
          onJudge={handleJudge}
          onDetect={handleDetect}
          onGenreChange={setGenreOverride}
        />
      )}

      {!simple && explainItems && (
        <ExplainPanel items={explainItems} onClose={() => setExplainItems(null)} />
      )}

      {!simple && (detectIn || detectOut) && (
        <LocalDetectPanel
          detectIn={detectIn}
          detectOut={detectOut}
          showFeatures={showDetectFeatures}
          onToggleFeatures={() => setShowDetectFeatures((v) => !v)}
        />
      )}

      {batchFiles && (
        <BatchModal
          files={batchFiles}
          api={api}
          intensity={intensity}
          autoIntensity
          enhancementMode={enhancementMode}
          structural={structuralMode}
          genre={genreOverride ?? undefined}
          local={local}
          detector={detector}
          detectorPresets={detectorPresets}
          onClose={() => setBatchFiles(null)}
          onOpen={(text, outputText, name) => {
            cancelPendingRun();
            invalidateAnalysis();
            setInput(text);
            setOutput(outputText);
            setSourceOffice(null);
            setAutoRoute(null);
            setBefore(aiScore(text));
            setAfter(aiScore(outputText));
            setRegisterCompare({
              before: registerIndex(text),
              after: registerIndex(outputText),
            });
            // v0.9.64：批量载入的是**另一篇**稿子，逐篇运行期的状态必须一起清掉——
            // 否则对标/判定/本地检测三个面板会把上一篇的数字挂在新稿上
            // （正常跑那条路径在 handleHumanize 开头做的是同一件事，这里对齐）。
            setRoundScores([]);
            setFingerprint(null);
            setFidelity(null);
            setTrace(null);
            setLastRun(null);
            setExplainItems(null);
            setReview(null);
            setJudgeScore(null);
            setJudgeCritique([]);
            setDetectorScore(null);
            setDetectIn(detectAI(text));
            setDetectOut(detectAI(outputText));
            setNote(`已载入批量结果：${name}`);
            setBatchFiles(null);
          }}
        />
      )}

      {showSettings && (
        <SettingsModal
          api={api}
          detector={detector}
          enhancementMode={enhancementMode}
          pplEnabled={pplEnabled}
          local={local}
          protectedTerms={protectedTermsRaw}
          privacyMode={privacyMode}
          onClose={() => setShowSettings(false)}
          onSave={handleSaveSettings}
        />
      )}

      {reviewOpen && (
        <SentenceReview
          input={input}
          draft={selection?.draft ?? output}
          previous={selection?.restored}
          onApply={applySelection}
          onClose={() => setReviewOpen(false)}
        />
      )}
      {showDiff && inputHasText && outputHasText && (
        <DiffView before={input} after={output} onClose={() => setShowDiff(false)} />
      )}

      {showHistory && (
        <HistoryPanel
          entries={history}
          onLoad={(e) => {
            cancelPendingRun();
            invalidateAnalysis();
            setInput(e.input);
            setOutput(e.output);
            setSourceOffice(null);
            setAutoRoute(null);
            setNote(`已载入历史记录（${e.timestamp}）`);
          }}
          onClear={() => {
            clearHistory();
            setHistory([]);
          }}
          onClose={() => setShowHistory(false)}
        />
      )}
    </div>
  );
}
