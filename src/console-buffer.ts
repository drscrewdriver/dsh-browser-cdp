/**
 * src/console-buffer.ts — what the page said while nobody was listening.
 *
 * A form that fails to submit, an SPA that throws during hydration, a rejected
 * fetch: all of it lands in the console, and none of it was reachable from any
 * bcdp_* tool (findings F8: grep for consoleAPICalled / Log.enable found zero
 * hits in src/). The workaround was to hand-write a window.__err capture
 * through bcdp_js and hope the error had already happened — which it usually
 * had not.
 *
 * A ring buffer, because the interesting events are the ones that just happened
 * and an unbounded log is a memory leak in a process that may live for hours.
 * 200 entries: enough to hold a page load plus the failed submit that followed,
 * small enough that draining it is cheap.
 *
 * Pure and injectable (clock in, no globals), so the tests never sleep and never
 * touch a browser.
 */

/** Levels CDP actually reports. `log` is the console.log default. */
export type ConsoleLevel = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'exception'

export interface ConsoleEntry {
  level: ConsoleLevel
  /** Collapsed whitespace, capped at MAX_TEXT — this text goes into the reply. */
  text: string
  /** When the buffer received it (ms epoch). */
  ts: number
  /** Page URL at capture time, when the caller knows it. */
  url?: string
}

/** Capacity. A page load plus the failure that follows fits; a leak does not. */
export const CONSOLE_CAPACITY = 200

/**
 * Per-entry cap. A console.log of a 2 MB object would otherwise be the largest
 * thing in the conversation, and the useful part of it is the first line.
 */
export const CONSOLE_TEXT_LIMIT = 500

/** Newest LAST, so a reader scans forward in time. */
const entries: ConsoleEntry[] = []

let dropped = 0

function squash(value: unknown): string {
  const text = String(value ?? '').replace(/\s+/g, ' ').trim()
  return text.length > CONSOLE_TEXT_LIMIT ? `${text.slice(0, CONSOLE_TEXT_LIMIT - 1)}…` : text
}

/** Record one event. Returns false when the entry was unusable (dropped). */
export function push(level: ConsoleLevel, value: unknown, url?: string, now: number = Date.now()): boolean {
  const text = squash(value)
  if (text === '') return false
  entries.push({ level, text, ts: now, ...(url ? { url } : {}) })
  // Drop from the FRONT: the newest are the ones that explain the current state.
  while (entries.length > CONSOLE_CAPACITY) {
    entries.shift()
    dropped += 1
  }
  return true
}

/** Take everything recorded so far and clear it (the usual "read the log" call). */
export function drain(): { entries: ConsoleEntry[]; dropped: number; truncated: boolean } {
  const taken = entries.splice(0, entries.length)
  const lost = dropped
  dropped = 0
  return { entries: taken, dropped: lost, truncated: lost > 0 }
}

/** Peek without clearing. */
export function snapshot(): { entries: ConsoleEntry[]; dropped: number; truncated: boolean } {
  return { entries: [...entries], dropped, truncated: dropped > 0 }
}

/** Test seam. */
export function resetConsoleBuffer(): void {
  entries.length = 0
  dropped = 0
}

/**
 * Render a drained buffer for the model. Level and text only — the timestamp is
 * noise unless it is the only way to order two events, and the URL is already
 * in the tool result.
 */
export function renderConsole(entries: readonly ConsoleEntry[], dropped = 0): string {
  if (entries.length === 0) return 'no console output captured'
  const lines = entries.map((entry) => `[${entry.level}] ${entry.text}`)
  if (dropped > 0) lines.unshift(`(${dropped} older entries dropped: buffer holds ${CONSOLE_CAPACITY})`)
  return lines.join('\n')
}
