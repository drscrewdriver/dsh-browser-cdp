import { describe, it, expect } from "vitest";
import { createWorkerSupervisor, type WorkerStateRecord, type WorkerSpawnResult } from "../src/cast/worker-supervisor.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r });
  return { promise, resolve };
}

describe("createWorkerSupervisor (#62)", () => {
  it("is single-flight: concurrent ensure calls spawn exactly once and share the port", async () => {
    let spawns = 0;
    const gate = deferred<WorkerSpawnResult | null>();
    const supervisor = createWorkerSupervisor({
      readState: async () => ({ pid: null, port: null }),
      probeHealth: async () => false,
      isAlive: () => false,
      terminate: async () => {},
      spawn: () => { spawns += 1; return gate.promise },
      now: () => 1000,
    });
    const first = supervisor();
    const second = supervisor();
    const third = supervisor();
    await new Promise<void>((resolve) => setTimeout(resolve, 0)); // let readState settle
    expect(spawns).toBe(1);
    gate.resolve({ pid: 111, port: 5000 });
    await expect(first).resolves.toBe(5000);
    await expect(second).resolves.toBe(5000);
    await expect(third).resolves.toBe(5000);
    expect(spawns).toBe(1);
  });

  it("reuses a recorded worker whose pid is alive and whose health probe answers — no terminate, no spawn", async () => {
    let spawns = 0;
    const terminated: number[] = [];
    const supervisor = createWorkerSupervisor({
      readState: async () => ({ pid: 10, port: 4000 }),
      probeHealth: async (port) => port === 4000,
      isAlive: (pid) => pid === 10,
      terminate: async (pid) => { terminated.push(pid) },
      spawn: async () => { spawns += 1; return { pid: 20, port: 4100 } },
      now: () => 1000,
    });
    await expect(supervisor()).resolves.toBe(4000);
    expect(spawns).toBe(0);
    expect(terminated).toEqual([]);
  });

  it("terminates a recorded pid that is alive but unhealthy BEFORE spawning the replacement", async () => {
    const events: string[] = [];
    let state: WorkerStateRecord = { pid: 10, port: 4000 };
    const alive = new Set([10]);
    const supervisor = createWorkerSupervisor({
      readState: async () => state,
      probeHealth: async () => false,
      isAlive: (pid) => alive.has(pid),
      terminate: async (pid) => { events.push(`terminate:${pid}`); alive.delete(pid) },
      spawn: async () => {
        events.push("spawn");
        state = { pid: 20, port: 4100 };
        alive.add(20);
        return { pid: 20, port: 4100 };
      },
      now: () => 1000,
    });
    await expect(supervisor()).resolves.toBe(4100);
    expect(events).toEqual(["terminate:10", "spawn"]);
    expect(alive.has(10)).toBe(false);
  });

  it("reaps an owned previous generation that is no longer the recorded worker", async () => {
    const terminated: number[] = [];
    let state: WorkerStateRecord = { pid: null, port: null };
    const alive = new Set<number>();
    const healthy = new Set<number>();
    let next = 100;
    let now = 1000;
    const supervisor = createWorkerSupervisor({
      readState: async () => state,
      probeHealth: async (port) => healthy.has(port),
      isAlive: (pid) => alive.has(pid),
      terminate: async (pid) => { terminated.push(pid); alive.delete(pid) },
      spawn: async () => {
        const pid = next; next += 100;
        const port = 5000 + pid;
        state = { pid, port };
        alive.add(pid);
        healthy.add(port);
        return { pid, port };
      },
      now: () => now,
    });
    await expect(supervisor()).resolves.toBe(5100); // spawned pid 100
    // Another host overwrote the state file with its own (unhealthy) worker.
    state = { pid: 200, port: 6000 };
    alive.add(200);
    next = 300; // the replacement this supervisor spawns gets a fresh pid
    now = 20000; // outside the 8s spawn rate limit
    await expect(supervisor()).resolves.toBe(5300); // spawned pid 300
    expect(terminated).toEqual([200, 100]);
    expect(alive.has(100)).toBe(false);
    expect(alive.has(200)).toBe(false);
  });

  it("keeps the spawn rate limit: a failed attempt is not retried within rateLimitMs", async () => {
    let now = 1000;
    let spawns = 0;
    let result: WorkerSpawnResult | null = null;
    const supervisor = createWorkerSupervisor({
      readState: async () => ({ pid: null, port: null }),
      probeHealth: async () => false,
      isAlive: () => false,
      terminate: async () => {},
      spawn: async () => { spawns += 1; return result },
      now: () => now,
      rateLimitMs: 8000,
    });
    await expect(supervisor()).resolves.toBeNull();
    expect(spawns).toBe(1);
    now = 9000; // 8000ms later: still inside the window
    await expect(supervisor()).resolves.toBeNull();
    expect(spawns).toBe(1);
    now = 9001;
    result = { pid: 77, port: 7000 };
    await expect(supervisor()).resolves.toBe(7000);
    expect(spawns).toBe(2);
  });

  it("clears the in-flight slot after a failure so a later attempt can succeed", async () => {
    let attempt = 0;
    let now = 1000;
    const supervisor = createWorkerSupervisor({
      readState: async () => ({ pid: null, port: null }),
      probeHealth: async () => false,
      isAlive: () => false,
      terminate: async () => {},
      spawn: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error("spawn exploded");
        return { pid: 5, port: 5050 };
      },
      now: () => now,
    });
    await expect(supervisor()).resolves.toBeNull();
    now = 20000;
    await expect(supervisor()).resolves.toBe(5050);
    expect(attempt).toBe(2);
  });

  it("treats a corrupt/unreadable state as absent and still spawns", async () => {
    let spawns = 0;
    const supervisor = createWorkerSupervisor({
      readState: async () => { throw new Error("EACCES") },
      probeHealth: async () => false,
      isAlive: () => false,
      terminate: async () => {},
      spawn: async () => { spawns += 1; return { pid: 9, port: 9000 } },
      now: () => 1000,
    });
    await expect(supervisor()).resolves.toBe(9000);
    expect(spawns).toBe(1);
  });
});
