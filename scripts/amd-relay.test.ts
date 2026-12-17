import { afterEach, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { AMD_ENDPOINT, AMD_MODEL, AMD_PROXY } from "../src/api/providers";

const { handleAmd } = createRequire(import.meta.url)("../electron-app/amd-relay.cjs");
const path = AMD_PROXY + "/chat/completions";
const headers = {
  authorization: "Bearer test-only",
  "content-type": "application/json",
  cookie: "local-cookie",
  origin: "http://localhost",
};
const payload = JSON.stringify({
  model: AMD_MODEL,
  messages: [{ role: "user", content: "一段测试文字" }],
});
async function relay(body = payload, changes: Record<string, unknown> = {}) {
  const req = Object.assign(
    Readable.from([Buffer.from(body)]),
    { method: "POST", url: path, headers },
    changes,
  );
  const res = Object.assign(new EventEmitter(), { writeHead: vi.fn(), end: vi.fn() });
  await handleAmd(req, res, { "Access-Control-Allow-Origin": "*" });
  return { status: res.writeHead.mock.calls[0][0], data: JSON.parse(res.end.mock.calls[0][0]) };
}
afterEach(() => vi.unstubAllGlobals());
it("AMD 仅向指定的聊天接口发送请求，保留返回状态和 JSON", async () => {
  const mock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
    Response.json({ error: { message: "繁忙" } }, { status: 503 }),
  );
  vi.stubGlobal("fetch", mock);
  expect(await relay()).toEqual({ status: 503, data: { error: { message: "繁忙" } } });
  const [url, init] = mock.mock.calls[0];
  expect(url).toEqual(AMD_ENDPOINT + "/chat/completions");
  expect(init.headers).toEqual({
    Authorization: headers.authorization,
    "Content-Type": "application/json",
  });
  expect(init.redirect).toBe("error");
  expect(String(init.body)).toEqual(payload);
});
it("不完整或不支持的请求不触发上游调用", async () => {
  const mock = vi.fn();
  vi.stubGlobal("fetch", mock);
  expect((await relay(payload, { method: "GET" })).status).toBe(405);
  expect((await relay(payload, { url: AMD_PROXY + "/models" })).status).toBe(404);
  expect((await relay(payload, { headers: {} })).status).toBe(401);
  expect(
    (await relay(payload, { headers: { ...headers, "content-type": "text/plain" } })).status,
  ).toBe(415);
  expect(
    (await relay(payload, { headers: { ...headers, "content-length": "5000000" } })).status,
  ).toBe(413);
  expect((await relay("x".repeat(4200000))).status).toBe(413);
  expect((await relay("xx")).status).toBe(400);
  expect((await relay("{}")).status).toBe(400);
  expect(mock).not.toHaveBeenCalled();
});
it("网络失败时不把请求信息带到错误回包中", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw Error("test-only");
    }),
  );
  const result = await relay();
  expect(result.status).toBe(502);
  expect(JSON.stringify(result.data)).not.toContain("test-only");
});
