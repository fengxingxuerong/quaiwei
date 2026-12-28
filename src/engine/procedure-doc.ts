/**
 * 操作步骤/流程说明判定（纯函数，供模型路由复用）。
 *
 * 只回答“这篇稿子是不是按步骤执行的操作说明”，不回答体裁（main/narrative/dialogue）。
 * 判据刻意保守：
 * - 出现“第一步，/第二步：”这类步骤标记，且至少有一个操作动词或操作名词；
 * - 或出现“操作步骤/安装指南”等标题，且至少有两个操作动词。
 * 这样既覆盖 C13 设备配置稿，也不会把“第一步是理解用户”这种议论文误判成操作稿。
 */

const STEP_MARKER_RE = /第[一二三四五六七八九十百零\d]+步[，、：:.\s]/;
const MANUAL_HEADER_RE =
  /操作步骤|使用步骤|安装步骤|配置步骤|操作流程|使用说明|操作说明|配置指南|安装指南|步骤说明|教程/;
const ACTION_RE =
  /点击|长按|按住|输入|打开|关闭|选择|确认|设置|连接|重启|安装|下载|勾选|拖动|扫码|插入|拔出|按下|滑动|登录|注册|填写|保存|双击|运行|复制|粘贴|重启/g;
const MANUAL_NOUN_RE = /设备|配置|操作|流程|安装|设置|使用|步骤|按键|界面|App|应用/;

function countActions(text: string): number {
  return text.match(ACTION_RE)?.length ?? 0;
}

export function isProcedureText(text: string): boolean {
  const t = text.trim();
  if (!t) return false;
  if (STEP_MARKER_RE.test(t) && (countActions(t) >= 1 || MANUAL_NOUN_RE.test(t))) {
    return true;
  }
  return MANUAL_HEADER_RE.test(t) && countActions(t) >= 2;
}
