/**
 * P1-C (T7/T8) — the headless-shell binary choice, end to end.
 *
 * Two halves, both asserted here because they fail together:
 *   - `headlessShellCandidates` must FIND the kernel on macOS (T8: the
 *     puppeteer cache root, then PATH), and
 *   - `resolveEgoEnv` must only PUT it on the spawn when the launch shape is
 *     headless AND the user opted in (T7).
 *
 * The finder is injected everywhere, so these run on any platform without a
 * real chrome-headless-shell install.
 */
import { describe, it, expect } from "vitest";
import { resolveEgoEnv } from "../src/index.ts";
import { resolveConfig } from "../src/config.ts";
import { chromeCandidatesFor, headlessShellCandidates, compareVersionDesc } from "../src/cdp/launcher.ts";

const WIN_ENV = { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local", PATH: "C:\\Windows\\System32" };
const SHELL = "C:\\Users\\me\\AppData\\Local\\chrome-headless-shell\\chrome-headless-shell.exe";

describe("headlessShellCandidates (T8: darwin roots)", () => {
  const darwinEnv = { HOME: "/Users/me", PATH: "/usr/local/bin:/opt/homebrew/bin" };
  const cache = "/Users/me/.cache/puppeteer/chrome-headless-shell";

  it("hits the puppeteer cache and prefers the newest version dir", () => {
    const listed: string[] = [];
    const listDir = (dir: string) => {
      listed.push(dir);
      return ["120.0.6099.109", "124.0.6367.60"];
    };
    const out = headlessShellCandidates("darwin", darwinEnv, listDir);
    expect(listed).toEqual([cache]);
    // Newest first, arm64 before x64, before any PATH entry.
    expect(out.filter((p) => p.includes("/.cache/puppeteer/"))[0])
      .toBe(cache + "/124.0.6367.60/chrome-headless-shell-mac-arm64/chrome-headless-shell");
    expect(out).toContain(cache + "/124.0.6367.60/chrome-headless-shell-mac-x64/chrome-headless-shell");
    expect(out.indexOf(cache + "/124.0.6367.60/chrome-headless-shell-mac-x64/chrome-headless-shell"))
      .toBeLessThan(out.indexOf("/usr/local/bin/chrome-headless-shell"));
  });

  it("still resolves PATH entries when the cache root is absent", () => {
    const out = headlessShellCandidates("darwin", darwinEnv, () => []);
    expect(out).toContain("/usr/local/bin/chrome-headless-shell");
    expect(out.some((p) => p.includes(".cache/puppeteer"))).toBe(false);
  });

  it("keeps desktop Chrome ahead of the kernel (a user's daily browser wins)", () => {
    const out = chromeCandidatesFor("darwin", darwinEnv);
    const desktop = out.findIndex((p) => p.includes("Google Chrome.app"));
    const kernel = out.findIndex((p) => p.includes("chrome-headless-shell"));
    expect(desktop).toBeGreaterThanOrEqual(0);
    expect(kernel).toBeGreaterThan(desktop);
  });

  it("orders version dirs numerically, not lexicographically", () => {
    expect(["9.0.1", "124.0.1"].sort(compareVersionDesc)[0]).toBe("124.0.1");
    expect(["2.0", "10.0"].sort(compareVersionDesc)).toEqual(["10.0", "2.0"]);
  });
});

describe("resolveConfig: headlessShell (T7)", () => {
  it("defaults OFF so every existing machine keeps desktop Chrome", () => {
    expect(resolveConfig({}).headlessShell).toBe(false);
  });

  it("accepts the boolean and the hand-edited YAML spelling", () => {
    expect(resolveConfig({ headlessShell: true }).headlessShell).toBe(true);
    expect(resolveConfig({ headlessShell: "true" } as never).headlessShell).toBe(true);
    expect(resolveConfig({ headlessShell: "false" } as never).headlessShell).toBe(false);
  });
});

describe("resolveEgoEnv: headlessShell wiring (T7)", () => {
  const win = { platform: "win32" as const, baseEnv: { ...WIN_ENV }, findShell: () => SHELL };

  it("headless + opt-in → the kernel binary", () => {
    const env = resolveEgoEnv({ localHeadless: true, headlessShell: true }, win);
    expect(env.EGO_LINUX_CHROME).toBe(SHELL);
    expect(env.EGO_LINUX_HEADLESS).toBe("1");
  });

  it("headless without the opt-in → desktop Chrome", () => {
    const env = resolveEgoEnv({ localHeadless: true, headlessShell: false }, win);
    expect(env.EGO_LINUX_CHROME).not.toBe(SHELL);
  });

  it("headed + opt-in → the kernel is NOT used (binary choice follows the form)", () => {
    const env = resolveEgoEnv({ localHeadless: false, headlessShell: true }, win);
    expect(env.EGO_LINUX_CHROME).not.toBe(SHELL);
    expect(env.EGO_LINUX_HEADLESS).toBeUndefined();
  });

  it("a missing kernel falls back to the desktop probe, never to a stub", () => {
    const env = resolveEgoEnv(
      { localHeadless: true, headlessShell: true },
      { platform: "win32", baseEnv: { ...WIN_ENV }, findShell: () => undefined },
    );
    // On a host WITH Chrome this is the auto-detected desktop binary; on a bare
    // one it is undefined. Either way the kernel is absent — which is the point.
    expect(env.EGO_LINUX_CHROME).not.toBe(SHELL);
  });

  it("a user-set EGO_LINUX_CHROME still wins over the opt-in", () => {
    const env = resolveEgoEnv(
      { localHeadless: true, headlessShell: true },
      { platform: "win32", baseEnv: { ...WIN_ENV, EGO_LINUX_CHROME: "/custom/chrome" }, findShell: () => SHELL },
    );
    expect(env.EGO_LINUX_CHROME).toBe("/custom/chrome");
  });

  it("the settings chromePath also wins (an explicit binary is a decision)", () => {
    const env = resolveEgoEnv(
      { localHeadless: true, headlessShell: true, chromePath: "/explicit/chrome" },
      win,
    );
    expect(env.EGO_LINUX_CHROME).toBe("/explicit/chrome");
  });
});
