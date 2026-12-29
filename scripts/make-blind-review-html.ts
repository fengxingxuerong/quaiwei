/**
 * 把人工盲评包（review-pack.md）生成一个离线可填的 HTML 表单。
 *
 * 目的：15 组 × 5 个字段，用 CSV 手填容易漏项；这个页面直接校验、存 localStorage、
 * 一键导出 review-template.csv，方便把包发给评审后回收。
 *
 * 用法：npx tsx scripts/make-blind-review-html.ts
 * 输入：artifacts/human-blind-2026-12-27/review-pack.md
 * 输出：artifacts/human-blind-2026-12-27/review.html
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIR = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(ROOT, "artifacts/human-blind-2026-12-27");
const PACK = path.join(DIR, "review-pack.md");
const OUT = path.join(DIR, "review.html");

interface Group {
  code: string;
  original: string;
  a: string;
  b: string;
}

const md = fs.readFileSync(PACK, "utf8").replace(/\r\n/g, "\n");
const chunks = md.split(/^## (H\d{3})\s*$/m);
const groups: Group[] = [];
for (let i = 1; i < chunks.length; i += 2) {
  const code = chunks[i];
  const block = chunks[i + 1] ?? "";
  const section = (name: string) => {
    const start = block.indexOf(`### ${name}`);
    if (start < 0) return "";
    const rest = block.slice(start + name.length + 4);
    const next = rest.indexOf("\n### ");
    const endMeta = rest.indexOf("\n- 更自然：");
    const ends = [next, endMeta].filter((n) => n >= 0);
    const end = ends.length ? Math.min(...ends) : rest.length;
    return rest.slice(0, end).trim();
  };
  const original = section("原文（参考）");
  const a = section("文本 A");
  const b = section("文本 B");
  if (!original || !a || !b) throw new Error(`${code} 缺原文/A/B`);
  groups.push({ code, original, a, b });
}
if (groups.length !== 15) throw new Error(`期望 15 组，解析到 ${groups.length} 组`);

const payload = JSON.stringify(groups).replace(/</g, "\\u003c");
const html = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>中文改写稿 · 人工盲评</title>
<style>
  :root{--bg:#f6f3ec;--panel:#fffdf8;--ink:#1c2430;--muted:#667085;--line:#ddd5c8;--accent:#1f6f5c;--warn:#b54708;--ok:#087443}
  *{box-sizing:border-box}
  body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans SC",sans-serif}
  header{position:sticky;top:0;z-index:5;background:rgba(246,243,236,.94);backdrop-filter:blur(10px);border-bottom:1px solid var(--line);padding:14px 20px}
  .wrap{max-width:1100px;margin:0 auto;padding:20px}
  h1{font-size:22px;margin:0 0 4px}
  h2{font-size:16px;margin:0}
  .sub{color:var(--muted);font-size:14px}
  .bar{display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-top:10px}
  .progress{flex:1;min-width:160px;height:8px;background:#e7dfd2;border-radius:99px;overflow:hidden}
  .progress i{display:block;height:100%;width:0;background:var(--accent);transition:width .2s}
  button{font:inherit;border:1px solid var(--line);background:var(--panel);color:var(--ink);border-radius:8px;padding:7px 12px;cursor:pointer}
  button.primary{background:var(--accent);border-color:var(--accent);color:#fff}
  button.ghost{background:transparent}
  button:disabled{opacity:.5;cursor:not-allowed}
  .card{background:var(--panel);border:1px solid var(--line);border-radius:14px;padding:18px;margin:16px 0;box-shadow:0 1px 0 rgba(28,36,48,.04)}
  .code{font:600 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.08em;color:var(--muted)}
  .text{white-space:pre-wrap;word-break:break-word;border-left:3px solid var(--line);padding-left:14px;margin:10px 0 16px}
  .orig{background:#fbf8f1;border-left-color:#c8bda9}
  .ab{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  @media(max-width:760px){header{position:static}.ab{grid-template-columns:1fr}.wrap{padding:12px}}
  .ab h3{font-size:14px;margin:0 0 4px;color:var(--muted);font-weight:600}
  .ab .text{border-left-color:#9fc6b9;background:#f7fbf8}
  .fields{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:12px}
  @media(max-width:760px){.fields{grid-template-columns:1fr}}
  details summary{cursor:pointer}
  label{font-size:13px;color:var(--muted);display:block;margin-bottom:2px}
  label select,label textarea{margin-top:2px;cursor:pointer}
  select,input,textarea{font:inherit;width:100%;border:1px solid var(--line);border-radius:8px;background:#fff;padding:7px 8px;color:var(--ink)}
  select:focus-visible,textarea:focus-visible,button:focus-visible,summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
  textarea{min-height:42px;resize:vertical}
  .missing{outline:2px solid var(--warn);outline-offset:1px}
  .foot{color:var(--muted);font-size:13px;margin:24px 0 60px}
  .toast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#1c2430;color:#fff;padding:9px 14px;border-radius:8px;font-size:14px;opacity:0;pointer-events:none;transition:opacity .2s}
  .toast.show{opacity:1}
</style>
<header>
  <div class="wrap" style="padding-top:0;padding-bottom:0">
    <h1>中文去 AI 味 · 人工盲评</h1>
    <div class="sub">同一篇原文的两个改写稿 A/B，顺序已随机。原文只作忠实度参考，不是 A/B 之一。不要猜工具。</div>
    <div class="sub">填完 15 组后点“导出 CSV”；刷新不丢，评分只存在本机浏览器。</div>
    <div class="bar">
      <div class="progress" role="progressbar" aria-label="完成进度" aria-valuemin="0" aria-valuemax="15" aria-valuenow="0"><i id="bar"></i></div>
      <span class="sub" id="count" aria-live="polite">0 / 15 完成</span>
      <button class="ghost" id="reset" type="button">清空</button>
      <button class="primary" id="export" type="button">导出 CSV</button>
    </div>
  </div>
</header>
<main class="wrap" id="app"></main>
<noscript><p class="wrap">这个表单需要 JavaScript；请用浏览器打开，或直接用 review-template.csv 填写。</p></noscript>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script>
const GROUPS = ${payload};
const KEY = "zh-blind-review-2026-12-30";
const store = (() => {
  try { localStorage.setItem("__q", "1"); localStorage.removeItem("__q"); return localStorage; }
  catch { return { getItem: () => null, setItem: () => {}, removeItem: () => {} }; }
})();
const state = (() => {
  try { return JSON.parse(store.getItem(KEY) || "{}") || {}; }
  catch { return {}; }
})();
const required = ["more_natural","more_faithful","added_content","natural_A_1_5","natural_B_1_5"];

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const val = (code, field) => (state[code] && state[code][field]) || "";
const opts = (items, selected) => items.map(v => \`<option value="\${esc(v.value)}"\${selected===v.value?" selected":""}>\${esc(v.label)}</option>\`).join("");

function render() {
  const app = document.getElementById("app");
  app.innerHTML = GROUPS.map(g => {
    const s = state[g.code] || {};
    return \`<section class="card" data-code="\${g.code}">
      <div class="code">\${g.code}</div>
      <details><summary class="sub">看原文（参考）</summary><div class="text orig">\${esc(g.original)}</div></details>
      <div class="ab">
        <div><h3>文本 A</h3><div class="text">\${esc(g.a)}</div></div>
        <div><h3>文本 B</h3><div class="text">\${esc(g.b)}</div></div>
      </div>
      <div class="fields">
        <div><label>更自然 / 更像真人<select data-f="more_natural">\${opts([{value:"",label:"请选择"},{value:"A",label:"A"},{value:"B",label:"B"},{value:"平",label:"平"}], s.more_natural)}</select></label></div>
        <div><label>更忠实原文<select data-f="more_faithful">\${opts([{value:"",label:"请选择"},{value:"A",label:"A"},{value:"B",label:"B"},{value:"平",label:"平"}], s.more_faithful)}</select></label></div>
        <div><label>新增原文没有的事实/观点/建议<select data-f="added_content">\${opts([{value:"",label:"请选择"},{value:"无",label:"无"},{value:"A",label:"A"},{value:"B",label:"B"},{value:"两者",label:"两者"}], s.added_content)}</select></label></div>
        <div><label>A 自然度（1–5）<select data-f="natural_A_1_5">\${opts([{value:"",label:"请选择"},...["1","2","3","4","5"].map(v=>({value:v,label:v}))], s.natural_A_1_5)}</select></label></div>
        <div><label>B 自然度（1–5）<select data-f="natural_B_1_5">\${opts([{value:"",label:"请选择"},...["1","2","3","4","5"].map(v=>({value:v,label:v}))], s.natural_B_1_5)}</select></label></div>
        <div><label>备注（可选）<textarea data-f="notes">\${esc(s.notes || "")}</textarea></label></div>
      </div>
    </section>\`;
  }).join("");
  app.querySelectorAll("[data-f]").forEach(el => {
    el.addEventListener("input", () => {
      const code = el.closest("[data-code]").dataset.code;
      state[code] = state[code] || {};
      state[code][el.dataset.f] = el.value;
      store.setItem(KEY, JSON.stringify(state));
      el.classList.remove("missing");
      updateProgress();
    });
  });
  updateProgress();
}

function complete(code) {
  return required.every(f => state[code] && String(state[code][f] || "").trim());
}
function updateProgress() {
  const n = GROUPS.filter(g => complete(g.code)).length;
  document.getElementById("count").textContent = \`\${n} / \${GROUPS.length} 完成\`;
  document.getElementById("bar").style.width = \`\${(n / GROUPS.length) * 100}%\`;
  const progress = document.querySelector(".progress");
  if (progress) progress.setAttribute("aria-valuenow", String(n));
}
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.classList.add("show");
  setTimeout(() => t.classList.remove("show"), 1800);
}
function csvCell(v) {
  const s = String(v ?? "");
  return /[",\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
document.getElementById("export").addEventListener("click", () => {
  const missing = [];
  for (const g of GROUPS) for (const f of required) {
    if (!state[g.code] || !String(state[g.code][f] || "").trim()) missing.push(g.code + "/" + f);
  }
  document.querySelectorAll(".missing").forEach(el => el.classList.remove("missing"));
  if (missing.length) {
    for (const key of missing) {
      const [code, field] = key.split("/");
      const el = document.querySelector(\`[data-code="\${code}"] [data-f="\${field}"]\`);
      if (el) el.classList.add("missing");
    }
    toast("还有 " + missing.length + " 项没填，已标红");
    return;
  }
  const head = ["blindCode","more_natural","more_faithful","added_content","natural_A_1_5","natural_B_1_5","notes"];
  const rows = GROUPS.map(g => {
    const s = state[g.code] || {};
    return [g.code, s.more_natural, s.more_faithful, s.added_content, s.natural_A_1_5, s.natural_B_1_5, s.notes || ""].map(csvCell).join(",");
  });
  const blob = new Blob(["\\ufeff" + head.join(",") + "\\n" + rows.join("\\n") + "\\n"], {type:"text/csv;charset=utf-8"});
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "review-template.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast("已导出 CSV");
});
document.getElementById("reset").addEventListener("click", () => {
  if (!confirm("清空本机保存的全部评分？")) return;
  store.removeItem(KEY);
  location.reload();
});
render();
</script>
</html>`;

fs.writeFileSync(OUT, html, "utf8");
console.log(
  `✅ ${path.relative(ROOT, OUT)}（${groups.length} 组，${(html.length / 1024).toFixed(1)} KB）`,
);
