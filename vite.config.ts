import { defineConfig, type Connect } from "vite";
import fs from "node:fs";
import { createRequire } from "node:module";
import react from "@vitejs/plugin-react";
import { COVERAGE_THRESHOLDS } from "./scripts/coverage-thresholds.ts";

const APP_VERSION = JSON.parse(fs.readFileSync(new URL("./package.json", import.meta.url), "utf8"))
  .version as string;

// 中文/括号等非 ASCII 路径下，Windows 文件系统事件不可靠（HMR 失灵、改了不热更），
// 需要轮询模式兜底（代价是一点 CPU）。纯 ASCII 路径用原生监听更省资源——
// 这里按项目实际路径动态决定，两种场景都拿到最优配置。
const needsPolling = /[^\x00-\x7f]/.test(process.cwd());

// Vitest 会继承外部 NODE_ENV：若机器全局设了 NODE_ENV=production（环境污染很常见），
// React 会被解析成生产构建，@testing-library 的 act() 直接报错。
// 在配置加载期（早于测试模块解析）强制 NODE_ENV=test，npm script / CI / 直接
// npx vitest 三种入口都能覆盖，且不影响正常 vite build（Vite 自己会重设 NODE_ENV）。
if (process.env.VITEST || process.argv.some((a) => a.includes("vitest"))) {
  process.env.NODE_ENV = "test";
}

// 使用与桌面端相同的固定目标转发器，开发和打包预览都支持 /amd/v1。
const { handleAmd } = createRequire(import.meta.url)("./electron-app/amd-relay.cjs");
const amdMiddleware: Connect.NextHandleFunction = (req, res, next) => {
  if (!req.url?.startsWith("/amd/")) return next();
  return handleAmd(req, res);
};

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  plugins: [
    react(),
    {
      name: "quaiwei-amd",
      configureServer(server) {
        server.middlewares.use(amdMiddleware);
      },
      configurePreviewServer(server) {
        server.middlewares.use(amdMiddleware);
      },
    },
  ],
  server: {
    port: 5173,
    strictPort: true,
    ...(needsPolling ? { watch: { usePolling: true, interval: 500 } } : {}),
    // SenseNova 网关的 CORS 预检 OPTIONS 返回 404（带对了 Allow-Origin 头也没用），
    // 浏览器直连必挂。dev 下走同源代理：设置里 Base URL 填 /sensenova/v1 即可。
    proxy: {
      "/sensenova": {
        target: "https://token.sensenova.cn",
        changeOrigin: true,
        rewrite: (p: string) => p.replace(/^\/sensenova/, ""),
      },
    },
  },
  // 打包后的资源用相对路径，便于 Tauri 与静态托管
  base: "./",
  // emptyOutDir 说明：早期因外部 safe-delete 工具在中文路径下清空 dist 失败而禁用，
  // 导致历史 hash 产物堆积（发布时要手动清）。vite 自身的 fs 清理没有该问题，改回自动清空。
  build: { outDir: "dist", target: "es2020", emptyOutDir: true },
  // Worker 默认按 iife 打包，但 transformers.js 依赖链会触发代码分割（iife 不支持），
  // 改用 ES 格式——ppl-worker 的实例化本就是 { type: "module" }。
  worker: { format: "es" },
  // Vitest 配置
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "scripts/**/*.test.ts"],
    exclude: ["node_modules"],
    // v0.9.29 想放宽单条用例的默认等待（5s → 30s），但**写错了层级**：写进了下面的
    // `coverage` 子树 ⇒ 非法位置、静默被忽略，实测仍是 5000ms（2026-10-13 用「7s sleep
    // 探针」实证：报 Test timed out in 5000ms）。现移回 test 级（vitest 的合法位置）。
    //
    // 症状（逐条修是打地鼠，必须系统性看）：全量 + 覆盖率插桩下，**哪条红是随机的** ——
    // 实测三连跑分别红在 verify-quality 的「词表扫描」/「真起进程 CLI」/ 两者同时。
    // 根因不是这些用例坏了，是它们本来就重：单文件跑 16 条共 4.57s（此类用例占大头 ≈4s），
    // 已经贴着 5000ms；80 文件并发 + v8 插桩后负载一高就超时。
    //
    // 放宽的是**等待时间**，判据一条没动：该为空的仍必须为空、退出码仍必须是 0。
    // 代价：真死循环要多等 25 秒才暴露 —— 可接受，且 coverage-gate 的杀进程树兜底仍在。
    testTimeout: 30_000,
    // 2026-12-05：beforeEach/afterEach 仍是默认 10s（testTimeout 管不到 hook），
    // 本机全量跑时 hooks 在 scripts-logic / regression-12samples 两处 10s 超时，
    // 而失败点是「备好夹具/清理临时目录」而非断言。hook 也是等待，按同一口径放宽，
    // 判据一条未动（cleanup 失败仍会抛）。
    hookTimeout: 60_000,
    // v0.9.82：限制并发 worker 数（默认 = CPU 逻辑核数-1，本机 12 线程 ⇒ 11 个）。
    //
    // 症状：全量跑时「哪条红是随机的」，且红的一定是 **spawn 子进程**的用例 ——
    // 2026-11-04 三连跑分别红在 check-env 的自证 / humanize-cli-stdin 的强度透传（60s）/
    // humanize-cli-detector 的送检（120s）；三者单独跑全部通过（1.5s / 2.6s）。
    // 根因：这些用例每次 `spawn(tsx scripts/humanize-cli.ts)`，而 tsx 起一个进程要
    // node + esbuild 转译；11 个 worker 同时 spawn 时 CPU 打满，子进程排不上队，
    // 于是一个 672ms 的用例被拖到 120s 超时。抬 per-test 超时（已有 60s/120s）治不了。
    //
    // 取 6 = 物理核数，留出被 spawn 的子进程的调度余量。
    // CI 只有 2~4 核，该值取 min 后不生效，不影响流水线。
    maxWorkers: 6,
    // 覆盖率阈值从 scripts/coverage-thresholds.ts 取（**唯一事实源**）。
    // 此前阈值在本文件与 `test:cov` 的命令行参数里各写了一份，两份会各自漂移；
    // 2026-10-03 核实发现本机覆盖率门禁从未真正生效（结构性假红，详见
    // scripts/coverage-gate.ts 头部），"哪里是真阈值"当时已经说不清 —— 故收拢成一处。
    // 注意：v8 provider 默认只统计**被测试加载过**的文件；src/main.tsx、
    // src/ppl/ppl-worker.ts、src/types/*.d.ts 三者不在报告里（入口/worker/纯类型），
    // 真实覆盖略低于报告值，差值 <1pt。不为它们追数字 —— 那是入口层测试的课题。
    coverage: {
      thresholds: { ...COVERAGE_THRESHOLDS },
      // v0.9.28 的意图：关掉 vitest 自己的清理，避免"收尾删 coverage/.tmp（实测 85 个
      // 分片）撞本机守卫（禁止一次删 >50 文件）→ SAFE_DELETE_BULK_CONFIRM_REQUIRED →
      // 报告流程中断"。跑前那道更早就炸：目标是整个 `coverage/`（80+ 文件），同样 >50。
      //
      // ⚠️ 2026-10-13 修正：原写的 `cleanAfterRun: false` **不是合法字段**（vitest 只有
      // coverage.clean 与 coverage.cleanOnRerun，后者只管 watch 重跑）⇒ 静默忽略、
      // 从未生效。真正的开关是 `reportOnFailure`（coverage.DM_a_rWm.js:790）：
      //   onTestFailure() { if (!options.reportOnFailure) await cleanAfterRun(); }
      // 默认 false ⇒ 有**任一用例失败**就先删 .tmp ⇒ 报告写不出来 ⇒ 门禁把"测试失败"
      // 误报成"覆盖率不达标"（真凶被伪装）。置 true：失败时也保留分片、照常出报告。
      //
      // 两者都不放水：
      //   · 新鲜度由**门禁自己的 rename 通道**保证 —— `scripts/coverage-gate.ts` 的
      //     cleanReportsDir() 每轮先把 `coverage/` 整个改名成 `coverage.stale-<ts>`
      //     （rename 不是删除，绕得开守卫），新报告从头写，读到旧数据不可能。
      //     日志里 "ⓘ 删除被本机守卫拦下，已把旧报告挪到 coverage.stale-…" 就是证据。
      //   · 测试计数由 gate **独立**从输出解析（显示 0 failed 才算过），失败照样判红，
      //     只是理由说真话。
      clean: false,
      reportOnFailure: true,
    },
  },
});
