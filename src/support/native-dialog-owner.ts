// native-dialog-owner.ts -- which browser process owns the native dialog we may drive.
//
// The owner is derived ONLY from host facts: the active CDP link's endpoint and the OS listener
// table (port-owner.ts). For a remote endpoint no local pid exists -> null -> dialog_not_owned.
// A launcher record pid is a fallback only when its port matches the active endpoint's port.
import type { ResolveOwnerPidInput } from './native-dialog-owner-types.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFile, spawnSync } from 'node:child_process'

export type { ResolveOwnerPidInput }

/** Pure descendant lookup over a pid->ppid table (exported for tests). */
export function descendantsFromTree(rootPid: number, rows: readonly { pid: number; ppid: number }[]): number[] {
  if (!Number.isInteger(rootPid) || rootPid <= 0) return []
  const children = new Map<number, number[]>()
  for (const r of rows) {
    if (!Number.isInteger(r.pid) || !Number.isInteger(r.ppid) || r.pid <= 0) continue
    const list = children.get(r.ppid) || []
    list.push(r.pid)
    children.set(r.ppid, list)
  }
  const out: number[] = []
  const seen = new Set<number>([rootPid])
  const queue = [rootPid]
  while (queue.length > 0) {
    const cur = queue.shift() as number
    for (const child of children.get(cur) || []) {
      if (seen.has(child)) continue
      seen.add(child)
      out.push(child)
      queue.push(child)
    }
  }
  return out
}

let treeCache: { at: number; rows: { pid: number; ppid: number }[] } = { at: 0, rows: [] }

/** Descendants of the owner browser process (Chrome creates native picker windows in child
 *  processes on Windows, observed live: browser pid 51048 owned a #32770 dialog pid 52244). */
export function descendantPids(rootPid: number): number[] {
  if (process.platform !== 'win32') return []
  const now = Date.now()
  if (now - treeCache.at > 800) {
    let rows: { pid: number; ppid: number }[] = []
    try {
      const ps = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'], { encoding: 'utf8', windowsHide: true, timeout: 5000 })
      if (ps.status === 0 && typeof ps.stdout === 'string') {
        for (const line of ps.stdout.split(/\r?\n/)) {
          const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line)
          if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]) })
        }
      }
    } catch {
      rows = []
    }
    treeCache = { at: now, rows }
  }
  return descendantsFromTree(rootPid, treeCache.rows)
}

/** Non-blocking variant for the live dialog path: PowerShell's process snapshot (~1s) must overlap
 *  the picker window wait instead of blocking the host event loop before the window poll. */
export function descendantPidsAsync(rootPid: number): Promise<number[]> {
  if (process.platform !== 'win32') return Promise.resolve([])
  return new Promise((resolve) => {
    try {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'],
        { encoding: 'utf8', windowsHide: true, timeout: 5000, maxBuffer: 4 * 1024 * 1024 },
        (err, stdout) => {
          if (err || typeof stdout !== 'string') { resolve([]); return }
          const rows: { pid: number; ppid: number }[] = []
          for (const line of stdout.split(/\r?\n/)) {
            const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line)
            if (m) rows.push({ pid: Number(m[1]), ppid: Number(m[2]) })
          }
          resolve(descendantsFromTree(rootPid, rows))
        },
      )
    } catch {
      resolve([])
    }
  })
}

/** Read the ego-lite runtime's browser.json (pid/port of the browser it launched). Host fact only. */
export function readEgoRuntimeRecord(stateDir: string): { pid?: number; port?: number } | null {
  try {
    const raw = readFileSync(join(stateDir, 'browser.json'), 'utf8')
    const j = JSON.parse(raw) as { pid?: unknown; port?: unknown }
    return {
      ...(typeof j.pid === 'number' ? { pid: j.pid } : {}),
      ...(typeof j.port === 'number' ? { port: j.port } : {}),
    }
  } catch {
    return null
  }
}

/** Local port of a loopback CDP endpoint (http/https/ws/wss or host:port). Non-loopback -> null. */
export function portOfEndpoint(endpoint: string | undefined | null): number | null {
  if (typeof endpoint !== 'string') return null
  const raw = endpoint.trim()
  if (raw === '') return null
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : 'http://' + raw
    const u = new URL(withScheme)
    if (!/^(127\.0\.0\.1|localhost|\[::1\]|::1)$/i.test(u.hostname)) return null
    const port = u.port !== '' ? Number(u.port) : u.protocol === 'https:' || u.protocol === 'wss:' ? 443 : u.protocol === 'http:' || u.protocol === 'ws:' ? 80 : NaN
    return Number.isInteger(port) && port > 0 && port <= 65535 ? port : null
  } catch {
    return null
  }
}

/**
 * Resolve the owner PID of the ACTIVE cdp link. Order: OS listener on the endpoint port (the real
 * browser process even when the recorded launcher pid was a wrapper) -> launcher record with the
 * same port. Non-cdp links (ego-cli / tabbit / obscura / moli / lightpanda) and remote endpoints
 * answer null: the bridge must refuse rather than guess an unrelated process.
 */
export function resolveNativeDialogOwnerPid(input: ResolveOwnerPidInput): number | null {
  const link = input.link
  if (!link) return null
  const attachEndpoint = (typeof input.attach?.wsUrl === 'string' ? input.attach.wsUrl : '') || (typeof input.attach?.endpoint === 'string' ? input.attach.endpoint : '')
  const validPid = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0
  if (link.kind === 'ego-cli') {
    // The desktop profile's actual Ego channel is ego-cli. Its runtime writes browser.json with
    // the pid/port of the Chromium it launched; matching the attach endpoint (when present) to
    // that port avoids pinning a stale record from another runtime generation.
    const rec = input.runtimeRecord
    if (!rec || !validPid(rec.pid) || !validPid(rec.port)) return null
    if (attachEndpoint.trim() !== '') {
      const epPort = portOfEndpoint(attachEndpoint)
      if (epPort === null || epPort !== rec.port) return null
    }
    const listener = input.listenerPid ? input.listenerPid(rec.port) : null
    if (validPid(listener)) return listener
    return rec.pid
  }
  if (link.kind !== 'cdp') return null
  const endpoint = (typeof link.endpoint === 'string' ? link.endpoint : '') || (typeof input.attach?.wsUrl === 'string' ? input.attach.wsUrl : '') || (typeof input.attach?.endpoint === 'string' ? input.attach.endpoint : '')
  const port = portOfEndpoint(endpoint)
  if (port === null) return null
  const listener = input.listenerPid ? input.listenerPid(port) : null
  if (validPid(listener)) return listener
  const rec = input.record
  if (rec && rec.port === port && validPid(rec.pid)) return rec.pid
  return null
}
