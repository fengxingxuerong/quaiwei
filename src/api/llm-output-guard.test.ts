import { describe, expect, it } from "vitest";
import { llmOutputIssues } from "./llm-output-guard.ts";

describe("LLM 客观保真门禁", () => {
  it("正常改写不误拦", () => {
    expect(
      llmOutputIssues(
        "这套方案稳定可靠、快速响应、易于维护。",
        "这套方案运行稳定，响应快，维护起来也方便。",
      ),
    ).toEqual([]);
  });

  it("新增原文没有的数字必须拦截", () => {
    expect(
      llmOutputIssues(
        " dependency resolution consumed forty percent of every run. ".trim(),
        "Dependency resolution consumed 40% of every run.",
      ),
    ).toContain("added-numbers:40%");
  });

  it("英文被翻成中文必须拦截", () => {
    expect(
      llmOutputIssues(
        "The build now finishes in nine minutes instead of twenty.",
        "构建现在九分钟就能完成，而不是二十分钟。",
      ),
    ).toContain("language-drift");
  });

  it("直接引语被删或改必须拦截", () => {
    expect(
      llmOutputIssues("作者写道：“这不是工具，而是一面镜子。”", "作者说，工具是一面镜子。"),
    ).toContain("quote-changed");
  });

  it("引号样式变化不算篡改，但引语内容必须原样保留", () => {
    expect(llmOutputIssues('作者写道："保持原意。"', "作者写道：“保持原意。”")).toEqual([]);
    expect(
      llmOutputIssues('他说："上课是副业,打卡是主业。"', "他说：“上课是副业，打卡是主业。”"),
    ).toEqual([]);
    expect(llmOutputIssues('作者写道："保持原意。"', '作者写道："稍微改一下。"')).toContain(
      "quote-changed",
    );
  });

  it("URL 后的句号不属于链接，不能据此误判丢失", () => {
    expect(
      llmOutputIssues("See https://example.com/docs.", "See https://example.com/docs"),
    ).toEqual([]);
    expect(
      llmOutputIssues("See https://example.com/docs.", "See https://example.com/other."),
    ).toContain("lost-url:https://example.com/docs");
  });

  it("大写缩写与技术标识符丢失必须拦截", () => {
    expect(
      llmOutputIssues(
        "本次 API 升级后，QPS 上限为 20，user_id 类型改为 string，torch.compile 仍可用，支持 Wi-Fi 7。",
        "本次升级后，请求频率上限为 20，返回字段类型改为字符串，编译仍可用，支持无线连接。",
      ),
    ).toContain("lost-tech-term:API,QPS,Wi-Fi,torch.compile,user_id");
  });

  it("重复出现的小写技术词丢失也要拦截", () => {
    expect(
      llmOutputIssues(
        "码头前沿装卸 subsystem、堆场作业 subsystem、水平运输 subsystem 共同构成体系。",
        "码头前沿装卸、堆场作业、水平运输共同构成体系。",
      ),
    ).toContain("lost-tech-term:subsystem");
  });

  it("普通英文词与常见连字符词允许被中文改写", () => {
    expect(
      llmOutputIssues(
        "这个方案本身就是 real-time 的，而且在行业里也算 well-known。",
        "这个方案本身就是实时的，而且在行业里也算知名。",
      ),
    ).toEqual([]);
  });

  it("空输出、量纲变化、邮箱丢失、frontmatter 和表格变化必须拦截", () => {
    expect(llmOutputIssues("原文", "   ")).toContain("empty-output");
    expect(llmOutputIssues("耗时 14 小时。", "耗时 14 分钟。")).toContain(
      "changed-units:14小时 → 分钟",
    );
    expect(llmOutputIssues("请联系 dev@example.com。", "请联系开发。")).toContain(
      "lost-email:dev@example.com",
    );
    expect(llmOutputIssues("---\ntitle: 标题\n---\n正文", "正文")).toContain("frontmatter-changed");
    expect(
      llmOutputIssues(
        "| 参数 | 值 |\n| --- | --- |\n| A | 1 |",
        "| 参数 | 值 |\n| --- | --- |\n| A | 2 |",
      ),
    ).toContain("table-rows-changed");
  });

  it("标题、链接、代码块和步骤标记必须保持", () => {
    const original = [
      "# Title",
      "",
      "See [the guide](https://example.com/docs).",
      "",
      "```ts",
      "const value = 1;",
      "```",
      "",
      "1. Save the file.",
      "2. Close the window.",
      "",
      '<span id="status">Ready</span>',
    ].join("\n");
    const rewritten = [
      "Title",
      "",
      "See [the guide](https://example.com/other).",
      "",
      "```ts",
      "const value = 2;",
      "```",
      "",
      "Save the file.",
      "Close the window.",
    ].join("\n");
    const issues = llmOutputIssues(original, rewritten);
    expect(issues).toEqual(
      expect.arrayContaining([
        "headings-changed",
        "link-targets-changed",
        "fenced-code-changed",
        "step-markers-changed",
        "explicit-ids-changed",
      ]),
    );
  });

  it("原文行内代码不能丢，但允许改写稿新增行内代码", () => {
    expect(llmOutputIssues("Use the `/export` endpoint.", "Use the `/export` endpoint.")).toEqual(
      [],
    );
    expect(llmOutputIssues("Use the /export endpoint.", "Use the `/export` endpoint.")).toEqual([]);
    expect(llmOutputIssues("Use the `/export` endpoint.", "Use the endpoint.")).toContain(
      "inline-code-lost",
    );
  });

  it("重复引语、行内代码、链接和邮箱删重必须拦截", () => {
    expect(llmOutputIssues("他说“好的”。他又说“好的”。", "他说“好的”。")).toContain(
      "quote-changed",
    );
    expect(llmOutputIssues("甲 `x`，乙 `x`。", "甲 `x`。")).toContain("inline-code-lost");
    expect(
      llmOutputIssues(
        "参考 https://example.com/a，再次参考 https://example.com/a。",
        "参考 https://example.com/a。",
      ),
    ).toContain("lost-url:https://example.com/a");
    expect(llmOutputIssues("甲 a@b.com，乙 a@b.com。", "甲 a@b.com。")).toContain(
      "lost-email:a@b.com",
    );
  });

  it("重复标题、表格行、代码块和步骤标记删重必须拦截", () => {
    expect(llmOutputIssues("# 标题\n\n# 标题", "# 标题")).toContain("headings-changed");
    expect(llmOutputIssues("| A |\n| A |", "| A |")).toContain("table-rows-changed");
    expect(llmOutputIssues("```ts\nx\n```\n\n```ts\nx\n```", "```ts\nx\n```")).toContain(
      "fenced-code-changed",
    );
    expect(llmOutputIssues("1. 甲\n1. 乙", "1. 甲")).toContain("step-markers-changed");
  });

  it("重复结构全部保留时不误拦", () => {
    const text = "# 标题\n\n# 标题\n\n| A |\n| A |\n\n1. 甲\n1. 乙\n\n甲 `x`，乙 `x`。";
    expect(llmOutputIssues(text, text)).toEqual([]);
  });

  it("严重缩水和大幅增殖必须拦截", () => {
    const original =
      "这是一段足够长的正文，用于验证严重缩水和信息增殖守卫不会被短文本误触发。".repeat(4);
    expect(llmOutputIssues(original, "太短。")).toContain("severe-shrink");
    expect(llmOutputIssues(original, original + "新增内容".repeat(200))).toContain("inflation");
  });
});
