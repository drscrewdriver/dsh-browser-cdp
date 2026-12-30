// desktop-support.ts -- ask the Windows side for help, through a NARROW, declared door.
//
// WHY THIS EXISTS. A browser conversation sometimes ends in a surface the CDP session cannot reach:
// the OS file picker, a certificate prompt, a permission bubble. Those are real windows owned by the
// browser process, not by the page, so `Input.dispatch*` never lands on them. The `wpm` tool can drive
// them -- but handing the whole desktop surface to a page-driven caller would let a browsing session
// start programs and inject raw system input.
//
// So the channel is not "call wpm". It is a whitelist with a policy ceiling:
//   * only the actions named in SUPPORT_TOOLS travel at all (`support_denied` for anything else);
//   * an action whose LOUDEST fallback is louder than the caller's ceiling is refused
//     (`policy_denied`) -- the caller's policy is not widened by asking someone else to press the key;
//   * a missing sidecar is a refusal the model can act on (`support_unavailable`), never a throw.
//
// WHY worstLevel AND NOT level. `wpm` reports two numbers per action: `level` (the door this call
// took) and `worstLevel` (the loudest door it may fall back to). A ceiling checked against `level`
// would let a silent attempt quietly become a real cursor move halfway through, which is exactly the
// promise the ceiling is supposed to keep. The budget is spent on the fallback, not on the hope.
//
// THE TRANSPORT is one `wpm-mcp` process, newline-delimited JSON-RPC on stdio (the same wire
// `WPM/test/mcp-stdio.mjs` pins). It is spawned lazily on the first call, reused for the conversation
// and killed on `close()` or on a protocol failure -- a wedged sidecar must not poison later calls.

import { spawn as nodeSpawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { delimiter, dirname, isAbsolute, join, resolve as resolvePath } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appendSupportAudit } from './support-audit.ts'
import { noteSupportCall } from './support-notice.ts'

/** Refusal vocabulary of THIS channel. Distinct from the bcdp_* failure codes on purpose: these say
 *  "the desktop side did not run it", which is not the same as "the page call failed". */
export const SUPPORT_UNAVAILABLE = 'support_unavailable'
export const SUPPORT_DENIED = 'support_denied'
export const SUPPORT_POLICY = 'policy_denied'
export const SUPPORT_FAILED = 'support_failed'

export type SupportRefusal =
  | typeof SUPPORT_UNAVAILABLE
  | typeof SUPPORT_DENIED
  | typeof SUPPORT_POLICY
  | typeof SUPPORT_FAILED

/**
 * The white-listed subset of the `wpm` surface, keyed by MCP tool name.
 *
 * `worstLevel` is copied from `WPM/src/schema/tools.json` and is asserted against it by the test, so
 * the two cannot drift: a silent change to a wpm action's loudest fallback shows up as a red test here
 * rather than as a ceiling that quietly stopped meaning anything.
 *
 * Deliberately ABSENT, with the reason each one is absent:
 *   wpm_launch    starts programs -- a browsing session must not decide what runs on the desktop.
 *   wpm_drag      free-form pointer paths; a dialog is answered by clicking a control, not by tracing.
 *   wpm_mouse     button down/up with no target: usable without any lease ever being visible.
 *   wpm_sequence  batches the above in one request, which would route around every per-action check.
 */
export const SUPPORT_TOOLS: Record<string, { worstLevel: number; why: string }> = {
  wpm_status: { worstLevel: 4, why: 'read the focus/queue table before acting' },
  wpm_windows: { worstLevel: 4, why: 'find the dialog window in the first place' },
  wpm_monitors: { worstLevel: 4, why: 'place a click in physical pixels' },
  wpm_snapshot: { worstLevel: 4, why: 'read the dialog as an element table' },
  wpm_preview: { worstLevel: 4, why: 'confirm what is under a point before clicking it' },
  wpm_screenshot: { worstLevel: 4, why: 'show a human what the model sees' },
  wpm_get: { worstLevel: 4, why: 'read one property back to verify a write' },
  wpm_wait: { worstLevel: 4, why: 'let the dialog finish opening' },
  wpm_hover: { worstLevel: 4, why: 'surface a hint without pressing anything' },
  wpm_click: { worstLevel: 2, why: 'press the dialog button' },
  wpm_type: { worstLevel: 2, why: 'fill the dialog field' },
  wpm_key: { worstLevel: 1, why: 'the one dialog that only answers to a raw keystroke' },
  wpm_focus: { worstLevel: 2, why: 'bring the dialog forward without a cursor move' },
  wpm_scroll: { worstLevel: 2, why: 'reach a control below the fold of a long dialog' },
  wpm_clipboard: { worstLevel: 2, why: 'hand a path to the file picker' },
  wpm_window: { worstLevel: 3, why: 'restore a minimised dialog window' },
  wpm_handoff: { worstLevel: 2, why: 'put the desktop under the same human lease as the page' },
}

/** Default ceiling: every door down to L2 is allowed, L1 injection is not.
 *  A dialog that genuinely needs a raw keystroke makes the caller raise its own policy first --
 *  the support channel never raises it on the caller's behalf. */
export const DEFAULT_CEILING = 2

/**
 * Explicit L1 opt-in surface: the ONLY addition is wpm_mouse, and only for a DesktopSupport
 * instance constructed with allowSystemInput:true. It is never merged into SUPPORT_TOOLS, so the
 * default whitelist/ceiling remains unchanged. wpm_key/clipboard injection stay absent.
 */
export const SYSTEM_INPUT_OPT_IN_TOOLS: Record<string, { worstLevel: number; why: string }> = {
  ...Object.fromEntries(Object.entries(SUPPORT_TOOLS).filter(([name]) => name !== 'wpm_key')),
  wpm_mouse: { worstLevel: 1, why: 'explicit L1 opt-in: click a patternless owned native dialog button' },
}

/** Complete sidecar gates for the explicit opt-in. The host ceiling and precheck are separate; this
 * only travels after the user enabled BCD's dialogSystemInput / DesktopSupport allowSystemInput. */
export const SYSTEM_INPUT_ENV: Record<string, string> = {
  WPM_POLICY: 'full',
  WPM_TAKEOVER_ALLOWED: '1',
  WPM_MOUSE_INJECT_ALLOWED: '1',
  WPM_REQUIRE_SYSTEM_INPUT_APPROVAL: '0',
  WPM_MCP_SYSTEM_INPUT: 'allow',
  WPM_TAKEOVER_ARM_MS: '100',
  WPM_OVERLAY: '1',
  WPM_SETTLE_MS: '100',
}

export interface SupportCall {
  tool: string
  args?: Record<string, unknown>
}

/**
 * WPM 0.40.0 exposes ONE MCP tool named `wpm` whose `action` argument selects the old
 * per-action surface (`wpm_windows` -> {action:'windows'}, ...). The browser-side names stay
 * stable because they are the policy whitelist vocabulary; only the wire call is translated.
 */
export function toWpmToolCall(tool: string, args: Record<string, unknown> = {}): { name: 'wpm'; arguments: Record<string, unknown> } {
  const action = tool.startsWith('wpm_') ? tool.slice(4) : tool
  return { name: 'wpm', arguments: { ...args, action } }
}

export interface SupportResult {
  ok: boolean
  tool: string
  via: 'support'
  caller: string
  origin?: string
  reason?: string
  refusal?: SupportRefusal
  /** The sidecar's own text, verbatim. Never rewritten into a bcdp_* message. */
  text?: string
  /** The sidecar's structured result, when it had one. */
  data?: unknown
  /** Loudness the sidecar/action reports as actually used (1 = L1 system input). */
  level?: number
  takeover?: boolean
  foregroundTaken?: boolean
}

/** One line per call. The audit lives in the caller (task_46 wires it): this module only hands over
 *  the facts, so the file that gets the row stays the caller's business. */
export interface SupportAuditRow {
  at: number
  tool: string
  caller: string
  origin?: string
  reason?: string
  ok: boolean
  refusal?: SupportRefusal
  worstLevel: number
  ceiling: number
  level?: number
  takeover?: boolean
  foregroundTaken?: boolean
}

export interface ResolvedBinary {
  command: string
  args: string[]
  /** How it was found, for the refusal text: a wrong PATH is the usual reason a sidecar is missing. */
  source: 'env' | 'config' | 'installed' | 'path-shim' | 'path-exe'
}

export interface ResolveOptions {
  /** Plugin-configured WPM binary (below explicit / DSH_WPM_MCP, above installed and PATH). */
  configuredBinary?: string
  /** Package dirs to check for host-installed dsh-windows-parallel-mcp; tests inject, default walks from this module. */
  installedCandidates?: string[]
  /** Node executable used to run an installed .js/.mjs bin entry (default process.execPath). */
  nodeExecutable?: string
  platform?: NodeJS.Platform
}

export interface DesktopSupportOptions {
  /** Explicit absolute path or command name; beats DSH_WPM_MCP, configuredBinary, host-installed WPM and PATH. */
  binary?: string
  /** Configured WPM binary; never read from page content. */
  configuredBinary?: string
  /** Candidate host-installed package dirs (tests inject). */
  installedCandidates?: string[]
  /** Node executable for installed .js/.mjs bin entries. */
  nodeExecutable?: string
  env?: Record<string, string | undefined>
  /** The caller's policy ceiling (1..4, 1 = loudest). Defaults to DEFAULT_CEILING. */
  ceiling?: number
  /** Explicit L1 opt-in: adds wpm_mouse to this instance only, defaults ceiling to 1 and passes
   *  the complete WPM takeover/mouse/approval env gates to the sidecar. Default false. */
  allowSystemInput?: boolean
  /** Who is asking. Stamped on every result so a human reading the panel knows the origin. */
  caller?: string
  /** Handshake + per-call budget. */
  timeoutMs?: number
  origin?: string
  reason?: string
  /** Injected for tests: a fake child process instead of a real spawn. */
  spawn?: typeof nodeSpawn
  /** Called once per call, after the verdict, on every path (allowed, refused, failed). */
  audit?: (row: SupportAuditRow) => void
  now?: () => number
}

/** True when the action may travel at all. Kept as a function so the test can prove the direction. */
export function isAllowedTool(tool: string): boolean {
  return Object.prototype.hasOwnProperty.call(SUPPORT_TOOLS, tool)
}

/**
 * The policy verdict for one tool, without running anything.
 *
 * Level numbers are LOUDNESS: 1 is real system input, 4 is silent. A ceiling of 2 means "L2 and
 * quieter", so the test is `worstLevel < ceiling`. Getting this backwards would deny every read and
 * allow every keystroke, which is why it is one named function rather than an inline comparison.
 */
export function policyVerdict(
  tool: string,
  ceiling: number,
  tools: Record<string, { worstLevel: number; why: string }> = SUPPORT_TOOLS,
): { ok: true; worstLevel: number } | { ok: false; refusal: SupportRefusal; text: string } {
  const allowed = Object.prototype.hasOwnProperty.call(tools, tool)
  if (!allowed) {
    return {
      ok: false,
      refusal: SUPPORT_DENIED,
      text:
        `${SUPPORT_DENIED}: ${tool} is not on the support whitelist. ` +
        `Allowed: ${Object.keys(tools).sort().join(', ')}`,
    }
  }
  const worstLevel = tools[tool].worstLevel
  if (worstLevel < ceiling) {
    return {
      ok: false,
      refusal: SUPPORT_POLICY,
      text:
        `${SUPPORT_POLICY}: ${tool} may fall back to level ${worstLevel}, louder than the caller's ` +
        `ceiling ${ceiling}. Nothing was dispatched. Raise the policy at the caller, not here.`,
    }
  }
  return { ok: true, worstLevel }
}

export interface SupportPrecheckOk {
  ok: true
  ceiling: number
  worstLevel: number
  tools: string[]
}

export interface SupportPrecheckRefused {
  ok: false
  refusal: SupportRefusal
  /** The first tool in the batch that cannot run under this ceiling. */
  tool: string
  /** All tools the batch wanted, in order, for the refusal text. */
  tools: string[]
  text: string
}

export type SupportPrecheck = SupportPrecheckOk | SupportPrecheckRefused

/**
 * Validate a WHOLE scenario up front: every tool must be whitelisted and within the ceiling.
 * No spawn, no UI: a single wpm_key (or any unlisted tool) in the batch refuses the batch with
 * zero side effects. That is the difference between "the second step was denied after the first
 * click landed" and "nothing happened at all".
 */
export function precheckSupportBatch(
  calls: readonly (SupportCall | string)[],
  ceiling: number,
  tools: Record<string, { worstLevel: number; why: string }> = SUPPORT_TOOLS,
): SupportPrecheck {
  const names = calls.map((call) => (typeof call === 'string' ? call : call.tool))
  let worstLevel = 0
  for (const tool of names) {
    const verdict = policyVerdict(tool, ceiling, tools)
    if (!verdict.ok) {
      return {
        ok: false,
        refusal: verdict.refusal,
        tool,
        tools: names,
        text: `batch precheck refused before any spawn or UI action: ${verdict.text}`,
      }
    }
    worstLevel = Math.max(worstLevel, verdict.worstLevel)
  }
  return { ok: true, ceiling, worstLevel, tools: names }
}

const WIN_EXTS = ['.cmd', '.bat', '.exe', '']

/**
 * Candidate package dirs for the host-installed WPM. Derived ONLY from this module's own location
 * (never from page content): walking up from the installed lib/ lands in the profile's
 * node_modules, where dsh-windows-parallel-mcp sits beside dsh-browser-cdp. In the monorepo source
 * tree the same walk reaches mine-dsh-plugins/dsh-windows-parallel-mcp.
 */
function defaultInstalledCandidates(): string[] {
  const out: string[] = []
  try {
    let dir = dirname(fileURLToPath(import.meta.url))
    for (let i = 0; i < 6; i++) {
      out.push(join(dir, 'node_modules', 'dsh-windows-parallel-mcp'))
      out.push(join(dir, 'dsh-windows-parallel-mcp'))
      const parent = dirname(dir)
      if (parent === dir) break
      dir = parent
    }
  } catch {
    /* non-file module: no location-derived candidates */
  }
  return out
}

/** Wrap a command path for this platform: .cmd/.bat via ComSpec, .js/.mjs via Node when installed. */
function runCommand(
  commandPath: string,
  source: ResolvedBinary['source'],
  win: boolean,
  env: Record<string, string | undefined>,
  opts: ResolveOptions,
): ResolvedBinary {
  if (win && /\.(cmd|bat)$/i.test(commandPath)) {
    return { command: env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${commandPath}"`], source }
  }
  if (source === 'installed' && /\.(mjs|cjs|js)$/i.test(commandPath)) {
    return { command: opts.nodeExecutable ?? process.execPath, args: [commandPath], source }
  }
  return { command: commandPath, args: [], source }
}

/**
 * The `bin.wpm-mcp` entry of an installed dsh-windows-parallel-mcp package. A published bin may be
 * a string or a map; an .mjs entry is run with Node (Windows cannot spawn .mjs directly).
 */
function installedBinary(pkgDir: string, env: Record<string, string | undefined>, opts: ResolveOptions, win: boolean): ResolvedBinary | null {
  const pkgJson = join(pkgDir, 'package.json')
  if (!existsSync(pkgJson)) return null
  let pkg: { bin?: unknown }
  try {
    pkg = JSON.parse(readFileSync(pkgJson, 'utf8')) as { bin?: unknown }
  } catch {
    return null
  }
  const bin = pkg.bin
  const rel =
    typeof bin === 'string'
      ? bin
      : bin && typeof bin === 'object' && typeof (bin as Record<string, unknown>)['wpm-mcp'] === 'string'
        ? ((bin as Record<string, unknown>)['wpm-mcp'] as string)
        : ''
  if (!rel.trim()) return null
  const entry = resolvePath(pkgDir, rel.trim())
  if (!existsSync(entry)) return null
  return runCommand(entry, 'installed', win, env, opts)
}

/**
 * Find the sidecar binary. Pure (given an env map and options) so the "is it installed" answer is
 * testable without a desktop session. Precedence (the plan's order):
 *   1. explicit override: opts.binary, else env DSH_WPM_MCP (legacy override);
 *   2. configuredBinary (plugin config; never from the page);
 *   3. host-installed dsh-windows-parallel-mcp -> package.json bin.wpm-mcp;
 *   4. `wpm-mcp` on PATH, preferring a real .exe over a .cmd shim on Windows;
 *   otherwise null -> caller answers support_unavailable with an actionable text.
 */
export function resolveBinary(
  env: Record<string, string | undefined>,
  explicit?: string,
  opts: ResolveOptions = {},
): ResolvedBinary | null {
  const win = (opts.platform ?? process.platform) === 'win32'
  const direct = (explicit ?? '').trim() || (env.DSH_WPM_MCP ?? '').trim()
  if (direct) return runCommand(direct, 'env', win, env, opts)

  const configured = (opts.configuredBinary ?? '').trim()
  if (configured) return runCommand(configured, 'config', win, env, opts)

  const candidates = opts.installedCandidates ?? defaultInstalledCandidates()
  for (const pkgDir of candidates) {
    const found = installedBinary(pkgDir, env, opts, win)
    if (found) return found
  }

  const dirs = (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean)
  const exts = win ? WIN_EXTS : ['']
  let shim: ResolvedBinary | null = null
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, 'wpm-mcp' + ext)
      if (!existsSync(candidate)) continue
      if (win && ext === '') continue // an extensionless file is not executable on Windows
      // A real executable (or any script on POSIX) can be spawned directly.
      if (!win || ext === '.exe') return { command: candidate, args: [], source: 'path-exe' }
      // A `.cmd`/`.bat` shim needs the command interpreter; remember it but keep looking for a .exe.
      if (!shim) {
        shim = {
          command: env.ComSpec ?? 'cmd.exe',
          args: ['/d', '/s', '/c', `"${candidate}"`],
          source: 'path-shim',
        }
      }
    }
    if (shim) break // first PATH hit wins, like the OS
  }
  return shim
}

interface RpcMessage {
  id?: number
  result?: unknown
  error?: { code?: number; message?: string }
}

interface Transport {
  send(line: string): boolean
  onLine(handler: (msg: RpcMessage) => void): void
  onExit(handler: (detail: string) => void): void
  kill(): void
}

function childTransport(child: ReturnType<typeof nodeSpawn>): Transport {
  let buf = ''
  const lineHandlers: Array<(msg: RpcMessage) => void> = []
  const exitHandlers: Array<(detail: string) => void> = []
  child.stdout?.on('data', (chunk: Buffer) => {
    buf += chunk.toString('utf8')
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      const raw = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      if (!raw) continue
      let msg: RpcMessage
      try {
        msg = JSON.parse(raw) as RpcMessage
      } catch {
        // A non-JSON line on stdout is transport corruption, not a result: surface it as an exit.
        for (const h of exitHandlers) h('non-JSON line on stdout')
        continue
      }
      for (const h of lineHandlers) h(msg)
    }
  })
  child.on('error', (err: Error) => {
    for (const h of exitHandlers) h(err.message)
  })
  child.on('exit', (code: number | null) => {
    for (const h of exitHandlers) h(`exited with code ${code}`)
  })
  return {
    send: (line) => Boolean(child.stdin?.write(line + '\n')),
    onLine: (h) => lineHandlers.push(h),
    onExit: (h) => exitHandlers.push(h),
    kill: () => {
      try {
        child.kill()
      } catch {
        /* already gone */
      }
    },
  }
}

/**
 * The channel. `call()` is the whole public surface: it never throws and it always answers with a
 * `via: 'support'` result, so a caller can log one row without branching on exceptions.
 */
export class DesktopSupport {
  readonly caller: string
  readonly ceiling: number
  private readonly opts: DesktopSupportOptions
  private readonly tools: Record<string, { worstLevel: number; why: string }>
  private readonly allowSystemInput: boolean
  private transport: Transport | null = null
  private pending = new Map<number, (msg: RpcMessage) => void>()
  private seq = 0
  private dead = false
  private deadDetail = ''
  private ready: Promise<{ refusal: SupportRefusal; text: string } | null> | null = null

  constructor(opts: DesktopSupportOptions = {}) {
    this.opts = opts
    this.caller = opts.caller ?? 'bcdp'
    this.allowSystemInput = opts.allowSystemInput === true
    this.tools = this.allowSystemInput ? SYSTEM_INPUT_OPT_IN_TOOLS : SUPPORT_TOOLS
    this.ceiling = opts.ceiling ?? (this.allowSystemInput ? 1 : DEFAULT_CEILING)
  }

  /** Whether a sidecar could be found at all, without spawning it. */
  available(): boolean {
    return resolveBinary(this.opts.env ?? process.env, this.opts.binary, this.resolveOptions()) !== null
  }

  private resolveOptions(): ResolveOptions {
    return {
      ...(this.opts.configuredBinary !== undefined ? { configuredBinary: this.opts.configuredBinary } : {}),
      ...(this.opts.installedCandidates !== undefined ? { installedCandidates: this.opts.installedCandidates } : {}),
      ...(this.opts.nodeExecutable !== undefined ? { nodeExecutable: this.opts.nodeExecutable } : {}),
    }
  }

  /**
   * Wholesale policy precheck for one scenario. NO whitelist/policy verdict may escape it: if ANY
   * step is refused the caller gets a refusal BEFORE this channel is spawned or any UI action runs.
   * Read-only (no spawn, no audit row); the caller decides what to do with the verdict.
   */
  precheck(calls: readonly (SupportCall | string)[]): SupportPrecheck {
    return precheckSupportBatch(calls, this.ceiling, this.tools)
  }

  async call(call: SupportCall): Promise<SupportResult> {
    const base = {
      tool: call.tool,
      via: 'support' as const,
      caller: this.caller,
      origin: this.opts.origin,
      reason: this.opts.reason,
    }
    const verdict = policyVerdict(call.tool, this.ceiling, this.tools)
    if (!verdict.ok) {
      this.audit({ tool: call.tool, ok: false, refusal: verdict.refusal, worstLevel: -1 })
      return { ...base, ok: false, refusal: verdict.refusal, text: verdict.text }
    }

    const started = this.ready ?? (this.ready = this.start())
    const notReady = await started
    if (notReady) {
      this.audit({ tool: call.tool, ok: false, refusal: notReady.refusal, worstLevel: verdict.worstLevel })
      return { ...base, ok: false, refusal: notReady.refusal, text: notReady.text }
    }

    const reply = await this.request('tools/call', toWpmToolCall(call.tool, call.args ?? {}))
    if (!reply) {
      const text = `${SUPPORT_FAILED}: the sidecar did not answer ${call.tool}${this.deadDetail ? ` (${this.deadDetail})` : ''}`
      this.audit({ tool: call.tool, ok: false, refusal: SUPPORT_FAILED, worstLevel: verdict.worstLevel })
      return { ...base, ok: false, refusal: SUPPORT_FAILED, text }
    }
    if (reply.error) {
      const text = `${SUPPORT_FAILED}: ${reply.error.message ?? 'the sidecar returned an error'}`
      this.audit({ tool: call.tool, ok: false, refusal: SUPPORT_FAILED, worstLevel: verdict.worstLevel })
      return { ...base, ok: false, refusal: SUPPORT_FAILED, text }
    }

    const { text, data, isError } = unpackToolResult(reply.result)
    const structured = data && typeof data === 'object' ? data as { ok?: unknown; refusal?: unknown; text?: unknown; level?: unknown; takeover?: unknown; focusTaken?: unknown; foregroundTaken?: unknown } : undefined
    const refused = isError || structured?.ok === false
    const body = text !== '' ? text : typeof structured?.text === 'string' ? structured.text : ''
    const rawLevel = structured?.level
    let level = typeof rawLevel === 'number' ? rawLevel : typeof rawLevel === 'string' && /^L?1$/i.test(rawLevel) ? 1 : undefined
    if (level === undefined) {
      const fromText = /\blevel=L(\d)\b/.exec(body)
      if (fromText) level = Number(fromText[1])
    }
    const takeoverRaw = structured?.takeover
    const hasTakeover = takeoverRaw !== undefined
    const takeover = takeoverRaw === true || takeoverRaw === 'true' || takeoverRaw === 'on'
    const fgRaw = structured?.foregroundTaken ?? structured?.focusTaken
    const hasFg = fgRaw !== undefined
    const foregroundTaken = fgRaw === true || fgRaw === 'true'
    const meta = {
      ...(level !== undefined ? { level } : {}),
      ...(hasTakeover ? { takeover } : {}),
      ...(hasFg ? { foregroundTaken } : {}),
    }
    this.audit({ tool: call.tool, ok: !refused, worstLevel: verdict.worstLevel, ...meta })
    return {
      ...base,
      ok: !refused,
      ...(refused ? { refusal: SUPPORT_FAILED } : {}),
      text: body,
      data,
      ...meta,
    }
  }

  close(): void {
    this.dead = true
    this.deadDetail = 'closed by the caller'
    this.transport?.kill()
    this.transport = null
    this.pending.clear()
  }

  private audit(row: Omit<SupportAuditRow, 'at' | 'caller' | 'origin' | 'reason' | 'ceiling'>): void {
    const full: SupportAuditRow = {
      at: (this.opts.now ?? Date.now)(),
      caller: this.caller,
      origin: this.opts.origin,
      reason: this.opts.reason,
      ceiling: this.ceiling,
      ...row,
    }
    // THE PANEL'S LINE IS WRITTEN HERE, not at the call sites, so a new verdict path cannot forget it:
    // the notice is the only thing a watcher sees for an action that happens off the page.
    noteSupportCall({ tool: full.tool, caller: full.caller, ok: full.ok, refusal: full.refusal, at: full.at })
    this.opts.audit?.(full)
  }

  /** Start the child and complete the MCP handshake. Resolves to null on success, or a refusal. */
  private async start(): Promise<{ refusal: SupportRefusal; text: string } | null> {
    const resolved = resolveBinary(this.opts.env ?? process.env, this.opts.binary, this.resolveOptions())
    if (!resolved) {
      return {
        refusal: SUPPORT_UNAVAILABLE,
        text:
          `${SUPPORT_UNAVAILABLE}: no wpm-mcp found. Checked explicit override / DSH_WPM_MCP, ` +
          `configured binary, host-installed dsh-windows-parallel-mcp (package.json bin.wpm-mcp), then PATH. ` +
          `Install the WPM plugin in this host profile or set DSH_WPM_MCP / the configured path; nothing was dispatched.`,
      }
    }
    const spawnFn = this.opts.spawn ?? nodeSpawn
    const spawnEnv = this.allowSystemInput
      ? { ...(this.opts.env ?? process.env), ...SYSTEM_INPUT_ENV }
      : undefined
    let child: ReturnType<typeof nodeSpawn>
    try {
      child = spawnFn(resolved.command, resolved.args, {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
        ...(spawnEnv ? { env: spawnEnv } : {}),
      })
    } catch (err) {
      return {
        refusal: SUPPORT_UNAVAILABLE,
        text: `${SUPPORT_UNAVAILABLE}: ${resolved.command} could not be started (${(err as Error).message}).`,
      }
    }
    const transport = childTransport(child)
    this.transport = transport
    transport.onExit((detail) => {
      this.dead = true
      this.deadDetail = detail
      for (const [, res] of this.pending) res({ error: { message: detail } })
      this.pending.clear()
    })
    transport.onLine((msg) => {
      const id = msg.id
      if (typeof id !== 'number') return // notifications are not answers
      const res = this.pending.get(id)
      if (res) {
        this.pending.delete(id)
        res(msg)
      }
    })

    const init = await this.request('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'dsh-browser-cdp/support', version: '1' },
    })
    if (!init || init.error) {
      this.transport?.kill()
      this.transport = null
      this.transport = null
      return {
        refusal: SUPPORT_UNAVAILABLE,
        text:
          `${SUPPORT_UNAVAILABLE}: wpm-mcp did not complete the MCP handshake` +
          `${init?.error?.message ? ` (${init.error.message})` : ''}.`,
      }
    }
    this.transport.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))
    return null
  }

  /** One JSON-RPC round trip with a timeout. Returns null when no answer arrived in budget. */
  private request(method: string, params: Record<string, unknown>): Promise<RpcMessage | null> {
    const transport = this.transport
    if (!transport || this.dead) return Promise.resolve(null)
    const id = ++this.seq
    const budget = this.opts.timeoutMs ?? 15_000
    return new Promise<RpcMessage | null>((resolve) => {
      let done = false
      const finish = (msg: RpcMessage | null) => {
        if (done) return
        done = true
        this.pending.delete(id)
        clearTimeout(timer)
        resolve(msg)
      }
      const timer = setTimeout(() => {
        this.deadDetail = `${method} timed out after ${budget}ms`
        finish(null)
      }, budget)
      this.pending.set(id, finish)
      const wrote = transport.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
      if (!wrote) {
        this.deadDetail = 'the sidecar stdin is closed'
        finish(null)
      }
    })
  }
}

/** MCP wraps a tool answer as `{ content: [{type:'text',text}], structuredContent?, isError? }`. */
export function unpackToolResult(result: unknown): {
  text: string
  data: unknown
  isError: boolean
} {
  const r = (result ?? {}) as {
    content?: Array<{ type?: string; text?: string }>
    structuredContent?: unknown
    isError?: boolean
  }
  const parts = Array.isArray(r.content) ? r.content : []
  const text = parts
    .filter((p) => p && p.type === 'text' && typeof p.text === 'string')
    .map((p) => p.text as string)
    .join('\n')
  return { text, data: r.structuredContent, isError: r.isError === true }
}

/** One channel per caller, cached so a conversation reuses one sidecar process. */
const channels = new Map<string, DesktopSupport>()

export function desktopSupport(opts: DesktopSupportOptions = {}): DesktopSupport {
  const key = `${opts.caller ?? 'bcdp'}|${opts.ceiling ?? DEFAULT_CEILING}|${opts.binary ?? ''}|${opts.origin ?? ''}|${opts.allowSystemInput === true ? 'sys' : 'std'}`
  const hit = channels.get(key)
  if (hit) return hit
  const created = new DesktopSupport({
    ...opts,
    // The default investigator's line: the same JSONL the panel actions use, through its one writer.
    audit: opts.audit ?? ((row) => void appendSupportAudit(row)),
  })
  channels.set(key, created)
  return created
}

/** Test/reset hook: drop the cached channels and kill their children. */
export function closeAllSupportChannels(): void {
  for (const [, ch] of channels) ch.close()
  channels.clear()
}
