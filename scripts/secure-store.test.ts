import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createSecureStore } = require("../electron-app/secure-store.cjs") as {
  createSecureStore: (options: {
    filePath: string;
    safeStorage: {
      isEncryptionAvailable: () => boolean;
      encryptString: (value: string) => Buffer;
      decryptString: (value: Buffer) => string;
    };
    fsModule?: typeof fs;
  }) => {
    get: (key: string) => Promise<string | null>;
    set: (key: string, value: string) => Promise<boolean>;
  };
};

const tempDirs: string[] = [];
const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(`enc:${value}`),
  decryptString: (value: Buffer) => value.toString("utf8").slice(4),
};

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quaiwei-secure-store-"));
  tempDirs.push(dir);
  const filePath = path.join(dir, "secure-config.json");
  return { filePath, store: createSecureStore({ filePath, safeStorage }) };
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("Electron safeStorage 持久化", () => {
  it("并发保存不同 Key 时，两次写入都不能互相覆盖", async () => {
    const { filePath, store } = fixture();
    await expect(
      Promise.all([store.set("apiKey", "main-key"), store.set("apiKeys", "pool-key")]),
    ).resolves.toEqual([true, true]);

    const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
    expect(Object.keys(raw).sort()).toEqual(["apiKey", "apiKeys"]);
    await expect(store.get("apiKey")).resolves.toBe("main-key");
    await expect(store.get("apiKeys")).resolves.toBe("pool-key");
  });

  it("写盘失败时返回 false，且后续任务仍能继续落盘", async () => {
    const { filePath, store } = fixture();
    const realWriteFile = fs.promises.writeFile.bind(fs.promises);
    let failNext = true;
    const fsModule = {
      ...fs,
      promises: {
        ...fs.promises,
        writeFile: async (...args: Parameters<typeof fs.promises.writeFile>) => {
          if (failNext) {
            failNext = false;
            throw new Error("disk full");
          }
          return realWriteFile(...args);
        },
      },
    } as typeof fs;
    const failingStore = createSecureStore({ filePath, safeStorage, fsModule });

    await expect(failingStore.set("apiKey", "lost-key")).resolves.toBe(false);
    expect(fs.existsSync(filePath)).toBe(false);
    await expect(failingStore.set("apiKey", "kept-key")).resolves.toBe(true);
    await expect(failingStore.get("apiKey")).resolves.toBe("kept-key");
    await expect(store.get("apiKey")).resolves.toBe("kept-key");
  });

  it("替换文件失败时保留旧配置，不返回假成功", async () => {
    const { filePath, store } = fixture();
    await store.set("apiKey", "old-key");
    const before = fs.readFileSync(filePath, "utf8");
    const fsModule = {
      ...fs,
      promises: {
        ...fs.promises,
        rename: async () => {
          throw new Error("replace denied");
        },
      },
    } as typeof fs;
    const failingStore = createSecureStore({ filePath, safeStorage, fsModule });

    await expect(failingStore.set("apiKey", "new-key")).resolves.toBe(false);
    expect(fs.readFileSync(filePath, "utf8")).toBe(before);
    await expect(store.get("apiKey")).resolves.toBe("old-key");
  });

  it("系统加密不可用时不写盘，并明确返回 false", async () => {
    const { filePath } = fixture();
    const store = createSecureStore({
      filePath,
      safeStorage: { ...safeStorage, isEncryptionAvailable: () => false },
    });
    await expect(store.set("apiKey", "key")).resolves.toBe(false);
    await expect(store.get("apiKey")).resolves.toBeNull();
    expect(fs.existsSync(filePath)).toBe(false);
  });

  it("空值删除已保存字段，其他字段保持不变", async () => {
    const { filePath, store } = fixture();
    await store.set("apiKey", "main-key");
    await store.set("apiKeys", "pool-key");
    await expect(store.set("apiKey", "")).resolves.toBe(true);
    await expect(store.get("apiKey")).resolves.toBeNull();
    await expect(store.get("apiKeys")).resolves.toBe("pool-key");
    expect(Object.keys(JSON.parse(fs.readFileSync(filePath, "utf8")))).toEqual(["apiKeys"]);
  });
});
