// 趣AI味 · Electron 主进程（仅负责开窗口加载本地 Web 构建，无 Rust）
const { app, BrowserWindow, ipcMain, safeStorage, session } = require("electron");
const http = require("http");
const { handleAmd } = require("./amd-relay.cjs");
const { registerPplIpc } = require("./ppl-engine.cjs");
const { registerPdfExtract } = require("./pdf-extract.cjs");

// 内置 SenseNova 网关代理（常驻 LLM 通道的 CORS 解法，自 C 盘副本 v0.6.1 吸收）。
// 网关 token.sensenova.cn 的 OPTIONS 预检返回 404，浏览器直连必挂；
// 桌面版在本机起一个转发服务，页面里 /sensenova/* 的请求被 webRequest 重定向过来，
// 由 Node 侧转发到网关（Node 发请求没有 CORS 概念）。
const UPSTREAM = "https://token.sensenova.cn";

/** 本机转发服务：/sensenova/* → https://token.sensenova.cn/* */
function startProxy() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cors = {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "authorization, content-type",
        "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
      };
      // 预检直接放行（网关自己的 OPTIONS 是 404，这正是要代理的原因）
      if (req.method === "OPTIONS") {
        res.writeHead(204, cors);
        return res.end();
      }
      if (req.url === "/amd" || req.url.startsWith("/amd/")) return handleAmd(req, res, cors);
      const url = new URL(req.url, "http://127.0.0.1");
      // UI 里baseUrl 填的是同源相对路径 /sensenova/v1（dev 走 vite 代理、桌面版走本机转发），
      // main.js 的 onBeforeRequest 又把 file:///sensenova/* 整体重写到这里，所以本进程收到的
      // pathname 一定带 /sensenova 前缀。而上游网关只认 /v1/*，
      // 直接拼过去会变成 /sensenova/v1/chat/completions → 网关 404 NOT_FOUND(code 5)。
      //⇒ 这里剥掉前缀，只把 /v1/* 之后的部分转发给上游。
      const pathname = url.pathname.replace(/^\/sensenova(?=\/|$)/, "") || "/";
      const target = UPSTREAM + pathname + url.search;
      const chunks = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const headers = { ...req.headers };
        delete headers.host;
        delete headers.origin;
        delete headers.referer;
        delete headers["content-length"];
        const body = Buffer.concat(chunks);
        fetch(target, {
          method: req.method,
          headers,
          body: body.length ? body : undefined,
        })
          .then(async (up) => {
            res.writeHead(up.status, {
              "Content-Type": up.headers.get("content-type") || "application/json",
              ...cors,
            });
            res.end(Buffer.from(await up.arrayBuffer()));
          })
          .catch((e) => {
            res.writeHead(502, { "Content-Type": "application/json", ...cors });
            res.end(JSON.stringify({ error: { message: "代理转发失败: " + String(e) } }));
          });
      });
    });
    // 端口被占就往后找（多开场景）
    let port = 18964;
    const tryListen = () => {
      server.once("error", () => {
        port++;
        if (port > 18974) return resolve(null);
        tryListen();
      });
      server.listen(port, "127.0.0.1", () => {
        PROXY_PORT = port;
        resolve(port);
      });
    };
    tryListen();
  });
}

// 困惑度模型镜像源（设置面板可改）；注册 IPC 前定义，引用稳定对象传给引擎
const pplMirrorRef = { value: null };
const path = require("path");
const fs = require("fs");

/** 本机转发服务最终监听的端口（被占会自动 +1）。渲染层经 preload 查它，
 *  才能把「/sensenova/v1」这种相对路径拼成绝对地址——见 src/api/desktop-proxy.ts。 */
let PROXY_PORT = null;

// 单实例锁：防止双击图标开多个窗口（改用已有实例聚焦）
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  registerSecureStore();
  registerPresetKeys();
  registerProxyPort();
  registerAppInfo();
  registerPdfExtract(ipcMain);
  registerPplIpc(ipcMain, pplMirrorRef);
  createWindowWhenReady();

  app.on("second-instance", () => {
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

function createWindowWhenReady() {
  app.whenReady().then(() => {
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

/* ----------------------------- 安全存储（safeStorage 加密 API Key） ----------------------------- */
// 在桌面版上把 API Key 用系统级加密落盘到 userData/secure-config.json，
// 而非明文 localStorage。Web 版仍用 localStorage（见 store.ts 检测 bridge）。
const { createSecureStore } = require("./secure-store.cjs");
const SECURE_FILE = path.join(app.getPath("userData"), "secure-config.json");
const secureStore = createSecureStore({ filePath: SECURE_FILE, safeStorage });

function registerSecureStore() {
  // 无论系统是否支持加密都必须注册通道：不注册会让渲染层 invoke 报
  // "No handler registered"。加密不可用时由处理器返回兜底值（退回 localStorage）。
  ipcMain.handle("secure-store-get", (_event, key) => secureStore.get(key));
  ipcMain.handle("secure-store-set", (_event, key, value) => secureStore.set(key, value));
}

/* ----------------------------- 预置 Key 池（随本地包分发） ----------------------------- */
// v0.9.46：SenseNova 常驻通道的 Key 池不再硬编码进源码，浏览器环境又没有 fs，
// 于是 SENSENOVA_PRESET.keys 在桌面端恒为空，「填入常驻通道」按钮被置灰。
//
// 解法：主进程读产物根目录下的 preset-keys.txt（每行一个 Key），经 IPC 交给渲染层。
// 该文件 **不入 Git**（.gitignore 已忽略），只在本机/自用包里由人工生成 ⇒
// Key 既不进 bundle、也不进 GitHub Release。
// ⚠️ 发版纪律：公开发 GitHub 的 zip 必须在 **没有** 这个文件的状态下 build + repack。

const PRESET_KEYS_FILE = path.join(__dirname, "preset-keys.txt");

function registerPresetKeys() {
  ipcMain.handle("preset-keys", () => {
    try {
      return fs.readFileSync(PRESET_KEYS_FILE, "utf8").trim();
    } catch {
      return ""; // 公开包形态：没有文件 → 空串 → 按钮照旧置灰
    }
  });
}

/* ----------------------------- 转发服务端口查询 ----------------------------- */
// 渲染层要把「/sensenova/v1」改写成绝对地址，必须先知道端口（被占会自动 +1）。
// 没有这个桥时，desktop-proxy.ts 原样返回相对路径，dev 的 vite proxy 照旧接管。
function registerProxyPort() {
  ipcMain.handle("proxy-port", () => PROXY_PORT);
}

/* ----------------------------- 构建信息（版本 + 提交号） ----------------------------- */
// 顶栏只显示 package.json 的版本号还不够：同一版本可能重打过多次（本项目实测踩过
// 0.9.97 旧 zip 与新源码同名的问题）。把 build-info.json 一起交给渲染层，界面能直接
// 看到当前跑的到底是哪次构建；文件缺失/损坏时只回落版本号，不影响启动。
function registerAppInfo() {
  ipcMain.handle("app-info", () => {
    let head = "";
    let dirty = false;
    let builtAt = "";
    try {
      const b = JSON.parse(fs.readFileSync(path.join(__dirname, "build-info.json"), "utf8"));
      if (typeof b.head === "string") head = b.head;
      dirty = b.dirty !== false;
      if (typeof b.builtAt === "string") builtAt = b.builtAt;
    } catch {
      // Web 开发形态或缺少指纹章：版本号仍可显示
    }
    return { version: app.getVersion(), head, dirty, builtAt };
  });
}

/* ----------------------------- 窗口创建 ----------------------------- */

function createWindow() {
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 860,
    minHeight: 600,
    backgroundColor: "#0f1117",
    title: "趣AI味 · QuAiWei",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.js"),
    },
  });

  // 页面是 file:// 加载的，fetch("/sensenova/...") 会解析成 file:///sensenova/...，
  // 拦截这类请求重定向到本机转发服务
  startProxy().then((port) => {
    if (port) {
      session.defaultSession.webRequest.onBeforeRequest(
        { urls: ["file:///sensenova/*", "file://*/sensenova/*"] },
        (details, callback) => {
          callback({ redirectURL: `http://127.0.0.1:${port}${details.url.replace(/^file:\/\/[^/]*/, "")}` });
        }
      );
    }
  });

  // 加载打包进来的 Web 构建（dist 内容）
  win.loadFile(path.join(__dirname, "index.html"));

  // 导出保存框：给系统对话框一个可读标题（默认是 blob:file:///...），
  // 用户点保存/取消后把真实结果回报渲染层，避免对话框还没确认就显示「已导出」。
  const sendDownloadDone = (state, filename) => {
    if (!win.isDestroyed()) win.webContents.send("download-done", { state, filename });
  };
  session.defaultSession.on("will-download", (_event, item) => {
    const filename = item.getFilename();
    const ext = (filename.split(".").pop() || "").toLowerCase();
    const filters =
      ext === "docx"
        ? [{ name: "Word 文档", extensions: ["docx"] }]
        : ext === "zip"
          ? [{ name: "ZIP 压缩包", extensions: ["zip"] }]
          : [{ name: "文本文件", extensions: ["txt"] }];
    try {
      item.setSaveDialogOptions({
        title: "保存导出的文件",
        defaultPath: filename,
        filters,
      });
    } catch {
      /* 旧版 Electron 不支持 setSaveDialogOptions 时沿用默认保存框 */
    }
    item.once("done", (_e, state) => {
      // 用户在保存框重命名后，done 事件回报的应是实际落盘文件名，而不是默认名
      let savedName = filename;
      if (state === "completed") {
        try {
          const savePath = item.getSavePath();
          if (savePath) savedName = path.basename(savePath);
        } catch {
          /* 取不到真实路径时回退默认文件名 */
        }
      }
      sendDownloadDone(state, savedName);
    });
  });

  // 隐藏默认菜单，更像原生产品
  win.setMenuBarVisibility(false);

  // 安全：外部链接一律在系统浏览器打开，绝不在应用窗口内导航
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      require("electron").shell.openExternal(url);
    }
    return { action: "deny" };
  });

  // 安全：拦截窗口内任何页内导航
  win.webContents.on("will-navigate", (event, url) => {
    const current = win.webContents.getURL();
    if (url !== current) event.preventDefault();
  });
}
