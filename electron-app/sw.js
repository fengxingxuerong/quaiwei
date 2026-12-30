/**
 * 趣AI味 Web / 手机端 Service Worker（v0.9.121）
 *
 * 目标：手机浏览器把站点「添加到主屏」后，离线也能打开应用外壳并跑本地引擎。
 * 策略：
 *  - 导航请求：network-first；断网回退已缓存的 index.html（新版本在线时总能拿到）。
 *  - 同源静态资源（assets/、图标、pdfjs、wasm 等）：cache-first + 运行时写入缓存。
 *  - 非 GET / 跨域（LLM API、检测器）/ Range 请求一律不拦截，避免缓存 API 响应。
 */
const CACHE = "quaiwei-shell-v1";
const CORE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(CORE))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isCacheableAsset = (url) =>
  url.pathname.includes("/assets/") ||
  url.pathname.includes("/pdfjs/") ||
  /\.(?:js|css|png|jpg|jpeg|svg|webp|ico|woff2?|wasm|json|webmanifest)$/.test(url.pathname);

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.headers.has("range")) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            void caches.open(CACHE).then((cache) => cache.put("./index.html", copy));
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE);
          return (
            (await cache.match(req, { ignoreSearch: true })) ||
            (await cache.match("./index.html")) ||
            (await cache.match("./"))
          );
        }),
    );
    return;
  }

  if (!isCacheableAsset(url)) return;
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === "basic") {
          const copy = res.clone();
          void caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    }),
  );
});
