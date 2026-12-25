import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { attachWithSdk, buildEgoToolArgv, selectEgoArgvPrefix } from "../src/index.ts";
import type { AttachState } from "../src/cdp-targets.ts";

// R1 — the P0 regression guard. The probe and every tool run must build argv
// through this one function; if the `--sdk-path` injection is ever dropped from
// it again, every `ego-cli` + `useSdkPath` call crashes on line 1.
describe("buildEgoToolArgv (R1)", () => {
  it("injects --sdk-path for an ego-cli link that recorded one", () => {
    expect(buildEgoToolArgv(["/usr/local/bin/ego-browser"], { linkKind: "ego-cli", sdkPath: "/plugin/harness.js" }, ""))
      .toEqual(["/usr/local/bin/ego-browser", "nodejs", "--sdk-path", "/plugin/harness.js"]);
  });

  it("does not inject when the link has no sdkPath (vendored runtime or R-1 fallback)", () => {
    expect(buildEgoToolArgv([process.execPath, "/p/ego.mjs"], {}, ""))
      .toEqual([process.execPath, "/p/ego.mjs", "nodejs"]);
    expect(buildEgoToolArgv(["/usr/local/bin/ego-browser"], { linkKind: "ego-cli", sdkPath: "" }, ""))
      .toEqual(["/usr/local/bin/ego-browser", "nodejs"]);
  });

  it("keeps --sdk-path before user runtimeArgs and filters blocklisted control flags", () => {
    expect(buildEgoToolArgv(["/cli"], { linkKind: "ego-cli", sdkPath: "/p/h.js" }, "--status --foo=1 --bar"))
      .toEqual(["/cli", "nodejs", "--sdk-path", "/p/h.js", "--foo=1", "--bar"]);
  });
});

describe("selectEgoArgvPrefix — stored path must beat bundled fallback", () => {
  const stored = "C:\\Users\\me\\ego-browser.exe";
  const bundled = "C:\\bundle\\ego-browser.mjs";

  it("uses a legacy absolute-path label before attach has been probed", () => {
    expect(selectEgoArgvPrefix({ kind: "ego-cli", label: stored, cliPath: "" }, undefined, bundled)).toEqual([stored]);
  });

  it("uses an explicit cliPath directly even when the attach cache is empty", () => {
    expect(selectEgoArgvPrefix({ kind: "ego-cli", label: "My CLI", cliPath: "C:\\tools\\ego.mjs" }, undefined, bundled))
      .toEqual([process.execPath, "C:\\tools\\ego.mjs"]);
    expect(selectEgoArgvPrefix({ kind: "ego-cli", label: "My CLI", cliPath: "/missing/ego-browser" }, { cliPath: "" }, bundled))
      .toEqual(["/missing/ego-browser"]);
  });

  it("uses the probed shape only when it belongs to the same path", () => {
    expect(selectEgoArgvPrefix({ kind: "ego-cli", label: "My CLI", cliPath: "/opt/ego-browser" }, { cliPath: "/opt/ego-browser", cliShape: "node" }, bundled))
      .toEqual([process.execPath, "/opt/ego-browser"]);
    expect(selectEgoArgvPrefix({ kind: "ego-cli", label: "My CLI", cliPath: stored }, { cliPath: "/stale/path", cliShape: "node" }, bundled))
      .toEqual([stored]);
  });

  it("still uses an auto-detected attach path when the row stores no path", () => {
    expect(selectEgoArgvPrefix({ kind: "ego-cli", label: "本机 ego CLI", cliPath: "" }, { cliPath: "/usr/local/bin/ego-browser", cliShape: "direct" }, bundled))
      .toEqual(["/usr/local/bin/ego-browser"]);
  });

  it("reserves the bundled runtime fallback for non-ego / pathless channels", () => {
    expect(selectEgoArgvPrefix(null, undefined, bundled)).toEqual([process.execPath, bundled]);
    expect(selectEgoArgvPrefix({ kind: "cdp", label: "CDP", cliPath: "" }, undefined, bundled)).toEqual([process.execPath, bundled]);
  });
});

describe("attachWithSdk — harness injection before the mount probe resolves", () => {
  const empty: AttachState = {
    status: "idle", mode: "auto", targetId: "", endpoint: "", wsUrl: "", code: "", message: "",
    latencyMs: 0, resolvedAt: 0,
  };

  it("injects the plugin harness for an unprobed ego-cli row with useSdkPath", () => {
    const attach = attachWithSdk({ kind: "ego-cli", useSdkPath: true }, empty, "/plugin/harness.js");
    expect(attach.sdkPath).toBe("/plugin/harness.js");
    expect(buildEgoToolArgv(["C:\\\\stored\\\\ego-browser.exe"], attach, ""))
      .toEqual(["C:\\\\stored\\\\ego-browser.exe", "nodejs", "--sdk-path", "/plugin/harness.js"]);
  });

  it("does not override a settled probe (including a flag rejection with sdkPath='')", () => {
    const rejected: AttachState = { ...empty, status: "ready", resolvedAt: 1, sdkPath: "" };
    expect(attachWithSdk({ kind: "ego-cli", useSdkPath: true }, rejected, "/plugin/harness.js").sdkPath).toBe("");
    const recorded: AttachState = { ...empty, status: "ready", resolvedAt: 1, sdkPath: "/probed/harness.js" };
    expect(attachWithSdk({ kind: "ego-cli", useSdkPath: true }, recorded, "/plugin/harness.js").sdkPath).toBe("/probed/harness.js");
  });

  it("leaves non-ego / non-SDK rows untouched", () => {
    expect(attachWithSdk({ kind: "cdp" }, empty, "/plugin/harness.js").sdkPath).toBeUndefined();
    expect(attachWithSdk({ kind: "ego-cli", useSdkPath: false }, empty, "/plugin/harness.js").sdkPath).toBeUndefined();
  });

  it("wires all three ego tool spawn sites through the pre-probe SDK helper", () => {
    const source = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
    expect(source.match(/buildEgoToolArgv\(cfg\.egoArgvPrefix, sdkAttach,/g)).toHaveLength(3);
    expect(source.match(/const sdkAttach = attachWithSdk\(effective\?\.link, attach, PLUGIN_SDK_PATH\)/g)).toHaveLength(3);
  });
});
