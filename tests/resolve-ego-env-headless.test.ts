/**
 * Issue #23: `localHeadless` must reach the ego runtime, which reads ONLY the
 * EGO_LINUX_HEADLESS env var. Before this wiring it was honoured by the
 * chrome-direct launcher alone, so the setting silently did nothing whenever
 * the ego runtime was the one spawning the browser (Windows/macOS always).
 */
import { describe, it, expect } from "vitest";

import { resolveEgoEnv } from "../src/index.ts";

const winEnv = { LOCALAPPDATA: "C:\\Users\\test\\AppData\\Local", ProgramFiles: "C:\\Program Files" };

describe("resolveEgoEnv: localHeadless reaches EGO_LINUX_HEADLESS (#23)", () => {
  it("win32: localHeadless=true sets EGO_LINUX_HEADLESS=1", () => {
    const env = resolveEgoEnv({ localHeadless: true }, { platform: "win32", baseEnv: { ...winEnv } });
    expect(env.EGO_LINUX_HEADLESS).toBe("1");
  });

  it("darwin: localHeadless=true sets EGO_LINUX_HEADLESS=1", () => {
    const env = resolveEgoEnv({ localHeadless: true }, { platform: "darwin", baseEnv: {} });
    expect(env.EGO_LINUX_HEADLESS).toBe("1");
  });

  it("linux with a DISPLAY: localHeadless=true still forces headless", () => {
    const env = resolveEgoEnv({ localHeadless: true }, { platform: "linux", baseEnv: { DISPLAY: ":0" } });
    expect(env.EGO_LINUX_HEADLESS).toBe("1");
  });

  it("win32 default (localHeadless off) stays headed", () => {
    const env = resolveEgoEnv({ localHeadless: false }, { platform: "win32", baseEnv: { ...winEnv } });
    expect(env.EGO_LINUX_HEADLESS).toBeUndefined();
    const plain = resolveEgoEnv({}, { platform: "win32", baseEnv: { ...winEnv } });
    expect(plain.EGO_LINUX_HEADLESS).toBeUndefined();
  });

  it("a user-set env var always wins over localHeadless", () => {
    const off = resolveEgoEnv(
      { localHeadless: true },
      { platform: "win32", baseEnv: { ...winEnv, EGO_LINUX_HEADLESS: "0" } },
    );
    expect(off.EGO_LINUX_HEADLESS).toBe("0");
    const on = resolveEgoEnv(
      { localHeadless: false },
      { platform: "linux", baseEnv: { EGO_LINUX_HEADLESS: "1" } },
    );
    expect(on.EGO_LINUX_HEADLESS).toBe("1");
  });

  it("linux without DISPLAY keeps the detection branch (localHeadless unset)", () => {
    const env = resolveEgoEnv({}, { platform: "linux", baseEnv: {} });
    expect(env.EGO_LINUX_HEADLESS).toBe("1");
  });
});
