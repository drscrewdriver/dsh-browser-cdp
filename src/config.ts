import z from '@deepseek-ai/schemastery'
import type { Volatile } from '@deepseek-ai/cosmokit'
import type { HeadlessMode, JudgeSettings, LinkBase, RawConfig, ResolvedConfig } from './types.ts'
import { findLink, sanitizeLinks } from './cdp-targets.ts'
import { formsOfLink } from './cdp/window-form.ts'

// ── 跨代际 volatile 能力守卫（0.1.0-rc.2 → 0.2.x）────────────────────────
// Config schema 用 `.volatile()` 把字段投影进 0.1.7+ 声明式设置页。`.volatile()`
// 是 schemastery >=3.18.4 才有的 Schema.prototype 方法（本包 dependencies 已钉
// ^3.18.4 自带）；但宿主作用域可能把 `@deepseek-ai/schemastery` 解析到 <3.18.4
// 旧版（§3.7 红线：`z.string(...).volatile is not a function` 装载期崩）。
// schemastery 是单 Schema.prototype，所有链式方法（description/min/max/union/
// array…）共用同一原型，故只需一处能力探测：原型缺 volatile 时补一个 no-op
// （返回 this，即跳过 meta.volatile 标记）——老宿主（Gen-1/Gen-2）本就不做
// volatile 投影，跳过标记正是其期望语义；Gen-3 上方法已存在，守卫自动空转，
// 行为零改变。不读宿主版本号，纯能力探测。
;(() => {
  try {
    const proto = Object.getPrototypeOf(z.boolean()) as { volatile?: unknown } | null
    if (proto && typeof proto.volatile !== 'function') {
      (proto as { volatile: () => unknown }).volatile = function (this: unknown) {
        return this
      }
    }
  } catch {
    // 形状异常（极老/裁剪的 schemastery）：留原样，装载失败交由三代表
    // installSettingsAuto 路径暴露，绝不在模块顶层抛出阻断 import。
  }
})()

// ── 0.1.7 declarative settings ──────────────────────────────────────────────
// DSH 0.1.7 removed the imperative settings registration (`ctx.settings`
// section APIs). The Config schema itself IS the settings form now: only the
// fields marked `.volatile()` are projected into the auto-generated settings
// page (composition-only fields stay editable via the profile patch), and a
// volatile-only change is delivered to the running plugin as a live ref
// update plus one `loader/volatile-update` event instead of a remount.
//
// Volatile set below == exactly the fields the former client settings card
// exposed for editing. Hard red lines (schemastery 3.18.4+): `.volatile()`
// only on a fixed object path — never inside a union/lazy/transform branch or
// an enclosing volatile value; the whole `links` array is wrapped, not its
// rows. On schemastery < 3.18.4 the top guard degrades `.volatile()` to a
// no-op, so this same build now serves DSH 0.1.0-rc.2+ (Gen-1/2 走
// installSettingsAuto 的命令式注册, volatile 标记被忽略)。

const backend = z.union(['auto', 'cdp', 'ffmpeg'])
const profile = z.union(['low', 'balanced', 'high'])
const cdpMode = z.union(['auto', 'local', 'remote'])
const toolInjection = z.union(['lazy', 'always'])
// 仅激活 = capture/render only the browser-active tab; 全模式 = every tab in the
// space (one image each, active one outlined). CLI routes only.
const tabTracking = z.union(['active', 'all'])

// A/C — the single named default space. Aligning the code constant with the
// docs ("ALWAYS use the single 'default' space") closes the old `default` (docs)
// ↔ `dsh-agent` (constant) split that made a user who followed the docs open an
// empty second slot.
export const DEFAULT_SPACE = 'default'
// C — the config-level sentinel that turns on per-session derivation. Kept in
// config.ts (next to resolveConfig, which preserves it verbatim) so both the
// fold and the tracker read one definition.
export const AUTO_SPACE_SENTINEL = ':auto'
const encoder = z.union([
  'auto', 'software', 'h264_mf', 'h264_nvenc', 'h264_qsv', 'h264_amf',
  'h264_videotoolbox', 'h264_vaapi',
])

// Defaults live in resolveConfig so a persisted legacy value is not hidden by
// a schema default before the one-release migration runs.
export const Config = z.object({
  isolateSpaces: z.boolean().description('Space isolation: false = persistent profile (keep logins across restarts); true = isolated sandbox.').volatile(),
  dialogSystemInput: z.boolean().default(false).description('Explicit opt-in L1: allow bcdp_space op=dialog to use WPM wpm_mouse for patternless native dialog buttons, with full sidecar gates and audit. Default false (L2/message-door only).').volatile(),
  // A — defaultSpace was read by index.ts but missing from the schema, so it
  // could only be set through a raw profile patch with no GUI form entry.
  // Now promoted to a `.volatile()` scalar: the settings page projects it,
  // a value change is delivered through the bridge as a live-ref update (no
  // remount — the mount reads `cfg.configuredDefaultSpace` as a getter).
  //
  // v1.6.0 — SESSION ISOLATION IS THE DEFAULT. `resolveConfig` now folds an
  // empty/absent value to the `:auto` sentinel, which derives a per-session
  // task space `dsh-agent-<sid8>`: a call that omits `space` can no longer
  // land in another session's browsing context. The sentinel is honoured in
  // BOTH modes on purpose — space NAMING is orthogonal to `isolateSpaces`,
  // which only decides whether the browser PROFILE is persisted on disk or is
  // an in-memory sandbox. A caller that wants the old shared slot sets this to
  // a named value (e.g. `default`) or passes `space: 'default'` explicitly.
  defaultSpace: z.string().description('Task space used when an bcdp_* call omits `space`. Default `:auto` = derive a per-session space `dsh-agent-<sessionId8>`, so concurrent sessions never share or hijack each other\'s browsing context. Set a fixed name (e.g. `default`) to reuse ONE shared slot across sessions — pass `space: "default"` on a single call for the same effect. Note this only names spaces; whether the browser profile itself persists is controlled by isolateSpaces.').volatile(),
  idleTimeoutMin: z.number().min(0).max(1440).step(1).description('Auto-stop the backing browser after N minutes without an bcdp_* call (0 = off). Relaunches on demand at the next call.').volatile(),
  chromePath: z.string().description('Path to Chrome/Chromium. Empty = auto-detect.').volatile(),
  captureBackend: backend.description('Capture backend: auto, cdp, or ffmpeg.').volatile(),
  // #15 — session-scoped observation. ON (default): each sidebar panel follows
  // the tab ITS session last drove (ego's operation layer already isolates
  // sessions, so this reads an existing fact). OFF: the pre-1.14 global
  // foreground behavior — one kill switch if the routing ever misbehaves.
  multiSessionWatch: z.boolean().description('Watch panel follows the tab the CURRENT session last drove (recommended; concurrent sessions each see their own page). Turn off to restore the pre-1.14 behavior where every panel follows the browser foreground tab.').volatile(),
  streamProfile: profile.description('Capture quality profile.').volatile(),
  cdpFps: z.number().min(5).max(30).step(1).description('CDP preview FPS.').volatile(),
  cdpQuality: z.number().min(1).max(100).step(1).description('CDP JPEG quality.').volatile(),
  cdpMaxWidth: z.number().min(320).max(1920).step(40).description('CDP frame max width.').volatile(),
  cdpBackstopIntervalMs: z.number().min(1000).max(10000).step(100).description('CDP stalled-stream recovery interval (ms): restarts the screencast by default; only used as the screenshot cadence when cdpBackstopScreenshot is on.').volatile(),
  cdpBackstopScreenshot: z.boolean().default(false).description('CDP stalled-stream recovery: false (default) restarts the stalled screencast, no screenshot; true = legacy periodic Page.captureScreenshot backstop, which makes the observed page flash on some Chromium/GPU builds (issue #59).').volatile(),
  // 观察窗跟踪模式（仅 ego-cli / Tabbit 这类 3s 轮询路线生效；CDP screencast 本身
  // 就按激活 target 推帧）。`active` = 只抓激活 tab；`all` = space 内每个 tab 各
  // 一张图（上限 6），面板用绿框标出激活那个。
  tabTracking: tabTracking.description('Watch-panel tab tracking: active = capture only the browser-active tab; all = capture every tab in the space (each gets its own picture, the active one is outlined green). CLI/Tabbit routes only.').volatile(),
  // Fixed CSS viewport (issue: HiDPI hosts shrink the CSS viewport, so sites
  // serve their collapsed mobile layout). Applied via CDP emulation on every
  // call because a one-shot heredoc process cannot keep the override alive.
  viewportWidth: z.number().min(0).max(3840).step(10).description('Fixed CSS viewport width for agent pages (e.g. 1440). 0 = use the browser window size.').volatile(),
  viewportHeight: z.number().min(0).max(2160).step(10).description('Fixed CSS viewport height for agent pages (e.g. 900). 0 = use the browser window size.').volatile(),
  deviceScaleFactor: z.number().min(0).max(4).step(0.25).description('Device pixel ratio for the fixed viewport. 0 = the browser default.').volatile(),
  ffmpegFps: z.number().min(5).max(30).step(1).description('FFmpeg video FPS.').volatile(),
  ffmpegMaxWidth: z.number().min(320).max(1920).step(40).description('FFmpeg video max width.').volatile(),
  ffmpegBitrateKbps: z.number().min(500).max(20000).step(250).description('FFmpeg target video bitrate in kbps.').volatile(),
  ffmpegEncoder: encoder.description('FFmpeg H.264 encoder.').volatile(),
  ffmpegPath: z.string().description('Custom FFmpeg path. Empty = detect PATH or managed install.').volatile(),
  githubMirror: z.string().description('HTTPS base replacing https://github.com for managed downloads.').volatile(),
  // User-defined extra CLI args. Shell-like tokenize; mutually-exclusive
  // control flags are stripped (see EGO_CLI_BLOCKED / CHROME_BLOCKED below).
  runtimeArgs: z.string().description('Extra args appended to the vendored runtime argv. Takes effect on the next bcdp_* call.').volatile(),
  chromeArgs: z.string().description('Extra args appended to the Chrome launch argv. Takes effect on the next browser cold start (the browser is a singleton).').volatile(),
  // 浏览器代理（egress Phase 4 / task_4.1）：桥接为 EGO_LINUX_PROXY，由 vendored
  // runtime 的 launch() 展开成 `--proxy-server` + loopback/私网 bypass 串。
  // 空 = 直连。只影响**托管浏览器进程**，不影响 CLI 自身的 fetch / CDP 流量
  // （那是另一条链，见 union-search 的 `httpsProxy`）。
  browserProxy: z.string().description('HTTP proxy for the managed browser as host:port or http://host:port. Bridged to EGO_LINUX_PROXY (also installs a loopback/private-range bypass list). Empty = direct. Takes effect on the next browser cold start.').volatile(),
  // 代理组（cookie-proxy Phase 3 / task_3.3）：多候选 + 逐个探测选优。与
  // browserProxy 是两层——本组选出的地址最终写进 browserProxy 单值，再交给
  // egress 既有的 `record.proxy` 比对复用，**不新增槽逻辑**。
  proxyGroup: z.array(z.string()).default([]).description('Ordered proxy candidates as host:port or http://host:port. Probed in order; the first one that can reach the endpoint the engine needs wins. Empty = direct.').volatile(),
  proxyMode: z.union(['auto', 'proxy', 'direct']).default('auto').description('auto = use proxyGroup when a candidate works, else degrade to direct with a warning; proxy = require a candidate (fail loudly when none works); direct = never use a proxy.').volatile(),
  proxyProbeTimeoutMs: z.number().default(3000).description('Per-endpoint probe timeout in ms (two endpoints are probed per candidate).').volatile(),
  // ── R1/R7: connection sequence + activation ─────────────────────────────
  // `links` is the ordered sequence (priority order); `activeTargetId` singles
  // out one of them. Probe fields ride along so the panel can paint a
  // reachability badge right after startup, before any probe round-trip.
  //
  // R7 widened the element type: `kind:'cdp'` (an endpoint) or `kind:'ego-cli'`
  // (the local CLI drives its own browser; at most one per machine). The schema
  // stays PERMISSIVE on purpose — a pre-R7 row has no `kind` at all and must
  // still validate, because `coerceLink()` is the real gate (it defaults a
  // missing kind to `cdp` and drops anything unusable).
  // The WHOLE array is marked volatile (the only supported array form — row
  // level refs are rejected by schemastery).
  links: z.array(z.union([
    z.object({
      kind: z.string(),
      id: z.string(),
      label: z.string(),
      windows: z.array(z.string()).default([]).description('Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind.'),
      endpoint: z.string(),
      enabled: z.boolean(),
      note: z.string(),
      probeStatus: z.union(['unknown', 'ok', 'error']),
      probeLatencyMs: z.number(),
      probeError: z.string(),
      probeCode: z.string(),
      probeAt: z.number(),
      probeEngine: z.union(['chrome', 'lightpanda', 'tabbit', 'obscura', 'moli', 'unknown']),
    }),
    z.object({
      kind: z.string(),
      id: z.string(),
      label: z.string(),
      windows: z.array(z.string()).default([]).description('Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind.'),
      cliPath: z.string(),
      useSdkPath: z.boolean().description('Deprecated: ALWAYS treated as true since v1.7.1-rc.5 — the native ego CLI has no taskSpaces facade, so without the bundled harness every call fails. Kept in the row shape so old profiles still validate; a stored false is healed on read.'),
      enabled: z.boolean(),
      note: z.string(),
      probeStatus: z.union(['unknown', 'ok', 'error']),
      probeLatencyMs: z.number(),
      probeError: z.string(),
      probeCode: z.string(),
      probeAt: z.number(),
      probeEngine: z.union(['chrome', 'lightpanda', 'tabbit', 'obscura', 'moli', 'unknown']),
    }),
    z.object({
      kind: z.string(),
      id: z.string(),
      label: z.string(),
      windows: z.array(z.string()).default([]).description('Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind.'),
      servePath: z.string(),
      enabled: z.boolean(),
      note: z.string(),
      probeStatus: z.union(['unknown', 'ok', 'error']),
      probeLatencyMs: z.number(),
      probeError: z.string(),
      probeCode: z.string(),
      probeAt: z.number(),
      probeEngine: z.union(['chrome', 'lightpanda', 'tabbit', 'obscura', 'moli', 'unknown']),
    }),
    // Obscura backend — a managed serve with its own profile + stealth knobs, so
    // it gets its own row shape rather than reusing the Lightpanda one.
    z.object({
      kind: z.string(),
      id: z.string(),
      label: z.string(),
      servePath: z.string(),
      storageDir: z.string(),
      windows: z.array(z.string()).default([]).description('Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind.'),
      stealth: z.boolean(),
      enabled: z.boolean(),
      note: z.string(),
      probeStatus: z.union(['unknown', 'ok', 'error']),
      probeLatencyMs: z.number(),
      probeError: z.string(),
      probeCode: z.string(),
      probeAt: z.number(),
      probeEngine: z.union(['chrome', 'lightpanda', 'tabbit', 'obscura', 'moli', 'unknown']),
    }),
    // Moli backend — managed `moli serve`; layout is part of the row because the
    // capability projection (screenshot/screencast/coordinate input) depends on
    // it, and a per-row UX keeps "this channel cannot do pixels" visible.
    z.object({
      kind: z.string(),
      id: z.string(),
      label: z.string(),
      servePath: z.string(),
      storageDir: z.string(),
      windows: z.array(z.string()).default([]).description('Explicit window forms this row may serve (headed | headless | headless-shell). Empty = derive from kind.'),
      layout: z.union(['mock', 'lazy', 'realtime']),
      enabled: z.boolean(),
      note: z.string(),
      probeStatus: z.union(['unknown', 'ok', 'error']),
      probeLatencyMs: z.number(),
      probeError: z.string(),
      probeCode: z.string(),
      probeAt: z.number(),
      probeEngine: z.union(['chrome', 'lightpanda', 'tabbit', 'obscura', 'moli', 'unknown']),
    }),
  ])).description('Ordered connection sequence: CDP endpoints and (at most one) local ego CLI link. The ACTIVATED entry receives every bcdp_* call; if the activation points at a disabled or removed entry, the FIRST enabled link in this order takes over (logged and shown by bcdp_doctor). Order IS the priority order.').volatile(),
  activeTargetId: z.string().description('Id of the activated entry in links. Empty = nothing activated (no silent adoption). A disabled/removed entry here falls back to the first enabled link in order.').volatile(),
  // P1-B (T4): the split reservation slots. Both empty = derive from the legacy
  // `activeTargetId` alias; written alone they keep the other side derived.
  activeTargetIdHeaded: z.string().description('Id of the entry the HEADED reservation names. Empty = derived from the legacy activeTargetId alias. Shown by bcdp_doctor as activation: split|legacy.').volatile(),
  activeTargetIdHeadless: z.string().description('Id of the entry the HEADLESS reservation names. Empty = derived from the legacy activeTargetId alias. Shown by bcdp_doctor as activation: split|legacy.').volatile(),
  cdpMode: cdpMode.description('auto = use the activated target and never start a local browser silently; remote = only ever connect to the activated target; local = always use local browser control.').volatile(),
  cdpProbeTimeoutMs: z.number().min(200).max(30000).step(100).description('Timeout for one CDP endpoint probe (http endpoints answer /json/version).'),
  // ── R4: screenshot material ─────────────────────────────────────────────
  cursorHud: z.boolean().description('Draw the agent cursor HUD into screenshots.'),
  cursorName: z.string().description('Name label shown in the cursor HUD.'),
  // ── M0.9 local launcher knobs (declared now, launcher lands in T2.11+) ──
  allowLocalFallback: z.boolean().description('auto mode may fall back to launching a local browser when the activated target is unreachable. Off by default: the fallback must be explicit.').volatile(),
  legacyEgoToolNames: z.boolean().description('ALSO register the tools under their old ego_* names for scripts written before the bcdp_* rename. Off by default; mutually exclusive with installing the upstream ego-browser plugin (same tool names).'),
  // ── 工具分级注入（src/toolTiers.ts）─────────────────────────────────
  // 34 个 bcdp_* 工具每个会话每一轮都要付 schema 成本，而多数会话不碰
  // 浏览器。每个字段都带 `.default()`：volatile 字段的表单描述符直接把 schema
  // 默认值画出来，不写默认就会出现「面板显示 A、运行时用 B」。本插件其余
  // 字段靠 resolveConfig 兑底是因为它们有迁移史；这几个新字段没这份包被。
  toolInjection: toolInjection.default('lazy').description('lazy = keep only bcdp_help resident (it is the unlock entry: the rest are injected after the first bcdp_* activity, and the idle reaper seals them back); always = register every allowed tool at mount (the historical behaviour).').volatile(),
  // 一级一个开关，ON = 开放注册，OFF = 封印（从模型工具列表移除）。core 级不给
  // 开关：封掉它 lazy 模式就没有解锁入口了。
  toolBrowse: z.boolean().default(true).description('Basic browsing tiers — act + observe + wait (19 tools: space / navigate / click / fill / key / hover / scroll / select / check / drag / tab / help / doctor / screenshot / page_info / read_element / js / snapshot / wait). Internally released in three waves. Off = sealed: removed from the model tool list.').volatile(),
  toolExtended: z.boolean().default(true).description('Extended tiers — power + session (8 tools: raw CDP / http / upload / download / dialog / captcha / auth_flush / login_import). Off = sealed even after browser activity.').volatile(),
  toolEscape: z.boolean().default(true).description('Escape-hatch tier (1 tool: script — run an arbitrary heredoc with page/browser/taskSpaces/fetch/cdp preloaded; verbatim:true reproduces the old bare-heredoc cli behaviour). Sealed until browser activity like every other non-core tier: call bcdp_help first, then it appears. Off = sealed.').volatile(),
  toolJudge: z.boolean().default(true).description('Judgement tier (5 bcdp_jev_* tools). On still requires a JEV or Laya key: without one they can only answer "not configured", so they stay sealed anyway.').volatile(),
  subagentAllow: z.array(z.string()).default([]).description('Tools (or the surface name `browser`) a SUBAGENT may see. Empty (default) = no bcdp_* tool is injected for subagents — not even the bcdp_help entry, because the entry is the switch that drags all 37 tools back into the context.').volatile(),
  sessionScopedPulse: z.boolean().default(true).description('DEPRECATED / always on: lazy unlock is per-session by construction now (the visibility decision runs per agent step). Kept only so old YAML still parses; the only place it still matters is a host without `when` support, where isolation degrades to instance level (doctor shows mode=legacy).').volatile(),
  // Issue #22 M-B + 1.22.0 F1: three-state switch. `auto` follows the platform
  // probe below (linux without a desktop → headless, win32/darwin → headed) and
  // may still be promoted to a visible window on a human step
  // (`autoHeadedOnHuman`). `headless`/`headed` pin the shape.
  //
  // Legacy boolean YAML stays readable: normalizeHeadlessMode() maps
  // `true` → headless and `false` → headed before anything else looks at it.
  // The schema default must resolve to the SAME predicate as `resolveConfig`'s
  // fallback (below), otherwise the settings panel paints one value while the
  // launcher uses another — the exact drift this file's L539-541 comment warns
  // about.
  localHeadless: z
    .union([z.const('auto'), z.const('headless'), z.const('headed'), z.boolean()])
    .default('auto')
    .description(
      'Launch shape of the locally launched browser. auto (default) = follow the platform: headed on Windows/macOS, headless on Linux without DISPLAY/WAYLAND_DISPLAY; on a human step (bcdp_wait_for_human / bcdp_space op=handoff) auto can promote the window when autoHeadedOnHuman is on. headless = always headless. headed = always visible. Windows headless falls back to software rendering, so the watch panel drops to roughly 1 fps while screenshots / read / click stay unaffected; for a fully silent browser prefer an obscura / lightpanda target.',
    )
    .volatile(),
  // P1-C (T7) — form-aware binary choice for the ZERO-window path. `localHeadless`
  // stays a three-state SHAPE (auto/headless/headed); this boolean only says
  // WHICH binary serves a headless shape. Kept separate because a shape cannot
  // describe a binary and because a boolean cannot express 'auto'. Default off =
  // every existing machine keeps desktop Chrome.
  headlessShell: z
    .boolean()
    .default(false)
    .description(
      "Headless form only: prefer chrome-headless-shell (Chrome's own no-UI kernel) over the auto-detected desktop Chrome. Same CDP, same engines, no window — and unlike the desktop binary under --headless=new it renders with the real compositor, so screenshots are not software-rendered. Ignored when the launch shape is headed; a user-set EGO_LINUX_CHROME or chromePath still wins. Install it with `puppeteer browsers install chrome-headless-shell` (Windows also probes the chrome-headless-shell folder under LOCALAPPDATA; every platform probes PATH). Falls back to desktop Chrome when the kernel is absent.",
    )
    .volatile(),
  // P1-E (T14) — 暖实例。默认关（opt-in）：探针/轮询/观察窗与普通调用一律优先
  // attach 或按需懒拉起；显式打开才在首次解锁后台预热当前形态的第一顺位实例。
  prewarmFirst: z
    .boolean()
    .default(false)
    .description(
      'Opt-in and OFF by default: warm the first locally launchable instance in the background at the first tool unlock, so the first page action does not pay the cold start. Never blocks a call. Skipped when localLaunchPolicy=manual, when the current form has no locally launchable channel, or when that instance is already running (ready, no second spawn). Leave off to attach first and start only when a real page call needs the page.',
    )
    .volatile(),
  // P1-F (T17) — darwin diagnostic: launch Chrome with --use-mock-keychain. Default
  // OFF because it weakens the at-rest cookie encryption; the same switch exists as
  // the EGO_LINUX_USE_MOCK_KEYCHAIN env var and either one is enough.
  mockKeychain: z
    .boolean()
    .default(false)
    .description(
      'Diagnostic, darwin only: launch Chrome with --use-mock-keychain so its cookie jar uses the test keychain instead of the login keychain (issue #93, Chrome 156 leaving Default/Cookies empty). Weakens the at-rest encryption strength, so it stays off unless a cookie problem needs reproducing. ORed with the EGO_LINUX_USE_MOCK_KEYCHAIN environment variable: either one turns it on.',
    )
    .volatile(),
  // 1.22.0 F1/R2 — auto only. Default ON: a human step exists because somebody
  // must SEE the window, which a headless instance cannot offer them. The
  // opposite polarity (`undefined` = on) matches guideSection: only an explicit
  // false disables it, so a hand-edited YAML with `'false'` still turns it off.
  autoHeadedOnHuman: z
    .boolean()
    .default(true)
    .description(
      'auto mode only: when a human step is requested (bcdp_wait_for_human or bcdp_space op=handoff), promote the managed browser to a visible window first. On (default) = the window appears exactly when someone has to look at it; off = auto never changes the launch shape on its own. No effect when localHeadless is headless/headed.',
    )
    .volatile(),
  // 启动时机（与 localHeadless 正交，别合并成一个三态下拉）：on-demand 下
  // DSH 启动不再弹受管浏览器窗口，推迟到首个真正碰页面的 bcdp_* 调用。
  // issue #14：`allowProbeColdStart` 只闸住了 ego-cli 探针，local 走的是另一条
  // 路径（refreshAttach 的 local 分支），两条后端此前给了相反的默认值。
  localLaunchPolicy: z
    .union(['eager', 'on-demand', 'manual'])
    .default('on-demand')
    .description(
      'When the managed local browser (cdpMode=local) is allowed to start. on-demand (default) = only on the first call that really touches a page, so DSH starts with no browser window; eager = at plugin mount, which is the pre-1.13 behaviour and pops a window on every start; manual = only via `/bcdp browser start`. Orthogonal to localHeadless: on-demand + headed is a meaningful combination (clean start, window appears on first page action).',
    )
    .volatile(),
  remoteEnabled: z.boolean().description('Master switch for REMOTE attach. Off = the configured target sequence is preserved but inert (nothing probes or connects remotely); flip back on any time. Does not affect cdpMode=local.').volatile(),
  // 探测冷启动闸门：`<cli> nodejs` heredoc 通道的初始化副作用就是把背后的
  // 浏览器冷启动起来（vendored CLI 是 createEgoShim → ensureBrowser，原生 ego
  // lite 亦同）。默认关：挂载/改设置触发的探测不再弹浏览器窗口，就绪改由
  // 只读的 --status 判定，浏览器推迟到首个真实 bcdp_* 调用才起。
  allowProbeColdStart: z.boolean().description('Allow the ego-cli readiness probe to cold-start the backing browser. Off (default): the probe never launches the browser — when --status cannot prove the browser is already up, the heredoc round-trip is skipped and the browser starts on the first real bcdp_* call instead (no browser window at plugin startup). On: the probe verifies the SDK harness up front, which may launch the browser.').volatile(),
  // ego-cli 观察窗降级帧源：无 CDP screencast 时，每 5s 走一次 CLI 截图轮询
  // 供观察窗填充画面区。默认开（本地开销低）；关 = 即使激活行是 ego-cli 也不
  // 轮询，观察窗显示占位提示。热生效，无需重载插件。
  cliFramePollEnabled: z.boolean().default(true).description('Degraded watch-panel frame source for the local ego-cli link: with no CDP screencast available, capture one viewport screenshot every 3s through the CLI channel and serve it to the panel. On (default): the poller runs ONLY while a watch panel is connected and the browser is alive — it never cold-starts an exited browser, and it stops itself after repeated capture failures. Off: the panel keeps its placeholder and no screenshot subprocess is spawned. Hot-applies without reloading the plugin.').volatile(),
  localUserDataDir: z.string().description('Profile dir for the locally launched browser. Empty = managed dir; never point at your daily Chrome profile.').volatile(),
  // ── Lightpanda backend: managed-serve knob (the row carries its own path) ──
  lightpandaArgs: z.string().description('Extra args appended to a managed `lightpanda serve` argv. --host/--port are managed and cannot be overridden.').volatile(),
  obscuraArgs: z.string().description('Extra args appended to a managed `obscura serve` argv. --host/--port/--workers/--ready-file are managed and cannot be overridden.').volatile(),
  obscuraFontDir: z.string().default('auto').description('Font directories for the managed `obscura serve` (its --font-dir, repeatable). auto (default) = the platform system font dirs that exist, which is what stops CJK screenshots from rendering as tofu; off = pass none (pre-1.24.0 behaviour); an absolute path = that directory verbatim. A --font-dir already present in obscuraArgs always wins.').volatile(),
  moliArgs: z.string().description('Extra args appended to a managed `moli serve` argv. --host/--port/--profile-dir/--cookie-jar/--screencast-interval-ms are managed and cannot be overridden.').volatile(),
  moliLayout: z.union(['mock', 'lazy', 'realtime']).default('mock').description('Layout for the managed `moli serve`. mock (default) = deterministic compatibility geometry with zero layout/paint, so screenshot / screencast / coordinate input are reported unsupported; lazy = on-demand layout; realtime = keep layout live. Only lazy/realtime make Moli a pixel-capable engine.').volatile(),
  // Deprecated read-compatible keys. The settings UI only writes canonical keys.
  castFpsCap: z.number().min(0).max(60).step(1),
  screencastQuality: z.number().min(1).max(100).step(1),
  screencastMaxWidth: z.number().min(320).max(1920).step(40),
  backstopIntervalMs: z.number().min(200).max(10000).step(100),
  // ── 阶段 10: JEV/Laya judge (design-jev-pipeline.md) ────────────────────
  //
  // Split into two independent services rather than one `judgeUrl`: a user may
  // have jev, laya, both, or neither, and the chain must be able to skip a hop
  // it cannot use. The key fields are separate for the same reason — laya-api
  // rejects an absent key outright, so "no key" is a SKIP, not a degraded call.
  jevUrl: z.string().description('JEV judge base URL, no path. Leave EMPTY: JEV cannot currently be registered, so the hop would only ever be skipped. Add it (and jev to the hop order) when registration opens.').volatile(),
  jevKey: z.string().description('Bearer key for the JEV judge. Empty = the jev hop is skipped (never sent, so no 401 round trip).').volatile(),
  jevModel: z.string().description('Model name sent in the request body.').volatile(),
  layaUrl: z.string().description('Laya judge base URL. The sidecar serves 8000; 7789 is a different tool and will not answer.').volatile(),
  layaKey: z.string().description('Bearer key for the Laya judge. REQUIRED: laya-api has no anonymous branch, so a keyless call is a guaranteed 401.').volatile(),
  layaModel: z.string().description('Model name sent to the Laya judge.').volatile(),
  judgePrefer: z.string().description('Judgement hop order, comma separated. Defaults to "laya,rule" because JEV cannot currently be registered. Unknown names are dropped; the terminal refusal hop cannot be removed.').volatile(),
  jevChunkSize: z.number().min(1).max(255).step(1).description('Candidate ceiling per judgement round. Bound to the probability threshold bucket, so raising it also tightens the gate.').volatile(),
  jevMaxImageBytes: z.number().min(0).step(1024).description('Frame byte budget. 0 = unbounded, which is the measured default: a full-page JPEG was 137 KiB, so chunking for bytes alone slices static pages for nothing.').volatile(),
  jevHistoryLimit: z.number().min(0).max(20).step(1).description('How many recent steps the judge is shown. Recency beats completeness in a loop.').volatile(),
  jevArchiveImage: z.boolean().description('Embed the base64 screenshot in the archived Laya bundle. Off by default: a bundle that always carries hundreds of KiB is a bundle nobody keeps.').volatile(),
  jevEvaluate: z.boolean().description('After every action, ask the judge whether the step actually advanced: inprogress / done / fail. inprogress continues silently; done is checked against successCriteria; fail hands back to the model for recovery (reload, re-capture, ...). Costs one judgement call per action.').volatile(),
  jevStepBudget: z.number().min(1).max(200).step(1).description('Judgement rounds allowed in one bcdp_jev_run before it stops as exhausted.').volatile(),
  jevWallMs: z.number().min(1000).max(3600000).step(1000).description('Wall-clock ceiling for one bcdp_jev_run, in ms.').volatile(),
})

// ── 0.1.7 volatile live refs ────────────────────────────────────────────────
/**
 * Structural shape of a live volatile config reference (cosmokit
 * `createVolatile`): the loader hands `apply()` one of these for every
 * `.volatile()` Config field, and `.get()` returns the current immutable
 * snapshot. Never cache the ref's value across operations — keep the ref and
 * re-read, or capture a fresh snapshot per operation.
 */
export type VolatileRef<T = unknown> = Volatile<T>

/** True when the value is a live volatile reference rather than plain data. */
export function isVolatileRef(value: unknown): value is VolatileRef {
  return typeof value === 'object' && value !== null && typeof (value as VolatileRef).get === 'function'
}

/**
 * Shallow-copy a raw config entry, replacing every live volatile reference
 * with its current snapshot. 0.1.7 delivers volatile-only changes as ref
 * updates (no plugin remount), so every read path must deref before the
 * plain-value `typeof` gates in `resolveConfig` can see real data.
 */
export function derefVolatileConfig(config: RawConfig): RawConfig {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(config)) {
    out[key] = isVolatileRef(value) ? value.get() : value
  }
  return out as RawConfig
}

// ── user-defined extra CLI args ─────────────────────────────────────────────
/**
 * Flags the user must NOT put in `runtimeArgs`: these runtime subcommands
 * exit before the heredoc runs (--status/--stop/--help/...) or steal the
 * browser window (--open), so appending them would break every bcdp_* tool.
 * `--headless` is managed by EGO_LINUX_HEADLESS; `--sdk-path` is allowed.
 */
export const EGO_CLI_BLOCKED = new Set<string>([
  '--status',
  '--stop',
  '--open',
  '--spaces',
  '--spaces-daemon',
  '--prune-spaces',
  '--import-chrome-profile',
  '--install-desktop-entry',
  '--help',
  '-h',
])

/**
 * Flags the user must NOT put in `chromeArgs`: these are managed by the
 * launcher / EGO_LINUX_PROXY and overriding them would break CDP control,
 * profile isolation, or the proxy bypass list. `--proxy-server` should go
 * through EGO_LINUX_PROXY (which also sets the bypass list).
 */
export const CHROME_BLOCKED = new Set<string>([
  '--user-data-dir',
  '--remote-debugging-port',
  '--remote-allow-origins',
  '--headless',
  '--no-startup-window',
  '--proxy-server',
  '--proxy-bypass-list',
])

/**
 * Shell-like tokenizer for user-supplied arg strings. Handles single/double
 * quotes and backslash escapes; bare whitespace separates tokens. Returns []
 * for empty/whitespace-only input. Used for both `runtimeArgs` and `chromeArgs`
 * (mirrored in runtime/ego-linux/src/chrome.mjs for the Chrome side, since the
 * runtime must not import from src/).
 */
export function tokenizeArgs(input: unknown): string[] {
  if (typeof input !== 'string') return []
  const out: string[] = []
  let cur = ''
  let i = 0
  let quote: string | null = null
  while (i < input.length) {
    const c = input[i]!
    if (quote) {
      if (c === '\\') {
        const next = input[i + 1]
        if (next !== undefined) {
          cur += next
          i += 2
          continue
        }
      } else if (c === quote) {
        quote = null
        i += 1
        continue
      }
      cur += c
      i += 1
      continue
    }
    if (c === '"' || c === "'") {
      quote = c
      i += 1
      continue
    }
    if (c === '\\') {
      const next = input[i + 1]
      if (next !== undefined) {
        cur += next
        i += 2
        continue
      }
      i += 1
      continue
    }
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      if (cur !== '') {
        out.push(cur)
        cur = ''
      }
      i += 1
      continue
    }
    cur += c
    i += 1
  }
  if (cur !== '') out.push(cur)
  return out
}

/**
 * Split a raw arg string into tokens, dropping any token (and, for `--flag
 * value` pairs, its value) that appears in `blocked`. A "blocked" token with a
 * `=` attached (e.g. `--headless=new`) is also dropped. Returns the surviving
 * tokens. Exposed for tests and for the runtime to mirror.
 */
export function filterArgs(raw: string, blocked: Set<string>): string[] {
  const tokens = tokenizeArgs(raw)
  const kept: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!
    const key = tok.includes('=') ? tok.slice(0, tok.indexOf('=')) : tok
    if (blocked.has(key)) {
      // Drop a bare `--flag value` pair when the flag is blocklisted and the
      // next token does not itself look like a flag (i.e. it is the value).
      if (!tok.includes('=') && i + 1 < tokens.length && !tokens[i + 1]!.startsWith('-')) {
        i += 1
      }
      continue
    }
    kept.push(tok)
  }
  return kept
}

const finiteIn = (value: unknown, min: number, max: number): value is number =>  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max

function oneOf<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  return typeof value === 'string' && (values as readonly string[]).includes(value) ? (value as T) : fallback
}

/**
 * A non-string (undefined, null, a number from a hand-edited row) becomes ''.
 *
 * Trimmed as well, because these values come from a settings panel that a user
 * pastes URLs into, and `" http://…"` is a URL that fails to parse while looking
 * perfectly fine in the field.
 */
const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/**
 * Pick out the judge-facing settings.
 *
 * `prefer` is passed through UNFILTERED on purpose, matching how `runtimeArgs`
 * is handled: a saved preference is stored raw and filtered at the call site, so
 * a later change to the legal hop list cannot retroactively mangle what the user
 * typed. The filtering (and the rule that the terminal refusal hop cannot be
 * removed) lives in `src/jev/client.ts`, where it is unit-tested.
 */
export function judgeSettingsOf(config: ResolvedConfig): JudgeSettings {
  return {
    jevUrl: config.jevUrl,
    jevKey: config.jevKey,
    jevModel: config.jevModel,
    layaUrl: config.layaUrl,
    layaKey: config.layaKey,
    layaModel: config.layaModel,
    prefer: config.judgePrefer,
    chunkSize: config.jevChunkSize,
    maxImageBytes: config.jevMaxImageBytes,
    historyLimit: config.jevHistoryLimit,
    archiveImage: config.jevArchiveImage,
    evaluate: config.jevEvaluate,
    stepBudget: config.jevStepBudget,
    wallMs: config.jevWallMs,
  }
}

/**
 * 分级开关的默认极性 = 开放。只有显式的假值才是封印：`undefined`（用户从没碰
 * 过表单）与手改 YAML 写出的 `'false'` / `0` 都得认，否则一个空字段就会把
 * 14 个工具静默封掉。prime-memory 的 `v.toolRoom !== false` 同式，只是这里把
 * 手改形状一并接住。
 */
const tierOpenByDefault = (value: unknown): boolean =>
  !(value === false || value === 'false' || value === 0)

/** 显式假值（同 `tierOpenByDefault` 的档位判据，只是这里只问 false）。 */
const explicitFalse = (value: unknown): boolean =>
  value === false || value === 'false' || value === 0

/**
 * Issue #22 M-B: is a headless launch the only sane default here?
 *
 * A Linux box with neither `DISPLAY` nor `WAYLAND_DISPLAY` has no desktop to
 * draw a window on, so a headed Chromium exits immediately ("Missing X server
 * or $DISPLAY"). Defaulting to headless is the dependency-free fix; the
 * historical virtual-display-server route was rolled back as a Windows
 * cold-start regression (CHANGELOG 1.15.2) and must not come back.
 *
 * ONLY a *missing* default is filled in here: an explicit `localHeadless: false`
 * still wins (resolveConfig calls this only when the field is `undefined`).
 * win32/darwin always have a desktop session in the shapes DSH runs in, so
 * they keep the headed default.
 */
export function defaultLocalHeadless(
  platform: string = process.platform,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (platform !== 'linux') return false
  const hasDisplay = typeof env.DISPLAY === 'string' && env.DISPLAY.trim() !== ''
  const hasWayland = typeof env.WAYLAND_DISPLAY === 'string' && env.WAYLAND_DISPLAY.trim() !== ''
  return !hasDisplay && !hasWayland
}

/**
 * 1.22.0 F1 — normalize the raw `localHeadless` value to the three-state shape.
 *
 * Accepts the legacy boolean (`true` → `'headless'`, `false` → `'headed'`) and
 * the hand-edited YAML string spellings (`'true'`/`'false'`), because the
 * schema's legacy read-compat path and a hand-written profile patch both reach
 * here. Anything unrecognized (including `undefined`) is `'auto'`: the field
 * never had a value, so the platform probe decides — that is exactly the
 * pre-1.22 semantics for a missing field.
 */
export function normalizeHeadlessMode(value: unknown): HeadlessMode {
  if (value === true || value === 'true' || value === 1 || value === '1') return 'headless'
  if (value === false || value === 'false' || value === 0 || value === '0') return 'headed'
  if (value === 'headless' || value === 'headed' || value === 'auto') return value
  return 'auto'
}

/**
 * Fold the three-state switch to the boolean every launch path already speaks.
 * `auto` is the ONLY value that depends on the platform probe; an explicit
 * `headless`/`headed` never does (a user who asked for a window on a display-less
 * Linux box gets Chrome's own "Missing X server" error, which is honest).
 */
export function headlessModeToBoolean(
  mode: HeadlessMode,
  platform: string = process.platform,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (mode === 'headless') return true
  if (mode === 'headed') return false
  return defaultLocalHeadless(platform, env)
}

export function resolveConfig(config: RawConfig = {}): ResolvedConfig {
  // 0.1.7: volatile fields arrive as live refs in the composition entry —
  // deref them once here so the whole resolution below sees plain data.
  config = derefVolatileConfig(config)
  const legacyFps = finiteIn(config.castFpsCap, 0, 60)
    ? (config.castFpsCap === 0 ? 20 : Math.max(5, Math.min(30, config.castFpsCap)))
    : 20
  const selectedProfile = oneOf(config.streamProfile, ['low', 'balanced', 'high'], 'balanced')
  // 1.22.0 F1 — normalize BEFORE the object literal below reads it twice.
  const headlessMode = normalizeHeadlessMode(config.localHeadless)
  const profileDefaults = selectedProfile === 'low'
    ? { fps: 15, width: 960, bitrateKbps: 2000 }
    : selectedProfile === 'high'
      ? { fps: 30, width: 1600, bitrateKbps: 8000 }
      : { fps: 20, width: 1280, bitrateKbps: 4000 }
  // ── P1-B (T4): split activation + legacy alias projection ───────────────
  // The alias `activeTargetId` is still what every pre-1.34 consumer reads, so
  // resolution is bidirectional: legacy → both slots (only the forms its link
  // can actually serve — a headless-only row must not claim the headed slot),
  // and slots → legacy (headed wins) so a writer that clears the alias cannot
  // blank the single-id consumers before T5 threads the pair through
  // resolveEffectiveLink.
  const resolvedLinks = sanitizeLinks(config.links ?? (config as Record<string, unknown>).cdpTargets)
    .links.map(normalizeProbeState)
  const legacyTargetId = typeof config.activeTargetId === 'string' ? config.activeTargetId : ''
  const headedSlot = typeof config.activeTargetIdHeaded === 'string' ? config.activeTargetIdHeaded : ''
  const headlessSlot = typeof config.activeTargetIdHeadless === 'string' ? config.activeTargetIdHeadless : ''
  const legacyLink = legacyTargetId === '' ? null : findLink(resolvedLinks, legacyTargetId)
  const legacyForms = legacyLink === null ? [] : formsOfLink(legacyLink)
  const legacyServesHeadless = legacyForms.includes('headless') || legacyForms.includes('headless-shell')
  const activeTargetIdHeaded = headedSlot !== ''
    ? headedSlot
    : legacyForms.includes('headed') ? legacyTargetId : ''
  const activeTargetIdHeadless = headlessSlot !== ''
    ? headlessSlot
    : legacyServesHeadless ? legacyTargetId : ''
  const activationSource: 'split' | 'legacy' = headedSlot !== '' || headlessSlot !== '' ? 'split' : 'legacy'
  const activeTargetId = legacyTargetId !== ''
    ? legacyTargetId
    : activeTargetIdHeaded !== '' ? activeTargetIdHeaded : activeTargetIdHeadless
  return {
    chromePath: typeof config.chromePath === 'string' ? config.chromePath : '',
    captureBackend: oneOf(config.captureBackend, ['auto', 'cdp', 'ffmpeg'], 'auto'),
    // #15 — default ON; a non-boolean dirt value falls back to the default.
    multiSessionWatch: typeof config.multiSessionWatch === 'boolean' ? config.multiSessionWatch : true,
    streamProfile: selectedProfile,
    cdpFps: finiteIn(config.cdpFps, 5, 30) ? config.cdpFps : legacyFps,
    cdpQuality: finiteIn(config.cdpQuality, 1, 100) ? config.cdpQuality : (finiteIn(config.screencastQuality, 1, 100) ? config.screencastQuality : 55),
    cdpMaxWidth: finiteIn(config.cdpMaxWidth, 320, 1920) ? config.cdpMaxWidth : (finiteIn(config.screencastMaxWidth, 320, 1920) ? config.screencastMaxWidth : 960),
    cdpBackstopIntervalMs: finiteIn(config.cdpBackstopIntervalMs, 1000, 10000) ? config.cdpBackstopIntervalMs : (finiteIn(config.backstopIntervalMs, 200, 10000) ? Math.max(1000, config.backstopIntervalMs) : 3000),
    cdpBackstopScreenshot: config.cdpBackstopScreenshot === true,
    tabTracking: config.tabTracking === 'all' ? 'all' : 'active',
    // 0 = leave the browser's own viewport untouched (previous behavior). Both
    // dimensions must be non-zero before the emulation prelude is emitted.
    viewportWidth: finiteIn(config.viewportWidth, 0, 3840) ? config.viewportWidth : 0,
    viewportHeight: finiteIn(config.viewportHeight, 0, 2160) ? config.viewportHeight : 0,
    deviceScaleFactor: finiteIn(config.deviceScaleFactor, 0, 4) ? config.deviceScaleFactor : 0,
    ffmpegFps: finiteIn(config.ffmpegFps, 5, 30) ? config.ffmpegFps : profileDefaults.fps,
    ffmpegMaxWidth: finiteIn(config.ffmpegMaxWidth, 320, 1920) ? config.ffmpegMaxWidth : profileDefaults.width,
    ffmpegBitrateKbps: finiteIn(config.ffmpegBitrateKbps, 500, 20000) ? config.ffmpegBitrateKbps : profileDefaults.bitrateKbps,
    ffmpegEncoder: oneOf(config.ffmpegEncoder, ['auto', 'software', 'h264_mf', 'h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_videotoolbox', 'h264_vaapi'], 'auto'),
    ffmpegPath: typeof config.ffmpegPath === 'string' ? config.ffmpegPath : '',
    githubMirror: typeof config.githubMirror === 'string' ? config.githubMirror : '',
    // User-defined extra args: stored raw (string), filtered at the call site
    // so a saved value is not silently mutated by a later blocklist change.
    // v0.12.0 rename: egoCliArgs -> runtimeArgs (read the old key one version back).
    runtimeArgs: typeof config.runtimeArgs === 'string'
      ? config.runtimeArgs
      : typeof (config as Record<string, unknown>).egoCliArgs === 'string'
        ? ((config as Record<string, unknown>).egoCliArgs as string)
        : '',
    chromeArgs: typeof config.chromeArgs === 'string' ? config.chromeArgs : '',
    // Trim here, not at the spawn site: a stray space breaks `--proxy-server=…`
    // silently (Chrome treats the whole string as a proxy spec and fails).
    browserProxy: typeof config.browserProxy === 'string' ? config.browserProxy.trim() : '',
    // Same trim discipline as browserProxy: a stray space turns into a proxy spec
    // Chrome cannot parse, and the failure surfaces as a dead browser, not a typo.
    proxyGroup: Array.isArray(config.proxyGroup)
      ? config.proxyGroup.map((raw) => String(raw ?? '').trim()).filter((raw) => raw !== '')
      : [],
    proxyMode: config.proxyMode === 'proxy' || config.proxyMode === 'direct' ? config.proxyMode : 'auto',
    proxyProbeTimeoutMs: typeof config.proxyProbeTimeoutMs === 'number' && Number.isFinite(config.proxyProbeTimeoutMs) && config.proxyProbeTimeoutMs > 0
      ? config.proxyProbeTimeoutMs
      : 3000,
    isolateSpaces: typeof config.isolateSpaces === 'boolean' ? config.isolateSpaces : config.isolateSpaces === 'true' || config.isolateSpaces === '1' || config.isolateSpaces === 1,
    dialogSystemInput: config.dialogSystemInput === true,
    // A + C: `:auto` is kept verbatim here (the tracker is the one that knows
    // the sessionId). v1.6.0 — an empty/absent value folds to `:auto`, i.e.
    // session isolation is the DEFAULT behaviour; a named value (e.g. `default`)
    // is the opt-in to one shared slot. A legacy profile-patch value (any
    // non-empty string) is read unchanged — resolveConfig never overrides a
    // persisted value.
    defaultSpace: typeof config.defaultSpace === 'string' && config.defaultSpace.trim() !== ''
      ? config.defaultSpace.trim()
      : AUTO_SPACE_SENTINEL,
    idleTimeoutMin: finiteIn(config.idleTimeoutMin, 0, 1440) ? config.idleTimeoutMin : 0,
    // Connection sequence (R1/R7): every entry is sanitized (unusable rows
    // dropped, the ego-cli singleton enforced) and probe state normalized so a
    // partially written row cannot leave the panel rendering `undefined`.
    //
    // v0.17.0 rename: cdpTargets -> links. The old key is read one version back
    // and its rows are indistinguishable from `kind:'cdp'` links, which is
    // exactly what coerceLink() defaults them to.
    links: sanitizeLinks(
      config.links ?? (config as Record<string, unknown>).cdpTargets,
    ).links.map(normalizeProbeState),
    activeTargetId,
    // P1-B (T4) — the split reservation slots + where the activation came from.
    activeTargetIdHeaded,
    activeTargetIdHeadless,
    activationSource,
    cdpMode: oneOf(config.cdpMode, ['auto', 'local', 'remote'], 'auto'),
    cdpProbeTimeoutMs: finiteIn(config.cdpProbeTimeoutMs, 200, 30000) ? config.cdpProbeTimeoutMs : 3000,
    cursorHud: config.cursorHud === undefined ? true : Boolean(config.cursorHud),
    cursorName: typeof config.cursorName === 'string' && config.cursorName.trim() !== '' ? config.cursorName : 'DeepSeek',
    allowLocalFallback: config.allowLocalFallback === undefined ? false : Boolean(config.allowLocalFallback),
    legacyEgoToolNames: Boolean(config.legacyEgoToolNames),
    // ── 工具分级注入 ──────────────────────────────────────────────
    // 默认值同时写在这里和 schema `.default()` 上：schema 默认让设置表单与生效
    // 值同源，这里的兑底让手改/缺失/老宿主不写值时也能解出同一个答案。
    // `!== false` 是 prime-memory 的写法（settings.ts 的 toolRoom 同式）：
    // undefined 一律当作「开放」，只有显式 false 才是封印。
    toolInjection: oneOf(config.toolInjection, ['lazy', 'always'], 'lazy'),
    toolBrowse: tierOpenByDefault(config.toolBrowse),
    toolExtended: tierOpenByDefault(config.toolExtended),
    toolEscape: tierOpenByDefault(config.toolEscape),
    toolJudge: tierOpenByDefault(config.toolJudge),
    // 子代理白名单（工具名 / 面名）：去空白、去空项、去重，顺序保持。
    // 空数组 = 子代理零工具（默认，见 src/toolGate.ts 的 gateAllows ②）。
    subagentAllow: Array.isArray(config.subagentAllow)
      ? [...new Set(config.subagentAllow.map((raw) => String(raw ?? '').trim()).filter((raw) => raw !== ''))]
      : [],
    sessionScopedPulse: tierOpenByDefault(config.sessionScopedPulse),
    // Issue #22 M-B / 1.22.0 F1: three-state in, ONE effective boolean out.
    // `auto` (or a missing field) is folded through the same platform predicate
    // the schema default uses; legacy booleans are normalized to a pinned mode
    // first. `headlessMode` keeps the raw decision for the settings card and
    // the runtime switch so neither has to re-derive it from the boolean.
    headlessMode,
    localHeadless: headlessModeToBoolean(headlessMode),
    // P1-C (T7) — raw-read so a hand-edited YAML ('true') agrees with the schema
    // default; only an explicit truthy value opts in.
    headlessShell: (() => {
      const raw = (config as Record<string, unknown>).headlessShell
      return raw === true || raw === 'true' || raw === 1
    })(),
    // P1-E (T14) — same value as the schema .default() (the volatile-default
    // lesson above): absent = off (opt-in); only an explicit truthy value turns it on.
    prewarmFirst:
      config.prewarmFirst === undefined ? false : !explicitFalse(config.prewarmFirst as unknown),
    // P1-F (T17) — default OFF: raw-read so a hand-edited YAML ('true') agrees with
    // the schema default; only an explicit truthy value opts in.
    mockKeychain: (() => {
      const raw = (config as Record<string, unknown>).mockKeychain
      return raw === true || raw === 'true' || raw === 1
    })(),
    // R2 — auto-only human-step promotion. Default-on polarity: only an explicit
    // false / 'false' turns it off.
    autoHeadedOnHuman:
      config.autoHeadedOnHuman === undefined
        ? true
        : !explicitFalse(config.autoHeadedOnHuman as unknown),
    // 与 schema 的 .default() 必须同值：只写一处就会出现「面板显示 A、运行时
    // 用 B」（见本文件上方 volatile 字段默认值的同款教训）。回退到 1.12.2 的
    // 行为只需把这里与 schema 两处都改成 'eager'。
    localLaunchPolicy: oneOf(config.localLaunchPolicy, ['eager', 'on-demand', 'manual'], 'on-demand'),
    localUserDataDir: typeof config.localUserDataDir === 'string' ? config.localUserDataDir : '',
    lightpandaArgs: trimmed(config.lightpandaArgs),
    moliArgs: trimmed(config.moliArgs),
    // Schema `.default('mock')` 与本行必须同值（同上方 volatile 字段的教训）。
    moliLayout: oneOf(config.moliLayout, ['mock', 'lazy', 'realtime'], 'mock'),
    obscuraArgs: trimmed(config.obscuraArgs),
    // Same value as the schema .default(): absent = 'auto' (fonts injected), an
    // explicitly cleared field = '' = off (a deliberate opt-out, not "auto").
    obscuraFontDir: config.obscuraFontDir === undefined ? 'auto' : trimmed(config.obscuraFontDir),
    remoteEnabled: config.remoteEnabled === undefined ? true : Boolean(config.remoteEnabled),
    // 安全闸门，默认禁用：只有显式 true（布尔或字符串形式）才打开。不用宽
    // Boolean() 转换 —— 手改 YAML 写出的 'false' / 0 必须仍然是关，否则一个
    // 疏忽就把「探测可拉起浏览器」打开了（tierOpenByDefault 的反向极性）。
    // RawConfig 把该键收窄成 boolean，字符串形状只来自手改文件，走原始读取。
    allowProbeColdStart:
      (config as Record<string, unknown>).allowProbeColdStart === true ||
      (config as Record<string, unknown>).allowProbeColdStart === 'true',
    // 默认开的 opt-out 闸：只有显式 false / 'false' 才关。缺省 / 其它形状都算开
    // （对齐 remoteEnabled 的默认-on 极性，而非 allowProbeColdStart 的默认-off）。
    cliFramePollEnabled:
      (config as Record<string, unknown>).cliFramePollEnabled !== false &&
      (config as Record<string, unknown>).cliFramePollEnabled !== 'false',
    // ── 阶段 10: JEV/Laya judge ───────────────────────────────────────────
    // `layaUrl` defaults to the sidecar's real port. JevLoop ships 7789 here,
    // which is a DIFFERENT tool's port — copying that default produces a
    // connection error that reads like "laya is down".
    jevUrl: trimmed(config.jevUrl),
    jevKey: trimmed(config.jevKey),
    jevModel: trimmed(config.jevModel) === '' ? 'jev' : trimmed(config.jevModel),
    layaUrl: trimmed(config.layaUrl) === '' ? 'http://127.0.0.1:8000' : trimmed(config.layaUrl),
    layaKey: trimmed(config.layaKey),
    layaModel: trimmed(config.layaModel) === '' ? 'laya' : trimmed(config.layaModel),
    // LAYA FIRST, and jev not named at all.
    //
    // JEV cannot be registered at the moment, so making it the first hop means
    // every run spends a skipped hop's worth of reasoning on a service nobody
    // can sign up for. `laya,rule` is the chain that actually works today;
    // re-adding `jev` to this string is the whole opt-in once it is available.
    judgePrefer: trimmed(config.judgePrefer) === '' ? 'laya,rule' : trimmed(config.judgePrefer),
    jevChunkSize: finiteIn(config.jevChunkSize, 1, 255) ? config.jevChunkSize : 20,
    // 0 = unbounded is the DEFAULT, not a fallback: A.9 measured 136.9 KiB for a
    // real full page against any sane budget, so a byte budget that nobody asked
    // for would slice static pages for nothing.
    jevMaxImageBytes: finiteIn(config.jevMaxImageBytes, 0, 512 * 1024 * 1024) ? config.jevMaxImageBytes : 0,
    jevHistoryLimit: finiteIn(config.jevHistoryLimit, 0, 20) ? config.jevHistoryLimit : 5,
    jevArchiveImage: config.jevArchiveImage === undefined ? false : Boolean(config.jevArchiveImage),
    // ON by default, and the cost is stated rather than hidden: one extra
    // judgement call per action. Without it the loop can only notice failure
    // indirectly (an action error, or a run of unclear answers), which misses
    // the most common case of all — the action succeeded and changed nothing.
    jevEvaluate: config.jevEvaluate === undefined ? true : Boolean(config.jevEvaluate),
    jevStepBudget: finiteIn(config.jevStepBudget, 1, 200) ? config.jevStepBudget : 20,
    jevWallMs: finiteIn(config.jevWallMs, 1000, 3600000) ? config.jevWallMs : 120_000,
  }
}

/**
 * Fill the per-link probe fields so downstream code (panel badge, doctor
 * output) can read them without a null-check ladder. Generic over the link
 * union so the discriminating `kind` (and every kind-specific field) survives.
 */
export function normalizeProbeState<T extends LinkBase>(link: T): T {
  return {
    ...link,
    probeStatus: link.probeStatus === 'ok' || link.probeStatus === 'error' ? link.probeStatus : 'unknown',
    probeLatencyMs: typeof link.probeLatencyMs === 'number' && Number.isFinite(link.probeLatencyMs) ? link.probeLatencyMs : 0,
    probeError: typeof link.probeError === 'string' ? link.probeError : '',
    probeCode: typeof link.probeCode === 'string' ? link.probeCode : '',
    probeAt: typeof link.probeAt === 'number' && Number.isFinite(link.probeAt) ? link.probeAt : 0,
    // Lightpanda backend: rows written before recognition carry no engine —
    // converge to 'unknown' (= full capabilities) instead of null-check ladders.
    probeEngine:
      link.probeEngine === 'chrome' || link.probeEngine === 'lightpanda' || link.probeEngine === 'tabbit' || link.probeEngine === 'obscura' || link.probeEngine === 'moli'
        ? link.probeEngine
        : 'unknown',
  }
}
