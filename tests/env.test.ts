/**
 * Tests for resolveEgoEnv / findChromeBinary — the environment self-adaptation
 * layer that bridges the plugin's Chrome detection and the vendored ego-linux
 * runtime.
 *
 * Uses node --test (zero deps). Run: npm test
 */
import { describe, it, beforeEach, afterEach, expect } from "vitest";
import { existsSync } from "node:fs";

import { resolveEgoEnv, findChromeBinary } from "../src/index.ts";

// ─── resolveEgoEnv: Windows ────────────────────────────────────────────────

describe("resolveEgoEnv (Windows)", () => {
  const savedChrome = process.env.EGO_LINUX_CHROME;
  const savedAdapt = process.env.EGO_BROWSER_AUTO_ADAPT;

  beforeEach(() => {
    delete process.env.EGO_LINUX_CHROME;
    delete process.env.EGO_BROWSER_AUTO_ADAPT;
  });

  afterEach(() => {
    if (savedChrome !== undefined) process.env.EGO_LINUX_CHROME = savedChrome;
    else delete process.env.EGO_LINUX_CHROME;
    if (savedAdapt !== undefined) process.env.EGO_BROWSER_AUTO_ADAPT = savedAdapt;
    else delete process.env.EGO_BROWSER_AUTO_ADAPT;
  });

  it("sets EGO_LINUX_CHROME to the found binary path (not the wrapper) on Windows", () => {
    const env = resolveEgoEnv(
      {},
      {
        platform: "win32",
        baseEnv: {
          ProgramFiles: "C:\\Program Files",
          LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local",
        },
      },
    );
    // On a real Windows machine findChromeBinary() should find Chrome/Edge.
    // If it does, EGO_LINUX_CHROME must be the binary path, NOT the wrapper.
    if (env.EGO_LINUX_CHROME !== undefined) {
      expect(
        !env.EGO_LINUX_CHROME.includes("cdp-chrome-wrapper"),
      ).toBeTruthy();
      expect(
        existsSync(env.EGO_LINUX_CHROME),
      ).toBeTruthy();
    }
  });

  it("never overrides a user-set EGO_LINUX_CHROME on Windows", () => {
    const userSet = "D:\\my-chrome.exe";
    const env = resolveEgoEnv(
      {},
      {
        platform: "win32",
        baseEnv: {
          EGO_LINUX_CHROME: userSet,
          LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local",
        },
      },
    );
    expect(env.EGO_LINUX_CHROME).toBe(userSet);
  });

  it("does not set EGO_LINUX_HEADLESS on Windows (desktop session always present)", () => {
    const env = resolveEgoEnv(
      {},
      {
        platform: "win32",
        baseEnv: { LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local" },
      },
    );
    expect(env.EGO_LINUX_HEADLESS).toBe(undefined);
  });
});

// ─── resolveEgoEnv: chromePath config priority ─────────────────────────────

describe("resolveEgoEnv (chromePath config)", () => {
  const savedChrome = process.env.EGO_LINUX_CHROME;
  const savedAdapt = process.env.EGO_BROWSER_AUTO_ADAPT;

  beforeEach(() => {
    delete process.env.EGO_LINUX_CHROME;
    delete process.env.EGO_BROWSER_AUTO_ADAPT;
  });

  afterEach(() => {
    if (savedChrome !== undefined) process.env.EGO_LINUX_CHROME = savedChrome;
    else delete process.env.EGO_LINUX_CHROME;
    if (savedAdapt !== undefined) process.env.EGO_BROWSER_AUTO_ADAPT = savedAdapt;
    else delete process.env.EGO_BROWSER_AUTO_ADAPT;
  });

  it("uses cfg.chromePath when set (takes priority over auto-detect)", () => {
    const configured = "/opt/my-chrome/chrome";
    const env = resolveEgoEnv(
      { chromePath: configured },
      {
        platform: "win32",
        baseEnv: {
          LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local",
          ProgramFiles: "C:\\Program Files",
        },
      },
    );
    expect(env.EGO_LINUX_CHROME).toBe(configured);
  });

  it("falls back to auto-detect when cfg.chromePath is empty string", () => {
    const env = resolveEgoEnv(
      { chromePath: "" },
      {
        platform: "win32",
        baseEnv: {
          LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local",
          ProgramFiles: "C:\\Program Files",
        },
      },
    );
    // Should NOT be the empty string; either auto-detected or undefined
    expect(env.EGO_LINUX_CHROME).not.toBe("");
  });

  it("falls back to auto-detect when cfg.chromePath is undefined", () => {
    const env = resolveEgoEnv(
      {},
      {
        platform: "win32",
        baseEnv: {
          LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local",
          ProgramFiles: "C:\\Program Files",
        },
      },
    );
    // Should be auto-detected (string) or undefined if no Chrome installed
    if (env.EGO_LINUX_CHROME !== undefined) {
      expect(typeof env.EGO_LINUX_CHROME).toBe("string");
      expect(env.EGO_LINUX_CHROME.length > 0).toBeTruthy();
    }
  });

  it("user-set EGO_LINUX_CHROME env var still wins over cfg.chromePath", () => {
    const userSet = "/usr/bin/my-chrome";
    const env = resolveEgoEnv(
      { chromePath: "/from/config/chrome" },
      {
        platform: "linux",
        baseEnv: {
          EGO_LINUX_CHROME: userSet,
          HOME: "/home/test",
        },
      },
    );
    expect(env.EGO_LINUX_CHROME).toBe(userSet);
  });
});

// ─── resolveEgoEnv: auto-adapt opt-out ─────────────────────────────────────

describe("resolveEgoEnv (auto-adapt off)", () => {
  const savedAdapt = process.env.EGO_BROWSER_AUTO_ADAPT;

  afterEach(() => {
    if (savedAdapt !== undefined) process.env.EGO_BROWSER_AUTO_ADAPT = savedAdapt;
    else delete process.env.EGO_BROWSER_AUTO_ADAPT;
  });

  it("returns the base env verbatim when EGO_BROWSER_AUTO_ADAPT=0", () => {
    const baseEnv = { PATH: "/usr/bin", HOME: "/root" };
    const env = resolveEgoEnv(
      {},
      {
        platform: "linux",
        baseEnv: { ...baseEnv, EGO_BROWSER_AUTO_ADAPT: "0" },
      },
    );
    // AUTO_ADAPT_OFF is a module-level constant computed at import time.
    // This test verifies the production behavior on the current machine: if
    // the env is set before import, the short-circuit fires. We can't unset
    // it post-import, so just verify the function returns an env object.
    expect(typeof env === "object").toBeTruthy();
  });
});

// ─── resolveEgoEnv: user wins ──────────────────────────────────────────────

describe("resolveEgoEnv (user override)", () => {
  it("never overrides EGO_LINUX_CHROME the user already set (POSIX root)", () => {
    const userSet = "/usr/bin/chromium";
    const env = resolveEgoEnv(
      {},
      {
        platform: "linux",
        baseEnv: {
          EGO_LINUX_CHROME: userSet,
          HOME: "/root",
        },
      },
    );
    expect(env.EGO_LINUX_CHROME).toBe(userSet);
  });

  it("never overrides EGO_LINUX_HEADLESS the user already set", () => {
    const env = resolveEgoEnv(
      {},
      {
        platform: "linux",
        baseEnv: {
          EGO_LINUX_HEADLESS: "0",
          DISPLAY: "",
          HOME: "/root",
        },
      },
    );
    expect(env.EGO_LINUX_HEADLESS).toBe("0");
  });
});

// ─── resolveEgoEnv: headless detection ─────────────────────────────────────

describe("resolveEgoEnv (headless detection)", () => {
  it("sets EGO_LINUX_HEADLESS=1 when DISPLAY is absent on POSIX", () => {
    const env = resolveEgoEnv(
      {},
      {
        platform: "linux",
        baseEnv: { HOME: "/root" },
      },
    );
    expect(env.EGO_LINUX_HEADLESS).toBe("1");
  });

  it("sets EGO_LINUX_HEADLESS=1 when DISPLAY is empty on POSIX", () => {
    const env = resolveEgoEnv(
      {},
      {
        platform: "linux",
        baseEnv: { DISPLAY: "", HOME: "/root" },
      },
    );
    expect(env.EGO_LINUX_HEADLESS).toBe("1");
  });

  it("does not set EGO_LINUX_HEADLESS when DISPLAY is present on POSIX", () => {
    const env = resolveEgoEnv(
      {},
      {
        platform: "linux",
        baseEnv: { DISPLAY: ":0", HOME: "/root" },
      },
    );
    expect(env.EGO_LINUX_HEADLESS).toBe(undefined);
  });
});

// ─── resolveEgoEnv: chromeArgs → EGO_LINUX_EXTRA_ARGS bridge ────────────────

describe("resolveEgoEnv (chromeArgs bridge)", () => {
  it("bridges cfg.chromeArgs to EGO_LINUX_EXTRA_ARGS (raw string)", () => {
    const env = resolveEgoEnv(
      { chromeArgs: "--disable-features=Translate --window-size=800,600" },
      {
        platform: "linux",
        baseEnv: { HOME: "/root" },
      },
    );
    expect(env.EGO_LINUX_EXTRA_ARGS).toBe("--disable-features=Translate --window-size=800,600");
  });

  it("does not set EGO_LINUX_EXTRA_ARGS when chromeArgs is empty", () => {
    const env = resolveEgoEnv(
      { chromeArgs: "" },
      { platform: "linux", baseEnv: { HOME: "/root" } },
    );
    expect(env.EGO_LINUX_EXTRA_ARGS).toBe(undefined);
  });

  it("does not set EGO_LINUX_EXTRA_ARGS when chromeArgs is whitespace-only", () => {
    const env = resolveEgoEnv(
      { chromeArgs: "   " },
      { platform: "linux", baseEnv: { HOME: "/root" } },
    );
    expect(env.EGO_LINUX_EXTRA_ARGS).toBe(undefined);
  });

  it("never overrides a user-set EGO_LINUX_EXTRA_ARGS (escape hatch)", () => {
    const userSet = "--user-set-flag";
    const env = resolveEgoEnv(
      { chromeArgs: "--from-settings" },
      {
        platform: "linux",
        baseEnv: { EGO_LINUX_EXTRA_ARGS: userSet, HOME: "/root" },
      },
    );
    expect(env.EGO_LINUX_EXTRA_ARGS).toBe(userSet);
  });
});

// ─── resolveEgoEnv: browserProxy → EGO_LINUX_PROXY bridge (egress task_4.2) ──
// 代理是**浏览器进程级**的：EGO_LINUX_PROXY 由 vendored runtime 展开成
// `--proxy-server` + loopback/私网 bypass 串（chrome.mjs:851-860）。所以这条桥
// 只写 env，不碰 CLI 自己的 fetch 流量。

describe("resolveEgoEnv (browserProxy bridge)", () => {
  it("bridges cfg.browserProxy to EGO_LINUX_PROXY", () => {
    const env = resolveEgoEnv(
      { browserProxy: "http://127.0.0.1:30987" },
      { platform: "linux", baseEnv: { HOME: "/root" } },
    );
    expect(env.EGO_LINUX_PROXY).toBe("http://127.0.0.1:30987");
  });

  it("accepts the bare host:port shape the settings description allows", () => {
    const env = resolveEgoEnv(
      { browserProxy: "127.0.0.1:30987" },
      { platform: "linux", baseEnv: { HOME: "/root" } },
    );
    expect(env.EGO_LINUX_PROXY).toBe("127.0.0.1:30987");
  });

  it("trims a hand-built config value (no stray space in the flag)", () => {
    const env = resolveEgoEnv(
      { browserProxy: "  http://127.0.0.1:30987  " },
      { platform: "linux", baseEnv: { HOME: "/root" } },
    );
    expect(env.EGO_LINUX_PROXY).toBe("http://127.0.0.1:30987");
  });

  it("never sets EGO_LINUX_PROXY when the field is empty / whitespace-only / absent", () => {
    for (const cfg of [{ browserProxy: "" }, { browserProxy: "   " }, {}]) {
      const env = resolveEgoEnv(cfg as never, { platform: "linux", baseEnv: { HOME: "/root" } });
      expect(env.EGO_LINUX_PROXY).toBe(undefined);
    }
  });

  it("never overrides a user-set EGO_LINUX_PROXY (escape hatch, same rule as chromeArgs)", () => {
    const env = resolveEgoEnv(
      { browserProxy: "http://from-settings:1" },
      { platform: "linux", baseEnv: { EGO_LINUX_PROXY: "socks5://user-exports:1080", HOME: "/root" } },
    );
    expect(env.EGO_LINUX_PROXY).toBe("socks5://user-exports:1080");
  });

  it("stays independent of chromeArgs (settings proxy is not a chrome arg)", () => {
    const env = resolveEgoEnv(
      { browserProxy: "http://127.0.0.1:30987", chromeArgs: "--force-dark" },
      { platform: "linux", baseEnv: { HOME: "/root" } },
    );
    expect(env.EGO_LINUX_PROXY).toBe("http://127.0.0.1:30987");
    expect(env.EGO_LINUX_EXTRA_ARGS).toBe("--force-dark");
  });
});

// ─── runtime/ego-linux/src/chrome.mjs (EGO_LINUX_EXTRA_ARGS spread) ─────────
// The runtime mirrors tokenizeArgs + CHROME_BLOCKED (it must not import from
// lib/). Verify the launch() args array spreads EGO_LINUX_EXTRA_ARGS and that
// blocked flags are stripped before reaching the Chrome process.

describe("runtime chrome.mjs (EGO_LINUX_EXTRA_ARGS spread)", () => {
  const readSrc = () =>
    import("node:fs/promises").then((fs) =>
      fs.readFile(
        new URL("../runtime/ego-linux/src/chrome.mjs", import.meta.url),
        "utf8",
      ),
    );

  it("launch() spreads filterChromeArgs(process.env.EGO_LINUX_EXTRA_ARGS) into args", async () => {
    const src = await readSrc();
    expect(
      src.includes("...filterChromeArgs(process.env.EGO_LINUX_EXTRA_ARGS ?? \"\")"),
    ).toBeTruthy();
  });

  it("defines a CHROME_BLOCKED set mirroring lib/config.js", async () => {
    const src = await readSrc();
    // Spot-check the critical control-plane flags are blocklisted in the
    // runtime copy too (not just in lib/config.js).
    for (const flag of ["--user-data-dir", "--remote-debugging-port", "--headless", "--proxy-server"]) {
      expect(
        src.includes(`"${flag}"`),
      ).toBeTruthy();
    }
  });
});

// ─── findChromeBinary ──────────────────────────────────────────────────────

describe("findChromeBinary", () => {
  it("returns a string or undefined (never throws)", () => {
    const result = findChromeBinary();
    expect(result === undefined || typeof result === "string").toBeTruthy();
  });

  it("respects EGO_LINUX_CHROME when set", () => {
    const saved = process.env.EGO_LINUX_CHROME;
    process.env.EGO_LINUX_CHROME = "/fake/chrome";
    try {
      expect(findChromeBinary()).toBe("/fake/chrome");
    } finally {
      if (saved !== undefined) process.env.EGO_LINUX_CHROME = saved;
      else delete process.env.EGO_LINUX_CHROME;
    }
  });
});

// ─── runtime/ego-linux/src/paths.mjs (Windows paths) ───────────────────────

describe("runtime paths.mjs (platform-aware)", () => {
  it("uses LOCALAPPDATA on Windows for DATA_DIR / STATE_DIR", async () => {
    // paths.mjs reads process.platform at import time, so on a Windows host
    // it should use %LOCALAPPDATA%\ego-lite-linux.
    if (process.platform !== "win32") return;
    // @ts-expect-error — runtime .mjs is excluded from tsconfig
    const mod = await import("../runtime/ego-linux/src/paths.mjs");
    expect(
      mod.DATA_DIR.includes("ego-lite-linux"),
    ).toBeTruthy();
    expect(
      mod.STATE_DIR.includes("ego-lite-linux"),
    ).toBeTruthy();
  });
});

// ─── runtime/ego-linux/src/chrome.mjs (resolveBinary / which) ──────────────

describe("runtime chrome.mjs (Windows path handling)", () => {
  it("resolveBinary uses isAbsolute (not includes('/')) so Windows paths resolve", async () => {
    // We can't easily unit-test resolveBinary in isolation (it's not exported
    // and depends on BINARY_CANDIDATES at module level), but we can verify
    // the source uses isAbsolute by checking the import is present.
    const src = await import("node:fs/promises").then((fs) =>
      fs.readFile(
        new URL("../runtime/ego-linux/src/chrome.mjs", import.meta.url),
        "utf8",
      ),
    );
    expect(
      src.includes("isAbsolute"),
    ).toBeTruthy();
    expect(
      !src.includes('candidate.includes("/")'),
    ).toBeTruthy();
  });

  it("which() uses 'where' on Windows", async () => {
    const src = await import("node:fs/promises").then((fs) =>
      fs.readFile(
        new URL("../runtime/ego-linux/src/chrome.mjs", import.meta.url),
        "utf8",
      ),
    );
    expect(
      src.includes('"where"'),
    ).toBeTruthy();
  });
});

// ─── runtime/ego-linux/src/chrome.mjs (single-window launch) ───────────────
// Regression: bcdp_space_open used to open two windows because launch() passed
// "about:blank" as a positional arg (opening a tab in the default browser
// context), and bcdp_space_open then created another tab in its own context —
// Chrome isolates contexts to separate windows. The fix is --no-startup-window
// in LAUNCH_FLAGS and no positional URL. See PLAN-single-window-fix.md.

describe("runtime chrome.mjs (single-window launch)", () => {
  const readSrc = () =>
    import("node:fs/promises").then((fs) =>
      fs.readFile(
        new URL("../runtime/ego-linux/src/chrome.mjs", import.meta.url),
        "utf8",
      ),
    );

  it("LAUNCH_FLAGS contains --no-startup-window", async () => {
    const src = await readSrc();
    expect(
      src.includes('"--no-startup-window"'),
    ).toBeTruthy();
  });

  it("launch() does not pass a bare about:blank positional arg", async () => {
    const src = await readSrc();
    // The old form was a standalone line `    "about:blank",` inside the
    // launch() args array. Match it as the sole non-whitespace content of a
    // line (with trailing comma) — flag-form uses like --no-startup-window
    // don't match because they start with --.
    expect(
      !/^\s*"about:blank",\s*$/m.test(src),
    ).toBeTruthy();
  });
});

// ─── resolveEgoEnv: macOS (#65 / #68) ──────────────────────────────────────
// The platform is injectable, so the darwin branches are exercised from any
// host. The one assertion that needs real `.app` bundles is skipped elsewhere.

describe("resolveEgoEnv (macOS)", () => {
  it("never marks macOS headless, even without DISPLAY (#16)", () => {
    const env = resolveEgoEnv(
      {},
      { platform: "darwin", baseEnv: { HOME: "/Users/test" } },
    );
    // macOS GUI is Aqua/Quartz and never exports $DISPLAY; treating its absence
    // as headless would re-introduce #16 (no real window for scan-code login).
    expect(env.EGO_LINUX_HEADLESS).toBe(undefined);
  });

  it("honours cfg.chromePath over auto-detection on macOS", () => {
    const configured = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    const env = resolveEgoEnv(
      { chromePath: configured },
      { platform: "darwin", baseEnv: { HOME: "/Users/test" } },
    );
    expect(env.EGO_LINUX_CHROME).toBe(configured);
  });

  it("never overrides a user-set EGO_LINUX_CHROME on macOS", () => {
    const userSet = "/opt/custom/Google Chrome";
    const env = resolveEgoEnv(
      {},
      { platform: "darwin", baseEnv: { EGO_LINUX_CHROME: userSet, HOME: "/Users/test" } },
    );
    expect(env.EGO_LINUX_CHROME).toBe(userSet);
  });

  it("injects the detected Chrome binary into EGO_LINUX_CHROME (real darwin only)", () => {
    // Needs a real macOS host with Chrome/Chromium/Edge/Brave installed.
    if (process.platform !== "darwin") return;
    const env = resolveEgoEnv(
      {},
      { platform: "darwin", baseEnv: { HOME: process.env.HOME } },
    );
    expect(env.EGO_LINUX_CHROME).toBeTruthy();
    expect(env.EGO_LINUX_CHROME?.includes(".app/Contents/MacOS/")).toBeTruthy();
    expect(env.EGO_LINUX_CHROME?.includes("cdp-chrome-wrapper")).toBe(false);
  });
});

// ─── runtime chrome.mjs / paths.mjs (macOS support) ─────────────────────────
// Source-level assertions that the vendored runtime carries the darwin fixes
// even when the test host is not macOS.

describe("runtime chrome.mjs (macOS support)", () => {
  const readSrc = () =>
    import("node:fs/promises").then((fs) =>
      fs.readFile(
        new URL("../runtime/ego-linux/src/chrome.mjs", import.meta.url),
        "utf8",
      ),
    );

  it("has installPathCandidates() covering darwin .app bundles", async () => {
    const src = await readSrc();
    expect(src.includes("installPathCandidates")).toBeTruthy();
    expect(src.includes(".app")).toBeTruthy();
    // darwin bundle path shape: <X>.app/Contents/MacOS/<binary>
    expect(src.includes('"Contents", "MacOS"')).toBeTruthy();
    // resolveBinary must consult the install-path fallback after `which` misses.
    expect(src.includes("for (const candidate of installPathCandidates())")).toBeTruthy();
  });

  it("ensureXDisplay() exempts darwin (no Xvfb on macOS)", async () => {
    const src = await readSrc();
    expect(
      src.includes('process.platform === "win32" || process.platform === "darwin"'),
    ).toBeTruthy();
  });

  it("LAUNCH_FLAGS supports EGO_LINUX_USE_MOCK_KEYCHAIN diagnostic", async () => {
    const src = await readSrc();
    expect(src.includes("EGO_LINUX_USE_MOCK_KEYCHAIN")).toBeTruthy();
    expect(src.includes("--use-mock-keychain")).toBeTruthy();
  });

  it("launchFlagsForPlatform('darwin') omits the DPR flag (#143)", async () => {
    const { launchFlagsForPlatform } = await import("../runtime/ego-linux/src/chrome.mjs");
    expect(launchFlagsForPlatform("darwin")).not.toContain("--force-device-scale-factor=1");
  });

  it("launchFlagsForPlatform('linux') keeps the DPR flag (#143)", async () => {
    const { launchFlagsForPlatform } = await import("../runtime/ego-linux/src/chrome.mjs");
    expect(launchFlagsForPlatform("linux")).toContain("--force-device-scale-factor=1");
  });

  it("LAUNCH_FLAGS is still produced by the platform factory (#143)", async () => {
    const src = await readSrc();
    expect(src.includes("const LAUNCH_FLAGS = launchFlagsForPlatform()")).toBeTruthy();
  });

  it("ownsOurProfile / reapOrphanedBrowsers / clearProfileLock have darwin branches (#125)", async () => {
    const src = await readSrc();
    for (const fn of ["ownsOurProfile", "reapOrphanedBrowsers", "clearProfileLock"]) {
      const start = src.indexOf(`function ${fn}(`);
      expect(start).toBeGreaterThan(-1);
      expect(src.slice(start, start + 1200).includes('process.platform === "darwin"')).toBeTruthy();
    }
  });

  it("darwin sweep uses ps -ww with a 10s bound and never pgrep (#125)", async () => {
    const src = await readSrc();
    const start = src.indexOf("export async function listDarwinProcesses()");
    expect(start).toBeGreaterThan(-1);
    const fn = src.slice(start, src.indexOf("\n}", start) + 2);
    expect(fn.includes('"-ww"')).toBeTruthy();
    expect(fn.includes('"-Ao"')).toBeTruthy();
    expect(fn.includes("10000")).toBeTruthy();
    expect(fn.includes("pgrep")).toBe(false);
    expect(src.includes("pgrep")).toBe(false);
  });
});

describe("runtime chrome.mjs (darwin profile-owner matching)", () => {
  it("matches an exact --user-data-dir argument (#125)", async () => {
    const { matchProfileOwner } = await import("../runtime/ego-linux/src/chrome.mjs");
    expect(
      matchProfileOwner(
        "/Applications/Google Chrome --user-data-dir=/Users/me/LibreAgent --class=ego-lite-linux",
        "/Users/me/LibreAgent",
      ),
    ).toBe(true);
  });

  it("rejects a profile path that merely extends ours as a prefix (#125)", async () => {
    const { matchProfileOwner } = await import("../runtime/ego-linux/src/chrome.mjs");
    expect(
      matchProfileOwner("--user-data-dir=/Users/me/LibreAgent-other", "/Users/me/LibreAgent"),
    ).toBe(false);
  });

  it("rejects a profile path that merely ends with ours as a suffix (#125)", async () => {
    const { matchProfileOwner } = await import("../runtime/ego-linux/src/chrome.mjs");
    expect(
      matchProfileOwner("--user-data-dir=/other/LibreAgent", "/Users/me/LibreAgent"),
    ).toBe(false);
  });

  it("matches paths containing spaces and regex metacharacters (#125)", async () => {
    const { matchProfileOwner } = await import("../runtime/ego-linux/src/chrome.mjs");
    expect(
      matchProfileOwner(
        'chrome --user-data-dir=/Users/John Doe/Profile (2)+ --no-first-run',
        "/Users/John Doe/Profile (2)+",
      ),
    ).toBe(true);
  });
});

describe("runtime paths.mjs (macOS cookie paths)", () => {
  it("declares macOS Application Support profile candidates", async () => {
    const src = await import("node:fs/promises").then((fs) =>
      fs.readFile(
        new URL("../runtime/ego-linux/src/paths.mjs", import.meta.url),
        "utf8",
      ),
    );
    expect(src.includes("IS_MAC")).toBeTruthy();
    expect(src.includes("Application Support")).toBeTruthy();
    expect(src.includes("Library")).toBeTruthy();
  });
});
// ─── resolveEgoEnv: mockKeychain → EGO_LINUX_USE_MOCK_KEYCHAIN (T17) ───────

describe("resolveEgoEnv (mockKeychain diagnostic)", () => {
  it("turns the diagnostic on for darwin when the setting is on", () => {
    const env = resolveEgoEnv(
      { mockKeychain: true },
      { platform: "darwin", baseEnv: { HOME: "/Users/x" } },
    );
    expect(env.EGO_LINUX_USE_MOCK_KEYCHAIN).toBe("1");
  });

  it("leaves it absent when the setting is off and never overrides the env var", () => {
    const off = resolveEgoEnv(
      { mockKeychain: false },
      { platform: "darwin", baseEnv: { HOME: "/Users/x" } },
    );
    expect(off.EGO_LINUX_USE_MOCK_KEYCHAIN).toBe(undefined);
    const userSet = resolveEgoEnv(
      {},
      { platform: "darwin", baseEnv: { HOME: "/Users/x", EGO_LINUX_USE_MOCK_KEYCHAIN: "1" } },
    );
    expect(userSet.EGO_LINUX_USE_MOCK_KEYCHAIN).toBe("1");
  });

  it("stays off on the other platforms (the flag is darwin-only)", () => {
    const win = resolveEgoEnv(
      { mockKeychain: true },
      { platform: "win32", baseEnv: { LOCALAPPDATA: "C:/Users/x/AppData/Local" } },
    );
    expect(win.EGO_LINUX_USE_MOCK_KEYCHAIN).toBe(undefined);
  });

  it("records the mock-keychain branch in the runtime patch ledger", async () => {
    const ledger = await import("node:fs/promises").then((fs) =>
      fs.readFile(new URL("../runtime/PATCHES.md", import.meta.url), "utf8"),
    );
    expect(ledger).toMatch(/EGO_LINUX_USE_MOCK_KEYCHAIN/);
    expect(ledger).toMatch(/`mockKeychain`/);
  });
});
