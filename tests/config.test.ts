import { describe, it, expect } from "vitest";
import { resolveConfig, judgeSettingsOf, tokenizeArgs, filterArgs, normalizeProbeState, EGO_CLI_BLOCKED, CHROME_BLOCKED, defaultLocalHeadless } from "../src/config.ts";
import { formsOfLink } from "../src/cdp/window-form.ts";
import { coerceLink } from "../src/cdp-targets.ts";

describe("localLaunchPolicy (issue #14)", () => {
  it("defaults to on-demand so DSH boots without a browser window", () => {
    expect(resolveConfig({}).localLaunchPolicy).toBe("on-demand")
  })

  it("keeps an explicit eager for the 1.12.2 behaviour (regression escape)", () => {
    expect(resolveConfig({ localLaunchPolicy: "eager" }).localLaunchPolicy).toBe("eager")
  })

  it("keeps an explicit manual", () => {
    expect(resolveConfig({ localLaunchPolicy: "manual" }).localLaunchPolicy).toBe("manual")
  })

  it("falls back to on-demand for a hand-edited invalid value", () => {
    // 手改 YAML 会写出任意字符串/数字，resolveConfig 必须兜底而不是透传。
    const dirty = (v: unknown) => resolveConfig({ localLaunchPolicy: v } as never).localLaunchPolicy
    expect(dirty("always")).toBe("on-demand")
    expect(dirty(1)).toBe("on-demand")
    expect(dirty(null)).toBe("on-demand")
  })
})


describe("prewarmFirst (P1-E / T14)", () => {
  it("defaults off: the first unlock does not warm unless explicitly opted in", () => {
    expect(resolveConfig({}).prewarmFirst).toBe(false)
  })

  it("explicit true still opts in (hand-edited YAML included); explicit false stays off", () => {
    expect(resolveConfig({ prewarmFirst: true }).prewarmFirst).toBe(true)
    expect(resolveConfig({ prewarmFirst: false }).prewarmFirst).toBe(false)
    const dirty = (v: unknown) => resolveConfig({ prewarmFirst: v } as never).prewarmFirst
    expect(dirty("false")).toBe(false)
    expect(dirty("true")).toBe(true)
    expect(dirty(1)).toBe(true)
  })
})

describe("dual capture config", () => {
  it("returns canonical defaults", () => {
    expect(resolveConfig({})).toEqual({
      chromePath: "", captureBackend: "auto", streamProfile: "balanced",
      cdpFps: 20, cdpQuality: 55, cdpMaxWidth: 960, cdpBackstopIntervalMs: 3000, cdpBackstopScreenshot: false, tabTracking: "active", multiSessionWatch: true,
      viewportWidth: 0, viewportHeight: 0, deviceScaleFactor: 0,
      ffmpegFps: 20, ffmpegMaxWidth: 1280, ffmpegBitrateKbps: 4000, ffmpegEncoder: "auto", ffmpegPath: "", githubMirror: "",
      runtimeArgs: "", chromeArgs: "", browserProxy: "", proxyGroup: [], proxyMode: "auto", proxyProbeTimeoutMs: 3000, isolateSpaces: false, dialogSystemInput: false, idleTimeoutMin: 0, defaultSpace: ":auto",
      links: [], activeTargetId: "", activeTargetIdHeaded: "", activeTargetIdHeadless: "", activationSource: "legacy", cdpMode: "auto", cdpProbeTimeoutMs: 3000,
      cursorHud: true, cursorName: "DeepSeek", allowLocalFallback: false, localHeadless: defaultLocalHeadless(), headlessMode: "auto", autoHeadedOnHuman: true, headlessShell: false, prewarmFirst: false, mockKeychain: false, localLaunchPolicy: "on-demand", localUserDataDir: "", lightpandaArgs: "", obscuraArgs: "", obscuraFontDir: "auto", moliArgs: "", moliLayout: "mock", legacyEgoToolNames: false, remoteEnabled: true,
      // 探测冷启动闸门默认关：挂载探测绝不拉起浏览器。
      allowProbeColdStart: false,
      cliFramePollEnabled: true,
      // 工具分级注入默认：lazy + 三级全开放（core 级不可封印）。
      toolInjection: "lazy", toolBrowse: true, toolExtended: true, toolEscape: true, toolJudge: true, subagentAllow: [], sessionScopedPulse: true,
      // 阶段 10 judge defaults. layaUrl defaults to the REAL sidecar port:/n      // 7789 (JevLoop’s value) is a different tool and yields a confusing
      // connection error that reads like "laya is down".
      jevUrl: "", jevKey: "", jevModel: "jev",
      layaUrl: "http://127.0.0.1:8000", layaKey: "", layaModel: "laya",
      // LAYA FIRST and jev unnamed: JEV cannot be registered, so naming it
      // first means every run reports a skipped hop for a service nobody can
      // sign up for.
      judgePrefer: "laya,rule", jevChunkSize: 20, jevMaxImageBytes: 0,
      jevHistoryLimit: 5, jevArchiveImage: false, jevEvaluate: true, jevStepBudget: 20, jevWallMs: 120000,
    });
  });

  it("migrates legacy CDP fields and lets canonical fields win", () => {
    expect(resolveConfig({ castFpsCap: 60, screencastQuality: 70, screencastMaxWidth: 1200, backstopIntervalMs: 5000 })).toEqual({
      chromePath: "", captureBackend: "auto", streamProfile: "balanced",
      cdpFps: 30, cdpQuality: 70, cdpMaxWidth: 1200, cdpBackstopIntervalMs: 5000, cdpBackstopScreenshot: false, tabTracking: "active", multiSessionWatch: true,
      viewportWidth: 0, viewportHeight: 0, deviceScaleFactor: 0,
      ffmpegFps: 20, ffmpegMaxWidth: 1280, ffmpegBitrateKbps: 4000, ffmpegEncoder: "auto", ffmpegPath: "", githubMirror: "",
      runtimeArgs: "", chromeArgs: "", browserProxy: "", proxyGroup: [], proxyMode: "auto", proxyProbeTimeoutMs: 3000, isolateSpaces: false, dialogSystemInput: false, idleTimeoutMin: 0, defaultSpace: ":auto",
      links: [], activeTargetId: "", activeTargetIdHeaded: "", activeTargetIdHeadless: "", activationSource: "legacy", cdpMode: "auto", cdpProbeTimeoutMs: 3000,
      cursorHud: true, cursorName: "DeepSeek", allowLocalFallback: false, localHeadless: defaultLocalHeadless(), headlessMode: "auto", autoHeadedOnHuman: true, headlessShell: false, prewarmFirst: false, mockKeychain: false, localLaunchPolicy: "on-demand", localUserDataDir: "", lightpandaArgs: "", obscuraArgs: "", obscuraFontDir: "auto", moliArgs: "", moliLayout: "mock", legacyEgoToolNames: false, remoteEnabled: true,
      allowProbeColdStart: false,
      cliFramePollEnabled: true,
      // 工具分级注入默认：lazy + 三级全开放（core 级不可封印）。
      toolInjection: "lazy", toolBrowse: true, toolExtended: true, toolEscape: true, toolJudge: true, subagentAllow: [], sessionScopedPulse: true,
      // 阶段 10 judge defaults. layaUrl defaults to the REAL sidecar port:/n      // 7789 (JevLoop’s value) is a different tool and yields a confusing
      // connection error that reads like "laya is down".
      jevUrl: "", jevKey: "", jevModel: "jev",
      layaUrl: "http://127.0.0.1:8000", layaKey: "", layaModel: "laya",
      // LAYA FIRST and jev unnamed: JEV cannot be registered, so naming it
      // first means every run reports a skipped hop for a service nobody can
      // sign up for.
      judgePrefer: "laya,rule", jevChunkSize: 20, jevMaxImageBytes: 0,
      jevHistoryLimit: 5, jevArchiveImage: false, jevEvaluate: true, jevStepBudget: 20, jevWallMs: 120000,
    });
    expect(resolveConfig({ cdpFps: 15, castFpsCap: 30 }).cdpFps).toBe(15);
  });

  it("falls back for invalid enums and numbers", () => {
    const config = resolveConfig({ captureBackend: "bad", cdpFps: 99, ffmpegEncoder: "bad" } as unknown as Parameters<typeof resolveConfig>[0]);
    expect(config.captureBackend).toBe("auto");
    expect(config.cdpFps).toBe(20);
    expect(config.ffmpegEncoder).toBe("auto");
  });

  it("applies stream profiles unless advanced FFmpeg fields override them", () => {
    expect(resolveConfig({ streamProfile: "low" }).ffmpegFps).toBe(15);
    expect(resolveConfig({ streamProfile: "high" }).ffmpegMaxWidth).toBe(1600);
    expect(resolveConfig({ streamProfile: "low" }).ffmpegBitrateKbps).toBe(2000);
    expect(resolveConfig({ streamProfile: "high" }).ffmpegBitrateKbps).toBe(8000);
    expect(resolveConfig({ streamProfile: "high", ffmpegBitrateKbps: 6000 }).ffmpegBitrateKbps).toBe(6000);
    expect(resolveConfig({ streamProfile: "high", ffmpegFps: 12 }).ffmpegFps).toBe(12);
    expect(resolveConfig({ backstopIntervalMs: 200 }).cdpBackstopIntervalMs).toBe(1000);
  });

  it("issue #59: cdpBackstopScreenshot defaults off and only an explicit true opts into periodic screenshots", () => {
    expect(resolveConfig({}).cdpBackstopScreenshot).toBe(false);
    expect(resolveConfig({ cdpBackstopScreenshot: true }).cdpBackstopScreenshot).toBe(true);
    expect(resolveConfig({ cdpBackstopScreenshot: false }).cdpBackstopScreenshot).toBe(false);
    // Non-boolean truthy values must not silently enable the flashing backstop.
    expect(resolveConfig({ cdpBackstopScreenshot: "true" } as unknown as Parameters<typeof resolveConfig>[0]).cdpBackstopScreenshot).toBe(false);
  });
});

// ── A/C: defaultSpace resolution. v1.6.0: session isolation is the DEFAULT,
// i.e. empty/absent folds to the :auto sentinel; a named value is the opt-in
// to one shared slot and :auto is kept verbatim for the tracker to expand.

describe("resolveConfig.defaultSpace (A/C)", () => {
  it("folds empty / missing / whitespace to :auto (per-session default)", () => {
    expect(resolveConfig({}).defaultSpace).toBe(":auto");
    expect(resolveConfig({ defaultSpace: "" }).defaultSpace).toBe(":auto");
    expect(resolveConfig({ defaultSpace: "   " }).defaultSpace).toBe(":auto");
  });
  it("keeps :auto verbatim (the tracker, not resolveConfig, expands it)", () => {
    expect(resolveConfig({ defaultSpace: ":auto" }).defaultSpace).toBe(":auto");
  });
  it("trims a named value and passes it through — the opt-in to one shared slot", () => {
    expect(resolveConfig({ defaultSpace: "  research  " }).defaultSpace).toBe("research");
    expect(resolveConfig({ defaultSpace: "research" }).defaultSpace).toBe("research");
    expect(resolveConfig({ defaultSpace: "default" }).defaultSpace).toBe("default");
  });
});

// ── user-defined extra CLI args (runtimeArgs / chromeArgs) ───────────────────

describe("user-defined extra CLI args", () => {
  it("resolveConfig defaults runtimeArgs / chromeArgs to empty strings", () => {
    const c = resolveConfig({});
    expect(c.runtimeArgs).toBe("");
    expect(c.chromeArgs).toBe("");
  });

  it("resolveConfig passes through non-string as empty string", () => {
    const c = resolveConfig({ runtimeArgs: 123, chromeArgs: null } as unknown as Parameters<typeof resolveConfig>[0]);
    expect(c.runtimeArgs).toBe("");
    expect(c.chromeArgs).toBe("");
  });

  it("resolveConfig preserves the raw string (filtering happens at call site)", () => {
    const c = resolveConfig({ runtimeArgs: "--status --sdk-path /x", chromeArgs: "--headless --proxy-server=bad" });
    // Stored raw; blocklist is applied by filterArgs at spawn time so a saved
    // value is not silently mutated by a later blocklist change.
    expect(c.runtimeArgs).toBe("--status --sdk-path /x");
    expect(c.chromeArgs).toBe("--headless --proxy-server=bad");
  });
});

// ── egress Phase 4 / task_4.1: managed-browser proxy (bridged to EGO_LINUX_PROXY) ──

describe("browserProxy", () => {
  it("defaults to empty (= direct) and is part of the canonical default object", () => {
    // The exhaustive toEqual literals above already pin this; repeat it here so
    // the field has a named owner when one of them is edited next.
    expect(resolveConfig({}).browserProxy).toBe("");
  });

  it("keeps host:port verbatim and trims outer whitespace", () => {
    expect(resolveConfig({ browserProxy: "127.0.0.1:30987" }).browserProxy).toBe("127.0.0.1:30987");
    expect(resolveConfig({ browserProxy: "  http://127.0.0.1:30987  " }).browserProxy).toBe("http://127.0.0.1:30987");
  });

  it("folds non-string / whitespace-only values to empty instead of leaking a bad flag", () => {
    // A number or null must never reach `--proxy-server=${value}` — Chrome would
    // treat it as a proxy spec and fail every request with a confusing error.
    expect(resolveConfig({ browserProxy: 123 } as unknown as Parameters<typeof resolveConfig>[0]).browserProxy).toBe("");
    expect(resolveConfig({ browserProxy: null } as unknown as Parameters<typeof resolveConfig>[0]).browserProxy).toBe("");
    expect(resolveConfig({ browserProxy: "   " }).browserProxy).toBe("");
  });

  it("is still a set of its own: chromeArgs cannot smuggle --proxy-server past it", () => {
    // task_1.7 kept --proxy-server in CHROME_BLOCKED on purpose; the field is a
    // SEPARATE, managed channel. This asserts the blocklist is still intact.
    expect(CHROME_BLOCKED.has("--proxy-server")).toBe(true);
    expect(resolveConfig({ chromeArgs: "--proxy-server=http://evil:1" }).chromeArgs).toBe("--proxy-server=http://evil:1");
  });
});

describe("tokenizeArgs", () => {
  it("returns [] for empty / whitespace-only input", () => {
    expect(tokenizeArgs("")).toEqual([]);
    expect(tokenizeArgs("   ")).toEqual([]);
    expect(tokenizeArgs("\t\n")).toEqual([]);
    expect(tokenizeArgs(undefined)).toEqual([]);
    expect(tokenizeArgs(null)).toEqual([]);
  });

  it("splits on bare whitespace", () => {
    expect(tokenizeArgs("--a --b c")).toEqual(["--a", "--b", "c"]);
  });

  it("preserves quoted tokens as single args", () => {
    expect(tokenizeArgs('"--a value" --b')).toEqual(["--a value", "--b"]);
    expect(tokenizeArgs("'path with spaces' --b")).toEqual(["path with spaces", "--b"]);
  });

  it("handles backslash escapes", () => {
    expect(tokenizeArgs('a\\ b c')).toEqual(["a b", "c"]);
    expect(tokenizeArgs('"a\\"b"')).toEqual(['a"b']);
  });

  it("keeps = attached to its flag", () => {
    expect(tokenizeArgs("--proxy-server=http://host:7890 --x")).toEqual(["--proxy-server=http://host:7890", "--x"]);
  });
});

describe("filterArgs", () => {
  it("drops blocked bare flags and their value when value is non-flag", () => {
    // --status is blocked and would exit before the heredoc; drop it.
    const out = filterArgs("--status --sdk-path /x", EGO_CLI_BLOCKED);
    expect(out).toEqual(["--sdk-path", "/x"]);
  });

  it("drops blocked =-form flags without consuming a value", () => {
    const out = filterArgs("--headless=new --keep-me", CHROME_BLOCKED);
    expect(out).toEqual(["--keep-me"]);
  });

  it("does not drop a value that happens to start with - after a blocked bare flag", () => {
    // --headless is blocked; next token starts with -, so it is NOT its value.
    const out = filterArgs("--headless --other", CHROME_BLOCKED);
    expect(out).toEqual(["--other"]);
  });

  it("drops --proxy-server and its value (use EGO_LINUX_PROXY instead)", () => {
    const out = filterArgs("--proxy-server=http://x --keep", CHROME_BLOCKED);
    expect(out).toEqual(["--keep"]);
  });

  it("drops a bare --proxy-server plus its separate value", () => {
    const out = filterArgs("--proxy-server http://x --keep", CHROME_BLOCKED);
    expect(out).toEqual(["--keep"]);
  });

  it("preserves allowed args verbatim (order + quoting collapsed by tokenizer)", () => {
    const out = filterArgs("--disable-features=Translate --window-size=800,600", CHROME_BLOCKED);
    expect(out).toEqual(["--disable-features=Translate", "--window-size=800,600"]);
  });

  it("returns [] when all args are blocked", () => {
    expect(filterArgs("--status --stop --help", EGO_CLI_BLOCKED)).toEqual([]);
  });
});

// ── R7: heterogeneous connection sequence ──────────────────────────────────

describe("R7 connection sequence", () => {
  it("reads the legacy cdpTargets key as kind=cdp links (A22: zero loss)", () => {
    const config = resolveConfig({
      cdpTargets: [{ id: "old", label: "Legacy", endpoint: "http://legacy:9222", enabled: true, note: "" }],
    } as never);
    expect(config.links).toHaveLength(1);
    expect(config.links[0]).toMatchObject({ id: "old", kind: "cdp", endpoint: "http://legacy:9222" });
    expect(config.links[0]!.probeStatus).toBe("unknown");
  });

  it("prefers links over the legacy key when both are present", () => {
    const config = resolveConfig({
      links: [{ kind: "cdp", id: "new", label: "", endpoint: "http://new:1", enabled: true, note: "" }],
      cdpTargets: [{ id: "old", label: "", endpoint: "http://old:1", enabled: true, note: "" }],
    } as never);
    expect(config.links.map((l) => l.id)).toEqual(["new"]);
  });

  it("keeps at most ONE local ego CLI link, dropping the extras (A17)", () => {
    const config = resolveConfig({
      links: [
        { kind: "ego-cli", id: "cli-1", label: "", cliPath: "/usr/local/bin/ego-browser", enabled: true, note: "" },
        { kind: "ego-cli", id: "cli-2", label: "", cliPath: "/other/ego-browser", enabled: true, note: "" },
        { kind: "cdp", id: "cdp-1", label: "", endpoint: "http://a:1", enabled: true, note: "" },
      ],
    } as never);
    expect(config.links.map((l) => l.id)).toEqual(["cli-1", "cdp-1"]);
    expect(config.links[0]).toMatchObject({ kind: "ego-cli", cliPath: "/usr/local/bin/ego-browser" });
  });

  it("keeps sequence order intact across both kinds (priority is untouched)", () => {
    const config = resolveConfig({
      links: [
        { kind: "ego-cli", id: "z", label: "", cliPath: "", enabled: true, note: "" },
        { kind: "cdp", id: "y", label: "", endpoint: "http://y:1", enabled: true, note: "" },
        { kind: "cdp", id: "x", label: "", endpoint: "http://x:1", enabled: true, note: "" },
      ],
    } as never);
    expect(config.links.map((l) => l.id)).toEqual(["z", "y", "x"]);
  });

  it("still fills probe state on an ego-cli link so the panel has no undefined badges", () => {
    const config = resolveConfig({
      links: [{ kind: "ego-cli", id: "c", label: "", cliPath: "" }],
    } as never);
    expect(config.links[0]).toMatchObject({ probeStatus: "unknown", probeLatencyMs: 0, probeError: "", probeCode: "", probeAt: 0 });
  });

  it("converges probeEngine to 'unknown' on rows missing it — same lifecycle as probeStatus", () => {
    const config = resolveConfig({
      links: [{ kind: "cdp", id: "legacy", label: "", endpoint: "http://legacy:1", enabled: true, note: "" }],
    } as never);
    expect(config.links[0]!.probeEngine).toBe("unknown");
  });

  it("normalizeProbeState keeps a recognized probeEngine and drops forged values", () => {
    const engineOf = (link: unknown) => (normalizeProbeState(link as never) as { probeEngine?: string }).probeEngine;
    expect(engineOf({ id: "lp", probeEngine: "lightpanda" })).toBe("lightpanda");
    expect(engineOf({ id: "x", probeEngine: "espresso" })).toBe("unknown");
    expect(engineOf({ id: "y" })).toBe("unknown");
  });
});

describe("阶段 10 judge config", () => {
  it("defaults the laya URL to port 8000, never JevLoop's 7789", () => {
    expect(resolveConfig({}).layaUrl).toBe("http://127.0.0.1:8000");
  });

  it("leaves the jev hop absent by default so nothing calls it", () => {
    const config = resolveConfig({});
    expect(config.jevUrl).toBe("");
    expect(config.jevKey).toBe("");
  });

  it("defaults the image budget to UNBOUNDED, not to a round number", () => {
    // Measured: a full-page JPEG was 136.9 KiB. A byte budget nobody asked for
    // would slice static pages for nothing, so 0 (unbounded) is the default and
    // the CANDIDATE count is what drives chunking.
    expect(resolveConfig({}).jevMaxImageBytes).toBe(0);
  });

  it("keeps an unusable legacy value from hiding a default", () => {
    const config = resolveConfig({ jevChunkSize: "twenty" as never, jevStepBudget: -3 as never, jevWallMs: 0 as never });
    expect(config.jevChunkSize).toBe(20);
    expect(config.jevStepBudget).toBe(20);
    expect(config.jevWallMs).toBe(120000);
  });

  it("trims a pasted URL, because a leading space is a URL that fails to parse", () => {
    expect(resolveConfig({ layaUrl: "  http://127.0.0.1:8000  " } as never).layaUrl).toBe("http://127.0.0.1:8000");
  });

  it("substitutes a model name when the value is blank", () => {
    expect(resolveConfig({ jevModel: "   " } as never).jevModel).toBe("jev");
    expect(resolveConfig({ layaModel: "" } as never).layaModel).toBe("laya");
  });

  it("stores the preference string RAW, filtering at the call site", () => {
    // Same convention as runtimeArgs: a later change to the legal hop list must
    // not retroactively mangle what the user typed.
    expect(resolveConfig({ judgePrefer: "laya, bogus, jev" } as never).judgePrefer).toBe("laya, bogus, jev");
  });

  it("coerces jevArchiveImage to a real boolean", () => {
    expect(resolveConfig({}).jevArchiveImage).toBe(false);
    expect(resolveConfig({ jevArchiveImage: true } as never).jevArchiveImage).toBe(true);
  });

  it("projects the judge subset through judgeSettingsOf", () => {
    const settings = judgeSettingsOf(resolveConfig({ jevUrl: "https://j", layaKey: "k" } as never));
    expect(settings.jevUrl).toBe("https://j");
    expect(settings.layaKey).toBe("k");
    // `prefer` is renamed on the way out, and that mapping is exactly the kind
    // of thing that silently breaks when duplicated in three layers.
    expect(settings.prefer).toBe("laya,rule");
    expect(Object.keys(settings).sort()).toEqual([
      "archiveImage", "chunkSize", "evaluate", "historyLimit", "jevKey", "jevModel", "jevUrl",
      "layaKey", "layaModel", "layaUrl", "maxImageBytes", "prefer", "stepBudget", "wallMs",
    ]);
  });
});

describe("阶段 10 · laya-first, because JEV cannot be registered", () => {
  it("does not name jev in the default hop order", () => {
    expect(resolveConfig({}).judgePrefer).toBe("laya,rule");
  });

  it("resolves to a chain that skips nothing when laya has a key", () => {
    // The point of laya-first: the default chain is one that can actually run.
    const settings = judgeSettingsOf(resolveConfig({ layaKey: "laya_x" } as never));
    expect(settings.prefer.split(",")).toEqual(["laya", "rule"]);
    expect(settings.layaUrl).toBe("http://127.0.0.1:8000");
  });

  it("still lets a user put jev back once registration opens", () => {
    // The opt-in is the preference string plus a URL — no code change.
    const config = resolveConfig({ judgePrefer: "jev,laya,rule", jevUrl: "https://j.example", jevKey: "k" } as never);
    expect(config.judgePrefer).toBe("jev,laya,rule");
    expect(config.jevUrl).toBe("https://j.example");
  });
});

describe("阶段 10 · the progress-evaluation switch", () => {
  it("is ON by default, because the loop cannot otherwise see 'nothing changed'", () => {
    expect(resolveConfig({}).jevEvaluate).toBe(true);
  });

  it("can be turned off, and the projection carries the switch", () => {
    expect(resolveConfig({ jevEvaluate: false } as never).jevEvaluate).toBe(false);
    expect(judgeSettingsOf(resolveConfig({ jevEvaluate: false } as never)).evaluate).toBe(false);
  });

  it("coerces a non-boolean rather than trusting truthiness", () => {
    expect(resolveConfig({ jevEvaluate: 0 } as never).jevEvaluate).toBe(false);
    expect(resolveConfig({ jevEvaluate: true } as never).jevEvaluate).toBe(true);
  });
});

describe("探测冷启动闸门（allowProbeColdStart）", () => {
  it("is OFF by default — a plugin mount must never pop a browser window", () => {
    expect(resolveConfig({}).allowProbeColdStart).toBe(false);
  });

  it("is an explicit opt-in, coerced like allowLocalFallback", () => {
    expect(resolveConfig({ allowProbeColdStart: true } as never).allowProbeColdStart).toBe(true);
    expect(resolveConfig({ allowProbeColdStart: "false" } as never).allowProbeColdStart).toBe(false);
    expect(resolveConfig({ allowProbeColdStart: 0 } as never).allowProbeColdStart).toBe(false);
  });
});

/** Issue #22 M-B — headless is the default only when there is no display to draw on. */
describe("defaultLocalHeadless (issue #22 M-B)", () => {
  it("is headless on linux with neither DISPLAY nor WAYLAND_DISPLAY", () => {
    expect(defaultLocalHeadless("linux", {})).toBe(true)
    expect(defaultLocalHeadless("linux", { DISPLAY: "", WAYLAND_DISPLAY: "" })).toBe(true)
    expect(defaultLocalHeadless("linux", { DISPLAY: "   " })).toBe(true)
  })

  it("stays headed on linux when DISPLAY is set", () => {
    expect(defaultLocalHeadless("linux", { DISPLAY: ":0" })).toBe(false)
    expect(defaultLocalHeadless("linux", { DISPLAY: ":0", WAYLAND_DISPLAY: "" })).toBe(false)
  })

  it("stays headed on linux when only WAYLAND_DISPLAY is set", () => {
    expect(defaultLocalHeadless("linux", { WAYLAND_DISPLAY: "wayland-0" })).toBe(false)
  })

  it("never defaults to headless off linux (win32 desktop session, darwin)", () => {
    expect(defaultLocalHeadless("win32", {})).toBe(false)
    expect(defaultLocalHeadless("darwin", {})).toBe(false)
  })

  it("does not resurrect Xvfb — headless is a plain flag, no extra dependency", () => {
    const resolved = resolveConfig({})
    expect(typeof resolved.localHeadless).toBe("boolean")
  })
})

describe("localHeadless resolution (issue #22 M-B)", () => {
  it("fills in the platform default only when the user never set the field", () => {
    // resolveConfig reads the real process env; assert the invariant rather than
    // a fixed value so the test is honest on any host.
    const expected = defaultLocalHeadless(process.platform, process.env)
    expect(resolveConfig({}).localHeadless).toBe(expected)
  })

  it("keeps an explicit true", () => {
    expect(resolveConfig({ localHeadless: true } as never).localHeadless).toBe(true)
  })

  it("keeps an explicit false even where the fallback would say headless", () => {
    // The core M-B contract: an explicit "give me a window" is never overridden.
    expect(resolveConfig({ localHeadless: false } as never).localHeadless).toBe(false)
  })
})

describe("moli backend — row round-trip + probe engine", () => {
  const row = {
    kind: "moli", id: "m1", label: "Moli（受管）", servePath: "", storageDir: "E:/profile/moli",
    layout: "lazy", enabled: true, note: "", probeStatus: "ok", probeLatencyMs: 12,
    probeError: "", probeCode: "ok", probeAt: 1, probeEngine: "moli",
  }

  it("keeps every moli field through resolveConfig (nothing silently dropped)", () => {
    const out = resolveConfig({ links: [row], activeTargetId: "m1" } as never)
    expect(out.links).toHaveLength(1)
    expect(out.links[0]).toMatchObject({
      kind: "moli", id: "m1", servePath: "", storageDir: "E:/profile/moli", layout: "lazy",
    })
  })

  it("does not flatten probeEngine:'moli' to 'unknown'", () => {
    const out = resolveConfig({ links: [row] } as never)
    expect(out.links[0]!.probeEngine).toBe("moli")
  })

  it("defaults moliLayout to mock and passes explicit values through", () => {
    expect(resolveConfig({}).moliLayout).toBe("mock")
    expect(resolveConfig({ moliLayout: "realtime" } as never).moliLayout).toBe("realtime")
    expect(resolveConfig({ moliLayout: "bogus" } as never).moliLayout).toBe("mock")
  })
})
describe('link window forms (P1-A)', () => {
  it('a legacy row without windows still validates and derives from kind', () => {
    const out = resolveConfig({ links: [{ kind: 'cdp', id: 'old', label: '', endpoint: 'http://old:9222', enabled: true, note: '' }] } as never)
    expect(out.links).toHaveLength(1)
    expect(out.links[0]!.windows).toBeUndefined()
    expect(formsOfLink(out.links[0]!)).toEqual(['headed', 'headless'])
  })

  it('an explicit override survives the resolve round-trip', () => {
    const out = resolveConfig({ links: [{ kind: 'cdp', id: 'p', label: '', endpoint: 'http://p:9222', enabled: true, note: '', windows: ['headless', 'headless-shell'] }] } as never)
    expect(out.links[0]!.windows).toEqual(['headless', 'headless-shell'])
    expect(formsOfLink(out.links[0]!)).toEqual(['headless', 'headless-shell'])
  })

  it('coerceLink drops bogus entries instead of up-casting them', () => {
    const row = coerceLink({ kind: 'cdp', id: 'x', endpoint: 'http://x:1', windows: ['headed', 'bogus', 'headed'] })
    expect(row!.windows).toEqual(['headed'])
  })

  it('writes no windows key for rows that never had one', () => {
    const row = coerceLink({ kind: 'ego-cli', id: 'c', cliPath: '' })
    expect(Object.prototype.hasOwnProperty.call(row!, 'windows')).toBe(false)
  })

  it('heals a legacy absolute-path label into cliPath instead of falling back to auto-detect', () => {
    const win = coerceLink({ kind: 'ego-cli', id: 'c', label: 'C:\\Users\\me\\ego-browser.exe', cliPath: '' }) as { label: string; cliPath: string }
    expect(win.label).toBe('C:\\Users\\me\\ego-browser.exe')
    expect(win.cliPath).toBe('C:\\Users\\me\\ego-browser.exe')
    const posix = coerceLink({ kind: 'tabbit-cli', id: 't', label: '/opt/tabbit/bin/tabbit-cli', cliPath: '' }) as { cliPath: string }
    expect(posix.cliPath).toBe('/opt/tabbit/bin/tabbit-cli')
  })

  it('prefers explicit cliPath over a path-like label and leaves ordinary labels empty', () => {
    const explicit = coerceLink({ kind: 'ego-cli', id: 'c', label: '/legacy/bin/ego', cliPath: ' /explicit/bin/ego ' }) as { cliPath: string }
    expect(explicit.cliPath).toBe('/explicit/bin/ego')
    const named = coerceLink({ kind: 'ego-cli', id: 'c2', label: 'My Local CLI', cliPath: '' }) as { cliPath: string }
    expect(named.cliPath).toBe('')
  })

describe("P1-B split activation + legacy alias projection (T4)", () => {
  const desktop = coerceLink({ kind: "cdp", id: "desk", endpoint: "http://127.0.0.1:9222", enabled: true })!
  const windowless = coerceLink({ kind: "lightpanda", id: "lp", servePath: "/bin/lightpanda", enabled: true })!

  it("projects a legacy id onto both slots when its link serves both forms", () => {
    const cfg = resolveConfig({ links: [desktop], activeTargetId: "desk" })
    expect(cfg.activeTargetId).toBe("desk")
    expect(cfg.activeTargetIdHeaded).toBe("desk")
    expect(cfg.activeTargetIdHeadless).toBe("desk")
    expect(cfg.activationSource).toBe("legacy")
  })

  it("projects a headless-only legacy id onto the headless slot only", () => {
    const cfg = resolveConfig({ links: [windowless], activeTargetId: "lp" })
    expect(cfg.activeTargetIdHeaded).toBe("")
    expect(cfg.activeTargetIdHeadless).toBe("lp")
    expect(cfg.activeTargetId).toBe("lp")
    expect(cfg.activationSource).toBe("legacy")
  })

  it("projects the split slots back onto the legacy alias (headed first)", () => {
    const cfg = resolveConfig({ links: [desktop, windowless], activeTargetId: "", activeTargetIdHeaded: "desk", activeTargetIdHeadless: "lp" })
    expect(cfg.activeTargetId).toBe("desk")
    expect(cfg.activationSource).toBe("split")
  })

  it("keeps a headless-only split write usable after the writer clears the alias", () => {
    const cfg = resolveConfig({ links: [windowless], activeTargetId: "", activeTargetIdHeadless: "lp" })
    expect(cfg.activeTargetId).toBe("lp")
    expect(cfg.activeTargetIdHeaded).toBe("")
    expect(cfg.activeTargetIdHeadless).toBe("lp")
    expect(cfg.activationSource).toBe("split")
  })

  it("leaves the other side derived when only one slot is written", () => {
    const cfg = resolveConfig({ links: [desktop], activeTargetIdHeaded: "desk" })
    expect(cfg.activeTargetIdHeaded).toBe("desk")
    expect(cfg.activeTargetIdHeadless).toBe("")
    expect(cfg.activationSource).toBe("split")
  })
})
})

describe("cdpBackstopScreenshot plumbing (#59)", () => {
  it("is forwarded by the host captureConfig payload and accepted by the worker CastConfig defaults", async () => {
    const { readFileSync } = await import("node:fs");
    const server = readFileSync(new URL("../src/cast-server.ts", import.meta.url), "utf8");
    const worker = readFileSync(new URL("../src/worker/cdp-cast-worker.ts", import.meta.url), "utf8");
    expect(server).toContain("cdpBackstopScreenshot: cfg.cdpBackstopScreenshot === true,");
    expect(server).toContain("cdpBackstopScreenshot: boolean");
    expect(worker).toContain("cdpBackstopScreenshot: false");
    expect(worker).toContain("if (typeof input.cdpBackstopScreenshot === 'boolean') next.cdpBackstopScreenshot = input.cdpBackstopScreenshot");
    expect(worker).toContain("cdpBackstopScreenshot: boolean");
  });
});
