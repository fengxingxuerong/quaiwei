/**
 * CLI 的 .pptx 端到端（v0.9.119，真起进程）：验证 --pptx-inplace 接线与普通批量输入。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import os from "os";
import { runSimple } from "./run-async";
import { buildZip, readZipDirectory, readZipEntry } from "../src/docx-io";
import { readPptxText } from "../src/pptx-inplace";

const CLI = path.resolve(__dirname, "humanize-cli.ts");
const TSX = path.resolve(__dirname, "../node_modules/tsx/dist/cli.mjs");
const ENC = new TextEncoder();
const DEC = new TextDecoder();

function runCli(args: string[]) {
  return runSimple(process.execPath, [TSX, CLI, ...args], { timeoutMs: 120000 });
}

const SAMPLE = "值得注意的是，QuAiWei 在这一环节实现了显著提升，为后续工作夯实了根基。";

async function makePptx(file: string): Promise<void> {
  const slide =
    `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody><a:bodyPr/>` +
    `<a:p><a:r><a:rPr lang="zh-CN" b="1"/><a:t>${SAMPLE}</a:t></a:r></a:p>` +
    `</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
  const buf = await buildZip([
    { name: "ppt/slides/slide1.xml", data: ENC.encode(slide) },
    { name: "ppt/theme/theme1.xml", data: ENC.encode(`<a:theme name="Office"/>`) },
  ]);
  fs.writeFileSync(file, Buffer.from(buf));
}

const toArrayBuffer = (b: Buffer): ArrayBuffer =>
  b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe("CLI 的 .pptx 输入 / --pptx-inplace（真起进程）", () => {
  let tmp = "";
  let inDir = "";
  let outDir = "";

  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-cli-pptx-"));
    inDir = path.join(tmp, "in");
    outDir = path.join(tmp, "out");
    fs.mkdirSync(inDir);
  });

  afterEach(() => {
    void tmp;
  });

  it("入口存在（防静默假绿）", () => {
    expect(fs.existsSync(TSX)).toBe(true);
    expect(fs.existsSync(CLI)).toBe(true);
  });

  it("--pptx-inplace：只改 slide XML，输出合法 pptx 且保留主题条目", async () => {
    await makePptx(path.join(inDir, "deck.pptx"));
    const r = await runCli([inDir, "--out", outDir, "--pptx-inplace", "--intensity", "0.9"]);
    expect(r.code, r.log).toBe(0);
    const dest = path.join(outDir, "deck.humanized.pptx");
    expect(fs.existsSync(dest), r.log).toBe(true);
    const out = fs.readFileSync(dest);
    const text = await readPptxText(toArrayBuffer(out));
    expect(text).toContain("QuAiWei");
    const entries = readZipDirectory(new Uint8Array(out));
    expect(
      DEC.decode(await readZipEntry(new Uint8Array(out), entries.get("ppt/theme/theme1.xml")!)),
    ).toBe(`<a:theme name="Office"/>`);
    const slide = DEC.decode(
      await readZipEntry(new Uint8Array(out), entries.get("ppt/slides/slide1.xml")!),
    );
    expect(slide).toContain("<a:rPr");
  });

  it("--pptx-inplace 只吃 .pptx：收到 txt 报错退出 1", async () => {
    fs.writeFileSync(path.join(inDir, "a.txt"), SAMPLE);
    const r = await runCli([inDir, "--out", outDir, "--pptx-inplace"]);
    expect(r.code).toBe(1);
    expect(r.log).toContain("--pptx-inplace 只吃 .pptx");
  });

  it("--docx-inplace 与 --pptx-inplace 同时给：明确拒绝", async () => {
    await makePptx(path.join(inDir, "deck.pptx"));
    const r = await runCli([inDir, "--out", outDir, "--docx-inplace", "--pptx-inplace"]);
    expect(r.code).toBe(1);
    expect(r.log).toMatch(/不能同时使用/);
  });

  it("不带原地开关：.pptx 作为普通文本输入，默认输出 .txt", async () => {
    await makePptx(path.join(inDir, "deck.pptx"));
    const r = await runCli([inDir, "--out", outDir]);
    expect(r.code, r.log).toBe(0);
    const dest = path.join(outDir, "deck.humanized.txt");
    expect(fs.existsSync(dest), r.log).toBe(true);
    expect(fs.readFileSync(dest, "utf8")).toContain("QuAiWei");
  });
});
