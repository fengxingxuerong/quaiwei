import { describe, expect, it } from "vitest";
import { staleArtifactNames, validateBuildInfo } from "./release-guard.mjs";

describe("release-guard：发版前新鲜度校验", () => {
  const good = { version: "0.9.98", dirty: false, head: "abc1234" };

  it("版本、dirty、HEAD、产物 package.json 全对才通过", () => {
    expect(
      validateBuildInfo({
        info: good,
        expectedVersion: "0.9.98",
        currentHead: "abc1234",
        payloadVersion: "0.9.98",
      }),
    ).toEqual({ ok: true, errors: [] });
  });

  it("拦住同名同版本但旧提交打的包", () => {
    const r = validateBuildInfo({
      info: { ...good, head: "4b5ba7a" },
      expectedVersion: "0.9.98",
      currentHead: "abc1234",
      payloadVersion: "0.9.98",
    });
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("4b5ba7a");
  });

  it("拦住脏工作区与版本不一致的产物", () => {
    const r = validateBuildInfo({
      info: { ...good, dirty: true, version: "0.9.97" },
      expectedVersion: "0.9.98",
      currentHead: "abc1234",
      payloadVersion: "0.9.97",
    });
    expect(r.ok).toBe(false);
    expect(r.errors.join("\n")).toContain("dirty=true");
    expect(r.errors.join("\n")).toContain("build-info.version=0.9.97");
    expect(r.errors.join("\n")).toContain("产物 package.json=0.9.97");
  });

  it("缺少 build-info.json 时明确报错", () => {
    const r = validateBuildInfo({
      info: null,
      expectedVersion: "0.9.98",
      currentHead: "abc1234",
    });
    expect(r.ok).toBe(false);
    expect(r.errors[0]).toContain("build-info.json");
  });
});

describe("release-guard：旧产物清理", () => {
  it("只列旧版 v* 目录/压缩包，保留当前 zip/sha 与当前 Junction", () => {
    const names = [
      "QuAiWei-win32-x64",
      "QuAiWei-win32-x64-v0.9.97.zip",
      "QuAiWei-win32-x64-v0.9.97.zip.sha256",
      "QuAiWei-win32-x64-v0.9.96",
      "QuAiWei-win32-x64-v0.9.96.zip.sha256",
      "QuAiWei-win32-x64-v0.9.98.zip",
      "QuAiWei-win32-x64-v0.9.98.zip.sha256",
      "notes.txt",
    ];
    expect(staleArtifactNames(names, "QuAiWei-win32-x64-v0.9.98.zip")).toEqual([
      "QuAiWei-win32-x64-v0.9.97.zip",
      "QuAiWei-win32-x64-v0.9.97.zip.sha256",
      "QuAiWei-win32-x64-v0.9.96",
      "QuAiWei-win32-x64-v0.9.96.zip.sha256",
    ]);
  });

  it("没有旧产物时返回空数组", () => {
    expect(
      staleArtifactNames(
        ["QuAiWei-win32-x64", "QuAiWei-win32-x64-v0.9.98.zip"],
        "QuAiWei-win32-x64-v0.9.98.zip",
      ),
    ).toEqual([]);
  });
});
