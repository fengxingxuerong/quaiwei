// @vitest-environment happy-dom
/**
 * 简洁模式（v0.9.48 面向用户的成品外壳）测试。
 *
 * v0.9.48 之前界面是**开发调参视图**：15 个按钮 + 6 个工程面板平铺。
 * 现在默认给用户的是「粘贴 → 去味 → 复制」这条主流程，工程面板收进专业模式。
 *
 * 本文件只测简洁档的产品形态；专业档的接线由 App.test.tsx 覆盖
 * （那里 beforeEach 显式 saveViewMode("pro")）。
 *
 * 引擎走真实本地实现（不 mock runHumanize）：本地路径不需要联网，
 * 而且这样断言的是"用户真的能跑完一次"而不是"mock 返回了"。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import App from "./App";
import { aiScore } from "./engine/humanize";
import { registerIndex } from "./engine/register-metrics";
import {
  loadApi,
  loadEnhancementMode,
  loadStructuralMode,
  loadViewMode,
  saveApi,
  saveDraft,
} from "./store";

const INPUT_TEXT =
  "值得注意的是，随着人工智能技术的快速发展，AI 写作工具应运而生。综上所述，数字化办公不仅极大地提升了工作效率，而且有效地降低了运营成本。然而，技术的变革也带来了一系列值得关注的挑战。";

/**
 * 专业档才有的入口（简洁档必须一个都不出现）。
 * 「表达增强」是 label.mode-tag⇒ 用选择器。
 */
const PRO_ONLY: { text?: string; sel?: string }[] = [
  { sel: "label.mode-tag" }, // 表达增强
  { text: "导出 .txt" },
  { text: "导出 .docx" },
  { text: "对比" },
  { text: "为什么这么改" },
  { text: "历史" },
  { text: "指纹体检" },
  { text: "本地检测" },
];

/** 简洁档主流程必须有 */
const CORE_BUTTONS = ["去味", "复制", "导入", "清空", "示例"];

beforeEach(() => {
  localStorage.clear(); // 不预设 view ⇒ 默认简洁模式（这就是被测对象）
  // happy-dom 无真实剪贴板；App 用的是 navigator.clipboard?.writeText
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** 走完整闭环：粘稿 → 点去味 → 等产出（本地引擎，毫秒级） */
async function runOnce(utils: ReturnType<typeof render>) {
  const pane = utils.getByPlaceholderText(/把 AI 写的文章粘进来/) as HTMLTextAreaElement;
  fireEvent.change(pane, { target: { value: INPUT_TEXT } });
  fireEvent.click(utils.getByText("去味"));
  await waitFor(() => {
    const out = utils.getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement;
    expect(out.value.length).toBeGreaterThan(0);
  });
}

describe("简洁模式：默认形态", () => {
  it("第一次打开就是简洁模式（不预设任何配置时）", () => {
    expect(loadViewMode()).toBe("simple");
    const { getByText } = render(<App />);
    expect(getByText("简洁")).toBeTruthy();
  });

  it("三步引导出现：用户最需要的是「我该干什么」", () => {
    const { getByText } = render(<App />);
    expect(getByText("输入原文")).toBeTruthy();
    expect(getByText("点击去味")).toBeTruthy();
    expect(getByText("复制结果")).toBeTruthy();
  });

  it("导入多选文件时打开批量面板（单选用原导入路径）", () => {
    const { container, getByText } = render(<App />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    const files = [
      new File(["甲"], "a.txt", { type: "text/plain" }),
      new File(["乙"], "b.md", { type: "text/plain" }),
    ];
    Object.defineProperty(input, "files", { value: files, configurable: true });
    fireEvent.change(input);
    expect(getByText(/批量处理 · 2 个文件/)).toBeTruthy();
  });

  it("两种视图共用的学术自检可查看、收起，切换审题时报告不会叠加", () => {
    const ui = render(<App />);
    const source = ui.getByRole("textbox", { name: "原文" }) as HTMLTextAreaElement;
    const output = ui.getByRole("textbox", { name: "去味结果" }) as HTMLTextAreaElement;
    const run = ui.getByRole("button", { name: "去味" }) as HTMLButtonElement;
    expect(run.disabled).toBe(true);
    fireEvent.change(source, { target: { value: INPUT_TEXT } });
    expect(run.disabled).toBe(false);
    fireEvent.click(ui.getByText("学术自检"));
    expect(ui.getByText(/本地引擎按 academic/)).toBeTruthy();
    fireEvent.click(ui.getByText("审题"));
    expect(ui.queryByText(/本地引擎按 academic/)).toBeNull();
    expect(ui.getByText(/AI 味痕迹地图/)).toBeTruthy();
    fireEvent.click(ui.getByText("学术自检"));
    expect(ui.queryByText(/AI 味痕迹地图/)).toBeNull();
    fireEvent.click(ui.getByText("收起"));
    expect(ui.queryByText(/本地引擎按 academic/)).toBeNull();
    expect(source.value).toBe(INPUT_TEXT);
    expect(output.value).toBe("");
  });
  it("主流程按钮齐备", () => {
    const { getByText } = render(<App />);
    for (const t of CORE_BUTTONS) {
      expect(getByText(t), `缺少主流程按钮：${t}`).toBeTruthy();
    }
  });

  it("场景预设保持选中时导入新稿，会提示仍沿用当前预设（v0.9.113）", async () => {
    const ui = render(<App />);
    const bar = ui.getByRole("group", { name: "场景预设" });
    fireEvent.click(within(bar).getByRole("button", { name: "论文摘要" }));
    const input = ui.container.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(input, {
      target: { files: [new File(["新导入周报正文"], "周报.txt", { type: "text/plain" })] },
    });
    await waitFor(() => {
      expect(ui.getByText(/已导入 周报\.txt（7 字）/)).toBeTruthy();
    });
    expect(ui.getByText(/当前仍沿用场景预设「论文摘要」，稿型不同可重新选择/)).toBeTruthy();
    // 提示只是提醒，不偷偷重置用户已选的预设
    expect(within(bar).getByRole("button", { name: "论文摘要" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("场景预设一键切文风/保真开关并持久化，手动开关后高亮清空不跳到别的预设", async () => {
    const ui = render(<App />);
    const bar = ui.getByRole("group", { name: "场景预设" });
    const thesis = within(bar).getByRole("button", { name: "论文摘要" });
    expect(thesis.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(thesis);
    expect(thesis.getAttribute("aria-pressed")).toBe("true");
    expect(ui.getByText(/已应用场景预设「论文摘要」/)).toBeTruthy();
    await waitFor(() => {
      const api = loadApi();
      expect(api.style).toBe("academic");
      expect(api.strictFidelity).toBe(true);
      expect(api.enabled).toBe(false);
      expect(loadEnhancementMode()).toBe(false);
      expect(loadStructuralMode()).toBe(false);
    });

    fireEvent.click(within(bar).getByRole("button", { name: "工作周报" }));
    expect(within(bar).getByRole("button", { name: "工作周报" }).getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(thesis.getAttribute("aria-pressed")).toBe("false");
    await waitFor(() => {
      const api = loadApi();
      expect(api.style).toBe("plain");
      expect(api.strictFidelity).toBe(true);
      expect(api.enabled).toBe(false);
      expect(loadStructuralMode()).toBe(true);
    });

    // 专业视图里手动关掉「句序重排」：高亮应清空，不能因为组合等于公文通知就跳过去
    fireEvent.click(ui.getByText("专业"));
    const structural = ui.getByLabelText("句序重排") as HTMLInputElement;
    expect(structural.checked).toBe(true);
    fireEvent.click(structural);
    expect(structural.checked).toBe(false);
    expect(within(bar).getByRole("button", { name: "工作周报" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(within(bar).getByRole("button", { name: "公文通知" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(ui.getByText("一键切文风与保真开关，不会自动开启 API")).toBeTruthy();
    expect(loadStructuralMode()).toBe(false);
  });

  it("场景预设不改变 API 启用状态，也不丢已配置的 Key、不给结果凭空开 LLM", async () => {
    saveApi({
      ...loadApi(),
      enabled: true,
      apiKey: "sk-test-not-real",
      style: "plain",
      strictFidelity: false,
    });
    const ui = render(<App />);
    const engineBefore = ui.container.querySelector(".engine-info")?.textContent ?? "";
    expect(engineBefore).toMatch(/LLM 单轮|深度模式/);
    fireEvent.click(ui.getByRole("button", { name: "小红书" }));
    expect(ui.container.querySelector(".engine-info")?.textContent).toBe(engineBefore);
    await waitFor(() => {
      const api = loadApi();
      expect(api.style).toBe("casual");
      expect(api.enabled).toBe(true);
      expect(api.apiKey).toBe("sk-test-not-real");
    });
  });

  it("工程面板入口一个都不出现（那些词对只想改稿的人是噪音）", () => {
    const { queryByText, container } = render(<App />);
    for (const p of PRO_ONLY) {
      if (p.sel) expect(container.querySelector(p.sel), `简洁档不该出现：${p.sel}`).toBeNull();
      else expect(queryByText(p.text!), `简洁档不该出现：${p.text}`).toBeNull();
    }
  });

  it("流水线追踪面板不渲染（默认不给用户看逐步骤调试视图）", () => {
    const { container } = render(<App />);
    expect(container.querySelector(".pipe")).toBeNull();
  });

  it("不显示去味强度滑块或百分比档位", () => {
    const { container } = render(<App />);
    expect(container.querySelector("#intensity")).toBeNull();
    expect(container.querySelector('input[type="range"]')).toBeNull();
    expect(container.textContent).not.toMatch(/去味强度|低强度，仍可能调整句式|本地引擎保留原文/);
  });
});

describe("简洁模式：去味闭环与结果条", () => {
  it("去味后出现结果条：分数、人话结论、复制与导出", async () => {
    const utils = render(<App />);
    await runOnce(utils);

    const bar = utils.container.querySelector(".resultbar");
    expect(bar, "结果条没出现").toBeTruthy();

    const before = aiScore(INPUT_TEXT).score;
    const scoreBox = utils.container.querySelector(".result-score")!;
    expect(scoreBox.textContent).toContain("套话指数");
    expect(scoreBox.textContent).toContain(String(before));

    // 结论必须是四种人话之一，不能是空白或技术术语
    expect(scoreBox.textContent).toMatch(/套话命中较少|仍有部分套话|仍有多处套话|套话较多/);

    expect(utils.getByText("复制结果")).toBeTruthy();
    expect(utils.getByText("导出 .docx")).toBeTruthy();
    expect(utils.getByText("导出 .txt")).toBeTruthy();
  });

  it("结果条带语体指数（2026-11-03）：数字与 registerIndex 逐位一致，标签是分带人话", async () => {
    const utils = render(<App />);
    await runOnce(utils);

    const boxes = utils.container.querySelectorAll(".result-score");
    expect(boxes.length).toBeGreaterThanOrEqual(2); // 第一个套话指数，第二个语体
    const regBox = boxes[boxes.length - 1];
    expect(regBox.textContent).toContain("语体");

    // 数字不许是装饰：与 registerIndex(原文/产出) 逐位对上
    const regBefore = registerIndex(INPUT_TEXT).index;
    const regAfter = registerIndex(
      (utils.getByPlaceholderText(/点击「去味」生成/) as HTMLTextAreaElement).value,
    ).index;
    expect(regBox.textContent).toContain(String(regBefore));
    expect(regBox.textContent).toContain(String(regAfter));
    // 标签必须来自 labelOf 分带，不是空白
    expect(regBox.textContent).toMatch(/公文\/书面腔浓|偏书面|中性|偏口语|口语/);
  });

  it("点「复制结果」真的写剪贴板", async () => {
    const utils = render(<App />);
    await runOnce(utils);
    fireEvent.click(utils.getByText("复制结果"));
    await waitFor(() => {
      expect(navigator.clipboard.writeText as ReturnType<typeof vi.fn>).toHaveBeenCalled();
    });
  });

  it("产出后三步引导撤掉（腾地方给结果）", async () => {
    const utils = render(<App />);
    await runOnce(utils);
    expect(utils.queryByText("输入原文")).toBeNull();
  });

  it("草稿只剩产出（没跑过本轮也没原文）时：结果条提示缺少当次评分，不画没有依据的分数", async () => {
    // 真实路径：上次去味后清掉原文、关掉应用，再打开——Output 从草稿恢复，before/after 都是 null。
    saveDraft("", "上次留下的产出稿子，还没复制走。");
    const utils = render(<App />);
    await waitFor(() => expect(utils.getByText(/已恢复/)).toBeTruthy());
    const bar = utils.container.querySelector(".resultbar");
    expect(bar, "产出已恢复，但结果条没出现").toBeTruthy();
    expect(bar!.textContent).toContain("当前文本没有对应评分，请核对原文与结果");
    // 兜底形态不冒充评分：分数位不渲染
    expect(utils.container.querySelector(".result-score b")).toBeNull();
  });
});

describe("模式切换：用户可随时切到专业，选择被记住", () => {
  it("切到专业后工程按钮出现，且写进 localStorage", () => {
    const { getByText, container } = render(<App />);
    fireEvent.click(getByText("专业"));
    expect(loadViewMode()).toBe("pro");
    for (const p of PRO_ONLY) {
      if (p.sel) expect(container.querySelector(p.sel), `专业档缺少：${p.sel}`).toBeTruthy();
      else expect(getByText(p.text!), `专业档缺少：${p.text}`).toBeTruthy();
    }
  });

  it("专业模式跨会话保留（localStorage 里存的是 pro）", () => {
    const { getByText } = render(<App />);
    fireEvent.click(getByText("专业"));
    cleanup();
    // 不 clear localStorage —— 模拟重新打开
    const second = render(<App />);
    expect(second.getByText("专业")).toBeTruthy();
    expect(second.getByText("指纹体检")).toBeTruthy();
  });

  it("从专业切回简洁，工程入口收回", () => {
    const { getByText, queryByText } = render(<App />);
    fireEvent.click(getByText("专业"));
    expect(getByText("指纹体检")).toBeTruthy();
    fireEvent.click(getByText("简洁"));
    expect(loadViewMode()).toBe("simple");
    expect(queryByText("指纹体检")).toBeNull();
  });

  it("切到专业后流水线面板回归（trace 仍然产出，只是默认不露）", async () => {
    // 默认设置开着多候选择优（DEFAULT_LOCAL.bestOf = true），那个模式按设计
    // **不产出逐步 trace**——N 个候选并行跑完整条流水线，逐个记录会互相穿插。
    // 这里显式关掉择优，验的是「关掉后 trace 照样产出，且只在专业档可见」。
    localStorage.setItem("aihumanizer.local", JSON.stringify({ bestOf: false, candidates: 8 }));
    const utils = render(<App />);
    await runOnce(utils);
    expect(utils.container.querySelector(".pipe")).toBeNull();
    fireEvent.click(utils.getByText("专业"));
    expect(utils.container.querySelector(".pipe")).toBeTruthy();
    expect(utils.getByText(/流水线追踪/)).toBeTruthy();
  });
});
