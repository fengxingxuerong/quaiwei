/**
 * 第三十二轮：第三套独立语料 HE3 暴露缺陷的回归锁。
 * 覆盖：绝绝子空壳、阈值边缘切句膨胀、学术/演讲术语误换、PRD 冒号与渠道介词、结构文档保边界。
 */
import { describe, it, expect } from "vitest";
import { humanize } from "./humanize.ts";
import { relaxColon } from "./shuffle/primitives.ts";

const OPTS = { intensity: 0.8, seed: 1, style: "plain" as const };

describe("第三十二轮 HE3 回归：语气词与搭配", () => {
  it("「真的绝绝子」改成「真不错」，不留空壳「真的！」", () => {
    for (const s of [
      "家人们谁懂啊！周末去了一趟巢湖边露营，这套装备真的绝绝子！帐篷 399 元，折叠椅 89 元一把，卡式炉 129 元，两个人拎着就能走。强烈建议收藏这份清单，避坑指南放评论区了，姐妹们赶紧冲，晚了真没货！",
      "家人们谁懂啊！这款保温杯我真的要吹爆！316 不锈钢内胆，480ml 容量，早上倒的热水下午还烫嘴。现在下单 79 元，还送杯刷和杯套，这个价格真的绝绝子。姐妹们别犹豫了，闭眼入就完事了！",
    ]) {
      const out = humanize(s, OPTS);
      expect(out).not.toContain("绝绝子");
      expect(out).not.toContain("真的！");
      expect(out).not.toContain("真的。");
      expect(out).toContain("真不错");
    }
  });
});

describe("第三十二轮 HE3 回归：短中篇分数边缘自动保边界", () => {
  it("「先说结论…」4 句不被切 7 句，预算有限的话后保留逗号", () => {
    const s =
      "先说结论：预算有限的话，先买变频空调，别急着上中央空调。变频空调在长时间开启时更省电，按每天开 8 小时算，一个月电费大概能省 60 到 90 元。中央空调的优势是美观和全屋温控，但安装成本高，120 平的房子通常要 4 万元以上。总的来说，选哪种还是看你的预算和使用习惯。";
    const out = humanize(s, OPTS);
    expect((out.match(/[。！？]/g) ?? []).length).toBe(4);
    expect(out).toContain("先说结论：预算有限的话，先买变频空调");
    expect(out).not.toContain("预算有限的话。");
    expect(out).not.toContain("总的来说");
  });

  it("数码测评 4 句不被切 7 句，重量/续航不拆开", () => {
    const s =
      "总的来说，这款 14 英寸轻薄本在同价位里很有竞争力。机身重 1.38kg，连续办公续航 9 小时 20 分钟，屏幕亮度 400 尼特，日常使用完全够用。优点是接口齐全，有两个 USB-C 和一个 HDMI；缺点是风扇高负载时噪音偏大，键盘手感一般。目前售价 5499 元，适合经常出差的学生和上班族。";
    const out = humanize(s, OPTS);
    expect((out.match(/[。！？]/g) ?? []).length).toBe(4);
    expect(out).toContain("机身重 1.38kg，连续办公续航 9 小时 20 分钟");
    expect(out).not.toContain("1.38kg。连续");
    expect(out).not.toContain("总的来说");
  });

  it("含围栏代码的教程（aiScore 16）也自动保边界，代码原样", () => {
    const s =
      '先安装依赖，然后运行脚本导出 CSV：\n\n```bash\npip install pandas==2.2.2\npython export_orders.py --date 2026-12-20 --out orders.csv\n```\n\n脚本会把结果写到 `orders.csv`，如果提示编码错误，在读取文件时加上 `encoding="utf-8-sig"` 即可。';
    const out = humanize(s, OPTS);
    expect((out.match(/[。！？]/g) ?? []).length).toBe(1);
    expect(out).toContain("写到 `orders.csv`，如果提示编码错误");
    expect(out).toContain("pip install pandas==2.2.2");
  });
});

describe("第三十二轮 HE3 回归：术语、频道介词与标签冒号", () => {
  it("学术摘要「融合注意力机制」不被换成「交融注意力」", () => {
    const s =
      "针对低光照条件下的图像去噪问题，本文提出一种融合注意力机制与多尺度残差学习的轻量级网络。在 SIDD 和 DND 数据集上，PSNR 达到 39.42dB。";
    const out = humanize(s, OPTS);
    expect(out).toContain("融合注意力机制");
    expect(out).not.toContain("交融注意力");
  });

  it("「客户价值」不被降格成「客户用处」", () => {
    const s =
      "过去一年，我们围绕客户价值持续深耕，全面推进组织升级与业务创新，交出了一份令人振奋的答卷。全年营收同比增长 23.5%。";
    const out = humanize(s, OPTS);
    expect(out).toContain("客户价值");
    expect(out).not.toContain("客户用处");
  });

  it("「活动复盘：」是名词标题，不改「捋一遍」；段首标签「背景：」不被改逗号", () => {
    const s =
      "双十二活动复盘：\n\n| 渠道 | 曝光 |\n|---|---|\n| 短信 | 48,200 |\n\n整体下单转化率比平时提高 1.2 个百分点。";
    const out = humanize(s, OPTS);
    expect(out).toContain("双十二活动复盘：");
    expect(out).not.toContain("双十二活动捋一遍");
    expect(relaxColon("背景：近 30 天内，过期率为 18.6%。", () => 0, 1)).toContain("背景：近");
  });

  it("「通过站内信提醒」降级为「用」而不是「靠」", () => {
    const s = "在到期前 3 天通过站内信提醒一次，文案包含券面额和截止日期，点击后直达可用商品列表。";
    const out = humanize(s, OPTS);
    expect(out).not.toContain("靠站内信");
    expect(out).toMatch(/通过站内信|用站内信/);
  });
});
