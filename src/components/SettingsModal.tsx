import { useEffect, useRef, useState } from "react";
import {
  ApiConfig,
  DEFAULT_API,
  RewriteStyle,
  DEEP_MAX_ROUNDS,
  DEEP_TARGET_SCORE,
  SENSENOVA_PRESET,
} from "../api/llm";
import {
  AMD_MODEL,
  AMD_PROXY,
  BAILU_ENDPOINT,
  BAILU_MODEL,
  BAILU_MODELS,
  DISCOVERY_ENDPOINT,
  DISCOVERY_MODEL,
  DISCOVERY_MODELS,
  isAmdBaseUrl,
  isBailuBaseUrl,
  isDiscoveryBaseUrl,
} from "../api/providers";
import { DetectorConfig, DEFAULT_DETECTOR } from "../api/detector";
import { DEFAULT_TEST_TIMEOUT_MS, testApiConnection } from "../api/connection-test";
import { hasSecureStore } from "../store";
import {
  loadDetectorPresets,
  saveDetectorPresets,
  upsertDetectorPreset,
  type DetectorPreset,
} from "../store";
import type { LocalSettings } from "../store";
import { extractVoiceProfile, VOICE_SAMPLE_MIN } from "../engine/voice-profile";
import { parseProjectProfile } from "../engine/project-profile";

interface SettingsModalProps {
  api: ApiConfig;
  detector: DetectorConfig;
  enhancementMode: boolean;
  pplEnabled: boolean;
  local: LocalSettings;
  /** v0.9.15：自定义保护术语原文（换行/逗号分隔），实时注入 term-protect */
  protectedTerms: string;
  privacyMode?: boolean;
  onClose: () => void;
  onSave: (
    api: ApiConfig,
    detector: DetectorConfig,
    enhancementMode: boolean,
    pplEnabled: boolean,
    local: LocalSettings,
    protectedTerms: string,
    privacyMode: boolean,
  ) => void;
}

// v0.9.8 P0 收敛（七）：默认风格由 casual 改为 plain（见 DEFAULT_API.style 注释）。
// 因此「默认」标记从 casual 移到 plain；casual 保留为"更口语"的强表达档。
//
// 为什么不是 casual 做默认：实测（scripts/_style_cost.ts）casual 的四个口语注入器
// 会往文本里塞垫词（要我说/说真的/不信？那你自己试试），而这些正是机器味检测的
// 命中词 —— 等于一边拆机器味一边造机器味。plain 四组样本 80/80 全过且最高分
// 压在 20 以下，casual 三组漏判、最高分冲到 40。
const STYLE_OPTIONS: { value: RewriteStyle; label: string }[] = [
  { value: "plain", label: "平实书面（默认）" },
  { value: "casual", label: "自然口语（更口语化）" },
  { value: "academic", label: "学术体（论文降AIGC）" },
];

export function SettingsModal({
  api,
  detector,
  enhancementMode,
  pplEnabled,
  local,
  protectedTerms,
  privacyMode = false,
  onClose,
  onSave,
}: SettingsModalProps) {
  // 草稿态：模态内编辑不立即持久化，点「保存」统一落盘，避免半保存的中间态
  const [draftApi, setDraftApi] = useState<ApiConfig>(api);
  const [draftDetector, setDraftDetector] = useState<DetectorConfig>(detector);
  const [draftEnhancement, setDraftEnhancement] = useState<boolean>(enhancementMode);
  const [draftPpl, setDraftPpl] = useState<boolean>(pplEnabled);
  const [draftLocal, setDraftLocal] = useState<LocalSettings>(local);
  const [draftTerms, setDraftTerms] = useState<string>(protectedTerms);
  const [draftPrivacy, setDraftPrivacy] = useState<boolean>(privacyMode);
  // 温度输入中间态：允许清空/逐字编辑，失焦时才归一化进草稿（避免受控回弹跳值）
  const [tempText, setTempText] = useState(String(api.temperature));
  // v0.9.62 达标线输入中间态：同上，允许清空（清空 = 回默认 DEEP_TARGET_SCORE）
  const [targetText, setTargetText] = useState(String(api.deepTargetScore ?? DEEP_TARGET_SCORE));
  // v0.9.67：检测器预设（多档切换）。名字即主键；应用时只覆盖 URL / 点路径 / 刻度三样，
  // 不碰 apiKey（它走 secureStore，明文预设里也不存）
  const [presets, setPresets] = useState<DetectorPreset[]>(() => loadDetectorPresets());
  const [presetName, setPresetName] = useState("");
  const [activePreset, setActivePreset] = useState("");
  const [profileMsg, setProfileMsg] = useState("");
  // v0.9.106：LLM 连通性测试状态；用序号丢弃「用户已改配置后才回来」的旧结果
  const [connTest, setConnTest] = useState<{
    state: "idle" | "testing" | "ok" | "fail";
    message: string;
  }>({ state: "idle", message: "" });
  const connTestSeq = useRef(0);
  // v0.9.108：测试连接最长等待 40 秒，显示已等待秒数，避免用户误以为界面卡住
  const [connElapsed, setConnElapsed] = useState(0);

  // Esc 关闭模态（桌面应用标配交互）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (connTest.state !== "testing") return;
    setConnElapsed(0);
    const timer = window.setInterval(() => setConnElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [connTest.state]);

  const updateApi = (patch: Partial<ApiConfig>) => {
    connTestSeq.current++;
    setConnTest({ state: "idle", message: "" });
    setDraftApi({ ...draftApi, ...patch });
  };

  async function handleTestConnection() {
    if (connTest.state === "testing") return;
    const seq = ++connTestSeq.current;
    setConnTest({ state: "testing", message: "正在发送最小请求测试连接…" });
    const res = await testApiConnection(draftApi);
    if (seq !== connTestSeq.current) return;
    if (res.ok) {
      setConnTest({
        state: "ok",
        message: `连接成功：${res.model} 已响应（${res.latencyMs} ms）。改完记得点「保存」。`,
      });
    } else {
      setConnTest({ state: "fail", message: `连接失败：${res.error}` });
    }
  }
  const updateDetector = (patch: Partial<DetectorConfig>) =>
    setDraftDetector({ ...draftDetector, ...patch });
  const importProfile = async (file: File) => {
    try {
      const profile = parseProjectProfile(await file.text());
      if (profile.terms.length) {
        setDraftTerms((prev) => {
          const existing = prev
            .split(/[\n,，、;；]/)
            .map((s) => s.trim())
            .filter((s) => s.length >= 2);
          return [...new Set([...existing, ...profile.terms])].join("\n");
        });
      }
      if (profile.voiceSample) updateApi({ voiceSample: profile.voiceSample });
      const bits = [
        profile.terms.length ? `术语 ${profile.terms.length} 个` : "",
        profile.voiceSample ? `声线样本 ${profile.voiceSample.length} 字` : "",
      ].filter(Boolean);
      setProfileMsg(
        bits.length
          ? `已读取 ${file.name}：${bits.join(" / ")}。点「保存」后生效。`
          : `已读取 ${file.name}，但没有找到「## 不动」或「## 语感样本」段落。`,
      );
    } catch (e) {
      setProfileMsg(`读取失败：${e instanceof Error ? e.message : String(e)}`);
    }
  };
  // 声线样本实时画像预览（纯函数，输入变化即重算）
  const voiceProfile = extractVoiceProfile(draftApi.voiceSample ?? "");
  const amd = isAmdBaseUrl(draftApi.baseUrl);
  const bailu = isBailuBaseUrl(draftApi.baseUrl);
  const discovery = isDiscoveryBaseUrl(draftApi.baseUrl);
  const useAmdProxy = amd && (draftApi.baseUrl.trim().startsWith("/") || hasSecureStore());

  return (
    <div className="modal-mask" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label="API 设置"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-head">
          <span>API 设置（可选）</span>
          <button onClick={onClose} aria-label="关闭设置" autoFocus>
            ✕
          </button>
        </div>
        <p className="modal-tip">
          默认使用本地引擎。想用 LLM 增强：① 点一个服务商预置，或手动填 Base URL / Key / 模型 → ②
          点「测试连接」确认能通 → ③ 勾选「启用 API」并保存。
        </p>
        <label className="row">
          <span>启用 API</span>
          <input
            type="checkbox"
            checked={draftApi.enabled}
            onChange={(e) => updateApi({ enabled: e.target.checked })}
          />
        </label>
        <div className="row">
          <span>AMD 中国站</span>
          <button
            type="button"
            className="ghost sm"
            onClick={() =>
              updateApi({
                enabled: true,
                baseUrl: AMD_PROXY,
                model: AMD_MODEL,
                ...(isAmdBaseUrl(draftApi.baseUrl) ? {} : { apiKey: "", apiKeys: "" }),
                judgeModel: "",
                altModel: "",
                reasoningEffort: undefined,
                disableThinking: false,
                deepMode: false,
                contestSamples: 1,
              })
            }
          >
            使用 AMD DeepSeek
          </button>
        </div>
        <div className="row">
          <span>白鹿 BAILU</span>
          <button
            type="button"
            className="ghost sm"
            onClick={() =>
              updateApi({
                enabled: true,
                baseUrl: BAILU_ENDPOINT,
                model: BAILU_MODEL,
                ...(isBailuBaseUrl(draftApi.baseUrl) ? {} : { apiKey: "", apiKeys: "" }),
                judgeModel: "",
                altModel: "",
                reasoningEffort: undefined,
                disableThinking: false,
                deepMode: false,
                contestSamples: 1,
              })
            }
          >
            使用白鹿 BAILU
          </button>
        </div>
        <div className="row">
          <span>书生 TokenPlan</span>
          <button
            type="button"
            className="ghost sm"
            onClick={() =>
              updateApi({
                enabled: true,
                baseUrl: DISCOVERY_ENDPOINT,
                model: DISCOVERY_MODEL,
                ...(isDiscoveryBaseUrl(draftApi.baseUrl) ? {} : { apiKey: "", apiKeys: "" }),
                judgeModel: "",
                altModel: "",
                reasoningEffort: undefined,
                disableThinking: true,
                deepMode: false,
                contestSamples: 1,
              })
            }
          >
            使用书生 TokenPlan
          </button>
        </div>
        {amd ? (
          <p className="modal-tip">
            {hasSecureStore()
              ? "AMD 中国站 · 通过桌面应用本机转发。填写 AMD 密钥后保存即可。"
              : useAmdProxy
                ? "AMD 中国站 · 由当前站点转发。请仅在可信站点填写密钥。静态部署需单独配置转发。"
                : "AMD 网页直连可能失败。点击上方按钮改用同源转发，保留当前 AMD 密钥。"}
          </p>
        ) : bailu ? (
          <p className="modal-tip">
            白鹿 BAILU · 直连 OpenAI 兼容接口，预置 {BAILU_MODEL} 单轮；请填写 sk-
            开头的密钥。切换到其他服务商会清空草稿中的旧 Key，保存后生效。
          </p>
        ) : discovery ? (
          <p className="modal-tip">
            书生 TokenPlan · 预置 {DISCOVERY_MODEL} 并已关闭深度思考；当前账号额度紧张时 429
            会自动回退本地引擎。切换服务商会清空草稿中的旧 Key。
          </p>
        ) : draftApi.apiKey || draftApi.apiKeys ? (
          <p className="modal-tip">切换到以下预置会清空草稿中的其他服务密钥，保存后生效。</p>
        ) : null}
        <label className="row">
          <span>Base URL</span>
          <input
            value={draftApi.baseUrl}
            onChange={(e) => updateApi({ baseUrl: e.target.value })}
            placeholder={DEFAULT_API.baseUrl}
          />
        </label>
        {!amd && draftApi.baseUrl.trim().startsWith("/") && (
          <p className="modal-tip" style={{ marginTop: -6 }}>
            ⚠️ 以 / 开头的相对路径只在 <b>开发和预览服务器</b>或 <b>Electron 桌面版</b>
            下可用。把 dist/ 托管到静态空间的用户需自备反向代理，或改填 CORS 放行的服务商 （如
            https://api.openai.com/v1）。
          </p>
        )}
        <label className="row">
          <span>API Key</span>
          <input
            type="password"
            value={draftApi.apiKey}
            onChange={(e) => updateApi({ apiKey: e.target.value })}
            placeholder={amd ? "rc-..." : "sk-..."}
          />
        </label>
        {!hasSecureStore() && (
          <p className="modal-tip" style={{ marginTop: -6, color: "var(--warn)" }}>
            ⚠️ Web 版 Key 以明文存储于浏览器 localStorage，关闭页面后仍在。 如担心安全，请使用
            Electron 桌面版（系统级加密存储），或退出前手动清除浏览器数据。
          </p>
        )}
        <label className="row">
          <span>模型</span>
          <input
            value={draftApi.model}
            onChange={(e) => updateApi({ model: e.target.value })}
            placeholder={DEFAULT_API.model}
            list="quaiwei-model-list"
          />
          <datalist id="quaiwei-model-list">
            <option value="stealth/ox-alpha">OpenRouter · Ox Alpha（1M 上下文）</option>
            <option value="deepseek-v4-flash">SenseNova · deepseek-v4-flash</option>
            <option value="glm-5.2">SenseNova · glm-5.2</option>
            <option value="sensenova-6.8-flash-lite">SenseNova · flash-lite</option>
            <option value={AMD_MODEL}>AMD · DeepSeek V4.1 Flash</option>
            {BAILU_MODELS.map((m) => (
              <option key={`bailu-${m}`} value={m}>
                白鹿 · {m}
              </option>
            ))}
            {DISCOVERY_MODELS.map((m) => (
              <option key={`discovery-${m}`} value={m}>
                书生 TokenPlan · {m}
              </option>
            ))}
            <option value="gpt-4o-mini">OpenAI · gpt-4o-mini</option>
          </datalist>
        </label>
        <div className="row">
          <span>连通性检查</span>
          <button
            type="button"
            className="ghost sm"
            onClick={() => void handleTestConnection()}
            disabled={connTest.state === "testing"}
            title="用当前填写的 Base URL / Key / 模型发一条最小请求，不保存设置、不消耗改写预算"
          >
            {connTest.state === "testing" ? "测试中…" : "测试连接"}
          </button>
        </div>
        {connTest.state !== "idle" && (
          <p
            className="modal-tip"
            role="status"
            aria-live="polite"
            style={{
              marginTop: -6,
              color:
                connTest.state === "ok"
                  ? "var(--lime)"
                  : connTest.state === "fail"
                    ? "var(--danger)"
                    : undefined,
            }}
          >
            {connTest.state === "testing"
              ? `正在发送最小请求测试连接…已等待 ${connElapsed} 秒（最长 ${Math.round(DEFAULT_TEST_TIMEOUT_MS / 1000)} 秒）`
              : connTest.message}
          </p>
        )}
        <label className="row" style={{ alignItems: "flex-start" }}>
          <span>
            Key 池
            <br />
            <small style={{ color: "var(--muted)" }}>
              每行一个
              <br />
              429 自动切换
            </small>
          </span>
          <textarea
            value={draftApi.apiKeys ?? ""}
            onChange={(e) => updateApi({ apiKeys: e.target.value })}
            placeholder={amd ? "rc-...\nrc-..." : "sk-...\nsk-..."}
          />
        </label>
        <label className="row">
          <span>SenseNova 预置</span>
          <button
            className="ghost sm"
            onClick={() =>
              updateApi({
                enabled: true,
                baseUrl: SENSENOVA_PRESET.baseUrl,
                apiKey: SENSENOVA_PRESET.keys[0] ?? "",
                apiKeys: SENSENOVA_PRESET.keys.join("\n"),
                model: "deepseek-v4-flash",
                judgeModel: "glm-5.2",
                // v0.9.56：原为 deepseek-v4-pro，2026-10-19 实测网关已下线（404），
                // 改写后的 deepseek-v4.1-flash 又在售但套餐无权限（403）。
                // kimi-k3 实测可用，且与主模型 deepseek 跨族——竞争要的是多样性。
                altModel: "kimi-k3",
              })
            }
            disabled={SENSENOVA_PRESET.keys.length === 0}
            title={
              SENSENOVA_PRESET.keys.length === 0
                ? "未检测到本地 Key（环境变量 SENSENOVA_KEYS 或 scripts/.sensenova-keys），请手动填入或参考 README 配置"
                : "内置 SenseNova 网关常驻通道（2026-09-01 实测可用）：deepseek-v4-flash 主力 + glm-5.2 交叉评判 + " +
                  SENSENOVA_PRESET.keys.length +
                  " Key 自动轮换"
            }
          >
            填入 SenseNova 常驻通道{SENSENOVA_PRESET.keys.length === 0 ? "（未配置 Key）" : ""}
          </button>
        </label>
        <label className="row">
          <span>评判模型</span>
          <input
            value={draftApi.judgeModel}
            onChange={(e) => updateApi({ judgeModel: e.target.value })}
            placeholder="留空=用主模型；建议填不同家族"
          />
        </label>
        <label className="row">
          <span>备选改写</span>
          <input
            value={draftApi.altModel}
            onChange={(e) => updateApi({ altModel: e.target.value })}
            placeholder="可选；如 glm-5.2，首轮双模型竞争"
          />
        </label>
        <p className="modal-tip" style={{ marginTop: -6 }}>
          交叉评判：实测同一去味文本主模型（deepseek）自评 30 分、glm-5.2 评 4 分——
          填一个不同家族的模型（如 glm-5.2 或
          sensenova-6.7-flash-lite）评分更客观，痕迹指认也更犀利。
        </p>
        <label className="row">
          <span>一键配置</span>
          <button
            className="ghost sm"
            onClick={() => {
              updateApi({
                ...(isAmdBaseUrl(draftApi.baseUrl) ? { apiKey: "", apiKeys: "" } : {}),
                baseUrl: "https://openrouter.ai/api/v1",
                model: "stealth/ox-alpha",
                reasoningEffort: "max",
                enabled: true,
              });
            }}
            title="Ox Alpha：1M 上下文，最大推理强度，支持多模态输入"
          >
            填入 OpenRouter + Ox Alpha
          </button>
        </label>
        <label className="row">
          <span>推理强度</span>
          <select
            value={draftApi.reasoningEffort || ""}
            onChange={(e) =>
              updateApi({
                reasoningEffort: (e.target.value as ApiConfig["reasoningEffort"]) || undefined,
              })
            }
          >
            <option value="">关闭（非推理模型）</option>
            <option value="low">低</option>
            <option value="medium">中</option>
            <option value="high">高</option>
            <option value="max">最大（1M 上下文 + 最高推理）</option>
            <option value="x-high">极限</option>
          </select>
        </label>
        <label className="row">
          <span>温度</span>
          <input
            type="number"
            step="0.1"
            min={0}
            max={2}
            value={tempText}
            onChange={(e) => {
              setTempText(e.target.value);
              const v = parseFloat(e.target.value);
              if (Number.isFinite(v)) updateApi({ temperature: v });
            }}
            onBlur={() => {
              const v = parseFloat(tempText);
              const clamped = Number.isFinite(v) ? Math.max(0, Math.min(2, v)) : api.temperature;
              updateApi({ temperature: clamped });
              setTempText(String(clamped));
            }}
          />
        </label>
        <label className="row">
          <span>文风</span>
          <select
            value={draftApi.style}
            onChange={(e) => updateApi({ style: e.target.value as RewriteStyle })}
          >
            {STYLE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <span>人味人格</span>
          <select
            value={draftApi.persona ?? "default"}
            onChange={(e) =>
              updateApi({ persona: e.target.value as "default" | "netgen" | "classic" })
            }
          >
            <option value="default">自然口语（默认）</option>
            <option value="netgen">网络世代（句碎判断直接）</option>
            <option value="classic">老派文青（书面骨架留余韵）</option>
          </select>
        </label>
        <p className="modal-tip" style={{ marginTop: -6 }}>
          人味人格：同一口语语体下的风格分档——不同平台读者口味不同，也避免单一模板被检测器
          针对性统计。仅对 LLM 改写生效。
        </p>
        <label className="row" style={{ alignItems: "flex-start" }}>
          <span>声线样本</span>
          <textarea
            value={draftApi.voiceSample ?? ""}
            onChange={(e) => updateApi({ voiceSample: e.target.value })}
            placeholder={`粘贴 2~3 段你自己写的东西（≥${VOICE_SAMPLE_MIN} 字）。本地引擎会按样本调整句长、起伏目标与破折号/省略号上限；LLM 通道还会模仿你的口气。请先去掉个人信息。`}
          />
        </label>
        {voiceProfile ? (
          <p className="modal-tip" style={{ marginTop: -6 }}>
            已识别声线：句均 {voiceProfile.avgLen} 字 · 起伏 {voiceProfile.cv} · 短句{" "}
            {(voiceProfile.shortRatio * 100).toFixed(0)}% / 长句{" "}
            {(voiceProfile.longRatio * 100).toFixed(0)}% · 破折号 {voiceProfile.dashPer1k} 处/千字
          </p>
        ) : (draftApi.voiceSample ?? "").trim() ? (
          <p className="modal-tip" style={{ marginTop: -6, color: "var(--warn)" }}>
            样本不足 {VOICE_SAMPLE_MIN} 字（含标点）暂不生效——太短画不出可信的声线画像，改写会
            照旧走默认风格。
          </p>
        ) : (
          <p className="modal-tip" style={{ marginTop: -6 }}>
            声线样本（可选）：粘贴你自己的写作节选。本地引擎会按样本调整句长/起伏目标，并把破折号、
            省略号上限向你的习惯靠拢（只统计画像，不把样本原句写进改写稿）；走 LLM 通道时还会模仿
            口气与过渡方式。
          </p>
        )}
        {voiceProfile && (
          <p className="modal-tip">
            走 LLM 通道时，样本节选会随改写请求发送给所选模型，请先去掉个人信息；本地引擎只在
            内存中统计画像，不发送任何请求。
            {voiceProfile.sentences < 3
              ? "样本不足三句，暂不参与候选节奏比较。"
              : "首轮多稿时，会比较有足够句子的候选与样本的节奏。"}
          </p>
        )}
        <label className="row">
          <span>按诊断自动选 LLM 预算</span>
          <input
            type="checkbox"
            checked={draftApi.autoLlmBudget ?? false}
            onChange={(e) => updateApi({ autoLlmBudget: e.target.checked })}
          />
        </label>
        <p className="modal-tip" style={{ marginTop: -6 }}>
          开启后按改前诊断自动选调用预算：快速 ≤1 次 / 90 秒、标准 ≤4 次 / 150 秒、严格 ≤20 次 / 300
          秒，并覆盖下面的深度模式、严格保真、调用上限和最长等待。只影响 API 模式，不会自动开启
          API；每次实际预算会在结果上方显示。AMD 网关下还会按体裁选模型： 操作步骤/流程说明走
          DeepSeek，其它文本走 Qwen（Qwen 自动关思考）。
        </p>
        <label className="row">
          <span>深度模式</span>
          <input
            type="checkbox"
            checked={draftApi.deepMode}
            disabled={draftApi.autoLlmBudget}
            onChange={(e) => updateApi({ deepMode: e.target.checked })}
          />
        </label>
        <p className="modal-tip" style={{ marginTop: -6 }}>
          深度模式：改写 → LLM 评分 → 未达标带分数反馈自动再改写，最多 {DEEP_MAX_ROUNDS}{" "}
          轮。评判员首轮打分偏高（严评）时自动按首轮分锚定放宽达标线。所需时间和调用量会增加，效果需逐稿核对。
        </p>
        {draftApi.deepMode && !draftApi.autoLlmBudget && (
          <>
            <label className="row">
              <span>达标线</span>
              <input
                type="number"
                min={1}
                max={100}
                step={1}
                value={targetText}
                onChange={(e) => {
                  const raw = e.target.value;
                  setTargetText(raw);
                  const v = parseInt(raw, 10);
                  // 空 = 回默认（undefined 让下游沿用 DEEP_TARGET_SCORE）；越界先不动，
                  // 失焦时再钳制——否则输到"1"之前那一帧会被弹成 10，用户根本打不出个位数。
                  updateApi({
                    deepTargetScore: raw.trim() === "" || !Number.isFinite(v) ? undefined : v,
                  });
                }}
                onBlur={() => {
                  const v = parseInt(targetText, 10);
                  if (!Number.isFinite(v)) {
                    setTargetText(String(DEEP_TARGET_SCORE));
                    updateApi({ deepTargetScore: undefined });
                    return;
                  }
                  const clamped = Math.max(1, Math.min(100, v));
                  setTargetText(String(clamped));
                  updateApi({ deepTargetScore: clamped });
                }}
              />
            </label>
            <p className="modal-tip" style={{ marginTop: -6 }}>
              LLM 评判 ≤ 此分即收手（默认 {DEEP_TARGET_SCORE}，范围 1~100）。调低 = 多压几轮、
              更彻底也更慢；调高 = 更快收手。留空即回到默认。
            </p>
          </>
        )}
        <label className="row">
          <span>最长等待</span>
          <select
            value={draftApi.maxWaitSeconds || 0}
            onChange={(e) => updateApi({ maxWaitSeconds: Number(e.target.value) })}
          >
            <option value={0}>不限制</option>
            <option value={60}>1 分钟</option>
            <option value={120}>2 分钟</option>
            <option value={300}>5 分钟</option>
            <option value={600}>10 分钟</option>
          </select>
        </label>
        <label className="row">
          <span>调用上限</span>
          <select
            value={draftApi.maxApiCalls || 0}
            onChange={(e) => updateApi({ maxApiCalls: Number(e.target.value) })}
          >
            <option value={0}>不限制</option>
            <option value={10}>10 次</option>
            <option value={20}>20 次</option>
            <option value={40}>40 次</option>
            <option value={80}>80 次</option>
          </select>
        </label>
        <label className="row">
          <span>首轮候选数</span>
          <select
            value={draftApi.contestSamples ?? 1}
            onChange={(e) => updateApi({ contestSamples: Number(e.target.value) })}
          >
            <option value={1}>1（关闭，最快）</option>
            <option value={2}>2（推荐）</option>
            <option value={3}>3（精简、重组、原声）</option>
          </select>
        </label>
        <p className="modal-tip" style={{ marginTop: -6 }}>
          深度模式下，2 稿分别尝试精简和重组，3 稿再加一份保留作者语气的版本。
          先检查事实和格式，再参考评分、重复和断句。有效样本还会用于比较句长节奏。
          多稿会增加调用量。配置不同的备选模型时两家各出一稿，长稿自动跳过竞争。
        </p>
        <p className="modal-tip" style={{ marginTop: -6 }}>
          调用上限参考：每轮约消耗 5~6 次调用（改写 + 质检 + 评判 + 交叉评判），跑满{" "}
          {DEEP_MAX_ROUNDS} 轮约需 20~24 次。调用次数与最长等待都是硬限制；填 10 可能只完成 1～2
          轮， 严格模式也可能因复核预算不足回退本地。
        </p>
        <label className="row">
          <span>严格保真</span>
          <input
            type="checkbox"
            checked={draftApi.strictFidelity ?? false}
            disabled={draftApi.autoLlmBudget}
            onChange={(e) => updateApi({ strictFidelity: e.target.checked })}
          />
        </label>
        <p className="modal-tip" style={{ marginTop: -6 }}>
          严格保真：财经/新闻/学术等事实敏感场景建议开启。除数字与格式外，还会对照原文复核
          观点、建议、使用体验等语义新增；深度闭环和单轮/分块 LLM 稿能修则修，修不掉或复核失败
          则回退保守本地引擎并明确警告。默认关闭，开启会增加调用。
        </p>
        <label className="row">
          <span>回译洗稿</span>
          <input
            type="checkbox"
            checked={draftApi.backTranslation ?? false}
            onChange={(e) => updateApi({ backTranslation: e.target.checked })}
          />
        </label>
        <p className="modal-tip" style={{ marginTop: -6 }}>
          回译洗稿（仅深度模式收尾，多花约 2 次调用）：最终稿中→英→中往返一轮再打磨，
          用词句式换一茬、统计指纹随之改变。本地保真复核不过（数字/术语有出入）自动弃用；
          开严格保真时还会加做事实复核。回译轮不计分。
        </p>

        <div className="modal-divider">表达增强（可选）</div>
        <p className="modal-tip">
          叠加方言词汇、句中插入语、主观意见短语、括号自语、句式片段等特征。强度 ≥0.5
          时效果更明显。注意：此模式可能补入原文没有的口语插话或自问自答，要严格保留原意请关闭并开启严格保真。
        </p>
        <label className="row">
          <span>表达增强模式</span>
          <input
            type="checkbox"
            checked={draftEnhancement}
            onChange={(e) => setDraftEnhancement(e.target.checked)}
          />
        </label>

        <div className="modal-divider">困惑度体检（第 8 项 · 本地 ONNX 小模型）</div>
        <p className="modal-tip">
          用本地小模型检查文本可预测性与置信度起伏：均值过低＝对语言模型过于可预测，
          曲线过平＝全文置信度缺乏起伏。首次使用需下载约 100MB 模型，之后完全离线。
          关闭后指纹体检只跑前 7 项。
        </p>
        <label className="row">
          <span>启用困惑度检查</span>
          <input
            type="checkbox"
            checked={draftPpl}
            onChange={(e) => setDraftPpl(e.target.checked)}
          />
        </label>

        <div className="modal-divider">隐私</div>
        <p className="modal-tip">
          历史与草稿默认保存在本机 localStorage（明文）。开启隐私模式后不再保存新的历史或草稿；
          已有历史不会自动删除，请在「历史」面板手动清空。API Key 不受此开关影响。
        </p>
        <label className="row">
          <span>不保存历史与草稿</span>
          <input
            type="checkbox"
            checked={draftPrivacy}
            onChange={(e) => setDraftPrivacy(e.target.checked)}
          />
        </label>

        <div className="modal-divider">本地引擎（离线，零成本）</div>
        <p className="modal-tip">
          多候选择优：本地引擎一次跑多个随机种子各出一稿，按「高危指纹 &lt; 本地套话指数」挑最优，
          候选先过硬门槛（忠实度不过 / 长度比跑偏 0.6~1.4 之外直接淘汰）。只作用于本地引擎路径（含
          API 失败回退）。
        </p>
        <label className="row">
          <span>多候选择优</span>
          <input
            type="checkbox"
            checked={draftLocal.bestOf}
            onChange={(e) => setDraftLocal({ ...draftLocal, bestOf: e.target.checked })}
          />
        </label>
        <label className="row">
          <span>候选数（1~30）</span>
          <input
            type="number"
            min={1}
            max={30}
            step={1}
            value={draftLocal.candidates}
            onChange={(e) => {
              const v = parseInt(e.target.value, 10);
              setDraftLocal({
                ...draftLocal,
                candidates: Number.isFinite(v) ? Math.max(1, Math.min(30, v)) : 8,
              });
            }}
          />
        </label>

        <div className="modal-divider">自定义保护术语（本地引擎）</div>
        <p className="modal-tip">
          内置 58 项术语（法学/金融/医学/理工/社科）之外，把你这篇里<b>绝不能被改</b>的词
          填进来——论文题目、人名、产品名、机构名、领域专名。命中后替换与拆句都会跳过该词。
          换行或逗号分隔，单条至少 2 个字，保存即生效。
        </p>
        <textarea
          className="terms-input"
          aria-label="自定义保护术语"
          value={draftTerms}
          onChange={(e) => setDraftTerms(e.target.value)}
          rows={3}
          placeholder={"量子跃迁式改革\n张三丰算法\n我的产品名"}
        />
        <label className="row" style={{ alignItems: "flex-start" }}>
          <span>导入项目偏好</span>
          <input
            type="file"
            accept=".md,.markdown,text/markdown,text/plain"
            aria-label="导入项目偏好文件"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void importProfile(file);
              e.target.value = "";
            }}
          />
        </label>
        <p className="modal-tip" style={{ marginTop: -6 }}>
          读取 `.quaiwei.md` 的「## 不动」术语与「## 语感样本」；术语追加到上面，样本填入声线样本。
          只在本机读文件，不上传。
        </p>
        {profileMsg && <p className="modal-tip">{profileMsg}</p>}

        <div className="modal-divider">外部检测器（可选）</div>
        <p className="modal-tip">把 {`{text}`} POST 到你的检测器接口，从返回 JSON 按路径取分数。</p>
        {/* v0.9.67：多档预设——换检测器不用整段重填 URL/点路径/刻度 */}
        <label className="row">
          <span>我的预设</span>
          <select
            value={activePreset}
            onChange={(e) => {
              const name = e.target.value;
              setActivePreset(name);
              const p = presets.find((x) => x.name === name);
              if (p) {
                updateDetector({
                  url: p.config.url,
                  scorePath: p.config.scorePath,
                  scale: p.config.scale,
                });
              }
            }}
          >
            <option value="">（选一个应用）</option>
            {presets.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <span>存为预设</span>
          <input
            value={presetName}
            onChange={(e) => setPresetName(e.target.value.slice(0, 24))}
            placeholder="名字，如「自建 mock」"
          />
          <button
            className="ghost sm"
            disabled={!presetName.trim() || !draftDetector.url.trim()}
            onClick={() => {
              const next = upsertDetectorPreset(presets, {
                name: presetName.trim(),
                config: draftDetector,
              });
              setPresets(next);
              saveDetectorPresets(next);
              setActivePreset(presetName.trim());
              setPresetName("");
            }}
          >
            保存为预设
          </button>
        </label>
        {presets.length > 0 && (
          <label className="row">
            <span>删除预设</span>
            <button
              className="ghost sm"
              disabled={!activePreset}
              onClick={() => {
                const next = presets.filter((p) => p.name !== activePreset);
                setPresets(next);
                saveDetectorPresets(next);
                setActivePreset("");
              }}
            >
              删除「{activePreset || "未选"}」
            </button>
          </label>
        )}
        <label className="row">
          <span>启用检测器</span>
          <input
            type="checkbox"
            checked={draftDetector.enabled}
            onChange={(e) => updateDetector({ enabled: e.target.checked })}
          />
        </label>
        <label className="row">
          <span>接口 URL</span>
          <input
            value={draftDetector.url}
            onChange={(e) => updateDetector({ url: e.target.value })}
            placeholder={DEFAULT_DETECTOR.url || "https://your-detector/api"}
          />
        </label>
        <label className="row">
          <span>API Key</span>
          <input
            type="password"
            value={draftDetector.apiKey}
            onChange={(e) => updateDetector({ apiKey: e.target.value })}
            placeholder="可选"
          />
        </label>
        <label className="row">
          <span>分数路径</span>
          <input
            value={draftDetector.scorePath}
            onChange={(e) => updateDetector({ scorePath: e.target.value })}
            placeholder="score 或 data.prob"
          />
        </label>
        <label className="row">
          <span>刻度</span>
          <select
            value={draftDetector.scale}
            onChange={(e) => updateDetector({ scale: e.target.value as "0-100" | "0-1" })}
          >
            <option value="0-100">0-100</option>
            <option value="0-1">0-1</option>
          </select>
        </label>

        <div className="modal-actions">
          <button
            className="primary"
            onClick={() =>
              onSave(
                draftApi,
                draftDetector,
                draftEnhancement,
                draftPpl,
                draftLocal,
                draftTerms,
                draftPrivacy,
              )
            }
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
