/**
 * src/cast/cli-frame-poller.ts — degraded observation frame source for the
 * `ego-cli` link kind.
 *
 * When the activated link is a local ego CLI, no CDP ws is injected, so the
 * screencast worker cannot attach and the watch panel would show nothing. This
 * poller is the fallback: every `intervalMs` it runs a short heredoc through
 * the SAME CLI channel real tools use (`ego-browser nodejs`), captures one
 * viewport PNG, and keeps the newest frame in memory for the host route to
 * serve. One frame in, one frame out — no streaming, no SSE image mirror.
 *
 * Design constraints (from the approved plan):
 *  - It is a fire-and-forget short subprocess, NOT a long-lived process, so it
 *    lives in the host half (cast-server), not inside cdp-cast-worker.
 *  - It never contends with a real tool call: when `isBusy()` is true (a bcdp_*
 *    call holds the plugin lock) the tick is skipped, and the previous frame
 *    stays served. Frame freshness is subordinate to correctness of actions.
 *  - Capture failures are silent by design: a wedged space / no active tab /
 *    transient cold start must not blank the panel — the last good frame is the
 *    honest degraded state, and the next tick retries.
 *  - `capture` is injected (returns the CLI's merged stdout), so this module
 *    imports nothing from index.ts and never touches ctx.subprocess directly.
 */

/** Sentinel the frame heredoc prints; carries base64 PNG + url + title. */
export const FRAME_SENTINEL = '@@BCDP_FRAME@@'

export interface CliFrameTab {
  targetId: string
  url: string
  title: string
  active: boolean
}

/** One captured image, bound to the tab it came from. */
export interface CliFrameImage {
  targetId: string
  png: Buffer
  fmt: 'png' | 'jpeg'
  url: string
  title: string
}

export interface CliFrame {
  /** Active tab's image (kept for single-frame consumers). */
  png: Buffer
  /** Image encoding of `png` (the name predates JPEG captures). */
  fmt: 'png' | 'jpeg'
  /** Page URL at capture time ('' when unavailable). */
  url: string
  /** Page title at capture time ('' when unavailable). */
  title: string
  /** The tab the ACTIVE image was captured from. */
  targetId: string
  /** Every image in this cycle — one per tracked tab (all-mode) or just the active one. */
  frames: CliFrameImage[]
  /** Full tab inventory at capture time, so the panel can list every tab. */
  tabs: CliFrameTab[]
  /** Monotonic sequence counter — the frontend cache-busts `?t=seq` with it. */
  seq: number
  /** Wall-clock of the successful capture (ms since epoch). */
  updatedAt: number
}

/**
 * Issue #60 — the single predicate that decides whether the degraded ego-cli
 * frame source may run. Pure so both the refresh pass and the watcher-change
 * hook (and the tests) evaluate the exact same gate:
 *  - only when no CDP websocket owns the panel (`ws === null`),
 *  - only on the ego-cli-poll channel with a ready attach,
 *  - only while the operator kept `cliFramePollEnabled` on,
 *  - and ONLY while someone is watching the panel (`watchers > 0`, or the
 *    `DSH_BCDP_FAKE_WATCHER=1` test hook).
 * Without the watcher term a task that ended hours ago kept spawning the CLI
 * every 3s, and an exited browser was cold-started again by the poll itself.
 */
export interface CliFramePollActiveInput {
  ws: string | null
  /** `channel.frames` of the effective link (`'ego-cli-poll'` for ego-cli). */
  frames: string | undefined
  attachStatus: string
  enabled: boolean
  watchers: number
  fakeWatcher?: boolean
}

export function cliFramePollActive(input: CliFramePollActiveInput): boolean {
  return (
    input.ws === null &&
    input.frames === 'ego-cli-poll' &&
    input.attachStatus === 'ready' &&
    input.enabled === true &&
    (input.watchers > 0 || input.fakeWatcher === true)
  )
}

/**
 * Why a tick produced no frame. `watchdog-reset` is emitted by the self-heal
 * path itself, not by a decision branch.
 */
export type CliFrameSkipReason = 'in-flight' | 'busy' | 'no-space' | 'timeout' | 'no-sentinel'

/** Health snapshot the host exposes to `bcdp_doctor` and the watch panel. */
export interface CliFramePollerStatus {
  running: boolean
  /** When the newest frame landed (0 = never). */
  lastOkAt: number
  /** When the last tick started (0 = never). */
  lastAttemptAt: number
  /** `now - lastOkAt`, or null when no frame ever landed. */
  ageMs: number | null
  /** True once the newest frame is older than `staleTicks × intervalMs`. */
  stale: boolean
  intervalMs: number
  /** Ticks that actually attempted a capture (after the skip gates). */
  attempts: number
  /** Successful captures (a frame was parsed and stored). */
  ok: number
  /** Ticks skipped because a previous capture had not settled. */
  skippedInFlight: number
  /** Ticks skipped because a real tool call held the plugin lock. */
  skippedBusy: number
  /** Ticks skipped because no panel space could be resolved. */
  skippedNoSpace: number
  /** Captures abandoned at `captureTimeoutMs`. */
  timeouts: number
  /** Captures that settled but carried no parsable frame sentinel. */
  noSentinel: number
  /** How many times the watchdog force-cleared a wedged `inFlight` guard. */
  watchdogResets: number
  /** Newest skip/outcome reason, for the doctor line. */
  lastOutcome: string
}

export interface CliFramePollerOptions {
  /** Poll cadence in ms. The approved plan fixes 5000; kept injectable for tests. */
  intervalMs: number
  /**
   * Run the capture heredoc and resolve with the CLI's MERGED stdout+stderr.
   * Injected by the host so this module stays free of ctx/cfg/subprocess and of
   * any import from index.ts. Must resolve (never reject) — a thrown error is
   * still caught defensively below, but a rejecting capture is a host bug.
   */
  capture: () => Promise<string>
  /** True while a bcdp_* tool call owns the plugin lock — skip this tick. */
  isBusy?: () => boolean
  /**
   * Called after each successful capture with the new frame. The host uses this
   * to push the frame through the watch panel's live SSE stream (a `spaces` +
   * `frame` event), so the panel updates the instant a frame lands instead of
   * waiting on a client poll — the degraded mode has no screencast worker to
   * emit those events, so the poller is their only source.
   */
  onFrame?: (frame: CliFrame) => void
  /** Injectable clock for tests; defaults to Date.now. */
  now?: () => number
  /**
   * Hard ceiling on ONE capture. A capture that never settles used to pin the
   * `inFlight` guard forever: every later tick early-returned, the panel kept
   * rendering one ancient frame and `isRunning()` still reported true — an
   * invisible permanent stall (measured live: 66 minutes, `frames=0`).
   * Defaults to `intervalMs × 3`, so a cold Chromium start still fits.
   */
  captureTimeoutMs?: number
  /**
   * How many intervals without a successful frame count as "wedged". The
   * watchdog force-clears the guard and lets the next tick re-capture.
   * Default 4 (i.e. 12s at the 3s cadence).
   */
  staleTicks?: number
  /**
   * Issue #60 — how many consecutive failed captures (timeout, empty output or
   * missing sentinel) the poller tolerates before it stops itself. Once the
   * browser is gone every tick would otherwise keep spawning the CLI forever.
   * Default 3. A successful capture resets the counter.
   */
  maxConsecutiveFailures?: number
  /**
   * Issue #60 — read-only liveness probe for the backing CLI browser, run
   * before every capture. `false` stops the poller WITHOUT capturing (so an
   * exited browser is never cold-started by the poll); `true` / `undefined`
   * (unknown) let the tick proceed. Must never reject; a rejection is treated
   * as unknown.
   */
  isSourceAlive?: () => Promise<boolean | undefined>
}

/**
 * Parse one capture's merged stdout for the frame sentinel line. Returns the
 * decoded frame, or null when the sentinel is absent or its payload malformed
 * (a CLI that errored before reaching the log line, a truncated base64, etc.).
 * Scans last-to-first so trailing log noise cannot displace the payload, and so
 * the behaviour matches the tool-side `parseSentinel` convention.
 * @internal exported for tests
 */
export function parseFrameSentinel(stdout: string, seq: number, at: number): CliFrame | null {
  const lines = stdout.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    const idx = line.indexOf(FRAME_SENTINEL)
    if (idx === -1) continue
    const payload = line.slice(idx + FRAME_SENTINEL.length).trim()
    if (payload === '') continue
    let parsed: { png?: unknown; url?: unknown; title?: unknown; targetId?: unknown; tabs?: unknown; fmt?: unknown; frames?: unknown }
    try {
      parsed = JSON.parse(payload) as typeof parsed
    } catch {
      return null
    }
    if (typeof parsed.png !== 'string' || parsed.png === '') return null
    let png: Buffer
    try {
      png = Buffer.from(parsed.png, 'base64')
    } catch {
      return null
    }
    if (png.length === 0) return null
    // The inventory is what makes the panel multi-tab: without it the host would
    // fall back to one synthetic row and the strip would show a single tab.
    const tabs: CliFrameTab[] = Array.isArray(parsed.tabs)
      ? (parsed.tabs as unknown[])
          .map((row) => {
            const rec = (row ?? {}) as { targetId?: unknown; url?: unknown; title?: unknown; active?: unknown }
            return {
              targetId: typeof rec.targetId === 'string' ? rec.targetId : '',
              url: typeof rec.url === 'string' ? rec.url : '',
              title: typeof rec.title === 'string' ? rec.title : '',
              active: rec.active === true,
            }
          })
          .filter((row) => row.targetId !== '')
      : []
    const targetId = typeof parsed.targetId === 'string' ? parsed.targetId : ''
    const fmt: 'png' | 'jpeg' = parsed.fmt === 'jpeg' ? 'jpeg' : 'png'
    const url = typeof parsed.url === 'string' ? parsed.url : ''
    const title = typeof parsed.title === 'string' ? parsed.title : ''
    // All-mode: one image per tracked tab. Legacy/active-only payloads carry a
    // single image, so synthesise the one-element list from the top-level fields.
    const frames: CliFrameImage[] = []
    if (Array.isArray(parsed.frames)) {
      for (const row of parsed.frames as unknown[]) {
        const rec = (row ?? {}) as { targetId?: unknown; png?: unknown; fmt?: unknown; url?: unknown; title?: unknown }
        if (typeof rec.png !== 'string' || rec.png === '' || typeof rec.targetId !== 'string' || rec.targetId === '') continue
        let bytes: Buffer
        try {
          bytes = Buffer.from(rec.png, 'base64')
        } catch {
          continue
        }
        if (bytes.length === 0) continue
        frames.push({
          targetId: rec.targetId,
          png: bytes,
          fmt: rec.fmt === 'jpeg' ? 'jpeg' : 'png',
          url: typeof rec.url === 'string' ? rec.url : '',
          title: typeof rec.title === 'string' ? rec.title : '',
        })
      }
    }
    if (frames.length === 0) {
      frames.push({ targetId, png, fmt, url, title })
    }
    return {
      png,
      fmt,
      url,
      title,
      targetId,
      frames,
      tabs,
      seq,
      updatedAt: at,
    }
  }
  return null
}

export class CliFramePoller {
  private readonly opts: CliFramePollerOptions
  private timer: ReturnType<typeof setInterval> | null = null
  private latest: CliFrame | null = null
  private seq = 0
  /** Guard against overlapping ticks (a capture slower than the interval). */
  private inFlight = false
  /** Wall clock of the newest successful frame (0 = never). */
  private lastOkAt = 0
  private lastAttemptAt = 0
  private attempts = 0
  private ok = 0
  private skippedInFlight = 0
  private skippedBusy = 0
  private skippedNoSpace = 0
  private timeouts = 0
  private noSentinel = 0
  private watchdogResets = 0
  /** Consecutive failed captures since the last successful frame (#60). */
  private consecutiveFailures = 0
  private lastOutcome = 'idle'

  constructor(opts: CliFramePollerOptions) {
    this.opts = opts
  }

  private now(): number {
    return (this.opts.now ?? Date.now)()
  }

  private get captureTimeoutMs(): number {
    const configured = this.opts.captureTimeoutMs
    if (typeof configured === 'number' && configured > 0) return configured
    return Math.max(1000, this.opts.intervalMs * 3)
  }

  /** An interval age beyond this means the frame pipeline is wedged. */
  private get staleAfterMs(): number {
    const ticks = this.opts.staleTicks
    const n = typeof ticks === 'number' && ticks > 0 ? ticks : 4
    return this.opts.intervalMs * n
  }

  /** True when the newest frame is old enough that the panel must say so. */
  isStale(): boolean {
    if (this.lastOkAt === 0) return this.lastAttemptAt > 0 && this.now() - this.lastAttemptAt > this.staleAfterMs
    return this.now() - this.lastOkAt > this.staleAfterMs
  }

  /** Start polling. Idempotent UNLESS the pipeline is wedged: then it restarts. */
  start(): void {
    if (this.timer !== null) {
      // A wedged pipeline keeps `timer` alive, so a plain no-op here would make
      // the stall unrecoverable through config toggles or a manual restart.
      if (!this.isWedged()) return
      this.forceReset('start-after-stall')
    }
    this.timer = setInterval(() => {
      void this.tick()
    }, this.opts.intervalMs)
    // Never keep the host process alive just for the poller.
    this.timer.unref?.()
    // Fire one capture immediately so the panel is not blank for a full interval.
    void this.tick()
  }

  /**
   * True when the guard is stuck: a capture is in flight yet nothing has landed
   * for longer than a whole capture ceiling. This is the signature of a capture
   * promise that will never settle.
   */
  private isWedged(): boolean {
    if (!this.inFlight) return false
    const since = this.lastAttemptAt
    if (since === 0) return true
    return this.now() - since > this.captureTimeoutMs + this.opts.intervalMs
  }

  /** Clear the wedge without touching the timer; the next tick retries. */
  private forceReset(reason: string): void {
    this.inFlight = false
    this.watchdogResets += 1
    this.lastOutcome = `watchdog:${reason}`
  }

  /** Stop polling and drop the cached frame (the panel reverts to its placeholder). */
  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.latest = null
    // A stopped poller must never come back with a stale guard: the old code
    // left `inFlight` set, so `start()` right after a wedged `stop()` no-oped.
    this.inFlight = false
    this.lastOkAt = 0
    this.lastOutcome = 'stopped'
  }

  isRunning(): boolean {
    return this.timer !== null
  }

  /**
   * Stop polling but KEEP the cached frame (#60): used when the source is
   * confirmed gone / keeps failing. The panel keeps showing the last good
   * frame (now stale) instead of blanking, and nothing respawns the CLI.
   */
  private halt(reason: string): void {
    if (this.timer !== null) {
      clearInterval(this.timer)
      this.timer = null
    }
    this.inFlight = false
    this.lastOutcome = reason
  }

  /** Count one failed capture; stop polling once the tolerance is spent. */
  private noteFailure(): void {
    this.consecutiveFailures += 1
    const configured = this.opts.maxConsecutiveFailures
    const max = typeof configured === 'number' && configured > 0 ? configured : 3
    if (this.consecutiveFailures >= max) this.halt('source-failed')
  }

  /** The newest captured frame, or null when there is none yet. */
  getFrame(): CliFrame | null {
    return this.latest
  }

  /** Health snapshot for `bcdp_doctor` and the panel's stale banner. */
  getStatus(): CliFramePollerStatus {
    const now = this.now()
    return {
      running: this.isRunning(),
      lastOkAt: this.lastOkAt,
      lastAttemptAt: this.lastAttemptAt,
      ageMs: this.lastOkAt === 0 ? null : Math.max(0, now - this.lastOkAt),
      stale: this.isStale(),
      intervalMs: this.opts.intervalMs,
      attempts: this.attempts,
      ok: this.ok,
      skippedInFlight: this.skippedInFlight,
      skippedBusy: this.skippedBusy,
      skippedNoSpace: this.skippedNoSpace,
      timeouts: this.timeouts,
      noSentinel: this.noSentinel,
      watchdogResets: this.watchdogResets,
      lastOutcome: this.lastOutcome,
    }
  }

  /** One tick's capture, abandoned after `captureTimeoutMs`. */
  private withTimeout(capture: () => Promise<string>): Promise<string> {
    const budget = this.captureTimeoutMs
    return new Promise<string>((resolve) => {
      let done = false
      const timer = setTimeout(() => {
        if (done) return
        done = true
        this.timeouts += 1
        this.lastOutcome = 'timeout'
        resolve('')
      }, budget)
      timer.unref?.()
      void Promise.resolve()
        .then(capture)
        .then(
          (value) => {
            if (done) return
            done = true
            clearTimeout(timer)
            resolve(value)
          },
          () => {
            if (done) return
            done = true
            clearTimeout(timer)
            resolve('')
          },
        )
    })
  }

  private async tick(): Promise<void> {
    // Self-heal BEFORE the gates below: both `in-flight` and `busy` early
    // returns are silent by nature, so a wedged guard would otherwise hide here
    // forever.
    if (this.isWedged()) this.forceReset('wedged-guard')
    this.lastAttemptAt = this.now()
    if (this.inFlight) {
      this.skippedInFlight += 1
      this.lastOutcome = 'in-flight'
      return
    }
    if (this.opts.isBusy && this.opts.isBusy()) {
      this.skippedBusy += 1
      this.lastOutcome = 'busy'
      return
    }
    // Issue #60 — never let the poll itself cold-start an exited browser. The
    // probe is read-only; only a definite `false` stops, unknown lets it try.
    if (this.opts.isSourceAlive) {
      let alive: boolean | undefined
      try { alive = await this.opts.isSourceAlive() } catch { alive = undefined }
      // stop() may have run while the probe was awaited — do not resurrect it.
      if (this.timer === null) return
      if (alive === false) {
        this.stop()
        this.lastOutcome = 'source-gone'
        return
      }
    }
    this.inFlight = true
    this.attempts += 1
    try {
      const stdout = await this.withTimeout(this.opts.capture)
      if (stdout === '') {
        // Either a timeout (already counted) or an empty capture: keep the
        // previous frame on purpose (silent degrade) and retry next interval.
        if (this.lastOutcome !== 'timeout') this.lastOutcome = 'no-space'
        this.noteFailure()
        return
      }
      const frame = parseFrameSentinel(stdout, ++this.seq, this.now())
      // A failed capture keeps the previous frame on purpose (silent degrade).
      if (frame !== null) {
        this.consecutiveFailures = 0
        this.latest = frame
        this.lastOkAt = this.now()
        this.ok += 1
        this.lastOutcome = 'ok'
        if (this.opts.onFrame) {
          try { this.opts.onFrame(frame) } catch { /* a push failure must not break the poll */ }
        }
      } else {
        this.noSentinel += 1
        this.lastOutcome = 'no-sentinel'
        this.noteFailure()
      }
    } catch {
      /* never throw out of a timer tick */
    } finally {
      this.inFlight = false
    }
  }
}

/**
 * The capture heredoc.
 *
 * Two fixes over the old `page.screenshot()` script:
 *  1. It captures the browser's ACTIVE tab, not the ego SESSION's preferred
 *     target. `bcdp_tab op=new` makes the new tab active in Chrome while the
 *     session target can stay on the previous page — which is why the panel
 *     used to track tab #1 forever while the inventory said #2 was active.
 *     Capturing by an explicit `Target.attachToTarget` session also avoids
 *     switching tabs (a passive observer must not steal the agent's target).
 *  2. It returns the FULL tab inventory, so the panel lists every tab instead
 *     of one synthetic row.
 *
 * `all` turns on 全模式: every tab in the space is captured in ONE process (one
 * attach/shot per tab, capped at `maxTabs`) and returned as `frames[]`, so the
 * panel can show a live picture per tab and outline whichever is active. Off =
 * 仅激活: a single image for the active tab (what the panel had before).
 *
 * The old facade path stays as a fallback: a runtime whose `cdp()` rejects a
 * sessionId still yields a frame (bound to the session page), just without
 * per-tab targeting. Images are JPEG over CDP (no temp file); the fallback
 * keeps `page.screenshot()`'s PNG file.
 */
export function buildFrameScript(spaceJson: string, opts: { all?: boolean; maxTabs?: number } = {}): string {
  const all = opts.all === true
  const maxTabs = Math.max(1, Math.min(8, opts.maxTabs ?? 6))
  return (
    `const __task = await taskSpaces.useOrCreate(${spaceJson})\n` +
    `let __tabs = []\n` +
    `try { __tabs = await browser.listTabs() } catch { __tabs = [] }\n` +
    `const __blank = (u) => /^(about:|chrome:|chrome-extension:|edge:|devtools:|data:)/.test(String(u || ''))\n` +
    `const __active = __tabs.find((t) => t.active === true) || __tabs.find((t) => !__blank(t.url)) || __tabs[0] || null\n` +
    `const __all = ${all ? 'true' : 'false'}\n` +
    `const __cap = async (t) => {\n` +
    `  try {\n` +
    `    const __att = await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true })\n` +
    `    const __sid = __att && __att.sessionId\n` +
    `    if (!__sid) return null\n` +
    `    let __u = t.url || ''\n` +
    `    let __ti = t.title || ''\n` +
    `    try {\n` +
    `      const __m = await cdp('Runtime.evaluate', { expression: '({url: location.href, title: document.title})', returnByValue: true }, __sid)\n` +
    `      const __v = (__m && __m.result && __m.result.value) || {}\n` +
    `      __u = __v.url || __u\n` +
    `      __ti = __v.title || __ti\n` +
    `    } catch {}\n` +
    `    const __s = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 70, fromSurface: true }, __sid)\n` +
    `    try { await cdp('Target.detachFromTarget', { sessionId: __sid }) } catch {}\n` +
    `    if (!__s || !__s.data) return null\n` +
    `    return { targetId: t.targetId, png: __s.data, fmt: 'jpeg', url: __u, title: __ti }\n` +
    `  } catch { return null }\n` +
    `}\n` +
    `const __frames = []\n` +
    `const __plan = __all ? __tabs.slice(0, ${maxTabs}) : (__active ? [__active] : [])\n` +
    `for (const __t of __plan) {\n` +
    `  const __img = await __cap(__t)\n` +
    `  if (__img) __frames.push(__img)\n` +
    `}\n` +
    `let __png = ''\n` +
    `let __fmt = 'jpeg'\n` +
    `let __url = ''\n` +
    `let __title = ''\n` +
    `let __targetId = ''\n` +
    `const __actImg = __frames.find((f) => __active && f.targetId === __active.targetId) || __frames[0] || null\n` +
    `if (__actImg) { __png = __actImg.png; __fmt = __actImg.fmt; __url = __actImg.url; __title = __actImg.title; __targetId = __actImg.targetId }\n` +
    `if (__png === '') {\n` +
    `  let __info = {}\n` +
    `  try { __info = await page.info() } catch { __info = {} }\n` +
    `  const __p = await page.screenshot({ fullPage: false })\n` +
    `  const __fs = await import('node:fs/promises')\n` +
    `  __png = (await __fs.readFile(__p)).toString('base64')\n` +
    `  try { await __fs.unlink(__p) } catch {}\n` +
    `  __fmt = 'png'\n` +
    `  __url = __url || __info.url || ''\n` +
    `  __title = __title || __info.title || ''\n` +
    `  if (__targetId === '') {\n` +
    `    const __match = __tabs.find((t) => (__info.url || '') !== '' && t.url === __info.url)\n` +
    `    __targetId = (__match && __match.targetId) || ''\n` +
    `  }\n` +
    `  __frames.push({ targetId: __targetId, png: __png, fmt: __fmt, url: __url, title: __title })\n` +
    `}\n` +
    `console.log(${JSON.stringify(FRAME_SENTINEL)} + JSON.stringify({ png: __png, fmt: __fmt, url: __url, title: __title, targetId: __targetId, frames: __frames, tabs: __tabs.map((t) => ({ targetId: t.targetId, url: t.url || '', title: t.title || '', active: t.active === true })) }))\n`
  )
}
