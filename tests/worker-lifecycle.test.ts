import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { shouldIdleExit, parentGone } from "../src/worker/worker-lifecycle.ts";

describe("shouldIdleExit (#62)", () => {
  const base = { watchers: 0, activeTargets: 0, idleMs: 120_000, now: 200_000, lastActivityAt: 50_000 };

  it("exits only when nothing watches, nothing is captured and the idle budget is spent", () => {
    expect(shouldIdleExit(base)).toBe(true); // 150000 >= 120000
    expect(shouldIdleExit({ ...base, now: 169_999 })).toBe(false); // 119999 < 120000
    expect(shouldIdleExit({ ...base, now: 170_000 })).toBe(true); // boundary
  });

  it("stays alive while a panel watcher or a capture target exists", () => {
    expect(shouldIdleExit({ ...base, watchers: 1 })).toBe(false);
    expect(shouldIdleExit({ ...base, activeTargets: 1 })).toBe(false);
    expect(shouldIdleExit({ ...base, watchers: 2, activeTargets: 3 })).toBe(false);
  });

  it("never exits when the idle budget is disabled or activity time is unknown", () => {
    expect(shouldIdleExit({ ...base, idleMs: 0 })).toBe(false);
    expect(shouldIdleExit({ ...base, idleMs: -1 })).toBe(false);
    expect(shouldIdleExit({ ...base, lastActivityAt: 0 })).toBe(false);
  });
});

describe("parentGone (#62)", () => {
  it("POSIX: reparented to pid 1 means the parent is gone", () => {
    expect(parentGone(1, { platform: "linux", isAlive: () => true })).toBe(true);
    expect(parentGone(1, { platform: "darwin", isAlive: () => true })).toBe(true);
  });

  it("POSIX: a live parent is not gone; a dead parent is", () => {
    expect(parentGone(4242, { platform: "linux", isAlive: (pid) => pid === 4242 })).toBe(false);
    expect(parentGone(4242, { platform: "linux", isAlive: () => false })).toBe(true);
  });

  it("Windows: relies on the process-existence probe (no pid-1 reparenting)", () => {
    expect(parentGone(1, { platform: "win32", isAlive: () => true })).toBe(false);
    expect(parentGone(8888, { platform: "win32", isAlive: (pid) => pid === 8888 })).toBe(false);
    expect(parentGone(8888, { platform: "win32", isAlive: () => false })).toBe(true);
  });

  it("never reports gone for an invalid/unknown ppid or a throwing probe", () => {
    expect(parentGone(0, { platform: "linux", isAlive: () => false })).toBe(false);
    expect(parentGone(-1, { platform: "win32", isAlive: () => false })).toBe(false);
    expect(parentGone(4242, { platform: "linux", isAlive: () => { throw new Error("boom") } })).toBe(false);
  });
});

describe("cast worker wiring (#62)", () => {
  const worker = readFileSync(new URL("../src/worker/cdp-cast-worker.ts", import.meta.url), "utf8");
  const server = readFileSync(new URL("../src/cast-server.ts", import.meta.url), "utf8");

  it("writes the state file atomically via temp + renameSync", () => {
    expect(worker).toContain("renameSync(tmpState, CAST_STATE_FILE)");
    expect(worker).toContain("`${CAST_STATE_FILE}.${process.pid}.tmp`");
  });

  it("runs the idle-exit and parent watchdogs on 5s timers with env overrides", () => {
    expect(worker).toContain("shouldIdleExit({ watchers: sseClients.size, activeTargets: leases + targets, idleMs, now: Date.now(), lastActivityAt })");
    expect(worker).toContain("parentGone(process.ppid)");
    expect(worker).toContain("DSH_BCDP_WORKER_IDLE_EXIT_MS");
    expect(worker).toContain("DSH_BCDP_WORKER_PARENT_WATCH !== '0'");
    expect(worker).toContain("lastActivityAt = Date.now()");
    expect(worker).toContain("}, 5000)");
  });

  it("host delegates ensureWorker to the supervisor and terminates with SIGTERM → SIGKILL escalation", () => {
    expect(server).toContain("createWorkerSupervisor({");
    expect(server).toContain("terminate: terminateWorkerPid");
    expect(server).toContain("process.kill(pid, 'SIGTERM')");
    expect(server).toContain("process.kill(pid, 'SIGKILL')");
    expect(server).toContain("const reapDeadline = Date.now() + 1500");
    expect(server).toContain("while (Date.now() < reapDeadline)");
  });

  it("Windows sibling sweep matches Electron-host workers, excludes runner.js parents and ancestors", () => {
    // The PowerShell predicate the worker sends (same regex the source embeds).
    const directScriptArg = /(^|\s)"?[^"\s]*cdp-cast-worker\.mjs"?(\s|$)/i;
    const isCandidate = (cmd: string): boolean => directScriptArg.test(cmd) && !/runner\.js/i.test(cmd);
    expect(isCandidate('"DeepSeek Harness.exe" "C:\\plugins\\bin\\cdp-cast-worker.mjs" "{}"')).toBe(true);
    expect(isCandidate('"node.exe" "C:\\plugins\\bin\\cdp-cast-worker.mjs" "{}"')).toBe(true);
    expect(isCandidate('node "C:\\dsh\\lib\\runner.js" "C:\\plugins\\bin\\cdp-cast-worker.mjs"')).toBe(false);
    expect(isCandidate('"DeepSeek Harness.exe" --type=renderer')).toBe(false);
    expect(worker).toContain("-notmatch 'runner\\\\.js'");
    expect(worker).not.toContain("$_.Name -eq 'node.exe' -and");
  });
});
