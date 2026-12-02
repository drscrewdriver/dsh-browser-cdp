/**
 * 1.22.0 F3 — `switchBrowserMode` behavioural contract, driven against a fake
 * host instead of a real browser.
 *
 * Real-machine verification (headed window actually appearing, browser.json
 * flipping to headless:true) is a manual step and stays in the plan checklist;
 * THIS file pins what the code decides and what it spawns, which is where the
 * regressions live:
 *   - headed  → exactly one `--open` (no relaunch, no `--stop`);
 *   - headless→ one `--stop`, then the override makes every later spawn headless;
 *   - the space's URL is restored when it differs, and NOT navigated when the
 *     same page survived;
 *   - a channel that owns the user's browser answers `skipped`, never spawns;
 *   - already-in-the-requested-shape is a cheap no-op.
 */
import { describe, it, expect, afterEach } from "vitest";

import {
  effectiveLocalHeadless,
  getHeadlessRuntimeOverride,
  resetHeadlessRuntimeOverride,
  switchBrowserMode,
} from "../src/index.ts";
import { SENTINEL } from "../src/util.ts";

const reader = (text: string) => ({ readFrom: () => ({ text, nextOffset: text.length, lossy: false }) });

/**
 * Fake host: records every spawn argv + stdin and answers each call from a
 * CONTEXTUAL responder, not a positional queue. A queue silently misaligns the
 * moment the implementation adds an extra spawn (the `--open`), which would
 * make this test assert the wrong thing on a correct implementation.
 */
function makeHost(respond: (call: { argv: string[]; stdin: string }) => Record<string, unknown> = () => ({ ok: true })) {
  const calls: Array<{ argv: string[]; stdin: string }> = [];
  const ctx: any = {
    logger: { info() {}, warn() {}, error() {} },
    subprocess: {
      spawn: (req: any) => {
        const call = {
          argv: req?.argv ?? [],
          stdin: req?.stdio?.stdin?.data ?? "",
        };
        calls.push(call);
        const text = SENTINEL + JSON.stringify(respond(call));
        return {
          done: Promise.resolve({ exitCode: 0, signal: null }),
          collected: { stdout: reader(text), stderr: reader("") },
        };
      },
    },
  };
  return { ctx, calls };
}

/** Page currently shown by the fake browser; mutated by a `page.goto` call. */
function browserState(url = "") {
  const state = { url };
  const respond = (call: { argv: string[]; stdin: string }) => {
    if (call.argv.includes("--stop")) return { ok: true };
    if (call.argv.includes("--open")) return { ok: true };
    if (call.stdin.includes("page.goto(")) {
      const m = /page\.goto\("((?:[^"\\]|\\.)*)"/.exec(call.stdin);
      if (m) state.url = JSON.parse(`"${m[1]}"`);
      return { ok: true, url: state.url };
    }
    return { ok: true, url: state.url };
  };
  return { state, respond };
}

/** Minimal structural EgoRuntimeConfig — only the fields the switch touches. */
function makeCfg(overrides: Record<string, unknown> = {}): any {
  return {
    egoBin: "ego-browser.mjs",
    egoArgvPrefix: ["node", "ego-browser.mjs"],
    activeSpace: "dsh-agent-test",
    spaceTracker: { current: () => "dsh-agent-test", setCurrentSession() {}, resetToName() {} },
    links: [{ id: "local", label: "local", enabled: true, kind: "cdp", endpoint: "" }],
    activeTargetId: "local",
    cdpMode: "local",
    isolateSpaces: false,
    localHeadless: false,
    headlessMode: "auto",
    autoHeadedOnHuman: true,
    chromePath: "",
    chromeArgs: "",
    browserProxy: "",
    proxyMode: "auto",
    cursorHud: true,
    cursorName: "DeepSeek",
    ...overrides,
  };
}

const isStop = (argv: string[]) => argv.includes("--stop");
const isOpen = (argv: string[]) => argv.includes("--open");

afterEach(() => {
  resetHeadlessRuntimeOverride();
});

describe("switchBrowserMode: headed direction", () => {
  it("opens the window with --open and does not stop the instance", async () => {
    const { state, respond } = browserState("https://example.com/a");
    const { ctx, calls } = makeHost(respond);
    const out = await switchBrowserMode(ctx, makeCfg({ localHeadless: true }), { headed: true });
    expect(state.url).toBe("https://example.com/a");
    expect(out.ok).toBe(true);
    expect(out.changed).toBe(true);
    expect(out.headed).toBe(true);
    expect(calls.some((c) => isOpen(c.argv))).toBe(true);
    expect(calls.some((c) => isStop(c.argv))).toBe(false);
    expect(getHeadlessRuntimeOverride()).toBe(false);
  });

  it("is a cheap no-op when the instance is already headed", async () => {
    const { ctx, calls } = makeHost();
    const out = await switchBrowserMode(ctx, makeCfg({ localHeadless: false }), { headed: true });
    expect(out.ok).toBe(true);
    expect(out.changed).toBe(false);
    expect(out.hint).toContain("already headed");
    expect(calls.length).toBe(0);
  });
});

describe("switchBrowserMode: headless direction", () => {
  it("stops the instance and records the override", async () => {
    const { respond } = browserState("https://example.com/a");
    const { ctx, calls } = makeHost(respond);
    const cfg = makeCfg({ localHeadless: false });
    const out = await switchBrowserMode(ctx, cfg, { headed: false });
    expect(out.ok).toBe(true);
    expect(out.changed).toBe(true);
    expect(calls.some((c) => isStop(c.argv))).toBe(true);
    expect(calls.some((c) => isOpen(c.argv))).toBe(false);
    // The override is the whole mechanism: every later spawn (resolveEgoEnv)
    // must see headless even though the config says headed.
    expect(getHeadlessRuntimeOverride()).toBe(true);
    expect(effectiveLocalHeadless(cfg, "win32", {} as NodeJS.ProcessEnv)).toBe(true);
    expect(out.framesMayLag).toBe(true);
  });

  it("is a cheap no-op when the instance is already headless", async () => {
    const { ctx, calls } = makeHost();
    const out = await switchBrowserMode(ctx, makeCfg({ localHeadless: true }), { headed: false });
    expect(out.changed).toBe(false);
    expect(calls.length).toBe(0);
  });
});

describe("switchBrowserMode: URL restore", () => {
  it("reopens the pre-switch URL when the page did not survive", async () => {
    // The page is GONE after the switch: the first read sees the URL, then the
    // host reports an empty page until something navigates it back.
    let reads = 0;
    const { ctx, calls } = makeHost((call) => {
      if (call.argv.includes("--open") || call.argv.includes("--stop")) return { ok: true };
      if (call.stdin.includes("page.goto(")) return { ok: true, url: "https://example.com/form" };
      reads += 1;
      return { ok: true, url: reads === 1 ? "https://example.com/form" : "" };
    });
    const out = await switchBrowserMode(ctx, makeCfg({ localHeadless: true }), { headed: true });
    expect(out.reopen).toBe(true);
    expect(out.reopenedUrl).toBe("https://example.com/form");
    expect(calls.some((c) => c.stdin.includes('page.goto("https://example.com/form"'))).toBe(true);
  });

  it("does not navigate when the same page is already there", async () => {
    const { respond } = browserState("https://example.com/kept");
    const { ctx, calls } = makeHost(respond);
    const out = await switchBrowserMode(ctx, makeCfg({ localHeadless: true }), { headed: true });
    expect(out.reopen).toBe(true);
    expect(out.reopenedUrl).toBe("https://example.com/kept");
    expect(calls.some((c) => c.stdin.includes("page.goto("))).toBe(false);
  });

  it("never tries to restore a blank page", async () => {
    const { respond } = browserState("about:blank");
    const { ctx, calls } = makeHost(respond);
    const out = await switchBrowserMode(ctx, makeCfg({ localHeadless: true }), { headed: true });
    expect(out.reopen).toBe(false);
    expect(calls.some((c) => c.stdin.includes("page.goto("))).toBe(false);
  });
});

describe("switchBrowserMode: channels we do not launch", () => {
  it("answers skipped (not an error) for a channel that drives someone else's browser", async () => {
    const { ctx, calls } = makeHost();
    const cfg = makeCfg({
      links: [{ id: "tb", label: "tabbit", enabled: true, kind: "tabbit-cli", cliPath: "" }],
      activeTargetId: "tb",
    });
    const out = await switchBrowserMode(ctx, cfg, { headed: true });
    expect(out.ok).toBe(true);
    expect(out.skipped).toBeTruthy();
    expect(out.changed).toBe(false);
    expect(calls.length).toBe(0);
  });
});

describe("switchBrowserMode: reported consequences", () => {
  it("flags that a shared instance changes for other sessions unless spaces are isolated", async () => {
    const shared = await switchBrowserMode(makeHost().ctx, makeCfg({ localHeadless: true, isolateSpaces: false }), { headed: true });
    expect(shared.affectsOtherSessions).toBe(true);
    resetHeadlessRuntimeOverride();
    const isolated = await switchBrowserMode(makeHost().ctx, makeCfg({ localHeadless: true, isolateSpaces: true }), { headed: true });
    expect(isolated.affectsOtherSessions).toBe(false);
  });
});
