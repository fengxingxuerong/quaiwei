import { describe, expect, it } from "vitest";
import { buildFactLock, normalizeNumber } from "./fact-lock";

/**
 * 事实锁的测试分两类：
 * ① 能抓的——锁住「双向 + 强度 + 同义归一」的行为；
 * ② 抓不到的——必须显式锁住边界，防止后来者误把它当保真门禁用。
 * 依据：office-humanizer benchmark 指出精确 token 门禁看不见「添加」，
 * 且把「尚未→还没」「70%→七成」「20:00→晚上 8 点」误判成丢事实。
 */
describe("normalizeNumber", () => {
  it("中文数字写法归一到阿拉伯数字", () => {
    expect(normalizeNumber("70%")).toBe("70%");
    expect(normalizeNumber("七成")).toBe("70%");
    expect(normalizeNumber("百分之七十")).toBe("70%");
    expect(normalizeNumber("一半")).toBe("50%");
  });

  it("时段写法归一到 24 小时制", () => {
    expect(normalizeNumber("20:00")).toBe("20:00");
    expect(normalizeNumber("晚上8点")).toBe("20:00");
    expect(normalizeNumber("下午3点")).toBe("15:00");
    expect(normalizeNumber("上午9点")).toBe("09:00");
  });

  it("千分位与多前导零归一", () => {
    expect(normalizeNumber("3,500")).toBe("3500");
    expect(normalizeNumber("007")).toBe("7");
  });
});

describe("buildFactLock · 同义归一（旧门禁会误报为丢事实）", () => {
  it("尚未 → 还没：记 kept + synonymNormalized，不报 dropped", () => {
    const r = buildFactLock("尚未完成测试", "还没完成测试");
    expect(r.summary.dropped).toBe(0);
    expect(r.summary.added).toBe(0);
    expect(r.summary.synonymNormalized).toBe(1);
    expect(r.items.find((i) => i.kind === "qualifier")?.status).toBe("kept");
  });

  it("70% → 七成：数字同义不报丢失", () => {
    const r = buildFactLock("70% 的用户", "七成用户");
    expect(r.summary.dropped).toBe(0);
    expect(r.summary.synonymNormalized).toBe(1);
  });

  it("20:00 → 晚上8点：时间同义不报丢失", () => {
    const r = buildFactLock("20:00 开始", "晚上8点开始");
    expect(r.summary.dropped).toBe(0);
    expect(r.summary.synonymNormalized).toBe(1);
  });

  it("同强度组内的不同词算同义，跨组才算强度变化", () => {
    const same = buildFactLock("可能会缩减", "或许会缩减");
    expect(same.summary.strengthChanged).toBe(0);
    expect(same.summary.synonymNormalized).toBe(1);

    const cross = buildFactLock("可能会缩减", "一定会缩减");
    expect(cross.summary.strengthChanged).toBe(1);
    expect(cross.items.find((i) => i.status === "strengthChanged")?.severity).toBe("major");
  });
});

describe("buildFactLock · 双向审计", () => {
  it("原文数字消失 → dropped major", () => {
    const r = buildFactLock("3 家供应商参与", "这几家供应商参与");
    const dropped = r.items.filter((i) => i.status === "dropped");
    expect(dropped.length).toBeGreaterThanOrEqual(1);
    expect(dropped.some((i) => i.kind === "number" && i.severity === "major")).toBe(true);
  });

  it("改写新增条件限定 → added（既有 verify 只查原文 token 是否留下，看不见这一半）", () => {
    const r = buildFactLock("系统已上线", "系统已上线，但仅限内部使用");
    const added = r.items.filter((i) => i.status === "added");
    expect(added.length).toBeGreaterThanOrEqual(1);
    expect(r.summary.major).toBeGreaterThanOrEqual(1);
  });

  it("承诺强度被抬高：计划 → 已经，记 strengthChanged pending→certain", () => {
    const r = buildFactLock("离线编辑计划下一版推出", "离线编辑已经推出");
    const changed = r.items.find((i) => i.status === "strengthChanged");
    expect(changed).toBeDefined();
    expect(changed?.value).toBe("pending→certain");
  });

  it("条件句被删掉 → caveat dropped major", () => {
    const r = buildFactLock("如果失败则回滚", "失败则回滚");
    expect(
      r.items.some((i) => i.kind === "caveat" && i.status === "dropped" && i.severity === "major"),
    ).toBe(true);
  });

  it("日期不会被重复计成数字", () => {
    const r = buildFactLock("2026-12-19 发布", "2026-12-19 发布");
    expect(r.items.filter((i) => i.kind === "date" && i.status === "kept").length).toBe(1);
    expect(r.summary.dropped).toBe(0);
    expect(r.summary.added).toBe(0);
  });

  it("年份被抹掉会提示 date dropped + 新写法 added，而非静默通过", () => {
    const r = buildFactLock("2026-12-19 发布", "12月19日发布");
    expect(r.items.some((i) => i.kind === "date" && i.status === "dropped")).toBe(true);
    expect(r.items.some((i) => i.kind === "date" && i.status === "added")).toBe(true);
  });
});

describe("buildFactLock · 边界（锁住能力上限，禁止当门禁用）", () => {
  it("没有任何受覆盖标记的纯文本：结果为空，不臆测", () => {
    const r = buildFactLock("今天天气不错。", "今天天气挺好。");
    expect(r.items).toEqual([]);
    expect(r.summary.major + r.summary.minor).toBe(0);
  });

  it("新增叙述但不含六类标记时抓不到——这是已知局限，不是保真保证", () => {
    const r = buildFactLock("系统已上线", "系统已上线，且优先级最高");
    expect(r.summary.added).toBe(0);
    expect(r.note).toContain("不在覆盖范围");
  });

  it("确定性：同输入必同输出", () => {
    const a = buildFactLock("可能缩减 15%，尚未完成", "预计缩减 20%，还没完成");
    const b = buildFactLock("可能缩减 15%，尚未完成", "预计缩减 20%，还没完成");
    expect(a).toEqual(b);
  });

  it("结果不携带任何门禁字段：只有 items / summary / note", () => {
    const r = buildFactLock("原文 12 个", "改写 12 个") as unknown as Record<string, unknown>;
    expect(Object.keys(r).sort()).toEqual(["items", "note", "summary"]);
  });
});
