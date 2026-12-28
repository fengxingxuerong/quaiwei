#!/usr/bin/env node
/**
 * MCP 冒烟：把打包产物当成一个真客户端用一遍。
 *
 * 和 src/mcp/server.test.ts 的分工：单元测试在内存流上验协议与工具语义，
 * 这个脚本验的是**打包产物**本身——shebang、esbuild 打进来之后还跑不跑、
 * 从 stdin 读一行回一行有没有被别的东西污染 stdout。
 * 改了 build-cli.mjs 或任何引擎入口，都该先跑这个。
 *
 * 用法：npm run smoke:mcp（需要先 npm run build:cli）
 *      验证已发布包时用 QUAIWEI_MCP_BIN 指向装出来的 bin：
 *      QUAIWEI_MCP_BIN=./node_modules/ai-humanizer/dist-cli/quaiwei-mcp.mjs npm run smoke:mcp
 * 退出码：0 全过；1 有断言没通过；2 产物不存在 / 进程起不来
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bundle = process.env.QUAIWEI_MCP_BIN || join(root, "dist-cli", "quaiwei-mcp.mjs");

if (!existsSync(bundle)) {
  console.error(
    `✗ 找不到产物：${bundle}\n  先跑 npm run build:cli，或用 QUAIWEI_MCP_BIN 指到实际文件`,
  );
  process.exit(2);
}

const AI_ISH =
  "在当前快速迭代的行业背景下，团队围绕提质增效开展了系统性的实践。" +
  "值得注意的是，本季度共发布了 3 个版本，修复了 17 个线上问题，进一步赋能了组织协同。" +
  "综上所述，这一系列举措不仅提升了交付效率，更标志着研发体系迈入了新的阶段。";

// 冒烟不测真实 LLM 调用：把 Key 从子进程环境里摘掉，保证 humanize_with_llm 只走「无 Key 报错」路径、不花钱
const childEnv = { ...process.env };
delete childEnv.QUAIWEI_API_KEY;
delete childEnv.QUAIWEI_BASE_URL;
delete childEnv.QUAIWEI_MODEL;
const child = spawn(process.execPath, [bundle], { stdio: ["pipe", "pipe", "pipe"], env: childEnv });

let buffered = "";
const pending = new Map();
const stderr = [];

child.stderr.on("data", (b) => stderr.push(b.toString("utf8")));

child.stdout.on("data", (chunk) => {
  buffered += chunk.toString("utf8");
  let nl;
  while ((nl = buffered.indexOf("\n")) >= 0) {
    const line = buffered.slice(0, nl).trim();
    buffered = buffered.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      console.error(`✗ stdout 上有非 JSON 的东西（会毁掉协议）：${line.slice(0, 120)}`);
      process.exit(1);
    }
    const cb = pending.get(msg.id);
    if (cb) {
      pending.delete(msg.id);
      cb(msg);
    }
  }
});

let seq = 0;
function rpc(method, params) {
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const timer = globalThis.setTimeout(() => reject(new Error(`${method} 超时（10s）`)), 10_000);
    pending.set(id, (msg) => {
      globalThis.clearTimeout(timer);
      resolve(msg);
    });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
}

const results = [];
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "✓" : "✗"} ${name}${detail ? ` · ${detail}` : ""}`);
}

try {
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "smoke-mcp", version: "0" },
  });
  check(
    "initialize",
    init.result?.serverInfo?.name === "quaiwei",
    `协议 ${init.result?.protocolVersion} · 版本 ${init.result?.serverInfo?.version}`,
  );

  child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");

  const list = await rpc("tools/list", {});
  const names = (list.result?.tools ?? []).map((t) => t.name);
  check("tools/list", names.length === 15, names.join(" / "));
  const allOut = (list.result?.tools ?? []).every(
    (t) =>
      t.outputSchema?.type === "object" && Object.keys(t.outputSchema?.properties ?? {}).length > 0,
  );
  check("tools/list 全部带 outputSchema", allOut);

  const hum = await rpc("tools/call", { name: "humanize_text", arguments: { text: AI_ISH } });
  const out = hum.result?.content?.[0]?.text ?? "";
  check(
    "humanize_text 有产出",
    out.length > 0 && out !== AI_ISH,
    `${AI_ISH.length} 字 → ${out.length} 字`,
  );
  check("humanize_text 没吃掉数字", out.includes("17") && out.includes("3"));
  check(
    "humanize_text 前后分",
    typeof hum.result?.structuredContent?.scoreBefore === "number",
    `${hum.result?.structuredContent?.scoreBefore} → ${hum.result?.structuredContent?.scoreAfter}`,
  );

  const det = await rpc("tools/call", { name: "detect_ai", arguments: { text: AI_ISH } });
  check(
    "detect_ai 返回代理分",
    typeof det.result?.structuredContent?.probability === "number",
    `分 ${det.result?.structuredContent?.probability}`,
  );

  const pd = await rpc("tools/call", {
    name: "preflight_diagnosis",
    arguments: { text: AI_ISH },
  });
  check(
    "preflight_diagnosis 只读诊断",
    typeof pd.result?.structuredContent?.score === "number" &&
      Array.isArray(pd.result?.structuredContent?.signals) &&
      !!pd.result?.structuredContent?.action?.label,
    `${pd.result?.structuredContent?.action?.label ?? "无建议"}`,
  );

  const tw = await rpc("tools/call", {
    name: "humanize_text",
    arguments: {
      text: "打开软件，改一下默认设置。",
      variant: "zh-TW",
      forceLowRisk: true,
    },
  });
  const twText = tw.result?.content?.[0]?.text ?? "";
  check(
    "variant=zh-TW 换词生效",
    twText.includes("软体") && twText.includes("预设"),
    twText.slice(0, 40),
  );

  const rep = await rpc("tools/call", { name: "quality_report", arguments: { text: AI_ISH } });
  const report = rep.result?.content?.[0]?.text ?? "";
  check("quality_report 有保真一节", report.includes("## 保真检查"), `${report.length} 字`);

  const paper = "本文在 3 个数据集上做了消融实验，准确率提升 4.2 个百分点~\\cite{wang2024}。";
  const acad = await rpc("tools/call", {
    name: "academic_report",
    arguments: { text: paper, rewritten: "我们在多个数据集上做了实验，效果有明显提升。" },
  });
  const auditText = acad.result?.content?.[0]?.text ?? "";
  check(
    "academic_report 判 NOT READY",
    acad.result?.structuredContent?.verdict === "blocked" && auditText.includes("wang2024"),
    `阻断 ${acad.result?.structuredContent?.blockers?.length ?? 0} 项`,
  );

  // v0.9.84：protect 自定义保护术语——「赋能」在套话词表里，protect 后必须原样保留
  const prot = await rpc("tools/call", {
    name: "humanize_text",
    arguments: { text: AI_ISH, protect: ["赋能"] },
  });
  check(
    "protect 术语保护生效",
    (prot.result?.content?.[0]?.text ?? "").includes("赋能"),
    "赋能 原样保留",
  );

  // v0.9.84：detect_ai 可选外部送检——127.0.0.1:9（discard 端口）立刻拒绝，不依赖外网；
  // 断言「送检失败只记原因，本地分照常返回」，这是这条路径的契约
  const detFail = await rpc("tools/call", {
    name: "detect_ai",
    arguments: { text: AI_ISH, detectorUrl: "http://127.0.0.1:9/" },
  });
  const detSc = detFail.result?.structuredContent ?? {};
  check(
    "detect_ai 外部送检失败只记原因",
    typeof detSc.probability === "number" && !!detSc.detector?.error,
    `本地分 ${detSc.probability}`,
  );

  // v0.9.95：AI 调用面新增 5 个工具（长文体检 / 逐句审阅 / 精简表达 / LLM 通道 / 批量）
  const longText = [
    "一、总体情况",
    "本季度，公司围绕重点任务，坚持高位推动，一是强化顶层设计，持续完善工作机制，二是聚焦关键环节，不断完善制度体系，三是压实工作责任，确保各项部署落地见效。",
    "综上所述，这一系列举措不仅提升了交付效率，更标志着研发体系迈入了新的阶段。",
  ].join("\n\n");
  const lf = await rpc("tools/call", { name: "longform_check", arguments: { text: longText } });
  check(
    "longform_check 离线指标",
    typeof lf.result?.structuredContent?.before?.templateMarkers === "number" &&
      lf.result.structuredContent.before.templateMarkers > 0,
    `模板标记 ${lf.result?.structuredContent?.before?.templateMarkers}`,
  );

  const lw = await rpc("tools/call", { name: "longform_rewrite", arguments: { text: longText } });
  check(
    "longform_rewrite 短稿原样返回",
    lw.result?.structuredContent?.eligible === false &&
      lw.result.structuredContent.text === longText,
    `可见 ${lw.result?.structuredContent?.visibleChars} 字`,
  );

  const rv = await rpc("tools/call", {
    name: "review_sentences",
    arguments: {
      text: "第一句保持不变。团队完成了验收工作。",
      draft: "第一句保持不变。团队完成了全面验收工作。",
    },
  });
  check(
    "review_sentences 逐句对齐",
    rv.result?.structuredContent?.total >= 1 && rv.result?.structuredContent?.changed >= 1,
    `共 ${rv.result?.structuredContent?.total} 组`,
  );

  const ca = await rpc("tools/call", {
    name: "claim_audit",
    arguments: { text: "业内人士普遍认为，这项技术会改变行业。" },
  });
  check(
    "claim_audit 只报声明层问题",
    ca.result?.structuredContent?.issues?.length >= 1 &&
      ca.result?.structuredContent?.issues?.[0]?.protection,
    `问题 ${ca.result?.structuredContent?.issues?.length} 条`,
  );

  const cp = await rpc("tools/call", {
    name: "condense_plain",
    arguments: { text: "我们对仓库进行了检查。" },
  });
  check(
    "condense_plain 规则精简",
    cp.result?.structuredContent?.text === "我们检查了仓库。",
    cp.result?.structuredContent?.text,
  );

  const llmNoKey = await rpc("tools/call", {
    name: "humanize_with_llm",
    arguments: { text: "这是一段测试文本。" },
  });
  check(
    "humanize_with_llm 无 Key 直接报错",
    llmNoKey.result?.isError === true &&
      (llmNoKey.result?.content?.[0]?.text ?? "").includes("QUAIWEI_API_KEY"),
  );

  const bh = await rpc("tools/call", {
    name: "batch_humanize",
    arguments: { texts: [AI_ISH, "打开软件，在设置里登录账号。"] },
  });
  check(
    "batch_humanize 批量 2 篇",
    bh.result?.structuredContent?.count === 2 &&
      bh.result?.structuredContent?.items?.[0]?.text !== AI_ISH,
    `改动 ${bh.result?.structuredContent?.changed} 篇`,
  );
} catch (e) {
  console.error(`✗ ${e.message}`);
  process.exitCode = 1;
} finally {
  child.stdin.end();
  child.kill();
}

if (stderr.length) {
  // stderr 允许有内容（引擎的警告都走这里），但媒体协议不能借道 stdout
  console.log(`\nstderr（不影响协议）：\n${stderr.join("").trim().slice(0, 400)}`);
}

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${failed.length ? "✗" : "✓"} 冒烟 ${results.length - failed.length}/${results.length} 通过`,
);
process.exit(failed.length ? 1 : 0);
