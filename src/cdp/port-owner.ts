/**
 * src/cdp/port-owner.ts — who is listening on a TCP port (issue #56).
 *
 * On Windows the recorded launcher pid may be a wrapper that exits right
 * after spawn while the REAL browser keeps the debugging port. The stop
 * path therefore asks the OS which process LISTENs on the recorded port
 * and kills that tree. `netstat -ano -p tcp` is system-built-in, needs no
 * elevation, and its state column stays English on every locale; the
 * parser is a pure function so CI (Linux) can pin it without spawning.
 */
import { spawnSync } from 'node:child_process'

export interface NetstatListener {
  port: number
  pid: number
}

/**
 * Parse `netstat -ano -p tcp` output into the LISTENING binds it names.
 * Row shape: `Proto  Local Address  Foreign Address  State  PID`. Only
 * LISTENING rows are binds; ESTABLISHED/UDP rows, headers and malformed
 * lines are ignored. Port-0 binds and non-numeric pids are skipped.
 */
export function parseNetstatListeners(output: string): NetstatListener[] {
  const listeners: NetstatListener[] = []
  for (const rawLine of output.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (line === '') continue
    if (!/\bLISTENING\b/i.test(line)) continue
    const cols = line.split(/\s+/)
    if (cols.length < 5) continue
    const pid = Number(cols[cols.length - 1])
    if (!Number.isInteger(pid) || pid <= 0) continue
    const local = cols[cols.length - 4]!
    const cut = local.lastIndexOf(':')
    if (cut < 0) continue
    const port = Number(local.slice(cut + 1))
    if (!Number.isInteger(port) || port <= 0) continue
    listeners.push({ port, pid })
  }
  return listeners
}

/**
 * PID listening on `port`, win32 only (netstat lookup). Returns null on
 * other platforms, when netstat is unavailable, or when nothing listens.
 */
export function windowsListenerPid(port: number): number | null {
  if (process.platform !== 'win32') return null
  try {
    const res = spawnSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8', windowsHide: true, timeout: 5000 })
    if (res.status !== 0 || typeof res.stdout !== 'string') return null
    for (const listener of parseNetstatListeners(res.stdout)) {
      if (listener.port === port) return listener.pid
    }
    return null
  } catch {
    return null
  }
}
