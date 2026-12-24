/**
 * src/cdp/cli-browser-liveness.ts — read-only liveness probe for the ego-cli
 * degraded frame poller (issue #60).
 *
 * The cli-poll frame source runs the SAME heredoc as real tools, and that
 * heredoc cold-starts the backing browser when it is down. A poller that keeps
 * ticking after the browser exited therefore resurrects it every 3 seconds.
 * This module answers one question WITHOUT spawning the browser: "is the ego
 * CLI's browser still running?"
 *
 *  1. Authoritative: `<cli> --status` — a read-only query that the Linux port
 *     answers with `{ "running": boolean }`. When it parses, trust it.
 *  2. Heuristic: native ego lite builds do not know `--status` (exit 2 /
 *     `Unknown command`), so fall back to the process table: `tasklist` on
 *     Windows, `ps -A -o comm=` elsewhere. A process image equal to the CLI's
 *     basename, or matching `ego(.exe)?`, counts as running.
 *  3. Unknown: when neither source can answer, return `undefined` — callers
 *     must treat unknown as "let the tick try"; only a definite `false` stops
 *     polling, so a missing/renamed process tool can never silently disable a
 *     working panel.
 *
 * Every side effect is injected; the tests never spawn a process.
 */

import { parseCliStatus } from './cli-link.ts'

/** Result of one read-only `<cli> --status` run. */
export interface CliStatusRun {
  stdout: string
  stderr?: string
  exitCode: number | null
  timedOut?: boolean
  spawnErrorCode?: string
}

export interface CliBrowserLivenessDeps {
  /** Resolved CLI path of the effective ego-cli link ('' = unknown/auto). */
  cliPath: string
  /** Runs `<cli> --status` read-only. Omit when no CLI path is known. */
  runStatus?: (cliPath: string) => Promise<CliStatusRun>
  /** Lists running processes (`tasklist` CSV / `ps comm` output). `undefined` = could not list. */
  listProcesses: () => Promise<string | undefined>
  /** Simulated platform for tests; defaults to process.platform. */
  platform?: NodeJS.Platform
}

const EGO_PROCESS_RE = /^ego(\.exe)?$/i

function baseName(path: string): string {
  const trimmed = path.trim().replace(/^["']+|["']+$/g, '')
  const idx = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'))
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed
}

function matchesCli(image: string, cliPath: string): boolean {
  const name = baseName(image)
  if (name === '') return false
  if (EGO_PROCESS_RE.test(name)) return true
  const want = baseName(cliPath)
  return want !== '' && name.toLowerCase() === want.toLowerCase()
}

/**
 * Extract the process image names from a process-table listing.
 * @internal exported for tests
 */
export function parseProcessImages(listing: string, platform: NodeJS.Platform): string[] {
  const out: string[] = []
  for (const raw of listing.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === '') continue
    if (platform === 'win32') {
      // tasklist /FO CSV /NH: "image.exe","1234","Console","1","12,345 K"
      const quoted = /^"([^"]+)"/.exec(line)
      out.push(quoted ? quoted[1]! : (line.split(',')[0] ?? ''))
    } else {
      // ps -A -o comm=: one command name (possibly a full path) per line
      out.push(baseName(line))
    }
  }
  return out.filter((name) => name !== '')
}

/**
 * Is the ego CLI's browser running?
 * `true` / `false` when known, `undefined` when no source could answer.
 */
export async function probeCliBrowserRunning(deps: CliBrowserLivenessDeps): Promise<boolean | undefined> {
  const platform = deps.platform ?? process.platform
  // 1) Authoritative read-only `--status` when a CLI path is known.
  if (deps.cliPath !== '' && deps.runStatus) {
    try {
      const res = await deps.runStatus(deps.cliPath)
      if (res && res.exitCode === 0 && !res.timedOut && res.spawnErrorCode === undefined) {
        const stdoutParsed = parseCliStatus(res.stdout ?? '')
        const parsed = stdoutParsed.ok ? stdoutParsed : parseCliStatus(res.stderr ?? '')
        if (parsed.ok) return parsed.running
      }
    } catch {
      /* fall through to the process table */
    }
  }
  // 2) Process-table heuristic for native ego lite builds.
  let listing: string | undefined
  try {
    listing = await deps.listProcesses()
  } catch {
    listing = undefined
  }
  if (typeof listing !== 'string' || listing.trim() === '') return undefined
  const images = parseProcessImages(listing, platform)
  if (images.length === 0) return undefined
  return images.some((image) => matchesCli(image, deps.cliPath))
}
