/**
 * ego-browser — shared host-side types.
 *
 * Self-contained structural types for the DSH host services the plugin uses
 * (tools / subprocess / webServer). We deliberately do NOT import
 * from `@deepseek-ai/cordis` here: the ctx shape is matched structurally so
 * the package typechecks without a cordis install, mirroring the original
 * hand-written `lib/index.d.ts`.
 */

// Type-only, and only for the window-form dimension (P1-A). The cycle is erased
// at runtime: `window-form.ts` imports `BrowserLinkKind` type-only too, so
// neither module gains a load-time edge (matters for the client bundle).
import type { WindowForm } from './cdp/window-form.ts'

/** Result payload emitted by every bcdp_* tool (parsed from the sentinel line). */
export interface EgoResult {
  ok: boolean
  /** Free-form payload; tools put their structured data here. */
  [key: string]: unknown
}

/** Reader over a subprocess' collected stdout/stderr buffer. */
export interface CollectReader {
  readFrom(offset: number): { text: string; nextOffset: number; lossy: boolean; spillPath?: string }
}

/** Handle returned by `ctx.subprocess.spawn`. */
export interface SubprocessHandle {
  readonly done: Promise<{ exitCode: number | null; signal: NodeJS.Signals | null }>
  readonly collected: { stdout?: CollectReader; stderr?: CollectReader }
}

/** Structural subset of the dsh-subprocess `SubprocessSpawnSpec`. */
export interface SpawnSpec {
  argv: readonly string[]
  cwd?: string
  env?: NodeJS.ProcessEnv
  stdio: {
    stdin: { data: string }
    stdout: { maxBytes: number; spill?: { maxBytes: number } }
    stderr: { maxBytes: number; spill?: { maxBytes: number } }
  }
  graceMs: number
  signal?: AbortSignal
}

export interface SubprocessService {
  spawn(spec: SpawnSpec): SubprocessHandle
}

export interface ToolExec {
  readonly callId: string
  readonly name: string
  readonly arguments: Readonly<Record<string, unknown>>
  readonly signal: AbortSignal
  readonly agent?: unknown
  readonly token?: unknown
}

export type ToolExecute = (args: Record<string, unknown>, exec: ToolExec) => Promise<unknown> | unknown

export interface ToolRegistrar {
  /**
   * The host method is `register(definition, options?)`: `options.when` carries the
   * per-session visibility predicate, and it returns a disposer. Declaring the real
   * shape here is what lets `registerTool` make a plain **member call** — the host
   * relies on `this`, so pulling the method off the object (and casting it) drops
   * `this` and throws inside `ToolsService.register()` (issue #25).
   */
  register(tool: unknown, options?: unknown): () => void
}

export interface LoggerLike {
  /** cordis loggers are also callable with a scope name to get a child logger. */
  (id: string): LoggerLike | undefined
  info(message: unknown, ...args: unknown[]): void
  warn(message: unknown, ...args: unknown[]): void
  error(message: unknown, ...args: unknown[]): void
}

export interface RouteHandler {
  (req: unknown, res: unknown): void
}

export interface RegisterRouteOptions {
  kind: string
  path: string
  /**
   * Host admission policy. DSH 0.2.3+ consumes it before dispatch; older hosts
   * ignore the field and keep using `connection.requestRejection`.
   */
  auth?: 'anonymous' | 'required' | 'deny'
  handler: (req: unknown, res: unknown) => void | Promise<void>
}

export interface WebServerLike {
  get?(path: string, handler: RouteHandler): unknown
  post?(path: string, handler: RouteHandler): unknown
  route?(path: string, handler: RouteHandler): unknown
  use?(path: string, handler: RouteHandler): unknown
  register?(opts: RegisterRouteOptions): () => void
}

export interface HttpServerLike {
  get?(path: string, handler: RouteHandler): unknown
  post?(path: string, handler: RouteHandler): unknown
  route?(path: string, handler: RouteHandler): unknown
  use?(path: string, handler: RouteHandler): unknown
  register?(opts: RegisterRouteOptions): () => void
}

/** Host context shape the plugin consumes (structural; not imported from cordis). */
export interface EgoContext {
  tools: ToolRegistrar
  subprocess: SubprocessService
  logger?: LoggerLike
  webServer?: WebServerLike
  httpServer?: HttpServerLike
  get?(name: string): unknown
  effect?(fn: () => unknown, label?: string): unknown
  inject?(services: readonly string[], fn: (sctx: EgoContext) => void): void
  on?(event: string, fn: (...args: unknown[]) => unknown): () => void
  fiber?: { state?: number }
}

/**
 * R7 — the connection sequence is HETEROGENEOUS. Every entry is discriminated
 * by `kind`:
 *
 *  - `cdp`      a CDP endpoint the runtime is pointed at via EGO_LINUX_CDP_URL
 *  - `ego-cli`  the LOCAL ego CLI drives its own browser (no endpoint injected)
 *
 * `ego-cli` is local-only by definition, so at most ONE such entry may exist
 * (enforced in `sanitizeLinks` / `upsertLink` / the panel). Array order is the
 * priority order and is unchanged by this widening.
 */
export type BrowserLinkKind = 'cdp' | 'ego-cli' | 'lightpanda' | 'tabbit-cli' | 'obscura' | 'moli'

/** Fields every sequence entry shares. */
export interface LinkBase {
  /** Stable id; never changes as the list is reordered. */
  id: string
  /** Display name; falls back to the endpoint / cliPath / kind default. */
  label: string
  /** Disabled entries stay in the sequence but can never be activated. */
  enabled: boolean
  note: string
  /** Probe results (written back so the panel can show them after a restart). */
  probeStatus?: 'unknown' | 'ok' | 'error'
  probeLatencyMs?: number
  probeError?: string
  probeCode?: string
  probeAt?: number
  /** Engine recognized from the last successful probe (`/json/version` `Browser` field). Absent on pre-Lightpanda rows → read as `'unknown'`. `'tabbit'` is set explicitly for tabbit-cli links (not detected from Browser string). */
  probeEngine?: 'chrome' | 'lightpanda' | 'tabbit' | 'obscura' | 'moli' | 'unknown'
  /**
   * Explicit window forms this row can serve (P1-A). Absent on every pre-1.34
   * row and on every row that accepts its kind's default: an empty/absent value
   * means "derive from kind" (`formsOfLink`), NEVER "supports nothing".
   *
   * Only needed to PIN a row away from its kind default (a CDP endpoint that
   * must never be offered as a headed reservation, say).
   */
  windows?: readonly WindowForm[]
}

/** `kind: 'cdp'` — exactly what R1 shipped. */
export interface CdpLink extends LinkBase {
  kind: 'cdp'
  /** Exactly what the user typed: `http(s)://host:port` or `ws(s)://…`. */
  endpoint: string
}

/**
 * `kind: 'ego-cli'` — drive the LOCAL ego browser through the ego CLI
 * itself, instead of pointing a runtime at a CDP endpoint.
 *
 * Activating this kind means `EGO_LINUX_CDP_URL` is NOT injected: the CLI owns
 * its browser. That env var is a property of the bundled runtime (Linux) only, so
 * the native macOS `ego-browser` (which drives the real ego app) ignores
 * it — this kind is the only way to reach that browser.
 */
export interface EgoCliLink extends LinkBase {
  kind: 'ego-cli'
  /** '' = auto-resolve (host PATH → darwin app bundle → bundled runtime). */
  cliPath: string
  /** Opt-in: pass `--sdk-path <bundled harness>` so OUR patched harness runs. */
  useSdkPath?: boolean
}

/**
 * `kind: 'lightpanda'` — a MANAGED Lightpanda serve the plugin launches and
 * owns (one per machine, like `ego-cli`). Headless text-render engine: fast,
 * good for quick trials placed EARLY in the sequence; it can never backstop
 * manual flows (no window → no human login/captcha), which is what the
 * headed kinds (CDP / local Chrome / ego CLI) are for. Order is priority:
 * Lightpanda first = quick-trial first; after the headed kinds = it simply
 * never wins, which is the intended fallback ordering.
 */
export interface LightpandaLink extends LinkBase {
  kind: 'lightpanda'
  /** '' = auto-resolve (PATH → ~/.local/bin; win32 runs inside WSL2 via wsl.exe). */
  servePath: string
}

/**
 * `kind: 'tabbit-cli'` — the Tabbit browser CLI backend (cdp-tabbit-bridge).
 * Same local-only singleton rule as ego-cli; the plugin drives Tabbit via
 * `tabbit-cli nodejs` (Playwright execution) rather than raw CDP.
 */
export interface TabbitCliLink extends LinkBase {
  kind: 'tabbit-cli'
  /** '' = auto-resolve (LOCALAPPDATA\Tabbit\... → PATH → bundled). */
  cliPath: string
}

/**
 * `kind: 'obscura'` — a MANAGED obscura serve (headless CDP, native on every
 * platform). Unlike Lightpanda it renders JS properly and needs no WSL2, but it
 * is still WINDOWLESS: no human can solve a captcha there, so it can never
 * backstop a manual flow (that is what the headed kinds are for).
 *
 * Browser state is scoped PER WEBSOCKET (findings §2.1), so this kind drives its
 * own executor channel instead of injecting a wsUrl — see
 * `runtime/obscura-runtime.ts` and `obscura/session.ts`.
 */
export interface ObscuraLink extends LinkBase {
  kind: 'obscura'
  /** '' = auto-resolve (PATH → C:/Program Files/opt/... → %LOCALAPPDATA% → bare 'obscura'). */
  servePath: string
  /** '' = default `<stateDir>/obscura-profile`. Cookies persist across restarts only. */
  storageDir: string
  /** Default true: consistent fingerprint + TLS impersonation + tracker blocking. */
  stealth: boolean
}

/**
 * Moli 的布局三态（实测 1.1.31）：`mock` 是 `serve` 的默认（确定性兼容几何，
 * 零布局零绘制），`lazy`（`-l`）按需排版、`realtime` 常驻几何。
 *
 * **像素能力按此三态投影**：`mock` 下 `Page.captureScreenshot` /
 * `Page.startScreencast` / `Input.dispatchMouseEvent` 全部返回 `-32000`
 * （"renderer layout is disabled; start Moli with --lazy or --realtime"）。
 */
export type MoliLayout = 'mock' | 'lazy' | 'realtime'

/**
 * `kind: 'moli'` — a MANAGED `moli serve` (headless, Rust/rusty_v8 engine).
 *
 * 与 obscura 的关键差别（P0 实测，findings §2.1）：Moli 的一个 serve 进程里
 * **所有 ws 共享同一 browser context**，所以它走注入路线（`injectsEndpoint:
 * true` + `channel.egoRuntime: true`），不需要 obscura 那套宿主常驻单连。
 *
 * 仍是窗口无关：`mock` 态没有任何像素输出，`lazy`/`realtime` 才有。
 */
export interface MoliLink extends LinkBase {
  kind: 'moli'
  /** '' = auto-resolve (PATH → ~/.local/bin → /opt/homebrew/bin → %LOCALAPPDATA%\\Programs\\moli). */
  servePath: string
  /** '' = `<stateDir>/moli-profile`. 实测：不传 profile 就落到 %TEMP%，本机 ACL 下直接 os error 5。 */
  storageDir: string
  /** 布局档位；`mock`（默认）零布局，像素类工具按能力投影降级。 */
  layout: MoliLayout
}

/** One slot of the user's ordered connection sequence. */
export type BrowserLink = CdpLink | EgoCliLink | LightpandaLink | TabbitCliLink | ObscuraLink | MoliLink

/** @deprecated R7 renamed this to `CdpLink`; kept so R1-era imports still resolve. */
export type CdpTarget = CdpLink

/** How the plugin decides which browser the bcdp_* tools drive. */
export type CdpMode = 'auto' | 'local' | 'remote'

/**
 * When the managed local browser may start (issue #14).
 *
 * Re-exported from `local-launch.ts` so config/types consumers do not have to
 * reach into the predicate module for a type; the module itself stays the
 * single source of truth for the VALUES.
 */
import type { LocalBrowserPower as _LocalBrowserPower, LocalLaunchPolicy as _LocalLaunchPolicy } from './local-launch.ts'
export type LocalBrowserPower = _LocalBrowserPower
export type LocalLaunchPolicy = _LocalLaunchPolicy

/**
 * 无头/有头三态（1.22.0）。
 *
 * - `auto`（默认）= 取值时刻按平台探测：win32/darwin 恒有头，linux 无
 *   DISPLAY/WAYLAND_DISPLAY 无头；`auto` 还会在人工介入时按
 *   `autoHeadedOnHuman` 升级为有头。
 * - `headless` = 强制无头（受管浏览器不弹窗）。
 * - `headed` = 强制有头（受管浏览器弹窗）。
 *
 * 运行期仍归约为布尔：launcher / runtime / gateway 拿到的
 * `ResolvedConfig.localHeadless` 是**有效布尔**，三态只多一个 `headlessMode`
 * 字段供 UI 与切换逻辑读取，避免全链路多值分支。
 */
export type HeadlessMode = 'auto' | 'headless' | 'headed'

/**
 * The judge-facing subset of the resolved config (阶段 10).
 *
 * Extracted as its own type rather than passed as the whole `ResolvedConfig`
 * for two reasons: the judge layer then cannot accidentally depend on, say,
 * `ffmpegEncoder`; and `judgeSettingsOf` becomes the single place that answers
 * "what does the judge need", so a new knob is added in one file instead of
 * three (schema → resolved → runtime getter).
 */
export interface JudgeSettings {
  /** JEV base URL. Empty = the hop does not exist. */
  jevUrl: string
  jevKey: string
  jevModel: string
  layaUrl: string
  layaKey: string
  layaModel: string
  /** Raw comma-separated hop order; filtered at the call site, not here. */
  prefer: string
  chunkSize: number
  maxImageBytes: number
  historyLimit: number
  archiveImage: boolean
  /** Ask the judge after each action whether the step advanced. */
  evaluate: boolean
  stepBudget: number
  wallMs: number
}

/** Resolved (post-defaults) runtime config — the canonical key set. */
export interface ResolvedConfig {
  isolateSpaces: boolean
  /** Explicit opt-in L1 system input for patternless native dialog buttons (default false). */
  dialogSystemInput: boolean
  /**
   * A/C — the default task-space name used when a bcdp_* call omits `space`.
   * `':auto'` is a sentinel (honoured only in isolated-sandbox mode) that
   * derives `dsh-agent-<sessionId8>` per session; any other non-empty string is
   * the literal slot name. resolveConfig folds empty→`'default'`.
   */
  defaultSpace: string
  /** Minutes without an bcdp_* call before the backing browser is auto-stopped. 0 = off. */
  idleTimeoutMin: number
  chromePath: string
  captureBackend: 'auto' | 'cdp' | 'ffmpeg'
  streamProfile: 'low' | 'balanced' | 'high'
  cdpFps: number
  cdpQuality: number
  cdpMaxWidth: number
  cdpBackstopIntervalMs: number
  /** Issue #59 — true = legacy periodic `Page.captureScreenshot` backstop; false (default) restarts the stalled screencast instead. */
  cdpBackstopScreenshot: boolean
  /** CLI/Tabbit watch-panel tab tracking: 'active' = only the active tab, 'all' = every tab. */
  tabTracking: 'active' | 'all'
  /** #15 — session-scoped observation: panels follow their own session's driven tab (default true). */
  multiSessionWatch: boolean
  /** Fixed CSS viewport width; 0 = use the browser window size. */
  viewportWidth: number
  /** Fixed CSS viewport height; 0 = use the browser window size. */
  viewportHeight: number
  /** Device pixel ratio for the fixed viewport; 0 = browser default. */
  deviceScaleFactor: number
  ffmpegFps: number
  ffmpegMaxWidth: number
  ffmpegBitrateKbps: number
  ffmpegEncoder: 'auto' | 'software' | 'h264_mf' | 'h264_nvenc' | 'h264_qsv' | 'h264_amf' | 'h264_videotoolbox' | 'h264_vaapi'
  ffmpegPath: string
  githubMirror: string
  runtimeArgs: string
  remoteEnabled: boolean
  legacyEgoToolNames: boolean
  // ── 工具分级注入（见 src/toolTiers.ts；字面量联合就地声明以保持本文件零 import）─
  /** lazy = 只常驻 core 级，其余按开关注入（默认）；always = 挂载即全量注册。 */
  toolInjection: 'always' | 'lazy'
  /** 一级一个开关：true = 开放注册，false = 封印（从模型工具列表消失）。core 级不可封印。 */
  toolBrowse: boolean
  toolExtended: boolean
  /** 逃生舱级开关（cli / script）；开时冷启动即可用，不等浏览器活动。 */
  toolEscape: boolean
  /** 评审级开关；开 + 配了 JEV/Laya Key 才会真的注入。 */
  toolJudge: boolean
  /** 子代理可见的工具白名单（工具名或面名 `browser`）；空 = 子代理零工具。 */
  subagentAllow: string[]
  /** @deprecated lazy 恒按会话；仅老宿主（无 `when`）退化为实例级时仍有意义。 */
  sessionScopedPulse: boolean
  chromeArgs: string
  /** Managed-browser HTTP proxy (bridged to EGO_LINUX_PROXY); '' = direct. */
  browserProxy: string
  /** Ordered proxy candidates (host:port or http://host:port); the group that feeds `browserProxy`. */
  proxyGroup: string[]
  /** auto = degrade to direct; proxy = fail without a working candidate; direct = never proxy. */
  proxyMode: 'auto' | 'proxy' | 'direct'
  /** Per-endpoint probe timeout (ms). */
  proxyProbeTimeoutMs: number
  // ── R1/R7: connection sequence + activation ─────────────────────────────
  /**
   * Ordered connection sequence; index order IS the priority order. R7 widened
   * the element type to `BrowserLink` (cdp | ego-cli); the legacy `cdpTargets`
   * key is read one version back and always yields `kind='cdp'` entries.
   */
  links: BrowserLink[]
  /** Id of the single activated entry; '' = nothing activated. */
  activeTargetId: string
  /** P1-B — the entry the HEADED reservation names; '' = derived from the legacy alias. */
  activeTargetIdHeaded: string
  /** P1-B — the entry the HEADLESS reservation names; '' = derived from the legacy alias. */
  activeTargetIdHeadless: string
  /**
   * P1-B — where the activation came from: 'split' when either new slot carries
   * a value (the writer then clears the legacy alias), 'legacy' when both slots
   * were projected from `activeTargetId`.
   */
  activationSource: 'split' | 'legacy'
  cdpMode: CdpMode
  cdpProbeTimeoutMs: number
  /**
   * Whether the ego-cli readiness probe may cold-start the backing browser.
   * Default FALSE: `<cli> nodejs` — the channel the heredoc probe rides —
   * initializes the CLI's agent runtime, whose side effect is launching the
   * backing browser (vendored: createEgoShim → ensureBrowser; native ego lite
   * likewise). With the gate off, the probe skips the heredoc unless `--status`
   * proved the browser already up, so a plugin mount can no longer pop a
   * browser window; the browser then starts on the first real bcdp_* call.
   */
  allowProbeColdStart: boolean
  /**
   * ego-cli degraded watch-panel frame source: when no CDP screencast is
   * available and an ego-cli link owns routing, capture one viewport per 5s
   * through the CLI channel and serve it to the panel. Default true.
   */
  cliFramePollEnabled: boolean
  // ── R4: screenshot material toggles ─────────────────────────────────────
  cursorHud: boolean
  cursorName: string
  // ── M0.9 local launcher (optional; see design-cdp-local-launch.md) ──────
  allowLocalFallback: boolean
  /**
   * **Effective** boolean: `headlessMode === 'auto'` is folded through the
   * platform probe, so launcher/runtime/gateway keep their single-shaped
   * contract. The raw three-state value lives in `headlessMode`.
   */
  localHeadless: boolean
  /**
   * F1 (1.22.0) — the raw three-state value (`auto` | `headless` | `headed`)
   * AFTER legacy-boolean normalization. `localHeadless` above is this value
   * folded to a boolean, so a caller that only cares about the launch shape
   * never has to know about `auto`.
   */
  headlessMode: HeadlessMode
  /**
   * F1 (1.22.0) — `headlessMode === 'auto'` only: promote the managed browser
   * to a visible window the moment a human step is requested
   * (`bcdp_wait_for_human` / `bcdp_space(op:'handoff')`). Default TRUE: the
   * whole point of a human step is that somebody has to see the window.
   */
  autoHeadedOnHuman: boolean
  /**
   * P1-C (T7) — chrome-headless-shell opt-in. A BINARY choice, not a fourth
   * launch shape: only a headless shape consults it (`headlessMode ===
   * 'headless'`, or `auto` that resolved headless), and it then swaps the
   * AUTO-DETECTED backing binary for Chrome's own no-UI kernel. A headed launch
   * ignores it; a user-set `EGO_LINUX_CHROME` / `chromePath` still wins.
   */
  headlessShell: boolean
  /**
   * P1-E (T14) — warm the first locally launchable instance in the background at
   * the first tool unlock (never blocking a call; see src/prewarm.ts for the
   * three mutual-exclusion rules). Default FALSE (opt-in); only an explicit
   * truthy value turns it on, so an absent config never warms at unlock.
   */
  prewarmFirst: boolean
  /**
   * P1-F (T17) — darwin diagnostic: launch Chrome with `--use-mock-keychain` (its
   * test keychain instead of the login keychain). Default FALSE; ORed with the
   * `EGO_LINUX_USE_MOCK_KEYCHAIN` environment variable.
   */
  mockKeychain: boolean
  /** When the managed local browser may start (orthogonal to `localHeadless`). */
  localLaunchPolicy: LocalLaunchPolicy
  localUserDataDir: string
  /** Lightpanda backend — extra `lightpanda serve` args (managed flags filtered by the launcher). */
  lightpandaArgs: string
  /** Obscura backend — extra `obscura serve` args (managed flags filtered by the launcher). */
  obscuraArgs: string
  /**
   * Obscura backend — font dirs for the managed serve ('auto' = platform system dirs,
   * 'off'/'', or an explicit dir). Fixes CJK tofu in screenshots; see src/fonts.ts.
   */
  obscuraFontDir: string
  /** Moli backend — extra `moli serve` args (managed flags filtered by the launcher). */
  moliArgs: string
  /**
   * Moli backend — layout for the managed serve. `mock` keeps zero-layout mode
   * (pixel tools degrade by capability projection); `lazy` / `realtime` enable
   * screenshot, screencast and coordinate input.
   */
  moliLayout: MoliLayout
  // ── 阶段 10: JEV/Laya judge (see design-jev-pipeline.md) ────────────────
  //
  // These are first-class config, not "integration prerequisites in a footnote".
  // The reason is concrete: laya-api's `/v1/systemone` has NO anonymous branch
  // (v1.py:172 → v1.py:27), so a missing key is not a degraded mode — it is a
  // guaranteed 401. Making the key explicit is what lets the chain SKIP that
  // hop instead of spending a round trip to learn nothing.
  //
  // `jev*` and `laya*` are deliberately separate rather than one `judgeUrl`:
  // they are two independently-reachable services and a user may have either,
  // both, or neither.
  /** JEV judge base URL, no path. Empty = the jev hop does not exist. */
  jevUrl: string
  jevKey: string
  jevModel: string
  /** Laya judge base URL. Defaults to the sidecar's own port, NOT JevLoop's 7789. */
  layaUrl: string
  layaKey: string
  layaModel: string
  /**
   * Comma-separated hop order. Defaults to `laya,rule` — JEV cannot currently be
   * registered, so naming it first would mean every run reporting a skipped hop
   * for a service nobody can sign up for. Unknown names are dropped and
   * `refuse` is always last, so a hand-typed value cannot remove the terminal
   * hop.
   */
  judgePrefer: string
  /** Candidate ceiling per judgement round. Bound to the threshold bucket. */
  jevChunkSize: number
  /** Frame byte budget. 0 = unbounded (the measured default; see A.9). */
  jevMaxImageBytes: number
  /** History steps delivered to the judge. */
  jevHistoryLimit: number
  /** Embed the base64 image in the archived Laya bundle. Off: bundles stay small. */
  jevArchiveImage: boolean
  /**
   * Ask a judge after every action whether the step advanced
   * (inprogress / done / fail). Off = the loop only notices failure indirectly.
   */
  jevEvaluate: boolean
  /** Judgement rounds allowed in one loop run before `exhausted`. */
  jevStepBudget: number
  /** Wall-clock ceiling for one loop run, in ms. */
  jevWallMs: number
}

/**
 * The faithful record of the one element an action touched.
 *
 * This is the "package struct full record": the element's outer HTML including
 * inner content and class, normalized so inspector-chrome is pruned but LOCATING
 * features (class, id, role, …) are preserved. It is attached to a successful
 * `click`/`fill` outcome, surfaced in HISTORY (compact) and ESCALATION (full),
 * and in the final loop result — never expanded onto every candidate in a frame.
 */
export interface ActedOn {
  /** Lowercased tag, e.g. "span". */
  tagName: string
  /** Page classes only — inspector-chrome tokens pruned by the normalizer. */
  className: string
  /** The element's own text, truncated to a byte budget. */
  text: string
  /** The full normalized outer HTML — the faithful record. Class preserved. */
  outerHTML: string
  backendNodeId: number
  /** True when text/outerHTML were truncated to fit the budget. */
  truncated: boolean
}

/** Raw composition-layer config (may contain legacy / extra keys). */
export interface RawConfig extends Omit<Partial<ResolvedConfig>, 'localHeadless'> {
  /**
   * 1.22.0 widened this from `boolean` to the three-state union; the legacy
   * boolean shapes stay readable one line back (`true` → headless,
   * `false` → headed). `headlessMode` (the resolved field) is never read from
   * the raw source — resolveConfig derives it, which is why the Omit above
   * keeps this key's shape from conflicting with `ResolvedConfig.localHeadless`.
   */
  localHeadless?: HeadlessMode | boolean | string
  /** R1 key, superseded by `links` in R7 (read one version back). */
  cdpTargets?: unknown
  castFpsCap?: number
  screencastQuality?: number
  screencastMaxWidth?: number
  backstopIntervalMs?: number
  [key: string]: unknown
}
