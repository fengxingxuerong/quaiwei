const fs = require("node:fs");
const path = require("node:path");

function createSecureStore({ filePath, safeStorage, fsModule = fs }) {
  let writeChain = Promise.resolve();
  let tempSequence = 0;

  const read = () => {
    try {
      return JSON.parse(fsModule.readFileSync(filePath, "utf8"));
    } catch {
      return {};
    }
  };

  const enqueue = (mutate) => {
    const operation = writeChain.then(async () => {
      const data = read();
      mutate(data);
      const tempPath = `${filePath}.${process.pid}.${++tempSequence}.tmp`;
      try {
        await fsModule.promises.mkdir(path.dirname(filePath), { recursive: true });
        await fsModule.promises.writeFile(tempPath, JSON.stringify(data), {
          encoding: "utf8",
          mode: 0o600,
        });
        await fsModule.promises.rename(tempPath, filePath);
      } finally {
        await fsModule.promises.rm(tempPath, { force: true }).catch(() => {});
      }
    });
    writeChain = operation.catch(() => {});
    return operation;
  };

  return {
    async get(key) {
      if (!safeStorage.isEncryptionAvailable()) return null;
      const encrypted = read()[key];
      if (!encrypted) return null;
      try {
        return safeStorage.decryptString(Buffer.from(encrypted, "base64"));
      } catch {
        return null;
      }
    },

    async set(key, value) {
      if (!safeStorage.isEncryptionAvailable()) return false;
      try {
        await enqueue((data) => {
          if (!value) delete data[key];
          else data[key] = safeStorage.encryptString(String(value)).toString("base64");
        });
        return true;
      } catch {
        return false;
      }
    },
  };
}

module.exports = { createSecureStore };
