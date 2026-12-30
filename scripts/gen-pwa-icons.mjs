/**
 * 生成 PWA 手机端/网页端图标（v0.9.121）。
 * 输入：electron-app/icon.png（青绿圆角方块 + 白色闪电）
 * 输出：public/icons/{icon-192,icon-512,maskable-192,maskable-512,apple-touch-icon}.png
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const src = path.join(root, "electron-app", "icon.png");
const outDir = path.join(root, "public", "icons");
fs.mkdirSync(outDir, { recursive: true });

const make = (size) =>
  sharp(src)
    .resize(size, size, { fit: "contain", background: { r: 10, g: 16, b: 27, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(path.join(outDir, `icon-${size}.png`));

const makeMaskable = (size) => {
  const inner = Math.round(size * 0.78);
  const pad = Math.round((size - inner) / 2);
  return sharp(src)
    .resize(inner, inner, { fit: "contain", background: { r: 10, g: 16, b: 27, alpha: 0 } })
    .extend({
      top: pad,
      bottom: size - inner - pad,
      left: pad,
      right: size - inner - pad,
      background: { r: 10, g: 16, b: 27, alpha: 1 },
    })
    .png({ compressionLevel: 9 })
    .toFile(path.join(outDir, `maskable-${size}.png`));
};

await Promise.all([
  make(192),
  make(512),
  sharp(src)
    .resize(180, 180, { fit: "contain", background: { r: 10, g: 16, b: 27, alpha: 1 } })
    .flatten({ background: { r: 10, g: 16, b: 27 } })
    .png({ compressionLevel: 9 })
    .toFile(path.join(outDir, "apple-touch-icon.png")),
  makeMaskable(192),
  makeMaskable(512),
]);
console.log("PWA icons written to", outDir);
