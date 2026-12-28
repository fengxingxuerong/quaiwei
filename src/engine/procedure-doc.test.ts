import { describe, expect, it } from "vitest";
import { isProcedureText } from "./procedure-doc";

const C13 =
  "按照以下步骤完成设备的首次配置：第一步，长按机身右侧的电源键 3 秒，直至指示灯呈蓝色常亮状态。第二步，打开手机端的「智联」App，点击首页右下角的【添加设备】按钮，允许应用获取蓝牙权限。第三步，在可用设备列表中选择「X200-XXXXX」，输入家庭 Wi-Fi 密码后点击【确定】。第四步，等待约 20 秒，界面提示绑定成功即可开始使用。";

describe("isProcedureText", () => {
  it("识别 C13 设备配置稿", () => {
    expect(isProcedureText(C13)).toBe(true);
  });

  it("识别标题 + 两个操作动词的安装说明", () => {
    expect(isProcedureText("安装步骤：下载安装包，双击运行。")).toBe(true);
  });

  it("不把议论文里的“第一步”误判成操作说明", () => {
    expect(isProcedureText("第一步是理解用户需求，第二步才是设计方案，最后再讨论实现。")).toBe(
      false,
    );
  });

  it("只有“使用说明”标题、没有操作动作时不算", () => {
    expect(isProcedureText("这款设备的使用说明写得很清楚。")).toBe(false);
  });

  it("空文本不算", () => {
    expect(isProcedureText("")).toBe(false);
  });
});
