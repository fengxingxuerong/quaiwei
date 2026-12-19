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

/* ---------------------------------------------------------------------------
 * 覆盖率补测（v0.9.97 发版门禁）：下列分支是中文数字转换的边界与 ?? 兜底，
 * 都是真实可能输入，不是为凑数字造的假路径。补测而非下调阈值（棘轮只许收紧）。
 * ------------------------------------------------------------------------- */
describe("normalizeNumber · 中文数字边界", () => {
  it("十 / 十几 / 几十 / 几十几 经「成」入口都能转", () => {
    expect(normalizeNumber("十成")).toBe("100%");
    expect(normalizeNumber("十五成")).toBe("150%");
    expect(normalizeNumber("二十成")).toBe("200%");
    expect(normalizeNumber("二十三成")).toBe("230%");
  });

  it("单个汉字数字与百分之X", () => {
    expect(normalizeNumber("百分之五")).toBe("5%");
    expect(normalizeNumber("百分之二十三")).toBe("23%");
  });

  it("成/半/时段的其他分支", () => {
    expect(normalizeNumber("三成")).toBe("30%");
    expect(normalizeNumber("一半")).toBe("50%");
    expect(normalizeNumber("中午12点")).toBe("12:00");
  });
});

describe("buildFactLock · 边界兜底", () => {
  it("数字/日期出现在同一段不重复计数，且同值配对只算 kept", () => {
    const r = buildFactLock("2026年12月19日发布 3 个模块", "2026年12月19日发布 3 个模块");
    expect(r.summary.dropped).toBe(0);
    expect(r.summary.added).toBe(0);
    expect(r.items.filter((i) => i.kind === "date" && i.status === "kept")).toHaveLength(1);
  });

  it("qualifier 缺失但改写稿没有别的 qualifier 可配对 → dropped 而非 strengthChanged", () => {
    const r = buildFactLock("可能会缩减", "缩减了");
    expect(r.items.some((i) => i.status === "dropped" && i.kind === "qualifier")).toBe(true);
    expect(r.summary.strengthChanged).toBe(0);
  });

  it("改写稿重复新增同一限定词 → added 计数按次", () => {
    const r = buildFactLock("方案上线", "方案保证成功，保证落地");
    const addedCertain = r.items.filter((i) => i.status === "added" && i.kind === "qualifier");
    expect(addedCertain.length).toBeGreaterThanOrEqual(2);
  });

  it("qualifier 数量多于原文时，多余的记 added 不记 strengthChanged", () => {
    const r = buildFactLock("可能会做", "可能会做，一定会做，肯定能做");
    expect(r.items.some((i) => i.status === "added" && i.kind === "qualifier")).toBe(true);
  });

  it("没有事实项的纯文本不会因空集兜底而报错", () => {
    const r = buildFactLock("短句。", "短句！");
    expect(r.items).toEqual([]);
    expect(r.summary.major + r.summary.minor).toBe(0);
  });
});
