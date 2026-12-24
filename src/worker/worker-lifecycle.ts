/**
 * src/worker/worker-lifecycle.ts — pure lifecycle predicates for the cast
 * worker (issue #62).
 *
 * A worker that nobody watches and that holds no capture target used to stay
 * resident forever (only SIGTERM/SIGINT ended it), so every leaked generation
 * accumulated as a live process. These predicates decide when a worker may
 * exit on its own; the worker wires them into two 5s timers.
 */

export interface IdleExitInput {
  /** Open watch-panel SSE streams. */
  watchers: number
  /** Capture targets currently watched (leases + backend targets). */
  activeTargets: number
  /** Idle budget in ms; `<= 0` disables idle exit. */
  idleMs: number
  now: number
  /** Last HTTP request / activity timestamp; `<= 0` means "never active". */
  lastActivityAt: number
}

/** True when nothing is watching, nothing is captured, and the idle budget is spent. */
export function shouldIdleExit(input: IdleExitInput): boolean {
  if (!(input.idleMs > 0)) return false
  if (input.watchers > 0 || input.activeTargets > 0) return false
  if (!(input.lastActivityAt > 0)) return false
  return input.now - input.lastActivityAt >= input.idleMs
}

export interface ParentGoneOptions {
  platform?: NodeJS.Platform
  /** Process-existence probe; defaults to `process.kill(pid, 0)`. */
  isAlive?: (pid: number) => boolean
}

function defaultIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException)?.code === 'EPERM'
  }
}

/**
 * Has the parent process that spawned this worker gone away?
 * POSIX: an orphan is reparented to pid 1. Windows: the recorded ppid stops
 * existing (`kill(ppid, 0)` fails). Unknown/invalid ppid → false (never kill a
 * worker on a guess).
 */
export function parentGone(ppid: number, options: ParentGoneOptions = {}): boolean {
  const platform = options.platform ?? process.platform
  const isAlive = options.isAlive ?? defaultIsAlive
  if (!Number.isInteger(ppid) || ppid <= 0) return false
  if (platform !== 'win32' && ppid === 1) return true
  try {
    return !isAlive(ppid)
  } catch {
    return false
  }
}
