/**
 * src/search-chrome.ts — 快速搜索专用 Chrome（1.18.0）
 *
 * 背景（2026-11-30 真机事故）：browser-fetch 的架构前提是「存在一个可 CDP 连接的
 * 浏览器」，而 ego-cli 通道（1.16+ 默认激活）不暴露 CDP、不写 browser.json。
 * 结果是所有 `*_browser` 搜索引擎在 ego-cli 下必然报 no-browser——与风控无关，
 * 是通道不可达。实测 ego-cli 本身完全够用（bcdp_js 能拿到 1MB 完整 SERP DOM），
 * 所以这不是能力问题，是**连接层缺一条独立通路**。
 *
 * 为什么不复用 launchLocalBrowser：那是**单例槽位**（launcher.json + 一个 pid），
 * 拉起它会把用户正在用的受管浏览器换掉。快速搜索要的是「随手起一个用完就走、
 * 不碰任何现有实例」的临时浏览器，所以这里用**独立 profile + 独立状态文件**，
 * 与单例槽位互不干扰。
 *
 * 设计要点：
 *  - profile 落在 `<stateDir>/search-profile`，与 ego-lite profile 分开；
 *    好处是搜索流量不污染用户的登录态，坏处是**不带登录 cookie**——
 *    这是刻意的：搜索 SERP 不需要登录，且避免把自动化指纹挂到用户账号上。
 *  - 端口 0（由系统分配）→ 从 stderr 的 `DevTools listening on ws://...` 读回。
 *  - keepAliveMs 空闲自毁，避免每次搜索都留一个常驻进程。
 *  - 1.20.0 起改为**实例池**：`--proxy-server` 是进程级启动参数，国内引擎（直连）与
 *    外网引擎（代理）无法共存于同一进程，所以按**出口**分槽（`direct` / `proxy`，
 *    预留 `engine:<id>` 独占用）。每槽独立 profile、独立状态文件、独立空闲计时。
 *    槽粒度锁死，不得按 purpose 再造新槽（否则会反复杀旧建新）。
 *    profile / 状态文件必须按槽隔离 —— Chrome 有 profile 锁，两实例争同一目录会启动失败。
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { buildLaunchArgs, discoverChromeBinary } from './cdp/launcher.ts'
import { resolveEgoStateDir } from './login-import.ts'
import { selectEgressProxy, type ProbeDeps } from './proxy-group.ts'
import { withSlotLock } from './slot-lock.ts'

/**
 * 池槽位标识。粒度**锁死**：
 *  - `'direct'`  直连出口（国内引擎，硬闸）
 *  - `'proxy'`   代理出口（外网引擎）
 *  - `` `engine:${string}` `` 单引擎独占用扩展位（当前无人使用，留扩展）
 *
 * 不要按 purpose / 请求再造新槽：换代理必须换槽（`record.proxy` 校验），
 * 但同一出口只能有一个槽，否则会反复杀旧建新。
 */
export type ChromeSlotKey = 'direct' | 'proxy' | `engine:${string}`

/**
 * 1.22.0 — quick-search 通道的窗口形态，三态且可选。
 *
 * 为什么不再是一个布尔：1.22.0 把受管浏览器的形态放宽成 `auto | headless | headed`
 * （`localHeadless` 三态 + `autoHeadedOnHuman`），「无头」不再只有「是/否」两种答案——
 * 对 quick-search 来说真正的三个问题是：
 *   - `auto`（默认）= 无头起步，撞上人机验证才升级成可见窗口（1.20.0 起的既有行为）；
 *   - `headless` = **钉死**无头：连升级都不要，撞墙就如实报 `bot-wall`；
 *   - `headed` = 一上来就有头（外网档的既有做法，只是现在能直说而不是靠 `headless:false`）。
 *
 * 缺省 `auto` 保证老调用方零变化：不传 = 现在这个行为。
 */
export type QuickSearchWindowMode = 'auto' | 'headless' | 'headed'

/**
 * 归一化调用方给的形态值。
 *
 * 兼容 legacy 布尔（`true` → headless，`false` → headed，含手写 `'true'`/`'false'`）：
 * browser-fetch 的 `quickSearchOptions.headless` 在 1.22.0 以前就是布尔，且是对外服务面，
 * 不可能一夜之间要求所有调用方改签名。
 */
export function normalizeQuickSearchWindowMode(value: unknown): QuickSearchWindowMode {
  if (value === false || value === 'false' || value === 'headed') return 'headed'
  if (value === true || value === 'true' || value === 'headless') return 'headless'
  return 'auto'
}

/**
 * 该形态是否以**无头**起进程。`auto` 与 `headless` 都是无头起步——
 * 两者的差别不在启动参数，而在「撞墙后允不允许升级成可见窗口」（由 browser-fetch 判定）。
 */
export function quickSearchStartsWithHeadless(mode: QuickSearchWindowMode): boolean {
  return mode !== 'headed'
}

export interface QuickSearchOptions {
  /** 池键。缺省 `'direct'`（= 1.18.0 的单例行为，零回归）。 */
  slotKey?: ChromeSlotKey
  /**
   * 该槽要用的代理串（`''` = 直连）。与 slotKey 绑定：**换代理必须换槽**，
   * 同槽换代理会在下次取用时杀掉旧实例重建（拿旧代理跑新出口是静默错误）。
   */
  proxy?: string
  /** 复用已起的实例；默认 true。设 false 强制重启一个干净的。 */
  reuse?: boolean
  /** 空闲多久后自动关闭（ms）。默认 90s：连着搜几次够用，之后让位。 */
  keepAliveMs?: number
  /** 覆盖 Chrome 路径；默认自动发现。 */
  chromePath?: string
  /** 额外 Chrome 参数（走 buildLaunchArgs 的 blocked 过滤）。 */
  chromeArgs?: string
  /**
   * 窗口形态。**可选，缺省 `auto`**（= 1.20.0 起的既有行为：无头起步，撞墙才升级）。
   *
   * 1.22.0：从布尔放宽成三态（见 `QuickSearchWindowMode`）。legacy 布尔照读：
   * `false` → `headed`（1.18.0 老行为），`true` → `headless`。
   * 要「钉死无头、撞墙也不弹窗」用 `'headless'`——`false` 的语义一直是「一上来就有头」，
   * 不是「绝不弹窗」，两者不能混为一谈。
   */
  headless?: boolean | QuickSearchWindowMode
  /**
   * 撞人机验证时是否允许升级成有头窗口。**默认 true**。
   *
   * 注意：这个开关**不由 `ensureQuickSearchChrome` 消费**——ensure 只管起/复用进程，
   * 它看不到页面。真正判定墙的是 `browser-fetch`（`HUMAN_CHECK_PROBE`），由它读取本字段
   * 决定「接管重试」还是「直接报 bot-wall」。放在这里是因为它属于 quickSearch 通道的选项袋。
   */
  allowHeadedTakeover?: boolean
  /** 状态目录覆盖（测试用）；默认 resolveEgoStateDir()。 */
  stateDir?: string
  /**
   * 代理组（cookie-proxy F2）：与 `proxy` 二选一。**显式 `proxy` 永远优先** ——
   * egress 层已经按硬闸/默认表决定了出口，这一层只负责「没决定时自己选一个」。
   */
  proxyGroup?: readonly string[]
  proxyMode?: 'auto' | 'proxy' | 'direct'
  proxyProbeTimeoutMs?: number
  /** 该槽服务的引擎需要哪种出口：外网（默认）/ 国内。 */
  purpose?: 'overseas' | 'domestic'
  /** 探测注入（测试用）；默认真跑双端点。 */
  proxyProbe?: ProbeDeps
}

export interface QuickSearchEndpoint {
  wsUrl: string
  port: number
  pid: number
  profileDir: string
  /** 复用已有实例（true）还是本次新起（false）。 */
  reused: boolean
  /** 这个槽的出口是谁定的：调用方给的 proxy / 代理组选的 / 直连。 */
  proxySource?: 'explicit' | 'group' | 'direct'
  /** 非空 = 这次取槽是「降级到直连」，调用方应当把这句话透给用户。 */
  degradedReason?: string
}

interface Record {
  pid: number
  port: number
  wsUrl: string
  profileDir: string
  startedAt: number
  /** 该实例启动时用的代理串（`''` = 直连）。复用前必须比对，不一致即重建。 */
  proxy: string
  /**
   * 这个实例是**真的**以无头起的（`--headless=new`）。要落盘：跨进程看状态时
   * 「内存里没有」不能推断成「有头」——接管态是 1B 的一等状态，不能靠猜。
   */
  headless: boolean
  /**
   * 接管态下**连续成功**了几次（rc.11 的回落依据，落盘）。
   *
   * 有头窗口是「人过验证码」的临时手段，不该变成常态：连续 N 次成功说明验证码
   * 那关已经过去（或在同一 profile 下 cookie 已放行），可以切回无头继续跑。
   * 无头实例恒为 0 —— 回落目标已经达成，没什么可计。
   */
  successStreak: number
}

interface Slot {
  key: ChromeSlotKey
  record: Record
  child: ChildProcess | null
  idleTimer: NodeJS.Timeout | null
  headless: boolean
  /** 该槽当前实例的出口代理（`''` = 直连）；与 `record.proxy` 同步。 */
  proxy: string
}

/**
 * 全池。键 = slotKey，不是 engineId —— engineId → slotKey 由出口解析决定
 * （union-search 的 `resolveBrowserEgress`）。槽按 key 常驻，各自独立计时。
 */
const slots = new Map<ChromeSlotKey, Slot>()

/** 默认槽：1.18.0 的单例行为落在这里，旧调用方无需改动。 */
const DEFAULT_SLOT_KEY: ChromeSlotKey = 'direct'

const LAUNCH_TIMEOUT_MS = 20_000

/**
 * 槽键 → 文件名字段。仅保留 `[a-z0-9_-]`，其余转 `-`（防路径穿越：
 * `engine:BRAVE/../../x` 这类键不得逃出 stateDir）。
 */
export function sanitize(key: string): string {
  const cleaned = key.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-')
  return cleaned === '' ? 'slot' : cleaned
}

/** 槽的状态文件：`<stateDir>/search-chrome-<sanitized>.json`（按槽隔离，避免跨进程认错 pid）。 */
export function statePathFor(stateDir: string | undefined, key: ChromeSlotKey): string {
  return path.join(stateDir ?? resolveEgoStateDir(), `search-chrome-${sanitize(key)}.json`)
}

/** 槽的 profile：`<stateDir>/search-profile-<sanitized>`（按槽隔离，Chrome 有 profile 锁）。 */
export function profileDirFor(stateDir: string | undefined, key: ChromeSlotKey): string {
  return path.join(stateDir ?? resolveEgoStateDir(), `search-profile-${sanitize(key)}`)
}

/** 从已落盘/在内存的槽反推 stateDir（`<dir>/search-profile-<key>` 的父目录）。 */
function stateDirOf(slot: { record: Record }): string | undefined {
  return slot.record.profileDir === '' ? undefined : path.dirname(slot.record.profileDir)
}

async function readRecord(file: string): Promise<Record | null> {
  try {
    const raw = await fsp.readFile(file, 'utf8')
    const j = JSON.parse(raw) as Partial<Record>
    if (typeof j.pid !== 'number' || typeof j.port !== 'number' || typeof j.wsUrl !== 'string') return null
    return {
      pid: j.pid,
      port: j.port,
      wsUrl: j.wsUrl,
      profileDir: typeof j.profileDir === 'string' ? j.profileDir : '',
      startedAt: typeof j.startedAt === 'number' ? j.startedAt : 0,
      // 1.18.0 的状态文件没有 proxy 字段 → 视为直连（当时的 quickSearch 不支持代理）。
      proxy: typeof j.proxy === 'string' ? j.proxy : '',
      // 同理：1.18.0 没有 headless 字段，而当时的默认是**有头**（要人工过验证码）→ false。
      headless: j.headless === true,
      // rc.11 新增；老记录没有 → 0（计数从这一次开始攒）。
      successStreak: typeof j.successStreak === 'number' && j.successStreak > 0 ? j.successStreak : 0,
    }
  } catch {
    return null
  }
}

/**
 * 落盘状态记录。**永不抛**：状态文件写失败（磁盘满/权限）不该毁掉这次搜索，
 * 但内存里的槽仍然是准的（下次读盘时才缺少证据）。
 */
async function persistRecord(file: string, record: Record): Promise<void> {
  try { await fsp.writeFile(file, JSON.stringify(record, null, 2), 'utf8') } catch { /* 见上 */ }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM = 进程存在但无权限（Windows 上常见），仍算活着
    return (error as NodeJS.ErrnoException)?.code === 'EPERM'
  }
}

/** 探测端点是否真的应答（pid 活着 ≠ CDP 活着）。 */
async function endpointAnswers(wsUrl: string, timeoutMs = 1500): Promise<boolean> {
  const m = wsUrl.match(/ws:\/\/([^:/]+):(\d+)\//)
  if (!m) return false
  try {
    const res = await fetch(`http://${m[1]}:${m[2]}/json/version`, { signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) return false
    const j = (await res.json()) as { webSocketDebuggerUrl?: unknown }
    return typeof j.webSocketDebuggerUrl === 'string'
  } catch {
    return false
  }
}

/** 从 Chrome 的 stderr 里读 `DevTools listening on ws://...`。 */
function watchDevtoolsUrl(child: ChildProcess, timeoutMs: number): Promise<{ wsUrl: string; port: number }> {
  return new Promise((resolve, reject) => {
    let buf = ''
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error(`quick-search chrome did not announce a DevTools endpoint within ${timeoutMs}ms`))
    }, timeoutMs)
    const cleanup = () => {
      clearTimeout(timer)
      child.stderr?.off('data', onData)
      child.off('exit', onExit)
      child.off('error', onError)
    }
    // spawn 本身失败（ENOENT/无执行权限）不会有 exit 事件，只有 error —— 不接就会白等
    // 一个 LAUNCH_TIMEOUT_MS 再报「超时」，把「chromePath 写错」误报成「Chrome 起得慢」。
    const onError = (error: Error) => {
      cleanup()
      reject(new Error(`quick-search chrome failed to spawn: ${error.message}`))
    }
    const onData = (chunk: Buffer) => {
      buf += chunk.toString('utf8')
      const m = buf.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (m) {
        const wsUrl = m[1]!
        const portMatch = wsUrl.match(/:(\d+)\//)
        cleanup()
        if (!portMatch) return reject(new Error(`unparseable DevTools url: ${wsUrl}`))
        resolve({ wsUrl, port: Number(portMatch[1]) })
      }
    }
    const onExit = (code: number | null) => {
      cleanup()
      reject(new Error(`quick-search chrome exited before announcing an endpoint (code ${code}); stderr: ${buf.slice(-500)}`))
    }
    child.stderr?.on('data', onData)
    child.once('exit', onExit)
    child.once('error', onError)
  })
}

/**
 * 复用判据：出口一致 + pid 活 + CDP 真的应答。
 *
 * 顺序有意：**先比 proxy**（纯比较，不发网络）。代理不同时即使实例还活着也必须
 * 杀旧建新 —— 拿旧代理的浏览器去跑新出口的查询是静默错误，比杀掉更贵。
 */
async function slotUsable(record: Record, wantProxy: string): Promise<boolean> {
  if (record.proxy !== wantProxy) return false
  if (!isAlive(record.pid)) return false
  return endpointAnswers(record.wsUrl)
}

/**
 * 确保指定槽有一个可用的 quick-search Chrome，返回其 CDP 端点。
 *
 * 幂等：同槽已有存活实例、CDP 应答、且**出口代理一致** → 直接复用（reused:true）。
 * 并发安全：模块级 slots 保证同一槽同一时刻只起一个；不同槽互不影响。
 */
/**
 * Decide which egress this slot gets, before anything is spawned.
 *
 * Priority is the upstream chain, restated where it is consumed:
 * explicit `options.proxy` (egress already decided — includes its hard gate) >
 * `proxyMode:'direct'` > `proxyMode:'proxy'` (mandatory) > `proxyMode:'auto'` >
 * no group at all (= direct, the 1.20.0 behaviour).
 *
 * The chosen string feeds the SAME `--proxy-server` path as before, so the slot
 * compare (`record.proxy !== wantProxy` → kill and rebuild) keeps working
 * untouched: a group that starts selecting a different candidate today simply
 * looks like "the proxy changed", which is exactly what it is.
 */
export async function resolveSlotProxy(options: QuickSearchOptions = {}): Promise<{
  proxy: string
  source: 'explicit' | 'group' | 'direct'
  degraded: boolean
  reason: string
}> {
  const explicit = (options.proxy ?? '').trim()
  if (explicit !== '') return { proxy: explicit, source: 'explicit', degraded: false, reason: '' }
  const group = options.proxyGroup ?? []
  const mode = options.proxyMode ?? 'auto'
  if (mode === 'direct' || group.length === 0) {
    if (mode === 'proxy') {
      return { proxy: '', source: 'direct', degraded: true, reason: 'proxyMode=proxy but proxyGroup is empty' }
    }
    return { proxy: '', source: 'direct', degraded: false, reason: '' }
  }
  const decision = await selectEgressProxy(
    { proxyMode: mode, proxyGroup: group, proxyProbeTimeoutMs: options.proxyProbeTimeoutMs },
    options.purpose ?? 'overseas',
    options.proxyProbe ? { deps: options.proxyProbe } : {},
  )
  if (!decision.ok) return { proxy: '', source: 'direct', degraded: true, reason: decision.reason }
  const proxy = (decision.proxy ?? '').trim()
  return { proxy, source: proxy === '' ? 'direct' : 'group', degraded: decision.degraded, reason: decision.reason }
}

export async function ensureQuickSearchChrome(options: QuickSearchOptions = {}): Promise<QuickSearchEndpoint> {
  const key = options.slotKey ?? DEFAULT_SLOT_KEY
  return withSlotLock(statePathFor(options.stateDir, key), () => ensureQuickSearchChromeLocked(options))
}

async function ensureQuickSearchChromeLocked(options: QuickSearchOptions = {}): Promise<QuickSearchEndpoint> {
  const stateDir = options.stateDir
  const key = options.slotKey ?? DEFAULT_SLOT_KEY
  const resolved = await resolveSlotProxy(options)
  const proxy = resolved.proxy
  /** 每个返回点都带上「出口是谁定的 / 是否降级」，否则上层只能猜。 */
  const annotate = (endpoint: QuickSearchEndpoint, reused: boolean): QuickSearchEndpoint => ({
    ...endpoint,
    reused,
    proxySource: resolved.source,
    ...(resolved.degraded ? { degradedReason: resolved.reason } : {}),
  })
  // 1.20.0（rc.10）起默认**无头**：启动快、不弹窗；人机验证交给接管通道。
  // 想一上来就有头（1.18.0 老行为）显式传 `headless: false` / `'headed'`（1.22.0）。
  // 1.22.0：三态先归一化——`'auto'` 与 `'headless'` 都以无头起，「撞墙能不能升级」
  // 由 browser-fetch 读同一个形态值判定，不在这里分叉。
  const mode = normalizeQuickSearchWindowMode(options.headless)
  const headless = quickSearchStartsWithHeadless(mode)
  const file = statePathFor(stateDir, key)
  const reuse = options.reuse !== false

  if (reuse) {
    // ① 内存里已有的槽：活着 + 应答 + 出口一致就复用，顺手重置该槽的空闲计时
    const existing = slots.get(key)
    if (existing) {
      if (await slotUsable(existing.record, proxy)) {
        // rc.9 的既有决策：**记录里的 headless 是事实**，默认请求（headless 缺省 = true）
        // 不推翻运行中的接管态——否则下一轮搜索会把人工正在过验证码的窗口杀掉。
        // rc.13 只补一个方向：**显式要非无头**时，必须真的换成有头，不能静默降级成无头
        // （症状：上层以为转了有头，实际还撞验证码，日志里一切"成功"）。
        const needsHeaded = headless === false && existing.headless === true
        if (!needsHeaded) {
          armIdleTimer(existing, options.keepAliveMs)
          return annotate({ ...existing.record, reused: true }, true)
        }
        const switched = await respawnSlot(stateDir, key, existing.record, headless, {
          ...(options.keepAliveMs !== undefined ? { keepAliveMs: options.keepAliveMs } : {}),
          ...(options.chromePath !== undefined ? { chromePath: options.chromePath } : {}),
        })
        if (!switched.ok) throw new Error('mode-switch-failed: ' + switched.reason)
        const after = slots.get(key)?.record ?? existing.record
        return annotate({ ...after, reused: false }, false)
      }
      // 出口变了 / 实例死了：先把这个槽收干净，再往下走
      await shutdownSlot(stateDir, key)
    }

    // ② 磁盘记录（跨调用/跨进程）：同样三条判据
    const rec = await readRecord(file)
    if (rec && (await slotUsable(rec, proxy))) {
      // headless 以**记录里的事实**为准，不是本次请求的参数：复用的是那个进程，
      // 它到底是不是无头，只有它的启动记录说得清（接管态尤其如此）。
      if (!(headless === false && rec.headless === true)) {
        const slot: Slot = { key, record: rec, child: null, idleTimer: null, headless: rec.headless, proxy }
        slots.set(key, slot)
        armIdleTimer(slot, options.keepAliveMs)
        return annotate({ ...rec, reused: true }, true)
      }
      // 只剩磁盘记录时同理：**显式**要非无头才换模式，否则沿用记录（rc.9）。
      const switched = await respawnSlot(stateDir, key, rec, headless, {
        ...(options.keepAliveMs !== undefined ? { keepAliveMs: options.keepAliveMs } : {}),
        ...(options.chromePath !== undefined ? { chromePath: options.chromePath } : {}),
      })
      if (!switched.ok) throw new Error('mode-switch-failed: ' + switched.reason)
      const after = slots.get(key)?.record ?? rec
      return annotate({ ...after, reused: false }, false)
    }
  }

  // ③ 起一个新的
  const chromePath = options.chromePath || discoverChromeBinary('', process.platform, existsSync) || ''
  if (chromePath === '') {
    throw new Error(
      'no Chrome binary found for quick-search: set chromePath in dsh-browser-cdp settings, or install Chrome/Edge/Brave',
    )
  }
  const userDataDir = profileDirFor(stateDir, key)
  await fsp.mkdir(userDataDir, { recursive: true })

  const args = buildLaunchArgs({
    userDataDir,
    port: 0, // 系统分配，从 stderr 读回
    headless,
    chromeArgs: options.chromeArgs,
    // `--proxy-server` 是**进程级**参数：这个槽的出口在这一刻就定死了，
    // 之后改配置只能靠「record.proxy 不一致 → 杀旧建新」生效（下次冷启动）。
    proxy,
  })
  const child = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
  child.on('error', () => { /* surfaced via watchDevtoolsUrl reject */ })

  let announced: { wsUrl: string; port: number }
  try {
    announced = await watchDevtoolsUrl(child, LAUNCH_TIMEOUT_MS)
  } catch (error) {
    try { child.kill() } catch { /* ignore */ }
    throw error
  }

  const record: Record = {
    pid: child.pid ?? -1,
    port: announced.port,
    wsUrl: announced.wsUrl,
    profileDir: userDataDir,
    startedAt: Date.now(),
    proxy,
    headless,
    // 新起的实例一律从 0 攒：无头不需要计数，接管态从「这一次」开始算成功。
    successStreak: 0,
  }
  const slot: Slot = { key, record, child, idleTimer: null, headless, proxy }
  slots.set(key, slot)
  await persistRecord(file, record)
  armIdleTimer(slot, options.keepAliveMs)

  return annotate({ ...record, reused: false }, false)
}

/**
 * 重置**该槽**的空闲自毁计时器。keepAliveMs<=0 表示不自动关。
 *
 * 按槽计时是有意的：直连槽空闲时自毁不得把正在跑外网引擎的代理槽一起带走。
 */
function armIdleTimer(slot: Slot, keepAliveMs?: number): void {
  if (slot.idleTimer) clearTimeout(slot.idleTimer)
  slot.idleTimer = null
  const ms = keepAliveMs ?? 90_000
  if (ms <= 0) return
  const stateDir = stateDirOf(slot)
  slot.idleTimer = setTimeout(() => {
    void withSlotLock(statePathFor(stateDir, slot.key), () => shutdownSlot(stateDir, slot.key))
  }, ms)
  slot.idleTimer.unref?.()
}

/**
 * 关掉指定槽并清其状态文件。幂等，永不抛。
 *
 * 调用方必须已持有 `withSlotLock(statePathFor(stateDir, key))`。
 * `stateDir` 缺省时从该槽的 `record.profileDir` 反推（profileDir 一定是 `<stateDir>/search-profile-…`）。
 */
async function shutdownSlot(stateDir: string | undefined, key: ChromeSlotKey): Promise<void> {
  const entry = slots.get(key)
  slots.delete(key)
  if (entry) {
    if (entry.idleTimer) clearTimeout(entry.idleTimer)
    if (entry.child) {
      try { entry.child.kill() } catch { /* ignore */ }
    } else {
      try { process.kill(entry.record.pid) } catch { /* already gone */ }
    }
  }
  try {
    await fsp.rm(statePathFor(stateDir ?? (entry ? stateDirOf(entry) : undefined), key), { force: true })
  } catch { /* ignore */ }
}

/** 列出某目录下所有槽的状态文件（`search-chrome-*.json`）。 */
async function listSlotStateFiles(stateDir: string): Promise<string[]> {
  try {
    const names = await fsp.readdir(stateDir)
    return names
      .filter((name) => name.startsWith('search-chrome-') && name.endsWith('.json'))
      .map((name) => path.join(stateDir, name))
  } catch {
    return []
  }
}

/**
 * 杀掉**磁盘记录里的**残留实例（上一次进程被杀、内存池已空的情形）。
 *
 * 只凭 pid 杀是不够的：pid 会被系统回收，那个号现在可能是用户的编辑器。所以先要求
 * 「pid 活」+「该记录的 CDP 端点真的应答」两条同时成立 —— 后者是唯一能证明「这个 pid
 * 现在跑的还是我们那个 Chrome」的手段。证明不了就只删状态文件，不动进程。
 */
async function killStaleRecordFromDisk(file: string): Promise<void> {
  const rec = await readRecord(file)
  if (rec && rec.pid > 0 && isAlive(rec.pid) && (await endpointAnswers(rec.wsUrl))) {
    try { process.kill(rec.pid) } catch { /* already gone */ }
  }
  try { await fsp.rm(file, { force: true }) } catch { /* ignore */ }
}

/**
 * 关掉 quick-search Chrome 并清状态。幂等，永不抛。
 *
 * **兼容语义（1.18.0）**：不带 `slotKey` 时只关 `'direct'` 槽——1.18.0 只有这一个槽，
 * 老调用方（宿主卸载、smoke 测试）不该因为池化上线而顺手杀掉别的出口。
 */
export async function shutdownQuickSearchChrome(
  stateDir?: string,
  slotKey?: ChromeSlotKey,
): Promise<void> {
  const key = slotKey ?? DEFAULT_SLOT_KEY
  const slot = slots.get(key)
  const dir = stateDir ?? (slot ? stateDirOf(slot) : undefined)
  await withSlotLock(statePathFor(dir, key), () => shutdownSlot(dir, key))
}

/** 有头接管的结果（`ok:false` 永不抛，调用方只需看 reason）。 */
export interface QuickSearchEscalation {
  ok: boolean
  pid?: number
  port?: number
  /** 升级后的 profile 目录 —— 必须与升级前**逐字符相同**（登录态/验证码 cookie 都在这）。 */
  profileDir?: string
  /** 该槽本来就在有头态，本次没重起（幂等）。 */
  reused?: boolean
  /** `ok:false` 的机器可读原因：`slot-not-running` / `escalate-failed: …`。 */
  reason?: string
}

/** 等某个 pid 真的消失。Windows 上 `kill` 是异步的，立刻重起会撞 profile 锁。 */
async function waitForPidGone(pid: number, timeoutMs = 5_000): Promise<boolean> {
  if (pid <= 0) return true
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return !isAlive(pid)
}

/**
 * 清掉 Chrome 在 profile 里留下的**单实例锁**。
 *
 * 强杀（Windows 的 TerminateProcess 不给进程清理机会）会留下 `Singleton*` 三件套，
 * 新实例看到就认为「profile 已被占用」直接退出——表现为升级后一个窗口都不出现。
 * 只删这三样，profile 的其余内容（含 cookie）一个字都不动。
 */
async function clearProfileLocks(profileDir: string): Promise<void> {
  for (const name of ['SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    try { await fsp.rm(path.join(profileDir, name), { force: true }) } catch { /* ignore */ }
  }
}

/**
 * 把某个槽**原地换一种模式重起**（同 profile、同出口，只换 `headless`）。
 *
 * 接管（无头 → 有头）与回落（有头 → 无头）是同一件事的两个方向，共用这一条路径：
 * 杀进程 → 等 pid 真消失 → 清单实例锁 → 同 profile 以目标模式重起。profile 一个字都不删，
 * 所以已经攒下的 cookie（含人工过验证码后拿到的放行 cookie）跟着过去。
 *
 * 永不抛：起不来就 `{ok:false, reason}`，由调用方决定前缀（`escalate-failed:` / `revert-failed:`）。
 * 调用方必须已持有 `withSlotLock(statePathFor(dir, key))`；内部走 Locked 版，避免重入死锁。
 */
async function respawnSlot(
  dir: string | undefined,
  key: ChromeSlotKey,
  rec: Record,
  headless: boolean,
  options: { keepAliveMs?: number; chromePath?: string; timeoutMs?: number },
  profileBefore = rec.profileDir !== '' ? rec.profileDir : profileDirFor(dir, key),
): Promise<{ ok: true; pid?: number; port?: number; profileDir?: string } | { ok: false; reason: string }> {
  await shutdownSlot(dir, key)
  await waitForPidGone(rec.pid, options.timeoutMs)
  await clearProfileLocks(profileBefore)
  try {
    const endpoint = await ensureQuickSearchChromeLocked({
      stateDir: dir,
      slotKey: key,
      proxy: (rec.proxy ?? '').trim(),
      headless,
      reuse: false,
      ...(options.keepAliveMs !== undefined ? { keepAliveMs: options.keepAliveMs } : {}),
      ...(options.chromePath !== undefined ? { chromePath: options.chromePath } : {}),
    })
    return { ok: true, pid: endpoint.pid, port: endpoint.port, profileDir: endpoint.profileDir }
  } catch (error) {
    return { ok: false, reason: (error as Error)?.message ?? String(error) }
  }
}

/**
 * 把某个槽从无头切成有头（Phase 1B 的接管通道）。
 *
 * 用途：无头实例撞上人机验证（bot wall）时，同一个 profile 换成可见窗口重起，
 * 让人工点一下复选框——无头是根本过不去的，不是重试能解决的事。
 *
 * 三条硬约束：
 *  1. **不删 profile**：只 kill 进程，profile 目录连同它已经攒下的 cookie 全部保留；
 *  2. **同一个 profile 路径**：`profileDirFor(stateDir, key)` 是确定性的，重起前后必须相等；
 *  3. **不抛**：槽不存在/起不来都返回 `{ok:false, reason}`，调用方（ensure 的错误分支）不该被二次异常打断。
 *
 * 顺带处理两个真机坑：kill 是异步的（先等 pid 真消失，否则新实例抢不到 profile 锁）、
 * 强杀会留下 `Singleton*` 锁文件（重起前清掉，见 `clearProfileLocks`）。
 */
export async function escalateQuickSearchChromeToHeaded(
  stateDir?: string,
  slotKey?: ChromeSlotKey,
  options: { keepAliveMs?: number; chromePath?: string; timeoutMs?: number } = {},
): Promise<QuickSearchEscalation> {
  const key = slotKey ?? DEFAULT_SLOT_KEY
  const entry = slots.get(key)
  const dir = stateDir ?? (entry ? stateDirOf(entry) : undefined)
  return withSlotLock(statePathFor(dir, key), () => escalateQuickSearchChromeToHeadedLocked(dir, key, options))
}

async function escalateQuickSearchChromeToHeadedLocked(
  stateDir: string | undefined,
  slotKey: ChromeSlotKey,
  options: { keepAliveMs?: number; chromePath?: string; timeoutMs?: number },
): Promise<QuickSearchEscalation> {
  const key = slotKey
  const entry = slots.get(key)
  const rec = entry?.record ?? (await readRecord(statePathFor(stateDir, key)))
  // 槽不存在（内存没有、磁盘也没有）→ 没有「升级」可言，交回调用方
  if (!rec) return { ok: false, reason: 'slot-not-running' }
  // 磁盘记录而已、且那个 pid 早就不在了 → 同上
  if (!entry && rec.pid > 0 && !isAlive(rec.pid)) return { ok: false, reason: 'slot-not-running' }

  // 已经是有头态：幂等返回，不做无谓重起（重起会丢掉当前页面）
  if (entry && !entry.headless) {
    return { ok: true, pid: rec.pid, port: rec.port, profileDir: rec.profileDir, reused: true }
  }

  const proxy = (entry?.proxy ?? rec.proxy ?? '').trim()
  const dir = stateDir ?? stateDirOf({ record: rec })
  // 记下升级前的 profile：下面要断言重起后一字不差
  const profileBefore = rec.profileDir !== '' ? rec.profileDir : profileDirFor(dir, key)

  // ① 只杀进程，不碰 profile（② 同 profile、有头重起，见 respawnSlot）
  const restarted = await respawnSlot(dir, key, { ...rec, proxy }, false, options, profileBefore)
  if (!restarted.ok) return { ok: false, reason: `escalate-failed: ${restarted.reason}` }
  return { ok: true, pid: restarted.pid, port: restarted.port, profileDir: restarted.profileDir, reused: false }
}

/**
 * 回落的结果。`ok:false` 永不抛，调用方只看 `reverted` / `reason`。
 */
export interface QuickSearchRevert {
  ok: boolean
  /** 本次是否**真的**从有头切回了无头（跑了一次重起）。 */
  reverted: boolean
  /** 回落之后（或当前）的连续成功计数；无头实例恒为 0。 */
  successStreak: number
  /** 槽现在是不是无头。`ok:false` 意味着一片混乱，按调用方已知状态给。 */
  headless: boolean
  pid?: number
  port?: number
  /** 回落前后的 profile 目录**逐字符相同**（cookie 都在这）。 */
  profileDir?: string
  /** `ok:false` 的机器可读原因：`slot-not-running` / `revert-failed: …`。 */
  reason?: string
}

/** 接管后连续成功几次就切回无头。3 次够说明「验证码那关过了」，又不会一直占着窗口。 */
export const DEFAULT_REVERT_AFTER_SUCCESSES = 3

/**
 * 把某个槽从有头切回无头（rc.11 的回落通道）。
 *
 * 为什么必须有这条路：有头窗口是**人工过验证码**的临时手段，过了就该收摊。
 * 一直挂着一个可见窗口既费资源，也把自动化指纹暴露在用户桌面上。
 *
 * 与 `escalateQuickSearchChromeToHeaded` 严格对称：同 profile、只换模式、不删任何东西；
 * 已经是无头的槽幂等返回 `{ok:true, reverted:false}`（不重起，免得白丢页面）。
 *
 * 另一条回落路径是**空闲自毁**（`armIdleTimer` → `shutdownSlot`）：有头实例闲着没人用，
 * 计时到点连进程和状态文件一起收掉；下次 `ensure` 按默认（无头）重起，profile 原样保留。
 * 那条不需要新代码，只需要默认无头（rc.10 已翻）——测试见 `search-chrome-revert.test.ts`。
 */
export async function revertQuickSearchChromeToHeadless(
  stateDir?: string,
  slotKey?: ChromeSlotKey,
  options: { keepAliveMs?: number; chromePath?: string; timeoutMs?: number } = {},
): Promise<QuickSearchRevert> {
  const key = slotKey ?? DEFAULT_SLOT_KEY
  const entry = slots.get(key)
  const dir = stateDir ?? (entry ? stateDirOf(entry) : undefined)
  return withSlotLock(statePathFor(dir, key), () => revertQuickSearchChromeToHeadlessLocked(dir, key, options))
}

async function revertQuickSearchChromeToHeadlessLocked(
  stateDir: string | undefined,
  slotKey: ChromeSlotKey,
  options: { keepAliveMs?: number; chromePath?: string; timeoutMs?: number },
): Promise<QuickSearchRevert> {
  const key = slotKey
  const entry = slots.get(key)
  const rec = entry?.record ?? (await readRecord(statePathFor(stateDir, key)))
  if (!rec) return { ok: false, reverted: false, successStreak: 0, headless: false, reason: 'slot-not-running' }
  if (!entry && rec.pid > 0 && !isAlive(rec.pid)) {
    return { ok: false, reverted: false, successStreak: rec.successStreak, headless: rec.headless, reason: 'slot-not-running' }
  }

  // 已经是无头：幂等，不重起（重起会丢掉当前页面与已攒的 cookie 上下文）
  if (rec.headless) {
    return { ok: true, reverted: false, successStreak: 0, headless: true, pid: rec.pid, port: rec.port, profileDir: rec.profileDir }
  }

  const dir = stateDir ?? stateDirOf({ record: rec })
  const restarted = await respawnSlot(dir, key, rec, true, options)
  if (!restarted.ok) {
    // 回落失败说明有头实例已经没了/起不来无头：如实报，并把计数留着下次接着攒
    return { ok: false, reverted: false, successStreak: rec.successStreak, headless: false, reason: `revert-failed: ${restarted.reason}` }
  }
  return {
    ok: true,
    reverted: true,
    successStreak: 0,
    headless: true,
    pid: restarted.pid,
    port: restarted.port,
    profileDir: restarted.profileDir,
  }
}

/**
 * 记一次成功（rc.11）：接管态下连续 N 次成功就自动切回无头。
 *
 * 由 `browser-fetch` 在每次 quickSearch 抓取成功后调用（唯一调用方 —— 没有调用方的
 * 导出会被 tsdown 摇掉，rc.8/rc.9 已经踩过这个坑）。
 *
 * 无头实例直接返回 0，**不写盘**：回落目标已达成，计数没有意义。
 * 进程不在（槽没起过 / 已自毁）也直接返回 `slot-not-running`，调用方不必区分。
 */
export async function noteQuickSearchSuccess(
  stateDir?: string,
  slotKey?: ChromeSlotKey,
  options: { revertAfter?: number; keepAliveMs?: number; chromePath?: string; timeoutMs?: number } = {},
): Promise<QuickSearchRevert> {
  const key = slotKey ?? DEFAULT_SLOT_KEY
  const entry = slots.get(key)
  const dir = stateDir ?? (entry ? stateDirOf(entry) : undefined)
  return withSlotLock(statePathFor(dir, key), () => noteQuickSearchSuccessLocked(dir, key, options))
}

async function noteQuickSearchSuccessLocked(
  stateDir: string | undefined,
  slotKey: ChromeSlotKey,
  options: { revertAfter?: number; keepAliveMs?: number; chromePath?: string; timeoutMs?: number },
): Promise<QuickSearchRevert> {
  const key = slotKey
  const entry = slots.get(key)
  // 落了盘的槽状态目录是确定的；既没有内存槽、也没给 stateDir → 不写盘（永不猜用户的真实路径）
  const dir = stateDir ?? (entry ? stateDirOf(entry) : undefined)
  const file = dir === undefined ? null : statePathFor(dir, key)
  const rec = entry?.record ?? (file === null ? null : await readRecord(file))
  if (!rec) return { ok: false, reverted: false, successStreak: 0, headless: false, reason: 'slot-not-running' }
  if (rec.headless) {
    return { ok: true, reverted: false, successStreak: 0, headless: true, pid: rec.pid, port: rec.port, profileDir: rec.profileDir }
  }

  const threshold = Math.max(1, Math.floor(options.revertAfter ?? DEFAULT_REVERT_AFTER_SUCCESSES))
  const streak = (rec.successStreak ?? 0) + 1
  // 先落盘再决定：回落失败时计数不能丢，否则「每次都是一次成功」永远凑不满 N
  rec.successStreak = streak
  if (file !== null) await persistRecord(file, rec)
  if (streak < threshold) {
    return { ok: true, reverted: false, successStreak: streak, headless: false, pid: rec.pid, port: rec.port, profileDir: rec.profileDir }
  }
  return revertQuickSearchChromeToHeadlessLocked(stateDir, key, options)
}

/**
 * 关掉**所有**槽（插件卸载 / DSH 退出时用）。幂等，永不抛。
 *
 * 两遍扫：① 内存里的槽（有 child handle，直接 kill）；② 磁盘上残留的状态文件
 * （跨进程遗产，或上一个宿主进程被强杀）。第二遍必须过「端点应答」校验，见
 * `killStaleRecordFromDisk` —— 宁可留一个孤儿 Chrome，也不能误杀 pid 被回收后的无辜进程。
 */
export async function shutdownAllQuickSearchChrome(stateDir?: string): Promise<void> {
  for (const [key, slot] of [...slots.entries()]) {
    const dir = stateDir ?? stateDirOf(slot)
    await withSlotLock(statePathFor(dir, key), () => shutdownSlot(dir, key))
  }
  const dir = stateDir ?? resolveEgoStateDir()
  for (const file of await listSlotStateFiles(dir)) {
    await withSlotLock(file, () => killStaleRecordFromDisk(file))
  }
}

/**
 * 槽的三态。
 *  - `'headless'`        无头实例在跑（常态：省资源、不弹窗）
 *  - `'headed-takeover'` 有头实例在跑（撞了人机验证，切出来给人点）
 *  - `'stopped'`         没在跑（空闲自毁 / 被关 / 崩了）
 */
export type QuickSearchSlotState = 'headless' | 'headed-takeover' | 'stopped'

/** 单槽对外状态（doctor / 设置面板用）。 */
export interface QuickSearchSlotStatus {
  key: ChromeSlotKey
  running: boolean
  /** 三态；`running === false` 时恒为 `'stopped'`，其余两者由实例**实际**的启动模式决定。 */
  state: QuickSearchSlotState
  pid?: number
  port?: number
  profileDir?: string
  /** 该槽当前实例的出口代理（`''` = 直连）。 */
  proxy: string
  headless: boolean
  /**
   * 接管态下已连续成功几次 / 还差几次回落到无头（rc.11）。无头或没在跑时为 0。
   * doctor 想解释「为什么这个窗口还开着」就看它。
   */
  successStreak: number
}

function stateOf(running: boolean, headless: boolean): QuickSearchSlotState {
  if (!running) return 'stopped'
  return headless ? 'headless' : 'headed-takeover'
}

export interface QuickSearchPoolStatus {
  /** 是否有**任一**槽在跑（池语义；1.18.0 的调用方只用它判断「要不要收拾」。 */
  running: boolean
  /** 只在跑的槽；空池就是 `[]`。 */
  slots: QuickSearchSlotStatus[]
}

/** 实例池状态（供 doctor / settings 展示）。 */
export function quickSearchChromeStatus(stateDir?: string): QuickSearchPoolStatus {
  void stateDir
  const live: QuickSearchSlotStatus[] = []
  for (const slot of slots.values()) {
    const rec = slot.record
    if (!isAlive(rec.pid)) continue
    live.push({
      key: slot.key,
      running: true,
      state: stateOf(true, slot.headless),
      pid: rec.pid,
      port: rec.port,
      profileDir: rec.profileDir,
      proxy: slot.proxy,
      headless: slot.headless,
      successStreak: slot.headless ? 0 : rec.successStreak,
    })
  }
  return { running: live.length > 0, slots: live }
}

/**
 * 单个槽的状态，**含 `'stopped'`**。
 *
 * 为什么不并进 `quickSearchChromeStatus().slots`：那里的契约是「只列在跑的槽」
 * （1.18.0 的调用方靠 `slots.length === 0` 判断要不要收拾，rc.4 的单测也钉着这条）。
 * 但 doctor 要问的恰恰是「这个槽现在什么状态」，包括「它没在跑」——所以单槽视图
 * 会去**磁盘记录**里找线索（跨进程/上次宿主被杀都还在），读不到就只报 `stopped`。
 */
export async function quickSearchSlotStatus(
  stateDir: string | undefined,
  slotKey: ChromeSlotKey,
): Promise<QuickSearchSlotStatus> {
  const entry = slots.get(slotKey)
  if (entry && isAlive(entry.record.pid)) {
    const rec = entry.record
    return {
      key: slotKey,
      running: true,
      state: stateOf(true, entry.headless),
      pid: rec.pid,
      port: rec.port,
      profileDir: rec.profileDir,
      proxy: entry.proxy,
      headless: entry.headless,
      successStreak: entry.headless ? 0 : rec.successStreak,
    }
  }

  const rec = entry?.record ?? (await readRecord(statePathFor(stateDir, slotKey)))
  if (!rec) return { key: slotKey, running: false, state: 'stopped', proxy: '', headless: false, successStreak: 0 }

  // 记录在、进程不在：把它**曾经**的样貌报出来，但 state 必须是 stopped
  return {
    key: slotKey,
    running: false,
    state: 'stopped',
    pid: rec.pid,
    port: rec.port,
    profileDir: rec.profileDir,
    proxy: (entry?.proxy ?? rec.proxy ?? ''),
    headless: rec.headless,
    successStreak: rec.headless ? 0 : rec.successStreak,
  }
}
