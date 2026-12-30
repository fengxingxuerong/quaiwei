// @vitest-environment happy-dom
/**
 * App 主界面渲染级测试（v0.9.16 测试迭代第五轮）。
 *
 * 此前 App.tsx（986 行主组件）语句覆盖仅 36.7%，是全项目最大的测试洞。
 * 本文件用 mock 隔离网络依赖（api/llm、ppl-client、quality-rubric、detector），
 * 引擎与 store 走真实实现，覆盖：渲染冒烟 / 示例载入 / 去味闭环（本地与 LLM 引擎
 * 两种产出来源的界面文案）/ 空输入守卫 / Ctrl+Enter 热键 / 无强度控件 / 历史落盘。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import App from "./App";
import { aiScore, humanize } from "./engine/humanize";
import { routeIntensity } from "./engine/intensity-route";
import { planLlmBudget } from "./engine/llm-budget";
import { loadHistory } from "./store-history";
import { buildZip, readZipDirectory, readZipEntry, writeDocxText } from "./docx-io";
import {
  saveDraft,
  loadDraft,
  loadEnhancementMode,
  loadStructuralMode,
  loadLongformMode,
  loadDetector,
  saveViewMode,
} from "./store";
import { DEFAULT_API } from "./api/llm-config";
import { DEFAULT_DETECTOR } from "./api/detector";
import { encodeApiConfigLink } from "./api-config-link";

const {
  runHumanizeMock,
  runLongformLocalMock,
  readDocxTextMock,
  createObjectURLMock,
  judgeScoreStableMock,
  writeDocxTextMock,
  scoreViaDetectorMock,
  computePplFeatureMock,
  ensurePplModelMock,
  pplStatusMock,
  isPplReadyMock,
} = vi.hoisted(() => ({
  runHumanizeMock: vi.fn(),
  runLongformLocalMock: vi.fn(),
  readDocxTextMock: vi.fn(),
  createObjectURLMock: vi.fn(),
  judgeScoreStableMock: vi.fn(),
  writeDocxTextMock: vi.fn(),
  scoreViaDetectorMock: vi.fn(),
  computePplFeatureMock: vi.fn(),
  ensurePplModelMock: vi.fn(),
  pplStatusMock: vi.fn(),
  isPplReadyMock: vi.fn(() => false),
}));

// 混合 mock：保留真实导出（DEFAULT_API / DEFAULT_DETECTOR / SENSENOVA_PRESET 等
// 被 store 与 SettingsModal 依赖），只替换会触网 / 依赖宿主推理的函数。
vi.mock("./api/llm", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api/llm")>()),
  runHumanize: runHumanizeMock,
  judgeScoreStable: judgeScoreStableMock,
}));

// 长文定向入口单独桩掉：App 只负责判断“什么时候走它”，
// 引擎细节由 api/longform-local.test.ts 和 longform-rewrite.test.ts 覆盖。
vi.mock("./api/longform-local", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api/longform-local")>()),
  runLongformLocal: runLongformLocalMock,
}));

// docx-io：readDocxText 换成可控 mock（导入路径分支测试用）；
// writeDocxText 默认转发真实实现（导出测试捕获真实生成的 Blob），
// 失败分支用例可临时覆盖为 rejected。真实实现经 hoisted 容器中转，
// 规避 vi.mock 工厂先于 let 声明执行的 TDZ 问题。
const docxReal = vi.hoisted(() => ({
  writeDocxText: null as null | ((text: string) => Promise<Blob>),
}));
vi.mock("./docx-io", async (importOriginal) => {
  const real = await importOriginal<typeof import("./docx-io")>();
  docxReal.writeDocxText = real.writeDocxText;
  return { ...real, readDocxText: readDocxTextMock, writeDocxText: writeDocxTextMock };
});

vi.mock("./ppl/ppl-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./ppl/ppl-client")>()),
  computePplFeature: computePplFeatureMock,
  ensurePplModel: ensurePplModelMock,
  pplStatus: pplStatusMock,
  isPplReady: isPplReadyMock,
}));

vi.mock("./api/detector", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api/detector")>()),
  scoreViaDetector: scoreViaDetectorMock,
}));

const INPUT_TEXT =
  "值得注意的是，随着人工智能技术的快速发展，AI 写作工具应运而生。综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本。然而，技术的变革也带来了一系列值得关注的挑战。";

const OUTPUT_TEXT =
  "说真的，这行变化快得让人眼花。办公的活儿确实省力了不少，成本也压下来了。可挑战也实实在在地摆在眼前，躲不开。";

function makeRunResult(text: string, engine: string, usedApi = false, roundScores: number[] = []) {
  return {
    text,
    before: aiScore(INPUT_TEXT),
    after: aiScore(text),
    usedApi,
    engine,
    degrade: [],
    note: "",
    roundScores,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const INPUT_PLACEHOLDER_PREFIX = "把 AI 写的文章粘进来";

async function renderApp() {
  const utils = render(<App />);
  const inputPane = utils.getByPlaceholderText(new RegExp(INPUT_PLACEHOLDER_PREFIX));
  return { ...utils, inputPane };
}

beforeEach(() => {
  localStorage.clear();
  // v0.9.48 起默认视图是**简洁模式**（工程面板收起）。本文件既有的断言覆盖的是
  // 「指纹体检 / 历史 / 对比 / 为什么这么改」等常驻形态，
  // 它们仍然要被验证——只是现在得先切到专业模式。简洁模式本身由
  // src/App-simple-view.test.tsx 单独覆盖。
  saveViewMode("pro");
  runHumanizeMock.mockReset();
  runLongformLocalMock.mockReset();
  readDocxTextMock.mockReset();
  judgeScoreStableMock.mockReset();
  scoreViaDetectorMock.mockReset();
  computePplFeatureMock.mockReset();
  ensurePplModelMock.mockReset();
  pplStatusMock.mockReset();
  isPplReadyMock.mockReset();
  isPplReadyMock.mockReturnValue(false);
  writeDocxTextMock.mockReset();
  writeDocxTextMock.mockImplementation((t: string) => docxReal.writeDocxText!(t));
  // happy-dom 未实现 URL.createObjectURL/revokeObjectURL——直接赋值 stub（下载路径断言用）
  (URL as unknown as Record<string, unknown>).createObjectURL = createObjectURLMock;
  (URL as unknown as Record<string, unknown>).revokeObjectURL = vi.fn();
  createObjectURLMock.mockReset();
  createObjectURLMock.mockReturnValue("blob:mock-url");
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  // 加密桥只在个别用例里临时挂上；测完必摘，避免污染后续用例的 hasSecureStore 判定
  delete (window as unknown as { secureStore?: unknown }).secureStore;
  delete (window as unknown as { downloads?: unknown }).downloads;
  delete (window as unknown as { pdfExtract?: unknown }).pdfExtract;
});

// 标题 / 双输入面板 / 去味按钮 / ⚙设置 等整树渲染断言在 app-smoke.test.tsx 里；
// 这里只留它没覆盖的两项，避免同一条断言两处维护。
describe("App 渲染冒烟（补 app-smoke.test.tsx 未覆盖项）", () => {
  it("主界面：输出区齐备，不显示去味强度滑块", () => {
    const { getByPlaceholderText, container } = render(<App />);
    expect(getByPlaceholderText(/点击「去味」生成/)).toBeTruthy();
    expect(container.querySelector('input[type="range"]')).toBeNull();
    expect(container.textContent).not.toContain("去味强度");
  });

  it("「示例」按钮：载入样例文本并给出提示", () => {
    const { getByText, getByPlaceholderText } = render(<App />);
    fireEvent.click(getByText("示例"));
    const pane = getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement;
    expect(pane.value.length).toBeGreaterThan(50);
    expect(getByText(/已载入示例文本/)).toBeTruthy();
  });
});

describe("App 去味闭环", () => {
  it("本地引擎产出：输出面板显示去味稿，界面文案如实写「使用本地引擎去味」", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    expect(runHumanizeMock).toHaveBeenCalledTimes(1);
    expect(getByText(/使用本地引擎去味/)).toBeTruthy();
  });

  it("声线样本：本地引擎路径把 voiceSample 透传到 localOptions", async () => {
    const voiceSample =
      "我写东西喜欢用破折号——想到哪儿写到哪儿——有时候一句话拉得很长——也不太爱收着。" +
      "早上起来先看窗外——天气好的话就出门走两圈——回来再慢慢写点东西……说实话，我挺喜欢这种节奏的……";
    localStorage.setItem("aihumanizer.api", JSON.stringify({ ...DEFAULT_API, voiceSample }));
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => expect(runHumanizeMock).toHaveBeenCalledTimes(1));
    const localOptions = runHumanizeMock.mock.calls[0][6] as { voiceSample?: string } | undefined;
    expect(localOptions?.voiceSample).toBe(voiceSample);
  });

  it("LLM 引擎产出：界面文案如实写「已使用 API 深度去味」", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "llm", true, [88]));
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect(getByText(/已使用 API 深度去味/)).toBeTruthy();
    });
  });

  it("空输入点「去味」：不触发任何调用", async () => {
    const { getByText } = await renderApp();
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect(runHumanizeMock).not.toHaveBeenCalled();
    });
  });

  it("Ctrl+Enter 热键触发去味", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = await renderApp();
    const pane = getByPlaceholderText(/把 AI 写的文章粘进来/);
    fireEvent.change(pane, { target: { value: INPUT_TEXT } });
    fireEvent.keyDown(pane, { key: "Enter", ctrlKey: true });
    await waitFor(() => {
      expect(runHumanizeMock).toHaveBeenCalledTimes(1);
    });
    expect(getByText(/使用本地引擎去味/)).toBeTruthy();
  });

  it("等待改写时显示已等待秒数，完成后消失（v0.9.111）", async () => {
    vi.useFakeTimers();
    try {
      const d = deferred<ReturnType<typeof makeRunResult>>();
      runHumanizeMock.mockReturnValue(d.promise);
      const utils = render(<App />);
      fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
        target: { value: INPUT_TEXT },
      });
      fireEvent.click(utils.getByText("去味"));
      expect(utils.container.textContent).toContain("处理中…");
      expect(utils.container.textContent).not.toContain("已等待");
      await act(async () => {
        vi.advanceTimersByTime(3000);
      });
      expect(utils.container.textContent).toContain("已等待 3 秒");
      d.resolve(makeRunResult(OUTPUT_TEXT, "local"));
      await act(async () => {
        await Promise.resolve();
        await Promise.resolve();
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(utils.container.textContent).not.toContain("已等待");
    } finally {
      vi.useRealTimers();
    }
  });

  it("学术自检：产出丢了引用键与数字 → 面板判 NOT READY，并点名丢了什么（v0.9.81）", async () => {
    const PAPER = "本文在 3 个数据集上做了消融实验，准确率提升 4.2 个百分点~\\cite{wang2024}。";
    runHumanizeMock.mockResolvedValue(
      makeRunResult("我们在多个数据集上做了实验，效果有明显提升。", "local"),
    );
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), { target: { value: PAPER } });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toContain(
        "多个数据集",
      );
    });
    fireEvent.click(getByText("学术自检"));
    await waitFor(() => {
      expect(getByText(/NOT READY TO SUBMIT/)).toBeTruthy();
    });
    expect(getByText(/审现成产出/)).toBeTruthy();

    runHumanizeMock.mockResolvedValueOnce(makeRunResult(PAPER, "local"));
    fireEvent.click(getByText("重新去味再检"));
    await waitFor(() => expect(getByText(/已复查本轮去味结果/)).toBeTruthy());
    expect(getByText(/READY（机器没看见阻断项）/)).toBeTruthy();
    expect(runHumanizeMock).toHaveBeenCalledTimes(2);
  });

  it("声明审计打开后把面板滚进视野（v0.9.103）", async () => {
    const scrollSpy = vi.fn();
    const orig = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView =
      scrollSpy as unknown as typeof Element.prototype.scrollIntoView;
    try {
      const { getByText, getByPlaceholderText } = await renderApp();
      fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
        target: { value: INPUT_TEXT },
      });
      fireEvent.click(getByText("声明审计"));
      await waitFor(() => {
        expect(getByText(/声明审计 · 依据、拔高与模型残留/)).toBeTruthy();
      });
      expect(scrollSpy).toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = orig;
    }
  });

  it("地区用词开关关着：产出逐字照搬引擎结果（零漂移）", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult("打开软件，改一下默认账号。", "local"));
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        "打开软件，改一下默认账号。",
      );
    });
  });

  it("地区用词开关开着：产出换成台湾用词，并在提示里如实写改了哪几处（v0.9.81）", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult("打开软件，改一下默认账号。", "local"));
    localStorage.setItem("aihumanizer.variant", "zh-TW");
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        "打开软体，改一下预设帐号。",
      );
    });
    expect(getByText(/地区用词已校正/)).toBeTruthy();
  });

  it("并发守卫：去味进行中热键再按不再发起第二次（v0.9.54）", async () => {
    let resolveRun: (v: ReturnType<typeof makeRunResult>) => void = () => {};
    runHumanizeMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRun = resolve;
        }),
    );
    const { getByText, getByPlaceholderText } = await renderApp();
    const pane = getByPlaceholderText(/把 AI 写的文章粘进来/);
    fireEvent.change(pane, { target: { value: INPUT_TEXT } });
    fireEvent.click(getByText("去味"));
    await waitFor(() => expect(runHumanizeMock).toHaveBeenCalledTimes(1));
    // 按钮 disabled 挡不住热键：Ctrl+Enter 必须被 loading 守卫自己拦住
    fireEvent.keyDown(pane, { key: "Enter", ctrlKey: true });
    expect(runHumanizeMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveRun(makeRunResult(OUTPUT_TEXT, "local"));
    });
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
  });

  it("去味进行中点「清空」：在途结果作废，不覆盖已清空的界面（v0.9.54）", async () => {
    let resolveRun: (v: ReturnType<typeof makeRunResult>) => void = () => {};
    runHumanizeMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRun = resolve;
        }),
    );
    const { getByText, getByPlaceholderText } = await renderApp();
    const pane = getByPlaceholderText(/把 AI 写的文章粘进来/);
    fireEvent.change(pane, { target: { value: INPUT_TEXT } });
    fireEvent.click(getByText("去味"));
    await waitFor(() => expect(runHumanizeMock).toHaveBeenCalledTimes(1));
    fireEvent.click(getByText("清空"));
    await act(async () => {
      resolveRun(makeRunResult(OUTPUT_TEXT, "local"));
    });
    // 结果已被令牌作废：输出区保持空、input 保持空（旧稿不得回写）
    expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe("");
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe("");
  });

  it("去味进行中修改原文：旧任务不得把产出写回新稿", async () => {
    const pending = deferred<ReturnType<typeof makeRunResult>>();
    runHumanizeMock.mockReturnValue(pending.promise);
    const { getByText, getByPlaceholderText } = await renderApp();
    const pane = getByPlaceholderText(/把 AI 写的文章粘进来/);
    fireEvent.change(pane, { target: { value: INPUT_TEXT } });
    fireEvent.click(getByText("去味"));
    await waitFor(() => expect(runHumanizeMock).toHaveBeenCalledTimes(1));
    fireEvent.change(pane, { target: { value: "这是一篇刚刚替换的新稿，内容与旧任务无关。" } });
    await act(async () => pending.resolve(makeRunResult(OUTPUT_TEXT, "local")));
    expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe("");
    expect(loadHistory()).toEqual([]);
  });

  it("runHumanize 抛错：界面给出错误提示且不崩", async () => {
    runHumanizeMock.mockRejectedValue(new Error("网关 504"));
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect(getByText(/504/)).toBeTruthy();
    });
  });
});

describe("App 持久化", () => {
  it("去味完成后历史落盘一条（含原文与产出）", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect(loadHistory().length).toBe(1);
    });
    const entry = loadHistory()[0];
    expect(entry.input).toBe(INPUT_TEXT);
    expect(entry.output).toBe(OUTPUT_TEXT);
  });

  it("隐私模式开启时不恢复草稿，也不保存新历史或草稿", async () => {
    localStorage.setItem("aihumanizer.privacyMode", "true");
    saveDraft("旧草稿不应恢复", "旧产出不应恢复");
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = await renderApp();
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe("");
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    await waitFor(() => expect(loadDraft()).toBeNull(), { timeout: 1500 });
    expect(loadHistory()).toEqual([]);
  });

  it("设置中开启隐私模式会清除当前草稿，后续去味不写历史", async () => {
    saveDraft("开启隐私前要清除的草稿", "");
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.click(getByText("设置"));
    const privacy = getByText("不保存历史与草稿")
      .closest("label")!
      .querySelector('input[type="checkbox"]') as HTMLInputElement;
    fireEvent.click(privacy);
    fireEvent.click(getByText("保存"));
    await waitFor(() => expect(getByText(/隐私模式已开启/)).toBeTruthy());
    expect(loadDraft()).toBeNull();
    expect(localStorage.getItem("aihumanizer.privacyMode")).toBe("true");
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    expect(loadHistory()).toEqual([]);
  });

  it("去味强度不再暴露控件，历史按自动选档落盘", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { container, getByText, getByPlaceholderText } = await renderApp();
    expect(container.querySelector("#intensity")).toBeNull();
    expect(container.querySelector('input[type="range"]')).toBeNull();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => expect(loadHistory().length).toBe(1));
    expect(container.textContent).toContain("自动 ·");
    expect(runHumanizeMock.mock.calls[0][1]).toBe(routeIntensity(INPUT_TEXT).intensity);
    expect(loadHistory()[0].intensity).toBe(routeIntensity(INPUT_TEXT).intensity);
  });

  it("autoLlmBudget 开启后，用诊断档位覆盖 LLM 预算并显示预算标签", async () => {
    localStorage.setItem(
      "aihumanizer.api",
      JSON.stringify({
        ...DEFAULT_API,
        enabled: true,
        apiKey: "sk-test",
        autoLlmBudget: true,
        deepMode: false,
      }),
    );
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "llm", true));
    const { container, getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => expect(loadHistory().length).toBe(1));
    const expected = planLlmBudget(routeIntensity(INPUT_TEXT).tier);
    const cfg = runHumanizeMock.mock.calls[0][2] as typeof DEFAULT_API;
    expect(cfg.deepMode).toBe(expected.deepMode);
    expect(cfg.strictFidelity).toBe(expected.strictFidelity);
    expect(cfg.maxApiCalls).toBe(expected.maxApiCalls);
    expect(cfg.maxWaitSeconds).toBe(expected.maxWaitSeconds);
    expect(container.textContent).toContain(`LLM 预算 · ${expected.summary}`);
  });
});

describe("App 一键配置链接（v0.9.81 #api= 消费）", () => {
  const LINK_CFG = {
    baseUrl: "https://token.sensenova.cn/v1",
    apiKey: "sk-test-pool",
    model: "deepseek-v4-flash",
    judgeModel: "glm-5.2",
  };

  afterEach(() => {
    window.location.hash = "";
  });

  it("合法 #api= 链接：自动落盘 enabled+三项+judgeModel，界面出确认文案，hash 被抹掉", async () => {
    window.location.hash = `#api=${encodeApiConfigLink(LINK_CFG)}`;
    const { getByText } = render(<App />);
    await waitFor(() => {
      expect(getByText(/已一键配置 API/).textContent).toContain("deepseek-v4-flash");
    });
    const saved = JSON.parse(localStorage.getItem("aihumanizer.api") ?? "{}");
    expect(saved.enabled).toBe(true);
    expect(saved.baseUrl).toBe("https://token.sensenova.cn/v1");
    expect(saved.apiKey).toBe("sk-test-pool");
    expect(saved.model).toBe("deepseek-v4-flash");
    expect(saved.judgeModel).toBe("glm-5.2");
    expect(window.location.hash).toBe("");
  });

  it("坏掉的 #api= 值：出「无法识别」提示，绝不写半份配置进存储", async () => {
    window.location.hash = "#api=不是编码!!!";
    const { getByText } = render(<App />);
    await waitFor(() => {
      expect(getByText(/无法识别/).textContent).toContain("一键配置API");
    });
    expect(localStorage.getItem("aihumanizer.api")).toBeNull();
  });

  it("没有 api 参数的普通 hash：静默忽略，不出配置文案", async () => {
    window.location.hash = "#section-2";
    const { getByText, queryByText } = render(<App />);
    expect(queryByText(/已一键配置 API/)).toBeNull();
    expect(localStorage.getItem("aihumanizer.api")).toBeNull();
    // 页面本身照常渲染（此断言同时防止 effect 把普通 hash 访问搞崩）
    expect(getByText(/把 AI 写的文章粘进来|原文/)).toBeTruthy();
  });
});

describe("App 设置弹窗", () => {
  it("点齿轮打开 API 设置弹窗，Esc 可关闭", () => {
    const { getByText, container } = render(<App />);
    fireEvent.click(getByText("设置"));
    expect(getByText("API 设置（可选）")).toBeTruthy();
    // Esc 关闭（桌面应用标配交互）
    fireEvent.keyDown(container.querySelector(".app") ?? container, { key: "Escape" });
    expect(container.querySelector('[aria-label="API 设置"]')).toBeNull();
  });

  it("历史按钮打开历史面板：无历史时显示空态", () => {
    const { getByText } = render(<App />);
    fireEvent.click(getByText("历史"));
    expect(getByText(/暂无历史|还没有|历史记录/)).toBeTruthy();
  });
});

describe("App 文件导入 / 导出（v0.9.15/16/17 UI 能力补锁）", () => {
  function getFileInput(container: HTMLElement): HTMLInputElement {
    return container.querySelector('input[type="file"]') as HTMLInputElement;
  }

  it("导入 .docx：走 readDocxText 提取，文本进输入面板并给出提示", async () => {
    readDocxTextMock.mockResolvedValue("从 Word 文档里提取出来的正文。");
    const { getByText, getByPlaceholderText, container } = await renderApp();
    const file = new File(["binary-docx-bytes"], "报告.docx");
    fireEvent.change(getFileInput(container), { target: { files: [file] } });
    await waitFor(() => {
      expect(
        getByText(
          /已导入 报告\.docx（\d+ 字，编辑区为纯文本；去味后可点「保格式导出」保留原样式）/,
        ),
      ).toBeTruthy();
    });
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe(
      "从 Word 文档里提取出来的正文。",
    );
    expect(readDocxTextMock).toHaveBeenCalledTimes(1);
  });

  it("导入空 docx：提示无文字且不写入输入面板", async () => {
    readDocxTextMock.mockResolvedValue("   ");
    const { getByText, getByPlaceholderText, container } = await renderApp();
    fireEvent.change(getFileInput(container), {
      target: { files: [new File(["x"], "空.docx")] },
    });
    await waitFor(() => {
      expect(getByText(/docx 里没有可提取的文字/)).toBeTruthy();
    });
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe("");
  });

  it("导入坏 docx：解析失败给出真实原因且不崩", async () => {
    readDocxTextMock.mockRejectedValue(new Error("不是有效的 zip 文件（找不到 EOCD）"));
    const utils = await renderApp();
    fireEvent.change(getFileInput(utils.container), {
      target: { files: [new File(["garbage"], "坏.docx")] },
    });
    await waitFor(() => {
      expect(utils.getByText(/docx 解析失败：不是有效的 zip 文件/)).toBeTruthy();
    });
  });

  it("导入 .txt：走 FileReader 读文本并写入输入面板", async () => {
    const { getByText, getByPlaceholderText, container } = await renderApp();
    fireEvent.change(getFileInput(container), {
      target: { files: [new File(["纯文本内容一二三"], "笔记.txt")] },
    });
    await waitFor(() => {
      expect(getByText(/已导入 笔记\.txt（\d+ 字）/)).toBeTruthy();
    });
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe(
      "纯文本内容一二三",
    );
  });

  it("导入超 2MB 文件：拒绝并提示走 CLI 批量", async () => {
    const big = new File([new ArrayBuffer(2 * 1024 * 1024 + 1)], "大文件.txt");
    const { getByText, container } = await renderApp();
    fireEvent.change(getFileInput(container), { target: { files: [big] } });
    await waitFor(() => {
      expect(getByText(/文件超过 2MB/)).toBeTruthy();
    });
    expect(readDocxTextMock).not.toHaveBeenCalled();
  });

  it("导入 .pdf：走桌面主进程提取，文本进输入面板并显示页数提示", async () => {
    const extract = vi.fn(async () => ({
      ok: true as const,
      text: "PDF 提取正文一段。",
      pages: 4,
    }));
    window.pdfExtract = { extract };
    const { getByText, getByPlaceholderText, container } = await renderApp();
    fireEvent.change(getFileInput(container), {
      target: { files: [new File(["%PDF-1.4 demo"], "论文.pdf")] },
    });
    await waitFor(() => {
      expect(getByText(/已导入 论文\.pdf（\d+ 字，共 4 页/)).toBeTruthy();
    });
    expect(extract).toHaveBeenCalledTimes(1);
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe(
      "PDF 提取正文一段。",
    );
  });

  it("拖入单个文件：显示松手提示，导入 .pdf 后提示消失", async () => {
    window.pdfExtract = {
      extract: vi.fn(async () => ({ ok: true as const, text: "拖入的 PDF 正文。", pages: 1 })),
    };
    const { getByText, getByPlaceholderText, container, queryByText } = await renderApp();
    const app = container.querySelector(".app") as HTMLElement;
    const dt = { files: [new File(["%PDF"], "拖入.pdf")], types: ["Files"] };
    fireEvent.dragEnter(app, { dataTransfer: dt });
    fireEvent.dragOver(app, { dataTransfer: dt });
    expect(getByText("松开即可导入文件")).toBeTruthy();
    expect(app.classList.contains("drag-over")).toBe(true);
    fireEvent.drop(app, { dataTransfer: dt });
    await waitFor(() => {
      expect(getByText(/已导入 拖入\.pdf（\d+ 字，共 1 页/)).toBeTruthy();
    });
    expect(queryByText("松开即可导入文件")).toBeNull();
    expect(app.classList.contains("drag-over")).toBe(false);
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe(
      "拖入的 PDF 正文。",
    );
  });

  it("拖入多个文件：直接进入批量处理面板，不覆盖原文", async () => {
    const { getByRole, getByPlaceholderText, container } = await renderApp();
    const app = container.querySelector(".app") as HTMLElement;
    const dt = {
      files: [new File(["a"], "a.txt"), new File(["b"], "b.txt")],
      types: ["Files"],
    };
    fireEvent.drop(app, { dataTransfer: dt });
    await waitFor(() => {
      expect(getByRole("dialog", { name: "批量处理" })).toBeTruthy();
    });
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe("");
  });

  it("拖入非文件内容不触发导入遮罩；拖出窗口可取消遮罩", async () => {
    const { container, getByText, queryByText } = await renderApp();
    const app = container.querySelector(".app") as HTMLElement;
    fireEvent.dragEnter(app, { dataTransfer: { files: [], types: ["text/plain"] } });
    expect(queryByText("松开即可导入文件")).toBeNull();
    const dt = { files: [], types: ["Files"] };
    fireEvent.dragEnter(app, { dataTransfer: dt });
    expect(getByText("松开即可导入文件")).toBeTruthy();
    const outside = document.createElement("div");
    document.body.appendChild(outside);
    fireEvent.dragLeave(app, { dataTransfer: dt, relatedTarget: outside });
    expect(queryByText("松开即可导入文件")).toBeNull();
    outside.remove();
  });

  it("去味后导出 .docx：writeDocxText 真实生成 Blob 并触发下载", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    let captured: Blob | null = null;
    createObjectURLMock.mockImplementation((b: Blob) => {
      captured = b;
      return "blob:mock-url";
    });
    fireEvent.click(getByText("导出 .docx"));
    await waitFor(() => {
      expect(getByText(/已导出 \.docx/)).toBeTruthy();
    });
    expect(createObjectURLMock).toHaveBeenCalledTimes(1);
    expect(captured).toBeInstanceOf(Blob);
    expect(captured!.size).toBeGreaterThan(0);
  });

  it("导入 pptx 去味后「保格式导出」：只改 slide XML 并保留原版式结构（v0.9.118）", async () => {
    const sourceText = "值得注意的是，这个方案至关重要。我们需要继续推进。";
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText, queryByText, container } = await renderApp();
    const enc = new TextEncoder();
    const slideXml =
      `<p:sld xmlns:a="a" xmlns:p="p"><p:cSld><p:spTree><p:sp><p:txBody><a:bodyPr/>` +
      `<a:p><a:r><a:rPr lang="zh-CN" b="1"/><a:t>${sourceText}</a:t></a:r></a:p>` +
      `</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
    const themeXml = `<a:theme name="Office"/>`;
    const buf = await buildZip([
      { name: "ppt/slides/slide1.xml", data: enc.encode(slideXml) },
      { name: "ppt/theme/theme1.xml", data: enc.encode(themeXml) },
    ]);
    const file = new File([buf as BlobPart], "汇报.pptx");
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(getByText(/已导入 汇报\.pptx/)).toBeTruthy());
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe(
      sourceText,
    );
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    let captured: Blob | null = null;
    createObjectURLMock.mockImplementation((b: Blob) => {
      captured = b;
      return "blob:mock-url";
    });
    fireEvent.click(getByText("保格式导出"));
    await waitFor(() => {
      expect(getByText(/已保格式导出 去味-保格式-\d{8}-\d{4}\.pptx/)).toBeTruthy();
    });
    expect(captured).toBeInstanceOf(Blob);
    expect(captured!.type).toContain("presentationml");
    const outBuf = new Uint8Array(await captured!.arrayBuffer());
    const entries = readZipDirectory(outBuf);
    const slide = new TextDecoder().decode(
      await readZipEntry(outBuf, entries.get("ppt/slides/slide1.xml")!),
    );
    expect(slide).toContain("<a:t>");
    expect(slide).not.toContain("值得注意的是，");
    expect(
      new TextDecoder().decode(await readZipEntry(outBuf, entries.get("ppt/theme/theme1.xml")!)),
    ).toBe(themeXml);
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: "手动改过的内容" },
    });
    expect(queryByText("保格式导出")).toBeNull();
  });

  it("导入 docx 去味后「保格式导出」：重写原 docx 文本节点并保留 ZIP 结构（v0.9.117）", async () => {
    const sourceText = "值得注意的是，这个方案至关重要。我们需要继续推进。";
    readDocxTextMock.mockResolvedValue(sourceText);
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText, queryByText, container } = await renderApp();
    const srcDocx = await writeDocxText(sourceText);
    const file = new File([await srcDocx.arrayBuffer()], "报告.docx");
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => expect(getByText(/已导入 报告\.docx/)).toBeTruthy());
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    let captured: Blob | null = null;
    createObjectURLMock.mockImplementation((b: Blob) => {
      captured = b;
      return "blob:mock-url";
    });
    fireEvent.click(getByText("保格式导出"));
    await waitFor(() => {
      expect(getByText(/已保格式导出 去味-保格式-\d{8}-\d{4}\.docx/)).toBeTruthy();
    });
    expect(captured).toBeInstanceOf(Blob);
    const bytes = new Uint8Array(await captured!.arrayBuffer());
    const entries = readZipDirectory(bytes);
    const xmlEntry = entries.get("word/document.xml");
    expect(xmlEntry).toBeTruthy();
    const xml = new TextDecoder().decode(await readZipEntry(bytes, xmlEntry!));
    expect(xml).toContain("<w:t");
    // 手动编辑输入后原始 docx 不再对应，保格式按钮消失
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: "手动改过的内容" },
    });
    expect(queryByText("保格式导出")).toBeNull();
  });

  it("保格式导出失败给出明确提示，不产生半改坏的下载（v0.9.117）", async () => {
    readDocxTextMock.mockResolvedValue("从 Word 提取的正文。");
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText, container } = await renderApp();
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(["not-a-zip"], "坏格式.docx")] },
    });
    await waitFor(() => expect(getByText(/已导入 坏格式\.docx/)).toBeTruthy());
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    fireEvent.click(getByText("保格式导出"));
    await waitFor(() => expect(getByText(/保格式导出失败：/)).toBeTruthy());
  });

  it("无输出时导出按钮禁用：点击不触发任何下载", () => {
    const { getByText, container } = render(<App />);
    const txtBtn = getByText("导出 .txt") as HTMLButtonElement;
    const docxBtn = getByText("导出 .docx") as HTMLButtonElement;
    expect(txtBtn.disabled).toBe(true);
    expect(docxBtn.disabled).toBe(true);
    fireEvent.click(docxBtn);
    expect(createObjectURLMock).not.toHaveBeenCalled();
    expect(container).toBeTruthy();
  });

  it("导出 .txt：Blob 内容与去味输出逐字一致", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    let captured: Blob | null = null;
    createObjectURLMock.mockImplementation((b: Blob) => {
      captured = b;
      return "blob:mock-url";
    });
    fireEvent.click(getByText("导出 .txt"));
    await waitFor(() => {
      expect(getByText(/已导出 去味-\d{8}-\d{4}\.txt/)).toBeTruthy();
    });
    const text = await captured!.text();
    expect(text).toBe(OUTPUT_TEXT);
  });

  it("桌面版导出：保存框未确认前不谎报「已导出」，完成/取消/重命名按真实结果提示（v0.9.103/105）", async () => {
    const bridge: {
      cb:
        | ((info: { state: "completed" | "cancelled" | "interrupted"; filename: string }) => void)
        | null;
    } = { cb: null };
    (window as unknown as { downloads?: unknown }).downloads = {
      onDone: (
        fn: (info: { state: "completed" | "cancelled" | "interrupted"; filename: string }) => void,
      ) => {
        bridge.cb = fn;
        return () => {};
      },
    };
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, queryByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    fireEvent.click(getByText("导出 .txt"));
    expect(getByText(/正在导出 去味-\d{8}-\d{4}\.txt/)).toBeTruthy();
    expect(queryByText(/^已导出/)).toBeNull();
    act(() => bridge.cb!({ state: "completed", filename: "我的改名稿.txt" }));
    expect(getByText("已导出 我的改名稿.txt")).toBeTruthy();

    fireEvent.click(getByText("导出 .docx"));
    await waitFor(() => {
      expect(getByText(/正在导出 去味-\d{8}-\d{4}\.docx/)).toBeTruthy();
    });
    act(() => bridge.cb!({ state: "completed", filename: "论文终稿.docx" }));
    expect(getByText(/已导出 论文终稿\.docx/)).toBeTruthy();

    fireEvent.click(getByText("导出 .txt"));
    act(() => bridge.cb!({ state: "cancelled", filename: "去味-20990101-0000.txt" }));
    expect(getByText("已取消导出")).toBeTruthy();
  });
});

describe("App 集成：评分 / 检测闭环 / 设置 / 历史 / 草稿 / 面板", () => {
  const ENABLED_API = { ...DEFAULT_API, enabled: true, apiKey: "sk-test" };
  const ENABLED_DETECTOR = {
    ...DEFAULT_DETECTOR,
    enabled: true,
    url: "http://detector.local/score",
  };

  async function humanizeFirst(utils: ReturnType<typeof render>) {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = utils;
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    return { getByText, getByPlaceholderText };
  }

  it("已配置检测器时去味后自动送检：真实分回显进文案", async () => {
    scoreViaDetectorMock.mockResolvedValue(21);
    const utils = render(<App initialDetector={ENABLED_DETECTOR} />);
    await humanizeFirst(utils);
    await waitFor(() => {
      expect(utils.getByText(/检测器自动送检：21 分/)).toBeTruthy();
    });
  });

  it("检测器自动送检失败：失败原因进文案且不崩", async () => {
    scoreViaDetectorMock.mockRejectedValue(new Error("502 Bad Gateway"));
    const utils = render(<App initialDetector={ENABLED_DETECTOR} />);
    await humanizeFirst(utils);
    await waitFor(() => {
      expect(utils.getByText(/检测器送检失败：502/)).toBeTruthy();
    });
  });

  it("自动送检等待期间清空：旧分数和历史不得回写", async () => {
    const pending = deferred<number>();
    scoreViaDetectorMock.mockReturnValue(pending.promise);
    const utils = render(<App initialDetector={ENABLED_DETECTOR} />);
    const { getByText, getByPlaceholderText } = await humanizeFirst(utils);
    await waitFor(() => expect(scoreViaDetectorMock).toHaveBeenCalledTimes(1));
    fireEvent.click(getByText("清空"));
    await act(async () => pending.resolve(21));
    expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe("");
    expect(utils.queryByText(/检测器自动送检：21/)).toBeNull();
    expect(utils.queryByText("检测器：21")).toBeNull();
    expect(loadHistory()).toEqual([]);
  });

  it("手工修改产出后：旧套话指数、语体与检测分数一起失效", async () => {
    scoreViaDetectorMock.mockResolvedValue(21);
    const utils = render(<App initialDetector={ENABLED_DETECTOR} />);
    const { getByPlaceholderText } = await humanizeFirst(utils);
    await waitFor(() => expect(utils.getByText("检测器：21")).toBeTruthy());
    expect(utils.container.querySelector(".scores")).not.toBeNull();
    fireEvent.change(getByPlaceholderText(/点击「去味」生成/), {
      target: { value: `${OUTPUT_TEXT}\n这是人工补写的一句。` },
    });
    expect(utils.container.querySelector(".scores")).toBeNull();
    expect(utils.queryByText("检测器：21")).toBeNull();
    expect(utils.queryByText(/使用本地引擎去味/)).toBeNull();
  });

  it("载入历史后：旧检测分数和评分条不得留在新记录上", async () => {
    scoreViaDetectorMock.mockResolvedValue(21);
    const utils = render(<App initialDetector={ENABLED_DETECTOR} />);
    const { getByText } = await humanizeFirst(utils);
    await waitFor(() => expect(utils.getByText("检测器：21")).toBeTruthy());
    fireEvent.click(getByText("历史"));
    const entry = utils
      .getAllByText(new RegExp(INPUT_TEXT.slice(0, 20)))
      .find((el) => el.tagName === "DIV");
    fireEvent.click(entry!);
    expect(utils.container.querySelector(".scores")).toBeNull();
    expect(utils.queryByText("检测器：21")).toBeNull();
  });

  it("手工评判等待期间修改产出：旧评判结果不得回写", async () => {
    const pending = deferred<{ score: number; critique: string[] }>();
    judgeScoreStableMock.mockReturnValue(pending.promise);
    const utils = render(<App initialApi={ENABLED_API} />);
    const { getByText, getByPlaceholderText } = await humanizeFirst(utils);
    fireEvent.click(getByText("用 LLM 评判"));
    await waitFor(() => expect(judgeScoreStableMock).toHaveBeenCalledTimes(1));
    fireEvent.change(getByPlaceholderText(/点击「去味」生成/), {
      target: { value: `${OUTPUT_TEXT}\n人工修改。` },
    });
    await act(async () => pending.resolve({ score: 21, critique: ["旧稿痕迹"] }));
    expect(utils.queryByText(/LLM 评判：21/)).toBeNull();
    expect(utils.queryByText(/旧稿痕迹/)).toBeNull();
  });

  it("困惑度计算等待期间修改原文：旧特征不得回写", async () => {
    const pending = deferred<{
      meanNll: number;
      winStd: number;
      scoredChars: number;
      windows: never[];
    }>();
    pplStatusMock.mockResolvedValue({ supported: true });
    isPplReadyMock.mockReturnValue(true);
    computePplFeatureMock.mockReturnValue(pending.promise);
    const utils = await renderApp();
    const pane = utils.getByPlaceholderText(/把 AI 写的文章粘进来/);
    fireEvent.change(pane, { target: { value: INPUT_TEXT } });
    fireEvent.click(utils.getByText("指纹体检"));
    await waitFor(() => expect(computePplFeatureMock).toHaveBeenCalledTimes(1));
    fireEvent.change(pane, {
      target: { value: "这是一篇替换后的新稿，旧困惑度结果不能留在新稿上。" },
    });
    await act(async () =>
      pending.resolve({ meanNll: 0.1, winStd: 0.01, scoredChars: 100, windows: [] }),
    );
    expect(utils.queryByText(/困惑度特征异常/)).toBeNull();
    expect(utils.container.querySelector(".fingerprint")).toBeNull();
  });

  it("深度模式轮次回调：评分中与评分失败两种播报都不崩（最终文案以结果为准）", async () => {
    runHumanizeMock.mockImplementation(
      async (
        _input: string,
        _i: number,
        _a: unknown,
        onRound?: (r: number, s: number | null, st?: string) => void,
      ) => {
        onRound?.(1, 88);
        onRound?.(2, null);
        return makeRunResult(OUTPUT_TEXT, "llm", true, [88, 0]);
      },
    );
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect(getByText(/已使用 API 深度去味/)).toBeTruthy();
    });
  });

  it("「用 LLM 评判」：成功后展示评判分与残留痕迹", async () => {
    judgeScoreStableMock.mockResolvedValue({ score: 21, critique: ["仍有总分总骨架"] });
    const utils = render(<App initialApi={ENABLED_API} />);
    const { getByText } = await humanizeFirst(utils);
    fireEvent.click(getByText("用 LLM 评判"));
    await waitFor(() => {
      expect(getByText(/LLM 评判：21/)).toBeTruthy();
      expect(getByText(/仍有总分总骨架/)).toBeTruthy();
    });
  });

  it("「用 LLM 评判」：失败给真实原因且不崩", async () => {
    judgeScoreStableMock.mockRejectedValue(new Error("网关 429"));
    const utils = render(<App initialApi={ENABLED_API} />);
    const { getByText } = await humanizeFirst(utils);
    fireEvent.click(getByText("用 LLM 评判"));
    await waitFor(() => {
      expect(getByText(/LLM 评判失败：网关 429/)).toBeTruthy();
    });
  });

  it("「用外部检测器」：手动送检回显分数", async () => {
    scoreViaDetectorMock.mockResolvedValue(35);
    const utils = render(<App initialDetector={ENABLED_DETECTOR} />);
    const { getByText } = await humanizeFirst(utils);
    fireEvent.click(getByText("用外部检测器"));
    await waitFor(() => {
      expect(getByText(/检测器：35/)).toBeTruthy();
    });
  });

  it("「复制」按钮：clipboard 可用时提示已复制到剪贴板", async () => {
    // v0.9.54：复制改走 copyText（clipboard → textarea 降级）。这里把 clipboard
    // 钉成可用，断言成功路径；失败路径由下方剪贴板失败用例覆盖。
    const nav = navigator as Navigator & { clipboard?: { writeText?: () => Promise<void> } };
    const origClip = nav.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.resolve() },
    });
    try {
      const utils = render(<App />);
      const { getByText } = await humanizeFirst(utils);
      fireEvent.click(getByText("复制"));
      await waitFor(() => {
        expect(getByText("已复制到剪贴板")).toBeTruthy();
      });
    } finally {
      if (origClip)
        Object.defineProperty(nav, "clipboard", { configurable: true, value: origClip });
      else Reflect.deleteProperty(nav, "clipboard");
    }
  });

  it("「本地检测」：14 特征面板出现，特征明细可展开收起", async () => {
    const utils = render(<App />);
    await humanizeFirst(utils);
    fireEvent.click(utils.getByText("本地检测"));
    fireEvent.click(utils.getByText("看特征明细"));
    expect(utils.getByText("收起特征")).toBeTruthy();
    fireEvent.click(utils.getByText("收起特征"));
    expect(utils.getByText("看特征明细")).toBeTruthy();
  });

  it("「指纹体检」+ 困惑度引导：模型未就绪出现下载按钮，点击后进入下载流程", async () => {
    pplStatusMock.mockResolvedValue({ supported: true, ready: true });
    ensurePplModelMock.mockResolvedValue(undefined);
    const utils = render(<App />);
    await humanizeFirst(utils);
    fireEvent.click(utils.getByText("指纹体检"));
    await waitFor(() => {
      expect(utils.getByText(/下载模型（约 100MB，仅一次，之后离线）/)).toBeTruthy();
    });
    // 下载完成后模型就绪：自动对目标文本跑特征 → done。
    isPplReadyMock.mockReturnValue(true);
    computePplFeatureMock.mockResolvedValue({
      meanNll: 3.2,
      winStd: 0.6,
      scoredChars: 500,
      windows: [{ charStart: 0, charEnd: 500, scoredCount: 480, meanNll: 3.2 }],
    });
    fireEvent.click(utils.getByText(/下载模型（约 100MB，仅一次，之后离线）/));
    await waitFor(() => {
      expect(utils.queryByText(/下载模型（约 100MB，仅一次，之后离线）/)).toBeNull();
    });
    expect(ensurePplModelMock).toHaveBeenCalledTimes(1);
  });

  it("「设置」保存：走真实 store 落盘并给出提示", async () => {
    const utils = render(<App />);
    fireEvent.click(utils.getByText("设置"));
    fireEvent.click(utils.getByText("保存"));
    await waitFor(() => {
      expect(utils.getByText(/设置已保存（仅存本地）/)).toBeTruthy();
    });
    expect(utils.container.querySelector('[aria-label="API 设置"]')).toBeNull();
  });

  it("docx 导出失败：报真实原因且不崩", async () => {
    writeDocxTextMock.mockRejectedValueOnce(new Error("磁盘空间不足"));
    const utils = render(<App />);
    const { getByText } = await humanizeFirst(utils);
    fireEvent.click(getByText("导出 .docx"));
    await waitFor(() => {
      expect(getByText(/docx 导出失败：磁盘空间不足/)).toBeTruthy();
    });
  });

  it("降幅徽章：去味后分数反升时如实显示 + 号（不粉饰）", async () => {
    const mildInput = "我今天出门买菜，路上碰见老王，聊了几句家常，挺开心的。";
    runHumanizeMock.mockResolvedValue({
      ...makeRunResult(INPUT_TEXT, "local"),
      before: aiScore(mildInput),
    });
    const { getByText, getByPlaceholderText, container } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: mildInput },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect(container.querySelector(".delta-value")).toBeTruthy();
    });
    expect(container.querySelector(".delta-value")!.textContent).toContain("+");
  });

  it("「对比」：DiffView 打开并可关闭", async () => {
    const utils = render(<App />);
    const { getByText } = await humanizeFirst(utils);
    fireEvent.click(getByText("对比"));
    expect(utils.container.querySelector(".modal-tip") || utils.getByText("关闭")).toBeTruthy();
    fireEvent.click(utils.getByText("关闭"));
    expect(utils.queryByText("关闭")).toBeNull();
  });

  it("「导入」按钮：触发隐藏文件选择器不崩", async () => {
    const { getByText } = await renderApp();
    fireEvent.click(getByText("导入"));
    expect(getByText("导入")).toBeTruthy();
  });

  it("历史条目点击载入：输入输出回填；「清空历史」后为空", async () => {
    const utils = await renderApp();
    const { getByText, getByPlaceholderText } = await humanizeFirst(utils);
    fireEvent.click(getByText("历史"));
    // 注意：getAllByText 第一个匹配是输入面板 TEXTAREA（value 相同），历史条目是 DIV
    const entry = utils
      .getAllByText(new RegExp(INPUT_TEXT.slice(0, 20)))
      .find((el) => el.tagName === "DIV");
    expect(entry).toBeTruthy();
    fireEvent.click(entry!);
    await waitFor(() => {
      expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe(
        INPUT_TEXT,
      );
      expect(utils.getByText(/已载入历史记录/)).toBeTruthy();
    });
    // 点条目时 HistoryPanel 的 onClick 已同步 onClose——重新打开再清空
    fireEvent.click(utils.getByText("历史"));
    fireEvent.click(utils.getByText("清空历史"));
    expect(loadHistory().length).toBe(0);
  });

  it("草稿恢复：刷新后提示恢复时长；再清空后草稿被丢弃", async () => {
    saveDraft("上次没写完的稿子内容", "");
    const utils = render(<App />);
    await waitFor(() => {
      expect(utils.getByText(/已恢复.*未完成的稿（10 字）/)).toBeTruthy();
    });
    expect((utils.getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe(
      "上次没写完的稿子内容",
    );
    // 输入后清空：500ms 防抖落盘走 clearDraft 分支
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: "临时的字" },
    });
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: "" },
    });
    await waitFor(
      () => {
        expect(loadDraft()?.input ?? "").toBe("");
      },
      { timeout: 1500 },
    );
    expect(loadDraft()?.output ?? "").toBe("");
  });
});

/**
 * App 接线：把 v0.9.29 的 explain.ts 接到界面上。
 *
 * 面板自身渲染的断言在 explain-panel.test.tsx，这里只锁「按得动、看得见、会因改稿而失效」——
 * 后者是接线最容易漏的一半：清单是拿点击那一刻的两稿算的，稿一改就成了说谎的结果。
 */
describe("App 「为什么这么改」接线（v0.9.30）", () => {
  const setPanes = (utils: ReturnType<typeof render>, before: string, after: string) => {
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: before },
    });
    fireEvent.change(utils.getByPlaceholderText(/点击「去味」生成/), { target: { value: after } });
  };

  it("两稿都为空时按钮禁用：点了也不出面板", () => {
    const utils = render(<App />);
    const btn = utils.getByText("为什么这么改") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(utils.queryByText(/句级 diff 反查规则表/)).toBeNull();
  });

  it("只有原文没有产出时仍禁用：没有改后稿就无从比对", () => {
    const utils = render(<App />);
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    expect((utils.getByText("为什么这么改") as HTMLButtonElement).disabled).toBe(true);
  });

  it("真引擎产出：面板出现并给出确定归因与依据出处", async () => {
    // 不 mock runHumanize —— 用真实引擎跑一次，这样清单里的"确定归因"不是硬凑的假数据
    const utils = render(<App />);
    setPanes(utils, INPUT_TEXT, humanize(INPUT_TEXT, { intensity: 0.9, seed: 20260905 }));
    fireEvent.click(utils.getByText("为什么这么改"));
    await waitFor(() => {
      expect(utils.getByText(/句级 diff 反查规则表/)).toBeTruthy();
    });
    expect(utils.getByText(/确定归因/)).toBeTruthy();
    // 依据必须指到具体文件，不许只说"规则如此"（多条同款 basis，故用容器匹配）
    expect(utils.container.textContent).toMatch(/humanize-(vocab|text)\.ts/);
  });

  it("改了原文后面板自动收起：旧清单是拿上一版两稿算的，留着就是错的", async () => {
    const utils = render(<App />);
    setPanes(utils, INPUT_TEXT, OUTPUT_TEXT);
    fireEvent.click(utils.getByText("为什么这么改"));
    expect(utils.queryByText(/句级 diff 反查规则表/)).toBeTruthy();
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT + "再加一句试试。" },
    });
    expect(utils.queryByText(/句级 diff 反查规则表/)).toBeNull();
  });

  it("手工润色产出的正文后面板同样失效（去味稿也不是那一份了）", () => {
    const utils = render(<App />);
    setPanes(utils, INPUT_TEXT, OUTPUT_TEXT);
    fireEvent.click(utils.getByText("为什么这么改"));
    expect(utils.queryByText(/句级 diff 反查规则表/)).toBeTruthy();
    fireEvent.change(utils.getByPlaceholderText(/点击「去味」生成/), {
      target: { value: OUTPUT_TEXT + "我改了一句。" },
    });
    expect(utils.queryByText(/句级 diff 反查规则表/)).toBeNull();
  });

  it("「收起」按钮关面板", () => {
    const utils = render(<App />);
    setPanes(utils, INPUT_TEXT, OUTPUT_TEXT);
    fireEvent.click(utils.getByText("为什么这么改"));
    fireEvent.click(utils.getByText("收起"));
    expect(utils.queryByText(/句级 diff 反查规则表/)).toBeNull();
  });
});

describe("专业视图工具收进更多菜单（v0.9.112）", () => {
  it("低频检查收进 details，导出与对比保留在外层", () => {
    const utils = render(<App />);
    const details = utils.container.querySelector("details.tools-more") as HTMLDetailsElement;
    expect(details).toBeTruthy();
    expect(details.querySelector("summary")?.textContent).toContain("更多工具");
    expect([...details.querySelectorAll("button")].map((b) => b.textContent.trim())).toEqual([
      "为什么这么改",
      "历史",
      "指纹体检",
      "本地检测",
    ]);
    expect(details.open).toBe(false);
    details.open = true;
    expect(details.open).toBe(true);
    expect(utils.getByText("导出 .txt")).toBeTruthy();
    expect(utils.getByText("对比")).toBeTruthy();
  });
});

describe("检查类工具面板互斥（v0.9.110）", () => {
  const setPanes = (utils: ReturnType<typeof render>, before: string, after: string) => {
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: before },
    });
    fireEvent.change(utils.getByPlaceholderText(/点击「去味」生成/), { target: { value: after } });
  };

  it("打开后一个检查面板会收起前一个，不再纵向堆叠", () => {
    const utils = render(<App />);
    setPanes(utils, INPUT_TEXT, OUTPUT_TEXT);

    fireEvent.click(utils.getByText("为什么这么改"));
    expect(utils.queryByText(/句级 diff 反查规则表/)).toBeTruthy();

    fireEvent.click(utils.getByText("本地检测"));
    expect(utils.queryByText(/句级 diff 反查规则表/)).toBeNull();
    expect(utils.getByText(/本地启发式检测（三档/)).toBeTruthy();

    fireEvent.click(utils.getByText("指纹体检"));
    expect(utils.queryByText(/本地启发式检测（三档/)).toBeNull();
    expect(utils.getByText(/指纹体检（本地，不联网）/)).toBeTruthy();

    fireEvent.click(utils.getByText("声明审计"));
    expect(utils.queryByText(/指纹体检（本地，不联网）/)).toBeNull();
    expect(utils.getByText(/声明审计 · 依据、拔高与模型残留/)).toBeTruthy();

    fireEvent.click(utils.getByText("审题"));
    expect(utils.queryByText(/声明审计 · 依据、拔高与模型残留/)).toBeNull();
    expect(utils.getByText(/AI 味痕迹地图/)).toBeTruthy();

    fireEvent.click(utils.getByText("学术自检"));
    expect(utils.queryByText(/AI 味痕迹地图/)).toBeNull();
    expect(utils.getByText(/审现成产出（引擎未参与改写）/)).toBeTruthy();
  });
});

/* -------------------------------------------------------------------------
 * 行覆盖补锁（第六轮）：针对 App.tsx 此前 100% 未触达的守卫/回调行——
 * 草稿 saveDraft 分支 / 输出面板 onChange / 导入空选择 / 表达增强开关 /
 * 评判与送检守卫 / 加密桥保存分支 / 面板与弹窗回调。
 * 网络依旧全桩：fetch 不出站，语义层、检测器、LLM 均为 mock。
 * ---------------------------------------------------------------------- */
describe("App 守卫分支与面板回调（行覆盖补锁）", () => {
  const ENABLED_DETECTOR = {
    ...DEFAULT_DETECTOR,
    enabled: true,
    url: "http://detector.local/score",
  };
  const SEEDED_DETECTOR_JSON = JSON.stringify({
    enabled: true,
    url: "http://detector.local/score",
    apiKey: "sk-det",
    scorePath: "score",
    scale: "0-100",
  });

  async function humanizeFirst(utils: ReturnType<typeof render>) {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = utils;
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
  }

  it("草稿防抖：有内容停手 500ms 后走 saveDraft 落盘（else 分支）", async () => {
    const { getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: "这次真要落盘的草稿" },
    });
    await waitFor(
      () => {
        expect(loadDraft()?.input).toBe("这次真要落盘的草稿");
      },
      { timeout: 1500 },
    );
    expect(loadDraft()?.output ?? "").toBe("");
  });

  it("输出面板手工润色：键入经 handleOutputChange 落状态并解锁下游按钮", () => {
    const { getByPlaceholderText, getByText } = render(<App />);
    const outPane = getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement;
    expect((getByText("复制") as HTMLButtonElement).disabled).toBe(true);
    expect((getByText("对比") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(outPane, { target: { value: OUTPUT_TEXT } });
    expect(outPane.value).toBe(OUTPUT_TEXT);
    expect((getByText("复制") as HTMLButtonElement).disabled).toBe(false);
    expect((getByText("对比") as HTMLButtonElement).disabled).toBe(true); // 对比还要有原文
  });

  it("文件选择器未选中任何文件：立即返回，不读文件不改面板", () => {
    const { container, getByPlaceholderText, queryByText } = render(<App />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput);
    expect(readDocxTextMock).not.toHaveBeenCalled();
    expect(queryByText(/已导入/)).toBeNull();
    expect(queryByText(/docx 解析失败/)).toBeNull();
    expect((getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe("");
  });

  it("「表达增强」开关：勾选写入 store 并点亮 active 标签", () => {
    const { container, getByText } = render(<App />);
    const label = getByText("表达增强").closest("label")!;
    const checkbox = label.querySelector("input") as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(container.querySelector(".mode-tag.active")).toBeNull();
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(container.querySelector(".mode-tag.active")).toBeTruthy();
    expect(loadEnhancementMode()).toBe(true);
  });

  it("「句序重排」开关（2026-11-03）：勾选写入 store，开启后 runHumanize 第 7 参带上 structural", async () => {
    const utils = render(<App />);
    const label = utils.getByText("句序重排").closest("label")!;
    const checkbox = label.querySelector("input") as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(loadStructuralMode()).toBe(false);
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(loadStructuralMode()).toBe(true);

    // 开关透传：开着重跑一轮，runHumanize 收到的 local 选项必须带 structural: true
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(utils.getByText("去味"));
    await waitFor(() => {
      expect((utils.getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    const calls = runHumanizeMock.mock.calls;
    const lastLocal = calls[calls.length - 1][6] as { structural?: boolean } | undefined;
    expect(lastLocal?.structural).toBe(true);
  });

  it("「长文定向」开关：勾选写入 store，短稿回退显示真实引擎标签（v0.9.105）", () => {
    const utils = render(
      <App initialApi={{ ...DEFAULT_API, enabled: true, deepMode: false, apiKey: "k1" }} />,
    );
    const label = utils.getByText("长文定向").closest("label")!;
    const checkbox = label.querySelector("input") as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(loadLongformMode()).toBe(false);
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(loadLongformMode()).toBe(true);
    expect(utils.queryByText("长文定向 · 未达门槛")).toBeNull();
    expect(utils.container.querySelector("span.mode-tag")?.textContent).toBe("LLM 单轮");
  });

  it("「长文定向」开 + 长稿：走本地长文入口，不再调 runHumanize", async () => {
    const LONG_TEXT = "这是一段用于验证长文定向入口的普通说明文字。".repeat(80);
    const utils = render(<App />);
    const label = utils.getByText("长文定向").closest("label")!;
    fireEvent.click(label.querySelector("input") as HTMLInputElement);
    runLongformLocalMock.mockReturnValue({
      ...makeRunResult(OUTPUT_TEXT, "local"),
      note: "长文定向：测试",
    });
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: LONG_TEXT },
    });
    const enhancement = utils.getByText("表达增强").closest("label")!.querySelector("input")!;
    const structural = utils.getByText("句序重排").closest("label")!.querySelector("input")!;
    expect(enhancement.disabled).toBe(true);
    expect(structural.disabled).toBe(true);
    fireEvent.click(utils.getByText("去味"));
    await waitFor(() => {
      expect((utils.getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    expect(runLongformLocalMock).toHaveBeenCalledOnce();
    expect(runHumanizeMock).not.toHaveBeenCalled();
    expect(utils.getByText(/使用本地引擎去味.*长文定向：测试/)).toBeTruthy();
  });

  it("「长文定向」开 + 短稿：回退普通去味，并说明门槛没到", async () => {
    const utils = render(<App />);
    const label = utils.getByText("长文定向").closest("label")!;
    fireEvent.click(label.querySelector("input") as HTMLInputElement);
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    expect(
      (utils.getByText("表达增强").closest("label")!.querySelector("input") as HTMLInputElement)
        .disabled,
    ).toBe(false);
    fireEvent.click(utils.getByText("去味"));
    await waitFor(() => {
      expect((utils.getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    expect(runLongformLocalMock).not.toHaveBeenCalled();
    expect(runHumanizeMock).toHaveBeenCalled();
    expect(utils.getByText(/长文定向未生效：可见 \d+ 字/)).toBeTruthy();
  });

  it("「用 LLM 评判」守卫：Key 全是空白时按钮禁用，不发请求", async () => {
    const utils = render(<App initialApi={{ ...DEFAULT_API, enabled: true, apiKey: "   " }} />);
    await humanizeFirst(utils);
    const btn = utils.getByText("用 LLM 评判") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    fireEvent.click(btn);
    expect(judgeScoreStableMock).not.toHaveBeenCalled();
    expect(utils.queryByText(/评判中…/)).toBeNull();
    expect(utils.queryByText(/LLM 评判失败/)).toBeNull();
  });

  it("「用外部检测器」手动送检失败：报真实原因（区别于自动送检文案）", async () => {
    scoreViaDetectorMock.mockRejectedValue(new Error("502 Bad Gateway"));
    const utils = render(<App initialDetector={ENABLED_DETECTOR} />);
    await humanizeFirst(utils);
    // 先等去味内自动送检的失败文案落地，排除异步竞态
    await waitFor(() => {
      expect(utils.getByText(/检测器送检失败：502/)).toBeTruthy();
    });
    fireEvent.click(utils.getByText("用外部检测器"));
    await waitFor(() => {
      expect(utils.getByText(/检测器调用失败：502 Bad Gateway/)).toBeTruthy();
    });
    expect(scoreViaDetectorMock).toHaveBeenCalledTimes(2);
  });

  it("设置保存（挂加密桥·写入成功）：检测器 Key 进 secureStore 后抹掉明文", async () => {
    localStorage.setItem("aihumanizer.detector", SEEDED_DETECTOR_JSON);
    const setMock = vi.fn(async (_k: string, _v: string | null) => true);
    (window as unknown as { secureStore: unknown }).secureStore = {
      get: async () => null,
      set: setMock,
    };
    const utils = render(<App />);
    expect(loadDetector().apiKey).toBe("sk-det"); // 前置：明文确实存在
    fireEvent.click(utils.getByText("设置"));
    fireEvent.click(utils.getByText("保存"));
    await waitFor(() => {
      expect(utils.getByText(/设置已保存（仅存本地）/)).toBeTruthy();
    });
    expect(setMock).toHaveBeenCalledWith("detectorApiKey", "sk-det");
    expect(loadDetector().apiKey).toBe(""); // okDet=true → saveDetector 剥掉明文
  });

  it("设置保存（挂加密桥·写入失败）：明文原样保留，绝不能抹 Key", async () => {
    localStorage.setItem("aihumanizer.detector", SEEDED_DETECTOR_JSON);
    const setMock = vi.fn(async (_k: string, _v: string | null) => false);
    (window as unknown as { secureStore: unknown }).secureStore = {
      get: async () => null,
      set: setMock,
    };
    const utils = render(<App />);
    fireEvent.click(utils.getByText("设置"));
    fireEvent.click(utils.getByText("保存"));
    await waitFor(() => {
      expect(utils.getByText(/设置已保存（仅存本地）/)).toBeTruthy();
    });
    expect(setMock).toHaveBeenCalledWith("detectorApiKey", "sk-det");
    expect(loadDetector().apiKey).toBe("sk-det"); // okDet=false → 原样落盘
  });
});

/**
 * 引擎返回值的边界形状（App.tsx 里 bestOf 短路与 roundScores 兜底两处）
 *
 * 之前所有用例都走 makeRunResult(...) 这个**规整的**工厂：
 * 它恒带 roundScores（默认 []），且从不带 bestOf。
 * 于是 App 里两处兜底写法一次都没被走过：
 *   · `local.bestOf ? {...} : undefined` —— 短路取 undefined 那半边
 *   · `r.roundScores || []`              —— undefined 兜底那半边
 */
describe("引擎返回值的边界形状（bestOf 短路 / roundScores 兜底）", () => {
  beforeEach(() => {
    localStorage.clear();
    saveViewMode("pro");
  });

  it("roundScores 为 undefined 时兜底成空数组，界面不崩", async () => {
    // makeRunResult 恒带 roundScores，这里手搓一个**不带该字段**的结果
    runHumanizeMock.mockResolvedValue({
      text: OUTPUT_TEXT,
      before: aiScore(INPUT_TEXT),
      after: aiScore(OUTPUT_TEXT),
      usedApi: false,
      engine: "local",
      degrade: [],
      note: "",
      // roundScores 故意缺失（不是 null —— null 与 undefined 是两条不同的分支）
    });
    const utils = render(<App />);
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(utils.getByText("去味"));
    // 关键：没崩，且输出照常落位
    await waitFor(() => {
      expect((utils.getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    // 轮次序列不该显示任何分数
    expect(utils.queryByText(/第 \d+ 轮/)).toBeNull();
  });

  it("roundScores 为 null 时同样兜底（null 与 undefined 是不同分支）", async () => {
    runHumanizeMock.mockResolvedValue({
      text: OUTPUT_TEXT,
      before: aiScore(INPUT_TEXT),
      after: aiScore(OUTPUT_TEXT),
      usedApi: false,
      engine: "local",
      degrade: [],
      note: "",
      roundScores: null as unknown as number[],
    });
    const utils = render(<App />);
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(utils.getByText("去味"));
    await waitFor(() => {
      expect((utils.getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
  });

  it("引擎开启 bestOf 时把候选数透传给 runHumanize", async () => {
    // `local.bestOf ? { bestOf: true, candidates: local.candidates } : undefined`
    //
    // ⚠️ 第一版把 key 写成 `quaiwei.cfg.local`，探针（失败信息 expected 8 to be 4）
    // 指出读到的是默认值：store.ts 的 key 其实是 `aihumanizer.local`，
    // 而 DEFAULT_LOCAL = { bestOf: true, candidates: 8 }——所以默认值就会透传 8。
    // 这里显式写一份非默认的 4，才能证明「配置值确实被透传」而不是碰巧撞上默认。
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    localStorage.setItem("aihumanizer.local", JSON.stringify({ bestOf: true, candidates: 4 }));
    const utils = render(<App />);
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(utils.getByText("去味"));
    await waitFor(() => {
      expect((utils.getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    // 第 7 个入参应带上 bestOf 与**配置里的**候选数
    // ⚠️ 用 [len - 1] 而非 .at(-1)：项目 tsconfig target 不含 ES2022，
    // Array.prototype.at 在类型上不存在（tsc 报 TS2550）。
    const calls = runHumanizeMock.mock.calls;
    const opts = calls[calls.length - 1][6] as
      { bestOf?: boolean; candidates?: number } | undefined;
    expect(opts?.bestOf).toBe(true);
    expect(opts?.candidates).toBe(4); // 非默认的 8 —— 证明读到的是配置而非默认值
  });

  it("关闭 bestOf 时第 7 个入参为 undefined（短路那半边）", async () => {
    // 覆盖 `: undefined` 分支：optArgs 整个不传
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    localStorage.setItem("aihumanizer.local", JSON.stringify({ bestOf: false, candidates: 8 }));
    const utils = render(<App />);
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(utils.getByText("去味"));
    await waitFor(() => {
      expect((utils.getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    const calls = runHumanizeMock.mock.calls;
    expect(calls[calls.length - 1][6]).toBeUndefined();
  });
});

/**
 * 「指纹体检」的空输入守卫（handleFingerprint 的 target 空串早退）
 *
 * handleFingerprint 的第一句是
 *   const target = output.trim() ? output : input;
 *   if (!target.trim()) return;
 * 此前唯一的「指纹体检」用例（困惑度引导那条）都先跑了 humanizeFirst，
 * output 非空 —— 于是「两个都是空」的早退分支一次都没被走过。
 *
 * 断言要点：点了**不崩、也不发起困惑度推理**。后者用 mock 调用次数钉住，
 * 因为早退若失效，先崩的可能是异步的推理链，而不是这个 handler 本身。
 */
describe("指纹体检的空输入守卫（target 空串早退）", () => {
  beforeEach(() => {
    localStorage.clear();
    saveViewMode("pro");
    computePplFeatureMock.mockReset();
    ensurePplModelMock.mockReset();
  });

  it("原文与输出都为空：点「指纹体检」不崩，且不发起任何困惑度推理", async () => {
    pplStatusMock.mockResolvedValue({ supported: true, ready: true });
    const utils = render(<App />);
    // 不填输入、不去味 → input 与 output 都是空串
    expect((utils.getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement).value).toBe(
      "",
    );
    fireEvent.click(utils.getByText("指纹体检"));
    // 让事件循环跑一轮，若早退失效这里就会看到 reject/异常
    await new Promise((r) => setTimeout(r, 20));
    expect(computePplFeatureMock).not.toHaveBeenCalled();
    expect(ensurePplModelMock).not.toHaveBeenCalled();
    // 界面还在，且没冒出任何报错文案
    expect(utils.getByText("指纹体检")).toBeTruthy();
    expect(utils.queryByText(/出错|失败/)).toBeNull();
  });

  it("只有原文（无输出）时走 input 侧：早退不生效，正常发起推理", async () => {
    pplStatusMock.mockResolvedValue({ supported: true, ready: true });
    isPplReadyMock.mockReturnValue(true);
    computePplFeatureMock.mockResolvedValue({ ppl: 12.3 });
    const utils = render(<App />);
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(utils.getByText("指纹体检"));
    await waitFor(() => {
      expect(computePplFeatureMock).toHaveBeenCalled();
    });
    // 送进推理的是 input（去味稿还没有）
    const target = (computePplFeatureMock.mock.calls[0]?.[0] ?? "") as string;
    expect(target).toBe(INPUT_TEXT);
  });
});

/**
 * LLM 模式标签的两副面孔。
 *
 * 标签只在 `api.enabled && effectiveKeys(api).length > 0` 时渲染，
 * 内容由 `api.deepMode` 二选一。此前所有用例都没配过 API，
 * 于是这个 span 从来没出现过——deepMode 真/假两支与「Key 为空不渲染」三处都缺。
 *
 * ⚠️ 选择器必须限定 span：App.tsx 里「表达增强」还有一个同
 *   `className="mode-tag"` 的 **label**（带 active 类）。第一版用
 *   `querySelector(".mode-tag")` 的第三条用例就是这么错的——拿到的是
 *   表达增强那个 label，不是这个 span。
 */
describe("LLM 模式标签", () => {
  const KEY = "aihumanizer.api";
  const LLM_TAG = "span.mode-tag"; // span 是本标签；表达增强是 label，className 相同

  function renderWith(cfg: Record<string, unknown>) {
    localStorage.clear();
    saveViewMode("pro");
    localStorage.setItem(
      KEY,
      JSON.stringify({ baseUrl: "https://api.example.com", apiKey: "k1", ...cfg }),
    );
    return render(<App />);
  }

  it("deepMode 开 → 「深度模式」，title 说明会多轮改写", () => {
    const utils = renderWith({ enabled: true, deepMode: true });
    const tag = utils.container.querySelector(LLM_TAG) as HTMLElement;
    expect(tag).toBeTruthy();
    expect(tag.textContent).toBe("深度模式");
    // title 说的是「最多 N 轮」，N 取自常量，这里只断言形状不写死数字
    expect(tag.title).toMatch(/改写 → LLM评分 → 未达标自动再改写，最多 \d+ 轮/);
  });

  it("deepMode 关 → 「LLM 单轮」，title 指向设置里开启", () => {
    const utils = renderWith({ enabled: true, deepMode: false });
    const tag = utils.container.querySelector(LLM_TAG) as HTMLElement;
    expect(tag).toBeTruthy();
    expect(tag.textContent).toBe("LLM 单轮");
    expect(tag.title).toBe("单次 LLM 改写（设置里可开深度模式）");
  });

  it("enabled 但 Key 为空 → 这个 span 不渲染（effectiveKeys 返回空数组）", () => {
    // 探针实测：effectiveKeys({apiKey:"", apiKeys:""}) === []（splitKeys 会滤掉空串）
    const utils = renderWith({ enabled: true, deepMode: true, apiKey: "", apiKeys: "" });
    expect(utils.container.querySelector(LLM_TAG)).toBeNull();
    // 对照：表达增强那个 label 仍在——证明是「这个 span 不渲染」而非整页崩了
    expect(utils.container.querySelector(".mode-tag")).toBeTruthy();
  });
});

/**
 * v0.9.55 工程卫生：审题（detector-only 痕迹地图）的界面接线此前无用例。
 *
 * `reviewText` 引擎侧有 9 条直调用例（engine/review.test.ts），但
 * 「点按钮 → 面板出现 → 收起 → 输入输出一字不动」这条**界面契约**没锁：
 * 它承诺的是只读——引擎没错不等于 App 没把状态改错。
 */
describe("App 审题（只读痕迹地图）", () => {
  it("有原文点「审题」：痕迹地图出现，且输入输出都不动", async () => {
    const { getByText, getByPlaceholderText, findByText } = render(<App />);
    const pane = getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement;
    const src =
      "随着人工智能技术的快速发展，AI 写作工具应运而生。综上所述，它极大地提升了写作效率，降低了运营成本。";
    fireEvent.change(pane, { target: { value: src } });
    fireEvent.click(getByText("审题"));
    expect(await findByText(/AI 味痕迹地图/)).toBeTruthy();
    expect(pane.value).toBe(src);
    // 只读承诺：输出区不得被写入
    expect((getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value).toBe("");
  });

  it("点「收起」：面板退场，不残留在页面上", async () => {
    const { getByText, getByPlaceholderText, queryByText, findByText } = render(<App />);
    const pane = getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement;
    fireEvent.change(pane, { target: { value: "人工智能正在改变世界。它提升了生产效率。" } });
    fireEvent.click(getByText("审题"));
    await findByText(/AI 味痕迹地图/);
    fireEvent.click(getByText("收起"));
    expect(queryByText(/AI 味痕迹地图/)).toBeNull();
  });
});

/**
 * v0.9.55 工程卫生（三）：App 接线边角。
 *
 * 这些分支共同点：真实用户偶尔撞上、日常路径永远碰不到——
 * 非 Error 抛出（第三方/浏览器抛字符串）、进度播报的「已达标」档、
 * 任务作废后的迟到进度、Mac 的 Cmd+Enter、剪贴板被拒、草稿只剩产出。
 * 全部走界面动作，不直接调私有函数。
 */
describe("App 接线边角（进度 / 非 Error / 热键 / 剪贴板 / 目标回落）", () => {
  const INPUT_RE = /把 AI 写的文章粘进来/;
  const OUTPUT_PLACEHOLDER_RE = /点击「去味」生成/;
  const ENABLED_API = { ...DEFAULT_API, enabled: true, apiKey: "sk-test" };
  const ENABLED_DETECTOR = {
    ...DEFAULT_DETECTOR,
    enabled: true,
    url: "http://detector.local/score",
  };

  /** 走一次完整去味（mock 结果固定），返回常用查询器 */
  async function runOnce(utils: ReturnType<typeof render>) {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText } = utils;
    fireEvent.change(getByPlaceholderText(INPUT_RE), { target: { value: INPUT_TEXT } });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect((getByPlaceholderText(OUTPUT_PLACEHOLDER_RE) as HTMLTextAreaElement).value).toBe(
        OUTPUT_TEXT,
      );
    });
    return { getByText, getByPlaceholderText };
  }

  it("深度进度「已达标」档播报 + 任务作废后迟到的进度不再回写（v0.9.54 令牌）", async () => {
    let fire: ((r: number, s: number | null, st?: string) => void) | null = null;
    let resolveRun: (v: ReturnType<typeof makeRunResult>) => void = () => {};
    runHumanizeMock.mockImplementation(
      (
        _t: string,
        _i: number,
        _a: unknown,
        onRound?: (r: number, s: number | null, st?: string) => void,
      ) => {
        fire = onRound ?? null;
        return new Promise((resolve) => {
          resolveRun = resolve;
        });
      },
    );
    const { getByText, getByPlaceholderText, queryByText } = await renderApp();
    fireEvent.change(getByPlaceholderText(INPUT_RE), { target: { value: INPUT_TEXT } });
    fireEvent.click(getByText("去味"));
    await waitFor(() => expect(runHumanizeMock).toHaveBeenCalledTimes(1));

    // 高分走「继续压」（既有用例已锁），这里锁低分「已达标」档
    act(() => fire?.(1, 5));
    expect(getByText(/LLM 评分 5（已达标）/)).toBeTruthy();

    // 清空 → 令牌作废 → 迟到的进度回调不许再改 note（L284 守卫的另一半）
    fireEvent.click(getByText("清空"));
    act(() => fire?.(2, 7));
    expect(queryByText(/第 2 轮/)).toBeNull();

    await act(async () => {
      resolveRun(makeRunResult(OUTPUT_TEXT, "local"));
    });
  });

  it("去味抛出的不是 Error（抛字符串）：兜底 String 转换也如实播报", async () => {
    runHumanizeMock.mockRejectedValueOnce("网络断了");
    const { getByText, getByPlaceholderText } = await renderApp();
    fireEvent.change(getByPlaceholderText(INPUT_RE), { target: { value: INPUT_TEXT } });
    fireEvent.click(getByText("去味"));
    await waitFor(() => {
      expect(getByText(/出错了：网络断了/)).toBeTruthy();
    });
  });

  it("检测器抛出的不是 Error：自动送检与手动送检都兜底 String 转换", async () => {
    scoreViaDetectorMock.mockRejectedValue("流量超时");
    const utils = render(<App initialDetector={ENABLED_DETECTOR} />);
    const { getByText } = await runOnce(utils);
    await waitFor(() => {
      expect(getByText(/检测器送检失败：流量超时/)).toBeTruthy();
    });
    fireEvent.click(getByText("用外部检测器"));
    await waitFor(() => {
      expect(getByText(/检测器调用失败：流量超时/)).toBeTruthy();
    });
  });

  it("LLM 评判抛出的不是 Error：String 兜底播报", async () => {
    judgeScoreStableMock.mockRejectedValueOnce("网关崩了");
    const utils = render(<App initialApi={ENABLED_API} />);
    const { getByText } = await runOnce(utils);
    fireEvent.click(getByText("用 LLM 评判"));
    await waitFor(() => {
      expect(getByText(/LLM 评判失败：网关崩了/)).toBeTruthy();
    });
  });

  it("docx 导出失败且抛的是字符串：报真实原因且不崩", async () => {
    writeDocxTextMock.mockRejectedValueOnce("磁盘炸了");
    const utils = render(<App />);
    const { getByText } = await runOnce(utils);
    fireEvent.click(getByText("导出 .docx"));
    await waitFor(() => {
      expect(getByText(/docx 导出失败：磁盘炸了/)).toBeTruthy();
    });
  });

  it("Cmd（metaKey）+ Enter 同样触发去味（Mac 用户的热键）", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByPlaceholderText } = await renderApp();
    const pane = getByPlaceholderText(INPUT_RE);
    fireEvent.change(pane, { target: { value: INPUT_TEXT } });
    fireEvent.keyDown(pane, { key: "Enter", metaKey: true });
    await waitFor(() => expect(runHumanizeMock).toHaveBeenCalledTimes(1));
  });

  it("「复制」失败：如实说失败与原因，不谎报已复制（v0.9.54）", async () => {
    const nav = navigator as Navigator & { clipboard?: { writeText: () => Promise<void> } };
    const origClip = nav.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("denied")) },
    });
    try {
      const utils = render(<App />);
      const { getByText } = await runOnce(utils);
      fireEvent.click(getByText("复制"));
      await waitFor(() => {
        expect(getByText(/复制失败：浏览器未授予剪贴板权限/)).toBeTruthy();
      });
    } finally {
      if (origClip)
        Object.defineProperty(nav, "clipboard", { configurable: true, value: origClip });
      else Reflect.deleteProperty(nav, "clipboard");
    }
  });

  it("审题面板内点「去味」：面板退场并真的发起去味（onRun 接线）", async () => {
    runHumanizeMock.mockResolvedValue(makeRunResult(OUTPUT_TEXT, "local"));
    const { getByText, getByPlaceholderText, queryByText } = render(<App />);
    fireEvent.change(getByPlaceholderText(INPUT_RE), { target: { value: INPUT_TEXT } });
    fireEvent.click(getByText("审题"));
    await waitFor(() => expect(getByText(/AI 味痕迹地图/)).toBeTruthy());
    const panel = getByText(/AI 味痕迹地图/).closest(".bench") as HTMLElement;
    fireEvent.click(within(panel).getByText("去味"));
    expect(queryByText(/AI 味痕迹地图/)).toBeNull();
    await waitFor(() => expect(runHumanizeMock).toHaveBeenCalledTimes(1));
  });

  it("困惑度引导下载完成后：分析目标回落到原文侧（output 为空）", async () => {
    pplStatusMock.mockResolvedValue({ supported: true, ready: true });
    ensurePplModelMock.mockResolvedValue(undefined);
    computePplFeatureMock.mockResolvedValue({
      meanNll: 3.1,
      winStd: 0.5,
      scoredChars: 100,
      windows: [],
    });
    const { getByText, getByPlaceholderText } = render(<App />);
    fireEvent.change(getByPlaceholderText(INPUT_RE), { target: { value: INPUT_TEXT } });
    fireEvent.click(getByText("指纹体检"));
    await waitFor(() => expect(getByText(/下载模型（约 100MB/)).toBeTruthy());
    // 下载完成后模型就绪：ensurePpl 会取 getAnalysisTarget() —— output 为空 ⇒ 原文
    isPplReadyMock.mockReturnValue(true);
    fireEvent.click(getByText(/下载模型（约 100MB/));
    await waitFor(() => expect(computePplFeatureMock).toHaveBeenCalled());
    expect(computePplFeatureMock.mock.calls[0]?.[0]).toBe(INPUT_TEXT);
  });

  it("结果条「人话结论」四档全覆盖（含此前未测的 28~45 档）", async () => {
    saveViewMode("simple"); // 结果条只属于简洁档；本文件默认 pro
    const { getByText, getByPlaceholderText } = render(<App />);
    const scores = [5, 20, 40, 99];
    const verdicts = [/套话命中较少/, /仍有部分套话/, /仍有多处套话/, /套话较多/];
    for (let i = 0; i < scores.length; i++) {
      const base = makeRunResult(OUTPUT_TEXT, "local");
      runHumanizeMock.mockResolvedValueOnce({
        ...base,
        after: { ...base.after, score: scores[i] },
      });
      fireEvent.change(getByPlaceholderText(INPUT_RE), { target: { value: INPUT_TEXT } });
      fireEvent.click(getByText("去味"));
      await waitFor(() => expect(getByText(verdicts[i])).toBeTruthy());
    }
  });
});

/**
 * v0.9.64：批量面板「载入」的是**另一篇**稿子——逐篇运行期的界面状态必须一起清掉。
 * 修前：先跑一次带轮次分的深度模式，再从批量里点「载入」，对标面板仍显示上一篇的
 * 「第 N 轮」（roundScores 没清），裁决/检测面板同理挂着旧数字。
 */
describe("批量载入后的界面状态（v0.9.64）", () => {
  beforeEach(() => {
    localStorage.clear();
    saveViewMode("pro");
  });

  it("载入批量结果后不残留上一篇的轮次分", async () => {
    // ① 先跑一篇带轮次分的（模拟深度模式）
    runHumanizeMock.mockResolvedValueOnce(makeRunResult(OUTPUT_TEXT, "llm", true, [9, 4]));
    const utils = render(<App />);
    fireEvent.change(utils.getByPlaceholderText(/把 AI 写的文章粘进来/), {
      target: { value: INPUT_TEXT },
    });
    fireEvent.click(utils.getByText("去味"));
    // BenchmarkPanel 把轮次分渲染成「9 → 4」
    await waitFor(() => expect(utils.queryByText("9 → 4")).not.toBeNull());

    // ② 多选两个文件 → 批量面板跑完 → 载入第一行
    runHumanizeMock.mockResolvedValue(makeRunResult("批量改后的一稿", "local", false, []));
    const input = utils.container.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, "files", {
      value: [
        new File(["甲篇内容。"], "a.txt", { type: "text/plain" }),
        new File(["乙篇内容。"], "b.txt", { type: "text/plain" }),
      ],
      configurable: true,
    });
    fireEvent.change(input);
    expect(utils.getByText(/批量处理 · 2 个文件/)).toBeTruthy();

    fireEvent.click(utils.getByText("开始处理"));
    const loads = await waitFor(() => {
      const got = utils.getAllByText("载入");
      expect(got.length).toBeGreaterThan(0);
      return got;
    });
    fireEvent.click(loads[0]);

    // 关键：上一篇的轮次分不再挂在面板上，且载入提示出现
    await waitFor(() => expect(utils.queryByText("9 → 4")).toBeNull());
    expect(utils.getByText(/已载入批量结果/)).toBeTruthy();
  });
});
