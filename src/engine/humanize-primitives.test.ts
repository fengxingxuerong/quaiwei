/**
 * humanize-primitives.ts 的守卫行为固化
 *
 * 这个模块此前**没有任何测试文件**——这也解释了它为什么一直挂着
 * 5 语句 / 6 分支的覆盖缺口而没人碰：没有测试，就没有人在用例里
 * 路过这些守卫分支。
 *
 * ## 测什么，不测什么
 *
 * 这些函数全是「宁可少切，不产出残句」的否决型守卫。它们的核心价值
 * **不在于放行什么，而在于拒绝什么**，所以断言以 `false` 为主。
 *
 * 尤其注意 `fragmentFrontCanStand("数据显示") === false` 这条：
 * 看起来反直觉（「显示」明明是动词），但守卫拒绝的是**句号化之后**
 * 的产物——「数据显示。」确实是名词残句。源码注释里写明了这条取舍：
 * 「少切只损失一次去味机会，多切则产出病句残句」。
 * 探针实测确认：同族的「数据显示出明显的改善」（7 字）放行，
 * 「数据显示」（4 字）拒绝，门槛正是 `lastSeg.length <= 4`。
 *
 * 另一条同样重要：`CLAUSE_PREDICATE_RE` 是**单字符宽表**，
 * 只认「了着过是将有可会…」这类单字标记，「显示」「表明」「说明」这些
 * **双字谓词不在表里**。这不是疏漏而是刻意的——源码里另一处注释记着：
 * 上一版守卫用宽表收了「能」字，导致「智**能**化的企业」被当成有谓语，
 * 守卫加了却 119/119 一动不动。宽表越宽越挡不住真名词短语。
 */
import { describe, it, expect } from "vitest";
import { fragmentFrontCanStand, findGuardedCutNear, emitStage } from "./humanize-primitives.ts";
import type { StageTrace } from "./humanize-primitives.ts";

describe("fragmentFrontCanStand —— 必须拒绝的（残句防线）", () => {
  it("空串 / 纯空白", () => {
    expect(fragmentFrontCanStand("")).toBe(false);
    expect(fragmentFrontCanStand("   ")).toBe(false);
  });

  it("短名词残片（≤4 字且无谓语标记）", () => {
    expect(fragmentFrontCanStand("数据")).toBe(false);
    expect(fragmentFrontCanStand("工艺")).toBe(false);
  });

  it("「随着」引导的从句必须挂主句", () => {
    // 切成「随着半导体工艺进入3纳米节点。」是悬空状语
    expect(fragmentFrontCanStand("随着技术发展")).toBe(false);
  });

  it("v0.9.59：插入语前缀不能遮住后面的「随着」从句", () => {
    // 实测默认 0.6/plain seed 2/4：原文「值得注意的是，随着人工智能技术的快速发展，
    // 越来越多的企业…」被 rhythm 切成「说起来，随着人工智能技术的快速发展。」。
    // 原守卫只看 front 的 ^随着，插入语「说起来，」把 ^ 遮住了。
    expect(fragmentFrontCanStand("说起来，随着人工智能技术的快速发展")).toBe(false);
    expect(fragmentFrontCanStand("顺带一提，随着人工智能技术的快速发展")).toBe(false);
    // 对照组：插入语后接的是完整主句 → 照常放行
    expect(fragmentFrontCanStand("说起来，越来越多的企业开始应用人工智能")).toBe(true);
  });

  it("状语头 + 状语尾（在下/中/时/后…）", () => {
    expect(fragmentFrontCanStand("在28纳米工艺节点下")).toBe(false);
    expect(fragmentFrontCanStand("在这种情况下")).toBe(false);
  });

  it("复合状语尾（的同时/的时候/的情况下/的基础上）", () => {
    expect(fragmentFrontCanStand("推进改革的同时")).toBe(false);
    expect(fragmentFrontCanStand("他在开会的时候")).toBe(false);
  });

  it("v0.9.40：介词头的**替换后形态**也要拦（用/靠/借/凭借/基于/依托/经过）", () => {
    // 成因：替换在前、守卫在后——「通过合理配置构建与部署流程」先被词表换成
    // 「用合理配置构建与部署流程」，而守卫表原来只认替换前的「通过」，
    // 于是「用…流程。」被句号化（无谓语残句）。技术文档新语料修复前实测 18/60。
    expect(fragmentFrontCanStand("用合理配置构建与部署流程")).toBe(false);
    expect(fragmentFrontCanStand("靠短信通知")).toBe(false);
    // 对照组：末段是完整主谓（含体标记「了」）→ 放行（每否一次 = 白丢一次劈句机会）。
    // ⚠️ 反面教材：「用这种方式处理数据」不能当对照组——它本身就是无谓语介词短语，
    //   拦掉是对的（宽表里没有它的谓词标记，实测确实 false）。
    expect(fragmentFrontCanStand("用这种方式，他处理完了数据")).toBe(true);
  });

  it("长名词短语（「的+名词性中心语」）", () => {
    // 这条是 C 类病句修复的核心，实测 119/120 命中
    expect(fragmentFrontCanStand("采用智能化系统的企业")).toBe(false);
  });

  it("量词/序数开头的同位语短语", () => {
    expect(fragmentFrontCanStand("首先")).toBe(false);
  });

  it("量词同位语短语的**长**形态（须超过 4 字门槛才走得到那条守卫）", () => {
    // ⚠️ 探针纠正过我的误判：QUANTIFIER_HEAD_RE 不是「序数前缀」，
    // 而是「量词 + 中心词」（一颗/几套/某种/这批次…），源码注释里
    // 举的例子是「一颗采用3D堆叠封装的处理器」。
    // 所以「各个业务部门」「第一梯队建设」这些**并不在表内**，实测放行；
    // 守卫刻意收窄——宽表会把正常分句一起否掉（每否一次 = 白丢一次劈句机会）。
    expect(fragmentFrontCanStand("一颗先进制程芯片")).toBe(false);
    expect(fragmentFrontCanStand("几套分布式系统")).toBe(false);
    expect(fragmentFrontCanStand("某种特殊材料")).toBe(false);
    // 同族但带谓语标记 → 放行
    expect(fragmentFrontCanStand("一颗芯片带动了整个产业链")).toBe(true);
  });

  it("时间名词尾巴的**长**形态（须超过 4 字门槛才走得到那条守卫）", () => {
    // 同上：「早期阶段」4 字被上一条拦住了，要覆盖得给更长的输入。
    expect(fragmentFrontCanStand("半导体工艺节点")).toBe(false);
    expect(fragmentFrontCanStand("后摩尔时代初期")).toBe(false);
  });

  it("v0.9.44 裸时间名词守卫本体（长段以「昨日上午」收束 → 拦）", () => {
    // 上方两条样本其实都被更靠后的「时代/阶段/节点」守卫接走了，
    // 判定链里 v0.9.44 新增的这条 if 本身从未被执行过——用真实通稿形态补上，
    // 并配一个「时间词收束但不在词表（凌晨）」的对照组防过度拦截。
    expect(fragmentFrontCanStand("本报讯 昨日上午")).toBe(false);
    expect(fragmentFrontCanStand("据悉事故发生在昨日凌晨")).toBe(true);
  });

  it("`pop() ?? front` 是死分支：split 永不返回空数组", () => {
    // 探针实测四种输入下 pop() 都返回字符串：
    //   "".split(re)      → [""]          pop → ""
    //   "a".split(re)     → ["a"]         pop → "a"
    //   "，".split(re)    → ["",""]       pop → ""
    //   "，，，".split(re) → ["","","",""] pop → ""
    // split 至少产出一个元素，pop 只在空数组时返回 undefined，
    // 所以 `?? front` 那半边永远不会被求值。
    expect("".split(/[，、；：:]/).pop()).toBe("");
    expect("，，，".split(/[，、；：:]/).pop()).toBe("");
    // 而且它连"兜底"作用都没有：空串本来就被上一行 `if (!front) return false` 拦掉了。
    // 这条测试的用途是**说明**：要删可以删，删了行为不变。
    expect(fragmentFrontCanStand("")).toBe(false);
  });

  it("悬空状语 + 时间名词尾巴（在后摩尔时代）", () => {
    expect(fragmentFrontCanStand("在后摩尔时代")).toBe(false);
    expect(fragmentFrontCanStand("旧时代")).toBe(false);
  });

  it("双字谓词在 4 字门槛上被拒（显示/表明/说明）", () => {
    // 这条钉住 CLAUSE_PREDICATE_RE 是**单字符宽表**这一事实。
    // 「数据显示。」句号化后是名词残句，拒绝是对的；
    // 但若哪天有人往宽表里加「显示」二字，这条会先红，
    // 提醒他确认不会连带放行「数据显示的结果」这类真名词短语。
    expect(fragmentFrontCanStand("数据显示")).toBe(false);
    expect(fragmentFrontCanStand("研究表明")).toBe(false);
    // 同族但超过 4 字门槛 → 放行
    expect(fragmentFrontCanStand("显示出明显的改善")).toBe(true);
    expect(fragmentFrontCanStand("数据显示增长")).toBe(true);
  });

  it("v0.9.36：从属连词开头且从句未闭合（「如果…」被句号化是残句）", () => {
    // 实证：营销语料「如果你也在为选台灯发愁，不妨试试这一款」曾被切成
    // 「如果你也在为选台灯发愁。不妨试试这一款」，全种子复现。
    expect(fragmentFrontCanStand("如果你也在为选台灯发愁")).toBe(false);
    expect(fragmentFrontCanStand("虽然天气很冷")).toBe(false);
    expect(fragmentFrontCanStand("只要企业加大研发投入")).toBe(false);
    // 含标点 = 从句已闭合（「如果 A，B」的 front）→ 放行，切出的是完整复合句
    expect(fragmentFrontCanStand("如果你在职场混，就要记住先做人再做事")).toBe(true);
    // 2026-12-20 竞品测试集 conditional_launch：多条件从句的逗号在从句内部
    // （「如果 A，并且 B」仍是条件，主句还没出现）→ 不能当切点。
    expect(fragmentFrontCanStand("如果旧链接验证通过，并且周四前收到编辑确认")).toBe(false);
    expect(fragmentFrontCanStand("只有两组都完成，或者三方都签字")).toBe(false);
    // 主句以「就要/才能/便」起 → 从句已闭合，仍放行（不误伤上面的合法形态）
    expect(fragmentFrontCanStand("如果旧链接验证通过，才能继续切换")).toBe(true);
    // 2026-12-20 竞品测试集 attributed_claim：引述范围跨逗号，切在引述内部会变归因
    expect(fragmentFrontCanStand("一些未具名的专家认为，这一设计可能减少误操作")).toBe(false);
    // 引述已显式闭合（引号/句号）→ 放行，不误伤
    expect(fragmentFrontCanStand("专家认为这一设计可行。后续还要验证")).toBe(true);
    // 「根据…显示」是状语性消息来源，切在主句后不构成归因漂移；不得误拦（12 样本回归）
    expect(fragmentFrontCanStand("根据国家统计局发布的白皮书显示，我国数字经济规模持续增长")).toBe(
      true,
    );
  });

  it("v0.9.36：引述动词收尾（引述内容缺失是残句）", () => {
    // 实证：news 语料「记者从相关部门了解到，我市近期将启动…」曾被切成
    // 「记者从相关部门了解到。我市近期将启动…」，全种子复现。
    expect(fragmentFrontCanStand("记者从相关部门了解到")).toBe(false);
    expect(fragmentFrontCanStand("有关负责人表示")).toBe(false);
    expect(fragmentFrontCanStand("他在会上强调")).toBe(false);
  });

  /**
   * v0.9.88：C 类悬空（碎句化 27 条归因里唯一被判"真语病"的一类）。
   * 三条原文全部来自 `evidence/collateral-collapse-2026-11-12/`，不是构造句。
   */
  it("v0.9.88：致使 + 比较状语双悬空（C 类第 ① 条）", () => {
    expect(fragmentFrontCanStand("这些电路的小尺寸使得与板级集成相比")).toBe(false);
    // 「使得…」后面接完整谓语时照常放行——只拦状语收尾这一种
    expect(fragmentFrontCanStand("这使得成本相比去年下降了三成")).toBe(true);
  });

  it("v0.9.88：给予 + 目的「来」缺后续动词（C 类第 ② 条）", () => {
    expect(fragmentFrontCanStand("则这光子可以给予足够能量来")).toBe(false);
    expect(fragmentFrontCanStand("公司为员工提供了培训机会来")).toBe(false);
    // 「…来」后面紧跟动词的完整句不受影响
    expect(fragmentFrontCanStand("公司提供了培训机会来提高技能")).toBe(true);
  });
});

describe("fragmentFrontCanStand —— 必须放行的（别把守卫写死）", () => {
  it("正常谓语句", () => {
    expect(fragmentFrontCanStand("这个方案很好")).toBe(true);
    expect(fragmentFrontCanStand("数据显示增长")).toBe(true);
  });

  it("带单字谓语标记的 4 字短句（门槛内但有标记）", () => {
    expect(fragmentFrontCanStand("这件事定了")).toBe(true);
    expect(fragmentFrontCanStand("问题解决了")).toBe(true);
  });

  it("超长的正常分句（超过各类门槛）", () => {
    expect(fragmentFrontCanStand("我们已经在多个场景里验证过这个方案的效果")).toBe(true);
  });

  it("带逗号的前半句按最后一段判（不是整串）", () => {
    // lastSeg 取的是最后一个分隔符之后的部分，所以
    // 「方法论升级，数据增长明显」应当按「数据增长明显」判定 → 放行
    expect(fragmentFrontCanStand("方法论升级，数据增长明显")).toBe(true);
    // 而「方法论升级，数据」按「数据」判定 → 拒绝
    expect(fragmentFrontCanStand("方法论升级，数据")).toBe(false);
  });

  it("v0.9.36：引述动词的否定式是自足的「表态」义，不拦", () => {
    // 「我不这么认为。」「他没明确表示。」是完整句（= 没有表态），
    // 由 REPORTING_TAIL_RE 的双 lookbehind 放行（排除「否定词 + 0~2 字 + 尾词」）。
    expect(fragmentFrontCanStand("我不这么认为")).toBe(true);
    expect(fragmentFrontCanStand("他没明确表示")).toBe(true);
  });
});

describe("findGuardedCutNear —— 切点守卫", () => {
  it("空串 → -1", () => {
    expect(findGuardedCutNear("", 0)).toBe(-1);
  });

  it("没有可切标点 → -1", () => {
    expect(findGuardedCutNear("这句话没有逗号所以不该切", 5)).toBe(-1);
  });

  it("括号内的逗号不切", () => {
    // 深度守卫：括号内 depth>0，不作为切点候选
    expect(findGuardedCutNear("（括号内的逗号，不切）后面还有内容", 0)).toBe(-1);
  });

  it("前后半句都能独立成句时正常切", () => {
    const s = "这个方案很好，值得推广使用";
    const k = findGuardedCutNear(s, 5);
    expect(k).toBe(6);
    expect(s.slice(0, k)).toBe("这个方案很好");
    expect(s.slice(k + 1)).toBe("值得推广使用");
  });

  it("后半句不能独立成句时否决该切点", () => {
    // 「增长了」这种无主语残片 → -1
    expect(findGuardedCutNear("数据显示，增长了", 4)).toBe(-1);
  });

  it("插入语 + 随着从句后的逗号不切（v0.9.59 悬空状语回归）", () => {
    const s = "说起来，随着人工智能技术的快速发展，越来越多的企业开始应用";
    expect(findGuardedCutNear(s, 17)).toBe(-1);
  });

  it("preferPos 越近越优先，但可切成性优先于距离", () => {
    // 三个候选切点：位置 3 / 8 / 12
    const s = "甲很好，乙也不错，丙更好";
    // preferPos=3 → 选中最近的 3，前半「甲很好」可独立成句
    expect(findGuardedCutNear(s, 3)).toBe(3);
    // preferPos=10 → 距离上更近的是 8（|10-8|=2）而不是 12（|10-12|=2，同距取靠前），
    // 前半「甲很好，乙也不错」整体可独立成句。
    // ⚠️ 实测切在 **8** 而不是 12：切点 12 的后半「丙更好」虽能成句，
    // 但候选按距离排序后 8 在前，且它同样满足前后可独立成句。
    // 这里钉的是"距离优先 + 可切成性兜底"的组合行为，
    // 不是"每个 preferPos 都切在该点"——后者是错的假设。
    expect(findGuardedCutNear(s, 10)).toBe(8);
  });
});

describe("emitStage —— trace 发射器的零开销守卫", () => {
  const base = { id: "t", name: "步骤", why: "测试", charsBefore: 2 };

  it("未传回调：原样返回，不抛错（全部插入点都是 if(onStage) 短路，这是兜底防线）", () => {
    expect(() => emitStage(undefined, base, 0, "abcd")).not.toThrow();
  });

  it("传了回调：补齐 ms/charsAfter/snippet 后回调一次", () => {
    const got: StageTrace[] = [];
    emitStage((s) => got.push(s), base, 0, "abcd");
    expect(got).toHaveLength(1);
    expect(got[0].charsAfter).toBe(4);
    expect(got[0].snippet).toBe("abcd");
    expect(got[0].sentenceDelta).toBeUndefined();
    expect(typeof got[0].ms).toBe("number");
  });

  it("提供 beforeText 时记录真实的前后句数与净变化", () => {
    const got: StageTrace[] = [];
    emitStage((s) => got.push(s), base, 0, "第一句。第二句。", "只有一句，没有句号");
    expect(got[0].sentencesBefore).toBe(1);
    expect(got[0].sentencesAfter).toBe(2);
    expect(got[0].sentenceDelta).toBe(1);
  });
});
