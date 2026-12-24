/**
 * src/cast/worker-supervisor.ts — single-flight, reaping cast-worker supervisor
 * (issue #62).
 *
 * Before this module `makeEnsureWorker` reused only the `{ port, pid }` written
 * to the state file: a recorded worker whose pid was alive but whose
 * `/api/health` did not answer (or a concurrent cold start racing before the
 * new worker wrote the file) caused another spawn while the previous
 * runner + cdp-cast-worker generation stayed alive forever. On Windows a
 * long-running host accumulated 124 such generations (~7.7 GB working set).
 *
 * The supervisor makes the lifecycle explicit:
 *  1. reuse — the recorded pid is alive AND its health probe answers;
 *  2. rate limit — at most one spawn attempt per `rateLimitMs`;
 *  3. reap — a recorded pid that is alive but unusable, plus any pid this
 *     supervisor spawned that is no longer the recorded one, is terminated
 *     (SIGTERM → poll → SIGKILL, injected as `terminate`);
 *  4. spawn — exactly once per in-flight call: concurrent callers share the
 *     same promise; the promise is cleared in `finally` so failures are not
 *     cached.
 *
 * Every side effect is injected so the tests are deterministic.
 */

export interface WorkerStateRecord {
  pid: number | null
  port: number | null
}

export interface WorkerSpawnResult {
  pid: number | null
  port: number | null
}

export interface WorkerSupervisorDeps {
  /** Read the current `{ pid, port }` record (nulls when absent/corrupt). */
  readState: () => Promise<WorkerStateRecord>
  /** Does the worker at `port` answer its health probe? */
  probeHealth: (port: number) => Promise<boolean>
  /** Is a process with this pid alive? */
  isAlive: (pid: number) => boolean
  /** Terminate one pid: SIGTERM → bounded poll → SIGKILL. Never rejects. */
  terminate: (pid: number) => Promise<void>
  /** Spawn one worker and wait (bounded) for it to write its state. */
  spawn: () => Promise<WorkerSpawnResult | null>
  now: () => number
  /** Minimum gap between two spawn attempts (ms). Default 8000. */
  rateLimitMs?: number
}

export type EnsureWorkerSupervised = () => Promise<number | null>

export function createWorkerSupervisor(deps: WorkerSupervisorDeps): EnsureWorkerSupervised {
  const rateLimitMs = typeof deps.rateLimitMs === 'number' && deps.rateLimitMs >= 0 ? deps.rateLimitMs : 8000
  let lastAttempt = -Infinity
  let inFlight: Promise<number | null> | null = null
  /** Pids this supervisor spawned and still believes it owns. */
  const owned = new Set<number>()

  async function healthy(state: WorkerStateRecord): Promise<boolean> {
    if (state.pid === null || state.port === null) return false
    if (!deps.isAlive(state.pid)) return false
    try {
      return await deps.probeHealth(state.port)
    } catch {
      return false
    }
  }

  async function run(): Promise<number | null> {
    const state = await deps.readState().catch(() => ({ pid: null, port: null }))
    if (await healthy(state)) return state.port

    const now = deps.now()
    if (now - lastAttempt <= rateLimitMs) return null
    lastAttempt = now

    // 3) Reap the previous generation BEFORE spawning the next one.
    const doomed = new Set<number>()
    if (state.pid !== null && deps.isAlive(state.pid)) doomed.add(state.pid)
    for (const pid of owned) {
      if (pid !== state.pid && deps.isAlive(pid)) doomed.add(pid)
    }
    for (const pid of doomed) {
      try {
        await deps.terminate(pid)
      } catch {
        /* terminate must not throw, but never let a reap failure block a spawn */
      }
      owned.delete(pid)
    }

    // 4) Spawn once (single-flight is enforced by ensure()).
    let spawned: WorkerSpawnResult | null = null
    try {
      spawned = await deps.spawn()
    } catch {
      spawned = null
    }
    if (spawned === null) return null
    if (spawned.pid !== null) owned.add(spawned.pid)
    return spawned.port
  }

  return function ensureWorker(): Promise<number | null> {
    if (inFlight !== null) return inFlight
    const promise = run().finally(() => {
      if (inFlight === promise) inFlight = null
    })
    inFlight = promise
    return promise
  }
}
