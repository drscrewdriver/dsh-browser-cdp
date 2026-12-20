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
import { readFileSync } from "node:fs";
import type { SpawnReq } from "./_mount-harness.ts";
import type { EgoContext } from "../src/types.ts";

import {
  effectiveLocalHeadless,
  getHeadlessRuntimeOverride,
  getWindowFormRuntimeOverride,
  resetHeadlessRuntimeOverride,
  resolveSwitchRequest,
  switchBrowserMode,
  windowFormOf,
} from "../src/index.ts";
import { SENTINEL } from "../src/util.ts";

// The headed/headless transition assertions below encode a DESKTOP host: both
// `switchBrowserMode`'s early `if (headed && isHeadlessDetected())` guard and its
// `effectiveLocalHeadless(cfg)` baseline read the AMBIENT platform/env —
// isHeadlessDetected() is not injected. On a display-less CI runner (linux without
// DISPLAY) every "switch to headed" path short-circuits with `no DISPLAY`, and a
// "switch to headless" that is already auto-headless becomes a no-op, so those
// desktop-specific contracts are simply not exercisable there. They still run on
// win32/darwin and any linux session that has a display.
const HAS_DISPLAY =
  process.platform === "win32" ||
  process.platform === "darwin" ||
  (process.env.DISPLAY !== undefined && process.env.DISPLAY !== "");

const reader = (text: string) => ({ readFrom: () => ({ text, nextOffset: text.length, lossy: false }) });

/**
 * Fake host: records every spawn argv + stdin and answers each call from a
 * CONTEXTUAL responder, not a positional queue. A queue silently misaligns the
 * moment the implementation adds an extra spawn (the `--open`), which would
 * make this test assert the wrong thing on a correct implementation.
 */
function makeHost(respond: (call: { argv: string[]; stdin: string }) => Record<string, unknown> = () => ({ ok: true })) {
  const calls: Array<{ argv: string[]; stdin: string }> = [];
  const ctx = {
    logger: { info() {}, warn() {}, error() {} },
    subprocess: {
      spawn: (req: SpawnReq) => {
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
  } as unknown as EgoContext;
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
function makeCfg(overrides: Record<string, unknown> = {}) {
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
  } as unknown as Parameters<typeof switchBrowserMode>[1];
}

const isStop = (argv: string[]) => argv.includes("--stop");
const isOpen = (argv: string[]) => argv.includes("--open");

afterEach(() => {
  resetHeadlessRuntimeOverride();
});

describe.skipIf(!HAS_DISPLAY)("switchBrowserMode: headed direction", () => {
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

describe.skipIf(!HAS_DISPLAY)("switchBrowserMode: headless direction", () => {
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

describe.skipIf(!HAS_DISPLAY)("switchBrowserMode: URL restore", () => {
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

describe("switchBrowserMode: three-value form (T10)", () => {
  it("folds headed into a form, and lets form win with an overrode receipt", () => {
    expect(resolveSwitchRequest({ headed: true })).toEqual({ form: "headed" });
    expect(resolveSwitchRequest({ headed: false })).toEqual({ form: "headless" });
    expect(resolveSwitchRequest({ form: "headless-shell" })).toEqual({ form: "headless-shell" });
    // Agreement is not an override: the caller asked for the same shape twice.
    expect(resolveSwitchRequest({ form: "headless", headed: false })).toEqual({ form: "headless" });
    expect(resolveSwitchRequest({ form: "headed", headed: false })).toEqual({ form: "headed", overrode: "headed" });
    expect(resolveSwitchRequest({ form: "headless", headed: true })).toEqual({ form: "headless", overrode: "headed" });
  });

  it("refuses to guess: no shape at all, or an unrecognised form, yields null", () => {
    expect(resolveSwitchRequest({}).form).toBeNull();
    expect(resolveSwitchRequest({ form: "sideways" }).form).toBeNull();
    expect(resolveSwitchRequest({ form: "headless-ish" }).form).toBeNull();
  });

  it("carries form + overrode on the real result (channel we do not launch, so nothing spawns)", async () => {
    const { ctx, calls } = makeHost();
    const cfg = makeCfg({
      links: [{ id: "tb", label: "tabbit", enabled: true, kind: "tabbit-cli", cliPath: "" }],
      activeTargetId: "tb",
    });
    const out = await switchBrowserMode(ctx, cfg, { headed: false, form: "headed" });
    expect(out.form).toBe("headed");
    expect(out.headed).toBe(true);
    expect(out.overrode).toBe("headed");
    expect(out.skipped).toBeTruthy();
    expect(calls.length).toBe(0);
  });

  it("switches to the headless-shell kernel and remembers the form beside the boolean", async () => {
    const { ctx, calls } = makeHost();
    const out = await switchBrowserMode(ctx, makeCfg({ localHeadless: false }), { form: "headless-shell" });
    expect(out.ok).toBe(true);
    expect(out.form).toBe("headless-shell");
    expect(out.changed).toBe(true);
    expect(calls.some((c) => isStop(c.argv))).toBe(true);
    expect(calls.some((c) => isOpen(c.argv))).toBe(false);
    expect(getHeadlessRuntimeOverride()).toBe(true);
    expect(getWindowFormRuntimeOverride()).toBe("headless-shell");
    expect(windowFormOf(makeCfg({ localHeadless: false }))).toBe("headless-shell");
  });

  // Desktop-only: on a display-less host effectiveLocalHeadless() is always
  // true, so the "start headed, switch to headless" premise cannot exist.
  it.skipIf(!HAS_DISPLAY)("headless → headless-shell is a binary change, never an \"already\" no-op", async () => {
    const { ctx } = makeHost();
    const first = await switchBrowserMode(ctx, makeCfg({ localHeadless: false }), { headed: false });
    expect(first.hint).toBeUndefined();
    expect(first.form).toBe("headless");
    expect(getWindowFormRuntimeOverride()).toBe("headless");
    const second = await switchBrowserMode(ctx, makeCfg({ localHeadless: true }), { form: "headless-shell" });
    expect(second.changed).toBe(true);
    expect(second.form).toBe("headless-shell");
    const third = await switchBrowserMode(ctx, makeCfg({ localHeadless: true }), { form: "headless-shell" });
    expect(third.changed).toBe(false);
    expect(third.hint).toBe("already headless-shell");
  });

  it("the bcdp_space tool advertises the same three values it forwards", () => {
    const src = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
    expect(src).toContain("headed\" | \"headless\" | \"headless-shell\"");
    expect(src).toContain("form: form as WindowForm");
    expect(src).toContain("return { op: 'window', ...switched }");
  });
});
