/**
 * 1.22.0 F1 — the three-state `localHeadless` (`auto` | `headless` | `headed`).
 *
 * The whole point of normalizing to a three-state value at the config layer is
 * that nothing downstream changed shape: `ResolvedConfig.localHeadless` stays a
 * boolean, and `headlessMode` is the extra fact UI and the runtime switch need.
 * These cases pin BOTH halves of that contract, plus the legacy-boolean
 * read-compat that keeps an existing profile working.
 */
import { describe, it, expect, afterEach } from "vitest";

import {
  defaultLocalHeadless,
  headlessModeToBoolean,
  normalizeHeadlessMode,
  resolveConfig,
} from "../src/config.ts";
import {
  effectiveLocalHeadless,
  getHeadlessRuntimeOverride,
  resetHeadlessRuntimeOverride,
  setHeadlessRuntimeOverride,
  shouldPromoteOnHumanStep,
} from "../src/index.ts";

const WINDOWS = { platform: "win32" as const, env: {} as NodeJS.ProcessEnv };
const LINUX_NO_DISPLAY = { platform: "linux" as const, env: {} as NodeJS.ProcessEnv };
const LINUX_WITH_DISPLAY = { platform: "linux" as const, env: { DISPLAY: ":0" } as NodeJS.ProcessEnv };

afterEach(() => {
  resetHeadlessRuntimeOverride();
});

describe("normalizeHeadlessMode: legacy booleans and hand-edited strings", () => {
  it("defaults a missing value to auto (pre-1.22 semantics for an untouched field)", () => {
    expect(normalizeHeadlessMode(undefined)).toBe("auto");
    expect(resolveConfig({}).headlessMode).toBe("auto");
  });

  it("maps the legacy boolean shape one line back", () => {
    expect(normalizeHeadlessMode(true)).toBe("headless");
    expect(normalizeHeadlessMode(false)).toBe("headed");
    // A hand-edited YAML may spell it out; both must keep working.
    expect(normalizeHeadlessMode("true")).toBe("headless");
    expect(normalizeHeadlessMode("false")).toBe("headed");
    expect(normalizeHeadlessMode(1)).toBe("headless");
    expect(normalizeHeadlessMode(0)).toBe("headed");
  });

  it("keeps the canonical three values and drops dirt to auto", () => {
    expect(normalizeHeadlessMode("auto")).toBe("auto");
    expect(normalizeHeadlessMode("headless")).toBe("headless");
    expect(normalizeHeadlessMode("headed")).toBe("headed");
    expect(normalizeHeadlessMode("bogus")).toBe("auto");
    expect(normalizeHeadlessMode(null)).toBe("auto");
  });
});

describe("headlessModeToBoolean: 4 values x 2 platforms", () => {
  // auto is the only value that looks at the platform; the pins never do.
  it("win32: auto/headed are headed, headless is headless", () => {
    expect(headlessModeToBoolean("auto", WINDOWS.platform, WINDOWS.env)).toBe(false);
    expect(headlessModeToBoolean("headed", WINDOWS.platform, WINDOWS.env)).toBe(false);
    expect(headlessModeToBoolean("headless", WINDOWS.platform, WINDOWS.env)).toBe(true);
  });

  it("linux without a display: auto is headless", () => {
    expect(headlessModeToBoolean("auto", LINUX_NO_DISPLAY.platform, LINUX_NO_DISPLAY.env)).toBe(true);
    expect(headlessModeToBoolean("headed", LINUX_NO_DISPLAY.platform, LINUX_NO_DISPLAY.env)).toBe(false);
    expect(headlessModeToBoolean("headless", LINUX_NO_DISPLAY.platform, LINUX_NO_DISPLAY.env)).toBe(true);
  });

  it("linux with a display: auto is headed", () => {
    expect(headlessModeToBoolean("auto", LINUX_WITH_DISPLAY.platform, LINUX_WITH_DISPLAY.env)).toBe(false);
    expect(defaultLocalHeadless(LINUX_WITH_DISPLAY.platform, LINUX_WITH_DISPLAY.env)).toBe(false);
    expect(defaultLocalHeadless(LINUX_NO_DISPLAY.platform, LINUX_NO_DISPLAY.env)).toBe(true);
  });
});

describe("resolveConfig: effective boolean + raw mode", () => {
  it("auto resolves to the platform default and reports itself", () => {
    const resolved = resolveConfig({ localHeadless: "auto" });
    expect(resolved.headlessMode).toBe("auto");
    expect(resolved.localHeadless).toBe(defaultLocalHeadless());
  });

  it("legacy booleans still resolve to the same effective boolean", () => {
    expect(resolveConfig({ localHeadless: true } as never).localHeadless).toBe(true);
    expect(resolveConfig({ localHeadless: true } as never).headlessMode).toBe("headless");
    expect(resolveConfig({ localHeadless: false } as never).localHeadless).toBe(false);
    expect(resolveConfig({ localHeadless: false } as never).headlessMode).toBe("headed");
  });

  it("an explicit pin at last wins over the platform probe", () => {
    expect(resolveConfig({ localHeadless: "headed" } as never).localHeadless).toBe(false);
    expect(resolveConfig({ localHeadless: "headless" } as never).localHeadless).toBe(true);
  });

  it("autoHeadedOnHuman defaults on and only an explicit false turns it off", () => {
    expect(resolveConfig({}).autoHeadedOnHuman).toBe(true);
    expect(resolveConfig({ autoHeadedOnHuman: false } as never).autoHeadedOnHuman).toBe(false);
    expect(resolveConfig({ autoHeadedOnHuman: "false" } as never).autoHeadedOnHuman).toBe(false);
    expect(resolveConfig({ autoHeadedOnHuman: true } as never).autoHeadedOnHuman).toBe(true);
  });
});

describe("effectiveLocalHeadless: env > runtime override > config", () => {
  it("a runtime override beats the configured value in both directions", () => {
    const cfg = { localHeadless: false };
    expect(effectiveLocalHeadless(cfg, WINDOWS.platform, WINDOWS.env)).toBe(false);
    setHeadlessRuntimeOverride(true);
    expect(effectiveLocalHeadless(cfg, WINDOWS.platform, WINDOWS.env)).toBe(true);
    setHeadlessRuntimeOverride(false);
    expect(effectiveLocalHeadless({ localHeadless: true }, WINDOWS.platform, WINDOWS.env)).toBe(false);
  });

  it("a display-less host is headless no matter what the override says", () => {
    setHeadlessRuntimeOverride(false);
    expect(effectiveLocalHeadless({ localHeadless: false }, LINUX_NO_DISPLAY.platform, LINUX_NO_DISPLAY.env)).toBe(true);
  });

  it("reset returns to the configured value", () => {
    setHeadlessRuntimeOverride(true);
    resetHeadlessRuntimeOverride();
    expect(getHeadlessRuntimeOverride()).toBeUndefined();
    expect(effectiveLocalHeadless({ localHeadless: false }, WINDOWS.platform, WINDOWS.env)).toBe(false);
  });
});

describe("shouldPromoteOnHumanStep: auto + autoHeadedOnHuman + currently headless", () => {
  const base = { headlessMode: "auto" as const, localHeadless: true, autoHeadedOnHuman: true };

  it("promotes when every condition holds", () => {
    expect(shouldPromoteOnHumanStep(base, WINDOWS.platform, WINDOWS.env)).toBe(true);
  });

  it("never promotes after a pin", () => {
    expect(shouldPromoteOnHumanStep({ ...base, headlessMode: "headless" }, WINDOWS.platform, WINDOWS.env)).toBe(false);
    expect(shouldPromoteOnHumanStep({ ...base, headlessMode: "headed" }, WINDOWS.platform, WINDOWS.env)).toBe(false);
  });

  it("obeys the switch", () => {
    expect(shouldPromoteOnHumanStep({ ...base, autoHeadedOnHuman: false }, WINDOWS.platform, WINDOWS.env)).toBe(false);
  });

  it("is a no-op when already headed (the runtime override is what records the promotion)", () => {
    expect(shouldPromoteOnHumanStep({ ...base, localHeadless: false }, WINDOWS.platform, WINDOWS.env)).toBe(false);
    setHeadlessRuntimeOverride(false);
    expect(shouldPromoteOnHumanStep(base, WINDOWS.platform, WINDOWS.env)).toBe(false);
  });

  it("cannot promote on a host with no display", () => {
    expect(shouldPromoteOnHumanStep(base, LINUX_NO_DISPLAY.platform, LINUX_NO_DISPLAY.env)).toBe(false);
  });
});
