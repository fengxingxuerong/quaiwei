"use strict";

// Vite 和 Electron 共用。只接受项目的非流式聊天请求，调用者无法指定上游或附加转发头。
const endpoint = "https://developer.amd.com.cn/radeon/api/v1/chat/completions";
const maxBytes = 4 * 1024 * 1024;

async function handleAmd(req, res, cors = {}) {
  function send(status, data) {
    if (res.destroyed || res.writableEnded) return;
    res.writeHead(status, { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(data);
  }
  const fail = (status, message) => send(status, JSON.stringify({ error: { message } }));
  if (req.url !== "/amd/v1/chat/completions") return fail(404, "AMD 只支持聊天接口");
  if (req.method !== "POST") return fail(405, "需要 POST 请求");
  const authorization = req.headers.authorization;
  if (!/^Bearer [^\s]+$/i.test(authorization || "")) return fail(401, "请先填写 AMD API Key");
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) return fail(415, "需要 JSON 请求");
  if (Number(req.headers["content-length"]) > maxBytes) return fail(413, "请求体过大");

  const controller = new AbortController();
  const stop = () => controller.abort();
  res.once("close", stop);
  try {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > maxBytes) return fail(413, "请求体过大");
      chunks.push(c);
    }
    const body = Buffer.concat(chunks);
    let payload;
    try {
      payload = JSON.parse(body.toString("utf8"));
    } catch {
      return fail(400, "JSON 格式错误");
    }
    if (!Array.isArray(payload?.messages) || !payload.messages.length || typeof payload.model !== "string" || payload.stream)
      return fail(400, "需要非流式聊天请求");
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      body,
      signal: controller.signal,
      redirect: "error",
    });
    const result = await upstream.text();
    send(upstream.status,result);
  } catch {
    fail(502, "AMD 请求未完成，请检查网络或稍后重试");
  } finally {
    res.off("close",stop);
  }
}

module.exports = { handleAmd };

