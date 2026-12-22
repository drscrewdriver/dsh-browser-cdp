import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { createServer, type Server } from "node:http";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probeManagedLauncherPort } from "../runtime/ego-linux/src/chrome.mjs";
import { localBrowserRecord, localBrowserInfo } from "../src/cdp/launcher.ts";

// One task must not open two Chromes.
//
// The plugin host launches a managed browser and records it in launcher.json;
// the vendored runtime keeps its OWN record in browser.json. When the host's
// endpoint is not injected the two never meet, the runtime cold-starts a
// second Chrome on a different profile, and the user sees two windows while the
// tools drive the one the panel is not showing. Measured on this machine:
// launcher.json pid gone + port refused, browser.json pid alive on another port.

const WS = "ws://127.0.0.1:1/devtools/browser/test";

describe("vendored runtime claims the host launcher (one browser, not two)", () => {
  let server: Server;
  let port = 0;
  let dir = "";
  let statePath = "";
  const original = process.env.EGO_LINUX_LAUNCHER_STATE;

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === "/json/version") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ Browser: "Chrome/1", webSocketDebuggerUrl: WS }));
        return;
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as { port: number }).port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "bcdp-claim-"));
    statePath = join(dir, "launcher.json");
    process.env.EGO_LINUX_LAUNCHER_STATE = statePath;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
    if (original === undefined) delete process.env.EGO_LINUX_LAUNCHER_STATE;
    else process.env.EGO_LINUX_LAUNCHER_STATE = original;
  });

  const write = (record: Record<string, unknown>) => writeFileSync(statePath, JSON.stringify(record));

  it("attaches to a live managed instance instead of launching a second one", async () => {
    write({ pid: 1, port, endpoint: `http://127.0.0.1:${port}`, engine: "chrome" });
    expect(await probeManagedLauncherPort()).toEqual({ port, wsUrl: WS });
  });

  it("ignores a record whose browser is gone", async () => {
    // The measured failure state: the record exists, nothing answers.
    write({ pid: 1, port: 1, endpoint: "http://127.0.0.1:1", engine: "chrome" });
    expect(await probeManagedLauncherPort()).toBeNull();
  });

  it("ignores a record for another engine (only chrome speaks this endpoint)", async () => {
    write({ pid: 1, port, endpoint: `http://127.0.0.1:${port}`, engine: "obscura" });
    expect(await probeManagedLauncherPort()).toBeNull();
  });

  it("is a no-op when there is no launcher record at all", async () => {
    expect(await probeManagedLauncherPort()).toBeNull();
  });

  it("ensureBrowser consults the claim BEFORE it cold-starts", () => {
    // The unit above proves the claim works; this pins that the cold-start
    // path actually calls it FIRST. Driving ensureBrowser through the failure
    // branch would spawn a real Chrome, so the call site is asserted on the
    // source: if the claim is removed or moved after launch(), the two-window
    // bug is back and this goes red.
    const source = readFileSync(new URL("../runtime/ego-linux/src/chrome.mjs", import.meta.url), "utf8");
    const body = source.slice(source.indexOf("export async function ensureBrowser"));
    const claimAt = body.indexOf("await probeManagedLauncherPort()");
    const launchAt = body.indexOf("return launch({ headless })");
    expect(claimAt).toBeGreaterThan(-1);
    expect(launchAt).toBeGreaterThan(-1);
    expect(claimAt).toBeLessThan(launchAt);
  });
});

describe("launcher record reading (stale pid must stay visible)", () => {
  let dir = "";
  let statePath = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "bcdp-record-"));
    statePath = join(dir, "launcher.json");
  });

  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("localBrowserInfo hides a record whose endpoint is silent, localBrowserRecord keeps it", async () => {
    writeFileSync(statePath, JSON.stringify({
      pid: 999_999,
      port: 1772,
      endpoint: "http://127.0.0.1:1772",
      userDataDir: "/tmp/profile",
      startedAt: 1,
      engine: "chrome",
    }));
    // Issue #56: liveness is the endpoint answering /json/version, not the pid.
    // Nothing listens on 1772 -> "may I reuse this?" -> no. "was there ever a
    // browser?" -> yes, and that difference is what makes a duplicate-Chrome
    // state diagnosable.
    expect(await localBrowserInfo(statePath)).toBeNull();
    expect(localBrowserRecord(statePath)).toMatchObject({ port: 1772, endpoint: "http://127.0.0.1:1772" });
  });
});
