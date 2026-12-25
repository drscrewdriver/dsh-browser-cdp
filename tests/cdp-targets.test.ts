import { describe, it, expect } from "vitest";
import {
  normalizeEndpoint,
  sanitizeTargets,
  sanitizeLinks,
  coerceLink,
  EGO_CLI_KIND,
  findLink,
  findTarget,
  activeLink,
  activeTarget,
  upsertLink,
  removeTarget,
  moveTarget,
  probeEndpoint,
  decideAttach,
  refreshAttach,
  runtimeOfLink,
  createAttachCache,
  resolveEffectiveLink,
  linkResolution,
  currentWindowForm,
  resolveEffectiveLinkForConfig,
  attachMatchesLink,
  storedCliPath,
} from "../src/cdp-targets.ts";
import type { BrowserLink, CdpLink, EgoCliLink } from "../src/types.ts";

/** Narrow to a cdp link, or fail loudly — the union must not be papered over. */
function asCdp(link: BrowserLink | undefined): CdpLink {
  if (!link || link.kind !== "cdp") throw new Error(`expected a cdp link, got ${JSON.stringify(link)}`);
  return link;
}
/** Narrow to an ego-cli link, or fail loudly. */

const cdp = (id: string, endpoint: string, enabled = true): CdpLink => ({
  kind: "cdp", id, label: id, endpoint, enabled, note: "",
});

describe("normalizeEndpoint", () => {
  it("accepts an http endpoint and strips the trailing slash", () => {
    const r = normalizeEndpoint("http://127.0.0.1:9222/");
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.endpoint).toBe("http://127.0.0.1:9222");
      expect(r.scheme).toBe("http");
    }
  });

  it("accepts a direct ws endpoint", () => {
    const r = normalizeEndpoint("ws://127.0.0.1:9222/devtools/browser/abc");
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.scheme).toBe("ws");
  });

  it("rejects a bare host:port with an explicit code", () => {
    const r = normalizeEndpoint("127.0.0.1:9222");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("invalid-endpoint");
  });

  it("rejects a non-http(s)/ws(s) scheme", () => {
    const r = normalizeEndpoint("ftp://127.0.0.1:9222");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("invalid-scheme");
  });

  it("rejects an empty endpoint", () => {
    const r = normalizeEndpoint("   ");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("empty-endpoint");
  });
});

describe("sanitizeTargets", () => {
  it("drops entries with unusable endpoints and keeps valid ones", () => {
    const out = sanitizeTargets([
      { id: "a", label: "", endpoint: "http://127.0.0.1:9222", enabled: true },
      { id: "b", label: "", endpoint: "not-a-url", enabled: true },
      { endpoint: "ws://127.0.0.1:9222/x" },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]!.id).toBe("a");
    // the third entry (no id) got a generated id, so it survived
    expect(asCdp(out[1]).endpoint).toBe("ws://127.0.0.1:9222/x");
  });

  it("freshly assigns a duplicate id so ordering stays unambiguous", () => {
    const out = sanitizeTargets([
      { id: "dup", endpoint: "http://a:1", enabled: true },
      { id: "dup", endpoint: "http://b:2", enabled: true },
    ]);
    expect(out).toHaveLength(2);
    expect(out[0]!.id).toBe("dup");
    expect(out[1]!.id).not.toBe("dup");
  });

  it("returns an empty array for non-array input", () => {
    expect(sanitizeTargets(undefined)).toEqual([]);
    expect(sanitizeTargets("nope")).toEqual([]);
  });

  it("heals a stored useSdkPath:false ego-cli row to true (harness always on)", () => {
    // v1.7.1-rc.5: the panel used to bake useSdkPath:false into new CLI rows,
    // and the native CLI without the harness dies with `taskSpaces is not
    // defined` on every call. The toggle is gone; reads heal any stored false.
    const healed = sanitizeTargets([{ kind: "ego-cli", id: "cli", label: "", cliPath: "/ego/ego-browser", useSdkPath: false, enabled: true }]);
    expect((healed[0] as EgoCliLink).useSdkPath).toBe(true); // stored false healed
    const absent = sanitizeTargets([{ kind: "ego-cli", id: "cli", label: "", cliPath: "/ego/ego-browser", enabled: true }]);
    expect((absent[0] as EgoCliLink).useSdkPath).toBe(true); // absent field healed too
  });
});

describe("link helpers", () => {
  const targets: BrowserLink[] = [
    { kind: "cdp", id: "a", label: "Alpha", endpoint: "http://a:1", enabled: true, note: "" },
    { kind: "cdp", id: "b", label: "Beta", endpoint: "http://b:2", enabled: false, note: "" },
  ];

  it("findTarget returns null for empty id", () => {
    expect(findTarget(targets, "")).toBeNull();
    expect(findTarget(targets, "a")!.label).toBe("Alpha");
    expect(findLink(targets, "b")!.id).toBe("b");
  });

  it("activeTarget ignores disabled entries even when pointed at", () => {
    expect(activeTarget(targets, "b")).toBeNull();
    expect(activeTarget(targets, "a")!.id).toBe("a");
    expect(activeLink(targets, "a")!.id).toBe("a");
  });

  it("upsertLink appends a new entry and replaces an existing one", () => {
    const added = upsertLink(targets, { kind: "cdp" as const, endpoint: "http://c:3", enabled: true });
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.links).toHaveLength(3);
    const replaced = upsertLink(targets, { id: "a", endpoint: "http://a:999", enabled: true });
    expect(replaced.ok).toBe(true);
    if (!replaced.ok) return;
    expect(asCdp(replaced.links.find((t) => t.id === "a")).endpoint).toBe("http://a:999");
  });

  it("removeTarget drops by id", () => {
    expect(removeTarget(targets, "a")).toHaveLength(1);
  });

  it("moveTarget reorders within bounds", () => {
    const moved = moveTarget(targets, "b", -1);
    expect(moved[0]!.id).toBe("b");
    // out-of-range move is a no-op
    expect(moveTarget(targets, "a", -1)[0]!.id).toBe("a");
  });
});

describe("probeEndpoint (injectable fetch)", () => {
  const fakeFetch = (json: unknown, status = 200) =>
    async (_url: string, _init: { signal: AbortSignal }) => ({
      ok: status >= 200 && status < 300,
      status,
      json: async () => json,
    });

  it("resolves a ws endpoint directly without a network call", async () => {
    const out = await probeEndpoint("ws://127.0.0.1:9222/x", { fetchVersion: fakeFetch({}) });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.code).toBe("ok");
  });

  it("discovers webSocketDebuggerUrl from /json/version", async () => {
    const out = await probeEndpoint("http://127.0.0.1:9222", {
      fetchVersion: fakeFetch({ webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/browser/zzz" }),
    });
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.wsUrl).toBe("ws://127.0.0.1:9222/devtools/browser/zzz");
  });

  it("recognizes the engine from the Browser field (Lightpanda backend)", async () => {
    const lp = await probeEndpoint("http://127.0.0.1:9222", {
      fetchVersion: fakeFetch({ webSocketDebuggerUrl: "ws://x/", Browser: "Lightpanda/0.4.1" }),
    });
    expect(lp.ok).toBe(true);
    if (lp.ok) expect(lp.engine).toBe("lightpanda");
    const chrome = await probeEndpoint("http://127.0.0.1:9222", {
      fetchVersion: fakeFetch({ webSocketDebuggerUrl: "ws://x/", Browser: "Chrome/153.0.0.0" }),
    });
    if (chrome.ok) expect(chrome.engine).toBe("chrome");
    const anonymous = await probeEndpoint("http://127.0.0.1:9222", {
      fetchVersion: fakeFetch({ webSocketDebuggerUrl: "ws://x/" }),
    });
    if (anonymous.ok) expect(anonymous.engine).toBe("unknown");
  });

  it("reports http-status on a non-200 response", async () => {
    const out = await probeEndpoint("http://127.0.0.1:9222", { fetchVersion: fakeFetch({}, 404) });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.code).toBe("http-status");
  });

  it("reports no-ws-url when the endpoint is not a DevTools endpoint", async () => {
    const out = await probeEndpoint("http://127.0.0.1:9222", { fetchVersion: fakeFetch({}) });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.code).toBe("no-ws-url");
  });

  it("reports probe-timeout when the fetch rejects with a timeout", async () => {
    const timeout = new Error("timeout");
    timeout.name = "TimeoutError";
    const out = await probeEndpoint("http://127.0.0.1:9222", {
      timeoutMs: 50,
      fetchVersion: async () => {
        throw timeout;
      },
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.code).toBe("probe-timeout");
  });

  it("never touches a wall clock (now is injected)", async () => {
    let nowCalls = 0;
    const out = await probeEndpoint("ws://127.0.0.1:9222/x", {
      now: () => {
        nowCalls++;
        return 1000;
      },
    });
    expect(out.ok).toBe(true);
    expect(nowCalls).toBeGreaterThan(0);
  });
});

describe("decideAttach", () => {
  const base = {
    mode: "auto" as const,
    hasActive: true,
    status: "ready" as const,
    wsUrl: "ws://x/y",
    code: "",
    message: "",
    allowLocalFallback: false,
    localLauncherReady: false,
  };

  it("injects the ws url when resolved and ready", () => {
    const d = decideAttach(base);
    expect(d.kind).toBe("inject");
  });

  it("never silently falls back — errors when no active target", () => {
    const d = decideAttach({ ...base, hasActive: false });
    expect(d.kind).toBe("error");
  });

  it("hands the managed launcher's endpoint to the runtime when it is up", () => {
    // issue #14 follow-up: local mode used to answer `local` unconditionally,
    // so EGO_LINUX_CDP_URL was never written and the runtime cold-started a
    // SECOND Chrome next to the launcher's instance.
    const d = decideAttach({ ...base, mode: "local" });
    expect(d).toEqual({ kind: "inject", wsUrl: "ws://x/y", targetId: "", source: "local" });
  });

  it("passes through to local control in local mode while nothing is up yet", () => {
    const d = decideAttach({ ...base, mode: "local", status: "idle", wsUrl: "" });
    expect(d.kind).toBe("local");
  });

  it("errors instead of local-launching when the endpoint is unreachable", () => {
    const d = decideAttach({
      ...base,
      status: "unreachable",
      code: "no-ws-url",
      message: "no webSocketDebuggerUrl",
      allowLocalFallback: true, // launcher still not ready → explicit error
    });
    expect(d.kind).toBe("error");
  });
});

describe("refreshAttach + cache", () => {
  it("probes the activated target and publishes ready state", async () => {
    const cache = createAttachCache();
    const targets: BrowserLink[] = [{ kind: "cdp", id: "a", label: "A", endpoint: "http://a:1", enabled: true, note: "" }];
    const out = await refreshAttach({
      targets,
      activeTargetId: "a",
      mode: "auto",
      cache,
      fetchVersion: async () => ({ ok: true, status: 200, json: async () => ({ webSocketDebuggerUrl: "ws://a:1/b" }) }),
      now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.wsUrl).toBe("ws://a:1/b");
    expect(cache.get().status).toBe("ready");
  });

  it("publishes no-active when nothing is activated", async () => {
    const cache = createAttachCache();
    const out = await refreshAttach({
      targets: [{ kind: "cdp" as const, id: "a", label: "A", endpoint: "http://a:1", enabled: true, note: "" }],
      activeTargetId: "",
      mode: "auto",
      cache,
      now: () => 0,
    });
    expect(out.status).toBe("no-active");
  });

  it("local mode short-circuits and clears any prior ws url", async () => {
    const cache = createAttachCache();
    cache.patch({ status: "ready", wsUrl: "ws://stale/b", linkId: "a", targetId: "", endpoint: "http://a:1" });
    const out = await refreshAttach({
      targets: [{ kind: "cdp" as const, id: "a", label: "A", endpoint: "http://a:1", enabled: true, note: "" }],
      activeTargetId: "a",
      mode: "local",
      cache,
      now: () => 0,
    });
    expect(out.status).toBe("local");
    expect(out.wsUrl).toBe("");
  });
});

// ── R7: the local ego CLI link kind ────────────────────────────────────────

const CLI_READY = "__BCDP_CLI_READY__";

/** Minimal injectable CLI IO: one CLI file, scripted run outcomes. */
function cliIo(options: {
  cliFile?: string;
  whichFile?: string;
  status?: string;
  heredoc?: { exitCode: number | null; stdout?: string; stderr?: string; spawnErrorCode?: string; timedOut?: boolean };
  heredocFor?: (argv: readonly string[]) => { exitCode: number | null; stdout?: string; stderr?: string };
  spawnCode?: string;
} = {}) {
  const cliFile = options.cliFile ?? "/usr/local/bin/ego-browser";
  const whichFile = options.whichFile ?? cliFile;
  const calls: Array<{ argv: readonly string[]; stdin: string }> = [];
  const io = {
    platform: "linux" as NodeJS.Platform,
    exists: (path: string) => path === cliFile,
    which: (name: string) => (name === "ego-browser" ? whichFile : ""),
    now: (() => { let t = 0; return () => (t += 5) })(),
    run: async (request: { argv: readonly string[]; stdin: string; timeoutMs: number }) => {
      calls.push({ argv: request.argv, stdin: request.stdin });
      if (options.spawnCode !== undefined) {
        return { exitCode: null, stdout: "", stderr: "spawn refused", spawnErrorCode: options.spawnCode, latencyMs: 1 };
      }
      if (request.stdin === "") {
        return { exitCode: 0, stdout: options.status ?? JSON.stringify({ running: true }), stderr: "", latencyMs: 2 };
      }
      const h = options.heredocFor ? options.heredocFor(request.argv) : (options.heredoc ?? { exitCode: 0, stdout: `${CLI_READY}\n` });
      return { exitCode: h.exitCode, stdout: h.stdout ?? "", stderr: h.stderr ?? "", latencyMs: 3, ...((h as { timedOut?: boolean }).timedOut ? { timedOut: true } : {}), ...((h as { spawnErrorCode?: string }).spawnErrorCode ? { spawnErrorCode: (h as { spawnErrorCode?: string }).spawnErrorCode } : {}) };
    },
  };
  return { io, calls };
}

const cliLink = (overrides: Partial<EgoCliLink> = {}): EgoCliLink => ({
  kind: "ego-cli", id: "cli", label: "Local CLI", cliPath: "", enabled: true, note: "", ...overrides,
});

describe("storedCliPath — legacy stored executable in label", () => {
  it("prefers an explicit cliPath over the label", () => {
    expect(storedCliPath({ cliPath: " /opt/ego/bin ", label: "C:\\old\\ego.exe" })).toBe("/opt/ego/bin");
  });

  it("accepts Windows drive, UNC and POSIX absolute paths stored in label", () => {
    expect(storedCliPath({ cliPath: "", label: "C:\\Users\\me\\ego-browser.exe" })).toBe("C:\\Users\\me\\ego-browser.exe");
    expect(storedCliPath({ cliPath: "", label: "\\\\server\\share\\ego-browser.exe" })).toBe("\\\\server\\share\\ego-browser.exe");
    expect(storedCliPath({ cliPath: "", label: " /opt/ego/ego-browser " })).toBe("/opt/ego/ego-browser");
  });

  it("never mistakes an ordinary display label for a CLI path", () => {
    expect(storedCliPath({ cliPath: "", label: "My Local CLI" })).toBe("");
    expect(storedCliPath({ cliPath: "   ", label: "ego-browser" })).toBe("");
  });
});

describe("R7 refreshAttach — ego-cli link", () => {
  it("reports ready with endpointSource cli and injects no ws url (A19)", async () => {
    const cache = createAttachCache();
    const { io: ioImpl } = cliIo();
    const out = await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache, cliIo: ioImpl as never, now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.endpointSource).toBe("cli");
    expect(out.linkKind).toBe(EGO_CLI_KIND);
    expect(out.wsUrl).toBe("");
    expect(out.endpoint).toBe("");
    expect(out.cliPath).toBe("/usr/local/bin/ego-browser");
    expect(out.cliShape).toBe("direct");
    // R1 — no opt-in, no injection.
    expect(out.sdkPath).toBe("");
  });

  // R1 — the P0 fix: the path the probe used must survive into AttachState so
  // `runEgoScript` can pass the same `--sdk-path` on every tool call.
  it("records sdkPath when the opt-in probe actually used it (R1)", async () => {
    const cache = createAttachCache();
    const { io: ioImpl } = cliIo({ heredoc: { exitCode: 0, stdout: `${CLI_READY} object object\n` } });
    const out = await refreshAttach({
      targets: [cliLink({ useSdkPath: true })], activeTargetId: "cli", mode: "auto", cache,
      cliIo: ioImpl as never, sdkPath: "/plugin/harness.js", now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.sdkPath).toBe("/plugin/harness.js");
  });

  it("uses a legacy absolute-path label as the explicit CLI, never the PATH/bundled fallback", async () => {
    const stored = "C:\\Users\\me\\ego-browser.exe";
    const fallback = "/usr/local/bin/ego-browser";
    const cache = createAttachCache();
    const { io: ioImpl, calls } = cliIo({ cliFile: stored, whichFile: fallback, status: JSON.stringify({ running: true }) });
    const out = await refreshAttach({
      targets: [cliLink({ label: stored, cliPath: "" })], activeTargetId: "cli", mode: "auto", cache,
      cliIo: ioImpl as never, bundledCli: "/bundle/ego-browser.mjs", now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.cliPath).toBe(stored);
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) expect(call.argv[0]).toBe(stored);
  });

  // R-1 — the probe fell back to the CLI's own harness (flag rejected), so the
  // tool path must NOT inject a flag the CLI does not accept.
  it("leaves sdkPath empty when the CLI rejects --sdk-path and the probe falls back (R-1)", async () => {
    const cache = createAttachCache();
    const { io: ioImpl } = cliIo({
      heredocFor: (argv) => (argv.includes("--sdk-path")
        ? { exitCode: 2, stdout: "", stderr: "unknown option '--sdk-path'" }
        : { exitCode: 0, stdout: `${CLI_READY} object object\n` }),
    });
    const out = await refreshAttach({
      targets: [cliLink({ useSdkPath: true })], activeTargetId: "cli", mode: "auto", cache,
      cliIo: ioImpl as never, sdkPath: "/plugin/harness.js", now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.message).toContain("does not support --sdk-path");
    expect(out.sdkPath).toBe("");
  });

  it("tags cli-launch when the CLI answers but its browser is down", async () => {
    const cache = createAttachCache();
    const { io: ioImpl } = cliIo({ status: JSON.stringify({ running: false }) });
    const out = await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache, cliIo: ioImpl as never, now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.endpointSource).toBe("cli-launch");
    expect(out.message).toContain("first call");
  });

  it("does NOT fall back to a local browser when the CLI is missing (A21)", async () => {
    const cache = createAttachCache();
    // Nothing on disk at all: no explicit file, no PATH entry, no bundled port.
    const { io: ioImpl } = cliIo({ cliFile: "" });
    const out = await refreshAttach({
      targets: [cliLink({ cliPath: "/nope/ego-browser" })], activeTargetId: "cli", mode: "auto", cache,
      cliIo: ioImpl as never,
      // An authorized fallback must still not be taken: the launcher is for a
      // dead CDP endpoint, not for a broken CLI link.
      fallback: { enabled: true, chromePath: "/x/chrome" },
      useLauncher: true,
      now: () => 0,
    });
    expect(out.status).toBe("unreachable");
    expect(out.code).toBe("cli-not-found");
    expect(out.code).not.toContain("fallback");
  });

  it("surfaces a probe failure code verbatim", async () => {
    const cache = createAttachCache();
    const { io: ioImpl } = cliIo({ heredoc: { exitCode: 1, stderr: "boom" } });
    const out = await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache, cliIo: ioImpl as never, now: () => 0,
    });
    expect(out).toMatchObject({ status: "unreachable", code: "cli-probe-failed" });
  });

  it("is NOT blocked by remoteEnabled=false — that switch is remote-only (A20)", async () => {
    const cache = createAttachCache();
    const { io: ioImpl } = cliIo();
    const out = await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache,
      cliIo: ioImpl as never, remoteEnabled: false, now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.code).toBe("");
  });

  it("still blocks a cdp link under remoteEnabled=false (A20 control)", async () => {
    const cache = createAttachCache();
    const out = await refreshAttach({
      targets: [cdp("a", "http://a:1")], activeTargetId: "a", mode: "auto", cache,
      remoteEnabled: false, now: () => 0,
    });
    expect(out).toMatchObject({ status: "no-active", code: "remote-disabled" });
  });

  it("says so explicitly when the host forgot to pass CLI IO", async () => {
    const cache = createAttachCache();
    const out = await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache, now: () => 0,
    });
    expect(out).toMatchObject({ status: "unreachable", code: "cli-io-missing" });
  });

  it("ignores a disabled ego-cli link (no probe is attempted)", async () => {
    const cache = createAttachCache();
    const { io: ioImpl, calls } = cliIo();
    const out = await refreshAttach({
      targets: [cliLink({ enabled: false })], activeTargetId: "cli", mode: "auto", cache, cliIo: ioImpl as never, now: () => 0,
    });
    expect(out).toMatchObject({ status: "no-active", code: "no-active-target" });
    expect(calls).toHaveLength(0);
  });
});

describe("R7 decideAttach", () => {
  const base = {
    mode: "auto" as const, hasActive: true, status: "ready" as const, wsUrl: "",
    code: "", message: "", allowLocalFallback: false, localLauncherReady: true,
  };

  it("hands a ready browser-owning CLI link straight to the CLI", () => {
    const out = decideAttach({ ...base, ownsBrowser: true, message: "local ego CLI ready" });
    expect(out).toEqual({ kind: "cli", message: "local ego CLI ready" });
  });

  it("refuses cdpMode=remote with a browser-owning link (A18)", () => {
    const out = decideAttach({ ...base, mode: "remote", ownsBrowser: true });
    expect(out).toMatchObject({ kind: "error", code: "mode-kind-mismatch" });
  });

  it("reports the probe failure instead of pretending to be ready", () => {
    const out = decideAttach({ ...base, status: "unreachable", ownsBrowser: true, code: "cli-not-found", message: "no CLI" });
    expect(out).toMatchObject({ kind: "error", code: "cli-not-found", message: "no CLI" });
  });

  it("keeps the cli link usable while remoteEnabled is off (A20)", () => {
    const out = decideAttach({ ...base, ownsBrowser: true, remoteDisabled: true });
    expect(out.kind).toBe("cli");
  });

  it("leaves cdpMode=local in charge regardless of the active kind", () => {
    const out = decideAttach({ ...base, mode: "local", ownsBrowser: true });
    expect(out.kind).toBe("local");
  });

  it("still demands an activation for cdp links", () => {
    const out = decideAttach({ ...base, hasActive: false });
    expect(out).toMatchObject({ kind: "error", code: "no-active-target" });
  });
});

describe("lightpanda kind (managed serve singleton)", () => {
  const lpRow = (id: string, servePath = "") => ({ kind: "lightpanda", id, label: "", servePath, enabled: true, note: "" });
  it("coerceLink keeps the row and sanitizeLinks keeps only the FIRST lightpanda row", () => {
    const r = sanitizeLinks([lpRow("a"), lpRow("b"), "junk", { kind: "cdp", id: "c", endpoint: "http://x:1", enabled: true, note: "" }]);
    expect(r.links.map((l) => l.id)).toEqual(["a", "c"]); // a=singleton survivor, cdp row untouched
    expect(r.links[0]!.kind).toBe("lightpanda");
    expect(r.droppedLightpanda).toBe(1);
    expect(r.droppedInvalid).toBe(1);
  });
  it("upsertLink refuses a second lightpanda row with a structured code", () => {
    const links = sanitizeLinks([lpRow("only")]).links;
    const added = upsertLink(links, { kind: "lightpanda", servePath: "" });
    expect(added.ok).toBe(false);
    if (!added.ok) expect(added.code).toBe("lightpanda-already-exists");
  });
});

describe("moli kind (managed serve singleton + layout normalization)", () => {
  const moliRow = (id: string, extra: Record<string, unknown> = {}) => ({ kind: "moli", id, label: "", servePath: "", storageDir: "", layout: "mock", enabled: true, note: "", ...extra })
  it("coerceLink keeps an auto-resolve row and defaults layout to mock", () => {
    const link = coerceLink({ kind: "moli", id: "m", enabled: true, note: "" }) as { kind: string; layout: string; servePath: string }
    expect(link.kind).toBe("moli")
    // An EMPTY servePath is legal (auto-resolve), exactly like lightpanda/obscura.
    expect(link.servePath).toBe("")
    // A missing/garbage layout must not become a pixel-capable projection.
    expect(link.layout).toBe("mock")
    expect((coerceLink({ kind: "moli", id: "m2", enabled: true, note: "", layout: "bogus" }) as { layout: string }).layout).toBe("mock")
    expect((coerceLink({ kind: "moli", id: "m3", enabled: true, note: "", layout: "lazy" }) as { layout: string }).layout).toBe("lazy")
  })
  it("sanitizeLinks keeps only the FIRST moli row and counts the drop", () => {
    const r = sanitizeLinks([moliRow("a"), moliRow("b")])
    expect(r.links.map((l) => l.id)).toEqual(["a"])
    expect(r.droppedMoli).toBe(1)
  })
  it("upsertLink refuses a second moli row with a structured code", () => {
    const links = sanitizeLinks([moliRow("only")]).links
    const added = upsertLink(links, { kind: "moli", servePath: "" })
    expect(added.ok).toBe(false)
    if (!added.ok) expect(added.code).toBe("moli-already-exists")
  })
})

// ── probe cold-start gate (config allowProbeColdStart) ──────────────────────// The heredoc probe rides `<cli> nodejs`, whose runtime-init side effect is
// cold-starting the backing browser. With `cliProbeColdStart: false` the
// plugin-mount probe must never pop that window.

describe("refreshAttach — probe cold-start gate", () => {
  it("skips the browser-launching heredoc when the gate is off and the browser is down", async () => {
    const cache = createAttachCache();
    const { io: ioImpl, calls } = cliIo({ status: JSON.stringify({ running: false }) });
    const out = await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache,
      cliIo: ioImpl as never, cliProbeColdStart: false, now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.endpointSource).toBe("cli-launch");
    expect(out.message).toContain("first call");
    // Only the read-only --status round-trip ran; the heredoc never did.
    expect(calls).toHaveLength(1);
    expect(calls[0]!.stdin).toBe("");
  });

  it("keeps sdkPath injection on a gate-skipped probe (no warning is raised)", async () => {
    const cache = createAttachCache();
    const { io: ioImpl } = cliIo({ status: JSON.stringify({ running: false }) });
    const out = await refreshAttach({
      targets: [cliLink({ useSdkPath: true })], activeTargetId: "cli", mode: "auto", cache,
      cliIo: ioImpl as never, sdkPath: "/plugin/harness.js", cliProbeColdStart: false, now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.sdkPath).toBe("/plugin/harness.js");
  });

  it("names the gate in the message when --status cannot answer and the probe was skipped", async () => {
    const cache = createAttachCache();
    // status: "" → exit 0 with empty output → parse fails → running undefined → skip.
    const { io: ioImpl } = cliIo({ status: "" });
    const out = await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache,
      cliIo: ioImpl as never, cliProbeColdStart: false, now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(out.endpointSource).toBe("cli");
    expect(out.message).toContain("allowProbeColdStart");
  });

  it("runs the heredoc when the gate is on and the browser is down (historical behaviour)", async () => {
    const cache = createAttachCache();
    const { io: ioImpl, calls } = cliIo({ status: JSON.stringify({ running: false }) });
    const out = await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache,
      cliIo: ioImpl as never, cliProbeColdStart: true, now: () => 0,
    });
    expect(out.status).toBe("ready");
    expect(calls).toHaveLength(2);
  });
});

// ── channel re-confirmation on links events (fix: stale ego-cli routing) ────
// Regression: refreshAttach used to spread `previous` into the new base, so
// an ego-cli link that had EVER been probed ready left linkKind/cliPath/
// cliShape/endpointSource stuck in the cache. Every later attach — after the
// user disabled ego, switched activation, reordered, added or removed links —
// still spawned the ego CLI and never injected the CDP endpoint.

describe("resolveEffectiveLink", () => {
  const links = [
    cliLink(),
    cdp("a", "http://a:1"),
    cdp("b", "http://b:2"),
  ];

  it("the activated entry wins while it is enabled", () => {
    const out = resolveEffectiveLink(links, "b");
    expect(out?.link.id).toBe("b");
    expect(out?.reason).toBe("activated");
    expect(out?.demotedId).toBeUndefined();
  });

  it("a disabled activation falls back to the FIRST enabled link in order", () => {
    const out = resolveEffectiveLink([cliLink({ enabled: false }), cdp("a", "http://a:1"), cdp("b", "http://b:2")], "cli");
    expect(out?.link.id).toBe("a");
    expect(out?.reason).toBe("form-fallback");
    expect(out?.demotedId).toBe("cli");
  });

  it("reorder decides the fallback (sequence order IS the priority order)", () => {
    const reordered = [cdp("b", "http://b:2"), cdp("a", "http://a:1")];
    const out = resolveEffectiveLink(reordered, "gone");
    expect(out?.link.id).toBe("b");
    expect(out?.reason).toBe("form-fallback");
  });

  it("a deleted activation falls back; an empty activation does NOT adopt a link", () => {
    expect(resolveEffectiveLink([cdp("a", "http://a:1")], "deleted-id")?.link.id).toBe("a");
    expect(resolveEffectiveLink([cdp("a", "http://a:1")], "")).toBeNull();
  });

  it("no enabled link at all means no channel", () => {
    expect(resolveEffectiveLink([cliLink({ enabled: false }), cdp("a", "http://a:1", false)], "cli")).toBeNull();
  });
});

describe("attachMatchesLink", () => {
  it("requires the same linkId, and for a cdp link the same endpoint", () => {
    const link = cdp("a", "http://a:1");
    expect(attachMatchesLink({ status: "ready", mode: "auto", linkId: "a", targetId: "", endpoint: "http://a:1", wsUrl: "ws://a:1/b", code: "", message: "", latencyMs: 0, resolvedAt: 0 }, link)).toBe(true);
    expect(attachMatchesLink({ status: "ready", mode: "auto", linkId: "a", targetId: "", endpoint: "http://edited:9", wsUrl: "", code: "", message: "", latencyMs: 0, resolvedAt: 0 }, link)).toBe(false);
    expect(attachMatchesLink({ status: "ready", mode: "auto", linkId: "other", targetId: "", endpoint: "http://a:1", wsUrl: "", code: "", message: "", latencyMs: 0, resolvedAt: 0 }, link)).toBe(false);
    // Singleton kinds are keyed by id alone.
    expect(attachMatchesLink({ status: "ready", mode: "auto", linkId: "cli", targetId: "", endpoint: "", wsUrl: "", code: "", message: "", latencyMs: 0, resolvedAt: 0 }, cliLink())).toBe(true);
  });

  // Issue #16: targetId is a real CDP page target id (worker auto-picks when
  // ''), NOT the cache row's owner key — ownership is decided by linkId alone.
  it("linkId decides ownership; targetId does not participate", () => {
    const link = cdp("a", "http://a:1");
    expect(attachMatchesLink({ status: "ready", mode: "auto", linkId: "a", targetId: "0123abcd0123abcd0123abcd0123abcd", endpoint: "http://a:1", wsUrl: "ws://a:1/b", code: "", message: "", latencyMs: 0, resolvedAt: 0 }, link)).toBe(true);
    expect(attachMatchesLink({ status: "ready", mode: "auto", linkId: "b", targetId: "a", endpoint: "http://a:1", wsUrl: "ws://a:1/b", code: "", message: "", latencyMs: 0, resolvedAt: 0 }, link)).toBe(false);
    expect(attachMatchesLink({ status: "ready", mode: "auto", linkId: "", targetId: "a", endpoint: "http://a:1", wsUrl: "", code: "", message: "", latencyMs: 0, resolvedAt: 0 }, link)).toBe(false);
  });
});

describe("refreshAttach re-derives routing on links events", () => {
  const fetchCdpOk = async () => ({
    ok: true, status: 200,
    json: async () => ({ webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/browser/zzz", Browser: "Chrome/153.0.0.0" }),
  });

  /** How src/index.ts decides the next call: effective link feeds the kind. */
  const runtimeDecision = (attach: ReturnType<ReturnType<typeof createAttachCache>["get"]>, links: import("../src/types.ts").BrowserLink[], activeTargetId: string) => {
    const effective = resolveEffectiveLink(links, activeTargetId);
    return decideAttach({
      mode: "auto",
      hasActive: effective !== null,
      status: attach.status,
      wsUrl: attach.wsUrl,
      code: attach.code,
      message: attach.message,
      allowLocalFallback: false,
      remoteDisabled: false,
      ...(effective
        ? {
            ownsBrowser: runtimeOfLink(effective.link)?.ownsUserBrowser === true,
            injectsEndpoint: runtimeOfLink(effective.link)?.injectsEndpoint === true,
          }
        : {}),
      localLauncherReady: true,
    });
  };

  it("clears ego-cli routing after activation switches to a cdp endpoint (the P0)", async () => {
    const cache = createAttachCache();
    // Phase 1 — ego-cli activated and probed ready.
    await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache,
      cliIo: cliIo().io as never, now: () => 0,
    });
    expect(cache.get().linkKind).toBe(EGO_CLI_KIND);

    // Phase 2 — disable ego, activate the cdp endpoint (the user's switches).
    const links = [cliLink({ enabled: false }), cdp("a", "http://127.0.0.1:9222")];
    const out = await refreshAttach({
      targets: links, activeTargetId: "a", mode: "auto", cache,
      fetchVersion: fetchCdpOk, now: () => 1,
    });
    expect(out.status).toBe("ready");
    expect(out.wsUrl).toBe("ws://127.0.0.1:9222/devtools/browser/zzz");
    // The routing fields are GONE, not inherited from the ego-cli pass.
    expect(out.linkKind).toBeUndefined();
    expect(out.cliPath).toBeUndefined();
    expect(out.cliShape).toBeUndefined();
    expect(out.sdkPath ?? "").toBe("");
    expect(out.endpointSource).toBe("remote");
    // And the next call attaches to the endpoint instead of the ego CLI.
    const decision = runtimeDecision(cache.get(), links, "a");
    expect(decision).toMatchObject({ kind: "inject", wsUrl: "ws://127.0.0.1:9222/devtools/browser/zzz" });
  });

  it("disabled ego-cli with a dangling activation probes the priority fallback instead", async () => {
    const cache = createAttachCache();
    await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache,
      cliIo: cliIo().io as never, now: () => 0,
    });
    // User only flips ego's enabled switch — activation still points at it.
    const links = [cliLink({ enabled: false }), cdp("a", "http://127.0.0.1:9222")];
    const out = await refreshAttach({
      targets: links, activeTargetId: "cli", mode: "auto", cache,
      fetchVersion: fetchCdpOk, now: () => 1,
    });
    expect(out.status).toBe("ready");
    expect(out.linkId).toBe("a");
    expect(out.targetId).toBe("");
    expect(out.endpoint).toBe("http://127.0.0.1:9222");
    const decision = runtimeDecision(cache.get(), links, "cli");
    expect(decision).toMatchObject({ kind: "inject" });
  });

  it("deleting the activated link re-confirms the next link in order", async () => {
    const cache = createAttachCache();
    await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache,
      cliIo: cliIo().io as never, now: () => 0,
    });
    const links = [cdp("a", "http://127.0.0.1:9222")]; // ego row deleted outright
    const out = await refreshAttach({
      targets: links, activeTargetId: "cli", mode: "auto", cache,
      fetchVersion: fetchCdpOk, now: () => 1,
    });
    expect(out.status).toBe("ready");
    expect(out.linkId).toBe("a");
    expect(out.targetId).toBe("");
    const decision = runtimeDecision(cache.get(), links, "cli");
    expect(decision).toMatchObject({ kind: "inject" });
  });

  it("everything disabled leaves a CLEAN no-active row (no stale kind fields)", async () => {
    const cache = createAttachCache();
    await refreshAttach({
      targets: [cliLink()], activeTargetId: "cli", mode: "auto", cache,
      cliIo: cliIo().io as never, now: () => 0,
    });
    const out = await refreshAttach({
      targets: [cliLink({ enabled: false })], activeTargetId: "cli", mode: "auto", cache,
      cliIo: cliIo().io as never, now: () => 1,
    });
    expect(out.status).toBe("no-active");
    expect(out.linkKind).toBeUndefined();
    expect(out.cliPath).toBeUndefined();
    expect(out.message).toContain("disabled or gone");
  });

  it("a stale cache describing the previous owner never answers for the new one", () => {
    // The in-flight window: settings changed, refresh not landed yet.
    const stale: import("../src/cdp-targets.ts").AttachState = {
      status: "ready", mode: "auto", targetId: "cli",
      endpoint: "", wsUrl: "", linkKind: EGO_CLI_KIND,
      cliPath: "/usr/local/bin/ego-browser", cliShape: "direct",
      code: "", message: "local ego CLI ready", latencyMs: 1, resolvedAt: 1,
    };
    const links = [cliLink({ enabled: false }), cdp("a", "http://127.0.0.1:9222")];
    const effective = resolveEffectiveLink(links, "a")!;
    expect(effective.link.kind).toBe("cdp");
    // The scoped-view rule: a cache row for another link is discarded.
    expect(attachMatchesLink({ ...stale, endpoint: "" }, effective.link)).toBe(false);
  });
});

/**
 * A remote attach that cannot be reached must NOT quietly become a local
 * browser. The one authorized path (allowLocalFallback) is opt-in and stays
 * opt-in; this pins the default. Behaviourally that means: unreachable endpoint
 * → `unreachable`, never `endpointSource: 'local-fallback'`.
 */
describe("refreshAttach — no silent local fallback", () => {
  it("keeps a dead remote endpoint dead when allowLocalFallback is off", async () => {
    const cache = createAttachCache();
    const out = await refreshAttach({
      targets: [{ id: "a", kind: "cdp", label: "A", endpoint: "http://127.0.0.1:1", enabled: true, note: "" }],
      activeTargetId: "a",
      mode: "auto",
      cache,
      fallback: { enabled: false },
      now: () => 0,
      // No network in tests: the endpoint simply does not answer.
      fetchVersion: async () => { throw new Error("ECONNREFUSED") },
    } as never);
    expect(out.status).toBe("unreachable");
    expect(out.endpointSource).not.toBe("local-fallback");
    expect(out.endpointSource).not.toBe("local-launch");
    expect(out.wsUrl).toBe("");
  });
});

/**
 * The tabbit branch used to answer `ready` without looking at anything, so a
 * machine without the CLI looked healthy until the first real tool call failed.
 */
describe("refreshAttach — tabbit readiness is an answer, not a constant", () => {
  type Probe = (link: { cliPath: string }) => { ok: boolean; cliPath?: string; code?: string; message?: string };
  const refreshTabbit = (probe?: Probe) =>
    refreshAttach({
      targets: [{ id: "tb", kind: "tabbit-cli", label: "Tabbit", enabled: true, cliPath: "" } as never],
      activeTargetId: "tb",
      mode: "auto",
      cache: createAttachCache(),
      ...(probe === undefined ? {} : { tabbitProbe: probe as never }),
    } as never);

  it("a missing CLI is unreachable with an actionable code", async () => {
    const out = await refreshTabbit(() => ({ ok: false, code: "tabbit-cli-missing", message: "explicit path not found" }));
    expect(out).toMatchObject({ status: "unreachable", code: "tabbit-cli-missing", linkKind: "tabbit-cli" });
  });

  it("a present CLI is ready and carries the resolved path", async () => {
    const out = await refreshTabbit(() => ({ ok: true, cliPath: "/opt/tabbit-cli" }));
    expect(out).toMatchObject({ status: "ready", cliPath: "/opt/tabbit-cli" });
  });

  it("no probe callback keeps the legacy assumption (fixtures that never configure tabbit)", async () => {
    const out = await refreshTabbit();
    expect(out.status).toBe("ready");
  });
});

/**
 * Issue #22 M-C — a failed local launch may MENTION a live browser.json
 * instance, but must never re-route to it. Routing authority stays with the
 * launcher in cdpMode=local (worker/endpoint-authority.ts contract).
 */
describe("refreshAttach — local failure hints without re-routing (issue #22 M-C)", () => {
  /** Failing launcher IO: the spawn never answers on the port. */
  function deadLauncherIo() {
    const state: Record<string, string> = {}
    return {
      exists: (p: string) => p === '/x/chrome' || p.endsWith('chrome.exe') || p in state,
      readFile: (p: string) => state[p],
      writeFile: (p: string, d: string) => { state[p] = d },
      removeFile: (p: string) => { delete state[p] },
      isAlive: () => false,
      killTree: () => undefined,
      spawn: () => ({ pid: 4242 }),
      fetchVersion: async () => ({ ok: false }),
      now: (() => { let t = 1000; return () => (t += 400) })(),
      sleep: async () => undefined,
      makePort: async () => 9222,
      euid: () => 0,
      env: () => ({}),
    }
  }

  it("appends the live port to the failure message", async () => {
    const out = await refreshAttach({
      targets: [], activeTargetId: "", mode: "local", cache: createAttachCache(),
      fallback: { enabled: true, chromePath: "/x/chrome" },
      useLauncher: true,
      launcherIo: deadLauncherIo(),
      liveInstancePort: () => 41234,
      now: () => 0,
    } as never)
    expect(out.status).toBe("unreachable")
    expect(out.message).toContain("41234")
    expect(out.message).toContain("remote")
  })

  it("keeps the endpoint empty — the hint never becomes a route", async () => {
    const out = await refreshAttach({
      targets: [], activeTargetId: "", mode: "local", cache: createAttachCache(),
      fallback: { enabled: true, chromePath: "/x/chrome" },
      useLauncher: true,
      launcherIo: deadLauncherIo(),
      liveInstancePort: () => 41234,
      now: () => 0,
    } as never)
    expect(out.endpoint).toBe("")
    expect(out.wsUrl).toBe("")
    expect(out.endpointSource).not.toBe("local-fallback")
    expect(out.endpointSource).not.toBe("local-launch")
  })

  it("says nothing extra when no instance is live", async () => {
    const out = await refreshAttach({
      targets: [], activeTargetId: "", mode: "local", cache: createAttachCache(),
      fallback: { enabled: true, chromePath: "/x/chrome" },
      useLauncher: true,
      launcherIo: deadLauncherIo(),
      liveInstancePort: () => null,
      now: () => 0,
    } as never)
    expect(out.message).not.toContain("another browser instance")
  })

  it("survives a probe that throws (the launch failure must not be masked)", async () => {
    const out = await refreshAttach({
      targets: [], activeTargetId: "", mode: "local", cache: createAttachCache(),
      fallback: { enabled: true, chromePath: "/x/chrome" },
      useLauncher: true,
      launcherIo: deadLauncherIo(),
      liveInstancePort: () => { throw new Error("boom") },
      now: () => 0,
    } as never)
    expect(out.status).toBe("unreachable")
    // The launch failure survives verbatim: the throwing probe added no advice.
    expect(out.message).toContain("exited before opening the debugging port")
  })
})
describe("window-form resolution (T5 / spec P1-B)", () => {
  const lpRow = (id: string, enabled = true): BrowserLink => ({ kind: "lightpanda", id, label: id, servePath: "", enabled, note: "" } as BrowserLink);
  const shellRow = (id: string): BrowserLink => ({ kind: "cdp", id, label: id, endpoint: "http://s:1", enabled: true, note: "", windows: ["headless-shell"] } as BrowserLink);

  it("a headed reservation only ever yields a headed-capable link", () => {
    const links = [lpRow("lp"), cdp("desk", "http://d:1")];
    const out = resolveEffectiveLink(links, { activeTargetIdHeaded: "desk", activeTargetIdHeadless: "lp" }, "headed");
    expect(out?.link.id).toBe("desk");
    expect(out?.reason).toBe("activated");
    expect(out?.form).toBe("headed");
  });

  it("a headless reservation only ever yields a headless-capable link", () => {
    const links = [lpRow("lp"), cdp("desk", "http://d:1")];
    const out = resolveEffectiveLink(links, { activeTargetIdHeaded: "desk", activeTargetIdHeadless: "lp" }, "headless");
    expect(out?.link.id).toBe("lp");
    expect(out?.form).toBe("headless");
  });

  it("NO cross-form fallback: an empty headed column reports no-link-for-form", () => {
    const links = [lpRow("lp"), shellRow("shell")];
    const r = linkResolution(links, { activeTargetIdHeaded: "lp" }, "headed");
    // 'lp' is activated for headed but cannot serve it; nothing else can either.
    expect(r.effective).toBeNull();
    expect(r.reason).toBe("no-link-for-form");
    expect(r.excluded).toEqual([
      { id: "lp", why: "form" },
      { id: "shell", why: "form" },
    ]);
  });

  it("a wrong-form activation falls back WITHIN the form, never across it", () => {
    const links = [lpRow("lp"), cdp("desk", "http://d:1")];
    const r = linkResolution(links, { activeTargetIdHeaded: "lp" }, "headed");
    expect(r.effective?.link.id).toBe("desk");
    expect(r.reason).toBe("form-fallback");
    expect(r.effective?.demotedId).toBe("lp");
    expect(r.excluded).toContainEqual({ id: "lp", why: "form" });
  });

  it("legacy single id projects onto both columns; empty activation stays off", () => {
    const links = [cdp("desk", "http://d:1")];
    expect(resolveEffectiveLink(links, "desk", "headed")?.link.id).toBe("desk");
    expect(resolveEffectiveLink(links, "desk", "headless")?.link.id).toBe("desk");
    expect(linkResolution(links, "", "headed").reason).toBe("nothing-activated");
    expect(linkResolution(links, "", "headed").effective).toBeNull();
  });

  it("excluded carries a why for every skipped row (disabled and wrong form)", () => {
    const links = [cliLink({ enabled: false }), lpRow("lp"), cdp("desk", "http://d:1")];
    const r = linkResolution(links, { activeTargetIdHeaded: "cli" }, "headed");
    expect(r.effective?.link.id).toBe("desk");
    expect(r.excluded).toEqual([
      { id: "cli", why: "disabled" },
      { id: "lp", why: "form" },
    ]);
  });

  it("currentWindowForm maps the three-state setting, and the shell opt-in narrows", () => {
    expect(currentWindowForm({ headlessMode: "headed" })).toBe("headed");
    expect(currentWindowForm({ headlessMode: "headless" })).toBe("headless");
    // auto owns the HEADED column; its second pass is a separate explicit step.
    expect(currentWindowForm({ headlessMode: "auto" })).toBe("headed");
    const lpOnly: BrowserLink[] = [lpRow("lp")];
    expect(resolveEffectiveLinkForConfig(lpOnly, { headlessMode: "auto", activeTargetId: "lp" })?.link.id).toBe("lp");
    expect(resolveEffectiveLinkForConfig(lpOnly, { headlessMode: "headed", activeTargetId: "lp" })).toBeNull();
    expect(currentWindowForm({ headlessMode: "headless", headlessShell: true })).toBe("headless-shell");
  });
});
