/**
 * src/cdp/launcher.ts — M0.9 local browser launcher (stage 2b, T2.12–T2.15).
 *
 * Launches a locally installed Chrome/Chromium with an explicit debugging
 * port and a MANAGED profile directory, records the instance in
 * `launcher.json`, and reuses only instances it started itself (T2.13).
 * Everything side-effecting (fs / process / network / clock) is injectable,
 * so the unit tests run without a real Chrome (T2.17 fixtures).
 *
 * Design notes:
 * - The port is allocated up front with `net` (listen(0) → close → reuse),
 *   NOT `--remote-debugging-port=0` + DevToolsActivePort: T2.11 left the
 *   port-file mechanism unverified on Windows, and the design's documented
 *   fallback is an explicit port (design-cdp-local-launch.md §9).
 * - Stop is kill-tree (taskkill /T /F on win32): Browser.close needs a WS
 *   client in the host process where global WebSocket is not guaranteed.
 *   A short grace poll reports the process is really gone (T2.14).
 * - No reverse fallback: `local` mode failures never reach out to a remote
 *   endpoint, and vice versa (T2.16).
 */
import { spawn as nodeSpawn, spawnSync as nodeSpawnSync, type ChildProcess } from 'node:child_process'
import { createServer } from 'node:net'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pluginCacheRoot } from '../dsh-home.ts'
import { obscuraFontArgv, resolveObscuraFontPlan, type FontProbe } from '../fonts.ts'
import type { MoliLayout } from '../types.ts'
import { windowsListenerPid } from './port-owner.ts'

// ── injectable IO ───────────────────────────────────────────────────────────

export interface LaunchIo {
  exists?: (path: string) => boolean
  readFile?: (path: string) => string
  writeFile?: (path: string, data: string) => void
  removeFile?: (path: string) => void
  isAlive?: (pid: number) => boolean
  killTree?: (pid: number) => void
  /** PID listening on a TCP port (issue #56). win32: netstat lookup finds the
   *  REAL browser when the recorded pid was a wrapper that exited. */
  listenerPid?: (port: number) => number | null
  spawn?: (bin: string, args: readonly string[], env?: Record<string, string>) => { pid: number }
  fetchVersion?: (url: string) => Promise<{ ok: boolean; instanceId?: string }>
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  makePort?: () => Promise<number>
  /** Effective UID of the current process. Injectable so the root/no-sandbox
   *  path (issue #22 M-A) is testable without actually being root. */
  euid?: () => number
  /** Environment snapshot. Injectable so the headless fallback (issue #22 M-B)
   *  is testable without touching the real process env. */
  env?: () => Record<string, string | undefined>
}

const defaultIo = (): Required<LaunchIo> => ({
  exists: (path) => existsSync(path),
  readFile: (path) => readFileSync(path, 'utf8'),
  writeFile: (path, data) => {
    mkdirSync(join(path, '..'), { recursive: true })
    writeFileSync(path, data, 'utf8')
  },
  removeFile: (path) => {
    try { rmSync(path) } catch { /* already gone */ }
  },
  isAlive: (pid) => {
    try { process.kill(pid, 0); return true } catch { return false }
  },
  killTree: (pid) => {
    if (process.platform === 'win32') {
      // taskkill with /T takes the whole Chrome child tree down (T2.14 ②).
      try { nodeSpawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* best-effort */ }
      return
    }
    try { process.kill(pid, 'SIGKILL') } catch { /* already gone */ }
  },
  spawn: (bin, args, env) => {
    const child: ChildProcess = nodeSpawn(bin, args, {
      detached: true,
      stdio: 'ignore',
      ...(env === undefined ? {} : { env: { ...process.env, ...env } }),
    })
    child.unref()
    return { pid: child.pid ?? 0 }
  },
  fetchVersion: async (url) => {
    // Issue #56: the timeout keeps a port that accepts TCP but never answers
    // HTTP from dragging the caller down; the body carries the instance
    // identity (webSocketDebuggerUrl tail) used for reuse/stop matching.
    const res = await fetch(url, { signal: AbortSignal.timeout(1500) })
    if (!res.ok) return { ok: false }
    try {
      const json = (await res.json()) as { webSocketDebuggerUrl?: string }
      const ws = json.webSocketDebuggerUrl
      if (typeof ws !== 'string' || ws === '') return { ok: true }
      const tail = new URL(ws).pathname.split('/').filter(Boolean).pop()
      return { ok: true, ...(tail ? { instanceId: tail } : {}) }
    } catch {
      return { ok: true }
    }
  },
  listenerPid: (port) => (process.platform === 'win32' ? windowsListenerPid(port) : null),
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  euid: () => (typeof process.geteuid === 'function' ? process.geteuid() : -1),
  env: () => process.env,
  makePort: async () => {
    const server = createServer()
    const port = await new Promise<number>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        if (address && typeof address === 'object') resolve(address.port)
        else reject(new Error('no port'))
      })
    })
    server.close()
    return port
  },
})

// ── binary discovery (T2.12) ────────────────────────────────────────────────

/**
 * Env-var-driven probe of the usual Windows install dirs — the ONE canonical
 * list, consumed by both the launcher (`discoverChromeBinary`) and the
 * doctor's `windowsChromeCandidates()` in index.ts, so the two can never
 * drift again. Issue #19: the launcher's hardcoded list only knew 64-bit
 * Edge, so a machine with just the 32-bit Edge (`Program Files (x86)`) got
 * "No Chrome/Chromium/Edge binary found" while `bcdp_doctor` happily
 * reported the very same binary.
 *
 * Issue #19 family, second pass: the same doctor-vs-launcher drift existed on
 * the other two platforms — the launcher knew exactly one macOS bundle
 * (Google Chrome in /Applications) and four fixed /usr/bin paths, while the
 * doctor probed Chromium/Edge/Brave bundles, `~/Applications`, bare PATH
 * names and /opt. The canonical darwin/posix lists now live HERE and the
 * doctor delegates, so "installed" means the same thing to both again.
 */
export function windowsEnvChromeCandidates(env: Record<string, string | undefined>): string[] {
  const pf = env.ProgramFiles
  const pfx86 = env['ProgramFiles(x86)']
  const local = env.LOCALAPPDATA
  const b = (p: string | undefined): string | undefined => (p ? p.replace(/\\+$/, '') : p)
  return [
    b(pf) + '\\Google\\Chrome\\Application\\chrome.exe',
    b(pfx86) + '\\Google\\Chrome\\Application\\chrome.exe',
    b(local) + '\\Google\\Chrome\\Application\\chrome.exe',
    b(pf) + '\\Microsoft\\Edge\\Application\\msedge.exe',
    b(pfx86) + '\\Microsoft\\Edge\\Application\\msedge.exe',
    b(local) + '\\Microsoft\\Edge\\Application\\msedge.exe',
    b(pfx86) + '\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
    b(local) + '\\BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  ].filter(Boolean) as string[]
}

/** Last-resort absolute paths for machines with a mangled environment. */
const WIN32_FALLBACK_CANDIDATES: readonly string[] = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
]

/**
 * macOS Chrome-family `.app` bundles the doctor has always probed — Chrome
 * on macOS is never on PATH: the binary lives inside the bundle at
 * `<App>.app/Contents/MacOS/<binary>`. Canonical here so the launcher finds
 * the same installs the doctor reports (issue #19 family).
 */
export const DARWIN_CHROME_BUNDLES: readonly string[] = [
  'Google Chrome.app/Contents/MacOS/Google Chrome',
  'Chromium.app/Contents/MacOS/Chromium',
  'Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'Brave Browser.app/Contents/MacOS/Brave Browser',
  'Tungsten Edge.app/Contents/MacOS/Tungsten Edge',
]

/** System-wide first, then per-user `/Applications` (matches the README). */
export function darwinChromeCandidates(env: Record<string, string | undefined> = process.env): string[] {
  const roots = ['/Applications']
  if (env.HOME) roots.push(`${env.HOME}/Applications`)
  const out: string[] = []
  for (const root of roots) {
    for (const bundle of DARWIN_CHROME_BUNDLES) {
      out.push(`${root}/${bundle}`)
    }
  }
  return out
}

/**
 * POSIX Chrome-family binaries — bare names are expanded over `PATH`
 * (name-major, so `google-chrome-stable` anywhere on PATH beats `google-chrome`
 * in the first dir, exactly the doctor's old walk), interleaved with the fixed
 * absolute locations. Canonical here so the launcher and the doctor agree.
 */
export const POSIX_CHROME_BINS: readonly string[] = [
  'google-chrome-stable',
  'google-chrome',
  'chromium',
  'chromium-browser',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/opt/google/chrome/google-chrome',
]

export function posixChromeCandidates(env: Record<string, string | undefined> = process.env): string[] {
  const dirs = (env.PATH ?? '').split(':').filter(Boolean)
  const out: string[] = []
  for (const name of POSIX_CHROME_BINS) {
    if (name.includes('/')) {
      out.push(name)
      continue
    }
    for (const dir of dirs) out.push(`${dir}/${name}`)
  }
  return out
}

/**
 * `chrome-headless-shell` 的二进制名。它**不是**另一种引擎：是 Chrome 官方的
 * 无 UI 真内核（与桌面 Chrome 同源、同一套 CDP），所以不新增 `kind`，只是
 * 发现链多一批候选。单独成表是为了让候选顺序保持「主浏览器优先」——装了桌面
 * Chrome 的用户不该被判成 headless-shell。
 *
 * 安装位置（`puppeteer browsers install chrome-headless-shell` 或官方 zip 解压）：
 *   - Windows: `%LOCALAPPDATA%\chrome-headless-shell\chrome-headless-shell.exe`
 *   - POSIX/macOS: PATH 上的 `chrome-headless-shell`（无固定安装根，故走 PATH）
 */
export const HEADLESS_SHELL_NAMES: readonly string[] = [
  'chrome-headless-shell',
  'chrome-headless-shell.exe',
  'headless_shell',
  'headless_shell.exe',
]

/** True when `bin` is a chrome-headless-shell executable (by basename). */
export function isHeadlessShellBinary(bin: string): boolean {
  const name = bin.split(/[\\/]/).pop() ?? ''
  return HEADLESS_SHELL_NAMES.some((known) => known.toLowerCase() === name.toLowerCase())
}

/**
 * The headless-shell part of the discovery chain, in two forms:
 *   - Windows: `<LOCALAPPDATA>\chrome-headless-shell\<exe>`
 *   - every platform: each PATH dir joined with each name
 *
 * Only executable-shaped names are expanded (`*.exe` on Windows, the bare names
 * elsewhere); a PATH probe cannot resolve name → `.exe` by itself, and the
 * readiness gate is the real check anyway.
 */
/** Directory read that never throws (a missing cache root is the normal case). */
function readDirSafe(dir: string): string[] {
  try {
    return readdirSync(dir)
  } catch {
    return []
  }
}

/**
 * Order version directory names newest-first, so a machine carrying several
 * downloaded kernels keeps using the one Chrome auto-updated last. Pure string
 * compare would put '99.0' after '124.0' — split numeric segments instead.
 */
export function compareVersionDesc(a: string, b: string): number {
  const pa = a.split(/[^0-9]+/).filter(Boolean).map(Number)
  const pb = b.split(/[^0-9]+/).filter(Boolean).map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pb[i] ?? -1) - (pa[i] ?? -1)
    if (d !== 0) return d
  }
  return a.localeCompare(b)
}

export function headlessShellCandidates(
  platform: string,
  env: Record<string, string | undefined> = process.env,
  listDir: (dir: string) => string[] = readDirSafe,
): string[] {
  const win = platform === 'win32'
  const isExeName = (name: string) => (win ? /\.exe$/i.test(name) : !/\.exe$/i.test(name))
  const out: string[] = []
  if (win) {
    const local = (env.LOCALAPPDATA ?? '').replace(/\\+$/, '')
    if (local !== '') {
      for (const name of HEADLESS_SHELL_NAMES) {
        if (isExeName(name)) out.push(`${local}\\chrome-headless-shell\\${name}`)
      }
    }
  }
  // P1-C / T8 — darwin roots, in the spec's priority order. Without this a
  // macOS user who installed the kernel (puppeteer's default landing spot) had
  // every probe miss it, because PATH never contains a versioned cache dir.
  if (platform === 'darwin') {
    const home = (env.HOME ?? '').replace(/\/+$/, '')
    if (home !== '') {
      // 1. ~/Applications bundle. Rare in practice, but a hand-installed shim
      //    lives here and must not be shadowed by the cache below.
      for (const name of HEADLESS_SHELL_NAMES) {
        if (isExeName(name)) out.push(`${home}/Applications/chrome-headless-shell.app/Contents/MacOS/${name}`)
      }
      // 2. puppeteer cache: `@puppeteer/browsers install chrome-headless-shell`
      //    writes ~/.cache/puppeteer/chrome-headless-shell/<version>/. One level
      //    of version dirs, newest first; both macOS arches are listed because
      //    the running process's arch is not part of the pure candidate list.
      const root = `${home}/.cache/puppeteer/chrome-headless-shell`
      const versions = listDir(root).filter((v) => v !== '' && !v.startsWith('.')).sort(compareVersionDesc)
      for (const version of versions) {
        for (const arch of ['arm64', 'x64']) {
          out.push(`${root}/${version}/chrome-headless-shell-mac-${arch}/chrome-headless-shell`)
        }
      }
    }
  }
  const dirs = (env.PATH ?? '')
    .split(win ? ';' : ':')
    .map((dir) => dir.replace(/^"|"$/g, '').replace(win ? /\\+$/ : /\/+$/, ''))
    .filter(Boolean)
  for (const name of HEADLESS_SHELL_NAMES) {
    if (!isExeName(name)) continue
    for (const dir of dirs) out.push(win ? `${dir}\\${name}` : `${dir}/${name}`)
  }
  return out
}

/**
 * Resolve the headless-shell chain to ONE path.
 *
 * Deliberately separate from `discoverChromeBinary`: that chain lists the
 * desktop browsers FIRST (a user's daily Chrome must not lose to the kernel by
 * default), so a caller that WANTS the kernel cannot ask it. Returns '' when
 * nothing matches — the caller then keeps what it would have used anyway,
 * which is why installing the kernel is the only setup step.
 */
export function discoverHeadlessShellBinary(
  platform: string,
  exists: (path: string) => boolean,
  env: Record<string, string | undefined> = process.env,
): string {
  for (const candidate of headlessShellCandidates(platform, env)) {
    if (exists(candidate)) return candidate
  }
  return ''
}

/**
 * The one canonical ordered candidate list per platform, consumed by BOTH the
 * launcher's `discoverChromeBinary` and the doctor's `findChromeBinary`, so
 * "installed" means the same thing to both (issue #19 discipline).
 *
 * Order contract: desktop Chrome/Chromium/Edge/Brave first, headless-shell
 * LAST. A machine that has both must keep using the browser the user actually
 * browses with; headless-shell is the fallback, never the winner.
 */
export function chromeCandidatesFor(
  platform: string,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const base = platform === 'win32'
    ? [...windowsEnvChromeCandidates(env), ...WIN32_FALLBACK_CANDIDATES]
    : platform === 'darwin'
      ? darwinChromeCandidates(env)
      : posixChromeCandidates(env)
  return [...base, ...headlessShellCandidates(platform, env)]
}

export function discoverChromeBinary(
  explicit: string,
  platform: string,
  exists: (path: string) => boolean,
  env: Record<string, string | undefined> = process.env,
): string {
  if (explicit !== '') return exists(explicit) ? explicit : ''
  for (const candidate of chromeCandidatesFor(platform, env)) {
    if (exists(candidate)) return candidate
  }
  return ''
}

// ── args assembly (T2.12) ───────────────────────────────────────────────────

/**
 * `--proxy-bypass-list` 的取值。**必须与 `runtime/ego-linux/src/chrome.mjs:859` 逐字符一致**
 * —— 两条通道（quickSearch / ego-linux）挂同一份代理时，回环与本网的绕过规则不能有两套，
 * 否则同一次搜索在两条通道上一个能访问 localhost、一个不能。
 *
 * `<-loopback>` 是 Chromium 的「取消隐式回环绕过」语法：默认情况下回环**总是**绕过代理，
 * 加上它之后才轮到后面的显式列表决定——这正是我们想要的（本地服务直连，其余走代理）。
 * 单测 `launcher-proxy.test.ts` 会直接从 chrome.mjs 里抠出这串做逐字符比对。
 */
export const PROXY_BYPASS_LIST = '<-loopback>;127.0.0.1;localhost;[::1];172.16.0.0/12;10.0.0.0/8;*.local'

/** 受管启动里用户**永远**不能自己塞的 flag。注意：`proxy` 形参不是解除这条，而是并行的受控通道。 */
const BLOCKED_ARGS = [
  '--user-data-dir', '--remote-debugging-port', '--remote-allow-origins',
  '--no-startup-window', '--proxy-server', '--proxy-bypass-list', '--headless',
]

export function buildLaunchArgs(options: {
  userDataDir: string
  port: number
  headless: boolean
  chromeArgs?: string
  /**
   * Issue #22 M-A: append `--no-sandbox`. Set when the local browser runs as
   * root (Linux containers / CI images), where Chromium refuses to start
   * without it ("Running as root without --no-sandbox is not supported").
   */
  addNoSandbox?: boolean
  /**
   * 受控的出口代理（`''`/undefined = 直连，不加任何 flag）。
   *
   * **这不是解除 `BLOCKED_ARGS`**：用户在 `chromeArgs` 里写的 `--proxy-server` 依旧被过滤掉；
   * 只有调用方（实例池的 `proxy` 槽）能通过这个形参注入，且 bypass 串由本模块统一给出。
   * `--proxy-server` 是**进程级**参数，运行时改不了 —— 换代理必须换进程（见实例池）。
   */
  proxy?: string
  /**
   * 目标二进制是 `chrome-headless-shell`（天然无头）。该二进制不认
   * `--headless=new` 的语义（传了要么被忽略、要么在参数校验里报错），因此
   * 真·headless-shell 时一个 headless flag 都不传，只留
   * `--remote-debugging-port` 与 profile 参数。
   *
   * 默认 `false` —— 现有 Chrome/Edge 路径的 argv 逐字不变。
   */
  headlessShell?: boolean
}): string[] {
  const proxy = (options.proxy ?? '').trim()
  const userArgs = (options.chromeArgs ?? '')
    .split(/\s+/)
    .map((arg) => arg.trim())
    .filter((arg) => arg !== '')
    .filter((arg) => !BLOCKED_ARGS.some((blocked) => arg === blocked || arg.startsWith(`${blocked}=`) || arg.startsWith(`${blocked} `)))
  // Issue #22 M-A: `--no-sandbox` goes right before the headless flag, and is
  // de-duplicated against a user-supplied copy — the user may already put
  // `--no-sandbox` in chromeArgs, and Chromium would see it twice.
  const wantsNoSandbox = options.addNoSandbox === true
  const isNoSandbox = (arg: string) => arg === '--no-sandbox' || arg === '--no-sandbox=true'
  const userHasNoSandbox = userArgs.some(isNoSandbox)
  // Keep exactly one copy: if the user already wrote it, THEIR token survives
  // (argv stays what they wrote); we only fill it in when it is missing.
  let dedupedUserArgs = userArgs
  if (userHasNoSandbox) {
    let kept = false
    dedupedUserArgs = userArgs.filter((arg) => {
      if (!isNoSandbox(arg)) return true
      if (kept) return false
      kept = true
      return true
    })
  }
  return [
    `--remote-debugging-port=${options.port}`,
    `--user-data-dir=${options.userDataDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--remote-allow-origins=*',
    // When the user already passed it, keep THEIR position (below) so the
    // argv stays exactly what they wrote; otherwise prepend before headless.
    ...(wantsNoSandbox && !userHasNoSandbox ? ['--no-sandbox'] : []),
    ...(proxy !== '' ? [`--proxy-server=${proxy}`, `--proxy-bypass-list=${PROXY_BYPASS_LIST}`] : []),
    ...(options.headless && options.headlessShell !== true ? ['--headless=new'] : []),
    ...dedupedUserArgs,
  ]
}

// ── Lightpanda serve engine (managed, per-OS) ───────────────────────────────

export type LaunchEngine = 'chrome' | 'lightpanda' | 'obscura' | 'moli'

/** Flags the user must never smuggle into a managed `lightpanda serve`. */
const LP_BLOCKED_ARGS = ['--host', '--port', '--address']

/**
 * Assemble `lightpanda serve --host 127.0.0.1 --port <port>` + user args.
 * No profile/headless flags exist on the serve CLI — nothing to block there.
 */
export function buildServeArgs(options: { port: number; lightpandaArgs?: string }): string[] {
  const tokens = (options.lightpandaArgs ?? '')
    .split(/\s+/)
    .map((arg) => arg.trim())
    .filter((arg) => arg !== '')
  const userArgs: string[] = []
  let skipNext = false
  for (const arg of tokens) {
    if (skipNext) { skipNext = false; continue }
    const blocked = LP_BLOCKED_ARGS.find((b) => arg === b || arg.startsWith(`${b}=`))
    if (blocked !== undefined) {
      // A bare managed flag swallows its value too (`--port 9223`).
      if (arg === blocked) skipNext = true
      continue
    }
    userArgs.push(arg)
  }
  return ['serve', '--host', '127.0.0.1', '--port', String(options.port), ...userArgs]
}

/**
 * win32 sentinel returned by `discoverLightpandaBinary`: Lightpanda has no
 * native Windows build, so the launch argv goes through `wsl.exe --` and the
 * binary lives inside the WSL2 filesystem (host `exists()` cannot see it —
 * the readiness gate is the real check).
 */
export const WSL_LAUNCH = 'wsl'

/**
 * Lightpanda discovery. unix: explicit → common install roots (the official
 * installer targets `~/.local/bin`) → bare PATH name. win32: the WSL sentinel
 * when `wsl.exe` exists (the serve runs inside the default distro).
 */
export function discoverLightpandaBinary(explicit: string, platform: string, exists: (path: string) => boolean): string {
  if (platform === 'win32') {
    return exists('C:/Windows/System32/wsl.exe') ? WSL_LAUNCH : ''
  }
  if (explicit !== '') return explicit
  const home = homedir()
  for (const candidate of [
    `/usr/local/bin/lightpanda`,
    `/usr/bin/lightpanda`,
    join(home, '.local', 'bin', 'lightpanda'),
    join(pluginCacheRoot(), 'bin', 'lightpanda'),
  ]) {
    if (exists(candidate)) return candidate
  }
  return 'lightpanda'
}

/** Spawn argv for one engine on one platform. */
export function buildEngineArgv(options: {
  engine: LaunchEngine
  platform: string
  bin: string
  serveArgs: readonly string[]
}): readonly string[] {
  if (options.engine === 'lightpanda' && options.platform === 'win32' && options.bin === WSL_LAUNCH) {
    return ['wsl.exe', '--', 'lightpanda', ...options.serveArgs]
  }
  return [options.bin, ...options.serveArgs]
}

/** Env handed to a managed Lightpanda serve (telemetry opt-out; WSLENV carries it into WSL). */
export function lightpandaSpawnEnv(platform: string): Record<string, string> {
  const env: Record<string, string> = { LIGHTPANDA_DISABLE_TELEMETRY: 'true' }
  if (platform === 'win32') env.WSLENV = 'LIGHTPANDA_DISABLE_TELEMETRY/u'
  return env
}

// ── Obscura serve engine (managed, native on every platform) ────────────────

/**
 * Flags the user must never smuggle into a managed `obscura serve`.
 *
 * These are the flags the plugin OWNS: the port/address are how it finds the
 * serve again, `--workers` is what makes the singleton semantics true (more
 * than one worker means more than one browser context, and every one of them
 * would be invisible to a reconnect — see findings §2.1), and `--ready-file` is
 * the launch receipt the readiness poll reads.
 */
export const OBSCURA_BLOCKED_ARGS = ['--host', '--port', '--address', '--workers', '--ready-file'] as const

/**
 * Obscura discovery. Explicit path wins (the user owns the binary — it is NOT
 * bundled: the build carries GPL fragments, see findings §1); otherwise the
 * documented Windows install roots, then a bare PATH name. The bare name is
 * deliberate: `existsSync` cannot resolve PATH, and the readiness gate is the
 * real check.
 */
export function discoverObscuraBinary(explicit: string, platform: string, exists: (path: string) => boolean): string {
  if (explicit !== '') return explicit
  const home = homedir()
  const candidates: string[] =
    platform === 'win32'
      ? [
          'C:/Program Files/opt/obscura-x86_64-windows-stealth/obscura.exe',
          join(process.env.LOCALAPPDATA ?? '', 'obscura', 'obscura.exe'),
          join(pluginCacheRoot(), 'bin', 'obscura.exe'),
        ]
      : [
          '/usr/local/bin/obscura',
          '/usr/bin/obscura',
          join(home, '.local', 'bin', 'obscura'),
          join(pluginCacheRoot(), 'bin', 'obscura'),
        ]
  for (const candidate of candidates) {
    if (candidate !== '' && exists(candidate)) return candidate
  }
  return 'obscura'
}

/**
 * Assemble `obscura serve` argv + the user's extra args.
 *
 * Managed flags are stripped together with their VALUE (`--port 9223` must not
 * leave a stray `9223` behind), the same rule `buildServeArgs` applies to
 * Lightpanda.
 *
 * `--allow-private-network` is ALWAYS passed: obscura blocks loopback and
 * RFC1918 by default (SSRF hardening), which would make every local test page
 * and every localhost dev server unreachable through the plugin (findings R7).
 */
export function buildObscuraServeArgs(options: {
  port: number
  stealth?: boolean
  storageDir: string
  readyFile?: string
  extra?: string
  /**
   * `obscuraFontDir` knob: 'auto' (default) = platform system font dirs, 'off' / ''
   * = none, anything else = that directory verbatim. A `--font-dir` inside `extra`
   * always wins (user pinned it) — see src/fonts.ts for the measurements.
   */
  fontDir?: string
  /** Test seam for 'auto' resolution (platform / env / fs). */
  fontProbe?: FontProbe
}): string[] {
  const userArgs: string[] = []
  let skipNext = false
  for (const arg of (options.extra ?? '').split(/\s+/).map((token) => token.trim())) {
    if (arg === '') continue
    if (skipNext) { skipNext = false; continue }
    const blocked = OBSCURA_BLOCKED_ARGS.find((b) => arg === b || arg.startsWith(`${b}=`))
    if (blocked !== undefined) {
      if (arg === blocked) skipNext = true
      continue
    }
    userArgs.push(arg)
  }
  return [
    'serve',
    '--host', '127.0.0.1',
    '--port', String(options.port),
    // ONE worker: the singleton contract (findings R11). Every connection that
    // owns its own V8 isolate would otherwise be a different browser.
    '--workers', '1',
    // Default is BLOCKED for loopback / RFC1918 (findings R7) — a managed dev
    // serve that cannot reach 127.0.0.1:3000 is useless to this plugin.
    '--allow-private-network',
    ...(options.stealth === false ? [] : ['--stealth']),
    '--storage-dir', options.storageDir,
    ...(options.readyFile === undefined || options.readyFile === '' ? [] : ['--ready-file', options.readyFile]),
    // Font dirs go BETWEEN the managed flags and the user's args (R2). 'auto' costs no
    // measurable startup (167 ms → 132/174 ms); a user-pinned --font-dir in extra makes
    // the plan empty, so we never append a second one.
    ...obscuraFontArgv(resolveObscuraFontPlan(
      options.fontDir ?? 'auto',
      options.fontProbe ?? { platform: process.platform, env: process.env, exists: existsSync },
      options.extra,
    )),
    ...userArgs,
  ]
}

/** Default profile dir for a managed obscura serve (never a user profile). */
export function defaultObscuraStorageDir(): string {
  return join(pluginCacheRoot(), 'obscura-profile')
}

// ── Moli serve engine (managed, native on every platform) ───────────────────

/**
 * Flags the plugin OWNS on a managed `moli serve`; the user may not override
 * them through `moliArgs`.
 *
 * Verified against `moli serve --help` (1.1.31, findings §4.1):
 *   - `--host` / `-p,--port`: how the plugin finds the serve again.
 *   - `-P,--profile-dir`: without it Moli stores browser state in `%TEMP%`,
 *     which fails outright under this machine's ACL (`os error 5`) — the
 *     managed profile dir is not optional.
 *   - `--cookie-jar`: writes cookies on graceful shutdown; the plugin never
 *     terminates gracefully, so accepting it would promise persistence it
 *     cannot deliver (see findings §2.1 — persistence is the profile dir).
 *   - `--screencast-interval-ms`: requires `--lazy`/`--realtime`, i.e. it only
 *     makes sense once the layout knob is on; the plugin pairs the two itself.
 *   - `--mock` / `--lazy` / `-l` / `--realtime` / `--scrollbars`: the layout
 *     knob owns them (`moliLayout`), and `--mock` conflicts with the other two.
 *   - Keep the obscura-shaped names as well (`--address`, `--workers`,
 *     `--ready-file`): harmless here, but it means one argv filter serves both
 *     managed-serve engines and a copied config cannot leak a foreign flag in.
 */
export const MOLI_BLOCKED_ARGS = [
  '--host', '--port', '-p', '--address', '--workers', '--ready-file',
  '-P', '--profile-dir', '--cookie-jar', '--screencast-interval-ms',
  '--mock', '--lazy', '-l', '--realtime', '--scrollbars',
] as const

/**
 * Moli discovery: explicit path → PATH → platform install roots → `''`.
 *
 * **Probe only, never download.** Moli's installer is `curl … | sh`; running
 * that for the user is a supply-chain decision this plugin does not take (the
 * same call obscura made). An empty result is the honest "not installed" state
 * the link row renders — the readiness gate is never reached.
 *
 * The explicit path wins unconditionally: the user owns that binary, and a
 * cache copy must never shadow it.
 */
export function discoverMoliBinary(
  explicit: string,
  platform: string,
  exists: (path: string) => boolean,
  pathEnv: string = process.env.PATH ?? '',
): string {
  if (explicit !== '') return explicit
  const name = platform === 'win32' ? 'moli.exe' : 'moli'
  for (const dir of pathEnv.split(platform === 'win32' ? ';' : ':')) {
    const trimmed = dir.trim().replace(/^"|"$/g, '')
    if (trimmed === '') continue
    const candidate = join(trimmed, name)
    if (exists(candidate)) return candidate
  }
  const home = homedir()
  const candidates: string[] =
    platform === 'win32'
      ? [
          join(process.env.LOCALAPPDATA ?? '', 'Programs', 'moli', 'moli.exe'),
          'C:/Program Files/moli/moli.exe',
          join(pluginCacheRoot(), 'bin', 'moli.exe'),
        ]
      : [
          '/usr/local/bin/moli',
          '/opt/homebrew/bin/moli',
          join(home, '.local', 'bin', 'moli'),
          join(pluginCacheRoot(), 'bin', 'moli'),
        ]
  for (const candidate of candidates) {
    if (candidate !== '' && exists(candidate)) return candidate
  }
  return ''
}

/** Default profile dir for a managed moli serve (never a user profile). */
export function defaultMoliStorageDir(): string {
  return join(pluginCacheRoot(), 'moli-profile')
}

/**
 * The serve binary's own version string (`moli --version`), or `''` when it
 * cannot answer.
 *
 * A doctor line saying "version: (unknown)" is worthless when the user is
 * debugging a flag that only exists in 1.1.x, so this asks the binary instead of
 * guessing from the filename. Short timeout, no shell, never throws.
 */
export function moliBinaryVersion(
  bin: string,
  run: (bin: string, args: readonly string[]) => { status: number | null; stdout: string; error?: Error } =
    (path, args) => {
      try {
        const out = nodeSpawnSync(path, [...args], { encoding: 'utf8', timeout: 2000, windowsHide: true })
        return { status: out.status, stdout: out.stdout ?? '', ...(out.error ? { error: out.error } : {}) }
      } catch (error) {
        return { status: null, stdout: '', error: error as Error }
      }
    },
): string {
  if (bin === '') return ''
  try {
    const out = run(bin, ['--version'])
    if (out.error !== undefined || out.status !== 0) return ''
    // "moli 1.1.31" / "moli.exe 1.1.31" → keep the first version-shaped token.
    return out.stdout.trim().split(/\s+/).find((token) => /^\d+\.\d+/.test(token)) ?? ''
  } catch {
    return ''
  }
}

/**
 * Assemble `moli serve --host 127.0.0.1 --port <port> --profile-dir <dir>`.
 *
 * `--profile-dir` is mandatory (see `MOLI_BLOCKED_ARGS`). The layout knob maps
 * 1:1 onto Moli's real switches — `mock` is the serve default (deterministic
 * compatibility geometry, no layout/paint, so screenshot / screencast /
 * coordinate input answer `-32000`), `lazy` enables on-demand layout and
 * `realtime` keeps it live. There is no `--layout` flag in 1.1.31; passing one
 * fails the start outright.
 */
export function buildMoliServeArgs(options: {
  port: number
  profileDir: string
  layout?: MoliLayout
  extra?: string
}): string[] {
  const userArgs: string[] = []
  let skipNext = false
  for (const arg of (options.extra ?? '').split(/\s+/).map((token) => token.trim())) {
    if (arg === '') continue
    if (skipNext) { skipNext = false; continue }
    const blocked = MOLI_BLOCKED_ARGS.find((b) => arg === b || arg.startsWith(`${b}=`))
    if (blocked !== undefined) {
      // A bare managed flag swallows its value too (`--port 9223`).
      if (arg === blocked) skipNext = true
      continue
    }
    userArgs.push(arg)
  }
  const layoutFlags =
    options.layout === 'lazy' ? ['--lazy'] : options.layout === 'realtime' ? ['--realtime'] : []
  return [
    'serve',
    '--host', '127.0.0.1',
    '--port', String(options.port),
    '--profile-dir', options.profileDir,
    ...layoutFlags,
    ...userArgs,
  ]
}

// ── registry (T2.13 singleton) ──────────────────────────────────────────────

export interface LauncherRecord {
  pid: number
  port: number
  userDataDir: string
  endpoint: string
  startedAt: number
  /** Managed serve backend — which engine this record owns. Absent on pre-Lightpanda rows = 'chrome'. */
  engine?: LaunchEngine
  /** Managed serve backend (obscura/moli) — cookie/profile dir the serve was started with. */
  storageDir?: string
  /**
   * Issue #56 — instance identity: the tail uuid of the /json/version
   * webSocketDebuggerUrl. Unique per browser start, stable across reconnects.
   * Absent on legacy records; backfilled on the first successful reuse probe.
   */
  instanceId?: string
  /**
   * Moli backend — the layout the serve was started with. A capability switch,
   * so a reuse must compare it: `mock` cannot screenshot, and silently keeping
   * a mock serve after the user asks for `lazy` would look like a broken plugin.
   */
  layout?: MoliLayout
}

/** Any persisted layout value → a layout the argv builder understands. */
function asMoliLayout(value: unknown): MoliLayout {
  return value === 'lazy' || value === 'realtime' ? value : 'mock'
}

/** Any persisted/unknown engine string → the LaunchEngine it belongs to. */
function asLaunchEngine(value: unknown): LaunchEngine {
  return value === 'lightpanda' || value === 'obscura' || value === 'moli' ? value : 'chrome'
}

export function defaultLauncherStatePath(): string {
  return join(pluginCacheRoot(), 'launcher.json')
}

export function defaultManagedProfileDir(): string {
  // T2.15: never the user's daily Chrome profile.
  return join(pluginCacheRoot(), 'chrome-profile')
}

function readRecord(path: string, io: ReturnType<typeof defaultIo>): LauncherRecord | null {
  if (!io.exists(path)) return null
  try {
    const parsed = JSON.parse(io.readFile(path)) as Partial<LauncherRecord>
    if (typeof parsed.pid !== 'number' || typeof parsed.port !== 'number') return null
    return {
      pid: parsed.pid,
      port: parsed.port,
      userDataDir: typeof parsed.userDataDir === 'string' ? parsed.userDataDir : '',
      endpoint: typeof parsed.endpoint === 'string' ? parsed.endpoint : '',
      startedAt: typeof parsed.startedAt === 'number' ? parsed.startedAt : 0,
      engine: asLaunchEngine(parsed.engine),
      // Managed serve backends (obscura/moli) — the serve's own identity, so the
      // doctor can report pid/port/profile without re-reading anything else.
      ...(asLaunchEngine(parsed.engine) !== 'chrome' && typeof parsed.storageDir === 'string' ? { storageDir: parsed.storageDir } : {}),
      ...(typeof parsed.instanceId === 'string' ? { instanceId: parsed.instanceId } : {}),
      ...(parsed.engine === 'moli' ? { layout: asMoliLayout(parsed.layout) } : {}),
    }
  } catch {
    return null
  }
}

/**
 * Issue #56 — the single liveness contract: a managed browser is alive when
 * its recorded endpoint answers /json/version AND the instance identity
 * matches. The recorded pid is NEVER a liveness criterion (it may be a
 * wrapper that exits right after spawn); pids are only kill candidates.
 */
async function probeVersion(io: ReturnType<typeof defaultIo>, record: Pick<LauncherRecord, 'port'>): Promise<{ ok: boolean; instanceId?: string }> {
  try {
    return await io.fetchVersion(`http://127.0.0.1:${record.port}/json/version`)
  } catch {
    return { ok: false }
  }
}

/**
 * Identity gate: a missing instanceId on EITHER side is compatible (legacy
 * records, endpoints without webSocketDebuggerUrl). Both present and unequal
 * means the port belongs to a different browser instance.
 */
function identityMatches(record: Pick<LauncherRecord, 'instanceId'>, probe: { instanceId?: string }): boolean {
  if (record.instanceId === undefined || probe.instanceId === undefined) return true
  return record.instanceId === probe.instanceId
}

// ── launch / stop ───────────────────────────────────────────────────────────

export type LaunchOutcome =
  | { ok: true; reused: boolean; endpoint: string; pid: number; port: number }
  | { ok: false; code: 'chrome-not-found' | 'binary-not-found' | 'launch-exited' | 'not-ready' | 'spawn-failed'; message: string }

/**
 * Launch (or reuse) the managed local browser for ONE engine. The readiness
 * gate is the port-first check: `/json/version` returns 200 (a re-exec'ing
 * browser whose spawn pid died still counts as ready), with the spawn pid's
 * liveness only used to pick the failure code when the deadline expires.
 * `timeoutMs` bounds the readiness wait (default 20s).
 *
 * Engine exclusivity: the registry holds ONE managed instance — a record for
 * the OTHER engine is stopped first, so Chrome and Lightpanda never fight
 * over the singleton.
 */
/**
 * Issue #22 M-C: turn "chrome exited" into "do this".
 *
 * Both known cold-start failures on Linux are invisible in a bare exit code:
 * running as root without `--no-sandbox`, and having no X/Wayland display to
 * draw a window on. Report whichever applies (or both) so the user does not
 * have to guess — this only ADDS advice, it never changes what we launched.
 */
function chromeExitHint(platform: string, io: Required<LaunchIo>, headless: boolean): string {
  if (platform === 'win32' || platform === 'darwin') return ''
  const hints: string[] = []
  const env = io.env()
  const isRoot = io.euid() === 0
  const hasDisplay = (typeof env.DISPLAY === 'string' && env.DISPLAY.trim() !== '')
    || (typeof env.WAYLAND_DISPLAY === 'string' && env.WAYLAND_DISPLAY.trim() !== '')
  if (isRoot) {
    hints.push('running as root: Chromium needs `--no-sandbox` (this build adds it automatically; if you overrode chromeArgs, make sure it is still there)')
  }
  if (!hasDisplay && !headless) {
    hints.push('no DISPLAY/WAYLAND_DISPLAY: there is no desktop to open a window on — set `localHeadless: true` in the settings panel (or `--headless=new` via chromeArgs)')
  }
  if (hints.length === 0) {
    hints.push('check `bcdp_doctor` for the resolved chromePath/chromeArgs, then try again with `localHeadless: true`')
  }
  return ` — ${hints.join('; ')}`
}

export async function launchLocalBrowser(
  options: {
    engine?: LaunchEngine
    chromePath?: string
  /**
   * P1-C (T7) — the `headlessShell` opt-in. Only a headless launch consults it:
   * when set, the AUTO-DETECTED binary is the kernel rather than desktop Chrome
   * (an explicit `chromePath` still wins — naming a binary is a decision).
   */
  headlessShell?: boolean
    chromeArgs?: string
    lightpandaPath?: string
    lightpandaArgs?: string
    localHeadless?: boolean
    userDataDir?: string
    statePath?: string
    timeoutMs?: number
    platform?: string
  },
  io?: LaunchIo,
): Promise<LaunchOutcome> {
  const ioImpl = { ...defaultIo(), ...(io ?? {}) }
  const now = ioImpl.now
  const sleep = ioImpl.sleep
  const statePath = options.statePath ?? defaultLauncherStatePath()
  const engine = options.engine === 'lightpanda' ? 'lightpanda' : 'chrome'
  const platform = options.platform ?? process.platform

  // T2.13 — reuse only OUR recorded instance, and only while it still answers
  // — and only when it is the SAME engine the caller asked for.
  const record = readRecord(statePath, ioImpl)
  if (record && record.engine !== engine) {
    // Engine switch: the previous managed instance loses the singleton slot.
    // Issue #56: stop it through the port-aware path — the recorded pid may
    // be a dead wrapper while the real browser still holds port/profile.
    await stopLocalBrowser({ statePath }, ioImpl)
  }
  const live = readRecord(statePath, ioImpl)
  if (live && live.engine === engine) {
    // Issue #56: liveness = the endpoint answers AND the identity matches.
    // The recorded pid is never consulted here.
    const probe = await probeVersion(ioImpl, live)
    if (probe.ok && identityMatches(live, probe)) {
      if (live.instanceId === undefined && probe.instanceId !== undefined) {
        // Legacy record: backfill the probed identity so future switches are exact.
        ioImpl.writeFile(statePath, JSON.stringify({ ...live, instanceId: probe.instanceId }, null, 2))
      }
      return { ok: true, reused: true, endpoint: live.endpoint, pid: live.pid, port: live.port }
    }
    // Probe failed, or the port belongs to another instance: cold-start on a
    // fresh port. Never kill the listener, never treat it as reusable.
  }

  let bin: string
  let spawnEnv: Record<string, string> | undefined
  if (engine === 'lightpanda') {
    bin = discoverLightpandaBinary(options.lightpandaPath ?? '', platform, ioImpl.exists)
    if (bin === '') {
      return {
        ok: false,
        code: 'binary-not-found',
        message: 'wsl.exe not found — Lightpanda has no native Windows build. Install WSL2 (`wsl --install` as admin), then inside WSL: `curl -fsSL https://pkg.lightpanda.io/install.sh | bash`.',
      }
    }
    spawnEnv = lightpandaSpawnEnv(platform)
  } else {
    // P1-C (T7) — an explicit chromePath always wins (naming a binary is a
    // decision). Otherwise the `headlessShell` opt-in promotes the kernel ahead
    // of the desktop-first chain, but ONLY for a headless launch: a headed
    // launch needs a browser that can draw a window. A machine without the
    // kernel installed falls back to the chain unchanged.
    const wantsShell = options.headlessShell === true && options.localHeadless === true
    // Discovery reads the injected env, not the ambient process.env: the
    // launcher is platform-parametrised (a caller may launch "a win32 layout"
    // from any host), and a test that holds a fake LOCALAPPDATA must be able
    // to say so without touching the real one.
    const env = ioImpl.env?.() ?? process.env
    bin = options.chromePath !== undefined && options.chromePath !== ''
      ? discoverChromeBinary(options.chromePath, platform, ioImpl.exists, env)
      : wantsShell
        ? (discoverHeadlessShellBinary(platform, ioImpl.exists, env) || discoverChromeBinary('', platform, ioImpl.exists, env))
        : discoverChromeBinary('', platform, ioImpl.exists, env)
    if (bin === '') {
      return { ok: false, code: 'chrome-not-found', message: 'No Chrome/Chromium/Edge binary found. Set chromePath in the settings panel.' }
    }
  }

  const userDataDir = options.userDataDir && options.userDataDir !== '' ? options.userDataDir : defaultManagedProfileDir()
  const port = await ioImpl.makePort()
  let spawnBin: string
  let args: readonly string[]
  if (engine === 'lightpanda') {
    // The port is only known after makePort — assemble the serve argv now.
    const full = buildEngineArgv({ engine, platform, bin, serveArgs: buildServeArgs({ port, lightpandaArgs: options.lightpandaArgs }) })
    spawnBin = full[0]!
    args = full.slice(1)
  } else {
    spawnBin = bin
    args = buildLaunchArgs({
      userDataDir,
      port,
      headless: options.localHeadless === true,
      // A headless-shell binary is headless by construction; `--headless=new`
      // would be a flag it does not define (see `buildLaunchArgs`).
      headlessShell: isHeadlessShellBinary(bin),
      chromeArgs: options.chromeArgs,
      // Issue #22 M-A: Chromium refuses to start as root without --no-sandbox
      // ("Running as root without --no-sandbox is not supported"). win32 has no
      // euid notion and never needs this, so the platform gate comes first.
      addNoSandbox: platform !== 'win32' && ioImpl.euid() === 0,
    })
  }

  let pid: number
  try {
    pid = ioImpl.spawn(spawnBin, args as string[], spawnEnv).pid
  } catch (error) {
    return { ok: false, code: 'spawn-failed', message: String((error as Error).message ?? error) }
  }
  if (!pid) return { ok: false, code: 'spawn-failed', message: 'spawn returned no pid' }

  const endpoint = `http://127.0.0.1:${port}`
  const engineName = engine === 'lightpanda' ? 'lightpanda' : 'chrome'
  const deadline = now() + (options.timeoutMs ?? 20000)
  // Port probe FIRST, pid check second: Chromium builds that re-exec on
  // startup (Yandex Browser) orphan the spawn pid while the real browser
  // opens the SAME debugging port. The port answering `/json/version` IS
  // readiness, even when `isAlive(pid)` says our child is already gone
  // (issue #19). A dead pid with a silent port still keeps polling until
  // the deadline — the successor process may be about to bind it.
  let spawnPidGone = false
  let readyProbe: { ok: boolean; instanceId?: string } = { ok: false }
  for (;;) {
    let versionOk = false
    try {
      const probe = await ioImpl.fetchVersion(`${endpoint}/json/version`)
      versionOk = probe.ok
      if (versionOk) readyProbe = probe
    } catch { /* not up yet */ }
    if (versionOk) break
    if (!ioImpl.isAlive(pid)) spawnPidGone = true
    if (now() >= deadline) {
      if (spawnPidGone) {
        // Issue #22 M-C: a bare "exited before opening the debugging port" is
        // unactionable — the two real causes are (a) root without --no-sandbox
        // and (b) no display to draw a window on. Name the fix, not the symptom.
        const diagnosis = engine === 'chrome' ? chromeExitHint(platform, ioImpl, options.localHeadless === true) : ''
        return { ok: false, code: 'launch-exited', message: `${engineName} exited before opening the debugging port (pid ${pid})${engine === 'lightpanda' && platform === 'win32' ? ' — is lightpanda installed inside WSL? (`wsl` then `curl -fsSL https://pkg.lightpanda.io/install.sh | bash`)' : ''}${diagnosis}` }
      }
      ioImpl.killTree(pid)
      ioImpl.removeFile(statePath)
      return { ok: false, code: 'not-ready', message: `${engineName} did not answer ${endpoint}/json/version within the readiness window` }
    }
    await sleep(250)
  }

  ioImpl.writeFile(statePath, JSON.stringify({
    pid, port, userDataDir, endpoint, startedAt: now(),
    headless: options.localHeadless === true,
    engine,
    // Issue #56: persist the instance identity the readiness probe saw.
    ...(readyProbe.instanceId !== undefined ? { instanceId: readyProbe.instanceId } : {}),
  } satisfies LauncherRecord & { headless: boolean }, null, 2))
  return { ok: true, reused: false, endpoint, pid, port }
}

/** Outcome of `launchObscuraServe` (adds the resolved storage dir to the shared shape). */
export type ObscuraLaunchOutcome =
  | { ok: true; reused: boolean; endpoint: string; pid: number; port: number; storageDir: string }
  | { ok: false; code: 'binary-not-found' | 'launch-exited' | 'not-ready' | 'spawn-failed'; message: string }

/**
 * Launch (or reuse) the managed `obscura serve`.
 *
 * Deliberately the same shape as the Lightpanda branch of `launchLocalBrowser`
 * — one registry file, one singleton slot, readiness = `/json/version` answers
 * — because the differences that matter (wiring the tools, not the launch) live
 * in the executor channel, not here.
 *
 * Two obscura-specific facts are encoded here:
 *   - `--storage-dir` is always passed: without it cookies are lost on EVERY
 *     restart (findings §2.2 / R12), while with it they survive cross-process
 *     (which is the only persistence the engine offers).
 *   - `--ready-file` uses a NATIVE Windows path. `/tmp/...` fails with
 *     `os error 3` on win32 (the ready-file write is a plain filesystem write).
 */
export async function launchObscuraServe(
  options: {
    servePath?: string
    storageDir?: string
    stealth?: boolean
    extraArgs?: string
    /** `obscuraFontDir` knob forwarded to argv assembly ('auto' fixes CJK tofu). */
    fontDir?: string
    statePath?: string
    timeoutMs?: number
    platform?: string
  },
  io?: LaunchIo,
): Promise<ObscuraLaunchOutcome> {
  const ioImpl = { ...defaultIo(), ...(io ?? {}) }
  const now = ioImpl.now
  const sleep = ioImpl.sleep
  const statePath = options.statePath ?? defaultLauncherStatePath()
  const platform = options.platform ?? process.platform

  const record = readRecord(statePath, ioImpl)
  if (record && record.engine !== 'obscura' && ioImpl.isAlive(record.pid)) {
    // Singleton exclusivity: a live chrome/lightpanda instance loses the slot.
    ioImpl.killTree(record.pid)
    ioImpl.removeFile(statePath)
  }
  const live = readRecord(statePath, ioImpl)
  if (live && live.engine === 'obscura' && ioImpl.isAlive(live.pid) && (await ioImpl.fetchVersion(`http://127.0.0.1:${live.port}/json/version`)).ok) {
    return { ok: true, reused: true, endpoint: live.endpoint, pid: live.pid, port: live.port, storageDir: live.storageDir ?? options.storageDir ?? defaultObscuraStorageDir() }
  }

  const bin = discoverObscuraBinary(options.servePath ?? '', platform, ioImpl.exists)
  if (bin === '') {
    return { ok: false, code: 'binary-not-found', message: 'no obscura binary found. Install obscura and set servePath on the obscura link.' }
  }
  const storageDir = options.storageDir !== undefined && options.storageDir !== '' ? options.storageDir : defaultObscuraStorageDir()
  try { mkdirSync(storageDir, { recursive: true }) } catch { /* the serve will report it */ }

  const port = await ioImpl.makePort()
  const readyFile = join(tmpdir(), `dsh-browser-cdp-obscura-ready-${port}.json`)
  const args = buildObscuraServeArgs({ port, stealth: options.stealth, storageDir, readyFile, extra: options.extraArgs, fontDir: options.fontDir })
  ioImpl.removeFile(readyFile)

  let pid: number
  try {
    pid = ioImpl.spawn(bin, args).pid
  } catch (error) {
    return { ok: false, code: 'spawn-failed', message: String((error as Error).message ?? error) }
  }
  if (!pid) return { ok: false, code: 'spawn-failed', message: 'spawn returned no pid' }

  const endpoint = `http://127.0.0.1:${port}`
  const deadline = now() + (options.timeoutMs ?? 20000)
  let spawnPidGone = false
  for (;;) {
    let versionOk = false
    try { versionOk = (await ioImpl.fetchVersion(`${endpoint}/json/version`)).ok } catch { /* not up yet */ }
    if (versionOk) break
    if (!ioImpl.isAlive(pid)) spawnPidGone = true
    if (now() >= deadline) {
      if (spawnPidGone) {
        return { ok: false, code: 'launch-exited', message: `obscura exited before opening the debugging port (pid ${pid}) — check that ${bin} runs by hand ('obscura serve --help')` }
      }
      ioImpl.killTree(pid)
      ioImpl.removeFile(statePath)
      return { ok: false, code: 'not-ready', message: `obscura did not answer ${endpoint}/json/version within the readiness window` }
    }
    await sleep(250)
  }

  ioImpl.writeFile(statePath, JSON.stringify({
    pid, port, userDataDir: storageDir, endpoint, startedAt: now(), engine: 'obscura', storageDir,
  } satisfies LauncherRecord, null, 2))
  return { ok: true, reused: false, endpoint, pid, port, storageDir }
}

/**
 * Outcome of `launchMoliServe` (adds the resolved profile dir to the shared shape).
 */
export type MoliLaunchOutcome =
  | { ok: true; reused: boolean; endpoint: string; pid: number; port: number; storageDir: string }
  | { ok: false; code: 'binary-not-found' | 'launch-exited' | 'not-ready' | 'spawn-failed'; message: string }

/**
 * Launch (or reuse) the managed `moli serve`.
 *
 * Same singleton shape as `launchObscuraServe` — one registry file, one slot,
 * readiness = `/json/version` answers — with two moli-specific rules:
 *   - `--profile-dir` is always passed: without it the serve puts storage in
 *     `%TEMP%` and this machine's ACL turns that into `os error 5` before the
 *     port ever opens (findings §4.1-⑤).
 *   - Reuse is layout-aware. The layout is a CAPABILITY switch (mock cannot
 *     screenshot / screencast), so a serve started as `mock` is stopped and
 *     replaced when the setting now says `lazy`/`realtime`.
 *
 * Reuse also never crosses engines: a live chrome/lightpanda/obscura record is
 * killed first (the singleton contract).
 */
export async function launchMoliServe(
  options: {
    servePath?: string
    storageDir?: string
    layout?: MoliLayout
    extraArgs?: string
    statePath?: string
    timeoutMs?: number
    platform?: string
  },
  io?: LaunchIo,
): Promise<MoliLaunchOutcome> {
  const ioImpl = { ...defaultIo(), ...(io ?? {}) }
  const now = ioImpl.now
  const sleep = ioImpl.sleep
  const statePath = options.statePath ?? defaultLauncherStatePath()
  const platform = options.platform ?? process.platform
  const layout = asMoliLayout(options.layout ?? 'mock')

  const record = readRecord(statePath, ioImpl)
  if (record && record.engine !== 'moli' && ioImpl.isAlive(record.pid)) {
    // Singleton exclusivity: a live chrome/lightpanda/obscura instance loses the slot.
    ioImpl.killTree(record.pid)
    ioImpl.removeFile(statePath)
  }
  const live = readRecord(statePath, ioImpl)
  if (live && live.engine === 'moli' && asMoliLayout(live.layout) === layout && ioImpl.isAlive(live.pid)
    && (await ioImpl.fetchVersion(`http://127.0.0.1:${live.port}/json/version`)).ok) {
    return { ok: true, reused: true, endpoint: live.endpoint, pid: live.pid, port: live.port, storageDir: live.storageDir ?? options.storageDir ?? defaultMoliStorageDir() }
  }
  if (live && live.engine === 'moli' && ioImpl.isAlive(live.pid)) {
    // Same engine, different layout: the serve cannot switch modes in place.
    ioImpl.killTree(live.pid)
    ioImpl.removeFile(statePath)
  }

  const bin = discoverMoliBinary(options.servePath ?? '', platform, ioImpl.exists)
  if (bin === '') {
    return { ok: false, code: 'binary-not-found', message: 'no moli binary found. Install moli and point servePath on the moli link at it (the plugin never downloads it for you).' }
  }
  const storageDir = options.storageDir !== undefined && options.storageDir !== '' ? options.storageDir : defaultMoliStorageDir()
  try { mkdirSync(storageDir, { recursive: true }) } catch { /* the serve will report it */ }

  const port = await ioImpl.makePort()
  const args = buildMoliServeArgs({ port, profileDir: storageDir, layout, extra: options.extraArgs })

  let pid: number
  try {
    pid = ioImpl.spawn(bin, args).pid
  } catch (error) {
    return { ok: false, code: 'spawn-failed', message: String((error as Error).message ?? error) }
  }
  if (!pid) return { ok: false, code: 'spawn-failed', message: 'spawn returned no pid' }

  const endpoint = `http://127.0.0.1:${port}`
  const deadline = now() + (options.timeoutMs ?? 20000)
  let spawnPidGone = false
  for (;;) {
    let versionOk = false
    try { versionOk = (await ioImpl.fetchVersion(`${endpoint}/json/version`)).ok } catch { /* not up yet */ }
    if (versionOk) break
    if (!ioImpl.isAlive(pid)) spawnPidGone = true
    if (now() >= deadline) {
      if (spawnPidGone) {
        return { ok: false, code: 'launch-exited', message: `moli exited before opening the debugging port (pid ${pid}) — run '${bin} serve --profile-dir <dir>' by hand to see why` }
      }
      ioImpl.killTree(pid)
      ioImpl.removeFile(statePath)
      return { ok: false, code: 'not-ready', message: `moli did not answer ${endpoint}/json/version within the readiness window` }
    }
    await sleep(250)
  }

  ioImpl.writeFile(statePath, JSON.stringify({
    pid, port, userDataDir: storageDir, endpoint, startedAt: now(), engine: 'moli', storageDir, layout,
  } satisfies LauncherRecord, null, 2))
  return { ok: true, reused: false, endpoint, pid, port, storageDir }
}

/**
 * Stop the managed instance: kill-tree, wait for the endpoint to go silent
 * AND every kill candidate to die, drop the registry entry. T2.14 — the
 * reaper and plugin unmount both call this.
 *
 * Issue #56: the recorded pid may be a wrapper that exited while the REAL
 * browser still holds the port/profile. Ownership and liveness come from
 * the endpoint probe; pids (recorded + the port's actual listener on
 * win32) are only kill candidates. A port answering as a DIFFERENT
 * instance is never killed — the record is simply dropped.
 *
 * Lightpanda on win32 rides `wsl.exe`, and taskkill /T does not reach the
 * Linux-side process — add a targeted pkill of OUR serve argv as backstop.
 */
export async function stopLocalBrowser(
  options: { statePath?: string; graceMs?: number } = {},
  io?: LaunchIo,
): Promise<{ ok: boolean; code: string }> {
  const ioImpl = { ...defaultIo(), ...(io ?? {}) }
  const statePath = options.statePath ?? defaultLauncherStatePath()
  const record = readRecord(statePath, ioImpl)
  if (!record) return { ok: true, code: 'not-running' }
  const probe = await probeVersion(ioImpl, record)
  const ours = probe.ok && identityMatches(record, probe)
  if (probe.ok && !identityMatches(record, probe)) {
    // The port answers as a different instance: our recorded browser is not
    // there (and the recorded pid may have been recycled). Kill nothing.
    ioImpl.removeFile(statePath)
    return { ok: true, code: 'stopped' }
  }
  const pids = new Set<number>()
  if (ioImpl.isAlive(record.pid)) pids.add(record.pid)
  const listener = ioImpl.listenerPid?.(record.port) ?? null
  // Kill the port's listener when it is ours, or when the port is silent but
  // something still binds it (a half-started browser holding the profile).
  if (listener !== null && (ours || !probe.ok)) pids.add(listener)
  for (const pid of pids) ioImpl.killTree(pid)
  if (record.engine === 'lightpanda' && process.platform === 'win32' && (pids.size > 0 || ours)) {
    try {
      nodeSpawn('wsl.exe', ['--', 'sh', '-c', `pkill -f 'lightpanda serve --host 127.0.0.1 --port ${record.port}' || true`], { stdio: 'ignore' }).unref()
    } catch { /* best-effort */ }
  }
  const deadline = ioImpl.now() + (options.graceMs ?? 5000)
  for (;;) {
    const stillUp = (await probeVersion(ioImpl, record)).ok
    const anyAlive = [...pids].some((pid) => ioImpl.isAlive(pid))
    if (!stillUp && !anyAlive) break
    if (ioImpl.now() >= deadline) return { ok: false, code: 'stop-timeout' }
    await ioImpl.sleep(100)
  }
  ioImpl.removeFile(statePath)
  return { ok: true, code: 'stopped' }
}

/**
 * Is a managed local browser alive right now? (reaper + doctor helper)
 *
 * Issue #56: alive = the recorded endpoint answers /json/version AND the
 * instance identity matches. The recorded pid is never the criterion.
 */
export async function localBrowserInfo(statePath?: string, io?: LaunchIo): Promise<{ endpoint: string; pid: number } | null> {
  const ioImpl = { ...defaultIo(), ...(io ?? {}) }
  const record = readRecord(statePath ?? defaultLauncherStatePath(), ioImpl)
  if (!record) return null
  const probe = await probeVersion(ioImpl, record)
  if (!probe.ok || !identityMatches(record, probe)) return null
  return { endpoint: record.endpoint, pid: record.pid }
}

/**
 * The launcher record AS RECORDED, without the liveness gate.
 *
 * `localBrowserInfo()` answers "may I reuse this?" and therefore says no the
 * moment the endpoint goes silent or answers as another instance. This one
 * answers "is there a record at all?", which
 * is the question a failed-launch diagnosis needs: a record whose browser has
 * died is exactly the state that leaves TWO Chromes behind (measured:
 * launcher.json pid gone + port refused, browser.json pid alive), and hiding it
 * behind a null makes that state indistinguishable from "never launched".
 */
export function localBrowserRecord(statePath?: string, io?: LaunchIo): LauncherRecord | null {
  const ioImpl = { ...defaultIo(), ...(io ?? {}) }
  return readRecord(statePath ?? defaultLauncherStatePath(), ioImpl)
}
