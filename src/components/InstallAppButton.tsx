/**
 * 「装到手机 / 安装应用」按钮（v0.9.121）。
 *
 * - Android Chrome / 桌面 Chrome 支持 beforeinstallprompt 时：点按钮直接拉起安装确认框。
 * - 手机浏览器没有该事件（iOS Safari、部分国产浏览器）：弹出手动添加到主屏/安装指引。
 * - 已在独立窗口运行（已安装）或桌面 Electron（非 https/localhost）不显示。
 */
import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import { isIosBrowser, isStandaloneDisplay, type BeforeInstallPromptEvent } from "../pwa";

function prefersPhoneLayout(): boolean {
  try {
    return typeof window !== "undefined" && window.matchMedia("(max-width: 760px)").matches;
  } catch {
    return false;
  }
}

export function InstallAppButton() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
      setGuideOpen(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed || isStandaloneDisplay()) return null;
  const ios = isIosBrowser();
  const phone = ios || prefersPhoneLayout();
  // 桌面浏览器没捕获到安装事件时不常驻按钮（部分浏览器不支持 PWA 安装）
  if (!promptEvent && !phone) return null;

  const handleClick = async () => {
    if (promptEvent) {
      const ev = promptEvent;
      setPromptEvent(null);
      try {
        await ev.prompt();
        await ev.userChoice;
      } catch {
        // 用户取消或浏览器拒绝：不打扰，可随时再点
      }
      return;
    }
    setGuideOpen(true);
  };

  const label = phone ? "装到手机" : "安装应用";
  return (
    <>
      <button
        className="gear install-btn"
        onClick={handleClick}
        aria-label={label}
        title="把趣AI味安装到手机主屏或电脑桌面，离线也能打开"
      >
        <Icon name="download" size={18} />
        <span>{label}</span>
      </button>
      {guideOpen && (
        <div className="modal-mask" onClick={() => setGuideOpen(false)}>
          <div
            className="modal install-guide"
            role="dialog"
            aria-modal="true"
            aria-label="安装到手机主屏"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-head">
              <span>把趣AI味装到手机</span>
              <button onClick={() => setGuideOpen(false)} aria-label="关闭安装指引">
                ✕
              </button>
            </div>
            {ios ? (
              <ol className="install-steps">
                <li>用 Safari 打开本页（在微信/QQ 里的话，先点右上角「在浏览器打开」）</li>
                <li>点浏览器底部中间的「分享」按钮</li>
                <li>往下滑，点「添加到主屏幕」，再点右上角「添加」</li>
                <li>回到桌面点「趣AI味」图标：全屏打开，断网也能用本地引擎</li>
              </ol>
            ) : (
              <ol className="install-steps">
                <li>点浏览器右上角或底部的菜单按钮（⋮ / ≡）</li>
                <li>选「安装应用」「添加到主屏幕」或「添加至桌面」</li>
                <li>确认后，从桌面图标打开：全屏显示、离线可用</li>
              </ol>
            )}
            <p className="modal-tip">
              安装包只是把网页外壳放进手机；默认本地去味不联网、不上传稿件。要用 LLM
              时仍需在设置里填自己的 API。
            </p>
            <div className="modal-actions">
              <button className="primary" onClick={() => setGuideOpen(false)}>
                知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
