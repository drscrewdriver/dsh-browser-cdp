/**
 * ego-browser — DSH integration plugin for the ego browser
 * (MIT; provenance and third-party notices in THIRD_PARTY_NOTICES.md).
 *
 * ego is a Chromium browser built for AI agents: agents work in isolated
 * "task spaces" that inherit your real login state without stealing your tabs.
 * The official connection layer is the `ego-browser` CLI: `ego-browser nodejs`
 * reads a JS heredoc on stdin and runs it in a Node runtime with page-driving
 * facades preloaded (page/browser/taskSpaces/site/fetch, raw cdp).
 *
 * This plugin turns that CLI into structured HARNESS tools. Every action tool
 * builds a small script from its arguments, pipes it to `ego-browser nodejs`
 * through ctx.subprocess, and parses the result payload. Scripts target the
 * shared harness facade surface (preloaded by the ego-browser runtime itself):
 * taskSpaces.useOrCreate / .complete, browser.openOrReuseTab, page.info(),
 * page.snapshot(), page.evaluate(), page.waitForTimeout(), page.screenshot(),
 * page.locator(...).click()/.fill(), page.mouse.click(x, y), and the raw cdp().
 * Output is reported through console.log with a sentinel payload.
 *
 * Runtime requirements:
 *   - the `ego-browser` command on PATH (ego lite app, or the
 *     `ego-browser-v2` npm package; Node >= 22), and
 *   - a reachable ego browser (the app is macOS-only today; Linux is on
 *     the ego roadmap).
 *
 * == 文件内部结构（改动前先看 docs/ARCH.md—=
 *   顶部常量     : SENTINEL / HUMAN_CHECK_PROBE / 默认— *   withEgoLock  : 全插件互斥锁（工具串行，防争浏览器）
 *   chrome/env   : Chrome 探测 / 环境自适应
 *   runEgoScript : 脚本执行引擎 + 哨兵解析 + 冷启动重— *   defineEgoTool: t() 工具封装基座（自动加—+ 重试— *   registerActionTools   : 大部— bcdp_* 工具（用 t() 逐个注册— *   registerHelpAndDoctor : bcdp_help/doctor/script/captcha
 *   EGO_HELP_INDEX / HUMAN_CHECK_PROBE : 工具索引文案 / 人机验证探针
 * 加工具：— registerActionTools — reg(t({...}))，并同步 EGO_HELP_INDEX，跑 npm run build— */
import { defineTool } from '@deepseek-ai/dsh-tools'
import { existsSync, readdirSync, readFileSync, appendFileSync, mkdirSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { workspaceMainDirectory, type WorkspaceRegistryLike } from './workspace-picks.ts'
import { chromeCandidatesFor } from './cdp/launcher.ts'
import { headlessShellCandidates } from './cdp/launcher.ts'
import { importLoginCookies, resolveEgoStateDir } from './login-import.ts'
import { TOOL_ACTION_LABELS, initCastServer, markEgoToolCall, getLastEgoActivity, onEgoActivity, setAttachEndpoint, recycleWorker, getCliPollStatus, getAttachEndpoint, broadcastCliFrames, broadcastCliSpaces, getCliTrackAll, pushFocus, panelWatcherCount, getWatchCounters, onPanelWatcherChange } from './cast-server.ts'
import { CliFramePoller, buildFrameScript, FRAME_SENTINEL, cliFramePollActive } from './cast/cli-frame-poller.ts'
import { probeCliBrowserRunning } from './cdp/cli-browser-liveness.ts'
import { humanizeEnabled, humanizePath, humanizedDragScript } from './cast/trajectory.ts'
import { BROWSER_FETCH_SERVICE_NAME, createBrowserFetchService } from './browser-fetch.ts'
import { QUICK_SEARCH_SERVICE_NAME, createQuickSearchService } from './quick-search-service.ts'
import { buildEgoCloseTabScript, buildEgoListTabsScript, buildEgoNavigateScript, buildEgoSwitchTabScript, buildEgoWindowSizeScript, parsePanelResult, type PanelActionOutcome, type PanelActionRunner } from './cast/panel-actions.ts'
import { buildEgoAxScript, buildTabbitAxSnippet, composeFallbackReport, parseAxSentinel, type FallbackAxSnapshot } from './cast/fallback-tab-report.ts'
import type { TabAnchorReport } from './tab-report.ts'
import { registerEgoBrowserGateway } from './gateway.ts'
import { registerBcdpCommand, type BcdpCommandDeps } from './tui-command.ts'
import { EGO_HELP_INDEX } from './help.ts'
import { HUMAN_CHECK_PROBE } from './captcha.ts'
import { runDialogScenario, runNativeDialog, type DialogPage } from './support/dialog-runner.ts'
import { DesktopSupport } from './support/desktop-support.ts'
import { createNativeDialogPagePort } from './support/native-dialog-page.ts'
import { buildExtensionsScript, classifyExtensionsError, parseExtensionRequest, summarizeExtension } from './support/extensions.ts'
import { NATIVE_DIALOG_DEFAULT_TIMEOUT_MS, nativeDialogRefusal, type NativeDialogRequest } from './support/native-dialog-contract.ts'
import { descendantPidsAsync, readEgoRuntimeRecord, resolveNativeDialogOwnerPid } from './support/native-dialog-owner.ts'
import { localBrowserRecord } from './cdp/launcher.ts'
import { windowsListenerPid } from './cdp/port-owner.ts'
import {
  UPLOAD_CHOOSER_SOURCE,
  UPLOAD_DEFAULT_TIMEOUT_MS,
  UPLOAD_DIRECT_SOURCE,
  normalizeUploadArgs,
  preflightUploadArgs,
} from './upload-file-chooser.ts'
import { pageInfoScript } from './worker/page-info.ts'
import { handoffAdvisoryNote, handoffEnforced, handoffGate, panelLease } from './cast/handoff.ts'
import type { HandoffLease } from './cast/handoff-lease.ts'
import { Config as ConfigSchema, resolveConfig, judgeSettingsOf, EGO_CLI_BLOCKED, CHROME_BLOCKED, filterArgs, DEFAULT_SPACE, AUTO_SPACE_SENTINEL } from './config.ts'
import { installSettingsAuto, registerSettingsBridge } from './settings.ts'
import { judgeConfigured, tierOfTool, tierOpen, toolAllowed, unknownTieredTools, type TierPolicy } from './toolTiers.ts'
import { kindSupportsTool } from './toolKinds.ts'
import { anyUnlocked, createGateState, describeGate, gateAllows, hostScopedRegistries, hostSupportsWhen, namesAtDepth, pruneSessions, pulseSession, type GateAgent, type GatePolicy } from './toolGate.ts'
import { createToolSink, pulseAgent, safeAgents, type SinkCtx, type ToolSink } from './toolSink.ts'
import { getSharedFfmpegInstallationManager } from './ffmpeg-installation.ts'
import { SENTINEL, j, str, num, bool, readAll, SAFE_FN, safeEvalWrap } from './util.ts'
import { dshHomePath } from './dsh-home.ts'
import { mintSnapId, remember as rememberGeneration, isKnown as isKnownSnapId, deltaBetween, renderDelta } from './ref-generations.ts'
import { FAILURE_PROPS, normalizeFailure, withFailureProps } from './errors.ts'
import { CROSS_LAYER_CONFLICT, CROSS_LAYER_WRITES, crossLayerVerdict, desktopAuditPath, readPeerActivity } from './support/cross-layer.ts'
import {
  buildEventDownloadScript,
  buildHrefProbeScript,
  downloadError,
  preflightEventDownloadSavePath,
  fetchUrlBytes,
  parseFetchSource,
  parseHrefProbe,
  resolveDownloadEndpoint,
  saveBytes,
  type DownloadFetchError,
} from './download-source.ts'
import {
  EGO_LINUX_CDP_URL,
  decideAttach,
  defaultAttachCache,
  emptyAttachState,
  refreshAttach,
  refreshLocalProbe,
  resolveEffectiveLinkForConfig,
  attachMatchesLink,
  sanitizeLinks,
  type AttachDecision,
  type AttachState,
  type EffectiveLink,
  EGO_CLI_KIND,
  LP_KIND,
  MOLI_KIND,
  storedCliPath,
} from './cdp-targets.ts'
import { describeWindowForm, isWindowForm, type WindowForm } from './cdp/window-form.ts'
import { capabilitiesFor } from './cdp/capabilities.ts'
import { createSubprocessCliIo, mergeCliOutput, preferredShape, resolveCliBinary, spawnArgvFor, type SpawnShape } from './cdp/cli-link.ts'
import {
  resolveTabbitCli,
  runTabbitSnippet as runTabbitSnippetRaw,
  pollTabbitPending,
  tabbitCreateTask,
  tabbitFinishTask,
  tabbitListTabs,
  tabbitDiagnose,
  parseTabbitTasks,
  buildNavigateSnippet,
  buildObserveSnippet,
  buildClickSnippet,
  buildFillSnippet,
  buildScreenshotSnippet,
  buildFrameCaptureSnippet,
  buildJsSnippet,
  buildHttpSnippet,
  buildScriptSnippet,
  translateLocator,
  type TabbitTab,
} from './cdp/tabbit-cli-link.ts'
import { TABBIT_CLI_SUPPORTED, backendKindOf } from './toolKinds.ts'
import { listDomains } from './cookie-vault.ts'
import { peekProxyProbeCache, proxySchemeOf } from './proxy-group.ts'
import { runProxyOp } from './proxy-tool.ts'
import { runVaultOp } from './vault-tool.ts'
import { runRecordOp } from './record/record-tool.ts'
import { runRecordedStep } from './record/record-step.ts'
import { getRecorder } from './record/record-recorder.ts'
import { describeObscuraFonts, resolveObscuraFontPlan, type FontProbe } from './fonts.ts'
import { describeChannelLadderLegend } from './channel-ladder.ts'
import { setObscuraExecutor } from './runtime/obscura-runtime.ts'
import { disposeObscuraSession, executeObscuraTool, obscuraSessionFor } from './obscura/tools.ts'
import { createReceiptLedger, describeReceipts, chooseTabbitWindow, TABBIT_RECEIPT_QUOTA, TABBIT_RECYCLE_AT } from './cdp/tabbit-receipts.ts'
import { planRefreshSync, runRefreshSync, type RefreshSyncDeps, type RefreshSyncKind } from './runtime/refresh-sync.ts'
import { planCloseTasks, CLOSE_SCRATCH_TASK } from './runtime/close-plan.ts'
import { bumpFrame, bumpProbe, bumpTick, bumpQueue, noteStatsError, resetStats, snapshotStats } from './runtime/stats.ts'
import { createRunQueue } from './cast/run-queue.ts'
import { createProbeScheduler } from './runtime/probe-scheduler.ts'
import { defaultFocusStore, focusIdFrom, sessionFocusStores } from './runtime/focus.ts'
import { runtimeOfLink } from './runtime/backend-runtime.ts'
import { setTabbitExecutor } from './runtime/tabbit-runtime.ts'
import { assembleSystemOneBody, buildJudgeRuntime, describeJudge, sendJudge } from './jev/client.ts'
import { makeJudgeEffects } from './jev/effects.ts'
import { runAttempt } from './jev/attempt.ts'
import { DEFAULT_BUDGETS, runLoop } from './jev/loop.ts'
import { buildRound, serializeLaya } from './jev/pipe.ts'
import { chaptersOf } from './jev/frame.ts'
import type { IntentSpec } from './jev/prompt.ts'
import type { Frame } from './jev/frame.ts'
import type { EgoContext, HeadlessMode, JudgeSettings, RawConfig, ResolvedConfig, SubprocessService, ToolExec, BrowserLink, CdpMode, LightpandaLink, LocalBrowserPower, LocalLaunchPolicy, MoliLink } from './types.ts'
import { notStartedMessage, runtimeIdentityLine, shouldLaunchOnCall, shouldLaunchOnMount } from './local-launch.ts'
import { createPrewarmer } from './prewarm.ts'

export const name = 'dsh-browser-cdp'
// Platform-aware host services: the web shell exposes `webServer`, other Web
// hosts expose `httpServer`. To keep activation platform-agnostic (TUI /
// headless hosts have neither), neither is a required inject — the /api/bcdp/*
// watch routes are registered opportunistically via ctx.get('webServer') and
// guarded, so a GUI-less host is a safe no-op. The bcdp_* tools depend only on
// tools + subprocess, present in every host.
export const inject = ['tools', 'subprocess', 'settings']
// Schemastery schema for the composition entry and the declarative settings
// page. Re-exported from config.ts so the cordis loader validates the
// composition layer and (0.1.7) projects the `.volatile()` fields into the
// auto-generated settings form — no registration call involved.
export const Config = ConfigSchema

/**
 * defineTool's option type recurses through schemastery's `InferObject` and
 * trips TS2321 (excessive stack depth). The option shapes are proven by the
 * original JS, so we cast through `any` at the call sites instead of
 * instantiating the recursive generic.
 */
// The eleven defineTool call sites below are proven by the original JS; the cast stays
// because instantiating the generic trips TS2321.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DefineToolOpts = any
type ToolHandle = ReturnType<typeof defineTool>

/**
 * Declare the four failure fields on the tool's own output schema.
 *
 * The failure wrapper in `registerTool` adds `code` / `retry` / `actionSent` /
 * `hint` to every `ok:false` result, so a strict (`additionalProperties: false`)
 * schema that does not declare them makes the host reject the failure itself —
 * the caller then sees `"value.code" is not a declared property` instead of the
 * error (issue #30: `bcdp_script`). Done here, at the one place every tool and
 * legacy alias passes through, instead of at 37 definition sites.
 *
 * Returns the same handle when there is nothing to declare (non-strict schema,
 * non-object schema, or already declared), so the common path allocates nothing.
 */
function declareFailureProps(tool: ToolHandle): ToolHandle {
  const output = (tool as { output?: { schema?: unknown } }).output
  if (output === undefined || output.schema === undefined) return tool
  const schema = withFailureProps(output.schema)
  if (schema === output.schema) return tool
  return { ...tool, output: { ...output, schema } } as ToolHandle
}

/**
 * THE CROSS-LAYER FENCE (task_53), asked once per write tool call.
 *
 * The desktop half can press a native window while this half is typing into the page -- sometimes the
 * very same app (an Electron window with a native dialog over it). Each side publishes its actions as an
 * append-only audit log with a numeric `ts`, so the question "did the other layer act in the last
 * ~1s?" is one file-tail read. Inside that window a write is refused with CROSS_LAYER_CONFLICT and
 * actionSent:false: the call did not happen, and repeating it unchanged is what the model must not do.
 *
 * Reads are exempt (looking disturbs nothing and would hide the state that explains the refusal), and a
 * missing/unreadable peer log means NO conflict -- a rotated log must not disable the browser.
 * Knobs: BCDP_CROSS_LAYER=0 disables, BCDP_CROSS_LAYER_WINDOW_MS resizes the window.
 */
function crossLayerFence(name: string): Record<string, unknown> | null {
  if (!CROSS_LAYER_WRITES.has(name)) return null
  if (process.env.BCDP_CROSS_LAYER === '0') return null
  const peer = readPeerActivity(desktopAuditPath(), { existsSync, readFileSync })
  const verdict = crossLayerVerdict({
    peerLastActivityAt: peer.at,
    now: Date.now(),
    windowMs: Number(process.env.BCDP_CROSS_LAYER_WINDOW_MS) || undefined,
  })
  if (!verdict.conflict) return null
  return { ok: false, error: `${CROSS_LAYER_CONFLICT}: ${verdict.reason}` }
}

/**
 * The humanised drag body (G-17 opt-in). A drag through N points becomes a drag through N points plus an
 * interpolated walk between each pair; the buttons go down at the first point and up at the last, exactly
 * as `page.mouse.drag` does.
 *
 * WHY IT IS A SCRIPT STRING AND NOT A LOOP HERE. The moves have to happen in the BROWSER (the page's own
 * event loop is what the app sees); this file only writes the program that does them.
 */
function buildHumanizedDrag(pts: number[]): string {
  const pairs: Array<[number, number]> = []
  for (let i = 0; i + 1 < pts.length; i += 2) pairs.push([pts[i], pts[i + 1]])
  const lines: string[] = []
  const first = pairs[0]
  if (!first) return "await page.mouse.drag([])\n"
  lines.push(`await page.mouse.move(${first[0]}, ${first[1]})`)
  lines.push('await page.mouse.down()')
  for (let i = 1; i < pairs.length; i += 1) {
    const path = humanizePath(
      { x: pairs[i - 1][0], y: pairs[i - 1][1] },
      { x: pairs[i][0], y: pairs[i][1] },
      { seed: 1 + i },
    )
    lines.push(humanizedDragScript(path).trimEnd())
  }
  const last = pairs[pairs.length - 1]
  lines.push(`await page.mouse.move(${last[0]}, ${last[1]})`)
  lines.push('await page.mouse.up()')
  return lines.join('\n') + '\n'
}

// ── constants ───────────────────────────────────────────────────────────────
/** Vendored ego-linux CLI shipped inside this plugin (runtime/ego-linux/bin/). */
const VENDORED_EGO_BIN = fileURLToPath(
  new URL('../runtime/ego-linux/bin/ego-browser.mjs', import.meta.url),
)
const DEFAULT_EGO_BIN = VENDORED_EGO_BIN
/** Harness bundle injected into a native ego CLI when `useSdkPath` is on. */
const PLUGIN_SDK_PATH = fileURLToPath(
  new URL('../runtime/ego-browser/dist/out/index.js', import.meta.url),
)
// DEFAULT_SPACE + AUTO_SPACE_SENTINEL now come from ./config.ts so the schema
// default, resolveConfig fold, and the tracker share one definition (A/C).
// C's derived per-session name keeps the historical `dsh-agent-` prefix — it is
// a distinct generated pattern, not the named-slot default.
const AUTO_SPACE_PREFIX = 'dsh-agent-'
const DEFAULT_MAX_OUTPUT_BYTES = 4 * 1024 * 1024
const DEFAULT_GRACE_MS = 15_000
const TOOL_TIMEOUT_MS = 120_000

export interface ActiveSpaceTracker {
  current(): string | number
  opened(args: { name?: string | number }, result: { id?: string | number; name?: string; done?: boolean; [key: string]: unknown }): void
  selected(space: string | number): void
  closed(space: string | number, done: boolean): void
  /** Drop a stale numeric id back to the remembered space name (or default). */
  resetToName(): void
}

/**
 * 页面内活动覆盖层（CDP 路径）：agent 每次真正碰页面前，先在页面右上角挂一个
 * 「DSH · 正在读取页面 / 点击 / 输入 …」的小徽标，让正在看同一屏的人知道
 * 浏览器正在被谁驱动、在做什么。
 *
 * 约束（都是为了不污染 agent 自己的读取面）：
 * - **closed shadow DOM**：页面 innerText / 正文抽取看不到覆盖层文字；
 * - `aria-hidden="true"`：AX 树 / bcdp_snapshot 的元素编号不会把徽标算进去；
 * - `pointer-events:none`：绝不挡住真实点击；
 * - 全部 try/catch + 4s 自动淡出：覆盖层失败绝不影响工具本身。
 *
 * 只在 ego/CDP 通道的 buildScript 前缀里注入（tabbit 的 exec 面不走此路径）。
 */
const OVERLAY_ACTIONS = TOOL_ACTION_LABELS

/** 页面内覆盖层更新表达式（`page.evaluate` 的字符串形式）。 */
export function pageOverlayExpr(zh: string, en: string): string {
  return `(function(){
  try {
    var __zh = ((navigator.language||'').toLowerCase().indexOf('zh') === 0);
    var __label = __zh ? ${j(zh)} : ${j(en)};
    var host = document.getElementById('__dsh_overlay__');
    if (!host) {
      host = document.createElement('div');
      host.id = '__dsh_overlay__';
      host.setAttribute('aria-hidden', 'true');
      host.style.cssText = 'position:fixed;right:16px;top:16px;z-index:2147483647;pointer-events:none;transition:opacity .25s;';
      var root = host.attachShadow ? host.attachShadow({ mode: 'closed' }) : host;
      root.innerHTML = '<style>#b{display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;background:rgba(17,24,39,.92);color:#fff;font:12px/1.4 -apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.28);white-space:nowrap}#d{width:6px;height:6px;border-radius:50%;background:#60a5fa;display:inline-block}</style><div id="b"><span id="d"></span><span id="t"></span></div>';
      document.documentElement.appendChild(host);
      window.__dshOverlayRoot = root;
    }
    var r = window.__dshOverlayRoot || host;
    var t = r.querySelector ? r.querySelector('#t') : null;
    if (t) t.textContent = 'DSH · ' + __label;
    host.style.opacity = '1';
    clearTimeout(window.__dshOverlayTimer);
    window.__dshOverlayTimer = setTimeout(function(){ try { host.style.opacity = '0'; } catch(e){} }, 4000);
  } catch (e) {}
})()`
}

/** 给脚本加一行覆盖层更新前缀；未知工具原样返回（零开销）。 */
/**
 * 页面覆盖层**不接**的工具（词表里仍有它们，见下方注释）。
 *
 * `bcdp_wait` 的 `op=function` 脚本必须让 `waitForFunction(...)` 处在最外层——
 * 包裹在 try 里会撞 SDK 的 "Object reference chain is too long"（P0-2 实测）。
 * 覆盖层前缀本身就是一个 try 块，两者不能共存；因此页面侧让位，
 * 而**面板药丸照旧显示「正在等待」**——面板不往页面里塞脚本，没有这条约束。
 */
const PAGE_OVERLAY_EXCLUDED = new Set(['bcdp_wait'])

function withPageOverlay(name: string, script: string): string {
  if (PAGE_OVERLAY_EXCLUDED.has(name)) return script
  const action = OVERLAY_ACTIONS[name]
  if (action === undefined) return script
  return (
    `try { await page.evaluate(${j(pageOverlayExpr(action.zh, action.en))}) } catch (__ov) {}\n` +
    script
  )
}

/** Build the script that runs the probe and emits a sentinel payload. */
function humanCheckScript(space: string | number): string {
  return (
    `${useSpace(space)}${ensureRealTab()}` +
    `let __hc = null\n` +
    `try { __hc = await page.evaluate(${j(HUMAN_CHECK_PROBE)}) } catch { __hc = null }\n` +
    `console.log('${SENTINEL}' + JSON.stringify({ ok: true, humanCheck: __hc }))\n`
  )
}

/**
 * Script that blocks until the human clears a challenge.
 *
 * Polls the page (rather than sleeping once) so it returns as soon as the user
 * solves the CAPTCHA or completes the login. When `selector` is given, that
 * element must also exist — the usual "logged in now" signal. Returns a
 * structured payload, never an error: `resolved:false` is the honest answer
 * when the deadline passes.
 */
export function waitForHumanScript(
  space: string | number,
  opts: { timeoutMs: number; pollMs?: number; selector?: string },
): string {
  const pollMs = opts.pollMs ?? 2000
  const selector = opts.selector ?? ''
  const selectorCheck =
    selector === ''
      ? '  const __selOk = true\n'
      : `  let __selOk = false\n  try { __selOk = !!(await page.evaluate(${j(
          `document.querySelector(${JSON.stringify(selector)}) != null`,
        )})) } catch { __selOk = false }\n`
  return (
    `${useSpace(space)}${ensureRealTab()}` +
    `const __wb = Date.now()\n` +
    `let __saw = false, __resolved = false, __polls = 0, __last = null\n` +
    `for (;;) {\n` +
    `  let __hc = null\n` +
    `  try { __hc = await page.evaluate(${j(HUMAN_CHECK_PROBE)}) } catch { __hc = null }\n` +
    `  if (__hc && __hc.detected) __saw = true\n` +
    `  __last = __hc\n` +
    selectorCheck +
    `  if (!(__hc && __hc.detected) && __selOk) { __resolved = true; break }\n` +
    `  if (Date.now() - __wb >= ${opts.timeoutMs}) break\n` +
    `  __polls++\n` +
    `  await page.waitForTimeout(${pollMs})\n` +
    `}\n` +
    `console.log('${SENTINEL}' + JSON.stringify({ ok: true, needed: __saw, resolved: __resolved, waitedMs: Date.now() - __wb, polls: __polls, detected: !!(__last && __last.detected), kind: (__last && __last.kind) || null, url: await page.url().catch(() => null) }))\n`
  )
}

export function createActiveSpaceTracker(defaultSpace: string | number = DEFAULT_SPACE): ActiveSpaceTracker {
  let activeSpace: string | number = defaultSpace
  let activeName: string | null = typeof defaultSpace === 'string' ? defaultSpace : null
  return {
    current: () => activeSpace,
    opened: (args, result) => {
      activeName = result?.name ?? str(args?.name, defaultSpace as string) ?? null
      activeSpace = result?.id ?? activeName ?? defaultSpace
    },
    selected: (space) => {
      if (space !== undefined && space !== '') {
        activeSpace = space
        activeName = typeof space === 'string' ? space : null
      }
    },
    closed: (space, done) => {
      if (done && (String(space) === String(activeSpace) || (activeName !== null && String(space) === String(activeName)))) {
        activeSpace = defaultSpace
        activeName = typeof defaultSpace === 'string' ? defaultSpace : null
      }
    },
    // A browser restart resets the runtime's space table, leaving the
    // remembered NUMERIC id dangling — the runtime then hard-fails every
    // tool with "task space not found: N" until the user manually reopens a
    // space. Falling back to the space's NAME lets useOrCreate recreate it.
    resetToName: () => {
      activeSpace = activeName ?? defaultSpace
    },
  }
}

/**
 * B — the session-keyed form of the tracker. Two DSH agents driving the same
 * browser each get their own slot, so "the most recently opened space" for one
 * agent never bleeds into the other. The public surface is identical to
 * `createActiveSpaceTracker` (every method routes to the CURRENT session's
 * slot), so `runWithStaleSpaceRetry` / `afterExecute` need no per-call-site
 * change — only `setCurrentSession` is injected once per execute, inside the
 * already-global `withEgoLock` (which keeps the slot choice race-free).
 *
 * `defaultNameFor(sessionKey)` resolves the fallback slot name for a session — * this is where C's `:auto` — `dsh-agent-<sid8>` derivation lives. It is a
 * closure over the live config, so a volatile `defaultSpace` / `isolateSpaces`
 * edit is reflected on the NEXT freshly-created slot.
 */
export interface SessionSpaceTracker extends ActiveSpaceTracker {
  /**
   * Set the active session for the current tool call. The optional `linkScope`
   * parameter (P0-1, Tabbit bridge) isolates slot state per link so switching
   * between ego-cli / tabbit-cli / cdp does not leak space state across backends.
   * When omitted, behaviour is identical to the pre-1.8.x single-scope model.
   */
  setCurrentSession(id: string | undefined, linkScope?: string): void
  currentSession(): string | undefined
  /**
   * The active space of the most-recently-touched REAL (non-global) session,
   * or null when no session-scoped call has run yet. The ego-cli frame poller
   * observes this instead of `current()` (which is `default` for the global
   * slot), so it never registers or screenshots the shared default space.
   */
  lastActiveSpace(): string | number | null
}

export const GLOBAL_SESSION_KEY = '__global__'

/**
 * C — resolve the fallback slot name for a session.
 *
 * v1.6.0 — SESSION ISOLATION IS THE DEFAULT. `defaultSpace` ships as `:auto`,
 * so a call that omits `space` lands in a per-session task space
 * `dsh-agent-<sid8>` instead of the shared `default` slot. The sentinel is
 * honoured regardless of `isolateSpaces`, because space NAMING and PROFILE
 * persistence are two different axes: `isolateSpaces` only decides whether the
 * browser profile lives on disk or in an in-memory sandbox.
 *
 * A caller that deliberately wants the shared slot sets `defaultSpace` to a
 * named value (e.g. `default`) or passes `space: 'default'` on a call — the
 * tracker then pins that session to it. Calls carrying NO session id always
 * fall back to the named shared slot so pre-existing behaviour keeps working.
 * Any other configured value passes through verbatim.
 * @internal exported for tests
 */
export function deriveSlotDefaultName(
  rc: { defaultSpace: string; isolateSpaces: boolean },
  sessionKey: string,
): string {
  const name = rc.defaultSpace
  if (name === AUTO_SPACE_SENTINEL) {
    if (sessionKey === GLOBAL_SESSION_KEY) return DEFAULT_SPACE
    return AUTO_SPACE_PREFIX + sessionSpaceToken(sessionKey)
  }
  return name
}

/**
 * A stable, space-name-safe 8-char token for a DSH session id.
 *
 * DSH session ids look like `session-52adc205-3251-…`, so the old
 * `slice(0, 8)` yielded the literal `session-` for EVERY session — silently
 * collapsing all sessions into one space, i.e. exactly the failure this
 * feature exists to prevent. The known prefix is stripped and
 * hyphens kept, other non-alphanumerics dropped, then sliced to 8; a short id
 * is used as-is (still unique), and only a degenerate/empty id falls back to a
 * deterministic FNV-1a hash so the name is never empty.
 * @internal exported for tests
 */
export function sessionSpaceToken(sessionId: string): string {
  // Keep hyphens (a space name may contain them, and it stays readable);
  // drop everything else so the token is always a legal space name.
  const bare = sessionId.replace(/^session-/, '').replace(/[^A-Za-z0-9-]/g, '')
  if (bare.length > 0) return bare.slice(0, 8)
  // An empty/degenerate id still needs a non-empty, deterministic token.
  let h = 0x811c9dc5
  for (let i = 0; i < sessionId.length; i += 1) {
    h ^= sessionId.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0').slice(0, 8)
}

export function createSessionSpaceTracker(
  defaultNameFor: (sessionKey: string) => string | number = () => DEFAULT_SPACE,
): SessionSpaceTracker {
  interface Slot { activeSpace: string | number; activeName: string | null }
  const slots = new Map<string, Slot>()
  let sessionKey: string = GLOBAL_SESSION_KEY
  let session: string | undefined
  // The most-recently-touched REAL (non-global) session key. The ego-cli frame
  // poller runs outside any tool execution, so it cannot read the per-call
  // session slot — without this it fell back to the `__global__` slot and
  // registered/screenshotted the shared `default` space instead of the agent's
  // own `dsh-agent-<sid8>` space. This tracks where the agent actually works.
  let linkScope: string = ''  // P0-1: active link id for cross-backend slot isolation
  let lastRealKey: string | null = null
  /**
   * Compose the full slot key. When linkScope is '' (legacy / single-backend),
   * the key equals sessionKey so all pre-existing behaviour is preserved.
   */
  const composeKey = (): string => linkScope ? `${sessionKey}\x00${linkScope}` : sessionKey
  const noteReal = (): void => { if (sessionKey !== GLOBAL_SESSION_KEY) lastRealKey = composeKey() }
  const slotOf = (key: string): Slot => {
    let s = slots.get(key)
    if (!s) {
      // Strip linkScope from the key before naming, so deriveSlotDefaultName
      // / sessionSpaceToken always receives the pure session id.
      const bareSession = key.split('\x00')[0]!
      const def = defaultNameFor(bareSession)
      s = { activeSpace: def, activeName: typeof def === 'string' ? def : null }
      slots.set(key, s)
    }
    return s
  }
  // Slots are keyed by session id; the number of concurrent agents is small and
  // bounded, so retention (no eviction) is intentional — a WeakMap over string
  // keys is impossible and a LRU would drop a paused agent's remembered space.
  const withSlot = (fn: (s: Slot, def: string | number) => void): void => {
    const s = slotOf(composeKey())
    fn(s, defaultNameFor(sessionKey))
  }
  return {
    setCurrentSession: (id, newLinkScope) => {
      session = id
      sessionKey = id ?? GLOBAL_SESSION_KEY
      if (newLinkScope !== undefined) linkScope = newLinkScope
      noteReal()
    },
    currentSession: () => session,
    current: () => slotOf(composeKey()).activeSpace,
    lastActiveSpace: () => (lastRealKey === null ? null : slotOf(lastRealKey).activeSpace),
    opened: (args, result) => {
      noteReal()
      withSlot((s, def) => {
        s.activeName = result?.name ?? str(args?.name, def as string) ?? null
        s.activeSpace = result?.id ?? s.activeName ?? def
      })
    },
    selected: (space) => {
      if (space !== undefined && space !== '') {
        noteReal()
        withSlot((s) => {
          s.activeSpace = space
          s.activeName = typeof space === 'string' ? space : null
        })
      }
    },
    closed: (space, done) => {
      withSlot((s, def) => {
        if (done && (String(space) === String(s.activeSpace) || (s.activeName !== null && String(space) === String(s.activeName)))) {
          s.activeSpace = def
          s.activeName = typeof def === 'string' ? def : null
        }
      })
    },
    resetToName: () => {
      withSlot((s, def) => { s.activeSpace = s.activeName ?? def })
    },
  }
}

// ── serialization ───────────────────────────────────────────────────────────
/**
 * The bundled runtime host is a single persistent browser shared by every tool
 * call; concurrent tool executions would race on the same task space / tabs. All
 * bcdp_* executions are therefore serialized through ONE queue lane.
 *
 * The lane is shared with the automatic sources (tab inventory, frame capture),
 * which run at `opportunistic` priority: they are dropped while a tool call owns
 * the lane instead of queueing behind it. Before this, the pollers did not take
 * the lock at all — they only LOOKED at it — so a 2.6 s capture and a tool call
 * could hit the same browser concurrently.
 */
const BACKEND_LANE = 'backend'
const backendQueue = createRunQueue({
  onEvent: (_key, event) => bumpQueue(event),
})
/**
 * How many bcdp_* executions are currently inside the lock body (0 = idle).
 * The CLI frame poller reads this via `egoLockBusy()` to skip a tick while a
 * real tool call owns the browser — a passive observer must never contend with
 * an action. Incremented the moment the queued job starts, decremented when its
 * body settles, so a queued-but-not-yet-run call does not falsely read busy.
 */
let egoLockDepth = 0
/** When the body now inside the lane took it (epoch ms; 0 = lane idle). */
let egoLockAcquiredAt = 0
/**
 * Bumped on every forced release. A body that outlives its budget may return
 * (or never) LONG after the lane was handed to someone else; the epoch lets its
 * `finally` decrement nothing instead of corrupting the new holder's depth.
 */
let egoLockEpoch = 0
/**
 * How long a body may hold the lane before it is declared leaked. A normal tool
 * call finishes in well under a second, and the slowest legitimate one (a cold
 * browser start) is ~20 s. 120 s therefore means only a body that never settles
 * is affected — and such a body must not blind the frame poller's `busy` gate
 * forever (that is the second, equally silent stall path behind the frozen panel).
 */
let egoLockBudgetMs = 120_000

/** Override the leak budget (tests; a host that knows its slowest call). */
export function setEgoLockBudgetMs(ms: number): void {
  egoLockBudgetMs = Number.isFinite(ms) && ms > 0 ? ms : 120_000
}

/** True when the lane is held AND has not outlived its budget. */
export function egoLockBusy(): boolean {
  if (egoLockDepth <= 0) return false
  if (egoLockAcquiredAt > 0 && Date.now() - egoLockAcquiredAt > egoLockBudgetMs) {
    // `fn()` never settles ⇒ its `finally` never runs ⇒ the depth would stay
    // above zero for the rest of the process and starve every `busy` reader.
    // Release the flag (observation only: the stale body keeps its own promise)
    // and record why, so the panel's health line names the leak.
    egoLockDepth = 0
    egoLockAcquiredAt = 0
    egoLockEpoch += 1
    noteStatsError(`ego lock held beyond ${egoLockBudgetMs}ms; force-released`)
    return false
  }
  return true
}

/**
 * 本会话的受管浏览器运行期开关（`/bcdp browser on|off`）。
 *
 * **刻意不落盘、不进 `ResolvedConfig`**：落盘会让它和 `localLaunchPolicy`
 * 形成两个真相源。它的语义就是「本会话临时覆盖」，重启回到配置值 ——
 * 所以它是模块级可变状态，与 `defaultAttachCache` 同款既有模式。
 *
 * `auto` = 听配置轴；`on` = 无视 on-demand 立即允许；`off` = 本会话一律不起
 * （并且下一次启动请求会被拒绝，文案指向 `/bcdp browser on`）。
 */
let localBrowserPower: LocalBrowserPower = 'auto'

/** 读当前运行期开关（命令面 `/bcdp browser status` 用）。 */
export function localBrowserPowerState(): LocalBrowserPower {
  return localBrowserPower
}

/** 写运行期开关（命令面 `/bcdp browser on|off` 用；`auto` = 恢复听配置）。 */
export function setLocalBrowserPower(next: LocalBrowserPower): void {
  localBrowserPower = next
}
export function withEgoLock<T>(fn: () => Promise<T> | T): Promise<T> {
  return backendQueue.run({
    key: BACKEND_LANE,
    run: async () => {
      egoLockDepth += 1
      egoLockAcquiredAt = Date.now()
      const epoch = egoLockEpoch
      try {
        return await fn()
      } finally {
        // A forced release already zeroed the depth and moved the epoch on: this
        // body no longer owns the lane, so it must not decrement it.
        if (epoch === egoLockEpoch) {
          egoLockDepth = Math.max(0, egoLockDepth - 1)
          if (egoLockDepth === 0) egoLockAcquiredAt = 0
        }
      }
    },
  })
}

// ── environment self-adaptation ──────────────────────────────────────────────
/**
 * Build the env handed to `ego-browser nodejs` spawns.
 *
 * The vendored ego-linux CLI reads EGO_LINUX_CHROME (bare Chrome binary/wrapper
 * path) and EGO_LINUX_HEADLESS (=1 to run headless) from the process env. When a
 * host does not set them — the common case on root / Docker / CI boxes — Chrome
 * silently fails to start, and consumers see a 20s `DevTools port` timeout.
 *
 * This function makes the plugin self-sufficient WITHOUT touching the host or
 * other plugins:
 *
 *  - It is a pure function: only reads the current process env, never mutates
 *    it, never writes files, and returns a fresh env to pass to the one spawn.
 *  - It INCREMENTALLY FILLS GAPS: it uses `??` on every value, so an env var the
 *    user already set is always respected and never overridden ("user wins").
 *  - It only compensates for missing pieces, so behavior on a correctly set-up
 *    host is byte-for-byte identical to before.
 *  - It is idempotent: the same env yields the same result every call.
 *  - An opt-out switch EGO_BROWSER_AUTO_ADAPT (set to "0"/"false"/"no") restores
 *    the original "inherit host env verbatim" behavior.
 */
/** 阶段 10 — the render worker: the ONLY thing that can see a page. */
const RENDER_WORKER_BIN = fileURLToPath(new URL('../bin/cdp-render-worker.mjs', import.meta.url))
const BUNDLED_WRAPPER = fileURLToPath(
  new URL('../bin/cdp-chrome-wrapper.sh', import.meta.url),
)
const IS_WIN = process.platform === 'win32'
const IS_DARWIN = process.platform === 'darwin'
const AUTO_ADAPT_OFF = /^(0|false|no)$/i.test(
  process.env.EGO_BROWSER_AUTO_ADAPT ?? '',
)
/** Windows registry-free probe of the usual install dirs (no subprocess). */
function windowsChromeCandidates(): string[] {
  // Delegate to the launcher's canonical env-driven list (issue #19): the
  // doctor and the launcher must agree on what "installed" means. That list
  // now ends with chrome-headless-shell, so the doctor shows it too.
  return chromeCandidatesFor('win32', process.env)
}
/**
 * macOS registry-free probe of the usual `.app` bundles (no subprocess).
 *
 * Delegates to the launcher's canonical bundle list (issue #19 family): the
 * launcher lives inside the bundle at `<App>.app/Contents/MacOS/<binary>`.
 * Both the system-wide and per-user `/Applications` locations are probed,
 * Chrome first so that a machine with several browsers picks the same one the
 * README documents.
 */
function darwinChromeCandidates(): string[] {
  return chromeCandidatesFor('darwin', process.env)
}
/** Find a usable Chrome binary by scanning PATH + common fixed locations. */
export function findChromeBinary(): string | undefined {
  if (process.env.EGO_LINUX_CHROME) {
    return process.env.EGO_LINUX_CHROME
  }
  // Windows: probe install dirs first, then walk PATH with %PATHEXT%.
  if (IS_WIN) {
    for (const p of windowsChromeCandidates()) {
      try {
        if (existsSync(p)) {
          return p
        }
      } catch {
        // fall through
      }
    }
    const exts = (process.env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM')
      .split(';')
      .filter(Boolean)
      .map((e) =>
        e.startsWith('.') ? e.toLowerCase() : `.${e.toLowerCase()}`,
      )
    const dirs = (process.env.PATH ?? '')
      .split(';')
      .map((d) => d.replace(/^"|"$/g, ''))
      .filter(Boolean)
    for (const dir of dirs) {
      for (const name of ['chrome', 'msedge', 'brave']) {
        for (const ext of exts) {
          try {
            const p = `${dir}\\${name}${ext}`
            if (existsSync(p)) {
              return p
            }
          } catch {
            // fall through
          }
        }
      }
    }
    return undefined
  }
  // macOS: Chrome lives inside a `.app` bundle, never on PATH. Probe the bundle
  // locations and stop there — the POSIX PATH walk below cannot find it (there
  // is no `google-chrome` shim on macOS), so falling through only wastes time.
  if (IS_DARWIN) {
    for (const p of darwinChromeCandidates()) {
      try {
        if (existsSync(p)) {
          return p
        }
      } catch {
        // fall through
      }
    }
    return undefined
  }
  // POSIX: absolute + PATH walk — the launcher's canonical expansion
  // (issue #19 family: the doctor and the launcher probe the same list).
  for (const p of chromeCandidatesFor(process.platform, process.env)) {
    try {
      if (existsSync(p)) {
        return p
      }
    } catch {
      // fall through
    }
  }
  return undefined
}
/** Root detection only makes sense on POSIX; Windows doesn't gate on sandbox. */
function isPosixRoot(platform: NodeJS.Platform = process.platform): boolean {
  const uid = process.getuid?.()
  return typeof uid === 'number' && uid === 0 && platform !== 'win32'
}
/** No display server — headless is required (Linux/macOS headless servers). */
function isHeadlessDetected(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): boolean {
  // Windows and macOS always have a desktop session; only Linux headless servers need to run the backing browser headless.
  if (platform === 'win32' || platform === 'darwin') {
    return false
  }
  return env.DISPLAY === undefined || env.DISPLAY === ''
}
/**
 * Build the env handed to `ego-browser nodejs` spawns. See the block comment
 * above ("environment self-adaptation") for the design contract.
 *
 * Platform/env are injectable for testing; production calls use process defaults.
 */
/**
 * Bridge the per-call dialog policy into the harness env.
 *
 * Three spawn channels (ego, ego-linux, ego-cli) all funnel through
 * `resolveEgoEnv`, so this is the one place that has to know about it. Returns
 * the SAME object when there is nothing to inject, so the no-policy env stays
 * byte-identical to the pre-#28 behaviour.
 * @internal exported for tests
 */
export function applyDialogPolicy(
  env: NodeJS.ProcessEnv,
  dialogPolicy?: DialogPolicySpec,
): NodeJS.ProcessEnv {
  if (dialogPolicy === undefined || dialogPolicy.policy === 'ignore') return env
  const next: NodeJS.ProcessEnv = { ...env, BCDP_DIALOG_POLICY: dialogPolicy.policy }
  if (typeof dialogPolicy.text === 'string' && dialogPolicy.text !== '') {
    next.BCDP_DIALOG_TEXT = dialogPolicy.text
  }
  return next
}

/**
 * Find chrome-headless-shell with the same exists() discipline as
 * `findChromeBinary`. A separate probe because the canonical chain ranks
 * desktop browsers first (a user's daily Chrome must win by default); this one
 * is consulted only when `headlessShell` explicitly asks for the kernel.
 */
export function findHeadlessShellBinary(): string | undefined {
  for (const candidate of headlessShellCandidates(process.platform, process.env)) {
    try {
      if (existsSync(candidate)) return candidate
    } catch {
      // fall through
    }
  }
  return undefined
}
export function resolveEgoEnv(cfg: Partial<ResolvedConfig>, { platform = process.platform, baseEnv = process.env, findShell = findHeadlessShellBinary }: { platform?: NodeJS.Platform; baseEnv?: NodeJS.ProcessEnv; findShell?: () => string | undefined } = {}, dialogPolicy?: DialogPolicySpec): NodeJS.ProcessEnv {
  if (AUTO_ADAPT_OFF) {
    // New switch explicitly disabled: original behavior, inherit verbatim.
    // The dialog policy is NOT part of the adaptation surface (it must work in
    // every mode), so it is layered on even here.
    return applyDialogPolicy(baseEnv, dialogPolicy)
  }
  const env: NodeJS.ProcessEnv = { ...baseEnv }
  // Electron hosts (DSH Desktop): process.execPath is the Electron binary, and
  // every spawn below passes this explicit env — without ELECTRON_RUN_AS_NODE=1
  // the child boots as a second Electron app instead of running the script
  // (empty stderr, no @@DSH_RESULT@@ sentinel; issue #42). User-set value wins.
  if ((process.versions as { electron?: string }).electron && env.ELECTRON_RUN_AS_NODE === undefined) {
    env.ELECTRON_RUN_AS_NODE = '1'
  }
  const chrome = findChromeBinary()
  // P1-C (T7) — ONE place decides whether this spawn is headless; the binary
  // choice below and the EGO_LINUX_HEADLESS write both read it.
  const headlessIntent = isHeadlessDetected(platform, env) ||
    (headlessRuntimeOverride ?? cfg?.localHeadless === true)
  // Settings-configured chrome path (highest priority after user-set env).
  // An empty string means "auto-detect" — skip so the platform branches below
  // can run.
  const configChrome = cfg?.chromePath
  if (env.EGO_LINUX_CHROME === undefined && configChrome) {
    env.EGO_LINUX_CHROME = configChrome
  }
  // P1-F (T17) — the settings switch and the ambient variable are ORed: either one
  // turns the diagnostic on. darwin only, because chrome.mjs gates the flag there.
  if (platform === 'darwin' && cfg?.mockKeychain === true) {
    env.EGO_LINUX_USE_MOCK_KEYCHAIN = '1'
  }
  // Root / Docker / CI: Chrome refuses to run without --no-sandbox. The
  // wrapper execs the real binary with --no-sandbox (EGO_LINUX_CHROME takes a
  // bare path, so a wrapper is required). Never override a user-set value.
  if (env.EGO_LINUX_CHROME === undefined && isPosixRoot(platform) && chrome) {
    env.EGO_LINUX_CHROME = BUNDLED_WRAPPER
  }
  // P1-C (T7): `headlessShell` swaps the AUTO-DETECTED binary for Chrome's own
  // no-UI kernel. It is a BINARY choice, not a fourth launch shape: only a
  // headless spawn consults it, and it lands exactly where auto-detection would
  // have — AFTER the user env, the settings chromePath and the root wrapper, and
  // BEFORE the win32/darwin auto branch. '' (kernel absent) changes nothing.
  const wantsShellKernel = cfg?.headlessShell === true || windowFormRuntimeOverride === 'headless-shell'
  if (env.EGO_LINUX_CHROME === undefined && headlessIntent && wantsShellKernel) {
    const shell = findShell()
    if (shell !== undefined && shell !== '') env.EGO_LINUX_CHROME = shell
  }
  // Windows: no --no-sandbox needed (Windows Chrome has no sandbox gate), and
  // the bundled wrapper is a POSIX shell script that cannot run here. Pass the
  // binary path directly so the vendored runtime (which uses POSIX `which`)
  // doesn't have to resolve it itself.
  //
  // macOS shares both properties: no sandbox gate (the wrapper exists only to
  // add --no-sandbox for root/Docker on Linux), and the vendored runtime's
  // name-based lookup would never find a path inside a `.app` bundle. Without
  // this branch EGO_LINUX_CHROME is never injected on darwin and the first
  // cold start fails with "no Chrome/Chromium binary found" (issue #68).
  if (env.EGO_LINUX_CHROME === undefined && (platform === 'win32' || platform === 'darwin') && chrome) {
    env.EGO_LINUX_CHROME = chrome
  }
  // Headless servers (no DISPLAY) must run the backing browser headless — AND an
  // explicit settings request must reach this path too. `localHeadless` was only
  // honoured by the chrome-direct launcher (`launchLocalBrowser` ->
  // `--headless=new`); the ego runtime reads nothing but this env var, so on
  // Windows/macOS the setting silently did nothing (issue #23). Detection OR an
  // explicit request; still fill the gap only, so a user-set env var wins.
  //
  // 1.22.0 F2: priority is user env > runtime override (a shape switch made
  // from `bcdp_space op=window` this session) > config. `cfg` here is a
  // Partial<ResolvedConfig>, which no longer carries `headlessMode` (that is a
  // HOST-side field), so `effectiveLocalHeadless` reads the override directly.
  const wantsHeadless = headlessIntent
  if (env.EGO_LINUX_HEADLESS === undefined && wantsHeadless) {
    env.EGO_LINUX_HEADLESS = '1'
  }
  // User-configured extra Chrome args (settings field `chromeArgs`). Bridge to
  // EGO_LINUX_EXTRA_ARGS, which the vendored runtime's launch() spreads into
  // the Chrome argv. A user-set env var wins (escape hatch for power users).
  // The value is the RAW string; the runtime tokenizes + filters it so the
  // same blocklist applies on both sides of the boundary.
  const configChromeArgs = cfg?.chromeArgs
  if (env.EGO_LINUX_EXTRA_ARGS === undefined && typeof configChromeArgs === 'string' && configChromeArgs.trim() !== '') {
    env.EGO_LINUX_EXTRA_ARGS = configChromeArgs
  }
  // ── Phase 4 / task_4.2: managed-browser proxy ───────────────────────────
  // Bridge the settings field to EGO_LINUX_PROXY, which the vendored runtime
  // expands into `--proxy-server=<proxy>` PLUS the loopback/private bypass list
  // (runtime/ego-linux/src/chrome.mjs:851-860). That pairing is the reason the
  // field exists at all: `--proxy-server` in `chromeArgs` is BLOCKED (user args
  // could drop the bypass list and route the CDP control channel through the
  // proxy). A user-set env var still wins — it is the "one shell, one proxy"
  // escape hatch that needs no settings round-trip.
  //
  // Scope: this only touches the MANAGED BROWSER process. The CLI's own fetch
  // traffic (doctor probes, managed downloads) is unaffected.
  const configProxy = cfg?.browserProxy
  if (env.EGO_LINUX_PROXY === undefined && typeof configProxy === 'string' && configProxy.trim() !== '') {
    // resolveConfig already trims; trim again so a hand-built Partial<ResolvedConfig>
    // (tests, embedders) cannot smuggle ` http://x ` into the flag value.
    env.EGO_LINUX_PROXY = configProxy.trim()
  }
  if (env.EGO_ISOLATE_SPACES === undefined && cfg?.isolateSpaces !== undefined) {
    env.EGO_ISOLATE_SPACES = cfg.isolateSpaces ? '1' : '0'
  }
  // ── R1: point the runtime at the ACTIVATED CDP target ───────────────────
  // `resolveEgoEnv` stays synchronous (every spawn site calls it inline), so
  // it reads the attach cache that the host refreshes whenever settings
  // change — see the `triggerCdpRefresh` wiring in apply(). The cache, not
  // this function, owns the probe; this function only applies the decision.
  const decision = decideCdpAttach(cfg)
  delete env.EGO_LINUX_CDP_MANAGED
  if (decision.kind === 'inject') {
    env[EGO_LINUX_CDP_URL] = decision.wsUrl
    // Use the probe's launch provenance. A user-supplied loopback endpoint
    // is still an external browser.
    const { endpointSource } = defaultAttachCache.get()
    if (endpointSource === 'local' || endpointSource === 'local-launch' || endpointSource === 'local-fallback') {
      env.EGO_LINUX_CDP_MANAGED = '1'
    }
  }
  // ── R4: cursor HUD material (drawn into screenshots by the runtime) ─────
  if (env.EGO_LINUX_CURSOR === undefined && cfg?.cursorHud !== undefined) {
    env.EGO_LINUX_CURSOR = cfg.cursorHud ? '1' : '0'
  }
  if (env.EGO_LINUX_CURSOR_NAME === undefined && typeof cfg?.cursorName === 'string' && cfg.cursorName !== '') {
    env.EGO_LINUX_CURSOR_NAME = cfg.cursorName
  }
  return applyDialogPolicy(env, dialogPolicy)
}

// ── egress Phase 4 / task_4.3: doctor 的两行体检 ────────────────────────────
/**
 * 「托管浏览器现在到底走不走代理」——一句话说清，含**来源**。
 *
 * doctor 的价值在于回答「我以为配了，为什么没生效」。所以这行必须同时给出：
 * 生效值、来源（settings / 用户环境变量 / 都没配）、以及"下次冷启动生效"这个时间点。
 * 用户环境变量覆盖设置是**有意**的逃生门（与 chromePath / chromeArgs 同一条规则），
 * 但覆盖发生时必须喊出来，否则设置面板上那个值看起来像被吃掉了。
 */
/**
 * cookie-proxy（rc.22 / task_4.5）：代理组与 cookie 库的两三行体检。
 *
 * 纯函数：doctor 与单测共用同一段文案，避免「doctor 说的」和「测试验的」分叉。
 * 只报事实（配置值 / 缓存判定 / 库体量与路径），**从不**带 cookie 值。
 */
export function proxyGroupDoctorLines(
  cfg: { proxyGroup?: readonly string[]; proxyMode?: 'auto' | 'proxy' | 'direct'; proxyProbeTimeoutMs?: number },
  cached: readonly { raw: string; verdict: string; overseas: { verdict: string } }[] | null,
  vault?: { domains: number; cookies: number; path: string } | { error: string },
): string[] {
  const lines: string[] = []
  if (vault !== undefined) {
    lines.push('error' in vault
      ? `cookie vault: unreadable (${vault.error})`
      : `cookie vault: ${vault.domains} domain(s) / ${vault.cookies} cookie(s) at ${vault.path}`)
  }
  const group = (cfg.proxyGroup ?? []).map((raw) => String(raw ?? '').trim()).filter((raw) => raw !== '')
  const mode = cfg.proxyMode ?? 'auto'
  const timeout = cfg.proxyProbeTimeoutMs ?? 3000
  const cachedText = cached === null
    ? 'not probed (bcdp_proxy op=probe)'
    : cached.length === 0
      ? 'no candidates'
      : cached.map((row) => `${row.raw}=${row.verdict}`).join(', ')
  lines.push(`proxy group: ${group.length === 0 ? '(empty → direct)' : group.join(', ')} | mode=${mode} timeout=${timeout}ms | ${cachedText}`)
  const overseas = cached === null ? null : cached.find((row) => row.overseas.verdict === 'ok')
  lines.push(
    'proxy active(overseas): ' + (overseas
      ? overseas.raw
      : mode === 'direct'
        ? 'direct (proxyMode=direct)'
        : group.length === 0
          ? 'direct (no group)'
          : 'none usable — offshore engines will fail or degrade'),
  )
  return lines
}

export function describeBrowserProxy(cfg: { browserProxy?: string }, env: NodeJS.ProcessEnv = process.env): string {
  const configured = typeof cfg.browserProxy === 'string' ? cfg.browserProxy.trim() : ''
  const rawEnv = typeof env.EGO_LINUX_PROXY === 'string' ? env.EGO_LINUX_PROXY.trim() : ''
  const fromEnv = rawEnv !== '' ? rawEnv : undefined
  const fromCfg = configured !== '' ? configured : undefined
  const effective = fromEnv ?? fromCfg
  if (effective === undefined) {
    return 'browser proxy: (direct) — nothing configured; --proxy-server in chromeArgs is filtered on purpose, '
      + 'set the browserProxy field (or EGO_LINUX_PROXY) to route the managed browser'
  }
  const source = fromEnv === undefined
    ? 'settings'
    : fromCfg !== undefined && fromCfg !== fromEnv
      ? `user env EGO_LINUX_PROXY, OVERRIDES settings ${fromCfg}`
      : 'user env EGO_LINUX_PROXY'
  // 1.22.0: --proxy-server accepts socks5:// natively, so a socks entry is a
  // supported configuration rather than a typo. Say WHICH protocol is in play,
  // because the failure modes differ (a socks5 proxy with credentials passes our
  // probe but cannot authenticate through Chromium).
  const scheme = proxySchemeOf(effective)
  const protocol = scheme === 'socks5h' ? 'SOCKS5 (remote DNS)' : scheme === 'socks5' ? 'SOCKS5' : scheme.toUpperCase()
  const credentialNote = /@/.test(effective) && scheme !== 'http'
    ? ' — WARNING: Chromium ignores userinfo in --proxy-server, so the credentials will NOT be sent and the browser cannot authenticate'
    : ''
  return `browser proxy: ${effective} (source: ${source}) → --proxy-server (${protocol}) + loopback/private bypass on the next browser cold start${credentialNote}`
}

/**
 * 从 ctx 上取回 quick-search 服务（doctor 专用）。
 *
 * 为什么不去闭包里抓 createQuickSearchService() 的实例：provide() 发生在 apply()，
 * 而工具注册在另一个作用域里。走 ctx 是**唯一**诚实的方式——服务没 provide 时说明宿主
 * 面真的不存在，此时 doctor 应该报「拿不到」，而不是凭空显示三行停摆的槽。
 * 形状校验也在这里做：旧版宿主可能 provide 一个字段更少的实现（契约只增不改，但 doctor
 * 不能假设），形状不符就当「没有」。
 */
export function quickSearchServiceFrom(ctx: unknown): import('./quick-search-service.ts').QuickSearchService | undefined {
  const get = (ctx as { get?: (name: string) => unknown } | null | undefined)?.get
  if (typeof get !== 'function') return undefined
  let svc: unknown
  try {
    svc = get.call(ctx, QUICK_SEARCH_SERVICE_NAME)
  } catch {
    return undefined
  }
  const candidate = svc as { pool?: unknown; slot?: unknown; revertAfterSuccesses?: unknown } | undefined
  if (!candidate || typeof candidate.pool !== 'function' || typeof candidate.slot !== 'function') return undefined
  if (typeof candidate.revertAfterSuccesses !== 'number') return undefined
  return svc as import('./quick-search-service.ts').QuickSearchService
}
/**
 * doctor 的两行 egress 体检合在一起（browser proxy / quick-search slots）。
 *
 * 单独成一函数而不是在 doctor 里连写两行：这样「体检内容」可以被测，doctor 里只剩一次调用，
 * 而 tsc 保证那次调用的入参形状。ctx 只用来取服务——见 quickSearchServiceFrom。
 */
export async function egressDoctorLines(
  cfg: { browserProxy?: string },
  ctx: unknown,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string[]> {
  const svc = quickSearchServiceFrom(ctx)
  return [
    describeBrowserProxy(cfg, env),
    svc ? await describeQuickSearchPool(svc) : 'quick-search slots: (browser-quick-search service not provided on this host)',
  ]
}
/**
 * R3 — the resolved obscura font value, in the doctor.
 *
 * The failure this line exists for: the user sets `obscuraFontDir`, forgets that
 * these fields are volatile (no cold start = no new serve), and concludes the flag
 * does nothing. Reporting the RESOLVED value (dirs vs off vs unresolved vs
 * "your obscuraArgs won") makes "did it actually take?" answerable without reading
 * source or re-deriving the platform table in your head.
 */
export function obscuraFontLine(
  cfg: { obscuraFontDir?: string; obscuraArgs?: string },
  probe: FontProbe = { platform: process.platform, env: process.env, exists: existsSync },
): string {
  return describeObscuraFonts(resolveObscuraFontPlan(cfg.obscuraFontDir, probe, cfg.obscuraArgs))
}
/**
 * The doctor's version of the same line (array-shaped, because doctor lines are
 * a flat list). ONE formatter serves both surfaces: 1.25.0 fixed the wording
 * once ("resolved value, not the configured string"), and a status that answers
 * with a different sentence would be a brand-new support question.
 */
export function obscuraFontDoctorLines(
  cfg: { obscuraFontDir?: string; obscuraArgs?: string },
  probe: FontProbe = { platform: process.platform, env: process.env, exists: existsSync },
): string[] {
  return [obscuraFontLine(cfg, probe)]
}
/**
 * 实例池逐槽状态：**含没在跑的槽**（doctor 要的恰恰是"为什么它没跑/为什么还开着"）。
 *
 * 键面 = 固定两槽（direct / proxy，恒定报出，stopped 也报）+ 池里出现的 engine:<id> 槽
 * （那些是调用方临时建的，只有真起过才存在于内存/磁盘）。顺序固定，便于贴进 issue 对比。
 */
export async function describeQuickSearchPool(
  svc: Pick<import('./quick-search-service.ts').QuickSearchService, 'pool' | 'slot' | 'revertAfterSuccesses'>,
): Promise<string> {
  const pool = svc.pool()
  const keys: string[] = ['direct', 'proxy']
  for (const s of pool.slots) if (!keys.includes(s.key)) keys.push(s.key)
  const rows: string[] = []
  for (const key of keys) {
    const st = await svc.slot(key as Parameters<typeof svc.slot>[0])
    if (st.state === 'stopped') {
      // 引擎槽只在真起过之后才有意义；stopped 的引擎槽只报"曾经有记录"，
      // 否则 doctor 会被一堆从未使用过的键刷屏。
      if (key === 'direct' || key === 'proxy') rows.push(`${key}: stopped`)
      continue
    }
    const exit = st.proxy === '' ? 'direct' : st.proxy
    rows.push(
      `${key}: ${st.state} pid=${st.pid} port=${st.port} egress=${exit}`
      + (st.headless ? '' : ` (headed; ${st.successStreak}/${svc.revertAfterSuccesses} successful calls → auto-revert)`),
    )
  }
  return `quick-search slots: ${pool.running ? `${pool.slots.length} running` : 'none running'} | ${rows.join(' · ')}`
}

/**
 * The channel that owns routing right now: `resolveEffectiveLink` over the
 * CURRENT config (activation first, sequence order as the visible fallback),
 * plus the attach cache SCOPED to that link. After any links event
 * (enable/activation toggle, reorder, add, remove) the async refresh may still
 * be probing; a cache row describing the PREVIOUS owner must not leak its
 * linkKind/cliPath/wsUrl into the new channel's spawn decisions.
 */
export function effectiveChannel(cfg: Partial<ResolvedConfig>): { effective: EffectiveLink | null; attach: AttachState } {
  const effective = resolveEffectiveLinkForConfig(cfg.links ?? [], cfg)
  const form = windowFormOf(cfg)
  const live = defaultAttachCache.get()
  // `cdpMode=local` — the cache row belongs to the MANAGED LAUNCHER, not to any
  // link in the sequence: `refreshAttach` writes it with `targetId: ''` on
  // purpose (there is no activated target in this mode). Filtering it through
  // `attachMatchesLink` would drop it on BOTH counts (no effective link → the
  // ternary short-circuits to an empty state; even with one, `'' !== link.id`),
  // which is how the launcher's ready endpoint never reached the runtime.
  if ((cfg.cdpMode ?? 'auto') === 'local') {
    return { effective, attach: form === null ? live : { ...live, windowForm: form } }
  }
  const attach = effective && attachMatchesLink(live, effective.link) ? live : emptyAttachState()
  return { effective, attach: form === null ? attach : { ...attach, windowForm: form } }
}

/**
 * The window form routing answers for right now (P1-C / T9 observability).
 *
 * Split mode names it from the resolution (`EffectiveLink.form`); local mode
 * derives it from what the launcher will actually spawn. `auto` headless mode
 * is decided at spawn time by display detection, so it reports NOTHING instead
 * of guessing - a wrong form here would be a wrong claim about a window. The
 * local `headless-shell` form needs the opt-in: the launcher consults
 * `headlessShell` only for a headless spawn, so a windowless mode without it
 * is the ordinary `headless` form, not the kernel.
 */
export function windowFormOf(cfg: Partial<ResolvedConfig>): WindowForm | null {
  if ((cfg.cdpMode ?? 'auto') === 'local') {
    if (windowFormRuntimeOverride !== undefined) return windowFormRuntimeOverride
    if (cfg.headlessMode === 'headed') return 'headed'
    if (cfg.headlessMode === 'headless') return cfg.headlessShell === true ? 'headless-shell' : 'headless'
    return null
  }
  return resolveEffectiveLinkForConfig(cfg.links ?? [], cfg)?.form ?? null
}

/**
 * Read the attach decision for the CURRENTLY configured mode/activation.
 * Pure over (cfg, cache) — the decision table itself lives in cdp-targets.ts.
 */
export function decideCdpAttach(cfg: Partial<ResolvedConfig>): AttachDecision {
  const { effective, attach } = effectiveChannel(cfg)
  return decideAttach({
    mode: cfg?.cdpMode ?? 'auto',
    hasActive: effective !== null,
    status: attach.status,
    wsUrl: attach.wsUrl,
    code: attach.code,
    message: attach.message,
    allowLocalFallback: Boolean(cfg?.allowLocalFallback),
    // Config is the source of truth for the remote switch — the cache copy can
    // lag one refresh behind a toggle.
    remoteDisabled: cfg?.remoteEnabled === false,
    // The decision table reads runtime FACTS (does this channel own its
    // browser? does it hand over an endpoint to inject?), never a kind: the
    // effective channel decides, and a stale cache row from a previous owner
    // must not.
    ...(effective
      ? {
          ownsBrowser: runtimeOfLink(effective.link)?.ownsUserBrowser === true,
          injectsEndpoint: runtimeOfLink(effective.link)?.injectsEndpoint === true,
        }
      : {}),
    // M0.9 launcher (stage 2b) is wired: an authorized fallback launches a
    // managed local browser inside refreshAttach (async path), so the sync
    // decision table just needs to know the capability exists.
    localLauncherReady: true,
  })
}

/**
 * Gating helper for every browser-driving spawn. Returns a human-readable
 * reason when the call must NOT reach the runtime, or null when it may
 * proceed. `local` decisions always pass: that is the explicit escape hatch
 * the user asked for.
 */
export function cdpAttachError(cfg: Partial<ResolvedConfig>): string | null {
  const decision = decideCdpAttach(cfg)
  if (decision.kind === 'error') return `${decision.code}: ${decision.message}`
  return null
}
function describeStderr(stderr: string): string {
  const tail = stderr.trim()
  return tail === ''
    ? ''
    : `\n--- ego-browser stderr (tail) ---\n${tail.slice(-2000)}`
}
function describeSpawnFailure(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  if (
    /ENOENT|spawn .* ENOENT|not found|could not load|cannot find module/i.test(
      msg,
    )
  ) {
    return (
      'ego-browser CLI could not be started. For the vendored runtime, make sure a Chrome/Chromium is reachable (PATH, or set EGO_LINUX_CHROME; root users need a --no-sandbox wrapper, see AGENTS.md). To use an official host instead, set egoBin to your `ego-browser` command. ' +
      msg
    )
  }
  return `failed to start ego-browser: ${msg}`
}
/**
 * Error signatures that indicate a TRANSIENT browser cold-start / channel
 * not-yet-ready problem rather than a real defect. The bundled runtime host is a
 * single persistent Chromium that cold-starts on the first tool call of a
 * session; a probe that arrives while the DevTools/CDP channel is still
 * coming up can fail with one of these. Such failures are safe to retry
 * briefly (the browser keeps warming up in the background). Anything else
 * must pass through immediately — never mask a genuine error.
 */
const COLD_START_SIGNS = [
  /CDP channel is not open/i,
  /DevTools.*(port|timeout|active)/i,
  /could not connect to/i,
  /browser (was |is )?not (reachable|running|ready)/i,
  /target.*(closed|not found|detached|crashed)/i,
  /ECONNREFUSED/i,
]
function isColdStartError(message: string): boolean {
  return COLD_START_SIGNS.some((re) => re.test(message))
}
interface WarmupResult {
  ok: boolean
  error?: string
  value?: unknown
  stdout: string
  stderr: string
}
/**
 * Run `fn` (a per-call `ego-browser` spawn) up to `tries` times with a short
 * backoff, retrying ONLY when the failure matches a transient cold-start
 * signature. Real errors return on their first occurrence so they are never
 * masked. Each retry re-spawns a fresh process, which is exactly what lets a
 * warmed-up browser connect on a later attempt.
 */
async function withWarmupRetry(fn: () => Promise<WarmupResult>, { tries = 3, baseDelayMs = 600 }: { tries?: number; baseDelayMs?: number } = {}): Promise<WarmupResult> {
  let last: WarmupResult | undefined
  for (let i = 0; i < tries; i++) {
    const result = await fn()
    if (result.ok || !isColdStartError(result.error ?? '')) {
      return result
    }
    last = result
    if (i < tries - 1) {
      await new Promise((resolve) =>
        setTimeout(resolve, baseDelayMs * (i + 1)),
      )
    }
  }
  return last!
}
/**
 * Run an ego script, recovering once from a stale space pointer: a browser
 * restart wipes the runtime's space table, so the tracker's remembered numeric
 * id dangles and the runtime hard-fails with "task space not found: N".
 * Reset the tracker to the space's name (useOrCreate recreates it) and retry.
 */
/**
 * Idle reaper decision (issue #47), pure for tests. Reaps only when the
 * feature is on AND at least one bcdp_* call has ever happened (a never-used
 * browser is not running anyway).
 * @internal exported for tests
 */
export function shouldReapBrowser(nowMs: number, lastActivityMs: number, idleTimeoutMin: number): boolean {
  if (!(idleTimeoutMin > 0) || !(lastActivityMs > 0)) return false
  return nowMs - lastActivityMs > idleTimeoutMin * 60_000
}

/**
 * Pop the agent browser out as a REAL visible window (issue #51). The
 * runtime's `--open` subcommand replaces a headless instance with a headed
 * one on the same profile (tabs restore) or just raises the existing window.
 * `--open` is on the runtimeArgs blocklist only because USER-supplied args
 * must not steal the window — here it is an explicit user action from the
 * watch panel. --open stops+relaunches when headless, so give it real time.
 */
async function openAgentWindow(ctx: EgoContext, cfg: EgoRuntimeConfig): Promise<{ ok: boolean; error?: string }> {
  try {
    const gate = cdpAttachError(cfg)
    if (gate) return { ok: false, error: gate }
    // R4/F11 — an `ego-cli` link drives the ego lite window the user already
    // has open and can see. There is no headless instance to pop out, and the
    // native CLI does not implement `--open`. Succeed explicitly (with a log)
    // instead of spawning a command that would fail.
    if (effectiveChannel(cfg).effective?.link.kind === EGO_CLI_KIND) {
      ctx.logger?.info?.('dsh-browser-cdp: ego-cli: browser already visible, skipping --open')
      return { ok: true }
    }
    const handle = ctx.subprocess.spawn({
      argv: [...cfg.egoArgvPrefix, '--open'],
      cwd: process.cwd(),
      env: resolveEgoEnv(cfg),
      stdio: {
        stdin: { data: '' },
        stdout: { maxBytes: 4096 },
        stderr: { maxBytes: 4096 },
      },
      graceMs: 25_000,
    })
    const outcome = await handle.done
    if (outcome.exitCode !== 0) {
      const stderr = readAll(handle.collected.stderr).trim()
      return { ok: false, error: stderr || `ego-browser --open exited with code ${outcome.exitCode}` }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: describeSpawnFailure(err) }
  }
}

// ── 1.22.0 F2/F3: runtime launch-shape switch ──────────────────────────────
/**
 * Runtime override of the launch shape (1.22.0).
 *
 * Why an in-process variable instead of writing the config: a shape switch is a
 * SESSION-level intent ("I want to look at this page now"), not a preference.
 * Persisting it would silently rewrite the user's setting on every handoff and
 * survive a restart the user never asked to change. Reset on unmount, so a hot
 * reload or a restart returns to whatever `localHeadless` says.
 *
 * One value, not one per session: the managed Chromium is a singleton, so there
 * is exactly one launch shape to describe. When spaces are not isolated, a
 * switch therefore affects every session watching that browser — which is why
 * every switch result carries `affectsOtherSessions`.
 */
let headlessRuntimeOverride: boolean | undefined

/**
 * T10 — the FORM the model switched to, kept BESIDE the boolean.
 *
 * `headless` and `headless-shell` are the same boolean and a different binary,
 * so the boolean cannot carry the form. Both overrides are set and cleared
 * together; `windowFormOf` and the launcher env read this one.
 */
let windowFormRuntimeOverride: WindowForm | undefined

/** @internal exported for tests */
export function setWindowFormRuntimeOverride(value: WindowForm | undefined): void {
  windowFormRuntimeOverride = value
}

/** @internal exported for tests */
export function getWindowFormRuntimeOverride(): WindowForm | undefined {
  return windowFormRuntimeOverride
}

/** @internal exported for tests */
export function setHeadlessRuntimeOverride(value: boolean | undefined): void {
  headlessRuntimeOverride = value
}
/** @internal exported for tests */
export function getHeadlessRuntimeOverride(): boolean | undefined {
  return headlessRuntimeOverride
}
/** Back to the configured value (mount / unmount); never writes the config file. */
export function resetHeadlessRuntimeOverride(): void {
  headlessRuntimeOverride = undefined
  windowFormRuntimeOverride = undefined
}

/**
 * The launch shape the NEXT spawn will use, in priority order:
 *   1. no display server → headless, always (there is nowhere to draw a window);
 *   2. the runtime override → the shape the model switched to in this session;
 *   3. the resolved config → `localHeadless` (headlessMode folded to a boolean).
 */
export function effectiveLocalHeadless(
  cfg: Pick<EgoRuntimeConfig, 'localHeadless'>,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (isHeadlessDetected(platform, env)) return true
  return headlessRuntimeOverride ?? cfg.localHeadless === true
}

/**
 * Why the instance is being promoted to a visible window. `captcha` (T11) is
 * the only reason discovered from the PAGE rather than requested by the model:
 * a challenge the agent itself can see but cannot solve.
 */
export type HumanStepReason = 'wait_for_human' | 'handoff' | 'captcha'

/**
 * R2 decision (pure, so the "auto promotes exactly once" contract is testable
 * without a browser): promote on a human step only when
 *   - the CONFIGURED mode is `auto` (an explicit headless/headed pin is never
 *     overridden — the user said what they want),
 *   - `autoHeadedOnHuman` is on,
 *   - the instance is currently headless, and
 *   - a display exists to draw the window on.
 *
 * "Exactly once" falls out of the state, not a flag: the promotion sets the
 * runtime override to headed, after which `effectiveLocalHeadless` is false and
 * the next human step answers `promote: false`.
 */
export function shouldPromoteOnHumanStep(
  cfg: Pick<EgoRuntimeConfig, 'headlessMode' | 'localHeadless' | 'autoHeadedOnHuman'>,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (cfg.autoHeadedOnHuman !== true) return false
  if (cfg.headlessMode !== 'auto') return false
  if (isHeadlessDetected(platform, env)) return false
  return effectiveLocalHeadless(cfg, platform, env) === true
}

/**
 * R2 — promote the managed instance to a visible window before a human step.
 *
 * Never throws and never blocks the human step on a failure: a browser that is
 * ALREADY headless-and-unpromotable means the user simply cannot see the page,
 * which is worth a log line and a `promoted:false` in the result, not a failed
 * handoff. `openWindow` is injectable so the "called exactly once" contract can
 * be unit-tested without spawning anything.
 */
export async function maybeUpgradeToHeaded(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  reason: HumanStepReason,
  openWindow: (ctx: EgoContext, cfg: EgoRuntimeConfig) => Promise<{ ok: boolean; error?: string }> = openAgentWindow,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Promise<{ promoted: boolean; skipped?: string; error?: string }> {
  if (!shouldPromoteOnHumanStep(cfg, platform, env)) {
    const skipped = cfg.autoHeadedOnHuman !== true
      ? 'autoHeadedOnHuman is off'
      : cfg.headlessMode !== 'auto'
        ? `headlessMode is ${cfg.headlessMode}`
        : isHeadlessDetected(platform, env)
          ? 'no display to draw a window on'
          : 'already headed'
    return { promoted: false, skipped }
  }
  const opened = await openWindow(ctx, cfg)
  if (!opened.ok) {
    ctx.logger?.info?.(`dsh-browser-cdp: ${reason}: could not promote to headed: ${opened.error ?? 'unknown error'}`)
    return { promoted: false, error: opened.error ?? 'could not open a window' }
  }
  setHeadlessRuntimeOverride(false)
  ctx.logger?.info?.(`dsh-browser-cdp: ${reason}: promoted the managed browser to a visible window (auto + autoHeadedOnHuman)`)
  return { promoted: true }
}

/**
 * T12 (P1-D) — the tools that carry an explicit `headed?: boolean`.
 *
 * Deliberately the 12 that a human actually LOOKS AT or VERIFIES. Every other
 * tool keeps its schema free of the flag: an instance promoted for a call nobody
 * watches is a window that steals focus for nothing, and the schema bytes are
 * paid by every request. `bcdp_space` already carries `headed` for `op=window`
 * (the legacy form switch), so the gate below never re-interprets it.
 */
export const HEADED_GATED_TOOLS: readonly string[] = [
  'bcdp_navigate',
  'bcdp_snapshot',
  'bcdp_screenshot',
  'bcdp_read_element',
  'bcdp_click',
  'bcdp_fill',
  'bcdp_key',
  'bcdp_scroll',
  'bcdp_captcha',
  'bcdp_page_info',
  'bcdp_wait_for_human',
]

/** The shared `headed` parameter spec (one object, so the wording cannot drift). */
export const headedParam = {
  type: 'boolean' as const,
  description: 'Visible window: promote the managed browser before this call (idempotent; overrode:"headless" when pinned).',
}

/**
 * D1 decision, made pure so the shape can be tested without a browser: an
 * EXPLICIT `headed:true` is the human's own request, so it outranks every
 * setting that only governs IMPLICIT promotion (`autoHeadedOnHuman=false`),
 * and it overrides a pinned `headlessMode` while SAYING SO (`overrode`).
 *
 * It still cannot conjure a display, cannot re-promote an already-headed
 * instance, and has nothing to do on a channel that is already visible.
 */
export function shouldPromoteExplicitly(
  cfg: Pick<EgoRuntimeConfig, 'headlessMode' | 'localHeadless'>,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): { promote: boolean; skipped?: string; overrode?: 'headless' } {
  if (isHeadlessDetected(platform, env)) return { promote: false, skipped: 'no display to draw a window on' }
  if (effectiveLocalHeadless(cfg, platform, env) !== true) return { promote: false, skipped: 'already headed' }
  return { promote: true, ...(cfg.headlessMode === 'headless' ? { overrode: 'headless' as const } : {}) }
}

export type ExplicitHeadedReceipt = { promoted: boolean; skipped?: string; overrode?: 'headless' }

type OpenWindowFn = (ctx: EgoContext, cfg: EgoRuntimeConfig) => Promise<{ ok: boolean; error?: string }>

/**
 * Promote for an explicit `headed:true`. Never throws: a window that cannot be
 * opened degrades to `{promoted:false, skipped}` — the call still runs, exactly
 * like the human-step path (a failed promotion is worth a log line, not a
 * failed tool call).
 */
export async function promoteExplicitly(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  openWindow: OpenWindowFn = openAgentWindow,
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): Promise<ExplicitHeadedReceipt> {
  if (effectiveChannel(cfg).effective?.link.kind === EGO_CLI_KIND) {
    return { promoted: false, skipped: 'ego-cli: the window is already visible' }
  }
  const decision = shouldPromoteExplicitly(cfg, platform, env)
  if (!decision.promote) return { promoted: false, skipped: decision.skipped }
  const opened = await openWindow(ctx, cfg)
  if (!opened.ok) {
    ctx.logger?.info?.(`dsh-browser-cdp: explicit headed: could not promote: ${opened.error ?? 'unknown error'}`)
    return { promoted: false, skipped: opened.error ?? 'could not open a window' }
  }
  setHeadlessRuntimeOverride(false)
  ctx.logger?.info?.('dsh-browser-cdp: explicit headed: promoted the managed browser to a visible window')
  return { promoted: true, ...(decision.overrode ? { overrode: decision.overrode } : {}) }
}

/**
 * The decorator (D1, T12): promote on an explicit request, then run the call,
 * and put the receipt in the result so the model can tell "I asked for a window"
 * from "a window was already there". Calls without `headed:true` are untouched
 * — no extra branch on the hot path, no promotion for an invisible call.
 */
export function withHeadedGate<
  A extends Record<string, unknown>,
  R,
>(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  handler: (args: A, exec: never) => Promise<R>,
  deps: { openWindow?: OpenWindowFn; platform?: NodeJS.Platform; env?: NodeJS.ProcessEnv } = {},
): (args: A, exec: never) => Promise<R | (R & ExplicitHeadedReceipt)> {
  return async (args: A, exec: never) => {
    if (args.headed !== true) return handler(args, exec)
    const receipt = await promoteExplicitly(ctx, cfg, deps.openWindow, deps.platform, deps.env)
    const out = await handler(args, exec)
    if (out === null || typeof out !== 'object' || Array.isArray(out)) return out
    return {
      ...(out as Record<string, unknown>),
      promoted: receipt.promoted,
      ...(receipt.skipped ? { promoteSkipped: receipt.skipped } : {}),
      ...(receipt.overrode ? { overrode: receipt.overrode } : {}),
    } as R & ExplicitHeadedReceipt
  }
}

/**
 * Registration-time gate: give a listed tool the shared `headed` parameter and
 * wrap its `execute`. Done on a COPY so the original handle (and the unit tests
 * that inspect it) keep the shape they were built with.
 */
export function gateToolForHeaded(ctx: EgoContext, cfg: EgoRuntimeConfig, tool: ToolHandle): ToolHandle {
  const name = String((tool as { name?: unknown }).name ?? '')
  if (!HEADED_GATED_TOOLS.includes(name)) return tool
  const original = tool as unknown as {
    parameters?: Record<string, unknown>
    execute?: (args: Record<string, unknown>, exec: never) => Promise<unknown>
  }
  const execute = original.execute
  if (typeof execute !== 'function') return tool
  return {
    ...(tool as unknown as Record<string, unknown>),
    parameters: { ...(original.parameters ?? {}), headed: headedParam },
    execute: withHeadedGate(ctx, cfg, execute.bind(original)),
  } as unknown as ToolHandle
}

/** Anything that is not a real page. Restoring one of these is pointless. */
const isBlankPageUrl = (url: string): boolean =>
  url === '' || /^(about:|chrome:|chrome-extension:|edge:|devtools:|data:)/.test(url)

/** The URL the given space currently shows, or '' when there is no live page. */
async function readSpaceUrl(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  space: string | number,
  exec: ExecLike = {},
): Promise<string> {
  const script =
    `${useSpace(space)}` +
    `let __u = ''\n` +
    `try { const __i = await page.info(); __u = String(__i?.url ?? '') } catch {}\n` +
    `console.log('${SENTINEL}' + JSON.stringify({ ok: true, url: __u }))\n`
  const result = await runEgoScript(ctx.subprocess, script, exec, cfg, 20_000)
  if (!result.ok) return ''
  const payload = parseSentinel(mergeCliOutput({ stdout: result.stdout, stderr: result.stderr }))
  return typeof payload?.url === 'string' ? payload.url : ''
}

/** Reopen `url` in the given space; returns whether a live page reported back. */
async function reopenSpaceUrl(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  space: string | number,
  url: string,
  exec: ExecLike = {},
): Promise<boolean> {
  const script =
    `${useSpace(space)}${ensureRealTab()}` +
    `await page.goto(${j(url)}, { wait: true, timeout: 20000 })\n` +
    `const __i = await page.info()\n` +
    `console.log('${SENTINEL}' + JSON.stringify({ ok: true, url: String(__i?.url ?? '') }))\n`
  const result = await runEgoScript(ctx.subprocess, script, exec, cfg, 30_000)
  if (!result.ok) return false
  const payload = parseSentinel(mergeCliOutput({ stdout: result.stdout, stderr: result.stderr }))
  return payload?.ok === true
}

/** Graceful `--stop` of the managed instance (the same paths the idle reaper uses). */
async function stopManagedBrowser(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
): Promise<{ ok: boolean; error?: string }> {
  // Two managed shapes exist and they are stopped differently: a chrome-DIRECT
  // launch (cdpMode=local, launcher.json) is ours by pid, while the ego runtime
  // is asked to close itself. The reaper already has this exact pairing; reuse
  // it instead of inventing a third stop path.
  let stoppedSomething = false
  try {
    const { localBrowserInfo, stopLocalBrowser } = await import('./cdp/launcher.ts')
    if (await localBrowserInfo()) {
      await stopLocalBrowser()
      stoppedSomething = true
    }
  } catch { /* launcher stop is best-effort — fall through to the runtime --stop */ }
  try {
    const handle = ctx.subprocess.spawn({
      argv: [process.execPath, cfg.egoBin, '--stop'],
      cwd: process.cwd(),
      env: resolveEgoEnv(cfg),
      stdio: {
        stdin: { data: '' },
        stdout: { maxBytes: 2048 },
        stderr: { maxBytes: 2048 },
      },
      graceMs: 20_000,
    })
    const outcome = await handle.done
    if (outcome.exitCode === 0) return { ok: true }
    const stderr = readAll(handle.collected.stderr).trim()
    // A non-zero --stop with nothing to stop (no state file) is not a failure:
    // the requested shape is already the effective one.
    if (!stoppedSomething && /no (?:running )?browser|not running|ENOENT/i.test(stderr)) {
      return { ok: true }
    }
    return { ok: false, error: stderr || `ego-browser --stop exited with code ${outcome.exitCode}` }
  } catch (err) {
    if (stoppedSomething) return { ok: true }
    return { ok: false, error: describeSpawnFailure(err) }
  }
}

export interface SwitchBrowserModeOptions {
  /** true = visible window, false = headless. Kept for callers from 1.21-1.33. */
  headed?: boolean
  /**
   * T10 — the shape to switch to, named with all three window forms. When both
   * `form` and `headed` are given, `form` wins and the result reports
   * `overrode: 'headed'` so a caller can see its boolean was not obeyed.
   */
  form?: WindowForm
  /** Task space whose current URL is restored after the switch (default: active). */
  space?: string | number
}

export interface SwitchBrowserModeResult {
  ok: boolean
  headed: boolean
  /** T10 — the form the switch settles on (the three-value answer). */
  form: WindowForm
  /** Set only when `form` and `headed` disagreed; `form` won. */
  overrode?: 'headed'
  /** false when the instance already had the requested shape. */
  changed: boolean
  /** Effective headless flag BEFORE the switch. */
  previousHeadless: boolean
  /** true when the pre-switch URL is live again (either restored or kept). */
  reopen: boolean
  reopenedUrl: string
  /** Managed instance is shared unless isolateSpaces is on. */
  affectsOtherSessions: boolean
  /** Headless means software rendering: the watch panel may still show old frames. */
  framesMayLag: boolean
  skipped?: string
  error?: string
  hint?: string
}

/**
 * T10 — fold the two request shapes into one decision, purely.
 *
 * `form` (three values) is the 1.34 shape; `headed` is kept because every
 * pre-1.34 caller sends it. When both arrive `form` wins and `overrode` says
 * so — the point is that the caller can TELL its boolean was not obeyed, rather
 * than a silent preference. An unrecognised `form` is never up-cast into a
 * neighbour: it yields `form: null` and the switch refuses to guess.
 */
export function resolveSwitchRequest(opts: { headed?: boolean; form?: unknown }): {
  form: WindowForm | null
  overrode?: 'headed'
} {
  if (isWindowForm(opts.form)) {
    const disagreed = opts.headed !== undefined && (opts.headed === true) !== (opts.form === 'headed')
    return disagreed ? { form: opts.form, overrode: 'headed' } : { form: opts.form }
  }
  if (opts.form !== undefined && opts.form !== null) return { form: null }
  if (opts.headed === true) return { form: 'headed' }
  if (opts.headed === false) return { form: 'headless' }
  return { form: null }
}

/**
 * F3 — switch the managed browser between headless and headed AT RUNTIME.
 *
 * headed direction reuses the runtime's own `--open`, which replaces a headless
 * instance with a headed one on the same profile (the panic path #51 already
 * relies on). headless direction has no such subcommand: the instance is
 * stopped and the override makes the next attach relaunch it headless. In both
 * directions the page the space was showing is put back, because a shape switch
 * that loses the page is a switch nobody would use twice.
 */
export async function switchBrowserMode(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  opts: SwitchBrowserModeOptions,
  exec: ExecLike = {},
): Promise<SwitchBrowserModeResult> {
  const request = resolveSwitchRequest(opts)
  const previousForm = windowFormOf(cfg)
  const previousHeadless = effectiveLocalHeadless(cfg)
  if (request.form === null) {
    return {
      ok: false,
      headed: false,
      form: previousForm ?? 'headless',
      changed: false,
      previousHeadless,
      reopen: false,
      reopenedUrl: '',
      affectsOtherSessions: cfg.isolateSpaces !== true,
      framesMayLag: true,
      error: 'nothing was changed: pass form "headed" | "headless" | "headless-shell" (or headed:true|false)',
    }
  }
  const form = request.form
  const headed = form === 'headed'
  const space = opts.space !== undefined && opts.space !== '' ? opts.space : cfg.activeSpace
  const result: SwitchBrowserModeResult = {
    ok: true,
    headed,
    form,
    ...(request.overrode !== undefined ? { overrode: request.overrode } : {}),
    changed: false,
    previousHeadless,
    reopen: false,
    reopenedUrl: '',
    affectsOtherSessions: cfg.isolateSpaces !== true,
    framesMayLag: !headed,
  }
  // A channel that drives a browser we did not launch (ego-cli, tabbit, an
  // obscura serve) owns its own launch shape; there is nothing here to switch.
  const link = resolveEffectiveLinkForConfig(cfg.links, cfg)?.link
  const runtime = runtimeOfLink(link)
  if (runtime?.channel.egoRuntime === false) {
    return {
      ...result,
      skipped: `${link?.kind ?? 'this'} channel drives a browser we do not launch — its launch shape is not ours to change`,
      framesMayLag: false,
    }
  }
  // headless → headless-shell is a BINARY change on an already-headless
  // instance, so the boolean alone cannot call it a no-op.
  const sameShape = previousForm !== null
    ? previousForm === form
    : result.previousHeadless === !headed && form !== 'headless-shell'
  if (sameShape) {
    return { ...result, hint: `already ${form}` }
  }
  if (headed && isHeadlessDetected()) {
    return {
      ...result,
      ok: false,
      error: 'no DISPLAY / WAYLAND_DISPLAY on this host: there is no desktop to draw a visible window on',
    }
  }
  const beforeUrl = await readSpaceUrl(ctx, cfg, space, exec)
  if (headed) {
    const opened = await openAgentWindow(ctx, cfg)
    if (!opened.ok) return { ...result, ok: false, error: opened.error ?? 'could not open a window' }
    setHeadlessRuntimeOverride(false)
    setWindowFormRuntimeOverride('headed')
  } else {
    const stopped = await stopManagedBrowser(ctx, cfg)
    // Apply the override even on a failed stop: the browser may survive this
    // attempt but the next relaunch must still be headless.
    setHeadlessRuntimeOverride(true)
    setWindowFormRuntimeOverride(form)
    if (!stopped.ok) {
      return {
        ...result,
        ok: false,
        changed: false,
        error: stopped.error ?? 'could not stop the headed instance',
        hint: 'the switch is recorded — the next browser relaunch will be headless',
      }
    }
  }
  result.changed = true
  // Restore the page. The read itself cold-starts the browser in the headless
  // direction, so this is also what makes the new shape take effect NOW rather
  // than on the next unrelated tool call.
  if (!isBlankPageUrl(beforeUrl)) {
    const afterUrl = await readSpaceUrl(ctx, cfg, space, exec)
    if (afterUrl === beforeUrl) {
      result.reopen = true
      result.reopenedUrl = afterUrl
    } else {
      const reopened = await reopenSpaceUrl(ctx, cfg, space, beforeUrl, exec)
      result.reopen = reopened
      result.reopenedUrl = reopened ? beforeUrl : ''
    }
  }
  return result
}

/** @internal exported for tests */
export async function runWithStaleSpaceRetry(  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  exec: ExecLike,
  buildScript: () => string,
  graceOverrideMs?: number,
): Promise<WarmupResult> {
  let result = await withWarmupRetry(() => runEgoScript(ctx.subprocess, buildScript(), exec, cfg, graceOverrideMs))
  if (!result.ok && /task space not found: \d+/.test(result.error ?? '')) {
    cfg.spaceTracker.resetToName()
    result = await withWarmupRetry(() => runEgoScript(ctx.subprocess, buildScript(), exec, cfg, graceOverrideMs))
  }
  // A relaunched browser keeps the endpoint but mints a new browser id, so the
  // cached ws dead-ends. Re-probe the same links once and retry before failing.
  if (!result.ok && CDP_CONNECT_FAIL_RE.test(result.error ?? '')) {
    const refreshed = await cfg.refreshAttach?.()
    if (refreshed === true) {
      result = await withWarmupRetry(() => runEgoScript(ctx.subprocess, buildScript(), exec, cfg, graceOverrideMs))
    }
  }
  // Degraded ego-cli frame source self-heal: on a fresh Desktop start the mount
  // probe runs with cliProbeColdStart=false, so it does NOT launch the browser
  // and attach stays not-ready → the 3s CLI frame poller never starts. A real
  // tool call DOES launch the browser, but the success path never re-probes, so
  // the panel stays blank until a settings change. Nudge one re-probe here (the
  // same entry point that starts the poller), cooled down and only while the
  // poller is still off and no screencast ws owns the panel.
  if (result.ok) maybeKickCliPoller(cfg)
  return result
}

/** Last time we nudged a re-probe to start the degraded CLI frame poller. */
let lastCliPollerKick = 0
/**
 * Start the ego-cli 3s frame poller after a successful tool call when it failed
 * to start at mount (browser cold-started by the tool, not by the probe).
 * No-op for the screencast route (a resolved CDP ws serves frames itself) and
 * while the poller is already running. Coalesced to at most once per 5s so a
 * burst of tool calls cannot re-probe repeatedly.
 */
function maybeKickCliPoller(cfg: EgoRuntimeConfig): void {
  if (getAttachEndpoint() !== null) return
  if (getCliPollStatus().running) return
  const now = Date.now()
  if (now - lastCliPollerKick < 5000) return
  lastCliPollerKick = now
  // Fire-and-forget: triggerCdpRefresh() re-evaluates cliFrameActive and starts
  // the poller itself; the tool result must not wait on the probe.
  void cfg.refreshAttach?.()
}

/**
 * F — navigate self-heal. A page whose renderer/main thread is wedged makes
 * `page.goto`/`page.reload` hang until the subprocess times out, and the SAME
 * stuck target is re-selected on the next call, so a plain retry never helps.
 * This revives the tab FIRST (open a fresh blank target, then close the wedged
 * active one — order matters: closing last would trip the last-tab guard and
 * leave the dead tab in place), then retries buildScript exactly once.
 *
 * Hard cap is one revive: a second hung attempt is returned verbatim rather
 * than looping, so a genuine error is never masked by tab churn.
 * @internal exported for tests
 */
export const TAB_STUCK_RE = /no active tab|navigation (?:timed out|timeout)|page\.goto[\s\S]*timeout|timed out after \d+ms|net::ERR_|waiting for (?:document|load) timed out|TimeoutError|target closed|no dialog is showing[\s\S]*cdp request timed out: page\.enable/i

/**
 * A dead cached ws (the browser was relaunched behind the SAME endpoint) surfaces
 * as this one runtime message — see `runtime/ego-linux/src/transport.mjs`. It is
 * deliberately NOT folded into `TAB_STUCK_RE`: the fix is a re-probe of the link,
 * not a tab swap, so the two recoveries must stay distinguishable.
 */
export const CDP_CONNECT_FAIL_RE = /failed to connect to CDP endpoint/i

/** True when a failed run looks like a wedged/absent tab rather than a cold start. */
export function isTabStuckFailure(result: WarmupResult): boolean {
  const hay = `${result.error ?? ''}\n${result.stderr ?? ''}`
  return TAB_STUCK_RE.test(hay)
}

/** Heredoc that swaps the stuck target for a fresh blank one (see runWithTabRevive). */
function tabReviveScript(): string {
  return (
    `const __before = await browser.listTabs()\n` +
    `const __stuck = __before.find(t => t.active) ?? __before[0]\n` +
    `await browser.openOrReuseTab('about:blank', { wait: true, timeout: 8000 })\n` +
    `if (__stuck) { await browser.closeTab(__stuck.targetId) }\n` +
    `console.log('${SENTINEL}' + JSON.stringify({ ok: true, revived: true, closed: __stuck?.targetId ?? null }))\n`
  )
}

/**
 * @internal exported for tests. Returns the final WarmupResult plus what it
 * recovered from (null on the normal path, so the tool result always carries
 * a `recoveredFrom` field the model can see).
 */
export async function runWithTabRevive(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  exec: ExecLike,
  buildScript: () => string,
  graceOverrideMs?: number,
): Promise<{ result: WarmupResult; recoveredFrom: string | null }> {
  const first = await runWithStaleSpaceRetry(ctx, cfg, exec, buildScript, graceOverrideMs)
  if (first.ok || !isTabStuckFailure(first)) return { result: first, recoveredFrom: null }
  const recoveredFrom = (first.error ?? first.stderr ?? 'tab stuck').trim().slice(0, 500)
  await runEgoScript(ctx.subprocess, tabReviveScript(), exec, cfg, graceOverrideMs)
  const retried = await runWithStaleSpaceRetry(ctx, cfg, exec, buildScript, graceOverrideMs)
  return { result: retried, recoveredFrom }
}
/**
 * Find the last line carrying the sentinel and JSON-parse its payload.
 *
 * Fallback: `bcdp_script` (with verbatim:true) runs user-authored heredocs, which
 * tool descriptions tell the model to "end with console.log(JSON.stringify(...))"
 * — without the sentinel prefix. A script written to that instruction used to
 * succeed and still be reported as a failure ("no @@DSH_RESULT@@ payload"), so
 * when no sentinel line exists we accept the last line that parses as a JSON
 * object. The sentinel still wins whenever it is present (it marks the payload
 * deliberately, across any amount of surrounding log noise).
 *
 * @internal exported for tests
 */
export function parseSentinel(stdout: string): Record<string, unknown> | undefined {
  const lines = stdout.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const idx = lines[i]!.indexOf(SENTINEL)
    if (idx === -1) continue
    const payload = lines[i]!.slice(idx + SENTINEL.length).trim()
    try {
      return JSON.parse(payload) as Record<string, unknown>
    } catch {
      return undefined
    }
  }
  // Sentinel absent (or its line was malformed): accept a bare JSON object.
  // Depth-scanned rather than line-scanned, because console.log(JSON.stringify(x,
  // null, 2)) — the most natural thing to write — spans many lines, and the
  // earlier line-based fallback silently missed it.
  return lastJsonObject(stdout)
}

/**
 * The last balanced `{...}` run in `text` that parses as a JSON object.
 *
 * Tracks double-quoted strings (JSON's only string syntax) so braces inside a
 * string value do not unbalance the scan. Invalid candidates are skipped, not
 * fatal: log noise before the payload is common.
 *
 * A candidate must begin its own line (leading whitespace is fine). That keeps
 * pretty-printed payloads working while refusing an object merely mentioned in
 * prose: `[warn] retrying {"attempt":2}` must not become the result, because a
 * silently wrong payload is worse than no payload at all.
 */
function lastJsonObject(text: string): Record<string, unknown> | undefined {
  let best: Record<string, unknown> | undefined
  let depth = 0
  let start = -1
  let inString = false
  let escaped = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') { inString = true; continue }
    if (c === '{') {
      if (depth === 0) start = i
      depth += 1
      continue
    }
    if (c !== '}') continue
    if (depth === 0) continue
    depth -= 1
    if (depth !== 0 || start < 0) continue
    // Only whitespace may sit between the line start and the opening brace.
    let p = start - 1
    while (p >= 0 && (text[p] === ' ' || text[p] === '\t' || text[p] === '\r')) p -= 1
    const atLineStart = p < 0 || text[p] === '\n'
    try {
      const parsed = atLineStart ? (JSON.parse(text.slice(start, i + 1)) as unknown) : null
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        best = parsed as Record<string, unknown>
      }
    } catch {
      /* not a JSON object literal; keep the previous best */
    }
    start = -1
  }
  return best
}

/** R2/R3 — sentinel + payload for the `bcdp_status` facade probe. @internal exported for tests */
export const STATUS_FACADE_SENTINEL = '__BCDP_STATUS__'
/** @internal exported for tests — the exact heredoc the status probe runs. */
export const STATUS_FACADE_SCRIPT =
  `console.log(${JSON.stringify(STATUS_FACADE_SENTINEL)} + JSON.stringify({ ` +
  'taskSpaces: typeof taskSpaces, browser: typeof browser, page: typeof page }))\n'

export interface StatusFacades {
  taskSpaces: string
  browser: string
  page: string
}

/**
 * Parse the facade payload the status probe prints; `undefined` if absent.
 * @internal exported for tests
 */
export function parseStatusFacades(stdout: string): StatusFacades | undefined {
  const lines = stdout.split('\n')
  for (let i = lines.length - 1; i >= 0; i--) {
    const idx = lines[i]!.indexOf(STATUS_FACADE_SENTINEL)
    if (idx === -1) continue
    const payload = lines[i]!.slice(idx + STATUS_FACADE_SENTINEL.length).trim()
    try {
      const parsed = JSON.parse(payload) as Partial<StatusFacades>
      return {
        taskSpaces: typeof parsed.taskSpaces === 'string' ? parsed.taskSpaces : 'undefined',
        browser: typeof parsed.browser === 'string' ? parsed.browser : 'undefined',
        page: typeof parsed.page === 'string' ? parsed.page : 'undefined',
      }
    } catch {
      return undefined
    }
  }
  return undefined
}

/**
 * R7 — is the old dsh-ego-browser plugin installed anywhere under this DSH home?
 *
 * Reported (never enforced): the two plugins can coexist now that tool names
 * and routes no longer overlap, but both driving ONE local ego browser would
 * fight over the same task spaces, and that plugin's handoff API has no
 * ownership check. A warning is the honest limit of what we can do here.
 */
export function findUpstreamPluginInstall(home: string = dshHomePath()): string {
  // `home` is the harness home (not the OS home): `$DSH_HOME` when set, else `~/.dsh`.
  const profiles = join(home, 'profiles')
  try {
    for (const profile of readdirSync(profiles)) {
      const dir = `${profiles}/${profile}/node_modules/dsh-ego-browser`
      if (existsSync(dir)) return dir
    }
  } catch {
    /* no profiles directory: nothing to report */
  }
  return ''
}

/** The live runtime config object built in apply() (getters read the settings bridge). */
interface EgoRuntimeConfig {
  /** Re-probe the active CDP link; true when it produced a NEW endpoint. */
  refreshAttach?: () => Promise<boolean>
  egoBin: string
  configuredDefaultSpace: string | number
  spaceTracker: SessionSpaceTracker
  readonly activeSpace: string | number
  // A/C — mirrors ResolvedConfig.defaultSpace so EgoRuntimeConfig keeps
  // satisfying initCastServer(cfg: ResolvedConfig) (see the structural-mirror
  // note by the judge fields). The live per-session value is `activeSpace`.
  readonly defaultSpace: string
  maxOutputBytes: number
  graceMs: number
  readonly chromePath: string
  readonly captureBackend: ResolvedConfig['captureBackend']
  readonly streamProfile: ResolvedConfig['streamProfile']
  readonly cdpFps: number
  readonly cdpQuality: number
  readonly cdpMaxWidth: number
  readonly cdpBackstopIntervalMs: number
  /** Issue #59 — opt-in legacy periodic screenshot backstop (default false). */
  readonly cdpBackstopScreenshot: boolean
  /** Watch-panel tab tracking: 'active' (default) or 'all' (全模式). */
  readonly tabTracking: 'active' | 'all'
  /** #15 — session-scoped observation kill switch (default true). */
  readonly multiSessionWatch: boolean
  readonly viewportWidth: number
  readonly viewportHeight: number
  readonly deviceScaleFactor: number
  readonly ffmpegFps: number
  readonly ffmpegMaxWidth: number
  readonly ffmpegBitrateKbps: number
  readonly ffmpegEncoder: ResolvedConfig['ffmpegEncoder']
  readonly ffmpegPath: string
  readonly githubMirror: string
  readonly runtimeArgs: string
  readonly idleTimeoutMin: number
  readonly chromeArgs: string
  readonly browserProxy: string
  /** Cookie-proxy Phase 3: the group `browserProxy` is selected from. */
  readonly proxyGroup: string[]
  readonly proxyMode: 'auto' | 'proxy' | 'direct'
  readonly proxyProbeTimeoutMs: number
  readonly isolateSpaces: boolean
  readonly dialogSystemInput: boolean
  // ── 工具分级注入（src/toolTiers.ts）───────────────────────────────
  readonly toolInjection: ResolvedConfig['toolInjection']
  readonly toolBrowse: boolean
  readonly toolExtended: boolean
  readonly toolEscape: boolean
  readonly toolJudge: boolean
  /** 子代理可见的工具白名单（工具名或面名 `browser`）；空 = 子代理零工具。 */
  readonly subagentAllow: string[]
  readonly sessionScopedPulse: boolean
  // ── R1/R7: connection sequence + activation ─────────────────────────────
  readonly links: BrowserLink[]
  /** R7 — extra `ego-cli` rows that sanitize dropped (local-only singleton). */
  readonly droppedEgoCli: number
  /**
   * R7 — shape-aware argv prefix for the ego CLI. `[node, <file>]` for the
   * bundled port / `ego-browser-v2`, `[<file>]` for a real executable (the
   * macOS app-bundle helper). Computed from the attach cache, which knows the
   * probed shape.
   */
  readonly egoArgvPrefix: string[]
  readonly activeTargetId: string
  /** P1-B (T4) — the entry each reservation names ('' = derived from the alias). */
  readonly activeTargetIdHeaded: string
  readonly activeTargetIdHeadless: string
  readonly activationSource: 'split' | 'legacy'
  readonly cdpMode: CdpMode
  readonly cdpProbeTimeoutMs: number
  // ── R4: screenshot material toggles ─────────────────────────────────────
  readonly cursorHud: boolean
  readonly cursorName: string
  // ── M0.9 local launcher (optional) ──────────────────────────────────────
  readonly allowLocalFallback: boolean
  readonly legacyEgoToolNames: boolean
  readonly localHeadless: boolean
  /** 1.22.0 F1 — raw three-state value (auto/headless/headed); `localHeadless` is its fold. */
  readonly headlessMode: HeadlessMode
  /** 1.22.0 R2 — auto mode only: promote to a visible window on a human step. */
  readonly autoHeadedOnHuman: boolean
  /** P1-C (T7) — headless spawns prefer chrome-headless-shell when installed. */
  readonly headlessShell: boolean
  /** P1-E (T14) — warm the first locally launchable instance at the first unlock. */
  readonly prewarmFirst: boolean
  /** P1-F (T17) — darwin diagnostic: pass --use-mock-keychain (weakens at-rest encryption). */
  readonly mockKeychain: boolean
  /** When the managed local browser may start (orthogonal to `localHeadless`). */
  readonly localLaunchPolicy: LocalLaunchPolicy
  readonly remoteEnabled: boolean
  readonly localUserDataDir: string
  /** 探测冷启动闸门（默认关）：关 = ego-cli 探测绝不拉起背后的浏览器。 */
  readonly allowProbeColdStart: boolean
  /** ego-cli 观察窗降级帧源开关（默认开）：关 = 不轮询截图，观察窗显示占位。 */
  readonly cliFramePollEnabled: boolean
  /** Lightpanda backend — extra `lightpanda serve` args for managed `lightpanda` rows. */
  readonly lightpandaArgs: string
  /** Obscura backend — extra `obscura serve` args for managed `obscura` rows. */
  readonly obscuraArgs: string
  /** Obscura backend — font-dir knob for the managed serve ('auto' = system dirs → CJK fixed). */
  readonly obscuraFontDir: string
  /** Moli backend — extra `moli serve` args for managed `moli` rows. */
  readonly moliArgs: string
  /** Moli backend — layout mode of the managed serve (`mock` = no pixel path). */
  readonly moliLayout: ResolvedConfig['moliLayout']
  // ── 阶段 10: JEV/Laya judge (design-jev-pipeline.md) ────────────────────
  //
  // Listed field-by-field rather than as one `JudgeSettings` object, for a
  // STRUCTURAL reason and not a stylistic one: `EgoRuntimeConfig` hand-mirrors
  // `ResolvedConfig`, and several consumers (`initCastServer`) still take a
  // `ResolvedConfig`. Adding fields here in any other shape makes this type stop
  // satisfying that one. The duplication is the pre-existing design; this stage
  // follows it rather than quietly changing the contract under another module.
  readonly jevUrl: string
  readonly jevKey: string
  readonly jevModel: string
  readonly layaUrl: string
  readonly layaKey: string
  readonly layaModel: string
  readonly judgePrefer: string
  readonly jevChunkSize: number
  readonly jevMaxImageBytes: number
  readonly jevHistoryLimit: number
  readonly jevArchiveImage: boolean
  readonly jevEvaluate: boolean
  readonly jevStepBudget: number
  readonly jevWallMs: number
}

/**
 * How the browser harness should settle a JS dialog that the CURRENT call
 * triggers (issue #28).
 *
 * `dismiss` is the default: an alert is harmless and cancelling a "leave this
 * page?" confirm is the safe answer. `accept` is the caller's opt-in (with
 * `text` for a prompt). `ignore` leaves the dialog alone — used for every tool
 * that is not a click/keypress.
 */
export interface DialogPolicySpec {
  policy: 'dismiss' | 'accept' | 'ignore'
  text?: string
}

interface ExecLike {
  signal?: AbortSignal
  /** Per-call dialog policy, consumed by `runEgoScript` (never sent as an arg). */
  dialogPolicy?: DialogPolicySpec
}

/**
 * Derive the dialog policy for one tool call (issue #28).
 *
 * Only the two input tools can open a dialog synchronously, and only they get a
 * policy: everything else (including `bcdp_js`/`bcdp_navigate`, whose dialogs
 * need a different race design) runs under `ignore`, which is byte-identical
 * to the pre-#28 behaviour.
 * @internal exported for tests
 */
export function dialogPolicyFor(name: string, args: Record<string, unknown>): DialogPolicySpec {
  if (name !== 'bcdp_click' && name !== 'bcdp_key' && name !== 'bcdp_js' && name !== 'bcdp_navigate' && name !== 'bcdp_wait') return { policy: 'ignore' }
  const raw = str(args.dialog, '').trim()
  const lower = raw.toLowerCase()
  const policy = lower === 'accept' || lower.startsWith('accept:') ? 'accept' : 'dismiss'
  const inline = lower.startsWith('accept:') ? raw.slice(7) : ''
  const text = inline !== '' ? inline : str(args.dialogText, '')
  return text === '' ? { policy } : { policy, text }
}

function dialogAcceptRequested(args: Record<string, unknown>): boolean {
  const v = str(args.dialog, '').trim().toLowerCase()
  return v === 'accept' || v.startsWith('accept:')
}

function dialogPromptText(args: Record<string, unknown>): string {
  const raw = str(args.dialog, '').trim()
  return raw.toLowerCase().startsWith('accept:') ? raw.slice(7) : str(args.dialogText, '')
}

/**
 * Issue #28 native-CLI bridge: native ego-cli runs the heredoc in the ego
 * app's embedded runtime, which does not inherit the CLI child's env (so
 * BCDP_DIALOG_POLICY arrives undefined and the harness defaults to dismiss).
 * For an explicit accept, also answer the dialog concurrently from this
 * script. Whichever answer wins settles it; the loser gets a harmless "no
 * dialog" rejection. Dismiss stays on the existing harness path untouched.
 */
function dialogAcceptWatcher(args: Record<string, unknown>): string {
  if (!dialogAcceptRequested(args)) return ''
  const text = dialogPromptText(args)
  const params = text === '' ? '{ accept: true }' : `{ accept: true, promptText: ${j(text)} }`
  return (
    `let __bcdpDialogWon = false\n` +
    `let __bcdpDialogBusy = false\n` +
    `let __bcdpDialogTries = 0\n` +
    `const __bcdpDialogTimer = setInterval(async () => {\n` +
    `  if (__bcdpDialogWon || __bcdpDialogBusy || __bcdpDialogTries >= 200) return\n` +
    `  __bcdpDialogBusy = true\n` +
    `  __bcdpDialogTries += 1\n` +
    `  try { await cdp('Page.handleJavaScriptDialog', ${params}); __bcdpDialogWon = true } catch {}\n` +
    `  __bcdpDialogBusy = false\n` +
    `}, 25)\n`
  )
}

function dialogAcceptAction(args: Record<string, unknown>, action: string): string {
  if (!dialogAcceptRequested(args)) return `${action}\n`
  return (
    dialogAcceptWatcher(args) +
    `try {\n${action}\n} finally {\n` +
    `  clearInterval(__bcdpDialogTimer)\n` +
    `  while (__bcdpDialogBusy) await new Promise((__r) => setTimeout(__r, 5))\n` +
    `}\n`
  )
}

function dialogAcceptMark(args: Record<string, unknown>, varName = 'pginfo'): string {
  if (!dialogAcceptRequested(args)) return ''
  const text = dialogPromptText(args)
  const record = {
    type: 'unknown',
    message: '',
    accept: true,
    handled: true,
    ...(text === '' ? {} : { promptText: text }),
  }
  return `if (__bcdpDialogWon && !${varName}.lastDialog) ${varName}.lastDialog = ${j(record)}\n`
}

/** Stop the polling accept watcher and wait for an in-flight CDP call. */
function dialogAcceptCleanup(): string {
  return `clearInterval(__bcdpDialogTimer)\nwhile (__bcdpDialogBusy) await new Promise((__r) => setTimeout(__r, 5))\n`
}

/**
 * `bcdp_dialog` failure hints (issue #28). Page content never enters these —
 * they are fixed instructions, and `dialog.message` is only ever reported as a
 * data field.
 * @internal exported for tests
 */
export const DIALOG_OWNERSHIP_HINT =
  'each bcdp_* call runs in its own CDP session, so only the call that triggered a dialog can answer it: bcdp_click / bcdp_key settle it by default (add dialog:"accept" to confirm, dialogText for prompts). No dialog is waiting for this call — re-run the action that opens it instead of calling bcdp_dialog.'
/** @internal exported for tests */
export const DIALOG_WEDGED_HINT =
  'this tab no longer answers Page.enable or Runtime.evaluate: a dialog was opened by an earlier call that disconnected before answering it, and a dialog can only be answered by the call that opened it. This tab cannot be recovered in place — close it (bcdp_tab op=close target=<target.targetId above>) and open the page again.'

/** 常驻级工具看到的工具分级视图（活动脉—+ 活动—+ 当前注入面）—*/
interface TierView {
  /**
   * Advance this session's unlock depth and, on registry hosts, rewrite the
   * calling Agent's visible set. `agent` is `exec.agent` from the tool call.
   */
  pulse: (sessionId?: string, agent?: unknown) => void
  active: () => boolean
  surface: () => { live: string[]; sealed: string[] }
  /** doctor 的会话行：mode / 会话数 / 各自深度 / 子代理白名单。 */
  gateLine: () => string
}

/**
 * R1 — argv for one tool run. Single source of truth for the `--sdk-path`
 * injection: `bcdp_status` and `runEgoScript` must probe/run under the exact
 * same conditions, otherwise "available" and "actually works" diverge again.
 * @internal exported for tests
 */
export function buildEgoToolArgv(
  prefix: readonly string[],
  attach: { linkKind?: string; sdkPath?: string },
  runtimeArgs: string,
): string[] {
  const extraCliArgs = filterArgs(runtimeArgs, EGO_CLI_BLOCKED)
  // Only the ego-cli runtime ever writes a non-empty sdkPath (and only when its
  // probe proved the flag works — see the R-1 guard). The empty check is the
  // whole rule, so this no longer re-derives the channel kind here.
  const sdkArgs =
    (attach.sdkPath ?? '') !== ''
      ? ['--sdk-path', attach.sdkPath as string]
      : []
  return [...prefix, 'nodejs', ...sdkArgs, ...extraCliArgs]
}

/**
 * R1 — argv prefix for an ego tool run. A configured (or legacy label-stored)
 * CLI path is used immediately, before the async probe has populated `attach`;
 * only a channel with no stored path at all may reach the bundled-runtime
 * fallback. The probed shape wins when it belongs to the same path.
 */
export function selectEgoArgvPrefix(
  link: { kind: string; label?: string; cliPath?: string } | null | undefined,
  attach: { cliPath?: string; cliShape?: string } | undefined,
  egoBin: string,
): string[] {
  if (link?.kind === EGO_CLI_KIND) {
    const configured = storedCliPath(link)
    const attached = attach?.cliPath ?? ''
    const cliPath = configured !== '' ? configured : attached
    if (cliPath !== '') {
      const shape: SpawnShape = attach?.cliPath === cliPath && (attach.cliShape === 'node' || attach.cliShape === 'direct')
        ? attach.cliShape
        : preferredShape(cliPath)
      return spawnArgvFor(shape, cliPath, [])
    }
  }
  return [process.execPath, egoBin]
}

/**
 * R1 — give tool runs the plugin harness before the first probe resolves.
 * An unprobed ego-cli row with `useSdkPath` (always on after coercion) must
 * not run `nodejs` without `--sdk-path` during the mount-probe race; bounded
 * to `resolvedAt === 0` so a probe that later rejects the flag keeps `sdkPath=''`.
 */
export function attachWithSdk(
  link: { kind?: string; useSdkPath?: boolean } | null | undefined,
  attach: AttachState,
  defaultSdkPath: string,
): AttachState {
  if ((attach.sdkPath ?? '') !== '') return attach
  if (link?.kind === EGO_CLI_KIND && link.useSdkPath === true && attach.resolvedAt === 0) {
    return { ...attach, sdkPath: defaultSdkPath }
  }
  return attach
}

async function runEgoScript(subprocess: SubprocessService, script: string, exec: ExecLike, cfg: EgoRuntimeConfig, graceOverrideMs?: number): Promise<WarmupResult> {
  // HARD GUARD: if tabbit-cli is the active link, never spawn ego runtime.
  // This prevents Chrome launch via any code path (worker, probe, frame poller).
  const eff = resolveEffectiveLinkForConfig(cfg.links, cfg)
  // Capability: a channel that does NOT drive the ego runtime must never cause
  // one to be spawned (its browser belongs to someone else).
  if (runtimeOfLink(eff?.link)?.channel.egoRuntime === false) {
    return { ok: false, error: 'the activated CLI channel does not use the ego runtime (no Chrome fallback)', stdout: '', stderr: '' }
  }
  let handle
  try {
    // R1 — an `ego-cli` link that opted into `useSdkPath` must get the same
    // `--sdk-path` injection the probe used. Without it the native CLI has no
    // `taskSpaces`/`browser`/`page` facade and every script dies on line 1.
    const { effective, attach } = effectiveChannel(cfg)
    const sdkAttach = attachWithSdk(effective?.link, attach, PLUGIN_SDK_PATH)
    handle = subprocess.spawn({
      // Run through the node interpreter so the vendored CLI needs no +x bit.
      argv: buildEgoToolArgv(cfg.egoArgvPrefix, sdkAttach, cfg.runtimeArgs ?? ''),
      cwd: process.cwd(),
      // Issue #28 — the ONE place the per-call dialog policy reaches the browser.
      env: resolveEgoEnv(cfg, undefined, exec.dialogPolicy),
      stdio: {
        stdin: { data: script },
        stdout: {
          maxBytes: cfg.maxOutputBytes,
          spill: { maxBytes: cfg.maxOutputBytes },
        },
        stderr: {
          maxBytes: cfg.maxOutputBytes,
          spill: { maxBytes: cfg.maxOutputBytes },
        },
      },
      graceMs: Number.isFinite(graceOverrideMs) && graceOverrideMs! > 0
        ? graceOverrideMs!
        : cfg.graceMs,
      ...(exec.signal !== undefined ? { signal: exec.signal } : {}),
    })
  } catch (err) {
    return {
      ok: false,
      error: describeSpawnFailure(err),
      stdout: '',
      stderr: '',
    }
  }
  let outcome
  try {
    outcome = await handle.done
  } catch (err) {
    return {
      ok: false,
      error: describeSpawnFailure(err),
      stdout: '',
      stderr: '',
    }
  }
  const stdout = readAll(handle.collected.stdout)
  const stderr = readAll(handle.collected.stderr)
  if (exec.signal !== undefined && exec.signal.aborted) {
    return {
      ok: false,
      error: 'ego-browser tool aborted (harness timeout or cancellation)',
      stdout,
      stderr,
    }
  }
  if (outcome.exitCode !== 0) {
    // When run through the node interpreter, a missing CLI surfaces as a
    // module-load failure with exit 1 instead of a spawn error — normalize it
    // to the same clear "CLI not available" message.
    const missingModule = /Cannot find module|MODULE_NOT_FOUND/i.test(stderr)
    return {
      ok: false,
      error: missingModule
        ? describeSpawnFailure(new Error(`node could not load ${cfg.egoBin}`))
        : `ego-browser exited with ${
            outcome.exitCode !== null
              ? `code ${outcome.exitCode}`
              : `signal ${String(outcome.signal)}`
          }${describeStderr(stderr)}`,
      stdout,
      stderr,
    }
  }
  const value = parseSentinel(mergeCliOutput({ stdout, stderr }))
  // A script that prints ordinary output and no payload has still run: the
  // sentinel only enriches the result, so the exit code above stays the
  // authority on success. `value` may legitimately be undefined (see toolPayload).
  return { ok: true, value, stdout, stderr }
}

/**
 * ego-cli degraded frame source: run the poller heredoc through the SAME CLI
 * channel real tools use and resolve the merged stdout (which carries the
 * `@@BCDP_FRAME@@` payload). Kept separate from `runEgoScript` because that one
 * parses `@@DSH_RESULT@@` and needs an exec/abort context a passive poller has
 * none of. A failed or non-zero run resolves '' — the poller treats '' as "no
 * new frame" and keeps the previous one, so a transient cold start never blanks
 * the panel.
 */
// A viewport PNG at up to 1920w base64-encodes to ~1.4 MB per megabyte of raw;
// allow generous headroom so the reader never truncates the frame payload.
const CLI_FRAME_MAX_BYTES = 12 * 1024 * 1024
/** Outcome of the most recent ego-cli frame capture, for bcdp_doctor diagnosis. */
export interface CliFrameDiag {
  at: number
  exitCode: number | null
  stdoutLen: number
  hasSentinel: boolean
  stderrTail: string
}
let lastCliFrameDiag: CliFrameDiag | null = null
/** @internal last ego-cli frame capture diagnostic (null until one runs). */
export function getCliFrameDiag(): CliFrameDiag | null { return lastCliFrameDiag }
/**
 * Which task space a host-initiated ego-cli script should drive.
 *
 * Both the passive frame poller and the panel actions (size sync / navigate)
 * must observe the SAME space the calling session's tools act on, so the rule
 * lives in one place: use the tracker's last active space, and when it lagged
 * (no tool has run yet in this session) derive the per-session namespace
 * `dsh-agent-<sid8>` from the persisted current session. A global/unknown
 * session yields null: the caller then skips rather than binding the shared
 * `default` slot.
 * @internal exported for tests
 */
export function resolveCliPanelSpace(
  cfg: EgoRuntimeConfig,
  space?: string | number | null,
): string | number | null {
  let next = space ?? cfg.spaceTracker.lastActiveSpace()
  if (next === null || next === undefined || next === '') {
    const sid = cfg.spaceTracker.currentSession()
    if (sid !== undefined && sid !== '' && sid !== GLOBAL_SESSION_KEY) {
      next = deriveSlotDefaultName(
        { defaultSpace: cfg.defaultSpace, isolateSpaces: cfg.isolateSpaces },
        sid,
      )
    }
  }
  return next === null || next === undefined || next === '' ? null : next
}

/**
 * ego-cli panel actions (size sync / presets / maximize / refresh / URL).
 *
 * The CDP-worker route answers /api/window-size + /api/navigate natively; an
 * `ego-cli` link injects no websocket, so the same two operations run as short
 * heredocs on the exact channel real tools use (see cast/panel-actions.ts).
 * Serialized behind the plugin lock so a drag never races a tool call, and the
 * poller (which skips while busy) cannot screenshot a half-resized window.
 */
function makePanelActions(ctx: EgoContext, cfg: EgoRuntimeConfig): PanelActionRunner {
  const run = (build: (spaceJson: string) => string): Promise<PanelActionOutcome> => {
    const space = resolveCliPanelSpace(cfg)
    if (space === null) {
      return Promise.resolve({ ok: false, error: 'no agent browser page yet — run a bcdp_* tool to open one first' })
    }
    const script = build(j(space))
    return withEgoLock(async () => {
      const result = await runEgoScript(ctx.subprocess, script, {}, cfg)
      const parsed = parsePanelResult(mergeCliOutput({ stdout: result.stdout ?? '', stderr: result.stderr ?? '' }))
      if (parsed !== null) return parsed
      return { ok: false, error: result.error ?? 'panel action produced no result (ego-cli sentinel missing)' }
    })
  }
  return {
    windowSize: (body) => run((spaceJson) => buildEgoWindowSizeScript(spaceJson, body)),
    navigate: (body) => run((spaceJson) => buildEgoNavigateScript(spaceJson, body)),
    switchTab: (body) => run((spaceJson) => buildEgoSwitchTabScript(spaceJson, body)),
    closeTab: (body) => run((spaceJson) => buildEgoCloseTabScript(spaceJson, body)),
    listTabs: async () => {
      const space = resolveCliPanelSpace(cfg)
      if (space === null) return []
      const parsed = await run((spaceJson) => buildEgoListTabsScript(spaceJson))
      const raw = (parsed as { tabs?: unknown }).tabs
      if (parsed.ok !== true || !Array.isArray(raw)) return []
      const now = Date.now()
      return (raw as { targetId?: unknown; url?: unknown; title?: unknown; active?: unknown }[])
        .filter((t) => typeof t.targetId === 'string' && t.targetId !== '')
        .map((t) => ({
          targetId: String(t.targetId),
          url: String(t.url ?? ''),
          title: String(t.title ?? ''),
          active: t.active === true,
          lastActive: now,
        }))
    },
  }
}

/** Shape the panel needs for one Tabbit tab (same contract as an ego/CDP space). */
export interface TabbitSpaceRow {
  targetId: string
  url: string
  title: string
  active: boolean
  lastActive: number
  /** Which browser window this tab belongs to (panel shows a W1/W2 badge). */
  windowId?: number
}

/**
 * Tabbit's available tabs, for the panel's shared tab bucket.
 *
 * The 3s inventory poller already caches them (`_tabbitTabCache`); the watch
 * panel had no idea they existed, so a Tabbit session showed an empty strip and
 * nothing to @-quote. Rows use the CLI's `tabId` as targetId so a quote can be
 * traced back to the exact tab.
 */
export function tabbitSpaceRows(scope: 'window' | 'all' = 'all'): { tabs: TabbitSpaceRow[]; updatedAt: number; complete: boolean } {
  const updatedAt = _tabbitTabCache.updatedAt
  // The strip lists EVERY window's tabs by default ("最全"): a user with two
  // Tabbit windows was being shown one window and reading it as "tabs missing".
  // Window scoping still decides WHICH tab gets captured / activated — see
  // _tabbitWindowId — it just no longer hides rows.
  const scoped = scope === 'all' || _tabbitWindowId === 0
    ? _tabbitTabCache.tabs
    : _tabbitTabCache.tabs.filter((t) => (t.windowId ?? 0) === _tabbitWindowId)
  const rows = scoped.length > 0 ? scoped : _tabbitTabCache.tabs
  return {
    tabs: rows.map((t) => ({
      targetId: String(t.tabId),
      url: t.url || '',
      title: t.title || '',
      active: t.active === true,
      lastActive: updatedAt,
      windowId: t.windowId ?? 0,
    })),
    updatedAt,
    complete: _tabbitTabCache.complete,
  }
}

/**
 * 把「本轮真的有图」的那个 tab 标成 active 行。
 *
 * 不是美化：客户端 `renderSpaces` 在仅激活模式下只保留 `active === true` 那一行，
 * 然后拿这份名单去淘汰 `frameCache`。而 CLI 给的 `active` 是**浏览器 MRU tab**，
 * 轮询拍的却是 **agent 正在驱动的那个 tab**——两者不一致时，刚拍到的帧会被当场
 * 逐出，视图又切到一个从没拍过的行（“无截图”）；1s 心跳重播把帧塞回来，下个
 * 3s `spaces` 再逐出——就是每轮一次的画/空闪跳。把主拍 tab 标为 active 后，
 * 面板跟随的行永远有图。
 *
 * primaryTargetId 为空或在名单里找不到时原样返回（保持旧行为兼容，不凭空造 active）。
 */
export function rowsWithPrimaryActive(rows: readonly TabbitSpaceRow[], primaryTargetId: string): TabbitSpaceRow[] {
  if (primaryTargetId === '' || !rows.some((r) => r.targetId === primaryTargetId)) return [...rows]
  return rows.map((r) => (r.targetId === primaryTargetId ? { ...r, active: true } : { ...r, active: false }))
}

/** Error carrying the envelope code the gateway maps to a status. */
function codedError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code })
}

/**
 * Tab-anchor report for the routes that own no CDP websocket.
 *
 * The CDP route reads the Accessibility tree over a socket; ego-cli and Tabbit
 * cannot, so both collect interactive candidates with the SAME in-page DOM scan
 * (`cast/fallback-tab-report.ts`) and hand them to the CDP path's own numbering
 * + anchor helpers. A route that cannot read the page at all still returns a
 * URL+title report marked degraded — an @ object with no elements beats a 409.
 */
function makeFallbackTabReport(ctx: EgoContext, cfg: EgoRuntimeConfig): (input: { targetId: string; urlHint: string; titleHint: string }) => Promise<TabAnchorReport> {
  return async (input) => {
    const { effective } = effectiveChannel(cfg)
    // Tabbit is the only channel without the ego runtime AND with its own AX
    // snippet, so the capability answers the question the kind used to.
    if (runtimeOfLink(effective?.link)?.channel.egoRuntime === false) {
      const cli = resolveTabbitCli((effective?.link as { cliPath?: string } | undefined)?.cliPath)
      if (!cli.found) throw codedError('cli-not-found', `tabbit-cli not found: ${cli.error}`)
      const tabId = Number(input.targetId)
      const { receipt } = await runTabbitSnippet(ctx.subprocess, buildTabbitAxSnippet(), {
        cliPath: cli.cliPath,
        taskName: _tabbitLastTaskName || 'dsh-browser-cdp',
        requestId: `anchor-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timeoutMs: 120000,
        ...(Number.isFinite(tabId) && tabId > 0 ? { tabId } : {}),
      })
      if (!receipt.ok) {
        return composeFallbackReport({
          route: 'tabbit-cli',
          targetId: input.targetId,
          degraded: 'tabbit-cli',
          snapshot: { url: input.urlHint, title: input.titleHint, targetId: input.targetId, nodes: [] },
        }) as TabAnchorReport
      }
      const data = (receipt.data || {}) as { url?: unknown; title?: unknown; nodes?: unknown }
      const snapshot: FallbackAxSnapshot = {
        url: str(data.url, input.urlHint),
        title: str(data.title, input.titleHint),
        targetId: input.targetId,
        nodes: Array.isArray(data.nodes) ? (data.nodes as { role: string; name: string }[]) : [],
      }
      return composeFallbackReport({ route: 'tabbit-cli', targetId: input.targetId, snapshot }) as TabAnchorReport
    }
    if (runtimeOfLink(effective?.link)?.channel.frames === 'ego-cli-poll') {
      const space = resolveCliPanelSpace(cfg)
      if (space === null) throw codedError('attach-not-ready', 'no agent browser space yet — open a page with a bcdp_* tool first')
      const result = await withEgoLock(() => runEgoScript(ctx.subprocess, buildEgoAxScript(j(space)), {}, cfg))
      const parsed = parseAxSentinel(mergeCliOutput({ stdout: result.stdout ?? '', stderr: result.stderr ?? '' }))
      if (parsed === null || parsed.ok !== true) {
        return composeFallbackReport({
          route: 'ego-cli',
          targetId: input.targetId,
          degraded: 'ego-cli',
          snapshot: { url: input.urlHint, title: input.titleHint, targetId: input.targetId, nodes: [] },
        }) as TabAnchorReport
      }
      return composeFallbackReport({
        route: 'ego-cli',
        targetId: input.targetId,
        snapshot: {
          url: parsed.url ?? input.urlHint,
          title: parsed.title ?? input.titleHint,
          targetId: parsed.targetId || input.targetId,
          nodes: parsed.nodes ?? [],
        },
      }) as TabAnchorReport
    }
    throw codedError('attach-not-ready', 'no live CDP attach and no CLI fallback for this link kind')
  }
}
async function spawnCliFrameCapture(
  subprocess: SubprocessService,
  cfg: EgoRuntimeConfig,
  space: string | number | null,
): Promise<string> {
  // No session-scoped browser activity yet → do NOT spawn and do NOT bind a
  // space (that is what previously registered/screenshotted the shared
  // `default`). The poller keeps the previous frame (none) and the panel shows
  // its placeholder until the agent actually opens a page in its own space.
  space = resolveCliPanelSpace(cfg, space)
  if (space === null) return ''
  const { effective, attach } = effectiveChannel(cfg)
  const sdkAttach = attachWithSdk(effective?.link, attach, PLUGIN_SDK_PATH)
  // 全模式: capture every tab in the space (one heredoc, one image per tab) so
  // the panel can show a live picture per tab. 仅激活: one image, as before.
  // The persisted setting is the default; a panel toggle overrides it for this
  // host session (see getCliTrackAll).
  const script = buildFrameScript(j(space), { all: getCliTrackAll(cfg.tabTracking === 'all') })
  try {
    const handle = subprocess.spawn({
      argv: buildEgoToolArgv(cfg.egoArgvPrefix, sdkAttach, cfg.runtimeArgs ?? ''),
      cwd: process.cwd(),
      env: resolveEgoEnv(cfg),
      stdio: {
        stdin: { data: script },
        stdout: { maxBytes: CLI_FRAME_MAX_BYTES, spill: { maxBytes: CLI_FRAME_MAX_BYTES } },
        stderr: { maxBytes: CLI_FRAME_MAX_BYTES, spill: { maxBytes: CLI_FRAME_MAX_BYTES } },
      },
      graceMs: cfg.graceMs,
    })
    const outcome = await handle.done
    const stdout = readAll(handle.collected.stdout)
    const stderr = readAll(handle.collected.stderr)
    const merged = mergeCliOutput({ stdout, stderr })
    // Record WHY a capture produced (or did not produce) a frame, so bcdp_doctor
    // can explain a poller stuck at seq 0 without a live debugger.
    lastCliFrameDiag = {
      at: Date.now(),
      exitCode: typeof outcome.exitCode === 'number' ? outcome.exitCode : null,
      stdoutLen: stdout.length,
      hasSentinel: merged.includes(FRAME_SENTINEL),
      stderrTail: stderr.slice(-300),
    }
    // Do NOT drop a usable frame on a non-zero exit code: the ego CLI can print
    // the frame sentinel yet still exit non-zero (trailing cleanup/asserts), and
    // the old `exitCode !== 0 -> ''` gate silently discarded every such frame.
    // The poller's parseFrameSentinel already validates presence + base64, so
    // returning the merged output is safe: absent/invalid payload = no frame.
    return merged
  } catch {
    return ''
  }
}
// ── tool plumbing ───────────────────────────────────────────────────────────
/** How much raw stdout a tool may hand back when a script emitted no JSON. */
const TOOL_RAW_STDOUT_MAX = 4000
/**
 * The payload a bcdp_* tool returns for a successful run.
 *
 * Dropping `undefined` straight into the tool result would show the model an
 * empty outcome for a script that actually ran, so fall back to the (bounded)
 * raw stdout plus a note naming the reason. Structured tools always emit a
 * sentinel payload and never take this branch.
 */
/**
 * Every bcdp_* result says who held the page when it ran (task_36).
 *
 * ADDITIVE ONLY: the payload's own keys are never renamed, dropped or reordered -- two new keys ride on
 * top. `owner` is the lease owner at call time (`agent` | `human` | `none`), `lastHumanAt` the last moment
 * a person held it (0 = never since this process started). A non-object payload is returned untouched:
 * wrapping a string would change a shape callers already parse, and inventing fields there would be a lie
 * about a result that has no place to put them.
 */
function withHandoffFields(note: string | null, value: unknown, lease: HandoffLease = panelLease): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
  const state = lease.status()
  const out: Record<string, unknown> = {
    ...(value as Record<string, unknown>),
    owner: state.owner,
    lastHumanAt: state.lastHumanAt ?? 0,
  }
  if (note !== null) out.handoffNote = note
  return out
}

function toolPayload(result: WarmupResult): unknown {
  if (result.value !== undefined) return result.value
  return {
    ok: true,
    stdout: (result.stdout ?? '').trim().slice(0, TOOL_RAW_STDOUT_MAX),
    note: 'no JSON payload on stdout; raw output returned',
  }
}
/** JS snippet that pins an action tool to one task space. */
const useSpace = (name: string | number): string =>
  `const task = await taskSpaces.useOrCreate(${j(name)})\n`
/**
 * JS snippet that makes the harness act on a real page tab.
 *
 * The Linux host (PR #234 ego-linux) does not reliably persist "current tab"
 * across CLI invocations: a fresh process sometimes resolves page actions
 * against a blank/stale tab. Selecting the first non-blank tab in the space
 * before acting makes cross-process tool calls deterministic.
 *
 * #96: never re-activate a tab that is already active — Target.activateTarget
 * restores a minimized Chrome window on Windows, so every tool call would pop
 * the browser back up. Only a pinned/background target needs the switch.
 *
 * A fixed viewport (viewportWidth/Height/deviceScaleFactor) is applied AFTER the
 * tab is selected, because cdp() needs an attached session and there is no tab
 * to attach to before the first one exists. The override is emitted on every
 * call because a one-shot heredoc process dies with the call.
 */
export interface ViewportSpec {
  viewportWidth?: number
  viewportHeight?: number
  deviceScaleFactor?: number
}
/** Viewport applied by `ensureRealTab()` for the current buildScript call. */
let pendingViewport: ViewportSpec | undefined
const viewportPrelude = (spec: ViewportSpec): string => {
  const width = Math.round(spec.viewportWidth ?? 0)
  const height = Math.round(spec.viewportHeight ?? 0)
  if (!(width > 0) || !(height > 0)) return ''
  const scale = spec.deviceScaleFactor !== undefined && spec.deviceScaleFactor > 0 ? spec.deviceScaleFactor : 1
  return `if (__real) { try { await cdp('Emulation.setDeviceMetricsOverride', { width: ${width}, height: ${height}, deviceScaleFactor: ${scale}, mobile: false }) } catch {} }\n`
}
const ensureRealTab = (): string =>
  `let __tabs = []\n` +
  `try { __tabs = await browser.listTabs() } catch (__e) { if (!/Not allowed|Managed Pages/i.test(String(__e?.message ?? __e))) throw __e }\n` +
  `if (!Array.isArray(__tabs)) __tabs = []\n` +
  `if (__tabs.length === 0) {\n` +
  `  if (typeof browser.newTab === 'function') await browser.newTab('about:blank')\n` +
  `  else await browser.openOrReuseTab('about:blank', { wait: false })\n` +
  `  __tabs = await browser.listTabs()\n` +
  `}\n` +
  `const __blank = (u) => /^(about:|chrome:|chrome-extension:|edge:|devtools:|data:)/.test(String(u || ''))\n` +
  `const __real = __tabs.find(t => t.active === true && !__blank(t.url))\n` +
  `  ?? __tabs.find(t => !__blank(t.url))\n` +
  `  ?? __tabs.find(t => t.active === true)\n` +
  `  ?? __tabs[0]\n` +
  `if (__real && __real.active !== true) await browser.switchTab(__real.targetId)\n` +
  (pendingViewport !== undefined ? viewportPrelude(pendingViewport) : '')
/**
 * G — a raw heredoc (`bcdp_script` with verbatim:true) that touches `page.*` without
 * first selecting a task space dies with the runtime's "no active tab to attach
 * session". Structured bcdp_* tools never hit this because each wraps its body
 * in `useSpace(...)` + `ensureRealTab()`; a hand-written heredoc has no such
 * preamble. Detect the signature and append a one-line how-to-fix, so the error
 * names the escape (call `taskSpaces.useOrCreate(name)` first) instead of
 * leaving the model to rediscover it.
 * @internal exported for tests
 */
export const ATTACH_SESSION_HINT =
  'hint: call `await taskSpaces.useOrCreate(name)` (and `browser.switchTab(...)` if the space has no real tab) before using page.* in a raw heredoc — structured bcdp_* tools do this for you.'
export function attachSessionHint(errorText: string | undefined): string {
  const t = errorText ?? ''
  if (!/no active tab to attach session/.test(t)) return t
  return t.includes(ATTACH_SESSION_HINT) ? t : `${t}\n${ATTACH_SESSION_HINT}`
}

function renderText(_args: unknown, value: unknown): unknown[] {
  const v = value as Record<string, unknown> | null
  if (
    v !== null &&
    typeof v === 'object' &&
    v.ok === true &&
    typeof v.text === 'string'
  ) {
    return [{ type: 'text', text: v.text }]
  }
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}
const commonOutputSchema = {
  type: 'object',
  additionalProperties: true,
  properties: {
    ok: { type: 'boolean', required: true },
    // R2/R7 business fields. Declared here because issue #30 established the
    // rule the hard way: withFailureProps only backfills the four failure
    // fields, so any business field a tool returns has to exist in the schema
    // or the host rejects the very result that explains what happened.
    snapId: { type: 'string' },
    refCount: { type: 'integer' },
    truncated: { type: 'boolean' },
    truncatedReason: { type: 'string' },
    total: { type: 'integer' },
    // R3: present only when sinceSnapId was passed. additionalProperties must be
    // explicit — the host rejects an unqualified object schema (it degraded the
    // whole tool surface to 3 tools, not just this field).
    delta: { type: 'object', additionalProperties: true },
    deltaMissing: { type: 'string' },
    // Ownership face (task_35/36): who held the page when this call ran. Declared for the same
    // reason as the fields above — a business field the schema does not name is rejected by the
    // host, which would turn a note into a failed call.
    owner: { type: 'string' },
    lastHumanAt: { type: 'integer' },
    handoffNote: { type: 'string' },
  },
}

/**
 * The calling session id — the scope the client's sidebar auto-open binds to.
 * Read structurally (`exec.agent` is typed `unknown` in this plugin's own
 * seam); a call with no initiating agent simply leaves the open unscoped.
 */
/**
 * Move the operation focus to whatever tab the tool just reported.
 *
 * #15 — a session id scopes the write into that session's focus slot; a call
 * with no session (operator paths, old clients) keeps the global store. The
 * global write stays best-effort exactly as before.
 *
 * The same session id also rides on the focus EVENT (M6): this function is the
 * only place that holds a targetId and its sessionId at the same time, so it is
 * the only place that can pair them for the panel's "who is driving" line.
 */
function noteToolFocus(value: unknown, sessionId?: string): void {
  const targetId = focusIdFrom(value)
  if (targetId === null) return
  const sid = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (sid !== '') sessionFocusStores.for(sid).set(targetId, 'agent')
  void pushFocus(targetId, 'agent', sid === '' ? undefined : sid).catch(() => null)
}

function callingSessionId(exec: ToolExec | undefined): string | undefined {
  const agent = exec?.agent as { session?: { id?: unknown } } | undefined
  const id = agent?.session?.id
  return typeof id === 'string' && id !== '' ? id : undefined
}

interface EgoToolOptions {
  name: string
  description: string
  parameters: Record<string, unknown>
  buildScript: (args: Record<string, unknown>) => string
  /**
   * Host-side op: answered entirely on the plugin side, BEFORE any page-touch
   * gate, managed-browser launch or runtime heredoc. Returning a value means
   * "this call is handled" and that value is the tool result; returning
   * undefined falls through to the normal script path.
   *
   * Used by `bcdp_space(op:'window')` (1.22.0): a launch-shape switch must not
   * be treated as a page action (that would cold-start the very browser it is
   * about to stop) and it has no JS-scriptvable representation at all.
   */
  hostExecute?: (
    args: Record<string, unknown>,
    exec: ToolExec,
  ) => Promise<unknown | undefined>
  /** Hook run after the gates and before the heredoc (1.22.0 R2 human-step hook). */
  beforeExecute?: (args: Record<string, unknown>, exec: ToolExec) => Promise<void>
  afterExecute?: (args: Record<string, unknown>, value: unknown) => void
  /** F: wrap this tool's run in the tab-revive watchdog and tag recoveredFrom. */
  tabRevive?: boolean
  /** Lightpanda backend — return a blocking reason (or null to allow) checked BEFORE any runtime spawn. */
  gate?: (args: Record<string, unknown>) => string | null
}

/**
 * Tabbit tab inventory cache (module-level, written by 3s poller, read by tool handlers).
 * @internal
 */
const _tabbitTabCache: { tabs: TabbitTab[]; total: number; complete: boolean; updatedAt: number } = { tabs: [], total: 0, complete: false, updatedAt: 0 }
/**
 * Which browser WINDOW the panel shows.
 *
 * Tabbit reports every tab of every window. Two windows that happen to hold the
 * same two pages then look like DUPLICATED tabs in the strip (“全模式双重” bug).
 * The agent works in one window, so the strip follows that window: the one
 * holding the tab the agent last drove, else the browser's focused window.
 * 0 = unscoped (fall back to every tab).
 */
let _tabbitWindowId = 0

/**
 * Task name the PANEL owns when no tool call has established one.
 *
 * Screenshots used to be gated on the conversation: no `bcdp_*` → no task →
 * `no-owner` → empty frame forever. The panel now adopts this name as soon as
 * somebody watches it, and tool calls reuse whatever owner already exists — so
 * frames and tools still share exactly one tabbit task.
 */
const TABBIT_PANEL_TASK = 'dsh-panel'
/** Upper bound on pages one task may own; each extra page slows every call. */
const TABBIT_MAX_OWNED_PAGES = 2
/** How long the close guard may stay armed. A tabbit snippet that never resolves
 * must not stall the frame poller forever; 15 s is comfortably past the measured
 * fast path (~560 ms) and the claim-release path (~47 ms + close). */
const CLOSE_INFLIGHT_MAX_MS = 15_000
/** Last close attempt, echoed in the stats snapshot: the panel's × is verified by
 * INVENTORY, not by the receipt status (page.close() kills the receipt). */
let lastClose: { tabId: number; task: string; state: string; status: string; closedByReceipt: boolean; stillThere: boolean; ms: number; at: number } | null = null
/** A close is in flight: the poller must yield the executor or the receipt queues. */
let _closeInFlight = false
/** On-demand capture single-flight (see captureTabbitTab). */
let _tabbitShotInFlight = false
/**
 * tabId → task that OWNS it, refreshed from `diagnose`.
 *
 * Ownership is per task and `--tab` must run as the owner: a tab owned by
 * `dsh-panel` answers `TAB_OWNERSHIP_CONFLICT` to any other task, which is why
 * both close AND capture failed while the panel task held every tab. Cached for a
 * few seconds because `diagnose` is a process spawn and the tick runs every 3 s.
 */
let _tabbitOwnerCache: { at: number; owners: Map<number, string> } = { at: 0, owners: new Map() }

/**
 * Which task owns `tabId`, cached for 20 s.
 *
 * `--tab` must run as the owner or tabbit answers `TAB_OWNERSHIP_CONFLICT` — the
 * single reason both the panel's × and its per-tab capture silently died while
 * `dsh-panel` held every tab.
 */
async function tabbitOwnerOf(ctx: EgoContext, cliPath: string, tabId: number): Promise<string> {
  const now = Date.now()
  if (now - _tabbitOwnerCache.at > 20_000) {
    try {
      const diag = await tabbitDiagnose(ctx.subprocess, cliPath)
      const owners = new Map<number, string>()
      for (const task of parseTabbitTasks(diag.raw)) {
        for (const id of task.ownedTabIds) owners.set(id, task.taskName)
      }
      _tabbitOwnerCache = { at: now, owners }
    } catch {
      // Keep the previous map and push the TTL out so we do not retry every tick.
      _tabbitOwnerCache = { at: now, owners: _tabbitOwnerCache.owners }
    }
  }
  return _tabbitOwnerCache.owners.get(tabId) ?? ''
}

/**
 * Keep the panel task's ownership at ONE page.
 *
 * Every `nodejs --tab <id>` ADDS the tab to the task's owned set, and tabbit waits
 * for ALL owned pages to attach before running the snippet. A panel that captured
 * its way through nine tabs therefore hit `PAGE_ATTACHMENT_TIMEOUT` after 30 s on
 * every single call — measured: "Timed out waiting for 9 owned Playwright Pages".
 * `finish` (keep) releases them without closing anything, so the next capture
 * re-acquires exactly the tab it needs (108 ms in the same test).
 */
async function releaseOverOwnedPanelTask(ctx: EgoContext, cliPath: string): Promise<void> {
  if (_tabbitLastTaskName !== TABBIT_PANEL_TASK) return
  const owned = [..._tabbitOwnerCache.owners.values()].filter((name) => name === TABBIT_PANEL_TASK).length
  // Cap at 6, not 1: one `context.pages()` call captures every owned page, so a
  // larger owned set is exactly what gives background tabs their pictures. Six is
  // the old ego-route上限 per round, and beyond it every call waits for one more
  // page to attach (that is what produced PAGE_ATTACHMENT_TIMEOUT with nine).
  if (owned <= TABBIT_MAX_OWNED_PAGES) return
  await tabbitFinishTask(ctx.subprocess, cliPath, TABBIT_PANEL_TASK, false).catch(() => undefined)
  _tabbitOwnerCache = { at: 0, owners: new Map() }
}
/** When the last panel watcher disappeared (0 = someone is watching). */
let _tabbitWatcherGoneAt = 0

/**
 * The last tab ID the agent actively operated on (set by navigate/acquire).
 * The frame poller uses this to screenshot the correct page.
 * @internal
 */
let _tabbitLastActiveTabId: number | null = null
/**
 * The task name used by the last tool call (frame poller must reuse it to access owned tabs).
 * @internal
 */
let _tabbitLastTaskName: string = ''

/**
 * Tabbit backend dispatcher: when the active link is tabbit-cli, route the tool
 * call through tabbit-cli nodejs instead of the ego SDK subprocess path.
 * Returns {ok, ...data} matching toolPayload contract, or null to fall through
 * to the ego path (e.g. non-tabbit links, unsupported tools).
 */
/**
 * The per-task receipt budget (measured: 1024, and a full task fails EVERY
 * `nodejs` run with empty stdout). Tracked locally because we create exactly
 * one receipt per run; asked nowhere else because that would cost another
 * subprocess. Recycled at 80% so the caller never sees the wall.
 */
const tabbitReceipts = createReceiptLedger()
/** Set inside apply() so a recycle can also drop the frame poller's local rows. */
let tabbitOnRecycle: (() => void) | null = null

/** Tab ids and rows belong to the finished task; nothing from it survives. */
function forgetTabbitTaskState(): void {
  _tabbitTabCache.tabs = []
  _tabbitTabCache.total = 0
  _tabbitTabCache.complete = false
  _tabbitTabCache.updatedAt = 0
  _tabbitWindowId = 0
  _tabbitLastActiveTabId = null
  try { tabbitOnRecycle?.() } catch { /* ignore */ }
}

/**
 * Hand the task back (tabs retained: `finish` without `--discard`) and forget
 * it. The next `nodejs` run recreates the task on demand — measured to work,
 * which is what makes this a caller-invisible operation.
 */
async function recycleTabbitTask(subprocess: SubprocessService, cliPath: string, taskName: string): Promise<boolean> {
  try {
    await tabbitFinishTask(subprocess, cliPath, taskName, false)
  } catch {
    return false
  }
  tabbitReceipts.reset(taskName)
  tabbitReceipts.noteRecycle()
  forgetTabbitTaskState()
  return true
}

/**
 * Every tabbit run goes through here.
 *
 * The frame poller used to burn the whole budget on its own (one receipt every
 * 3 s, ~51 min per tab), so the WATCH PANEL starved the TOOL PATH and nothing
 * could heal: the CLI keeps receipts and the old code never recycled. Now the
 * budget is counted, recycled before the wall, and retried once when the wall
 * is already hit.
 */
async function runTabbitSnippet(
  subprocess: SubprocessService,
  jsCode: string,
  opts: Parameters<typeof runTabbitSnippetRaw>[2],
): Promise<Awaited<ReturnType<typeof runTabbitSnippetRaw>>> {
  const task = opts.taskName
  if (tabbitReceipts.needsRecycle(task)) {
    // Proactive: recycle BEFORE the wall so this call does not fail at all.
    const recycled = await recycleTabbitTask(subprocess, opts.cliPath, task)
    if (recycled) ctx_logTabbitRecycleHint(task, 'proactive')
  }
  tabbitReceipts.note(task)
  let out = await runTabbitSnippetRaw(subprocess, jsCode, opts)
  if (out.receipt.ok) return out
  const empty = out.receipt.error?.code === 'EMPTY_OUTPUT'
  const used = tabbitReceipts.count(task)
  if (empty && used + 1 >= TABBIT_RECYCLE_AT) {
    if (await recycleTabbitTask(subprocess, opts.cliPath, task)) {
      tabbitReceipts.note(task)
      out = await runTabbitSnippetRaw(subprocess, jsCode, { ...opts, requestId: `${opts.requestId}-r` })
      if (out.receipt.ok) return out
    }
  }
  if (!empty) return out
  return {
    ...out,
    receipt: {
      ...out.receipt,
      error: {
        code: 'tabbit-task-stalled',
        message: `${out.receipt.error?.message ?? 'no stdout'} (task receipts ${used}/${TABBIT_RECEIPT_QUOTA}; finish+recreate attempted — if this persists, close the agent page with bcdp_space op=close)`,
      },
    },
  }
}

/** Logged once per recycle, through the only logger this module can reach. */
function ctx_logTabbitRecycleHint(task: string, why: string): void {
  process.stderr.write(`[dsh-browser-cdp] tabbit task recycled (${why}): ${task} — receipts ${TABBIT_RECEIPT_QUOTA} budget, ${tabbitReceipts.recycles()} recycle(s)\n`)
}

/**
 * The obscura channel's tool dispatcher.
 *
 * Only answers when the ACTIVATED link is an obscura row AND its managed serve
 * has been probed ready: a not-ready serve gets ONE structured error instead of
 * a spawn attempt per tool call (the probe is the only place allowed to
 * launch). Returning null here would fall through to the ego path and drive the
 * user's own browser — that is the exact failure mode this channel exists to
 * avoid, so every other branch answers explicitly.
 */
async function tryObscuraExecute(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  toolName: string,
  args: Record<string, unknown>,
  _taskName: string,
): Promise<unknown | null> {
  const { effective, attach } = effectiveChannel(cfg)
  const link = effective?.link ?? null
  if (link === null || link.kind !== 'obscura') return null
  if (attach.status !== 'ready' || attach.endpoint === '') {
    const detail = attach.code !== '' ? `${attach.code}: ${attach.message}` : attach.message
    return {
      ok: false,
      backend: 'obscura',
      text: `obscura is the activated backend but its managed serve is not ready (${detail === '' ? 'no probe result yet' : detail}). Pull bcdp_status with refresh:true to re-probe, or open bcdp_doctor for the resolved servePath.`,
    }
  }
  const session = obscuraSessionFor(attach.endpoint, attach.wsUrl)
  return executeObscuraTool(session, toolName, args, {
    storageDir: link.storageDir,
    servePath: link.servePath,
  })
}

async function tryTabbitExecute(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  toolName: string,
  args: Record<string, unknown>,
  taskName: string,
): Promise<unknown | null> {
  const { effective } = effectiveChannel(cfg)
  if (!effective || runtimeOfLink(effective.link)?.channel.egoRuntime !== false) return null
  const cli = resolveTabbitCli((effective.link as { cliPath?: string }).cliPath)
  if (!cli.found) return { ok: false, text: `tabbit-cli not found: ${cli.error}` }
  const sub = ctx.subprocess
  // Record task name for frame poller (must reuse same task to access owned tabs).
  // `bcdp_status` 不登记：它只做 diagnose，不拥有任何 tab。早期版本 status 不走本函数，
  // 轮询器因此只在首个真实浏览动作后才启动；若让一次状态查询就点亮轮询，面板会在
  // 还没有 agent 页面时就开始抓用户自己的 tab。
  if (toolName !== 'bcdp_status') _tabbitLastTaskName = taskName
  const reqId = `${toolName}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  // Every run reports the tab(s) it acquired. Remember the last one so the frame
  // poller screenshots THAT page instead of the task's default about:blank.
  const trackRun = (receipt: { tabIds?: number[] }): void => {
    const ids = receipt.tabIds
    if (ids && ids.length > 0) _tabbitLastActiveTabId = ids[ids.length - 1]!
  }

  switch (toolName) {
    // `bcdp_status` 由宿主侧的 registerEgoStatus 在 tabbit 激活时显式转发到这里；
    // `bcdp_help` / `bcdp_doctor` 两个 case 目前仍不可达（同为宿主侧 defineTool，
    // 自己的 execute 不经过本分派闸）。保留是为了日后改回 t() 注册时行为仍正确；
    // 改动时请一并核对。
    case 'bcdp_status': {
      // Report tabbit backend status: try diagnose (gives browser time to launch)
      const diag = await tabbitDiagnose(sub, cli.cliPath)
      return { ok: diag.reachable, available: diag.reachable, backend: 'tabbit-cli', raw: diag.raw.slice(0, 500), path: cli.cliPath }
    }
    case 'bcdp_help': {
      return {
        ok: true,
        text: [
          `Tabbit backend active (${cli.cliPath}).`,
          `Supported tools (${TABBIT_CLI_SUPPORTED.length}): ${TABBIT_CLI_SUPPORTED.join(', ')}.`,
          'Not available on this backend (sealed from the tool list): bcdp_cdp, bcdp_key, bcdp_scroll, hover/select/check/drag, bcdp_wait, upload/download/dialog, captcha/auth/login_import, bcdp_jev_*.',
          'Fallback: bcdp_js for a single expression (e.g. window.scrollBy(0,600)), bcdp_script for multi-step work.',
          'Unsupported tools return errors (no ego fallback).',
        ].join('\n'),
        backend: 'tabbit-cli',
      }
    }
    case 'bcdp_doctor': {
      const diag = await tabbitDiagnose(sub, cli.cliPath)
      return { ok: true, text: `backend: tabbit-cli\ncliPath: ${cli.cliPath}\nreachable: ${diag.reachable}\nraw: ${diag.raw.slice(0, 300)}`, backend: 'tabbit-cli' }
    }
    case 'bcdp_space': {
      const op = str(args.op, 'open')
      if (op === 'open') {
        const inv = await tabbitCreateTask(sub, cli.cliPath, taskName)
        return { ok: true, ...inv, backend: 'tabbit-cli' }
      }
      if (op === 'close') {
        await tabbitFinishTask(sub, cli.cliPath, taskName, Boolean(args.discard))
        return { ok: true, released: true, backend: 'tabbit-cli' }
      }
      if (op === 'list') {
        const diag = await tabbitDiagnose(sub, cli.cliPath)
        return { ok: diag.reachable, raw: diag.raw, backend: 'tabbit-cli' }
      }
      return { ok: false, text: `bcdp_space: unsupported op=${op} on tabbit backend` }
    }
    case 'bcdp_tab': {
      const op = str(args.op, 'list')
      if (op === 'list') {
        // Read from 3s poller cache if fresh (<5s), else live-fetch.
        if (Date.now() - _tabbitTabCache.updatedAt < 5000 && _tabbitTabCache.tabs.length > 0) {
          return { ok: true, tabs: _tabbitTabCache.tabs, total: _tabbitTabCache.total, complete: _tabbitTabCache.complete, cached: true, backend: 'tabbit-cli' }
        }
        const stateArg = str(args.state, '') as '' | 'available' | 'owned' | 'claimed'
        const result = await tabbitListTabs(sub, cli.cliPath, taskName, stateArg || undefined)
        return { ok: true, ...result, backend: 'tabbit-cli' }
      }
      return { ok: false, text: `bcdp_tab: op=${op} not yet supported on tabbit backend` }
    }
    case 'bcdp_navigate': {
      const url = str(args.url, '')
      if (url === '') return { ok: false, text: 'bcdp_navigate: url is required' }
      const waitUntil = str(args.waitUntil, 'domcontentloaded')
      const js = buildNavigateSnippet(url, waitUntil)
      const navTabId = typeof args.tab === 'number' ? args.tab : undefined
      const { receipt } = await runTabbitSnippet(sub, js, { cliPath: cli.cliPath, taskName, requestId: reqId, timeoutMs: 120000, tabId: navTabId })
      if (receipt.ok) {
        // Track the tab this navigate actually ran against (frame poller target).
        if (navTabId) _tabbitLastActiveTabId = navTabId
        trackRun(receipt)
        return { ok: true, ...receipt.data as object, backend: 'tabbit-playwright' }
      }
      if (receipt.status === 'queued' || receipt.status === 'running') {
        const final = await pollTabbitPending(sub, { cliPath: cli.cliPath, taskName, requestId: reqId })
        if (final.ok) {
          trackRun(final)
          return { ok: true, ...final.data as object, backend: 'tabbit-playwright' }
        }
        return { ok: false, text: `navigate pending then ${final.status}: ${final.error?.message ?? ''}` }
      }
      return { ok: false, text: receipt.error?.message ?? 'navigation failed' }
    }
    case 'bcdp_snapshot': {
      // 厂商对 observe 的 maxChars 有硬区间（真机原错：`observe maxChars must be an
      // integer from 256 through 20000`）。越界值会白烧一个往返，所以先夹住
      // 并把生效值回显出去——静默改变语义比报错更难诊断。
      const requested = typeof args.maxChars === 'number' ? args.maxChars : 8000
      const maxChars = Math.min(20000, Math.max(256, Math.trunc(requested)))
      const js = buildObserveSnippet(maxChars)
      const { receipt } = await runTabbitSnippet(sub, js, { cliPath: cli.cliPath, taskName, requestId: reqId })
      if (receipt.ok) {
        trackRun(receipt)
        // observe 契约把文本放在 snapshot：整个对象 String() 只会得到 [object Object]。
        const d = receipt.data as { snapshot?: string; truncated?: boolean } | undefined
        return {
          ok: true,
          text: typeof d?.snapshot === 'string' ? d.snapshot : '',
          ...(d?.truncated === true ? { truncated: true } : {}),
          ...(maxChars !== requested ? { maxCharsUsed: maxChars } : {}),
          ...(receipt.dataTruncated === true ? TABBIT_OVERFLOW_HINT : {}),
          format: 'plaintext',
          backend: 'tabbit-playwright',
        }
      }
      return { ok: false, text: receipt.error?.message ?? 'observe failed' }
    }
    case 'bcdp_click': {
      const selector = str(args.selector, str(args.loc, ''))
      const plan = translateLocator(selector)
      if (!plan) return { ok: false, text: `bcdp_click: cannot resolve selector "${selector}" on the tabbit backend (use loc=role:…, loc=css:…, loc=href:…, or a snapshot ref like @e3)` }
      const js = buildClickSnippet(plan)
      const { receipt } = await runTabbitSnippet(sub, js, { cliPath: cli.cliPath, taskName, requestId: reqId })
      if (receipt.ok) { trackRun(receipt); return { ok: true, ...receipt.data as object, backend: 'tabbit-playwright' } }
      return { ok: false, text: receipt.error?.message ?? 'click failed' }
    }
    case 'bcdp_fill': {
      const selector = str(args.selector, str(args.loc, ''))
      // 工具面的必填名是 `text`（ego 分支同样读 text）；早先这里只读 value，
      // 等于 tabbit 路线上 fill 永远填一段空串。
      const value = str(args.text, str(args.value, ''))
      const plan = translateLocator(selector)
      if (!plan) return { ok: false, text: `bcdp_fill: cannot resolve selector "${selector}" on the tabbit backend (use loc=role:…, loc=css:…, loc=href:…, or a snapshot ref like @e3)` }
      const js = buildFillSnippet(plan, value)
      const { receipt } = await runTabbitSnippet(sub, js, { cliPath: cli.cliPath, taskName, requestId: reqId })
      if (receipt.ok) { trackRun(receipt); return { ok: true, ...receipt.data as object, backend: 'tabbit-playwright' } }
      return { ok: false, text: receipt.error?.message ?? 'fill failed' }
    }
    case 'bcdp_screenshot': {
      // The CLI writes the PNG to a scratch path and returns that path; a "path"
      // argument from the caller becomes that scratch file. Base64 is read back
      // here (the receipt cannot carry it — see buildScreenshotSnippet).
      const requested = str(args.path, '')
      const shotPath = requested !== '' ? requested : join(tmpdir(), `dsh-browser-cdp-shot-${Date.now()}.png`)
      const js = buildScreenshotSnippet(shotPath)
      const { receipt } = await runTabbitSnippet(sub, js, { cliPath: cli.cliPath, taskName, requestId: reqId, timeoutMs: 120000 })
      if (receipt.ok) {
        trackRun(receipt)
        const d = receipt.data as { path?: string; bytes?: number; url?: string; title?: string; skipped?: string; error?: string } | undefined
        // A stuck capture comes back as a `skipped` marker, never as a hung call.
        if (d?.skipped !== undefined) {
          return { ok: false, text: `bcdp_screenshot: capture did not complete (${d.skipped}${d.error ? `: ${d.error}` : ''}) on ${d.url ?? 'unknown page'}. The page may still be loading or the renderer is not producing frames.` }
        }
        if (typeof d?.path !== 'string') {
          return { ok: false, text: `bcdp_screenshot: receipt carried no path (status=${receipt.status}, data=${JSON.stringify(d ?? null).slice(0, 160)})` }
        }
        let base64: string
        try {
          base64 = readFileSync(d.path).toString('base64')
        } catch (err) {
          return { ok: false, text: `bcdp_screenshot: cannot read ${d.path}: ${String((err as Error)?.message ?? err)}` }
        }
        return { ok: true, path: d.path, base64, bytes: d.bytes, url: d.url, title: d.title, backend: 'tabbit-playwright' }
      }
      return { ok: false, text: receipt.error?.message ?? 'screenshot failed' }
    }
    case 'bcdp_js': {
      const expr = str(args.expression, '')
      if (expr === '') return { ok: false, text: 'bcdp_js: expression is required', backend: 'tabbit-playwright' }
      const { receipt } = await runTabbitSnippet(sub, buildJsSnippet(expr), { cliPath: cli.cliPath, taskName, requestId: reqId })
      if (receipt.ok) {
        trackRun(receipt)
        const d = receipt.data as { result?: unknown } | undefined
        return { ok: true, result: d?.result ?? null, ...(receipt.dataTruncated === true ? TABBIT_OVERFLOW_HINT : {}), backend: 'tabbit-playwright' }
      }
      return { ok: false, text: receipt.error?.message ?? 'js evaluation failed', backend: 'tabbit-playwright' }
    }
    case 'bcdp_http': {
      const url = str(args.url, '')
      if (url === '') return { ok: false, text: 'bcdp_http: url is required', backend: 'tabbit-playwright' }
      // server mode 走 Node 侧 fetch，snippet 运行时没有；拒绝而不是静默降级成 browser 语义。
      if (str(args.mode, 'browser') === 'server') {
        return {
          ok: false,
          text: "bcdp_http: mode=server is unavailable on the tabbit backend (no Node-side fetch in the snippet runtime). Use mode=browser, which sends the request through page.fetch with the browser profile's cookies/CORS.",
          backend: 'tabbit-playwright',
        }
      }
      const init: Record<string, unknown> = { method: str(args.method, 'GET').toUpperCase() }
      if (args.headers !== undefined && typeof args.headers === 'object' && args.headers !== null) {
        init.headers = args.headers
      }
      if (args.body !== undefined) init.body = str(args.body, '')
      const { receipt } = await runTabbitSnippet(sub, buildHttpSnippet(url, init), { cliPath: cli.cliPath, taskName, requestId: reqId })
      if (receipt.ok) {
        trackRun(receipt)
        // data.ok 代的是 HTTP 层结果（page.fetch 对 4xx/5xx 返回 ok:false 而非抛异常），
        // 展开顺序保证它能覆盖外层的求值成功标记。
        return { ok: true, ...(receipt.data as object), backend: 'tabbit-playwright' }
      }
      return { ok: false, text: friendlyTabbitFetchError(receipt.error?.message ?? 'http request failed'), backend: 'tabbit-playwright' }
    }
    case 'bcdp_script': {
      const script = str(args.script, '')
      if (script === '') return { ok: false, text: 'bcdp_script: script is required', backend: 'tabbit-playwright' }
      // verbatim 承诺的是「无 preamble 的 ego 裸 heredoc」，Tabbit 无等价物。
      if (args.verbatim === true) {
        return {
          ok: false,
          text: 'bcdp_script: verbatim:true is ego-only (it promises a bare ego heredoc with no preamble). Drop verbatim, or switch to an ego-cli/CDP link.',
          backend: 'tabbit-playwright',
        }
      }
      const timeoutMs = typeof args.timeoutMs === 'number' ? args.timeoutMs : 120_000
      const { receipt } = await runTabbitSnippet(sub, buildScriptSnippet(script), { cliPath: cli.cliPath, taskName, requestId: reqId, timeoutMs })
      if (receipt.ok) {
        trackRun(receipt)
        const d = receipt.data as { stdout?: string; result?: unknown; error?: string } | undefined
        if (typeof d?.error === 'string' && d.error !== '') {
          // 输出 schema 是 strict 的：`stdout` 声明为 required，失败分支也必须给齐
          // 契约字段（用 error 而不是 text），否则会被宿主拒成「输出不可用」。
          return {
            ok: false,
            stdout: d?.stdout ?? '',
            stderr: friendlyTabbitScriptError(d.error),
            output: friendlyTabbitScriptError(d.error),
            result: null,
            error: friendlyTabbitScriptError(d.error),
            backend: 'tabbit-playwright',
          }
        }
        return { ok: true, stdout: d?.stdout ?? '', result: d?.result ?? null, ...(receipt.dataTruncated === true ? TABBIT_OVERFLOW_HINT : {}), backend: 'tabbit-playwright' }
      }
      {
        const msg = friendlyTabbitScriptError(receipt.error?.message ?? 'script failed')
        return { ok: false, stdout: '', stderr: msg, output: msg, result: null, error: msg, backend: 'tabbit-playwright' }
      }
    }
    default:
      // Tabbit is the active backend: do NOT fall through to ego path.
      // Unsupported tools return a clear error instead of silently driving Chrome.
      return {
        ok: false,
        text: `bcdp tool "${toolName}" is not supported on the tabbit-cli backend. Supported (${TABBIT_CLI_SUPPORTED.length}): ${TABBIT_CLI_SUPPORTED.join(', ')}. Fallback: bcdp_js (single expression) or bcdp_script (multi-step).`,
      }
  }
}

/**
 * 溢出结果只读回了一部分时的可行动提示。文案跟厂商自己的建议对齐
 * （`RESULT_TOO_LARGE` 那行：return bounded data or save … to an artifact path
 * and return only the path）——静默截断会退化成“模型拿残缺正文反复重试”。
 */
const TABBIT_OVERFLOW_HINT = {
  resultTruncated: true,
  hint: 'result exceeded the read-back cap and was truncated; return bounded data, or save it via artifactPath() (page.fetch as:"file") and return only the path',
}

/**
 * `page.fetch` 受页面源的 CORS / CSP 约束，跳源被拒时浏览器只给一句
 * `TypeError: Failed to fetch`——不解释归因的话，模型会当成工具坏了反复重试
 * （真机实测撞过：页面已导航到另一域名后再抓原域接口）。
 */
function friendlyTabbitFetchError(message: string): string {
  if (/failed to fetch|ERR_|net::|cors|networkerror/i.test(message)) {
    return (
      message +
      " (page.fetch obeys the current page origin's CORS/CSP rules — a cross-origin URL only works when the server allows it. Either be on that origin first, use a CORS-enabled endpoint, or drive it from bcdp_script.)"
    )
  }
  return message
}

/**
 * Tabbit 的 snippet 运行时没有 ego SDK 全局（taskSpaces / cdp / fetch）。
 * 命中这类 ReferenceError 时补一句环境差异，否则模型会误判工具坏了。
 */
function friendlyTabbitScriptError(message: string): string {
  if (/is not defined/i.test(message) && /\b(taskSpaces|cdp|fetch)\b/.test(message)) {
    return (
      message +
      ' (bcdp_script on the tabbit backend runs in the browser Playwright runtime: taskSpaces / global cdp() / fetch.browser|server do not exist there. Available: page, context, browser, pages(), usePage, tabbit, expect, assert, artifactPath, page.fetch.)'
    )
  }
  return message
}

/** 受管本地浏览器是否已经起着（纯读，不 spawn）。 */
async function managedBrowserIsUp(): Promise<boolean> {
  const { localBrowserInfo } = await import('./cdp/launcher.ts')
  return (await localBrowserInfo()) !== null
}

/**
 * 只读 op 在「浏览器没起」时的空结果。
 *
 * 不 spawn、不进 heredoc：`bcdp_tab op=list` 与 `bcdp_space op=list` 的语义是
 * 「看看现在有什么」，没起浏览器时正确答案是「什么都没有」+ 怎么起，而不是
 * 悄悄把一个浏览器拉起来再列它自己的一个空标签页。
 */
function emptyListResultFor(
  name: string,
  args: Record<string, unknown>,
  cfg: EgoRuntimeConfig,
): { ok: boolean; text: string } {
  const note = notStartedMessage(cfg.localLaunchPolicy, localBrowserPower)
  const op = typeof args['op'] === 'string' ? args['op'] : ''
  if (name.replace(/^(?:bcdp|ego)_/, '') === 'tab') {
    return { ok: true, text: `tabs: (none — the managed browser is not running)\n${note}` }
  }
  if (op === 'close') {
    return { ok: false, text: `space close: the managed browser is not running, so there is nothing to close. ${note}` }
  }
  return { ok: true, text: `spaces: (none — the managed browser is not running)\n${note}` }
}

/**
 * 按需拉起受管本地浏览器（issue #14 的 on-demand 路径）。**幂等**。
 *
 * 三种结果：
 *  - `ok:true`  —— 已经起着（复用），或刚刚起好并被探活；
 *  - `ok:false` —— 本会话被 `/bcdp browser off` 关掉 / manual 策略拒绝启动，
 *                  文案里带可执行命令（`notStartedMessage`）；
 *  - `ok:false` —— launcher 起不来（找不到 Chrome、端口不通等），文案来自 launcher。
 *
 * 为什么先 `localBrowserInfo()` 再 refreshAttach：前者是纯读（端点应答且身份相符即认），
 * 后者会走完整的 launch→probe 流程。已经起着的时候不该再付一次启动开销。
 */
/**
 * Issue #22 M-C: port of a live agent-browser instance from `browser.json`, or
 * null. Advisory only — used to append "another instance is up, you could
 * attach to it" to a FAILED local launch. It never changes the route
 * (worker/endpoint-authority.ts: local mode only trusts launcher.json).
 */
function liveBrowserStatePort(): number | null {
  try {
    const e = process.env
    const isWin = process.platform === 'win32'
    const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || '' : homedir())
    const stateDir = e.EGO_LINUX_STATE_DIR
      || (isWin
        ? `${e.LOCALAPPDATA || `${home}\\AppData\\Local`}\\ego-lite-linux`
        : `${e.XDG_STATE_HOME || `${home}/.local/state`}/ego-lite-linux`)
    const raw = JSON.parse(readFileSync(`${stateDir}/browser.json`, 'utf8')) as { port?: unknown }
    return typeof raw.port === 'number' && raw.port > 0 ? raw.port : null
  } catch {
    return null
  }
}

async function ensureManagedBrowser(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  options: {
    /**
     * 显式命令（`/bcdp browser start`）绕过策略判定。manual 策略下这是唯一
     * 启动入口 —— 策略拒绝的是「隐式自动起」，不是「用户点名要起」。
     */
    force?: boolean
  } = {},
): Promise<{ ok: true } | { ok: false; message: string }> {
  // 非 local 模式不走这条路：受管 launcher 只服务 cdpMode=local。
  if (cfg.cdpMode !== 'local') return { ok: true }
  // 运行期开关与策略：拒绝时给可执行文案，不 spawn 任何东西。
  //
  // 这里判的是「本会话允不允许起」，与「这次调用碰不碰页面」是两件事 ——
  // 后者已由调用方（defineEgoTool）用真实工具名判过。拿一个假工具名在这里
  // 二次判定会让 manual/off 的语义绕开真实 args，属于重复计算。
  if (!options.force && (localBrowserPower === 'off' || cfg.localLaunchPolicy === 'manual')) {
    return { ok: false, message: notStartedMessage(cfg.localLaunchPolicy, localBrowserPower) }
  }
  const { localBrowserInfo } = await import('./cdp/launcher.ts')
  // Issue #56: `localBrowserInfo()` now probes the recorded endpoint itself
  // (answers /json/version + instance identity match), so a non-null answer
  // IS a verified reuse claim — no second probeEndpoint needed here.
  if ((await localBrowserInfo()) !== null) return { ok: true }
  const attach = await refreshAttach({
    targets: cfg.links,
    activeTargetId: cfg.activeTargetId,
    mode: 'local',
    timeoutMs: cfg.cdpProbeTimeoutMs,
    cache: defaultAttachCache,
    fallback: {
      enabled: cfg.allowLocalFallback === true,
      chromePath: cfg.chromePath,
      chromeArgs: cfg.chromeArgs,
      localHeadless: cfg.localHeadless,
      headlessShell: cfg.headlessShell,
      userDataDir: cfg.localUserDataDir,
    },
    // 这次是我们决定要起 —— 闸门已在上面判过，这里必须放行。
    useLauncher: true,
    liveInstancePort: liveBrowserStatePort,
  })
  if (attach.status === 'ready' && attach.wsUrl !== '') {
    // 端点变了要让 worker 跟着重连，否则观察窗还连着上一个浏览器。
    if (setAttachEndpoint(attach.wsUrl, attach.engine ?? 'unknown')) {
      void recycleWorker('on-demand launch').catch(() => null)
    }
    ctx.logger?.info?.('dsh-browser-cdp: on-demand launch started the managed browser')
    return { ok: true }
  }
  return {
    ok: false,
    message: `could not start the managed local browser: ${attach.code === '' ? attach.message : `${attach.code}: ${attach.message}`}`,
  }
}

function defineEgoTool(ctx: EgoContext, cfg: EgoRuntimeConfig, opts: EgoToolOptions): ToolHandle {  return defineTool({
    name: opts.name,
    description: opts.description,
    parameters: opts.parameters,
    output: {
      schema: commonOutputSchema,
      render: renderText,
    },
    timeoutMs: TOOL_TIMEOUT_MS,
    execute: async (args: Record<string, unknown>, exec: ToolExec) =>
      // record-replay-cdp task_3_4: the ONE step-capture hook for every bcdp_*
      // tool call. It is a no-op unless a recording is active AND opts.name is
      // an ACTION_TOOL, and all buffering lives in src/record/.
      runRecordedStep(opts.name, args, () => withEgoLock(async () => {
        // Issue #28: tell the harness how to settle a dialog THIS call triggers.
        // Attached to the per-call exec (not threaded through buildScript), so
        // the generated script and the build-time helper docs stay untouched.
        ;(exec as unknown as ExecLike).dialogPolicy = dialogPolicyFor(opts.name, args)
        // Signal the client to auto-open the sidebar Tab on the first bcdp_*
        // tool call. markEgoToolCall() bumps a host-side counter surfaced via
        // /api/bcdp/spaces; the LivePreviewController transitions on 0 —>0 and
        // calls betterSidebar.openTab(). Idempotent: the client's transition
        // guard means only the first call per session opens the Tab.
        cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? ''); markEgoToolCall(callingSessionId(exec), opts.name)
          pendingViewport = cfg
        // Handoff lease: while a PERSON holds the page, refuse here — in memory, before any launch or
        // page work — so the model is answered in microseconds instead of queueing behind a human who
        // may be mid-sentence in a form. bcdp_space owns takeover/release and bcdp_status is read-only,
        // so both stay callable (a refused "release" would be a trap).
        // Which channel owns this call decides whether the lease may refuse it AT ALL (task_35). Only
        // the CDP channel can honour a human takeover (the panel injects real clicks/keys there); on
        // ego-cli / tabbit-cli / headless the panel is a viewer, so refusing would stall the agent
        // behind a person who has no way to act. Those channels get a result note instead.
        // No link list = no routing decision, which is the default CDP path (drivable) -- so the
        // fallback is `cdp`, not "unknown". An EXPLICIT CLI/headless kind is what downgrades the lease
        // to advisory; silence must not silently disable enforcement.
        const handoffKind = resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.kind ?? 'cdp'
        const handoff = handoffGate(opts.name, panelLease, { enforce: handoffEnforced(handoffKind) })
        if (handoff !== null) return { ok: false, code: handoff.code, retry: handoff.retry, handoffActive: true, retryInMs: handoff.retryInMs, text: handoff.text }
        const handoffNote = handoffEnforced(handoffKind) ? null : handoffAdvisoryNote(opts.name, handoffKind)
        // Capability gate: a tool whose dependency face the attached engine
        // cannot satisfy fails HERE — structured and immediate — instead of
        // hanging inside the runtime until a timeout.
        if (typeof opts.gate === 'function') {
          const blocked = opts.gate(args)
          if (blocked !== null && blocked !== '') return { ok: false, text: blocked }
        }
        // Host-side ops (1.22.0 F3): answered before the launch/page gates, so a
        // shape switch is never mistaken for a page action. A returned value IS
        // the tool result; undefined falls through to the runtime script.
        if (typeof opts.hostExecute === 'function') {
          const handled = await opts.hostExecute(args, exec)
          // Host-side answers are results too: the ownership fields must not depend on which
          // branch produced the payload (this one used to return bare).
          if (handled !== undefined) return withHandoffFields(handoffNote, handled)
        }
        // R2 — a human step may promote the instance to a visible window before
        // the blocking script runs (auto + autoHeadedOnHuman only).
        if (typeof opts.beforeExecute === 'function') await opts.beforeExecute(args, exec)
        // on-demand 启动闸门（issue #14）：只有真碰页面的调用才允许拉起受管
        // 浏览器。这是**执行期**判定 —— 注册期的分级信号（tiers.pulse /
        // markEgoToolCall）回答的是「工具要不要注入给模型」，不是「这次调用
        // 会不会碰页面」，拿它当启动闸门会把 bcdp_status 也当成启动器。
        if (shouldLaunchOnCall(cfg.localLaunchPolicy, localBrowserPower, opts.name, args)) {
          const started = await ensureManagedBrowser(ctx, cfg)
          if (!started.ok) return { ok: false, text: started.message }
        } else if (cfg.cdpMode === 'local' && !(await managedBrowserIsUp())) {
          // 只读 op（`bcdp_tab op=list` / `bcdp_space op=list|close`）在受管
          // 浏览器还没起时必须**不进 heredoc**：那条通道的初始化副作用就是
          // ensureBrowser() 冷启动浏览器，等于「列个标签页把浏览器拉起来」
          // （issue #14 点名的反例）。直接给空结果 + 可执行指引。
          return emptyListResultFor(opts.name, args, cfg)
        }
        // P0-3 / Phase 3: the OPERATION face belongs to the runtime. A channel
        // that implements `exec` owns its own protocol and must NEVER fall
        // through to the ego/Chrome path.
        {
          const effLink = resolveEffectiveLinkForConfig(cfg.links, cfg)
          const ownerRuntime = runtimeOfLink(effLink?.link)
          if (ownerRuntime?.exec) {
            const tabName = _tabbitLastTaskName || `dsh-${sessionSpaceToken(callingSessionId(exec) ?? '')}`
            const tabResult = await ownerRuntime.exec({ tool: opts.name, args, task: tabName })
            // A non-null result means the channel answered; null would be a host
            // wiring bug, and leaking to ego would drive someone else's browser.
            return withHandoffFields(handoffNote, tabResult ?? { ok: false, text: `the activated backend owns this channel but tool "${opts.name}" dispatch failed unexpectedly. Not falling back to ego.` })
          }
        }
        // Stale-space recovery (browser restart wiped the space table) is
        // handled inside runWithStaleSpaceRetry; the cold-start retry is one
        // level deeper.
        if (opts.tabRevive) {
          // F: navigate-specific watchdog — revive a wedged tab once and tag
          // the outcome so the model sees whether recovery fired.
          const { result, recoveredFrom } = await runWithTabRevive(ctx, cfg, exec, () => withPageOverlay(opts.name, opts.buildScript(args)))
          if (!result.ok) throw new Error(recoveredFrom ? `${result.error}\n${recoveredFrom}` : result.error)
          if (result.value && typeof result.value === 'object') (result.value as Record<string, unknown>).recoveredFrom = recoveredFrom
          if (typeof opts.afterExecute === 'function') opts.afterExecute(args, result.value)
          // The operation face just drove this tab: move the focus now, so the
          // panel follows without waiting for a click or the next spaces poll.
          noteToolFocus(result.value, callingSessionId(exec))
          return toolPayload(result)
        }
        const result = await runWithStaleSpaceRetry(ctx, cfg, exec, () => withPageOverlay(opts.name, opts.buildScript(args)))
        if (!result.ok) throw new Error(result.error)
        if (typeof opts.afterExecute === 'function') opts.afterExecute(args, result.value)
        // The operation face just drove this tab: move the focus now, so the
        // panel follows without waiting for a click or the next spaces poll.
        noteToolFocus(result.value, callingSessionId(exec))
        // Value is JSON.parse output of our own payload — fits the tool JSON contract.
        return withHandoffFields(handoffNote, toolPayload(result))
      })),
    presentCall: () => ({
      card: 'generic',
      title: opts.name,
      kind: 'other',
      rawInput: null,
    }),
  } as unknown as DefineToolOpts)
}

// ── 临时能力探针（计划 bcdp-session-scoped-tiers Phase 0；取证后整块删除）─────
// 目的：证实第三方插件 fiber 能否看到宿主的 agent 作用域能力（`tools.restrict` /
// `agent/created` / `agent.ctx`）。宿主源码里有这些 API 不等于插件能用到。
type ScopeProbe = {
  restrictType: string
  onType: string
  agentsSvc: string
  agentCount: number
  createdEvents: number
  agentHasCtx: string
  agentCtxRestrict: string
  agentCtxTools: string
  error: string
}
const scopeProbe: ScopeProbe = {
  restrictType: 'n/a', onType: 'n/a', agentsSvc: 'n/a', agentCount: -1, createdEvents: 0,
  agentHasCtx: 'n/a', agentCtxRestrict: 'n/a', agentCtxTools: 'n/a', error: '',
}

/** Inspect one agent handle (host-side shape varies) and remember what we reached. */
function probeAgent(agent: unknown): void {
  if (agent == null) return
  const handle = agent as { ctx?: { tools?: { restrict?: unknown } } }
  scopeProbe.agentHasCtx = String(handle.ctx != null)
  scopeProbe.agentCtxTools = typeof handle.ctx?.tools
  scopeProbe.agentCtxRestrict = typeof handle.ctx?.tools?.restrict
}

/** Install the probe once per mount: capability types + live agent enumeration + lifecycle event. */
function installScopeProbe(ctx: EgoContext): void {
  try {
    const probeCtx = ctx as unknown as {
      tools?: { restrict?: unknown }
      on?: (event: string, fn: (payload: unknown) => void) => (() => void) | void
      get?: (name: string) => unknown
    }
    scopeProbe.restrictType = typeof probeCtx?.tools?.restrict
    scopeProbe.onType = typeof probeCtx?.on
    const agents = typeof probeCtx.get === 'function'
      ? probeCtx.get('agents') as { roots?: () => unknown; list?: () => unknown } | undefined
      : undefined
    scopeProbe.agentsSvc = agents == null ? 'absent' : 'present'
    if (agents != null) {
      const list =
        typeof agents.roots === 'function' ? agents.roots()
          : typeof agents.list === 'function' ? agents.list() : []
      scopeProbe.agentCount = Array.isArray(list) ? list.length : -2
      probeAgent(Array.isArray(list) ? list[0] : undefined)
    }
    if (scopeProbe.onType === 'function') {
      const off = probeCtx.on?.('agent/created', (payload: unknown) => {
        scopeProbe.createdEvents += 1
        const event = payload as { agent?: unknown } | null
        probeAgent(event?.agent ?? payload)
      })
      ctx.effect?.(() => (typeof off === 'function' ? off : () => undefined))
    }
  } catch (err) {
    scopeProbe.error = err instanceof Error ? err.message.slice(0, 120) : String(err).slice(0, 120)
  }
}

/** One-line render for the doctor report. */
function scopeProbeLine(): string {
  return 'scope probe: ' +
    `tools.restrict=${scopeProbe.restrictType} ctx.on=${scopeProbe.onType} agentsSvc=${scopeProbe.agentsSvc}` +
    ` agentCount=${scopeProbe.agentCount} agentCreatedEvents=${scopeProbe.createdEvents}` +
    ` agentHasCtx=${scopeProbe.agentHasCtx} agent.ctx.tools=${scopeProbe.agentCtxTools}` +
    ` agent.ctx.tools.restrict=${scopeProbe.agentCtxRestrict}` +
    (scopeProbe.error !== '' ? ` error=${scopeProbe.error}` : '')
}

// ── plugin entry ────────────────────────────────────────────────────────────
export function apply(ctx: EgoContext, config: RawConfig = {}): void {
  installScopeProbe(ctx)
  // ── HTTP 面先注册，与门控/工具面解耦 ──────────────────────────────────
  // 隔离只发生在**工具注入面**。面板与设置页经回环 server 访问 /api/bcdp/*
  // 与 /bcdp/api/*，这些路由必须与门控无关地注册：组件装配失败时绝不能让
  // Electron 渲染端拿到 404（面板空白、设置页读不到，同一个根因）。
  // 回调可能在挂载完成前就触发（服务已可用），所以先排队、下方装配完成后补装。
  let installHttpSurface: ((wctx: EgoContext) => void) | null = null
  const pendingHttpCtx: EgoContext[] = []
  try {
    ctx.inject?.(['webServer'], (wctx) => {
      if (installHttpSurface) installHttpSurface(wctx)
      else pendingHttpCtx.push(wctx)
    })
  } catch (error) {
    ctx.logger?.warn?.(`dsh-browser-cdp: webServer inject unavailable: ${(error as Error)?.message ?? error}`)
  }
  // Install the config bridge first: the composition entry handed to apply()
  // feeds every field into cfg via getters (volatile fields arrive as live
  // refs and are dereferenced per read), so each spawn sees the latest value
  // without re-registration. A plain-field change remounts the plugin and
  // rebuilds this bridge from a fresh apply(); a volatile-only change is
  // delivered through the bridge's onChange (loader/volatile-update).
  // 跨版— 0.1.2/0.1.5 — installSection 代际,0.1.7+/0.2.0 走声明式 volatile(installEgoBrowserSettings 内部判定)
  const bridge = installSettingsAuto(ctx, config)
  const ffmpegManager = getSharedFfmpegInstallationManager()
  const initialFfmpegConfig = resolveConfig(bridge.source() as RawConfig)
  void ffmpegManager.check({ configuredPath: initialFfmpegConfig.ffmpegPath, requestedEncoder: initialFfmpegConfig.ffmpegEncoder }).catch(() => {
    /* ignore */
  })

  // B/C — session-keyed tracker. `defaultNameFor` closes over the LIVE config
  // so a volatile `defaultSpace` / `isolateSpaces` edit is reflected on the
  // next freshly-created slot; C's `:auto` — `dsh-agent-<sid8>` derivation only
  // fires in isolated-sandbox mode (persistent mode collapses to the single
  // named slot, protecting login reuse).
  const spaceTracker = createSessionSpaceTracker((sessionKey) =>
    deriveSlotDefaultName(resolveConfig(bridge.source() as RawConfig), sessionKey),
  )
  // Late-bound handle on the attach re-probe: `cfg` is built before
  // `triggerCdpRefresh` exists, so the retry path reaches it through this ref
  // (assigned right after the IIFE). Undefined until then = "nothing to re-probe",
  // which resolves to a plain `false` and therefore never retries.
  let triggerCdpRef: (() => Promise<boolean>) | undefined
  const cfg: EgoRuntimeConfig = {
    // Re-probe the active link on a dead cached ws (browser relaunched). Read
    // through a late-bound ref: `triggerCdpRefresh` is declared further down in
    // apply(), so closing over it directly here would hit the TDZ.
    refreshAttach: () => triggerCdpRef?.() ?? Promise.resolve(false),
    egoBin:
      typeof config.egoBin === 'string' && config.egoBin !== ''
        ? config.egoBin
        : DEFAULT_EGO_BIN,
    // A — read the folded default live off the bridge (task_5: GUI edits to the
    // volatile field take effect on the next read, no remount). resolveConfig
    // keeps `:auto` verbatim; the tracker is what knows the sessionId + mode.
    get configuredDefaultSpace() { return resolveConfig(bridge.source() as RawConfig).defaultSpace },
    spaceTracker,
    get defaultSpace() { return resolveConfig(bridge.source() as RawConfig).defaultSpace },
    get activeSpace() { return this.spaceTracker.current() },
    maxOutputBytes: (config.maxOutputBytes as number | undefined) ?? DEFAULT_MAX_OUTPUT_BYTES,
    graceMs: (config.graceMs as number | undefined) ?? DEFAULT_GRACE_MS,
    // Live getter: reads from the settings bridge so GUI edits take effect on
    // the next spawn without restarting the plugin.
    get chromePath() {
      return resolveConfig(bridge.source() as RawConfig).chromePath
    },
    get captureBackend() { return resolveConfig(bridge.source() as RawConfig).captureBackend },
    get streamProfile() { return resolveConfig(bridge.source() as RawConfig).streamProfile },
    get cdpFps() { return resolveConfig(bridge.source() as RawConfig).cdpFps },
    get cdpQuality() { return resolveConfig(bridge.source() as RawConfig).cdpQuality },
    get cdpMaxWidth() { return resolveConfig(bridge.source() as RawConfig).cdpMaxWidth },
    get cdpBackstopIntervalMs() { return resolveConfig(bridge.source() as RawConfig).cdpBackstopIntervalMs },
    get cdpBackstopScreenshot() { return resolveConfig(bridge.source() as RawConfig).cdpBackstopScreenshot },
    get tabTracking() { return resolveConfig(bridge.source() as RawConfig).tabTracking },
    get multiSessionWatch() { return resolveConfig(bridge.source() as RawConfig).multiSessionWatch },
        get viewportWidth() { return resolveConfig(bridge.source() as RawConfig).viewportWidth },
        get viewportHeight() { return resolveConfig(bridge.source() as RawConfig).viewportHeight },
        get deviceScaleFactor() { return resolveConfig(bridge.source() as RawConfig).deviceScaleFactor },
    get ffmpegFps() { return resolveConfig(bridge.source() as RawConfig).ffmpegFps },
    get ffmpegMaxWidth() { return resolveConfig(bridge.source() as RawConfig).ffmpegMaxWidth },
    get ffmpegBitrateKbps() { return resolveConfig(bridge.source() as RawConfig).ffmpegBitrateKbps },
    get ffmpegEncoder() { return resolveConfig(bridge.source() as RawConfig).ffmpegEncoder },
    get ffmpegPath() { return resolveConfig(bridge.source() as RawConfig).ffmpegPath },
    get githubMirror() { return resolveConfig(bridge.source() as RawConfig).githubMirror },
    // User-defined extra CLI args (see src/config.ts). Live getters so GUI
    // edits take effect on the next spawn / next browser cold start.
    get runtimeArgs() { return resolveConfig(bridge.source() as RawConfig).runtimeArgs },
    get chromeArgs() { return resolveConfig(bridge.source() as RawConfig).chromeArgs },
    get browserProxy() { return resolveConfig(bridge.source() as RawConfig).browserProxy },
    get proxyGroup() { return resolveConfig(bridge.source() as RawConfig).proxyGroup },
    get proxyMode() { return resolveConfig(bridge.source() as RawConfig).proxyMode },
    get proxyProbeTimeoutMs() { return resolveConfig(bridge.source() as RawConfig).proxyProbeTimeoutMs },
    get isolateSpaces() { return resolveConfig(bridge.source() as RawConfig).isolateSpaces },
    get dialogSystemInput() { return resolveConfig(bridge.source() as RawConfig).dialogSystemInput },
    get idleTimeoutMin() { return resolveConfig(bridge.source() as RawConfig).idleTimeoutMin },
    get toolInjection() { return resolveConfig(bridge.source() as RawConfig).toolInjection },
    get toolBrowse() { return resolveConfig(bridge.source() as RawConfig).toolBrowse },
    get toolExtended() { return resolveConfig(bridge.source() as RawConfig).toolExtended },
    get toolEscape() { return resolveConfig(bridge.source() as RawConfig).toolEscape },
    get toolJudge() { return resolveConfig(bridge.source() as RawConfig).toolJudge },
    get sessionScopedPulse() { return resolveConfig(bridge.source() as RawConfig).sessionScopedPulse },
    // 子代理白名单（工具名 / 面名 `browser`）；空 = 子代理零 bcdp_*（含入口工具）。
    get subagentAllow() { return resolveConfig(bridge.source() as RawConfig).subagentAllow },
    // ── R1: CDP sequence + activation ────────────────────────────────────
    get links() { return resolveConfig(bridge.source() as RawConfig).links },
    // Read from the RAW source on purpose: the drop count only exists before
    // resolveConfig folds the sequence, so it cannot come from `links`.
    get droppedEgoCli() {
      const raw = bridge.source() as RawConfig
      return sanitizeLinks(raw.links ?? raw.cdpTargets).droppedEgoCli
    },
    // R7 — the CLI argv prefix follows the PROBED link: an `ego-cli` link
    // knows its path and spawn shape; everything else keeps the vendored
    // runtime behind the node interpreter.
    get egoArgvPrefix() {
      // Follows the EFFECTIVE channel; the stored CLI path (explicit cliPath or
      // a legacy absolute-path label) must win even while the async probe has
      // not populated `attach` yet. The probed shape is used once it belongs to
      // that same path, so a stale cache row never hijacks the spawn argv.
      const { effective, attach } = effectiveChannel(this)
      return selectEgoArgvPrefix(effective?.link, attach, this.egoBin)
    },
    get activeTargetId() { return resolveConfig(bridge.source() as RawConfig).activeTargetId },
    // P1-B (T4) — the split slots are read live like the alias above; T5 threads
    // them through resolveEffectiveLink, the doctor already reports the source.
    get activeTargetIdHeaded() { return resolveConfig(bridge.source() as RawConfig).activeTargetIdHeaded },
    get activeTargetIdHeadless() { return resolveConfig(bridge.source() as RawConfig).activeTargetIdHeadless },
    get activationSource() { return resolveConfig(bridge.source() as RawConfig).activationSource },
    get cdpMode() { return resolveConfig(bridge.source() as RawConfig).cdpMode },
    get cdpProbeTimeoutMs() { return resolveConfig(bridge.source() as RawConfig).cdpProbeTimeoutMs },
    get cursorHud() { return resolveConfig(bridge.source() as RawConfig).cursorHud },
    get cursorName() { return resolveConfig(bridge.source() as RawConfig).cursorName },
    get allowLocalFallback() { return resolveConfig(bridge.source() as RawConfig).allowLocalFallback },
    get legacyEgoToolNames() { return resolveConfig(bridge.source() as RawConfig).legacyEgoToolNames },
    get localHeadless() { return resolveConfig(bridge.source() as RawConfig).localHeadless },
    // 1.22.0 F1 — the raw three-state value. Read live off the bridge like every
    // other volatile field, so a settings edit takes effect on the next spawn.
    get headlessMode() { return resolveConfig(bridge.source() as RawConfig).headlessMode },
    get autoHeadedOnHuman() { return resolveConfig(bridge.source() as RawConfig).autoHeadedOnHuman },
    get headlessShell() { return resolveConfig(bridge.source() as RawConfig).headlessShell },
    get localLaunchPolicy() { return resolveConfig(bridge.source() as RawConfig).localLaunchPolicy },
    // P1-E (T14) — 暖实例开关；读 live，改设置即时生效。
    get prewarmFirst() { return resolveConfig(bridge.source() as RawConfig).prewarmFirst },
  get mockKeychain() { return resolveConfig(bridge.source() as RawConfig).mockKeychain },
    get remoteEnabled() { return resolveConfig(bridge.source() as RawConfig).remoteEnabled },
    get localUserDataDir() { return resolveConfig(bridge.source() as RawConfig).localUserDataDir },
    get lightpandaArgs() { return resolveConfig(bridge.source() as RawConfig).lightpandaArgs },
    get obscuraArgs() { return resolveConfig(bridge.source() as RawConfig).obscuraArgs },
    get obscuraFontDir() { return resolveConfig(bridge.source() as RawConfig).obscuraFontDir },
    get moliArgs() { return resolveConfig(bridge.source() as RawConfig).moliArgs },
    get moliLayout() { return resolveConfig(bridge.source() as RawConfig).moliLayout },
    get allowProbeColdStart() { return resolveConfig(bridge.source() as RawConfig).allowProbeColdStart },
    get cliFramePollEnabled() { return resolveConfig(bridge.source() as RawConfig).cliFramePollEnabled },
    // ── 阶段 10: JEV/Laya judge ─────────────────────────────────────────
    // `judgeSettingsOf` is resolved once per read and deconstructed, so the
    // "which keys does the judge need" decision lives in ONE place (config.ts)
    // while the type stays structural-compatible with ResolvedConfig.
    get jevUrl() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).jevUrl },
    get jevKey() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).jevKey },
    get jevModel() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).jevModel },
    get layaUrl() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).layaUrl },
    get layaKey() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).layaKey },
    get layaModel() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).layaModel },
    get judgePrefer() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).prefer },
    get jevChunkSize() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).chunkSize },
    get jevMaxImageBytes() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).maxImageBytes },
    get jevHistoryLimit() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).historyLimit },
    get jevArchiveImage() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).archiveImage },
    get jevEvaluate() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).evaluate },
    get jevStepBudget() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).stepBudget },
    get jevWallMs() { return judgeSettingsOf(resolveConfig(bridge.source() as RawConfig)).wallMs },
  }
  // ── 工具可见性门控：注册面固定 + `when` 逐 agent 求值 ────────────────
  // 以前「封印 = 反注册」：活动状态是进程级布尔，于是会话 A 的解锁必然漏给 B
  // （lazy 实际是实例级）；反注册还会让 ctx.tools.restrict() / preset toolFilter
  // 的静态名单失效。现在 37 个工具在挂载时**一次性注册**，可见性全部交给宿主的
  // when（false 时从声明与派发**同时**移除，逐 agent、逐 step 求值）。判定是
  // src/toolGate.ts 的纯函数（同步、无 IO、异常 fail-open），本段只负责接线。
  const gateState = createGateState()
  // 已注册工具的句柄表：`/bcdp tabs|shot` 复用同一实现（同一 buildScript / ego 锁），
  // 不另写探测脚本，也不经过模型工具面。声明得早，是因为注册面分派（namesFor）
  // 与诊断面（surfaceNow）都要读它。
  const toolHandles = new Map<string, ToolHandle>()
  /**
   * 宿主能力探测。判不出 = 退化到实例级（全部注册、不按会话收窄）并**明确
   * warn** + doctor 行，绝不静默——when 是 0.2.2 线才有的注册选项。
   */
  const hostWhen = hostSupportsWhen((ctx as unknown as { tools?: unknown }).tools)
  // 0.2.3-alpha.3+ 没有 when，但有 include：能力面换了，不是没有能力（见 src/toolSink.ts）。
  const hostScoped = !hostWhen && hostScopedRegistries((ctx as unknown as { tools?: unknown }).tools)
  if (!hostWhen && !hostScoped) {
    // 不静默：老宿主（< 0.2.2 线）没有 ToolRegistrationOptions.when，逐会话隔离
    // 无法实现，于是退化到实例级——所有 bcdp_* 对每个 agent 都可见。doctor 行
    // 会同时显示 mode=legacy，用户不必猜。
    ctx.logger?.warn?.(
      'dsh-browser-cdp: host does not support tools.register(def,{when}) — per-session tool gating ' +
        'unavailable; every bcdp_* tool stays registered for every agent (instance level). ' +
        'Hosts on the 0.2.2+ line support it; nothing else changes.',
    )
  }

  /** 某会话深度下的分级策略快照（每次重读 volatile 活引用）。 */
  const tierPolicyAt = (sessionDepth: number): TierPolicy => ({
    injection: cfg.toolInjection,
    toolBrowse: cfg.toolBrowse,
    toolExtended: cfg.toolExtended,
    toolEscape: cfg.toolEscape,
    toolJudge: cfg.toolJudge,
    judgeConfigured: judgeConfigured({ jevKey: cfg.jevKey, layaKey: cfg.layaKey }),
    // kind 闸：链路类型是设置里的静态值（volatile），冷启动即可收窄；
    // 未知 kind 走 'cdp'（全开），宁可多给不可误封。
    backendKind: backendKindOf(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link?.kind),
    sessionDepth,
  })

  /** 与 agent 无关的那部分判定事实（分级开关 + kind 可翻译性 + 评审配置）。 */
  const gatePolicy = (): GatePolicy => {
    const base = tierPolicyAt(0)
    return {
      injection: base.injection,
      subagentAllow: cfg.subagentAllow ?? [],
      judgeConfigured: base.judgeConfigured,
      // core 级不参与这两条闸——gateAllows 自己跳过它。
      tierOpen: (tool) => tierOpen(tierOfTool(tool), base),
      kindSupports: (tool) => kindSupportsTool(tool, base.backendKind ?? 'none'),
    }
  }

  /** 宿主的 when 谓词工厂；不支持 when 的宿主返回 undefined（注册时不传第二参）。 */
  const whenFor = (name: string) =>
    hostWhen
      ? (c: { agent?: GateAgent }) => gateAllows(c?.agent, name, gateState, gatePolicy())
      : undefined

  /**
   * 某深度下该 agent 应当看见的工具名（registered-registry 路径的唯一真值）：
   * core 级恒在 + 该深度下的分级开关。**永不含空集**——`bcdp_help` 是「把 37 个
   * 工具拖回上下文」的唯一开关，收窄到空等于把门反锁在门后。
   * 名字按 toolHandles 的插入序去重（别名 ego_* 与本体并存时各算一项）。
   */
  const namesFor = (depth: number): string[] => namesAtDepth(toolHandles.keys(), depth, gatePolicy())

  /** 取宿主 `agents` 服务；未 inject 时读属性会抛，交给 safeAgents 兜住（见 toolSink.ts）。 */
  const agentsOf = (): { get?(id: string): unknown } | undefined => safeAgents(ctx)

  /**
   * 注册面分派（A when / B registry / C legacy）。判据与失败方向都在
   * src/toolSink.ts；这里只注入 namesFor，避免 sink 反向依赖本文件。
   */
  const sink: ToolSink = createToolSink(ctx as unknown as SinkCtx, hostWhen, namesFor)

  /**
   * 一次活动脉冲：只推进**该会话**的解锁深度。没有 sessionId 的调用（全局 / 后台）
   * 不改变任何会话的深度——否则一次全局调用会把所有人一起解锁。
   */
  /**
   * P1-E (T14) — 暖实例。发射后不管：`trigger` 同步返回、spawn 在后台跑，
   * 首业务调用永远不 await 它（预热带锁比不预热更糟）。失败原因只进日志，
   * `bcdp_status` / `/bcdp status` 只读状态字段。
   */
  const prewarm = createPrewarmer({
    isUp: () => managedBrowserIsUp(),
    start: () => ensureManagedBrowser(ctx, cfg, { force: true }),
    log: (line) => ctx.logger?.info?.(line),
  })
  /**
   * 当前形态下是否存在「可本地启动」的 link：用户自己的 ego-cli / tabbit 不是
   * 本地启动路径的产物（那两条 attach 的是用户的浏览器），预热跳过它们。
   */
  const prewarmLinkAvailable = (): boolean => {
    if (cfg.cdpMode !== 'local') return false
    const effective = resolveEffectiveLinkForConfig(cfg.links, cfg)
    if (effective !== null) return runtimeOfLink(effective.link)?.ownsUserBrowser !== true
    return cfg.allowLocalFallback === true
  }
  const prewarmLine = (): string => prewarm.view().status

  const pulseActivity = (sessionId?: string, callingAgent?: unknown): void => {
    const depth = pulseSession(gateState, sessionId)
    // P1-E (T14): 首次解锁（depth>0）即后台预热当前形态的第一顺位实例；
    // 幂等（warming/ready 直接返回），回收后再解锁会重新预热（reaper 里 reset）。
    if (depth > 0) {
      prewarm.trigger({
        enabled: cfg.prewarmFirst && localBrowserPower !== 'off',
        policy: cfg.localLaunchPolicy,
        localLinkAvailable: prewarmLinkAvailable(),
      })
    }
    // B 路径：解锁之后必须把这一个 agent 的面放出来，否则 set() 停在旧名单上。
    // 没有 sessionId 的调用（全局 / 后台）**不**同步——与 pulseSession 语义一致。
    if (sink.mode !== 'registry') return
    if (typeof sessionId !== 'string' || sessionId === '') return
    // `ctx.agents` 未 inject 时读一下就抛（safeAgents 吞掉），只靠它查会把每次
    // pulse 变成静默空转：0.3 上模型永远只看得见 bcdp_help。调用方自带的
    // exec.agent 才是可靠来源，服务查询只作无 agent 调用的兜底。
    const agent = pulseAgent(callingAgent, sessionId, agentsOf())
    if (agent !== undefined) sink.sync(agent, namesFor(depth))
  }
  // markEgoToolCall 带着 sessionId 触发活动监听器。
  {
    const offActivity = onEgoActivity(pulseActivity)
    ctx.effect?.(() => offActivity)
  }

  /** idle 回收：逐会话清掉超时的解锁，其它会话不受影响（以前是全局清空）。 */
  const sealAfterReap = (): void => {
    const reaped = pruneSessions(gateState, Math.max(1, cfg.idleTimeoutMin) * 60_000)
    // B 路径：回收即收窄——解锁状态被清掉的会话必须回到入口面，否则封印只在
    // 诊断行上生效、模型仍然看得见全部工具。
    if (sink.mode !== 'registry' || reaped.length === 0) return
    const agents = agentsOf()
    if (agents == null) return
    for (const sessionId of reaped) {
      const agent = agents.get?.(sessionId)
      if (agent !== undefined) sink.sync(agent, namesFor(0))
    }
  }

  /**
   * 注入面（诊断 / 面板 / bcdp_status 用）：按「未解锁的根会话」算 live/sealed
   * —— 就是模型冷启动看到的面。真正的可见性仍由 when 逐 agent 判定。
   */
  const surfaceNow = (): { live: string[]; sealed: string[] } => {
    const p = tierPolicyAt(0)
    const live: string[] = []
    const sealed: string[] = []
    for (const key of toolHandles.keys()) (toolAllowed(key, p) ? live : sealed).push(key)
    return { live, sealed }
  }

  const tierView: TierView = {
    pulse: pulseActivity,
    active: () => anyUnlocked(gateState),
    surface: surfaceNow,
    gateLine: () =>
      describeGate(gateState, sink.mode) +
      ` subagent=${cfg.subagentAllow.length === 0 ? 'off' : cfg.subagentAllow.join(',')}`,
  }
  // issue #25: an assembly throw used to leave a single context-free warn, and the
  // Desktop does not persist plugin warns — so "active but zero tools" looked like an
  // environment fault. Track the real registration count so the degraded-path log can
  // say how many tools made it and where it stopped. (Deliberately NOT surfaced as a
  // bcdp_status output field: status is the always-resident tool, so a new property
  // costs tokens every turn even when null, and if assembly fails early status never
  // registers to read it from anyway.)
  let registeredOk = 0
  let lastRegisteredName = ''
  /**
   * 一次性注册（**永不反注册**）：失败归一化包装 + `when` 谓词。
   *
   * `when` 只回答「这一步看不看得见」；注册面本身固定，所以 preset `toolFilter`
   * / `ctx.tools.restrict()` 的静态名单永远有效——这正是过去「封印 = 反注册」
   * 最坏的副作用。
   */
  const registerTool = (tool: ToolHandle): void => {
    const name = String((tool as { name?: unknown }).name ?? '')
    // Declared surface first: the schema must accept what the failure wrapper
    // adds below, or the host rejects the failure instead of returning it.
    const declared = declareFailureProps(tool)
    const original = (declared as { execute?: unknown }).execute
    // Failure contract (src/errors.ts): every failed result leaves this wrapper
    // with code / retry / actionSent / hint. One place covers all tools (and the
    // legacy ego_* aliases, which reuse this execute). Success values and
    // already-classified failures pass through untouched.
    const registered =
      typeof original === 'function'
        ? {
            ...declared,
            execute: async (a: unknown, e: unknown) => {
              // Before the tool runs, so nothing has been sent when the fence answers.
              const blocked = crossLayerFence(name)
              if (blocked) return normalizeFailure(name, blocked)
              return normalizeFailure(name, await (original as (a: unknown, e: unknown) => Promise<unknown>)(a, e))
            },
          }
        : tool
    const when = whenFor(name)
    // Must be a MEMBER call: ToolsService.register() closes over `this` (it ends in
    // `this.layers.effect(...)`), and cordis only re-binds `this` for a member call
    // (`createShadowMethod` Proxy). Detaching it (`const r = ctx.tools.register`)
    // throws `Cannot read properties of undefined (reading 'layers')` on the first
    // tool, the assembly try/catch swallows it, and every bcdp_* tool — including the
    // resident bcdp_help — silently disappears (issue #25).
    const dispose = sink.register(registered, when)
    registeredOk += 1
    lastRegisteredName = name
    // Cordis lifecycle: unregister the tool when the plugin unmounts.
    ctx.effect?.(() => dispose)
  }
  const reg = (tool: ToolHandle): void => {
    // T12: the explicit-headed gate is applied at the ONE registration funnel,
    // so a gated tool cannot be registered without it (no per-site drift).
    const gated = gateToolForHeaded(ctx, cfg, tool)
    toolHandles.set(gated.name, gated)
    registerTool(gated)
    // T8.5: optional ego_* aliases for scripts written before the bcdp_*
    // rename. Off by default; the old names collide with the upstream
    // ego-browser plugin, so enabling this IS the opt-in to that conflict.
    // The alias follows its bcdp_* twin's tier (tierOfTool is prefix-agnostic).
    if (cfg.legacyEgoToolNames && typeof tool.name === 'string' && tool.name.startsWith('bcdp_')) {
      const alias = { ...gated, name: 'ego_' + gated.name.slice('bcdp_'.length) } as ToolHandle
      try {
        registerTool(alias)
      } catch (error) {
        ctx.logger?.warn?.(`dsh-browser-cdp: legacy alias ${alias.name} not registered: ${(error as Error).message}`)
      }
    }
  }
  // The operation face is owned by the runtime that declares it: the tabbit
  // channel implements `exec`, so every call site asks "who owns this link"
  // instead of "is it tabbit?". The body still needs this half's ctx/cfg.
  setTabbitExecutor((req) => tryTabbitExecute(ctx, cfg, req.tool, req.args, req.task))
  // Same seam, second owner: obscura scopes state per websocket, so it drives its
  // own session instead of going through the ego runtime (see runtime/obscura-runtime.ts).
  setObscuraExecutor((req) => tryObscuraExecute(ctx, cfg, req.tool, req.args, req.task))
  // 工具面装配失败只降级警告：HTTP 面（/api/bcdp/*、/bcdp/api/*、spaces 路由）
  // 与门控/工具面**解耦**，绝不能让一次注册异常把整个 apply() 打断——那正是
  // Electron 渲染端访问回环 server 拿到 404（面板空白、设置页读不到）的成因。
  // 注册面分派必须在**任何工具注册之前**接线：B 路径的 include 一旦晚于注册，
  // 先注册的定义就会直接落到宿主面上，逐 agent 收窄当场失效。
  try {
    sink.bind()
  } catch (error) {
    ctx.logger?.warn?.(`dsh-browser-cdp: tool sink binding failed (tools stay instance level): ${(error as Error).message}`)
  }
  try {
    registerEgoStatus(ctx, cfg, reg, tierView, prewarmLine)
    registerAuthFlush(ctx, cfg, reg)
    registerLoginImport(ctx, cfg, reg)
    registerActionTools(ctx, cfg, reg)
    registerHelpAndDoctor(ctx, cfg, reg, tierView, (name) => toolHandles.get(name))
  } catch (error) {
    ctx.logger?.warn?.(
      `dsh-browser-cdp: tool surface assembly degraded (HTTP surface unaffected): ` +
        `${registeredOk} tool(s) registered before failure` +
        `${lastRegisteredName ? ` (last=${lastRegisteredName})` : ''}: ` +
        `${(error as Error).message}`,
    )
  }
  // 注入面与分级表自检：出现表上没登记的名—= 它落到了默认 extended，lazy 模式
  // 下会被悄悄延后注入。测试拦在前面，这条 warn 负责漏网时看得见—
  {
    const s = surfaceNow()
    const unlisted = unknownTieredTools([...s.live, ...s.sealed])
    if (unlisted.length > 0) {
      ctx.logger?.warn?.(`dsh-browser-cdp: tools missing from the tier table (defaulted to power): ${unlisted.join(' ')}`)
    }
    ctx.logger?.info?.(
      `dsh-browser-cdp: tool surface ${s.live.length}/${s.live.length + s.sealed.length} gate=${sink.mode}` +
      ` (injection=${cfg.toolInjection}, switches browse=${cfg.toolBrowse ? 'open' : 'sealed'}` +
      ` extended=${cfg.toolExtended ? 'open' : 'sealed'} escape=${cfg.toolEscape ? 'open' : 'sealed'}` +
      ` judge=${cfg.toolJudge ? 'open' : 'sealed'},` +
      ` judgeConfigured=${judgeConfigured({ jevKey: cfg.jevKey, layaKey: cfg.layaKey })})`,
    )
  }
  // ── dsh-tui 终端面：`/bcdp` ──────────────────────────────────────────
  // dsh-tui 不加载 client 半边（watch 面板/侧栏不执行）也调不到插件 RPC，
  // 人要看“通道通不通/工具面开多少/帧有没有在走”只剩宿主命令这一条路。
  // 命令层只读缓存（attach / tier surface / 帧轮询），不 spawn、不抢 ego 锁。
  try {
    const injectable = (ctx as unknown as {
      inject?: (deps: string[], callback: (forked: EgoContext) => void) => unknown
    }).inject
    if (typeof injectable === 'function') {
      const commandDeps: BcdpCommandDeps = {
        attach: () => effectiveChannel(cfg).attach,
        link: () => resolveEffectiveLinkForConfig(cfg.links, cfg)?.link ?? null,
        links: () => (cfg.links ?? []).map((entry) => ({
          id: entry.id,
          kind: (entry as { kind?: string }).kind ?? 'unknown',
          active: entry.id === cfg.activeTargetId,
        })),
        surface: () => tierView.surface(),
        config: () => ({
          egoBin: String(cfg.egoBin ?? ''),
          toolInjection: cfg.toolInjection,
          activeSpace: String(cfg.activeSpace ?? ''),
          toolBrowse: cfg.toolBrowse,
          toolExtended: cfg.toolExtended,
          toolEscape: cfg.toolEscape,
          toolJudge: cfg.toolJudge,
          judgeConfigured: judgeConfigured({ jevKey: cfg.jevKey, layaKey: cfg.layaKey }),
        }),
        poll: getCliPollStatus,
        watch: getWatchCounters,
        // 受管本地浏览器的运行期开关（issue #14）。status 纯读：命令层查询
        // 状态绝不能起浏览器 —— 这与 bcdp_status 的零副作用承诺同一条规则。
        localBrowser: {
          status: () => {
            const attach = effectiveChannel(cfg).attach
            return {
              running: cfg.cdpMode === 'local' && attach.status === 'ready',
              policy: cfg.localLaunchPolicy,
              power: localBrowserPower,
              prewarm: prewarm.view().status,
              endpoint: attach.status === 'ready' && attach.endpoint !== '' ? attach.endpoint : null,
            }
          },
          // `on` / `start` 都解除本会话限制；真正起浏览器走 ensureManagedBrowser
          // 的同一入口（幂等），避免命令面和工具面各有一套启动逻辑。
          start: async () => {
            if (cfg.cdpMode !== 'local') {
              return { ok: false, reason: 'cdpMode is not local — the managed launcher only serves local mode' }
            }
            // 显式命令：先解除本会话的 off（否则 force 会绕过用户刚下过的关闭
            // 意图），再用 force 跳过策略判定 —— manual 策略下 start 是唯一入口，
            // 策略拒绝的是「隐式自动起」，不是「用户点名要起」。
            localBrowserPower = 'auto'
            const started = await ensureManagedBrowser(ctx, cfg, { force: true })
            return started.ok ? { ok: true } : { ok: false, reason: started.message }
          },
          stop: async () => {
            localBrowserPower = 'off'
            try {
              const { localBrowserInfo, stopLocalBrowser } = await import('./cdp/launcher.ts')
              if ((await localBrowserInfo()) === null) return { ok: true }
              const out = await stopLocalBrowser()
              if (out.ok) {
                // P1-E (T14): 人关掉的实例，下一次解锁重新预热。
                prewarm.reset()
                await refreshLocalProbe({ cache: defaultAttachCache })
                void recycleWorker('local browser switched off').catch(() => null)
              }
              return out.ok ? { ok: true } : { ok: false, reason: out.code }
            } catch (error) {
              return { ok: false, reason: (error as Error).message }
            }
          },
        },
        runTool: async (name, args) => {
          const handle = toolHandles.get(name)
          if (!handle) throw new Error(`tool ${name} 未注册（可能被分级注入封印）`)
          return await handle.execute(args, {
            callId: `cmd-${name}-${Date.now()}`,
            name,
            arguments: args,
            signal: new AbortController().signal,
          } as never)
        },
        // 切换激活连接项：dry 直接成功（命令层已回 dry 文案）；--yes 才写设置节。
        setActiveTarget: async (targetId, dry) => {
          if (dry) return { ok: true }
          const settings = (ctx as unknown as { get?: (name: string) => unknown }).get?.('settings') as
            | { describe?: () => unknown; update?: (ns: string, patch: unknown, revision: number) => unknown }
            | undefined
          if (typeof settings?.update !== 'function') return { ok: false, reason: '宿主不提供 settings.update' }
          let raw: unknown
          try { raw = settings.describe?.() ?? [] } catch { raw = [] }
          const list = Array.isArray(raw) ? raw : ((raw as { namespaces?: unknown[] } | null)?.namespaces ?? [])
          const hit = (list as Array<{ ns?: string; revision?: number }>).find((entry) => entry.ns === 'dsh-browser-cdp')
          if (hit === undefined) return { ok: false, reason: '设置节 dsh-browser-cdp 不在 profile 文档里' }
          // P1-B (T4): write the split slots and clear the legacy alias, so the
          // doctor can tell a split activation from a legacy one. Both slots get
          // the id until T6 gives each reservation its own dropdown.
          await settings.update('dsh-browser-cdp', { activeTargetIdHeaded: targetId, activeTargetIdHeadless: targetId, activeTargetId: '' }, hit.revision ?? 0)
          // 切完立即重探一次通道，让下一次 /bcdp status 看到新链路。
          await cfg.refreshAttach?.()
          return { ok: true }
        },
      }
      // 老线没有 commands 服务时 lint 子纤维不激活，不抛错（与 plan-mode 同式）。
      injectable.call(ctx, ['commands'], (commandCtx: EgoContext) => {
        registerBcdpCommand(commandCtx, commandDeps)
      })
    }
  } catch (error) {
    ctx.logger?.warn?.(`dsh-browser-cdp: /bcdp command unavailable: ${(error as Error).message}`)
  }

  // 设置页翻 toolInjection / toolBrowse / toolExtended / toolEscape / toolJudge — volatile 热更 —当场重算注入—  // （与 prime-memory — applyToolSeals 同式：不需要重启插件）—
// 注册面固定 + 判定逐次求值，设置热更不需要重排注入面（以前这里 reapply 反注册）。
bridge.onChange(() => { /* volatile reads happen inside whenFor/gatePolicy */ })

  // ── R1: CDP attach cache — the bridge between settings and every spawn ────
  // `resolveEgoEnv` is synchronous and reads `defaultAttachCache`, so the cache
  // must be kept current. We re-probe the ACTIVATED target whenever settings
  // change (and once on startup). A changed resolved endpoint is pushed into
  // the cast worker via `setAttachEndpoint`, which returns true only when the
  // value actually moved — that is the signal to recycle the worker so the live
  // panel re-attaches to the same browser the tools now drive. No resolved
  // endpoint (local mode / nothing activated / unreachable) means "no remote
  // attach": the worker behaves exactly as before R1.
  // ego-cli degraded watch-panel frame poller: lives in the host half (owns
  // subprocess + attach state) and is started/stopped by the same refresh pass
  // that publishes the endpoint. Started ONLY when an ego-cli link owns routing,
  // no CDP ws resolved, the CLI is ready, and the operator kept the fallback on.
  const CLI_FRAME_INTERVAL_MS = 3000
  // Issue #60 — read-only liveness probe run before every cli-poll capture.
  // `--status` first (authoritative on the Linux port), process table second
  // (native ego lite has no `--status`), `undefined` when neither answers so an
  // unknown state never disables a working panel; only a definite `false` stops.
  const cliLivenessIo = createSubprocessCliIo(ctx.subprocess)
  const probeCliSourceAlive = async (): Promise<boolean | undefined> => {
    try {
      const resolvedNow = resolveConfig(bridge.source() as RawConfig)
      const eff = resolveEffectiveLinkForConfig(resolvedNow.links, resolvedNow)
      const linkCliPath = eff?.link?.kind === 'ego-cli' ? storedCliPath(eff.link) : ''
      const resolvedCli = resolveCliBinary({ cliPath: linkCliPath, bundled: VENDORED_EGO_BIN }, cliLivenessIo)
      const cliPath = resolvedCli.ok ? resolvedCli.path : ''
      return await probeCliBrowserRunning({
        cliPath,
        runStatus: async (path) => {
          const attempt = await cliLivenessIo.run({ argv: spawnArgvFor(preferredShape(path), path, ['--status']), stdin: '', timeoutMs: 2000 })
          return { stdout: attempt.stdout, stderr: attempt.stderr, exitCode: attempt.exitCode, timedOut: attempt.timedOut, spawnErrorCode: attempt.spawnErrorCode }
        },
        listProcesses: async () => {
          const argv = process.platform === 'win32' ? ['tasklist', '/FO', 'CSV', '/NH'] : ['ps', '-A', '-o', 'comm=']
          const attempt = await cliLivenessIo.run({ argv, stdin: '', timeoutMs: 2500 })
          if (attempt.timedOut || attempt.spawnErrorCode !== undefined || attempt.exitCode !== 0) return undefined
          return attempt.stdout
        },
      })
    } catch {
      return undefined
    }
  }
  const cliPoller = new CliFramePoller({
    intervalMs: CLI_FRAME_INTERVAL_MS,
    capture: () => spawnCliFrameCapture(ctx.subprocess, cfg, cfg.spaceTracker.lastActiveSpace()),
    isBusy: egoLockBusy,
    isSourceAlive: probeCliSourceAlive,
    onFrame: (frame) => broadcastCliFrames(
      frame.frames.map((f) => ({ targetId: f.targetId, png: f.png, fmt: f.fmt, url: f.url, title: f.title })),
      // Real tab inventory → the panel lists EVERY tab (multi-tab strip).
      frame.tabs.length > 0
        ? frame.tabs.map((t) => ({ targetId: t.targetId, url: t.url, title: t.title, active: t.active, lastActive: frame.updatedAt }))
        : undefined,
      frame.updatedAt,
      // Server-driven staleness budget so the panel labels an old frame instead
      // of rendering it as if it were live.
      CLI_FRAME_INTERVAL_MS * 2,
    ),
  })
  ctx.effect?.(() => () => cliPoller.stop())

  /** Read-only inventory broadcast shared by ⟳ sync and the pre-tool alignment. */
  const tabbitSyncDeps = (cliPath: string): RefreshSyncDeps => ({
    listTabs: async () => {
      const name = _tabbitLastTaskName || 'dsh-panel-read'
      const res = await tabbitListTabs(ctx.subprocess, cliPath, name)
      if (!res || res.tabs.length === 0) return null
      const nextWindow = chooseTabbitWindow(res.tabs, _tabbitLastActiveTabId, res.focusedWindowId)
      if (nextWindow !== _tabbitWindowId) {
        _tabbitWindowId = nextWindow
        _tabbitGoodRows = []
        _tabbitGoodRowsAt = 0
      }
      Object.assign(_tabbitTabCache, res, { updatedAt: Date.now() })
      bumpTick('ran')
      return res
    },
    captureFrame: async () => {
      const before = snapshotStats().frame.total
      await tabbitFrameTick()
      return { ok: snapshotStats().frame.total > before, bytes: 0 }
    },
    rememberTask: () => { /* adoption is not offered; see refresh-sync.ts */ },
    publish: () => {
      // Explicit refresh / pre-tool alignment: list EVERY window's tabs ("最全").
      // The 3 s poller keeps the window-scoped view, which is what kills the
      // duplicated-pill effect during normal watching.
      const rows = tabbitSpaceRows('all').tabs
      if (rows.length === 0) return
      _tabbitGoodRows = rows
      _tabbitGoodRowsAt = Date.now()
      broadcastCliSpaces(rows)
    },
    pickActive: (rows) => (_tabbitLastActiveTabId !== null
      ? String(_tabbitLastActiveTabId)
      : rows.find((row) => row.active)?.targetId ?? rows[0]?.targetId ?? ''),
  })

  /**
   * "Align the panel to the browser BEFORE the LLM acts."
   *
   * The tool call itself is what changes the browser, so the strip must not lag by
   * a whole action: each `bcdp_*` starts with a read-only inventory pass (one
   * `tabs` process, no receipts, no ownership), so the panel already shows the tab
   * set the call is about to work on. Fire-and-forget: tool latency must not wait
   * for it.
   */
  /**
   * \"Is anyone watching the panel?\" — the gate for every automatic source.
   *
   * `DSH_BCDP_FAKE_WATCHER=1` is a TEST HOOK (off by default): the host otherwise
   * cannot observe its own frame throughput without an authenticated panel
   * websocket, and that is exactly what 60s acceptance runs need. It only widens
   * the gate; it starts no browser and captures nothing by itself.
   */
  const watchersActive = (): boolean =>
    panelWatcherCount() > 0 || process.env.DSH_BCDP_FAKE_WATCHER === '1'
  const fakeWatcher = process.env.DSH_BCDP_FAKE_WATCHER === '1'
  if (fakeWatcher) {
    ctx.logger?.warn?.('dsh-browser-cdp: DSH_BCDP_FAKE_WATCHER=1 — treating the panel as watched (test hook)')
  }

  /**
   * Issue #60 — last eligibility snapshot the refresh pass computed, minus the
   * watcher term. `syncCliPoller()` re-evaluates the FULL predicate
   * (`cliFramePollActive`) at the end of every refresh pass and whenever the
   * panel watcher count changes, so the poller starts when a watcher connects
   * and stops the moment the last one leaves (or the browser is gone).
   */
  let cliPollGate: { ws: string | null; frames: string | undefined; attachStatus: string; enabled: boolean } = {
    ws: null,
    frames: undefined,
    attachStatus: 'unreachable',
    enabled: false,
  }
  const syncCliPoller = (): void => {
    const active = cliFramePollActive({ ...cliPollGate, watchers: panelWatcherCount(), fakeWatcher })
    if (active) cliPoller.start()
    else cliPoller.stop()
  }
  ctx.effect?.(() => onPanelWatcherChange(() => syncCliPoller()))

  /**
   * Snapshot of the automatic sources, refreshed every 30 s while anyone watches.
   *
   * Written to `~/.dsh/bcdp-panel-stats.json` because the web API needs a session
   * token that expires, and the app's stdout is truncated after boot — two reasons
   * \"frame rate\" and \"tab coverage\" could not be measured from outside.
   */
  let lastSnapshotAt = 0
  const writeStatsSnapshot = (): void => {
    const now = Date.now()
    if (now - lastSnapshotAt < 30_000) return
    lastSnapshotAt = now
    try {
      const snap = snapshotStats()
      const rows = tabbitSpaceRows()
      const covered = [..._tabbitFrameCovered.entries()]
        .map(([id, at]) => ({ targetId: String(id), at }))
        .sort((a, b) => b.at - a.at)
        .slice(0, 40)
      const payload = {
        at: new Date(now).toISOString(),
        link: (resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.kind ?? '') as string,
        task: _tabbitLastTaskName,
        fakeWatcher,
        tabs: rows.tabs.length,
        tabsWithWindow: rows.tabs.filter((t) => (t.windowId ?? 0) > 0).length,
        // Tabs that CAN be captured: tabbit's own start page cannot be acquired at
        // all, so coverage has to be measured against this denominator.
        tabsCapturable: rows.tabs.filter((t) => !/^(about:|chrome:|edge:|devtools:|data:)/.test(t.url || '') && !/\/newtab$/.test(t.url || '')).length,
        frame: snap.frame,
        tick: snap.tick,
        watch: getWatchCounters(),
        close: lastClose,
        coveredLast30min: covered.map((c) => c.targetId),
        receipts: describeReceipts(tabbitReceipts, _tabbitLastTaskName),
      }
      appendFileSync(dshHomePath('bcdp-panel-stats.json'), `${JSON.stringify(payload)}\n`)
    } catch { /* diagnostics must never break the poller */ }
  }

  const preToolAlign = (): void => {
    // Nobody is looking: don't spawn a `tabs` process for an invisible panel.
    // Same discipline as the frame poller (no watchers → no work), and it keeps
    // "a refused tool call never touches the CLI" true.
    if (!watchersActive()) return
    const eff = resolveEffectiveLinkForConfig(cfg.links, cfg)
    if (!eff || runtimeOfLink(eff.link)?.channel.tabbitInventory !== true) return
    const cli = resolveTabbitCli((eff.link as { cliPath?: string } | undefined)?.cliPath)
    if (!cli.found) return
    void runRefreshSync(
      { list: true, frame: false, adopt: false, reason: 'pre-tool-align' },
      tabbitSyncDeps(cli.cliPath),
    ).catch(() => { /* alignment is advisory */ })
  }
  // Same seam the tier pulse uses: markEgoToolCall() runs at the TOP of every
  // tool body, i.e. before the action — exactly where the strip has to be fresh.
  {
    const offAlign = onEgoActivity(() => { preToolAlign() })
    ctx.effect?.(() => offAlign)
  }

  /**
   * One on-demand capture of a specific tab (the panel's "刷新页面" / tab click).
   *
   * A tab that was never captured used to stay "暂无截图" forever, because frames
   * only ever followed the ACTIVE tab. Two details matter:
   *  - without a live task the capture has to create one (that is how tabbit
   *    works); we use a scratch name and `finish` it right after, so ownership is
   *    released and the next tool task can still acquire the tab;
   *  - the frame is broadcast before that release, so the picture stays.
   */
  const captureTabbitTab = async (tabId: number): Promise<{ ok: boolean; url: string; title: string; bytes: number }> => {
    const eff = resolveEffectiveLinkForConfig(cfg.links, cfg)
    if (!eff || runtimeOfLink(eff.link)?.channel.tabbitInventory !== true) {
      return { ok: false, url: '', title: '', bytes: 0 }
    }
    const cli = resolveTabbitCli((eff.link as { cliPath?: string } | undefined)?.cliPath)
    if (!cli.found) return { ok: false, url: '', title: '', bytes: 0 }
    // Single-flight: a burst of tab clicks must not stack N capture processes on
    // the executor (each one is up to an 8 s CLI call). Later callers get the
    // frame from the broadcast that is already in flight.
    if (_tabbitShotInFlight) return { ok: false, url: '', title: '', bytes: 0 }
    _tabbitShotInFlight = true
    const ownTask = _tabbitLastTaskName !== ''
    // Ownership first: a tab held by another task answers TAB_OWNERSHIP_CONFLICT,
    // so the capture has to run as whoever owns it (usually `dsh-panel`).
    const ownerTask = await tabbitOwnerOf(ctx, cli.cliPath, tabId)
    // …and the panel task must not hoard pages, or tabbit waits for every one of
    // them before attaching (PAGE_ATTACHMENT_TIMEOUT).
    await releaseOverOwnedPanelTask(ctx, cli.cliPath)
    const taskName = ownerTask || (ownTask ? _tabbitLastTaskName : CLOSE_SCRATCH_TASK)
    const scratchCreated = taskName === CLOSE_SCRATCH_TASK && ownerTask === ''
    const outPath = tabbitFramePathFor(tabId)
    try {
      // On-demand capture keeps the OLD, generous deadline: a user who clicked is
      // willing to wait, and a cold background tab can easily need >3.5 s (the
      // polling deadline) for its first paint.
      const { receipt } = await runTabbitSnippet(ctx.subprocess, buildFrameCaptureSnippet(outPath, undefined, 8000), {
        cliPath: cli.cliPath,
        taskName,
        requestId: `shot-${Date.now()}-${tabId}`,
        tabId,
      })
      const data = receipt.data as { path?: string; url?: string; title?: string; skipped?: string } | undefined
      if (!receipt.ok || typeof data?.path !== 'string') {
        return { ok: false, url: data?.url ?? '', title: data?.title ?? '', bytes: 0 }
      }
      const png = readFileSync(data.path)
      broadcastCliFrames(
        [{ targetId: String(tabId), png, fmt: 'jpeg', url: data.url ?? '', title: data.title ?? '' }],
        tabbitSpaceRows().tabs,
        Date.now(),
      )
      return { ok: true, url: data.url ?? '', title: data.title ?? '', bytes: png.length }
    } catch {
      return { ok: false, url: '', title: '', bytes: 0 }
    } finally {
      _tabbitShotInFlight = false
      if (scratchCreated) {
        // Release the scratch task: keep (not --discard), so the tab survives.
        await tabbitFinishTask(ctx.subprocess, cli.cliPath, taskName, false).catch(() => undefined)
      }
    }
  }

  const captureOnDemand = async (targetId: string): Promise<Record<string, unknown>> => {
    const tabId = Number(targetId)
    if (!Number.isFinite(tabId) || tabId <= 0) return { ok: false, reason: 'bad-target' }
    const shot = await captureTabbitTab(tabId)
    return { ok: shot.ok, action: 'capture', targetId, bytes: shot.bytes, url: shot.url, title: shot.title }
  }

  /**
   * POST /api/bcdp/sync — what the panel's ⟳ should mean: "show me the active
   * object now", without waiting for a tool call. The header button never had a
   * handler, so a restart left the panel empty until the agent happened to run a
   * `bcdp_*` — which is exactly the complaint this answers.
   *
   * Per channel (see runtime/refresh-sync.ts for the measured CLI semantics):
   *  - cdp: re-run the attach pass, so the worker re-reads spaces;
   *  - tabbit: read-only `tabs --task` (no task, no ownership, no browser launch)
   *    → the strip appears immediately; a frame only when a task already exists,
   *    because adopting needs the real `dsh-<session>` name we do not have here;
   *  - ego-cli / lightpanda: probe only, gated by `allowProbeColdStart`.
   */
  const syncOnRefresh = async (): Promise<Record<string, unknown>> => {
    const eff = resolveEffectiveLinkForConfig(cfg.links, cfg)
    const kind = (eff?.link?.kind ?? '') as RefreshSyncKind
    const plan = planRefreshSync({
      kind,
      hasTask: _tabbitLastTaskName !== '',
      allowColdStart: cfg.allowProbeColdStart === true,
    })
    if (plan.reason === 'worker-attach' || plan.reason === 'probe-only') {
      const ready = await runCdpRefreshPass()
      return { ok: true, action: plan.reason === 'worker-attach' ? 'attach' : 'probe', ready, reason: plan.reason }
    }
    if (kind !== 'tabbit-cli' || !eff) return { ok: false, reason: plan.reason }
    const cli = resolveTabbitCli((eff.link as { cliPath?: string } | undefined)?.cliPath)
    if (!cli.found) return { ok: false, reason: 'tabbit-cli-missing', error: cli.error }
    const result = await runRefreshSync(plan, tabbitSyncDeps(cli.cliPath))
    return { ok: true, action: 'tabbit-sync', ...result }
  }

  // Tabbit tab inventory poller: 3s interval, one pass in flight at a time.
  // Two hard lessons are baked into this shape:
  //  - Tab ownership is PER TASK. A fixed `dsh-<token('poll')>` task invented an
  //    owner nobody had, so the inventory could describe SOMEONE ELSE's tabs
  //    while the agent's own stayed invisible — and the ids it produced did not
  //    match the frames captured under `_tabbitLastTaskName`.
  //  - `tabbitListTabs` allows a 10s grace while the tick is 3s: without a gate,
  //    up to four `tabs` processes stack against the same executor. The run queue
  //    is that gate now (opportunistic: a busy lane drops the tick).
  const tabbitTabTimer = setInterval(async () => {
    bumpTick('scheduled')
    const eff = resolveEffectiveLinkForConfig(cfg.links, cfg)
    if (runtimeOfLink(eff?.link)?.channel.tabbitInventory !== true || !eff) return
    // Same budget discipline as the frame poller: an inventory nobody reads is
    // still a subprocess every 3 s. (It creates no receipt, but it costs a spawn
    // and takes the lane away from tool calls.)
    if (!watchersActive()) {
      bumpTick('no-watchers')
      // Give up a PANEL-owned task after a minute of nobody watching: holding the
      // user's tab is a real side effect, so it must not outlive the audience.
      if (_tabbitLastTaskName === TABBIT_PANEL_TASK) {
        if (_tabbitWatcherGoneAt === 0) _tabbitWatcherGoneAt = Date.now()
        if (Date.now() - _tabbitWatcherGoneAt > 60_000) {
          _tabbitWatcherGoneAt = 0
          const cliX = resolveTabbitCli((eff.link as { cliPath?: string } | undefined)?.cliPath)
          _tabbitLastTaskName = ''
          if (cliX.found) void tabbitFinishTask(ctx.subprocess, cliX.cliPath, TABBIT_PANEL_TASK, false).catch(() => undefined)
        }
      }
      return
    }
    _tabbitWatcherGoneAt = 0
    // Someone is watching: refresh the out-of-band health snapshot (30 s cadence).
    writeStatsSnapshot()
    const cli = resolveTabbitCli((eff.link as { cliPath?: string } | undefined)?.cliPath)
    if (!cli.found) { bumpTick('no-cli'); return }
    // No owner yet: the panel itself takes one instead of waiting for a tool call.
    //
    // This is the decoupling the user asked for — screenshots used to require a
    // `bcdp_*` to establish the task, so a freshly restarted panel had no picture
    // until the conversation did something. A watcher is enough consent: one
    // read-only `tabs` needs no task, and the first capture creates `dsh-panel`
    // on the tab the user is looking at. Tool calls adopt the same name
    // afterwards, so there is still exactly ONE owner.
    if (_tabbitLastTaskName === '' && watchersActive()) {
      _tabbitLastTaskName = TABBIT_PANEL_TASK
      bumpTick('adopted')
    }
    const ownerTask = _tabbitLastTaskName
    if (ownerTask === '') { bumpTick('no-owner'); return }
    // Opportunistic: the queue drops this tick when a tool call (or a frame
    // capture) already owns the lane, which is why the old in-flight flag and
    // the `egoLockBusy()` peek are gone — they only made the race smaller.
    let result: Awaited<ReturnType<typeof tabbitListTabs>> | null
    try {
      result = await backendQueue.latest({
        key: BACKEND_LANE,
        run: () => tabbitListTabs(ctx.subprocess, cli.cliPath, ownerTask),
      })
    } catch {
      bumpTick('error')
      return
    }
    if (result === null) { bumpTick('dropped-busy'); return }
    // A failed/empty answer must never clear the cache: the panel's tab rows
    // and every `--tab` target come from here, so an empty overwrite sends
    // broadcastCliFrames back to a synthetic single row whose targetId the
    // frames (bound by tabId) cannot match — the panel then flickers once and
    // goes blank. Keep the last good list; the next tick corrects it.
    if (result.tabs.length > 0) {
      // Pick the window the agent lives in (see chooseTabbitWindow): its own tab
      // first, else the focused window, else the first tab's window. A window
      // switch invalidates the cached rows so the strip rebuilds instead of
      // mixing two windows' tabs.
      const nextWindow = chooseTabbitWindow(result.tabs, _tabbitLastActiveTabId, result.focusedWindowId)
      if (nextWindow !== _tabbitWindowId) {
        _tabbitWindowId = nextWindow
        _tabbitGoodRows = []
        _tabbitGoodRowsAt = 0
      }
      Object.assign(_tabbitTabCache, result, { updatedAt: Date.now() })
      bumpTick('ran')
      // ONE job per cycle: the capture used to be its own 3 s `latest()` job on the
      // same lane, and the two starved each other forever (measured: frame
      // dropped-busy 100%, ok 0, receipts 0/1024). Run it here, in the same lane
      // slot, after the inventory is fresh — that is what makes a frame possible.
      try {
        await tabbitFrameTick()
      } catch { /* frame failures are counted inside the tick */ }
    } else {
      bumpTick('empty')
      if (_tabbitTabCache.tabs.length > 0) {
        ctx.logger?.info?.('dsh-browser-cdp: tabbit inventory returned empty; keeping the previous list')
      }
    }
  }, 3000)
  ctx.effect?.(() => () => clearInterval(tabbitTabTimer))

  // Tabbit frame poller: captures the agent's active tab every 3s for the
  // observation window. The run queue is the single-flight gate now: a tick that
  // arrives while a tool call (or the inventory pass) owns the lane is dropped,
  // because a frame captured then would describe a page that is already moving.
  // Last skip reason logged, so a persistent skip (blank page / stuck capture)
  // prints once instead of every 3 s.
  let tabbitFrameSkipLogged = ''
  // Scratch file the CLI writes each frame into. One path PER TAB: 全模式 captures
  // several tabs in one tick, and a shared path would let the second capture
  // overwrite the first before the host read it.
  const tabbitFramePathFor = (tabId: number | string): string =>
    join(tmpdir(), `dsh-browser-cdp-frame-${process.pid}-${String(tabId)}.jpg`)
  /** Round-robin cursor: superseded by _tabbitFrameCovered (kept for the 仅激活 path). */
  /** tabId → last successful capture. Drives coverage (oldest-first) in 全模式. */
  const _tabbitFrameCovered = new Map<number, number>()
  /** 上一份非空的 tab 清单：瞬时拉不到列表时用它撑住面板，避免退到合成单行。 */
  let _tabbitGoodRows: TabbitSpaceRow[] = []
  let _tabbitGoodRowsAt = 0
  // Receipt-budget guard for the observation face (see tabbit-receipts.ts):
  // every captured frame is one `nodejs` receipt out of the SAME 1024 budget the
  // tool calls draw on. Measured incident: the poller alone filled it in ~51 min
  // and every bcdp_* call then died with empty stdout.
  let tabbitFrameNextAt = 0
  let tabbitFrameStreak = 0
  let tabbitFrameDigest = ''
  // A recycle finishes + recreates the task, so every row/tab id we remember is
  // stale by definition. Drop them, or the panel keeps binding frames to ids
  // that no longer exist (the "flicker once then blank" failure).
  tabbitOnRecycle = () => {
    tabbitFrameNextAt = 0
    tabbitFrameStreak = 0
    tabbitFrameDigest = ''
    _tabbitGoodRows = []
    _tabbitGoodRowsAt = 0
  }
  const tabbitFrameTick = async (): Promise<void> => {
    const eff = resolveEffectiveLinkForConfig(cfg.links, cfg)
    // Counted exits: a silent `return` here made "the tick never ran" look like
    // "the lane dropped it" for three debugging rounds.
    if (runtimeOfLink(eff?.link)?.channel.frames !== 'tabbit-poll' || !eff) { bumpFrame('not-tabbit'); return }
    // Nobody is watching the panel: don't spend the shared receipt budget on
    // pictures nobody will see (this is the single biggest saver — ~1 receipt
    // every 3 s used to burn the 1024 wall in about 51 minutes).
    if (_closeInFlight) { bumpFrame('closing'); return }
    if (!watchersActive()) { bumpFrame('no-watchers'); return }
    // Idle backoff: an unchanged page does not need a fresh capture every 3 s.
    if (Date.now() < tabbitFrameNextAt) { bumpFrame('backoff'); return }
    const cli = resolveTabbitCli((eff.link as { cliPath?: string } | undefined)?.cliPath)
    if (!cli.found) { bumpFrame('no-cli'); return }
    // Must use the SAME task name as the tool call (Tabbit ownership is per-task).
    // With panel adoption this is `dsh-panel`; the capture itself creates it.
    if (!_tabbitLastTaskName) { bumpFrame('no-owner'); return }
    try {
      // `--tab` is REQUIRED. Without it the CLI runs the snippet against the
      // task's DEFAULT page, which is a fresh about:blank: the panel gets
      // nothing and the capture burns the full hard deadline. Target the tab a
      // tool actually drove, else whatever the (window-scoped) inventory flags
      // as active — never a tab from another window.
      const inv = tabbitSpaceRows()
      const rowActive = inv.tabs.find((row) => row.active === true)?.targetId
      const activeTab = _tabbitLastActiveTabId ?? (rowActive === undefined ? undefined : Number(rowActive))
      // rows 为空时不能直接丢给广播：那会命中 `lastCliSpaces = null` 分支、退回
      // 合成单行，而图是按真实 tabId 绑定的，两者对不上就是白屏。给 30s 的
      // 「沿用上一份非空清单」窗口，超过才承认真没有 tab。
      if (inv.tabs.length > 0) {
        _tabbitGoodRows = inv.tabs
        _tabbitGoodRowsAt = Date.now()
      }
      const rows = inv.tabs.length > 0
        ? inv.tabs
        : (Date.now() - _tabbitGoodRowsAt < 30_000 ? _tabbitGoodRows : [])
      // Capture plan for this tick:
      //  - 仅激活: the active tab only (1 CLI run).
      //  - 全模式: the active tab EVERY tick (it is what the user watches) plus ONE
      //    background tab by round-robin, so N tabs cost 2 runs per tick and each
      //    background tab still refreshes every N×3s. Capturing all N in one tick
      //    would mean N CLI processes on the same executor and would stall the
      //    panel past its own cadence.
      // FOCUSED TAB ONLY (user decision): tabbit can only capture owned pages, and
      // every extra owned page makes EVERY later call wait for one more attach.
      // So the poller watches the tab the agent is on; the strip still lists all
      // tabs, and a per-tab frame is fetched on demand when the user clicks one.
      const plan: Array<number | undefined> = [typeof activeTab === 'number' ? activeTab : undefined]
      const images: Array<{ targetId: string; png: Buffer; fmt: 'jpeg'; url: string; title: string }> = []
      let sawSkip = ''
      let sawNoPath: unknown = null
      // 全模式: ONE call captures every page the task owns, exactly like the old
      // ego route's per-tab CDP sessions (no activation, so background tabs get
      // pictures too). Falls through to the per-tab plan if it yields nothing.
      // In 全模式 the multi-page pass already covers every OWNED page; running the
      // per-tab acquisition loop on top of it doubled the calls per cycle and made
      // the inventory time out (`tick empty` 12/51, frame.ok 18 → 2). Acquisition
      // happens on demand instead (tab click / 刷新页面 / the panel's own capture),
      // which grows the owned set without hammering the executor every cycle.
      for (const tabId of (images.length > 0 ? [] : plan)) {
        const outPath = tabbitFramePathFor(tabId ?? 'active')
        const js = buildFrameCaptureSnippet(outPath)
        // NO `timeoutMs` here: the CLI rejects anything below 60000, and a 60 s
        // poll window is meaningless for a 3 s cadence anyway. The short deadline
        // lives inside the snippet (TABBIT_CAPTURE_DEADLINE_MS), so a stuck
        // capture returns in ~8 s instead of holding the executor.
        const { receipt } = await runTabbitSnippet(ctx.subprocess, js, {
          cliPath: cli.cliPath,
          taskName: await (async () => {
            if (typeof tabId !== 'number') return _tabbitLastTaskName
            const owner = await tabbitOwnerOf(ctx, cli.cliPath, tabId)
            await releaseOverOwnedPanelTask(ctx, cli.cliPath)
            return owner || _tabbitLastTaskName
          })(),
          requestId: `frame-${Date.now()}-${tabId ?? 'active'}`,
          ...(typeof tabId === 'number' ? { tabId } : {}),
        })
        const data = receipt.data as { path?: string; url?: string; title?: string; skipped?: string; error?: string } | undefined
        if (receipt.ok && data?.skipped !== undefined) {
          sawSkip = `${data.skipped}:${data.error ?? ''}`
          bumpFrame('skipped')
          continue
        }
        if (receipt.ok && typeof data?.path === 'string') {
          _tabbitFrameCovered.set(tabId ?? -1, Date.now())
          images.push({
            targetId: tabId === undefined ? '' : String(tabId),
            png: readFileSync(data.path),
            fmt: 'jpeg',
            url: data.url ?? '',
            title: data.title ?? '',
          })
          continue
        }
        if (receipt.ok) sawNoPath = data ?? null
        else if (receipt.status !== 'queued' && receipt.status !== 'running') {
          ctx.logger?.warn?.(`dsh-browser-cdp: tabbit frame capture failed: ${receipt.error?.message ?? receipt.status}`)
        }
      }
      // `skipped` covers both "page is blank" and "capture did not answer in
      // time". Both are expected, neither is an error worth warning about every
      // 3 s — log once per distinct reason so a genuinely stuck tab is visible
      // without flooding the log.
      if (images.length === 0) {
        if (sawSkip !== '' && tabbitFrameSkipLogged !== sawSkip) {
          tabbitFrameSkipLogged = sawSkip
          ctx.logger?.info?.(`dsh-browser-cdp: tabbit frame skipped (${sawSkip})`)
        } else if (sawNoPath !== null) {
          // `ok` without a path means the receipt value was demoted to a `resource`
          // (no `value` field). That is the silent failure that kept the panel empty
          // while every capture still reported success — never swallow it.
          ctx.logger?.warn?.(`dsh-browser-cdp: tabbit frame receipt carried no path (data=${JSON.stringify(sawNoPath).slice(0, 120)})`)
        }
        return
      }
      tabbitFrameSkipLogged = ''
      bumpFrame('ok')
      // Three identical frames → 10 s, six → 30 s; any change snaps back to 3 s.
      // A cheap digest is enough: length + head/tail bytes of each image.
      const digest = images
        .map((image) => `${image.targetId}:${image.png.length}:${image.png.subarray(0, 8).toString('hex')}:${image.png.subarray(-8).toString('hex')}`)
        .join('|')
      if (digest === tabbitFrameDigest) tabbitFrameStreak += 1
      else { tabbitFrameDigest = digest; tabbitFrameStreak = 0 }
      tabbitFrameNextAt = tabbitFrameStreak >= 6 ? Date.now() + 12_000 : tabbitFrameStreak >= 3 ? Date.now() + 6_000 : 0
      // One cycle → one `spaces` + one `frame` per captured tab. The rows are the
      // real inventory, so the strip lists every tab and the images bind by id.
      // 但面板跟随的那一行必须是本轮真拍到的 tab，否则客户端会拿它去淘汰
      // frameCache 里刚到的帧（见 rowsWithPrimaryActive）。
      // De-dup by targetId: the multi-page pass and the per-tab plan can both
      // produce the same tab (the plan's tab is also owned, hence visible to
      // `context.pages()`). Keep the FIRST (multi) because it is the newer bytes.
      {
        const seen = new Set<string>()
        for (let i = images.length - 1; i >= 0; i -= 1) {
          const key = images[i].targetId || `url:${images[i].url}`
          if (seen.has(key)) images.splice(i, 1); else seen.add(key)
        }
      }
      const primaryId = typeof plan[0] === 'number' ? String(plan[0]) : (images[0]?.targetId ?? '')
      broadcastCliFrames(images, rowsWithPrimaryActive(rows, primaryId), Date.now())
    } catch (err) {
      ctx.logger?.warn?.(`dsh-browser-cdp: tabbit frame poller error: ${String((err as Error)?.message ?? err)}`)
    }
  }
  // The frame capture runs INSIDE the inventory tick (see tabbitTabTimer).
  //
  // It used to be its own 3 s `latest()` job on the same `BACKEND_LANE`, and the
  // two jobs starved each other permanently: measured `frame{total:29,
  // dropped-busy:29, ok:0}` with `receipts 0/1024` — not one capture ever started,
  // while the inventory tick ran every time. One lane, one job per cycle.

  // One attach pass. The SCHEDULING (debounce / min interval / shared result /
  // latest-wins) lives in src/runtime/probe-scheduler.ts — it used to be inline
  // here, which is why its rules could not be unit-tested.
  /** Last ws handed to the worker; a differ means the browser was relaunched. */
  let lastAttachWs: string | null = null
  /** Last channel owner (id|reason); a differ is logged so takeovers are visible. */
  let lastOwnerKey: string | null = null
  const runCdpRefreshPass = async (): Promise<boolean> => {
    let changed = false
    try {
        const resolved = resolveConfig(bridge.source() as RawConfig)
        // Re-confirm the top-priority channel FIRST: activation if usable,
        // else the first enabled link in sequence order. Every links event
        // (enable/activation toggle, reorder, add, remove) lands here through
        // bridge.onChange, and the owner change is logged — never silent.
        const owner = resolveEffectiveLinkForConfig(resolved.links, resolved)
        const ownerKey = owner ? `${owner.link.id}|${owner.reason}` : 'none'
        if (ownerKey !== lastOwnerKey) {
          lastOwnerKey = ownerKey
          ctx.logger?.info?.(
            owner
              ? `dsh-browser-cdp: channel owner: ${owner.link.label} [${owner.link.id}] (${owner.reason}${owner.demotedId ? `, over ${owner.demotedId}` : ''})`
              : 'dsh-browser-cdp: channel owner: none (no enabled link owns routing)',
          )
        }
        const attach = await refreshAttach({
          targets: resolved.links,
          activeTargetId: resolved.activeTargetId,
          mode: resolved.cdpMode,
          timeoutMs: resolved.cdpProbeTimeoutMs,
          cache: defaultAttachCache,
          // T2.15/T2.16 — M0.9 launcher wired: an authorized fallback now
          // launches a managed local browser instead of erroring out.
          fallback: {
            enabled: resolved.allowLocalFallback === true,
            chromePath: resolved.chromePath,
            chromeArgs: resolved.chromeArgs,
            localHeadless: resolved.localHeadless,
            headlessShell: resolved.headlessShell,
            userDataDir: resolved.localUserDataDir,
          },
          remoteEnabled: resolved.remoteEnabled,
          // 挂载闸门（issue #14）：localLaunchPolicy=on-demand（默认）时挂载
          // 不再 spawn 受管浏览器，推迟到首个真碰页面的 bcdp_* 调用
          // （defineEgoTool 的 ensureManagedBrowser）。eager 保留 1.12.2 行为。
          useLauncher: shouldLaunchOnMount(resolved.localLaunchPolicy, localBrowserPower),
          // Issue #22 M-C: advisory only — a live browser.json instance is
          // mentioned in a FAILED local-launch message, never routed to.
          liveInstancePort: liveBrowserStatePort,
          // 探测冷启动闸门（默认关）：关 = ego-cli 探测绝不把背后的浏览器拉起来，
          // 挂载/改设置不再弹浏览器窗口；首个真实 bcdp_* 调用才冷启动。
          cliProbeColdStart: resolved.allowProbeColdStart === true,
          // Tabbit bridge — existence-only probe (never `diagnose`: it may
          // cold-start the backing browser). A missing CLI becomes an
          // actionable `unreachable` instead of a blanket `ready`.
          tabbitProbe: (link) => {
            const cli = resolveTabbitCli(link.cliPath)
            return cli.found
              ? { ok: true, cliPath: cli.cliPath }
              : { ok: false, cliPath: cli.cliPath, code: 'tabbit-cli-missing', message: cli.error }
          },
          // Lightpanda backend — managed-serve extra args for `lightpanda` rows.
          lightpandaArgs: resolved.lightpandaArgs,
          // Obscura backend — managed-serve extra args for `obscura` rows.
          obscuraArgs: resolved.obscuraArgs,
          // Obscura backend — font dirs for the managed serve (CJK tofu fix).
          obscuraFontDir: resolved.obscuraFontDir,
          // Moli backend — managed-serve extra args for `moli` rows.
          moliArgs: resolved.moliArgs,
          // R7 — the local ego CLI link probes through the host subprocess
          // service, and gets our bundled harness only when it opts in.
          cliIo: createSubprocessCliIo(ctx.subprocess),
          sdkPath: PLUGIN_SDK_PATH,
          bundledCli: VENDORED_EGO_BIN,
        })
        const ws = attach.status === 'ready' && attach.wsUrl !== '' ? attach.wsUrl : null
        // A browser restart keeps the same endpoint but mints a NEW browser id, so
        // the cached ws goes stale while the endpoint string stays valid: record
        // the differ even when nothing downstream needed to act on it.
        if (ws !== null && ws !== lastAttachWs) lastAttachWs = ws
        if (setAttachEndpoint(ws, attach.status === 'ready' ? attach.engine ?? 'unknown' : null)) {
          changed = true
          void recycleWorker('cdp activation change').catch(() => null)
        }
        // Drive the degraded frame poller off the SAME state the worker uses: it
        // runs only for a ready ego-cli link with no CDP screencast and the
        // operator's fallback switch on. Any other configuration stops it so it
        // never contends with a live screencast worker.
        // Issue #60 — the degraded frame poller runs only while someone is
        // watching: record the eligibility snapshot and let syncCliPoller()
        // apply the shared predicate (which also carries the watcher term).
        cliPollGate = {
          ws,
          frames: runtimeOfLink(resolveEffectiveLinkForConfig(resolved.links, resolved)?.link)?.channel.frames,
          attachStatus: attach.status,
          enabled: resolved.cliFramePollEnabled === true,
        }
        syncCliPoller()
      } catch {
        /* best-effort: a failed probe must never break the settings apply */
      }
      return changed
  }

  const triggerCdpRefresh = createProbeScheduler(runCdpRefreshPass, {
    onPass: (latencyMs) => bumpProbe('run', latencyMs),
    onError: (error, latencyMs) => {
      bumpProbe('error', latencyMs)
      noteStatsError(String((error as Error)?.message ?? error))
    },
  })
  triggerCdpRef = triggerCdpRefresh
  // Keep the unsubscribe handle: relying on the fiber dying to drop a listener
  // leaves a stale closure (and a stale `triggerCdpRef`) alive across a hot
  // remount, which then probes with the PREVIOUS mount's config.
  const offSettingsChange = bridge.onChange(() => void triggerCdpRefresh())
  // Initial probe so the first bcdp_* call attaches without waiting for a change.
  void triggerCdpRefresh()
  // Drop stale attach state when the plugin unmounts; a fresh mount starts clean.
  ctx.effect?.(() => () => {
    triggerCdpRefresh.dispose()
    try { offSettingsChange() } catch { /* ignore */ }
    // 运行期开关随挂载生命周期走：热重载/重挂后必须回到 `auto`，否则一次
    // `/bcdp browser off` 会跨重载残留成「插件坏了」（它刻意不落盘）。
    localBrowserPower = 'auto'
    // 1.22.0 F2 — the launch-shape override is session state of THIS mount, not
    // a preference: dropping it on unmount is what makes a restart (or a hot
    // reload) return to the configured `localHeadless` instead of silently
    // staying headless because a switch happened once.
    resetHeadlessRuntimeOverride()
    // The executor closes over THIS mount's ctx/cfg; leaving it registered would
    // let a later dispatch run against a disposed context.
    setTabbitExecutor(null)
    setObscuraExecutor(null)
    // The obscura socket belongs to THIS mount: leaving it open would keep a
    // connection (and its target table) alive inside a disposed context.
    void disposeObscuraSession().catch(() => null)
    triggerCdpRef = undefined
    defaultAttachCache.reset()
    // A target id is a runtime handle: it must not survive the mount that owned
    // the browser, or the next attach would start by highlighting a dead row.
    defaultFocusStore.clear()
    resetStats()
  })
  // Realtime watch-panel host routes (/api/bcdp/*). Guarded: only meaningful
  // when the host exposes an HTTP server (web surface); headless safe-no-op.
  // The host service is `webServer` on the web shell (current runner). We only
  // reach for `webServer` here (declared in inject) so a strict-inject host
  // never trips on an undeclared `httpServer` read. [restored 2026-08-13: the
  // earlier disable dropped both the webServer inject and this registration,
  // killing the bottom-right live browser view. Plain-string `webServer`
  // inject resolves through fiber.store and is fully supported by cordis.]
  // [0.1.2 migration 2026-08-28] the strict service resolver returns undefined
  // for an UNDECLARED service, so the old `ctx.get?.('webServer')` guard was
  // silently undefined and the /api/bcdp/* watch routes were never installed —  // the watch panel had no data endpoints (sidebar tab showed the empty state
  // forever, zero errors). The official optional-service pattern is a nested
  // inject: the callback runs only once the service is available, and no-ops
  // on hosts without a web server (TUI / headless stay tools-only).
  installHttpSurface = (wctx) => {
    try {
      // One runner instance: the close path and the size/navigate/switch actions
      // must serialize behind the SAME ego lock, not two.
      const panelActions = makePanelActions(ctx, cfg)
      initCastServer(
        wctx as EgoContext,
        cfg,
        bridge,
        ffmpegManager,
        () => openAgentWindow(ctx, cfg),
        (opts) => importLoginCookies(opts, { subprocess: ctx.subprocess }),
        cliPoller,
        panelActions,
        () => tabbitSpaceRows(),
        // Closing a tab on a CLI channel: the panel's × must really close it,
        // not just drop the row. Tabbit can do it through its own runtime
        // (`page.close()` on the tab); other CLI channels answer 501.
        async (targetId: string): Promise<{ ok: boolean; reason: string }> => {
          const eff = resolveEffectiveLinkForConfig(cfg.links, cfg)
          // Tabbit has its own close path (below); an ego-cli link has no CDP
          // websocket but DOES expose browser.closeTab, so it closes through the
          // panel-action heredoc. Only a channel with neither answers 'cannot'.
          const __ch = runtimeOfLink(eff?.link)?.channel
          if (__ch?.tabbitInventory !== true) {
            if (__ch?.egoRuntime === true) {
              const out = await panelActions.closeTab({ targetId })
              if (out.ok === true) {
                // The strip is driven by the `spaces` SSE event, and on this channel
                // that event is normally piggybacked on a FRAME broadcast — which
                // early-returns when there is no picture (blank page, skipped
                // capture). A close is a structural change: push the new inventory
                // NOW, or the row lingers until the next successful capture (or
                // forever, if the panel is idle). Measured: the tab was really gone
                // from browser.listTabs() while the panel still listed it.
                void (async () => {
                  try {
                    const tabs = await panelActions.listTabs()
                    if (tabs.length > 0) broadcastCliSpaces(tabs)
                  } catch { /* the next poller tick will catch up */ }
                })()
                return { ok: true, reason: 'closed' }
              }
              const why = typeof out.reason === 'string' && out.reason !== '' ? out.reason : 'close-failed'
              return { ok: false, reason: why }
            }
            return { ok: false, reason: 'channel-cannot-close' }
          }
          const cli = resolveTabbitCli((eff?.link as { cliPath?: string } | undefined)?.cliPath)
          if (!cli.found) return { ok: false, reason: 'tabbit-cli-missing' }
          const tabId = Number(targetId)
          if (!Number.isFinite(tabId) || tabId <= 0) return { ok: false, reason: 'bad-target' }
          // B6 — never close the last tab. An empty space leaves the panel with a
          // strip no tool can recover from without opening a new tab first, and the
          // user reads it as 'the panel broke'.
          const invNow = tabbitSpaceRows()
          if (invNow.tabs.length <= 1 && invNow.complete) return { ok: false, reason: 'last-tab' }
          // DISPATCH, DON'T BLOCK. Measured behaviour of tabbit-cli 1.21.21:
          //
          //   available → an IDLE task closes a real tab in ~560 ms;
          //   owned     → `page.close()` under the busy poller queued for 80 s and left
          //               the tab open; dropping the claim first (`finish` keep, ~47 ms,
          //               the page is NOT closed) makes it fast again;
          //   claimed   → only the owning task may close it.
          //
          // Even on the fast path the whole chain (inventory + release + close +
          // verify) can outlive any HTTP deadline the panel can wait for, and every
          // extra second the user stares at a spinner. So the route DISPATCHES: it
          // answers 202 `pending`, and the row is removed by the next inventory
          // broadcast (~5 s) only if the tab is really gone. Nothing is faked — the
          // spaces list still comes from the browser, not from this handler.
          const startedAt = Date.now()
          const withDeadline = async <T>(work: Promise<T>, ms: number, fallback: T): Promise<T> => {
            return Promise.race([work, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))])
          }
          // B1 — the guard must cover the CLOSE, not just the inventory. Releasing it
          // in a `finally` around the lookup let the 3 s poller grab the executor the
          // instant the lookup ended, and the close receipt queued behind it. Release
          // at the end of the async chain, with a watchdog so a snippet that never
          // resolves cannot stall the poller forever.
          _closeInFlight = true
          let released = false
          const release = (): void => {
            if (released) return
            released = true
            _closeInFlight = false
          }
          const watchdog = setTimeout(release, CLOSE_INFLIGHT_MAX_MS)
          let state = ''
          let closer = CLOSE_SCRATCH_TASK
          let owner: string
          try {
            const inv = await withDeadline(tabbitListTabs(ctx.subprocess, cli.cliPath, TABBIT_PANEL_TASK), 3000, null)
            state = String(inv?.tabs.find((t) => t.tabId === tabId)?.state ?? '')
            // B2/B3 — ask the shared planner who may close this tab. Hard-coding
            // TABBIT_PANEL_TASK finished the wrong task whenever the tab was held by
            // a tool's own `dsh-<session>` task, so `owned` tabs could never close.
            if (state === 'owned' || state === 'claimed') {
              let tasks = _tabbitOwnerCache.at !== 0 && _tabbitOwnerCache.owners.has(tabId)
                ? [{ taskName: String(_tabbitOwnerCache.owners.get(tabId) ?? ''), ownedTabIds: [tabId] }]
                : []
              if (tasks.length === 0) {
                const diag = await withDeadline(tabbitDiagnose(ctx.subprocess, cli.cliPath), 3000, null)
                if (diag) tasks = parseTabbitTasks(diag.raw)
              }
              const candidates = planCloseTasks(tasks, tabId, _tabbitLastTaskName)
              owner = candidates[0] ?? ''
              if (state === 'owned' && owner !== '') {
                // Drop the claim first: closing under a busy owner queues for minutes.
                await withDeadline(tabbitFinishTask(ctx.subprocess, cli.cliPath, owner, false), 3000, undefined as never)
                // B4 — the task is gone, so its cached identity must go too, or the
                // poller keeps running against a dead task (EMPTY_OUTPUT / recycle).
                forgetTabbitTaskState()
                if (_tabbitLastTaskName === owner) _tabbitLastTaskName = ''
                _tabbitOwnerCache = { at: 0, owners: new Map() }
              }
              if (owner !== '') closer = owner
            }
          } catch { /* inventory is best-effort; the close below is the point */ }

          // Fire the close and return. Verification is the poller's next inventory.
          void runTabbitSnippet(
            ctx.subprocess,
            'await page.close().catch(() => {}); return { closed: page.isClosed() };',
            { cliPath: cli.cliPath, taskName: closer, requestId: `close-${Date.now()}`, tabId },
          ).then(async (fired) => {
            let stillThere = true
            try {
              const inv = await tabbitListTabs(ctx.subprocess, cli.cliPath, TABBIT_PANEL_TASK)
              stillThere = inv.tabs.some((t) => t.tabId === tabId)
            } catch { /* cannot verify */ }
            // B5 — the ONE terminal write for a dispatched close.
            lastClose = {
              tabId,
              task: closer,
              state: state || 'unknown',
              status: String(fired.receipt.status),
              closedByReceipt: !stillThere,
              stillThere,
              ms: Date.now() - startedAt,
              at: Date.now(),
            }
            if (!stillThere) {
              if (_tabbitLastActiveTabId === tabId) _tabbitLastActiveTabId = null
              _tabbitTabCache.tabs = _tabbitTabCache.tabs.filter((t) => t.tabId !== tabId)
              _tabbitTabCache.total = _tabbitTabCache.tabs.length
              broadcastCliSpaces(tabbitSpaceRows().tabs)
            } else {
              ctx.logger?.info?.(`dsh-browser-cdp: close tab ${tabId} via ${closer} did not close (${fired.receipt.status})`)
            }
          }).catch(() => {
            // B5 — the failure terminal state, written exactly once too.
            lastClose = {
              tabId,
              task: closer,
              state: state || 'unknown',
              status: 'error',
              closedByReceipt: false,
              stillThere: true,
              ms: Date.now() - startedAt,
              at: Date.now(),
            }
          }).finally(() => {
            clearTimeout(watchdog)
            release()
          })

          return { ok: true, reason: 'dispatched' }
        },
        // Tab activation / reload / goto on the tabbit channel. Without this the
        // panel's own actions fell through to the ego-cli heredoc runner and
        // answered 502 (observed in the user's network tab), so the buttons looked
        // dead even though the host was healthy.
        async (action: Record<string, unknown>) => {
          const eff = resolveEffectiveLinkForConfig(cfg.links, cfg)
          if (runtimeOfLink(eff?.link)?.channel.tabbitInventory !== true) return { ok: false, reason: 'unsupported-channel' }
          const cli = resolveTabbitCli((eff?.link as { cliPath?: string } | undefined)?.cliPath)
          if (!cli.found) return { ok: false, reason: 'tabbit-cli-missing' }
          const tabId = Number(action.targetId)
          if (!Number.isFinite(tabId) || tabId <= 0) return { ok: false, reason: 'bad-target' }
          // Same queue problem as close: a navigate/reload queued behind the frame
          // poller never runs (measured 80 s). Yield the executor while we act.
          _closeInFlight = true
          const owner = await tabbitOwnerOf(ctx, cli.cliPath, tabId)
          await releaseOverOwnedPanelTask(ctx, cli.cliPath)
          const taskName = owner || _tabbitLastTaskName || CLOSE_SCRATCH_TASK
          const isNavigate = action.type === 'navigate'
          const url = typeof action.url === 'string' ? action.url : ''
          // tabbit's own start page cannot be acquired at all (measured: the
          // acquisition sits `pending` and the task dies with TASK_CLOSED, ~30-80 s).
          // Refuse it up front instead of poisoning the task.
          const known = _tabbitTabCache.tabs.find((t) => t.tabId === tabId)
          const knownUrl = String(known?.url ?? '')
          if (/^(about:|chrome:|edge:|devtools:|data:)/.test(knownUrl) || /\/newtab$/.test(knownUrl)) {
            return { ok: false, reason: 'blank-tab', error: '该标签是浏览器自带的新标签页，无法被接管；请切到真实网页再操作' }
          }
          // CDP, not Playwright: `page.reload()` / `page.goto()` wait for a load
          // event this runtime never delivers (measured 80 s, status `pending`),
          // while `Page.reload` over the CDP session answers in 79 ms.
          const script = isNavigate
            ? (url !== ''
                ? `const cdp = await page.context().newCDPSession(page); await cdp.send('Page.navigate', { url: ${JSON.stringify(url)} }); return { ok: true, url: ${JSON.stringify(url)} };`
                : `const cdp = await page.context().newCDPSession(page); await cdp.send('Page.reload', { ignoreCache: false }); return { ok: true, url: page.url() };`)
            : `await page.bringToFront(); return { ok: true };`
          let receiptOut: Awaited<ReturnType<typeof runTabbitSnippet>>['receipt'] | null
          try {
            const ran = await runTabbitSnippet(ctx.subprocess, script, {
              cliPath: cli.cliPath,
              taskName,
              requestId: `${action.type ?? 'action'}-${Date.now()}`,
              tabId,
            })
            receiptOut = ran.receipt
          } finally {
            // ALWAYS released, including every early return above and a throw:
            // a stuck flag would freeze the frame poller forever.
            _closeInFlight = false
          }
          const receipt = receiptOut!
          if (!receipt.ok) {
            // A hung/unattachable call poisons the task for every later capture
            // (subsequent calls time out waiting for owned pages). Release it so
            // the next cycle starts from a clean task. `pending` is not in the
            // receipt union, hence the string compare.
            const st = String(receipt.status)
            if (st === 'pending' || st === 'running' || st === 'queued' || st === 'interrupted') {
              await tabbitFinishTask(ctx.subprocess, cli.cliPath, taskName, false).catch(() => undefined)
              _tabbitOwnerCache = { at: 0, owners: new Map() }
            }
            return { ok: false, reason: `tabbit-${st}` }
          }
          // A reload/goto leaves the tab without a frame until something captures
          // it — the poller follows the ACTIVE tab, so capture it here.
          if (isNavigate) {
            _tabbitLastActiveTabId = tabId
            void captureTabbitTab(tabId)
          }
          return { ok: true, url: (receipt.data as { url?: string } | undefined)?.url ?? '' }
        },
        // Panel ⟳ — see syncOnRefresh above.
        syncOnRefresh,
        // Panel "刷新页面" / tab click — one frame of THAT tab, on demand.
        captureOnDemand,
      )
    } catch (err) {
      ctx.logger?.warn?.(
        `dsh-browser-cdp: cast server init failed: ${(err as Error)?.message ?? err}`,
      )
    }
    // Runtime capability gateway (/bcdp/api/cdp-status | cdp-probe |
    // ffmpeg-status | ffmpeg-check | ffmpeg-install) — serves the browser
    // half's capability polling. 0.1.7: the config get/set pair is retired —    // config writes go through the declarative settings form (configForms).
    // Same webServer the cast server uses; guarded so a headless host without
    // webServer is a no-op.
    try {
      registerEgoBrowserGateway(wctx as EgoContext, bridge, ffmpegManager, {
        // 会话 —工作— picks 目录（workspaceRegistry 按会话解析；无注—        // 工作区或多个候选时返回 undefined，网关给 409 不猜）。同
        // dsh-paste-dock — resolveWorkspaceDir 语义—
        resolveDir: (sessionId: string | undefined) => {
          try {
            const registry = (typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : undefined) as
              | WorkspaceRegistryLike
              | undefined
            const workspaces = (registry ? registry.list() : []) ?? []
            if (workspaces.length === 0) return undefined
            if (sessionId) {
              const owned = workspaces.find((w) => w.sessionIds.includes(sessionId))
              if (owned) {
                const dir = workspaceMainDirectory(registry, owned)
                return dir === undefined ? undefined : dir + '/picks'
              }
            }
            if (workspaces.length === 1) {
              const dir = workspaceMainDirectory(registry, workspaces[0])
              return dir === undefined ? undefined : dir + '/picks'
            }
            return undefined
          } catch {
            return undefined
          }
        },
        // Tab-anchor reports on the routes that own no CDP websocket (ego CLI /
        // Tabbit): the gateway calls this instead of 409ing, so @-quoting a tab
        // works on every link kind and lands in the SAME picks bucket.
        fallbackTabReport: makeFallbackTabReport(ctx, cfg),
        // task_5_5 — the overlay's record button drives the same bcdp_record
        // ops as the tool (same cdpMode=local gate, same recorder singleton).
        recordOp: async (op, args) => runRecordOp(op, args ?? {}, {
          cdpMode: cfg.cdpMode,
          recorder: getRecorder(),
        }),
      })
    } catch (err) {
      ctx.logger?.warn?.(
        `dsh-browser-cdp: capability gateway init failed: ${(err as Error)?.message ?? err}`,
      )
    }
    // 设置桥（老线数据臂，session-guard settings-bridge 同式）：—.1.5 —    // configForms，client 设置卡走 /api/dsh-browser-cdp/settings/* 读写宿主
    // settings 服务。rc.1+ 上路由无害冗余（卡仍走原— configForms 臂）—
    try {
      registerSettingsBridge(wctx, ctx)
    } catch (err) {
      ctx.logger?.warn?.(
        `dsh-browser-cdp: settings bridge init failed: ${(err as Error)?.message ?? err}`,
      )
    }
  }
  // 补装排队的那次（回调早于装配完成时发生）
  for (const pending of pendingHttpCtx.splice(0)) installHttpSurface(pending)
  // Idle reaper (issue #47, opt-in via the idleTimeoutMin setting): the
  // backing Chromium is a singleton that otherwise only stops on --stop or
  // host teardown — measured at ~425 MB idle. After N minutes without an
  // bcdp_* call, gracefully --stop it; the next bcdp_* call cold-starts it
  // (2-4s). Watching the panel does NOT count as activity (documented in the
  // setting hint). Runs on a 60s interval; cleanup clears the timer.
  ctx.effect?.(() => {
    if (cfg.idleTimeoutMin <= 0) return
    let reapedFor = 0 // the activity timestamp we already reaped for
    const timer = setInterval(() => {
      void (async () => {
        try {
          const last = getLastEgoActivity()
          if (!shouldReapBrowser(Date.now(), last, cfg.idleTimeoutMin)) return
          if (last <= reapedFor) return // already reaped for this idle stretch
          // R4/F3 — NEVER send `--stop` to an `ego-cli` link: that browser is
          // the user's own daily instance, not an agent-owned one. The command
          // is currently an unknown no-op on the native CLI, but "fixing" it
          // would kill the user's browser — an explicit non-goal, not a TODO.
          const reaperLink = effectiveChannel(cfg).effective?.link
          if (runtimeOfLink(reaperLink)?.ownsUserBrowser === true) {
            reapedFor = last
            ctx.logger?.info?.(`dsh-browser-cdp: idle reaper skipped: ${reaperLink?.kind} owns the user's browser (never --stop it)`)
            return
          }
          // T2.14 — a locally launched managed browser reaps by pid, not CLI.
          try {
            const { localBrowserInfo, stopLocalBrowser } = await import('./cdp/launcher.ts')
            if (await localBrowserInfo()) {
              await stopLocalBrowser()
              ctx.logger?.info?.('dsh-browser-cdp: idle reaper stopped the locally launched browser')
            }
          } catch { /* launcher reap is best-effort */ }
          // P1-E (T14): 回收即回收预热状态 —— 下一次解锁会重新预热。
          prewarm.reset()
          // Only reap when the state file says a browser is up. A stale
          // browser.json makes --stop a harmless no-op, so no pid liveness
          // check is needed here.
          const e = process.env
          const isWin = process.platform === 'win32'
          const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || '' : homedir())
          const stateDir =
            e.EGO_LINUX_STATE_DIR ||
            (isWin
              ? (e.LOCALAPPDATA || `${home}\\AppData\\Local`) + '\\ego-lite-linux'
              : `${e.XDG_STATE_HOME || `${home}/.local/state`}/ego-lite-linux`)
          const { readFile } = await import('node:fs/promises')
          try {
            await readFile(`${stateDir}/browser.json`, 'utf8')
          } catch {
            return // no state file — no browser — nothing to reap
          }
          reapedFor = last
          ctx.logger?.info?.(`dsh-browser-cdp: idle reaper stopping the backing browser after ${cfg.idleTimeoutMin}min without bcdp_* activity`)
          const handle = ctx.subprocess.spawn({
            argv: [process.execPath, cfg.egoBin, '--stop'],
            cwd: process.cwd(),
            env: resolveEgoEnv(cfg),
            stdio: {
              stdin: { data: '' },
              stdout: { maxBytes: 1024 },
              stderr: { maxBytes: 1024 },
            },
            graceMs: 8_000,
          })
          handle.done.catch(() => null)
          // 分级注入：闲置回收即收面——把注入面收回常驻的 `bcdp_status`，下一次活动再铺开。
          sealAfterReap()
        } catch {
          // never let the reaper throw
        }
      })()
    }, 60_000)
    return () => clearInterval(timer)
  }, 'dsh-browser-cdp: idle reaper')
  // Graceful teardown: stop the persistent browser when the plugin unmounts.
  // CRITICAL: this must be fire-and-forget, NOT awaited. Awaiting `--stop`
  // (which asks the browser to graceful-close, ~seconds) stalls the host process
  // teardown when DSH is killed/restarted. With a self-healing guard that kills
  // web and expects the old process to exit promptly before restarting it, a
  // slow/frozen browser here hangs the restart forever ("waiting to restart").
  // Losing in-memory login cookies on a dirty shutdown beats a restart that
  // never completes — the clean path still flushes cookies on a graceful DSH
  // close, and bcdp_auth_flush exists for explicit persistence.
  ctx.effect?.(() => {
    try {
      // R4/F3 — teardown must not stop an `ego-cli` link's browser either: it
      // is the user's own ego lite instance and outlives this plugin.
      if (runtimeOfLink(effectiveChannel(cfg).effective?.link)?.ownsUserBrowser === true) {
        ctx.logger?.info?.('dsh-browser-cdp: teardown skipped --stop: the activated channel owns the user\'s browser (CLI / managed serve)')
        return
      }
      const handle = ctx.subprocess.spawn({
        argv: [process.execPath, cfg.egoBin, '--stop'],
        cwd: process.cwd(),
        env: resolveEgoEnv(cfg),
        stdio: {
          stdin: { data: '' },
          stdout: { maxBytes: 1024 },
          stderr: { maxBytes: 1024 },
        },
        // Keep it short; never let this outlive the host's own teardown budget.
        // But DO give the graceful stop enough time (>= the runtime's
        // Browser.close + waitForProcessExit window) so the browser merges its
        // cookie journal into the on-disk profile before DSH is gone — that is
        // what keeps logins across a restart (the bundled runtime's behavior).
        graceMs: 8_000,
      })
      // Fire and forget: do NOT return this promise from the effect cleanup.
      handle.done.catch(() => {
        /* ignore */      })
    } catch {
      // never let teardown throw
    }
  })
  // Cross-plugin service surface (1.15.0): dsh-union-search >= 0.13.0 does
  // ctx.get("browser-fetch") to borrow the logged-in agent browser for rendered
  // HTML. provide() is fiber-owned: the service unregisters when this plugin's
  // fiber unloads, so disable/uninstall never leaves a stale implementation.
  //
  // 1.21.5（union-search 计划 Phase 4d）：两段 provide 的结局落盘。
  // 消费方只能看到「服务在不在」，看不到「为什么不在」：ctx.provide 不是函数时原实现
  // 连 warn 都没有，provide 抛错时只有一条 warn，而 ~/.dsh/logs 在打包宿主上是空的
  // （findings F21/F24）。所以把结局写成一个文件，供离线脚本读——纯加法，
  // 不改 provide 时机/形状/路由，也不改失败语义（失败照旧只 warn）。
  const provideOutcome = { provideApi: 'missing', provided: [] as string[], failed: [] as string[] }
  const recordProvide = (name: string, factory: () => unknown) => {
    try {
      const value = factory()
      const provide = (ctx as unknown as { provide?: (name: string, value: unknown) => () => void }).provide
      provideOutcome.provideApi = typeof provide === 'function' ? 'function' : 'missing'
      if (typeof provide === 'function') {
        provide(name, value)
        provideOutcome.provided.push(name)
      }
    } catch (error) {
      provideOutcome.failed.push(name)
      ctx.logger?.warn?.(`dsh-browser-cdp: ${name} service not provided (${String((error as Error)?.message ?? error)})`)
    }
  }
  const writeActivationReport = () => {
    try {
      // 只描述**已安装实例**：从仓库/测试目录（src 或本地 lib）加载时不落盘，否则跑一次
      // 单测就会把真机的 activation.json 刷成「provideApi=missing / provided=[]」的假证据。
      // 已安装形态一定在 node_modules 下（npm 直装与 pnpm .pnpm store 两种布局都满足）。
      if (!fileURLToPath(import.meta.url).split(/[\\/]/).includes('node_modules')) return
      const dir = resolveEgoStateDir(process.env)
      mkdirSync(dir, { recursive: true })
      const file = join(dir, 'activation.json')
      let version: string | null = null
      try {
        version = (JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')) as { version?: string }).version ?? null
      } catch { /* version 只是佐证，读不到就留 null */ }
      const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`
      try {
        writeFileSync(
          tmp,
          JSON.stringify(
            { schema: 1, at: Date.now(), pid: process.pid, version, ...provideOutcome },
            null,
            2,
          ) + '\n',
          'utf8',
        )
        renameSync(tmp, file)
      } catch (error) {
        // tmp 残留会立刻污染 <egoStateDir>（probe 会把它当噪声），失败即清
        try { rmSync(tmp, { force: true }) } catch { /* ignore */ }
        throw error
      }
    } catch (error) {
      // 落盘失败只 warn：浏览器能力优先于判定件（spec §8）
      ctx.logger?.warn?.(`dsh-browser-cdp: activation report not written (${String((error as Error)?.message ?? error)})`)
    }
  }
  recordProvide(BROWSER_FETCH_SERVICE_NAME, createBrowserFetchService)
  // quick-search 实例池的宿主面（1.20.0-rc.12 / task_1B.5）：doctor 问状态、面板按钮切有头/收摊。
  // 与 browser-fetch **分开提供**：抓一页是消费方权限，管进程是运维面，混一起会被顺手杀窗口。
  // 构造是零成本的（纯装配，不起进程、不读盘），真正的动作都在方法被调用时。
  recordProvide(QUICK_SEARCH_SERVICE_NAME, createQuickSearchService)
  writeActivationReport()
  ctx.logger?.info?.(
    `dsh-browser-cdp: mounted (egoBin=${cfg.egoBin}, defaultSpace=${cfg.activeSpace})`,
  )
}
/** `bcdp_status` probes the SAME channel work uses: a `nodejs` heredoc. */
/**
 * Tabbit 激活时被封在注入面之外的工具清单 + 兜底路径。由 `bcdp_status` 的
 * `guidance` 字段带出——工具「不在列表」时模型需要知道它不是坏了。
 */
/**
 * 覆盖层的行为提示（随 `bcdp_status` 返回体下发一次）。
 *
 * 为什么需要它：页面角标说明"机器在做什么"，但模型并不知道角标存在，
 * 于是会出现「静默连发 5 个调用、用户看着屏幕自己动」这种最坏形态。
 * 一条英文（模型侧语言）说明就够，别做成每次调用都推的常驻噪声。
 */
const OVERLAY_GUIDANCE =
  'Each bcdp_* call shows a "DSH · reading/clicking/typing" pill on the page and beside the panel title for ~4s. The pill says WHAT the machine is doing; you owe the WHY — say one line before a batch of actions and one line after (result + next step), including read-only calls. Never fire three or more calls in a row silently. Ask before actions that need the human (login, CAPTCHA, payment, delete, submit).'

const TABBIT_SEALED_GUIDANCE =
  'On the tabbit backend these tools are sealed (not broken): bcdp_cdp, bcdp_key, bcdp_scroll, hover/select/check/drag, bcdp_wait, upload/download/dialog, captcha/auth/login_import, bcdp_jev_*. Use bcdp_js for a single expression (e.g. window.scrollBy(0,600)) or bcdp_script for multi-step work.'

function registerEgoStatus(
  ctx: EgoContext,
  cfg: EgoRuntimeConfig,
  reg: (tool: ToolHandle) => void,
  tiers: TierView,
  prewarmLine: () => string,
): void {
  reg(
    defineTool({
      name: 'bcdp_status',
      description:
        'Drive the shared CDP browser: unlock the rest of the bcdp_* tools — only this is resident under lazy injection, so call it first for any browsing task. A missing bcdp_* tool is sealed by tiering, not broken.',
      // Readiness rides in the body, not a description: this tool is the ONLY
      // resident one, so every character here is paid on every turn (the
      // ego-surface budget test is the guard). `refresh` is self-describing.
      parameters: {
        refresh: { type: 'boolean' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...FAILURE_PROPS,
            ok: { type: 'boolean', required: true },
            available: { type: 'boolean', required: true },
            path: { type: 'string' },
            exitCode: { type: 'integer' },
            // tabbit 通道的就绪判定走 diagnose，会带这两个字段；不声明就会被
            // additionalProperties:false 拒掉—— status 仍然算浏览器活动（能解锁其
            // 它工具），但自己永远不可用。
            backend: { type: 'string' },
            raw: { type: 'string' },
            backendKind: { type: 'string' },
            /** P1-C (T9) - the window form this channel answers for; '' when unresolved. */
            windowForm: { type: 'string' },
            /** P1-E (T14) - warm-instance state: idle|warming|ready|failed|skipped. */
            prewarm: { type: 'string' },
            toolFace: {
              type: 'object',
              additionalProperties: false,
              properties: {
                live: { type: 'integer' },
                sealed: { type: 'integer' },
              },
            },
            guidance: { type: 'string' },
            /**
             * 覆盖层说明。放这里而不是 description：status 是常驻工具，
             * description 每轮都付费；返回体只付一次，而模型第一次调用的就是它。
             */
            overlay: { type: 'string' },
            // Cache fast path: this answer cost no spawn. The verdict itself rides
            // in `raw` so the always-resident tool adds ONE property, not three.
            cached: { type: 'boolean' },
            /**
             * R3 — the SAME `obscura fonts:` line the doctor prints (one
             * formatter: obscuraFontLine). "I set obscuraFontDir and nothing
             * changed" is asked at status first, so it must not cost a doctor run.
             */
            fonts: { type: 'string' },
            facades: {
              type: 'object',
              additionalProperties: false,
              properties: {
                taskSpaces: { type: 'string' },
                browser: { type: 'string' },
                page: { type: 'string' },
              },
            },
          },
        },
        render: renderText,
      },
      // facade probe only inspects the globals the SDK harness injects
      // (taskSpaces/browser/page); it neither starts nor waits for a browser.
      // Measured ~300ms, so 15s is already a generous ceiling. Do NOT raise it
      // for browser cold-start — that concern does not apply to this probe.
      timeoutMs: 15_000,
      execute: async (args: Record<string, unknown>, exec: ToolExec) => {
        // Per-session pulse: pass callingSessionId so sessionScopedPulse can
        // advance only this session's depth. Falls back to process-level when
        // sessionId is undefined (non-agent caller or feature off).
        // exec.agent rides along so registry hosts can rewrite this Agent's face
        // without reading the (uninjectable) agents service.
        tiers.pulse(callingSessionId(exec), exec.agent)
        // Seed the session slot like every structured tool does: without this, a
        // fresh host whose FIRST call is bcdp_status leaves the tracker on the
        // global slot, so the ego-cli frame poller's lastActiveSpace() is null
        // and it skips every tick (panel stays blank). Naming the session here
        // makes pollerObserves resolve to dsh-agent-<sid8> immediately.
        cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? '')
        const wantsRefresh = args.refresh === true
        // Resolved font value, same formatter as the doctor. Cheap (a couple of
        // existsSync hits), so the cache fast path carries it too instead of
        // costing a probe.
        const fontsLine = obscuraFontLine(cfg)
        // P1-C (T9) - the form routing answers for, computed ONCE and carried
        // by BOTH branches below (cached and probed). This tool is resident, so
        // a new field is paid every turn: one string, not an object.
        const formId = windowFormOf(cfg) ?? ''
        // Cache fast path. This tool is the always-resident, cheap entry point,
        // so it must not spawn a probe on every call: one live pass costs a
        // subprocess (~300 ms on the CDP/harness route, up to 20 s on tabbit's
        // `diagnose`) while holding the ego lock — which is what made "just
        // check status" expensive enough that every restart felt like it needed
        // a warm-up round trip. The attach cache is re-probed on mount, on each
        // settings change and via refresh:true, so a terminal state is
        // authoritative between those events.
        const cachedAttach = effectiveChannel(cfg).attach
        const cachedTerminal =
          cachedAttach.status === 'ready' || cachedAttach.status === 'unreachable' ||
          cachedAttach.status === 'no-active' || cachedAttach.status === 'local'
        if (!wantsRefresh && cachedTerminal) {
          const face = tiers.surface()
          const kind = backendKindOf(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link?.kind)
          // on-demand 下「还没起」是一个终态，不是「探测没通」。合成 not-started
          // 让模型知道该直接调页面工具（会自动起），而不是去排查连接。
          // 复用既有 `raw` 字段：这是唯一常驻工具，新增 output 属性要按轮付费。
          const notStarted = cfg.cdpMode === 'local' && cachedAttach.status === 'local'
          return {
            ok: true,
            available: cachedAttach.status === 'ready',
            path: cachedAttach.cliPath ?? cfg.egoBin,
            cached: true,
            // `raw` is already declared, so the cached verdict rides there
            // instead of buying two more output properties on every turn.
            raw: notStarted
              ? `not-started: ${notStartedMessage(cfg.localLaunchPolicy, localBrowserPower)}`
              : cachedAttach.code === ''
                ? `${cachedAttach.status}${cachedAttach.message === '' ? '' : `: ${cachedAttach.message}`}`
                : `${cachedAttach.status}: ${cachedAttach.code}: ${cachedAttach.message}`,
            backendKind: kind,
            windowForm: formId,
            prewarm: prewarmLine(),
            toolFace: { live: face.live.length, sealed: face.sealed.length },
            fonts: fontsLine,
            overlay: OVERLAY_GUIDANCE,
            ...(kind === 'tabbit-cli' ? { guidance: TABBIT_SEALED_GUIDANCE } : {}),
          }
        }
        // Explicit refresh (or nothing probed yet): re-probe FIRST so the live
        // check below reports the new state instead of the old one, then fall
        // through to the existing per-channel probe.
        //
        // `cdpMode=local` re-reads the LAUNCHER's state instead of running the
        // attach pass: `refresh:true` on the always-resident status tool must
        // never be the thing that starts a browser (issue #14 acceptance 1 —
        // "只调 bcdp_status（含 refresh:true）… 浏览器进程数仍为 0").
        if (wantsRefresh) {
          if (cfg.cdpMode === 'local') {
            await refreshLocalProbe({ cache: defaultAttachCache, timeoutMs: cfg.cdpProbeTimeoutMs })
          } else {
            await cfg.refreshAttach?.()
          }
        }
        return withEgoLock(async () => {
          // 注入面与通道类型先算一次：两个返回分支都要带上—— probe 失败时模型
          // 同样需要知道「工具不在列表」是 kind 收窄，不是插件坏了。
          const face = tiers.surface()
          const kind = backendKindOf(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link?.kind)
          const faceFields = {
            backendKind: kind,
            windowForm: formId,
            prewarm: prewarmLine(),
            toolFace: { live: face.live.length, sealed: face.sealed.length },
            fonts: fontsLine,
            overlay: OVERLAY_GUIDANCE,
            ...(kind === 'tabbit-cli' ? { guidance: TABBIT_SEALED_GUIDANCE } : {}),
          }
          // tabbit 为激活链路时，内置运行时的 facade 探针答的不是这个问题（那条
          // 运行时根本没被驱动）：就绪与否必须由 tabbit-cli diagnose 回答，否则
          // available 会从错的通道上来。
          const statusRuntime = runtimeOfLink(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link)
          if (statusRuntime?.exec) {
            const tabName = _tabbitLastTaskName || `dsh-${sessionSpaceToken(callingSessionId(exec) ?? '')}`
            const probe = await statusRuntime.exec({ tool: 'bcdp_status', args: {}, task: tabName })
            return { ...(probe as object), ...faceFields }
          }
          try {
            const { effective, attach } = effectiveChannel(cfg)
            const sdkAttach = attachWithSdk(effective?.link, attach, PLUGIN_SDK_PATH)
            // R1 — probe with the exact argv real tool runs use, so "available"
            // means "a bcdp_* call would work", not "some other command worked".
            const handle = ctx.subprocess.spawn({
              argv: buildEgoToolArgv(cfg.egoArgvPrefix, sdkAttach, cfg.runtimeArgs ?? ''),
              cwd: process.cwd(),
              env: resolveEgoEnv(cfg),
              stdio: {
                stdin: { data: STATUS_FACADE_SCRIPT },
                stdout: { maxBytes: 4096 },
                stderr: { maxBytes: 4096 },
              },
              graceMs: 15_000,
            })
            const outcome = await handle.done
            const facades = parseStatusFacades(
              mergeCliOutput({
                stdout: readAll(handle.collected.stdout),
                stderr: readAll(handle.collected.stderr),
              }),
            )
            return {
              ok: true,
              available:
                outcome.exitCode === 0 &&
                facades?.taskSpaces === 'object' &&
                facades?.browser === 'object',
              path: attach.cliPath ?? cfg.egoBin,
              exitCode: outcome.exitCode,
              ...faceFields,
              ...(facades ? { facades } : {}),
            }
          } catch (err) {
            return {
              ok: true,
              available: false,
              path: '',
              exitCode: null,
              ...faceFields,
              error: describeSpawnFailure(err),
            }
          }
        })
      },
      presentCall: () => ({
        card: 'generic',
        title: 'bcdp_status',
        kind: 'other',
        rawInput: null,
      }),
    } as unknown as DefineToolOpts),
  )
}
/** `bcdp_auth_flush` — force persistent login cookies down to the disk profile. */
function registerAuthFlush(ctx: EgoContext, cfg: EgoRuntimeConfig, reg: (tool: ToolHandle) => void): void {
  reg(
    defineTool({
      name: 'bcdp_auth_flush',
      description:
        'Force the agent browser\'s persistent login cookies to disk now (Chrome flushes only on graceful close) so the login survives a restart.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...FAILURE_PROPS,
            ok: { type: 'boolean', required: true },
            total: { type: 'integer' },
            flushed: { type: 'integer' },
            /** Lightpanda backend — set when the engine has no Storage.flushCookies (nothing was persisted). */
            degraded: { type: 'boolean' },
            error: { type: 'string' },
          },
        },
        render: renderText,
      },
      timeoutMs: 10_000,
      execute: async () =>
        withEgoLock(async () => {
          try {
            const { readFile } = await import('node:fs/promises')
            // Mirror the ego-cast worker's state-dir discovery so the flush
            // tool actually finds the worker's state file on every platform
            // (cast-worker.mjs) uses %LOCALAPPDATA%\ego-lite-linux on Windows
            // and $XDG_STATE_HOME/ego-lite-linux on POSIX; this used to hardcode
            // `$HOME/.local/state` which resolves to a dead path on Windows and
            // made bcdp_auth_flush report "no live ego-cast worker" there.
            const e = process.env
            const isWin = process.platform === 'win32'
            const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || '' : homedir())
            const stateDir =
              e.EGO_LINUX_STATE_DIR ||
              (isWin
                ? (e.LOCALAPPDATA || `${home}\\AppData\\Local`) + '\\ego-lite-linux'
                : `${e.XDG_STATE_HOME || `${home}/.local/state`}/ego-lite-linux`)
            let port: number | null = null
            try {
              const state = JSON.parse(
                await readFile(`${stateDir}/dsh-browser-cdp.cast.json`, 'utf8'),
              ) as { port?: unknown }
              port = typeof state.port === 'number' ? state.port : null
            } catch {
              port = null
            }
            if (port === null)
              return {
                ok: false,
                error: 'no live ego-cast worker (browser not running)',
              }
            const r = await fetch(`http://127.0.0.1:${port}/api/flush`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: '{}',
              signal: AbortSignal.timeout(8000),
            })
            const jbody = await r.json() as { ok?: boolean; total?: number; flushed?: number; error?: string }
            // Lightpanda backend — the worker's Storage.flushCookies call is
            // already best-effort (errors swallowed inside the worker), so on
            // that engine this tool would return a fake `ok: true` while having
            // persisted nothing. Report the degraded truth instead.
            const degraded = defaultAttachCache.get().engine === 'lightpanda'
            return {
              ok: !!jbody.ok && !degraded,
              total: jbody.total ?? 0,
              flushed: jbody.flushed ?? 0,
              ...(degraded ? { degraded: true, error: 'engine-unsupported: Lightpanda has no Storage.flushCookies — cookies persist only while the engine process is alive' } : {}),
              ...(!degraded && jbody.error !== undefined ? { error: jbody.error } : {}),
            }
          } catch (err) {
            return { ok: false, error: String((err as Error)?.message || err) }
          }
        }),
      presentCall: () => ({
        card: 'generic',
        title: 'bcdp_auth_flush',
        kind: 'other',
        rawInput: null,
      }),
    } as unknown as DefineToolOpts),
  )
}
/** `bcdp_login_import` — copy login cookies from the system browser (issue #46). */
function registerLoginImport(ctx: EgoContext, cfg: EgoRuntimeConfig, reg: (tool: ToolHandle) => void): void {
  reg(
    defineTool({
      name: 'bcdp_login_import',
      description:
        'Import login cookies from the system browser (Chrome/Edge/Brave) into the agent browser via CDP passthrough, so sites open logged in. Run dryRun first, then import explicit domains; logins persist in the profile. Cookie values are never shown.',
      parameters: {
        source: { type: 'string', description: 'chrome | edge | brave | auto (default auto).' },
        domains: { type: 'json', description: 'Domains to import, e.g. ["bilibili.com"] (subdomains included). Omit = all cookies; prefer an explicit list.' },
        profile: { type: 'string', description: 'Source profile dir, e.g. "Default" (default: first profile).' },
        closeSource: { type: 'boolean', description: 'true = gracefully close a running source browser first (tabs restore); false = return an actionable error (default).' },
        dryRun: { type: 'boolean', description: 'true = report what would be imported; write nothing.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...FAILURE_PROPS,
            ok: { type: 'boolean', required: true },
            source: { type: 'string' },
            profile: { type: 'string' },
            dryRun: { type: 'boolean' },
            totalRead: { type: 'integer' },
            matched: { type: 'integer' },
            written: { type: 'integer' },
            domains: { type: 'json' },
            /** Set when the tool gracefully quit the running source browser first (issue #1-— was returned but undeclared). */
            closedSource: { type: 'boolean' },
            /** Set when the source cookie store lost rows during the session and was restored from the pre-boot backup. */
            restoredFromBackup: { type: 'boolean' },
            error: { type: 'string' },
          },
        },
        render: renderText,
      },
      timeoutMs: 60_000,
      execute: async (args: Record<string, unknown>) =>
        withEgoLock(async () => {
          try {
            const domains = Array.isArray(args.domains) ? (args.domains as unknown[]).map(String) : undefined
            const source = typeof args.source === 'string' && args.source !== '' ? args.source : 'auto'
            if (!['chrome', 'edge', 'brave', 'auto'].includes(source)) {
              return { ok: false, error: `invalid source "${source}" — expected chrome|edge|brave|auto` }
            }
            return await importLoginCookies(
              {
                source: source as 'chrome' | 'edge' | 'brave' | 'auto',
                domains,
                profile: typeof args.profile === 'string' && args.profile !== '' ? args.profile : undefined,
                closeSource: args.closeSource === true,
                dryRun: args.dryRun === true,
              },
              { subprocess: ctx.subprocess },
            )
          } catch (err) {
            return { ok: false, error: String((err as Error)?.message || err) }
          }
        }),
      presentCall: () => ({
        card: 'generic',
        title: 'bcdp_login_import',
        kind: 'other',
        rawInput: null,
      }),
    } as unknown as DefineToolOpts),
  )
}
/**
 * R2 — refuse a `@N` that claims to come from a generation we no longer hold.
 *
 * Nothing used to enforce the "prefer loc= over @N" advice: each bcdp_* call is
 * a fresh subprocess with a fresh ref map, so an `@N` from an older snapshot
 * did not miss — it resolved to whatever element holds that number NOW, and the
 * click landed on the wrong control. A silent wrong-target action is more
 * expensive than a failure, because everything after it is reasoning built on a
 * false premise.
 *
 * Returns a failure payload to return INSTEAD of running the script, or null to
 * proceed. Only the ref form is checked: a `loc=` / CSS / xpath selector is
 * resolved against the live page and cannot be stale.
 */
export function staleRefFailure(args: Record<string, unknown>): Record<string, unknown> | null {
  const snapId = str(args.snapId, '').trim()
  if (snapId === '') return null // no generation declared = current, which is what @N means anyway
  const selector = str(args.selector, '').trim()
  const isRef = /^@\d+$/.test(selector) || /^ref=\d+$/.test(selector)
  if (!isRef) return null
  if (isKnownSnapId(snapId)) return null
  return {
    ok: false,
    code: 'STALE_REF',
    retry: 'reobserve',
    actionSent: false,
    text: `${selector} comes from snapId "${snapId}", which is no longer one of the last two snapshots. Refs renumber on every snapshot, so that number now belongs to a different element — acting on it would click the wrong thing. Take a fresh bcdp_snapshot and use its refs, or use the loc= from the snapshot you already have (locs are stable across calls).`,
    hint: 'bcdp_snapshot returns snapId; pass the CURRENT one, or omit snapId and re-observe.',
  }
}

/** The structured action tools that drive `ego-browser nodejs`. */
function registerActionTools(ctx: EgoContext, cfg: EgoRuntimeConfig, reg: (tool: ToolHandle) => void): void {
  const t = (opts: EgoToolOptions): ToolHandle => defineEgoTool(ctx, cfg, {
    ...opts,
    afterExecute: (args, result) => {
      if (!result || (result as Record<string, unknown>).ok === false) return
      // open/close/list/handoff/takeover now live in ONE tool, so the tool
      // NAME no longer reveals which slot transition happened — dispatch by op.
      const a = args as { op?: unknown; name?: unknown; space?: unknown }
      const op = typeof a?.op === 'string' ? a.op.trim() : ''
      if (opts.name === 'bcdp_space' && op === 'open') {
        cfg.spaceTracker.opened(args as { name?: string | number }, result as { id?: string | number; name?: string; done?: boolean })
      } else if (opts.name === 'bcdp_space' && op === 'close') {
        cfg.spaceTracker.closed(a.name as string | number, (result as { done?: boolean }).done as boolean)
      } else if (a && a.space !== undefined && a.space !== '') {
        cfg.spaceTracker.selected(a.space as string | number)
      }
      opts.afterExecute?.(args, result)
    },
  })
  const spaceParam = {
    type: 'string',
    description:
      'Task-space name or numeric id; defaults to the most recently opened or explicitly selected space.',
  }
  reg(
    t({
      name: 'bcdp_space',
      description:
        "Task space: op=open|close|list|handoff|takeover|window|dialog|extensions. Omitting `space` targets THIS session's own space (dsh-agent-<sessionId8>); pass `space:'default'` only for the ONE shared slot; never create numbered spaces. Profile persists across restarts unless isolateSpaces is on. handoff yields control to the human; takeover resumes agent control. op=window form:headed|headless|headless-shell restarts the browser in that shape; unsaved input is lost.",
      parameters: {
        op: {
          type: 'string',
          required: true,
          description: 'open|close|list|handoff|takeover|window|dialog|extensions.',
        },
        headed: {
          type: 'boolean',
          description: 'op=window: legacy boolean, true = window. Prefer form.',
        },
        form: {
          type: 'string',
          description: 'op=window: "headed" | "headless" | "headless-shell". Wins over headed; reply carries overrode:"headed".',
        },
        name: {
          type: 'string',
          description: "op=open/close: task-space name. Omit for this session's own space; pass 'default' only for the ONE shared slot. op=handoff/takeover: default = this session's space.",
        },
        keep: {
          type: 'boolean',
          description: 'op=close: keep the live page open (default false: close it).',
        },
        scenario: { type: 'string', description: 'op=dialog: open-picker(file-picker)|folder-picker|save-picker|permission-bubble|client-certificate. op=extensions: list|load|uninstall|enable|disable|install.' },
        value: { type: 'string', description: 'op=dialog: legacy path. op=extensions: load path or uninstall id.' },
        paths: { type: 'array', items: { type: 'string' }, description: 'op=dialog: absolute path(s) to select/save; exclusive with value.' },
        triggerSelector: { type: 'string', description: 'op=dialog: CSS selector opening the picker; exclusive with triggerScript/alreadyOpen.' },
        triggerScript: { type: 'string', description: 'op=dialog: page JS opening the picker without awaiting it; exclusive with triggerSelector/alreadyOpen.' },
        alreadyOpen: { type: 'boolean', description: 'op=dialog: picker already open, do not trigger; exclusive with trigger*.' },
        overwrite: { type: 'boolean', description: 'op=dialog save-picker: allow replacing an existing target (default false: keep it).' },
        timeoutMs: { type: 'number', description: 'op=dialog: whole-call budget in ms after preflight (default 30000).' },
        space: spaceParam,
      },
      hostExecute: async (args, exec) => {
        const op = str(args.op, '').trim()
        if (op === 'dialog') {
          // Native file dialogs are driven by the five-stage orchestrator (runNativeDialog): preflight
          // (paths + policy batch), arm the page promise WITHOUT awaiting it, recognise an owned window,
          // wpm_type -> wpm_get readback -> wpm_click, then page + disk proofs. The old element-text
          // runner stays only for the permission bubble / certificate refusal / unknown names.
          const scenario = str(args.scenario, '').trim()
          const dialogSpace = str(args.space, cfg.activeSpace)
          const allowSystemInput = cfg.dialogSystemInput === true
          const support = new DesktopSupport({ caller: 'bcdp_dialog', origin: 'bcdp_space', reason: scenario, allowSystemInput })
          const evaluate = async (expr: string) => {
            // Runtime.evaluate with userGesture:true gives the page's picker call real transient
            // activation (page.evaluate does not), while awaitPromise:true still returns our arm/settle
            // scripts' synchronous JSON value and never waits for the picker's own promise (it is not
            // the expression's return value).
            const body =
              useSpace(dialogSpace) + ensureRealTab() +
              'const __bcdpDialogRaw = await cdp("Runtime.evaluate", { expression: ' + JSON.stringify(expr) + ', userGesture: true, awaitPromise: true, returnByValue: true })\n' +
              'if (__bcdpDialogRaw && __bcdpDialogRaw.exceptionDetails) throw new Error(String(__bcdpDialogRaw.exceptionDetails.text || "page evaluation failed"))\n' +
              'const __bcdpDialogValue = __bcdpDialogRaw && __bcdpDialogRaw.result ? __bcdpDialogRaw.result.value : undefined\n' +
              'console.log("' + SENTINEL + '" + JSON.stringify(__bcdpDialogValue === undefined ? null : __bcdpDialogValue))\n'
            const r = await runEgoScript(ctx.subprocess, body, exec, cfg, 20_000)
            if (!r.ok) throw new Error(r.error ?? 'the page evaluation failed')
            return r.value
          }
          const trustedClick = async (selector: string): Promise<{ ok: boolean; error?: string }> => {
            const locate = '(() => { var el = document.querySelector(' + JSON.stringify(selector) + '); if (!el) return { ok: false, error: "no element matches triggerSelector" }; el.scrollIntoView({ block: "center", inline: "center" }); var r = el.getBoundingClientRect(); return { ok: true, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, vw: window.innerWidth, vh: window.innerHeight }; })()'
            const body =
              useSpace(dialogSpace) + ensureRealTab() +
              'const __bcdpRectRaw = await cdp("Runtime.evaluate", { expression: ' + JSON.stringify(locate) + ', awaitPromise: true, returnByValue: true })\n' +
              'if (__bcdpRectRaw && __bcdpRectRaw.exceptionDetails) throw new Error("triggerSelector lookup failed")\n' +
              'const __bcdpRect = __bcdpRectRaw && __bcdpRectRaw.result ? __bcdpRectRaw.result.value : null\n' +
              'if (!__bcdpRect || !__bcdpRect.ok) throw new Error((__bcdpRect && __bcdpRect.error) || "triggerSelector lookup failed")\n' +
              'if (!(__bcdpRect.w > 0 && __bcdpRect.h > 0) || __bcdpRect.x < 0 || __bcdpRect.y < 0 || __bcdpRect.x > __bcdpRect.vw || __bcdpRect.y > __bcdpRect.vh) throw new Error("trigger element is not visible for a trusted CDP click")\n' +
              'await cdp("Input.dispatchMouseEvent", { type: "mouseMoved", x: __bcdpRect.x, y: __bcdpRect.y })\n' +
              'await cdp("Input.dispatchMouseEvent", { type: "mousePressed", x: __bcdpRect.x, y: __bcdpRect.y, button: "left", clickCount: 1 })\n' +
              'await cdp("Input.dispatchMouseEvent", { type: "mouseReleased", x: __bcdpRect.x, y: __bcdpRect.y, button: "left", clickCount: 1 })\n' +
              'console.log("' + SENTINEL + '" + JSON.stringify({ ok: true }))\n'
            try {
              const r = await runEgoScript(ctx.subprocess, body, exec, cfg, 20_000)
              if (!r.ok) return { ok: false, error: r.error ?? 'trusted CDP click failed' }
              return { ok: true }
            } catch (err) {
              return { ok: false, error: String((err as Error)?.message ?? err) }
            }
          }
          const page: DialogPage = { evaluate }
          const invalid = (detail: string) => ({ op: 'dialog', scenario, via: 'support', ...nativeDialogRefusal('invalid_request', detail, { actionSent: false }) })
          try {
            if (scenario === 'permission-bubble' || scenario === 'client-certificate') {
              const out = await runDialogScenario(scenario, page, support, { value: str(args.value, '') || undefined })
              return { op: 'dialog', ...out }
            }
            const kind = scenario === 'file-picker' ? 'open-picker' : scenario
            if (kind !== 'open-picker' && kind !== 'folder-picker' && kind !== 'save-picker') {
              const out = await runDialogScenario(scenario, page, support, { value: str(args.value, '') || undefined })
              return { op: 'dialog', ...out }
            }
            const value = str(args.value, '').trim()
            let paths: string[] = []
            if (args.paths !== undefined) {
              if (!Array.isArray(args.paths) || args.paths.length === 0 || args.paths.some((p) => typeof p !== 'string' || p.trim() === '')) {
                return invalid('paths must be a non-empty array of absolute path strings')
              }
              paths = (args.paths as string[]).map((p) => p.trim())
            }
            if (value !== '' && paths.length > 0) return invalid('give either paths[] or the legacy value, not both')
            if (value !== '') paths = [value]
            if (paths.length === 0) return invalid('op=dialog needs paths[] or value with the absolute path(s)')
            if (args.overwrite !== undefined && typeof args.overwrite !== 'boolean') return invalid('overwrite must be a boolean')
            if (args.alreadyOpen !== undefined && typeof args.alreadyOpen !== 'boolean') return invalid('alreadyOpen must be a boolean')
            const triggerSelector = str(args.triggerSelector, '').trim()
            const triggerScript = str(args.triggerScript, '')
            if (triggerSelector !== '' && triggerScript.trim() !== '') return invalid('triggerSelector and triggerScript are mutually exclusive')
            const alreadyOpen = args.alreadyOpen === true
            if (alreadyOpen && (triggerSelector !== '' || triggerScript.trim() !== '')) return invalid('alreadyOpen:true cannot be combined with triggerSelector/triggerScript')
            let trigger: NativeDialogRequest['trigger']
            if (!alreadyOpen) {
              if (triggerSelector !== '') trigger = { via: 'selector', selector: triggerSelector }
              else if (triggerScript.trim() !== '') trigger = { via: 'script', script: triggerScript }
              else if (scenario === 'file-picker') trigger = { via: 'selector', selector: 'input[type=file]' }
              else return invalid('provide triggerSelector, triggerScript, or alreadyOpen:true')
            }
            let timeoutMs = NATIVE_DIALOG_DEFAULT_TIMEOUT_MS
            if (args.timeoutMs !== undefined) {
              if (typeof args.timeoutMs !== 'number' || !Number.isFinite(args.timeoutMs) || args.timeoutMs <= 0) return invalid('timeoutMs must be a positive number')
              timeoutMs = args.timeoutMs
            }
            const effective = effectiveChannel(cfg)
            const ownerPid = resolveNativeDialogOwnerPid({
              link: (effective.effective?.link ?? null) as { kind?: string; endpoint?: string } | null,
              attach: effective.attach as unknown as { wsUrl?: string; endpoint?: string },
              listenerPid: windowsListenerPid,
              record: localBrowserRecord(),
              runtimeRecord: readEgoRuntimeRecord(resolveEgoStateDir(process.env)),
            })
            const request: NativeDialogRequest = {
              id: 'nd-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
              kind: kind as NativeDialogRequest['kind'],
              paths,
              overwrite: args.overwrite === true,
              timeoutMs,
              alreadyOpen,
              ...(trigger ? { trigger } : {}),
              ownerPid,
            }
            const out = await runNativeDialog(request, {
              support: {
                call: (c) => support.call(c),
                precheck: (calls) => support.precheck(calls as Parameters<typeof support.precheck>[0]),
              },
              page: createNativeDialogPagePort(evaluate, trustedClick),
              ownedPids: (owner) => descendantPidsAsync(owner),
              allowSystemInput,
            })
            return { op: 'dialog', scenario, via: 'support', ...out }
          } finally {
            support.close()
          }
        }
        if (op === 'extensions') {
          const parsed = parseExtensionRequest(args)
          if (!parsed.ok) return { op: 'extensions', action: parsed.action, via: 'cdp', ok: false, code: parsed.code, retry: parsed.retry, text: parsed.message, actionSent: false }
          const runExt = async (method: string, params: Record<string, unknown>) => {
            try {
              const body = useSpace(str(args.space, cfg.activeSpace)) + ensureRealTab() + '\n' + buildExtensionsScript(method, params, SENTINEL)
              const r = await runEgoScript(ctx.subprocess, body, exec, cfg, 20_000)
              if (!r.ok) return { ok: false as const, phase: 'transport', error: String(r.error ?? 'ego script failed') }
              const v = r.value as { ok?: boolean; payload?: unknown; error?: unknown } | null
              if (!v || typeof v !== 'object') return { ok: false as const, phase: 'parse', error: 'no result from Extensions CDP' }
              if (v.ok !== true) return { ok: false as const, phase: 'cdp', error: String(v.error ?? 'Extensions CDP failed') }
              return { ok: true as const, payload: (v.payload ?? {}) as Record<string, unknown> }
            } catch (err) { return { ok: false as const, phase: 'transport', error: String((err as Error)?.message ?? err) } }
          }
          const extFail = (error: string, actionSent: boolean, extra: Record<string, unknown> = {}) => {
            const c = classifyExtensionsError(error)
            return { op: 'extensions', action: parsed.action, via: 'cdp', ok: false, code: c.code, retry: c.retry, text: c.text, actionSent, ...extra }
          }
          const readExtManifest = (p: unknown): string | null => {
            if (typeof p !== 'string' || p === '') return null
            try { return readFileSync(join(p, 'manifest.json'), 'utf8') } catch { return null }
          }
          const listExt = async () => {
            const r = await runExt('Extensions.getExtensions', {})
            if (!r.ok) return r
            const raw = Array.isArray(r.payload.extensions) ? r.payload.extensions as Array<Record<string, unknown>> : []
            return { ok: true as const, extensions: raw.map((e) => summarizeExtension(e, readExtManifest(e.path))) }
          }
          if (parsed.action === 'list') {
            const listed = await listExt()
            if (!listed.ok) return extFail(listed.error, false)
            return { op: 'extensions', action: 'list', via: 'cdp', ok: true, extensions: listed.extensions }
          }
          if (parsed.action === 'load') {
            let manifestText = ''
            if (!existsSync(parsed.path) || !existsSync(join(parsed.path, 'manifest.json'))) {
              return { op: 'extensions', action: 'load', via: 'cdp', ok: false, code: 'invalid_request', retry: 'never', text: 'load needs an existing directory containing manifest.json', actionSent: false }
            }
            try {
              manifestText = readFileSync(join(parsed.path, 'manifest.json'), 'utf8')
              const m = JSON.parse(manifestText) as { manifest_version?: unknown; name?: unknown }
              if (typeof m.manifest_version !== 'number' || typeof m.name !== 'string' || m.name.trim() === '') throw new Error('bad manifest')
            } catch {
              return { op: 'extensions', action: 'load', via: 'cdp', ok: false, code: 'invalid_request', retry: 'never', text: 'manifest.json needs numeric manifest_version and non-empty name', actionSent: false }
            }
            const loaded = await runExt('Extensions.loadUnpacked', { path: parsed.path })
            if (!loaded.ok) return extFail(loaded.error, true)
            const id = typeof loaded.payload.id === 'string' ? loaded.payload.id : ''
            if (id === '') return { op: 'extensions', action: 'load', via: 'cdp', ok: false, code: 'not_verified', retry: 'reobserve', text: 'loadUnpacked returned no extension id', actionSent: true }
            const after = await listExt()
            if (!after.ok) return extFail(after.error, true, { id })
            const found = after.extensions.find((e) => e.id === id)
            if (!found) return { op: 'extensions', action: 'load', via: 'cdp', ok: false, code: 'not_verified', retry: 'reobserve', text: 'loadUnpacked returned an id but the extension is absent from list readback', actionSent: true, id }
            return { op: 'extensions', action: 'load', via: 'cdp', ok: true, id, extension: found, verified: true }
          }
          // uninstall
          const removed = await runExt('Extensions.uninstall', { id: parsed.id })
          if (!removed.ok) return extFail(removed.error, true, { id: parsed.id })
          const after = await listExt()
          if (!after.ok) return extFail(after.error, true, { id: parsed.id })
          const still = after.extensions.some((e) => e.id === parsed.id)
          if (still) return { op: 'extensions', action: 'uninstall', via: 'cdp', ok: false, code: 'not_verified', retry: 'reobserve', text: 'extension still present after uninstall', actionSent: true, id: parsed.id, remaining: after.extensions }
          return { op: 'extensions', action: 'uninstall', via: 'cdp', ok: true, id: parsed.id, removed: true, remaining: after.extensions }
        }
        if (op !== 'window') return undefined
        const headed = args.headed
        const form = str(args.form, '').trim()
        if (form === '' && typeof headed !== 'boolean') {
          return {
            ok: false,
            op: 'window',
            error: 'bcdp_space op=window requires form:"headed"|"headless"|"headless-shell" (or headed:true|false); nothing was changed',
          }
        }
        const switched = await switchBrowserMode(
          ctx,
          cfg,
          {
            ...(typeof headed === 'boolean' ? { headed } : {}),
            ...(form === '' ? {} : { form: form as WindowForm }),
            space: str(args.space, ''),
          },
          { signal: (exec as { signal?: AbortSignal } | undefined)?.signal },
        )
        return { op: 'window', ...switched }
      },
      beforeExecute: async (args) => {
        // R2 — handoff is one of the two human-step entry points: in auto mode
        // the instance is promoted to a visible window BEFORE control is handed
        // over, otherwise the human inherits a browser they cannot see.
        if (str(args.op, '').trim() !== 'handoff') return
        await maybeUpgradeToHeaded(ctx, cfg, 'handoff')
      },
      buildScript: (args) => {
        const send = (expr: string): string =>
          `console.log('${SENTINEL}' + JSON.stringify(${expr}))\n`
        const op = str(args.op, '').trim()
        const name = str(args.name, str(args.space, cfg.activeSpace))
        if (op === 'open') {
          return `${useSpace(str(args.name, cfg.activeSpace))}` +
            send(`{ ok: true, op: 'open', id: task.id ?? null, name: task.name ?? ${j(str(args.name, cfg.activeSpace))} }`)
        }
        if (op === 'close') {
          return `const res = await taskSpaces.complete(${j(name)}, { keep: ${bool(args.keep, false)} })\n` +
            send(`{ ok: true, op: 'close', done: !!res.done, skipped: !!res.skipped, reason: res.skipped ? ${j('target space was not agent-owned')} : null }`)
        }
        if (op === 'list') {
          return `const __sp = await taskSpaces.list()\n` +
            send(`{ ok: true, op: 'list', spaces: __sp.map(s => ({ id: s.id ?? null, name: s.name ?? null, ownership: s.ownership ?? null })) }`)
        }
        if (op === 'handoff') {
          // After handoff the human owns the space; any page.* call in THIS same
          // script would hit the runtime's hard-stop. Emit the result and stop —
          // do not probe page.info() here (see findings P0-5).
          return `${useSpace(name)}const __h = await taskSpaces.handOff(${j(name)})\n` +
            send(`{ ok: true, op: 'handoff', name: ${j(name)}, done: !!__h.done, skipped: __h.skipped ?? null, hint: 'user now has control; ask them to confirm before calling op=takeover' }`)
        }
        if (op === 'takeover') {
          return `await taskSpaces.takeOver(${j(name)})\n` +
            `const __info = await page.info()\n` +
            send(`{ ok: true, op: 'takeover', name: ${j(name)}, page: __info }`)
        }
        return send(`{ ok: false, reason: ${j('bcdp_space: op must be one of open|close|list|handoff|takeover')} }`)
      },
      // The tool-side verbs move the SAME lease the panel writes, so "the agent handed off" and "a
      // person took over at the panel" can never disagree about who owns the page. Only successful
      // calls count: a failed handoff must not leave the agent locked out.
      afterExecute: (args, result) => {
        if (!result || (result as Record<string, unknown>).ok !== true) return
        const op = str(args.op, '').trim()
        if (op === 'handoff') panelLease.acquire('human')
        else if (op === 'takeover') panelLease.release()
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_snapshot',
      description:
        'Read the page as text: the semantic tree annotated with [ref=N, loc=...] selectors usable by bcdp_click / bcdp_fill. Prefer `loc=` over `@N` across calls: locs are stable, refs renumber each snapshot. Unnamed controls carry hint="icon:…|img:…|data-testid:…|in:<row>" (a lead, not a name). Trim with depth/maxElements/interactive; cuts report truncated + total.',
      parameters: {
        space: spaceParam,
        scope: {
          type: 'string',
          description:
            "scope: 'full_page' (default) | 'only_within_viewport'; 'subtree' captures only `root`'s subtree.",
        },
        root: {
          type: 'string',
          description:
            "scope='subtree': the node to capture - a `loc=` token (stable across calls) or a ref like '@12' from a fresh snapshot.",
        },
        maxChars: {
          type: 'integer',
          description: 'tabbit only: char budget 256..20000.',
        },
        // R7: the tree had one shape - everything in scope, up to a hard-coded
        // 200 elements. A model reading a deep page pays for structure it did
        // not ask for, and had no way to ask for less.
        depth: { type: 'integer', description: '1..20: stop below this indent (truncated: depth).' },
        maxElements: { type: 'integer', description: '1..1000 (default 200); total counts all.' },
        interactive: { type: 'boolean', description: 'false also keeps visible/status text.' },
        // R2: declare which generation this read belongs to. Omitted = current.
        snapId: { type: 'string', description: 'Generation of the @N; omit = current.' },
        // R3: re-sending an unchanged tree is the most expensive thing this tool
        // does. With a previous snapId the reply collapses to what moved.
        sinceSnapId: { type: 'string', description: 'Return only the delta against this snapshot.' },
      },
      afterExecute: (args, result) => {
        // R2: remember which backendNodeIds this snapshot produced, so a later
        // `@N` can be checked against the generation it claims to come from.
        // The snapId is minted in the page script and echoed back here; only
        // ids are stored (see src/ref-generations.ts).
        const value = result as { ok?: unknown; snapId?: unknown; refs?: unknown; lines?: unknown } | null
        if (!value || value.ok === false) return
        const snapId = typeof value.snapId === 'string' ? value.snapId : ''
        if (snapId === '') return
        const ids = Array.isArray(value.refs) ? (value.refs as unknown[]).filter((id): id is number => typeof id === 'number') : []
        const linePairs = Array.isArray(value.lines) ? (value.lines as unknown[]) : []
        const lines = new Map<number, string>()
        for (const pair of linePairs) {
          if (Array.isArray(pair) && typeof pair[0] === 'number' && typeof pair[1] === 'string') lines.set(pair[0], pair[1])
        }
        const generation = rememberGeneration(snapId, ids, lines)
        // The id list has served its purpose; keeping it in the payload would
        // cost the model a thousand numbers it never reads.
        ;(value as Record<string, unknown>).refCount = ids.length
        delete value.refs
        delete value.lines
        // R3: when the caller asked for a delta, the full tree never reaches it.
        const sinceSnapId = str((args as { sinceSnapId?: unknown }).sinceSnapId, '').trim()
        if (sinceSnapId !== '') {
          const delta = deltaBetween(sinceSnapId, generation)
          if (delta === null) {
            ;(value as Record<string, unknown>).deltaMissing = sinceSnapId
            return
          }
          ;(value as Record<string, unknown>).delta = delta
          ;(value as Record<string, unknown>).text = renderDelta(delta)
        }
      },
      buildScript: (args) => {
        const scope = str(args.scope, '')
        const send = (expr: string): string =>
          `console.log('${SENTINEL}' + JSON.stringify(${expr}))\n`
        // includeStableLocator makes the SDK emit `loc=css:/loc=role:/loc=href:`
        // tokens per node (SDK snapshot() wrapper default; snapshotRaw passes
        // them through). Unlike [ref=N] — which the native engine renumbers
        // every call AND whose refMap is reset by the one-shot subprocess each
        // bcdp_* spawn pays into — a loc is stable ACROSS calls, so cross-call
        // targeting should prefer it. See README "稳定定位 (loc vs ref)".
        // R7: depth and interactive ride along with the locator flag so the
        // renderer can trim the tree instead of the host trimming the string.
        // Both are omitted when unset, keeping the default call byte-identical.
        const depth = Math.trunc(num(args.depth, 0))
        const interactive = args.interactive === undefined ? undefined : bool(args.interactive, true)
        const maxElements = Math.trunc(num(args.maxElements, 0))
        const trimOpts =
          (depth > 0 ? `, depth: ${depth}` : '') +
          (maxElements > 0 ? `, maxElements: ${maxElements}` : '') +
          (interactive === false ? ', interactive: false' : '')
        const SNAP_OPTS = `includeStableLocator: true${trimOpts}`
        // subtree mode: resolve the caller's root against a FRESH full snapshot,
        // because the SDK demands a numeric backendNodeId. The root may be a ref
        // (@N) OR a stable loc (`loc=css:…` / `loc=role:…` / `loc:href:…`) — loc
        // wins over ref when both are given, and loc survives a new subprocess.
        if (scope === 'subtree') {
          const rootArg = str(args.root, '').trim()
          if (rootArg === '') return send(`{ ok: false, reason: 'bcdp_snapshot: root (a ref such as @N, or a loc=css:…) is required for scope=subtree' }`)
          // Resolve backendNodeId from either a loc or an @ref. The `loc` field
          // on a ref carries the value WITHOUT the `loc=` prefix; `unstable`
          // means the engine could not derive a stable selector, so skip it.
          const resolver =
            `((raw, refs) => {\n` +
            `  const want = raw.replace(/^loc=/, '').trim()\n` +
            `  if (want !== '' && want !== 'unstable') {\n` +
            `    const byLoc = refs.find(r => r.loc != null && String(r.loc).replace(/^loc=/, '') === want)\n` +
            `    if (byLoc && byLoc.backendNodeId != null) return byLoc.backendNodeId\n` +
            `  }\n` +
            `  const id = raw.replace(/^@/, '').trim()\n` +
            `  const byRef = refs.find(r => String(r.refId) === id)\n` +
            `  return byRef ? byRef.backendNodeId ?? null : null\n` +
            `})(${j(rootArg)}, s.refs ?? [])`
          return (
            `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
            `let s = await page.snapshotRaw({ ${SNAP_OPTS} })\n` +
            `let tries = 0\n` +
            `while (!(s.content ?? '') && tries < 3) { await page.waitForTimeout(400); s = await page.snapshotRaw({ ${SNAP_OPTS} }); tries++ }\n` +
            `const __bn = ${resolver}\n` +
            `if (__bn === null) { ${send(`{ ok: false, root: ${j(rootArg)}, reason: 'subtree root not present in the current snapshot; take a fresh full snapshot and use a loc= (survives across calls) or a ref @N from it' }`)} }\n` +
            `else { const sub = await page.snapshotRaw({ scope: 'subtree', root: __bn, ${SNAP_OPTS} }); const stext = sub.content ?? '';\n` +
            `console.log('${SENTINEL}' + JSON.stringify(stext === ''\n` +
            `  ? { ok: false, root: ${j(rootArg)}, backendNodeId: __bn, text: stext, reason: 'subtree capture came back empty' }\n` +
            `  : { ok: true, snapId: ${j(mintSnapId())}, root: ${j(rootArg)}, backendNodeId: __bn, text: stext, tries,` +
            `      truncated: sub.truncated === true,` +
            `      ...(sub.truncatedReason ? { truncatedReason: sub.truncatedReason } : {}),` +
            `      ...(Array.isArray(sub.refs) ? { refs: sub.refs.map(r => r.backendNodeId) } : {}),` +
            `      ...(typeof sub.total === 'number' ? { total: sub.total } : {}) })) }\n`
          )
        }
        const call =
          scope === ''
            ? `await page.snapshotRaw({ ${SNAP_OPTS} })`
            : `await page.snapshotRaw({ scope: ${j(scope)}, ${SNAP_OPTS} })`
        // The host can return an empty DOM capture right after a navigation;
        // retry briefly so a mid-load snapshot does not come back empty.
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          `let s = ${call}\n` +
          `let tries = 0\n` +
          `while (!(s.content ?? '') && tries < 3) { await page.waitForTimeout(400); s = ${call}; tries++ }\n` +
          `const text = s.content ?? ''\n` +
          // Distinguish a genuinely empty page from a failed/empty capture:
          // signal ok:false when no content came back after all retries, so
          // callers never mistake a dead capture for a legitimate blank page.
          `console.log('${SENTINEL}' + JSON.stringify(text === ''\n` +
          `  ? { ok: false, text, tries, reason: 'snapshot returned no content after retries (page may be blank, still loading, or the browser dropped)' }\n` +
          // R7: truncation is reported, never implied. `total` is the real
          // element count, so "I saw 5 of 900" is distinguishable from a page
          // that genuinely has 5.
          `  : { ok: true, snapId: ${j(mintSnapId())}, text, tries, truncated: s.truncated === true,` +
          `      ...(s.truncatedReason ? { truncatedReason: s.truncatedReason } : {}),` +
          // F4b: `s.refs` used to be dropped entirely, so the host never learned
          // which backendNodeIds a snapshot produced — which is the precondition
          // for rejecting a stale @N at all. Ids only: names and roles would
          // double the payload for a list nobody reads.
          `      ...(Array.isArray(s.refs) ? { refs: s.refs.map(r => r.backendNodeId) } : {}),` +
          `      ...(typeof s.total === 'number' ? { total: s.total } : {}) }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_console',
      description:
        "Read the page's console output and uncaught exceptions (ring buffer, 200 entries). op=drain (default) reads and clears; op=peek does not clear. Obscura only: it holds a live CDP session. Elsewhere the call refuses rather than returning an empty log.",
      parameters: {
        op: { type: 'string', description: 'drain (default) | peek.' },
        space: spaceParam,
      },
      // R5: honest refusal. The ego/tabbit runtimes are one-shot subprocesses,
      // so an event subscription cannot outlive the call that made it. Claiming
      // otherwise would answer "no console output" for a page that threw - the
      // most misleading thing this tool could say.
      hostExecute: async (_args, _exec) => {
        const effLink = resolveEffectiveLinkForConfig(cfg.links, cfg)
        const owner = runtimeOfLink(effLink?.link)
        if (owner?.exec) return undefined // obscura answers it in its own executor
        return {
          ok: false,
          code: 'BACKEND_UNSUPPORTED',
          retry: 'never',
          actionSent: false,
          text:
            'bcdp_console needs a persistent CDP session to subscribe to Runtime.consoleAPICalled / Runtime.exceptionThrown, and this channel starts a fresh one-shot runtime per call - the subscription would end before any event arrived. It is supported on the obscura channel.',
          hint:
            'Capture it yourself: bcdp_js with window.__err = []; window.addEventListener("error", e => window.__err.push(String(e.message))); window.addEventListener("unhandledrejection", e => window.__err.push(String(e.reason))); BEFORE the action, then read window.__err after it.',
        }
      },
      buildScript: () =>
        `console.log('${SENTINEL}' + JSON.stringify({ ok: false, code: 'BACKEND_UNSUPPORTED', reason: 'bcdp_console is answered on the host; this script should never run' }))\n`,
    }),
  )
  reg(
    t({
      name: 'bcdp_navigate',
      description:
        'Open a URL in the task space or reuse its existing tab. Waits for load; returns page info.',
      tabRevive: true,
      parameters: {
        url: {
          type: 'string',
          required: true,
          description: 'Absolute URL to open (omit if reload).',
        },
        reload: {
          type: 'boolean',
          description: 'Reload the current tab (no url needed).',
        },
        ignoreCache: {
          type: 'boolean',
          description: 'With reload: bypass cache.',
        },
        wait: {
          type: 'boolean',
          description: 'Wait for document load (default true).',
        },
        timeout: {
          type: 'number',
          description: 'Load wait timeout in ms (default 20000).',
        },
        dialog: { type: 'string' },
        space: spaceParam,
      },
      buildScript: (args) => {
        const u = str(args.url, '')
        const accept = dialogAcceptRequested(args)
        const watcher = accept ? dialogAcceptWatcher(args) : ''
        const cleanup = accept ? dialogAcceptCleanup() : ''
        // Reload branch first: it is the one call shape that must work with no
        // url at all. page.reload resolves the load-state boolean (never
        // throws on timeout), so `wait` only gates whether we bother waiting.
        if (bool(args.reload, false)) {
          return (
            `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${watcher}` +
            `const __ok = await page.reload({ ignoreCache: ${bool(args.ignoreCache, false)}, waitUntil: ${j(bool(args.wait, true) ? 'load' : 'commit')}, timeout: ${num(args.timeout, 20_000)} })\n` +
            `const pginfo = await page.info()\n` +
            `${cleanup}${dialogAcceptMark(args)}` +
            `console.log('${SENTINEL}' + JSON.stringify({ ok: true, reloaded: true, loaded: __ok !== false, page: pginfo }))\n`
          )
        }
        // Schema marks url required, but never silently navigate to a
        // hard-coded example page on a non-conforming empty value — report
        // back an actionable failure instead.
        if (u === '') {
          return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reused: false, page: null, reason: 'bcdp_navigate: url is required' }))\n`
        }
        // Reuse the current tab in this task space (select a real tab, then
        // navigate IN PLACE via page.goto) instead of opening a new tab every
        // time. This keeps the agent's tab count small across a task. If a
        // tab already shows the exact URL, we switch to it; otherwise we
        // navigate the active tab so we don't pile up tabs.
        // NOTE: ensureRealTab() already declares `__tabs`, so reuse it.
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${watcher}` +
          `const __existing = __tabs.find(t => t.url.split('#')[0] === ${j(
            u.split('#')[0],
          )})\n` +
          // Only switch when the tab is NOT already the active one: `switchTab`
          // is activate + setPreferredTarget, so calling it on an already-active
          // tab raises the real window on Windows for no reason (#96).
          `const tab = __existing\n` +
          `  ? (__existing.active === true ? __existing : await browser.switchTab(__existing.targetId))\n` +
          `  : await page.goto(${j(
            u,
          )}, { wait: ${bool(args.wait, true)}, timeout: ${num(
            args.timeout,
            20_000,
          )} })\n` +
          `const pginfo = await page.info()\n` +
          `${cleanup}${dialogAcceptMark(args)}` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, reused: !!__existing, page: pginfo }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_click',
      description:
        'Click an element: CSS/xpath/loc/ref selector, or viewport x+y coordinates. A dialog the click opens (alert/confirm/prompt) is settled by this SAME call and reported in page.lastDialog.',
      parameters: {
        selector: { type: 'string', description: 'CSS/xpath/loc/ref=N from bcdp_snapshot; required unless x,y.' },
        x: { type: 'number', description: 'Viewport x for a coordinate click.' },
        y: { type: 'number', description: 'Viewport y for a coordinate click.' },
        label: { type: 'string', description: 'Short action label, e.g. "click submit".' },
        double: { type: 'boolean', description: 'Double-click instead of single.' },
        dialog: { type: 'string', description: "Settle a dialog this click opens: 'dismiss' (default) | 'accept'." },
        dialogText: { type: 'string', description: "Prompt text, with dialog:'accept'." },
        snapId: { type: 'string', description: 'Generation of the @N; stale = fail.' },
        space: spaceParam,
      },
      hostExecute: async (args) => staleRefFailure(args) ?? undefined,
      buildScript: (args) => {
        const sel = str(args.selector, '')
        const x = args.x as number | undefined
        const y = args.y as number | undefined
        if (sel === '' && !(typeof x === 'number' && typeof y === 'number')) {
          throw new Error(
            'bcdp_click: provide either `selector` (CSS/xpath/loc/ref from bcdp_snapshot) or both `x` and `y` viewport coordinates',
          )
        }
        const dbl = bool(args.double, false)
        let action
        if (sel !== '') {
          const labelOpt =
            str(args.label, '') !== ''
              ? `{ label: ${j(str(args.label, ''))} }`
              : ''
          action = dbl
            ? `await page.locator(${j(sel)}).dblclick(${labelOpt})`
            : `await page.locator(${j(sel)}).click(${labelOpt})`
        } else {
          action = dbl
            ? `await page.mouse.dblclick(${x}, ${y})`
            : `await page.mouse.click(${x}, ${y})`
        }
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          `${dialogAcceptAction(args, action)}` +
          `const pginfo = await page.info()\n` +
          `${dialogAcceptMark(args)}` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, double: ${dbl}, page: pginfo }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_fill',
      description:
        'Type text into an input field. Target with a CSS selector, xpath=..., loc=..., or ref=N from bcdp_snapshot.',
      parameters: {
        selector: {
          type: 'string',
          required: true,
          description:
            'CSS selector, xpath=..., loc=..., or ref=N for the input.',
        },
        text: {
          type: 'string',
          required: true,
          description: 'Text to type into the field.',
        },
        snapId: { type: 'string', description: 'Generation of the @N; stale = fail.' },
        space: spaceParam,
      },
      hostExecute: async (args) => staleRefFailure(args) ?? undefined,
      buildScript: (args) =>
        `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
        `await page.locator(${j(str(args.selector, ''))}).fill(${j(
          str(args.text, ''),
        )})\n` +
        `const pginfo = await page.info()\n` +
        `console.log('${SENTINEL}' + JSON.stringify({ ok: true, page: pginfo }))\n`,
    }),
  )
  reg(
    t({
      name: 'bcdp_js',
      description:
        'Evaluate a JavaScript expression in the current page and return its JSON-serializable value (e.g. "document.title", "document.querySelectorAll(\'a\').length"). One expression only; multi-step: use bcdp_script; raw protocol: use bcdp_cdp.',
      parameters: {
        expression: {
          type: 'string',
          required: true,
          description: 'JavaScript expression string to evaluate in the page.',
        },
        dialog: { type: 'string' },
        space: spaceParam,
      },
      buildScript: (args) => {
        const accept = dialogAcceptRequested(args)
        const watcher = accept ? dialogAcceptWatcher(args) : ''
        const cleanup = accept ? dialogAcceptCleanup() : ''
        const action = `await page.evaluate(${j(safeEvalWrap(str(args.expression, '')))})`
        const evalPart = accept
          ? `let result\ntry { result = ${action} } finally {\n${cleanup}}\n`
          : `const result = ${action}\n`
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}${watcher}` +
          `${SAFE_FN}` +
          evalPart +
          `const pginfo = await page.info()\n` +
          `${dialogAcceptMark(args)}` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, result: safe(result), ...(pginfo.lastDialog ? { page: pginfo } : {}) }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_cdp',
      description:
        'Issue a raw CDP command on the page target, e.g. cdp("Page.handleJavaScriptDialog", { accept: true }). Prefer a structured tool when one exists; page JS belongs to bcdp_js.',
      parameters: {
        method: {
          type: 'string',
          required: true,
          description: 'CDP method name, e.g. Page.handleJavaScriptDialog.',
        },
        params: {
          type: 'object',
          additionalProperties: true,
          description: 'CDP method parameters object.',
        },
        space: spaceParam,
      },
      buildScript: (args) => {
        const params = args.params
        const call =
          params !== undefined && params !== null
            ? `await cdp(${j(str(args.method, ''))}, ${j(params)})`
            : `await cdp(${j(str(args.method, ''))})`
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          `${SAFE_FN}` +
          `const result = ${call}\n` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, result: safe(result) }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_screenshot',
      description:
        'Capture a screenshot of the current page (or of a single element if selector is given). Returns the file path of the saved PNG, which you can then read with a vision/image tool.',
      parameters: {
        selector: {
          type: 'string',
          description:
            'Optional CSS selector of an element to screenshot instead of the whole page.',
        },
        path: {
          type: 'string',
          description: 'Optional absolute output path for the PNG.',
        },
        hideCursor: {
          type: 'boolean',
          description: 'Hide the agent cursor overlay during capture (default true) so the PNG is clean.',
        },
        space: spaceParam,
      },
      buildScript: (args) => {
        const sel = str(args.selector, '')
        const pth = str(args.path, '')
        const hideCursor = args.hideCursor !== false
        const shot =
          sel !== ''
            ? `await page.locator(${j(sel)}).screenshot(${pth ? `{ path: ${j(pth)} }` : ''})`
            : `await page.screenshot(${pth ? `{ path: ${j(pth)} }` : ''})`
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          `${hideCursor ? `try { if (ego && ego.hideCursor) await ego.hideCursor() } catch {}\nawait new Promise(r => setTimeout(r, 60))\n` : ''}` +
          `let path\n` +
          `try { path = ${shot} } finally { ${hideCursor ? `try { if (ego && ego.showCursor) await ego.showCursor() } catch {}` : ''} }\n` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, path }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_page_info',
      description:
        'Return page info: url, title, viewport (w, h), scroll (sx, sy), device metrics (pw, ph). `page.dialog` = a dialog still open in the SAME call; `page.lastDialog` = the one this call settled. Also reports `humanCheck` (detected / kind / signals) and `needsHuman` — true when a person must clear a CAPTCHA or verification wall. `needsHuman` is a REPORT, not a pause: the call still succeeds and nothing is blocked, so ask the user (or use bcdp_wait_for_human). `canPromote` names the argument that would (`headed`); a hint, never automatic promotion.',
      parameters: {
        space: spaceParam,
      },
      buildScript: (args) =>
        pageInfoScript(
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}`,
          SENTINEL,
          j(HUMAN_CHECK_PROBE),
        ),
    }),
  )
  reg(
    t({
      name: 'bcdp_tab',
      description:
        'Manage tabs: op=list|current|new|switch|close. new opens/reuses a tab at url; switch/close take a `target` (targetId or URL substring). Will not close the last tab.',
      parameters: {
        op: {
          type: 'string',
          required: true,
          description: '"list" | "current" | "new" | "switch" | "close".',
        },
        url: {
          type: 'string',
          description: 'Absolute URL for op=new (reuses a matching tab).',
        },
        target: {
          type: 'string',
          description: 'targetId or URL substring for switch / close.',
        },
        wait: {
          type: 'boolean',
          description: 'op=new: wait for load (default true).',
        },
        timeout: {
          type: 'number',
          description: 'op=new: load timeout ms (default 20000).',
        },
        space: spaceParam,
      },
      buildScript: (args) => {
        const send = (expr: string): string =>
          `console.log('${SENTINEL}' + JSON.stringify(${expr}))\n`
        const op = str(args.op, '').trim()
        const head = useSpace(str(args.space, cfg.activeSpace))
        if (op === 'list') {
          return head +
            `const __tabs = await browser.listTabs()\n` +
            send(`{ ok: true, tabs: __tabs.map(t => ({ targetId: t.targetId, title: t.title, url: t.url, active: !!t.active, index: t.index })) }`)
        }
        if (op === 'current') {
          return head +
            `const __cur = await browser.currentTab()\n` +
            send(`{ ok: true, tab: __cur }`)
        }
        if (op === 'new') {
          const u = str(args.url, '')
          if (u === '') return send(`{ ok: false, reason: 'bcdp_tab: url is required for op=new' }`)
          return head +
            `const __t = await browser.openOrReuseTab(${j(u)}, { wait: ${bool(args.wait, true)}, timeout: ${num(args.timeout, 20_000)} })\n` +
            send(`{ ok: true, tab: __t }`)
        }
        if (op === 'switch' || op === 'close') {
          const t = str(args.target, '')
          if (t === '') return send(`{ ok: false, reason: ${j('bcdp_tab: target (targetId or URL substring) is required for op=' + op)} }`)
          // Two-way hit: exact targetId first, else a URL substring match.
          const find =
            `const __tabs = await browser.listTabs()\n` +
            `const __t = __tabs.find(x => x.targetId === ${j(t)}) ?? __tabs.find(x => (x.url || '').includes(${j(t)}))\n`
          if (op === 'switch') {
            return head + find +
              `if (!__t) { ${send(`{ ok: false, reason: 'bcdp_tab: no tab matches switch target ' + ${j(t)} }`)} }\n` +
              `else { await browser.switchTab(__t.targetId); const pginfo = await page.info(); ${send(`{ ok: true, tab: { ...__t, active: true }, page: pginfo }`)} }\n`
          }
          // close: never drop the last tab (a space with zero tabs strands the harness).
          return head + find +
            `if (!__t) { ${send(`{ ok: false, reason: 'bcdp_tab: no tab matches close target ' + ${j(t)} }`)} }\n` +
            `else if (__tabs.length <= 1) { ${send(`{ ok: false, reason: 'refusing to close the last tab: open another tab first' }`)} }\n` +
            `else { const __closed = await browser.closeTab(__t.targetId); const __after = await browser.listTabs(); ${send(`{ ok: true, closed: __closed, count: __after.length, tabs: __after.map(t => ({ targetId: t.targetId, url: t.url, active: !!t.active })) }`)} }\n`
        }
        return send(`{ ok: false, reason: ${j('bcdp_tab: op must be one of list|current|new|switch|close')} }`)
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_wait',
      description:
        "Wait. op=duration (ms) | selector (CSS; state visible|attached|hidden|detached) | url (pattern) | response (url; body none|text|json) | load (state load|domcontentloaded|networkidle) | function (truthy expression) | request (url) | event (download). `timeout` ms (default 10000; page-level ops 30000). Every op except duration accepts `space`.",
      parameters: {
        op: {
          type: 'string',
          required: true,
          description: '"duration" | "selector" | "url" | "response" | "load" | "function" | "request" | "event".',
        },
        ms: { type: 'number', description: 'op=duration: milliseconds to wait (default 1000).' },
        selector: {
          type: 'string',
          description: "op=selector: CSS selector to wait for, e.g. '.results' or '[data-id=done]'.",
        },
        state: {
          type: 'string',
          description: 'op=selector: "visible" (default) | "attached" | "hidden" | "detached". op=load: "load" (default) | "domcontentloaded" | "networkidle".',
        },
        pattern: {
          type: 'string',
          description: "op=url: URL/glob to match (e.g. '/login?done', 'https://*/post/*', or a /regex/).",
        },
        url: {
          type: 'string',
          description: "op=response: URL/glob/regex, e.g. '/api/search'. op=request: URL substring / glob / regex.",
        },
        body: { type: 'string', description: "op=response: 'none' (default) | 'text' | 'json'." },
        expression: {
          type: 'string',
          description: 'op=function: in-page JS expression evaluated until truthy.',
        },
        timeout: {
          type: 'number',
          description: 'Wait in ms (default 10000; page-level ops default 30000).',
        },
        dialog: { type: 'string' },
        space: spaceParam,
      },
      buildScript: (args) => {
        const send = (expr: string): string =>
          `console.log('${SENTINEL}' + JSON.stringify(${expr}))\n`
        const op = str(args.op, '').trim()
        // 两档默认值与合并前一致：普通 op 10s，页面级 op 30s。
        const asked = num(args.timeout, 0)
        const to = asked > 0 ? asked : 10_000
        const pageTo = asked > 0 ? asked : 30_000
        const head = `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}`
        if (op === 'duration') {
          // duration 不需要真实 tab（与合并前的 bcdp_wait 一致），故不带 head。
          const ms = Math.max(0, num(args.ms, 1000))
          return `await page.waitForTimeout(${ms})\n` +
            send(`{ ok: true, op: 'duration', waitedMs: ${ms} }`)
        }
        if (op === 'selector') {
          const sel = str(args.selector, '').trim()
          if (sel === '') return send(`{ ok: false, op: 'selector', waited: false, reason: 'bcdp_wait: selector is required for op=selector' }`)
          return head +
            `await page.waitForSelector(${j(sel)}, { state: ${j(
              str(args.state, 'visible'),
            )}, timeout: ${to} })\n` +
            send(`{ ok: true, op: 'selector', waited: true, selector: ${j(sel)}, state: ${j(str(args.state, 'visible'))} }`)
        }
        if (op === 'url') {
          const p = str(args.pattern, '').trim()
          if (p === '') return send(`{ ok: false, op: 'url', reached: false, reason: 'bcdp_wait: pattern is required for op=url' }`)
          return head +
            `const __ok = await page.waitForURL(${j(p)}, { timeout: ${to} }).catch(() => false)\n` +
            `const __u = await page.url()\n` +
            send(`{ ok: !!__ok, op: 'url', reached: !!__ok, url: __u }`)
        }
        if (op === 'response') {
          const u = str(args.url, '').trim()
          if (u === '') return send(`{ ok: false, op: 'response', reason: 'bcdp_wait: url is required for op=response' }`)
          const mode = str(args.body, 'none')
          const wantBody = mode === 'text' || mode === 'json'
          return head +
            // [local patch, see runtime/PATCHES.md] Issue #31: includeBuffered lets
            // the vendored runtime replay the global event buffer, so a response
            // that already completed still matches. Without it, the common
            // "navigate then wait for the response of the page I just loaded"
            // sequence could never succeed — the request had already fired.
            `const __res = await page.waitForResponse(${j(u)}, { timeout: ${to}, includeBuffered: true })\n` +
            `${wantBody ? `const __body = ${mode === 'json' ? 'await __res.json().catch(()=>null)' : 'await __res.text().catch(()=>null)'}\n` : ''}` +
            send(`{ ok: true, op: 'response', url: __res.url(), status: __res.status()${wantBody ? ', body: __body' : ''} }`)
        }
        if (op === 'load') {
          // waitForLoadState RESOLVES true/false (never throws on timeout).
          return head +
            `const __ok = await page.waitForLoadState(${j(str(args.state, 'load'))}, { timeout: ${pageTo} })\n` +
            send(`{ ok: !!__ok, op: 'load', state: ${j(str(args.state, 'load'))}, reason: __ok ? null : 'timed out: load state not reached within ${pageTo}ms' }`)
        }
        if (op === 'function') {
          const expr = str(args.expression, '').trim()
          if (expr === '') return send(`{ ok: false, op: 'function', reason: 'bcdp_wait: expression is required for op=function' }`)
          // waitForFunction RESOLVES the truthy value or false (never throws on
          // timeout). The expression is wrapped IN-PAGE (safeEvalWrap,
          // preserveFalsy) so a truthy cyclic/DOM/global handle degrades to a
          // string before it crosses the CDP boundary (see findings P0-2 / E).
          const accept = dialogAcceptRequested(args)
          const watcher = accept ? dialogAcceptWatcher(args) : ''
          const cleanup = accept ? dialogAcceptCleanup() : ''
          const waitPart = accept
            ? `let __v\ntry { __v = await page.waitForFunction(${j(safeEvalWrap(expr, true))}, undefined, { timeout: ${pageTo} }) } finally {\n${cleanup}}\n`
            : `const __v = await page.waitForFunction(${j(safeEvalWrap(expr, true))}, undefined, { timeout: ${pageTo} })\n`
          return head + watcher + waitPart +
            `const __pginfo = await page.info()\n` +
            `${dialogAcceptMark(args, '__pginfo')}` +
            send(`{ ok: !!__v, op: 'function', value: __v === false ? null : __v, reason: __v === false ? 'timed out: expression never became truthy within ${pageTo}ms' : null, ...(__pginfo.lastDialog ? { page: __pginfo } : {}) }`)
        }
        if (op === 'request') {
          const u = str(args.url, '').trim()
          if (u === '') return send(`{ ok: false, op: 'request', reason: 'bcdp_wait: url is required for op=request' }`)
          // waitForRequest THROWS "timed out after Nms" — wrap it.
          return head +
            `try { const __req = await page.waitForRequest(${j(u)}, { timeout: ${pageTo} })\n` +
            send(`{ ok: true, op: 'request', url: __req.url(), method: __req.method() }`) +
            `} catch (e) { ${send(`{ ok: false, op: 'request', reason: String(e && e.message || e) }`)} }\n`
        }
        if (op === 'event') {
          // waitForEvent supports ONLY "download"; it throws on timeout.
          return head +
            `try { const __ev = await page.waitForEvent('download', { timeout: ${pageTo} })\n` +
            `const __p = await __ev.path().catch(() => null)\n` +
            send(`{ ok: true, op: 'event', event: 'download', suggestedFilename: __ev.suggestedFilename(), url: __ev.url(), path: __p }`) +
            `} catch (e) { ${send(`{ ok: false, op: 'event', reason: String(e && e.message || e) }`)} }\n`
        }
        return send(`{ ok: false, reason: ${j('bcdp_wait: op must be one of duration|selector|url|response|load|function|request|event')} }`)
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_key',
      description:
        "Press a key/combo ('Enter', 'Tab', 'Control+a', 'Escape') or type text character-by-character. A dialog the press opens is settled by this SAME call and reported in page.lastDialog.",
      parameters: {
        key: { type: 'string', description: "Key/combo: 'Enter', 'Control+c', 'ArrowDown', 'F5' (ignored when text is given)." },
        text: { type: 'string', description: 'Type this text instead (keyboard.type).' },
        via: { type: 'string', description: "text mode: 'type' (default, per-character) | 'insert' (keyboard.insertText, faster for long strings)." },
        dialog: { type: 'string', description: "Settle a dialog this press opens: 'dismiss' (default) | 'accept'." },
        dialogText: { type: 'string', description: "Prompt text, with dialog:'accept'." },
        space: spaceParam,
      },
      buildScript: (args) => {
        const txt = str(args.text, '')
        const k = str(args.key, '').trim()
        if (txt !== '') {
          const method = str(args.via, 'type') === 'insert' ? 'insertText' : 'type'
          const action = `await page.keyboard.${method}(${j(txt)})`
          if (dialogAcceptRequested(args)) {
            return (
              `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
              `${dialogAcceptAction(args, action)}` +
              `const pginfo = await page.info()\n` +
              `${dialogAcceptMark(args)}` +
              `console.log('${SENTINEL}' + JSON.stringify(pginfo.lastDialog ? { ok: true, typed: ${j(txt)}, page: pginfo } : { ok: true, typed: ${j(txt)} }))\n`
            )
          }
          return (
            `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
            `${action}\n` +
            `console.log('${SENTINEL}' + JSON.stringify({ ok: true, typed: ${j(txt)} }))\n`
          )
        }
        if (k === '')
          return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_key: provide key or text to type' }))\n`
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          `${dialogAcceptAction(args, `await page.keyboard.press(${j(k)})`)}` +
          // page.info() after the press surfaces page.lastDialog when the key
          // settled a dialog (issue #28).
          `const pginfo = await page.info()\n` +
          `${dialogAcceptMark(args)}` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, key: ${j(k)}, page: pginfo }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_hover',
      description:
        'Move the pointer over an element (CSS selector / ref) or to viewport coordinates. Triggers CSS :hover, dropdowns and mouseenter handlers.',
      parameters: {
        selector: {
          type: 'string',
          description: 'CSS selector, xpath=..., loc=..., or ref=N for the element.',
        },
        x: { type: 'number', description: 'Viewport x (only with y).' },
        y: { type: 'number', description: 'Viewport y (only with x).' },
        space: spaceParam,
      },
      buildScript: (args) => {
        const sel = str(args.selector, '')
        const hasXY = typeof args.x === 'number' && typeof args.y === 'number'
        if (sel === '' && !hasXY)
          return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_hover: provide selector or both x and y' }))\n`
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          (sel !== ''
            ? `await page.locator(${j(sel)}).hover()\n`
            : `await page.mouse.move(${args.x}, ${args.y})\n`) +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_read_element',
      description:
        'Read one element: text, HTML, value, an attribute, or visible/enabled/count.',
      parameters: {
        selector: { type: 'string', required: true, description: 'CSS selector of the target.' },
        what: { type: 'string', description: "'text' (default) | 'html' | 'value' | 'attribute' | 'visible' | 'enabled' | 'count'." },
        attribute: { type: 'string', description: 'Attribute name when what=attribute.' },
        space: spaceParam,
      },
      buildScript: (args) => {
        const sel = str(args.selector, '').trim()
        const what = str(args.what, 'text')
        if (sel === '')
          return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_read_element: selector is required' }))\n`
        const selExpr = `page.locator(${j(sel)})`
        let expr
        switch (what) {
          case 'html': expr = `await ${selExpr}.innerHTML()`; break
          case 'value': expr = `await ${selExpr}.inputValue()`; break
          case 'attribute': expr = `await ${selExpr}.getAttribute(${j(str(args.attribute, ''))})`; break
          case 'visible': expr = `await ${selExpr}.isVisible()`; break
          case 'enabled': expr = `await ${selExpr}.isEnabled()`; break
          case 'count': expr = `await ${selExpr}.count()`; break
          default: expr = `await ${selExpr}.textContent()`
        }
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          `${SAFE_FN}` +
          `const __v = ${expr}\n` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, what: ${j(what)}, selector: ${j(
            sel,
          )}, value: safe(__v) }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_select',
      description:
        'Choose an option in a <select> dropdown by value, label, or index (a single value or an array for multi-select).',
      parameters: {
        selector: {
          type: 'string',
          required: true,
          description: 'CSS selector of the <select> element.',
        },
        value: {
          type: 'json',
          description:
            "The option: a string value/label, or {value:'..'}, {label:'..'}, {index:n}, or an array of these for multi-select.",
        },
        snapId: { type: 'string', description: 'Generation of the @N; stale = fail.' },
        space: spaceParam,
      },
      hostExecute: async (args) => staleRefFailure(args) ?? undefined,
      buildScript: (args) =>
        `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
        `await page.locator(${j(str(args.selector, ''))}).selectOption(${j(
          args.value ?? '',
        )})\n` +
        `console.log('${SENTINEL}' + JSON.stringify({ ok: true, select: ${j(
          str(args.selector, ''),
        )} }))\n`,
    }),
  )
  reg(
    t({
      name: 'bcdp_drag',
      description:
        'Drag an element to a target (Playwright dragTo) or drag the pointer through coordinates. Use for sliders, sortable rows, and drag-drop zones.',
      parameters: {
        from: {
          type: 'string',
          description: 'CSS selector of the element to drag from.',
        },
        to: {
          type: 'string',
          description: 'CSS selector of the drop target (used with from).',
        },
        points: {
          type: 'array',
          items: { type: 'number' },
          description:
            'Alternative: a flat list of [x1,y1,x2,y2,...] viewport coordinates to drag the mouse through.',
        },
        space: spaceParam,
      },
      buildScript: (args) => {
        const pts = Array.isArray(args.points)
          ? (args.points as unknown[]).map(Number).filter((n) => Number.isFinite(n))
          : []
        const hasEl =
          str(args.from, '') !== '' && str(args.to, '') !== ''
        if (!hasEl && pts.length < 4)
          return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_drag: provide from+to selectors, or at least 4 points (x1,y1,x2,y2)' }))\n`
        const action = hasEl
          ? `await page.locator(${j(str(args.from, ''))}).dragTo(page.locator(${j(
              str(args.to, ''),
            )}))\n`
          : humanizeEnabled()
            // OPT-IN (BCDP_HUMANIZE=1): walk the pointer instead of teleporting it. Built from the SAME
            // point list, so the gesture is the one the caller asked for with moves added, not replaced.
            ? buildHumanizedDrag(pts)
            : `const __pts = ${j(pts)}\nconst __coords=[];for(let __i=0;__i<__pts.length;__i+=2){__coords.push([__pts[__i],__pts[__i+1]])}\nawait page.mouse.drag(__coords)\n`
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          action +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_scroll',
      description:
        'Scroll the page: by pixel deltas (wheel), or bring an element into view (scrollIntoView).',
      parameters: {
        deltaX: { type: 'number', description: 'Horizontal scroll delta (wheel) in px.' },
        deltaY: { type: 'number', description: 'Vertical scroll delta (wheel) in px.' },
        selector: {
          type: 'string',
          description: 'CSS selector to scroll into view (primary if given).',
        },
        space: spaceParam,
      },
      buildScript: (args) => {
        const hasSelector = str(args.selector, '') !== ''
        const hasDelta = Number.isFinite(args.deltaX) || Number.isFinite(args.deltaY)
        if (!hasSelector && !hasDelta)
          return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, reason: 'bcdp_scroll: provide deltaX/deltaY or a selector' }))\n`
        const action = hasSelector
          ? `await page.locator(${j(str(args.selector, ''))}).scrollIntoViewIfNeeded()\n`
          : `await page.mouse.wheel(${num(args.deltaX, 0)}, ${num(
              args.deltaY,
              300,
            )})\n`
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          // Remember the position before the action, then poll until the
          // compositor has applied it (two consecutive identical reads).
          // `page.info()` is a local facade field — no extra CDP round trip.
          `const __s0 = await page.info()\n` +
          action +
          `let __prev = __s0\n` +
          `let __p = __prev\n` +
          `let __settled = false\n` +
          `for (let __i = 0; __i < 8 && __i * 50 < 400; __i++) {\n` +
          `  await new Promise((r) => setTimeout(r, 50))\n` +
          `  __p = await page.info()\n` +
          `  if (__p.sx === __prev.sx && __p.sy === __prev.sy) { __settled = true; break }\n` +
          `  __prev = __p\n` +
          `}\n` +
          `const __before = { x: __s0.sx ?? null, y: __s0.sy ?? null }\n` +
          `const __after = { x: __p.sx ?? null, y: __p.sy ?? null }\n` +
          `const __moved = __before.x !== __after.x || __before.y !== __after.y\n` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, before: __before, after: __after, moved: __moved, settled: __settled, atEnd: !__moved && __settled, deltaX: (__after.x ?? 0) - (__before.x ?? 0), deltaY: (__after.y ?? 0) - (__before.y ?? 0), scrollX: __after.x, scrollY: __after.y }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_upload',
      description:
        'Upload files without an OS dialog: selector (file <input>) or triggerSelector (button opening a chooser); path | paths[]; directory:true for webkitdirectory. Absolute paths; invalid ones refuse before any click.',
      parameters: {
        selector: {
          type: 'string',
          description: 'CSS selector of the file <input>; exclusive with triggerSelector.',
        },
        path: {
          type: 'string',
          description: 'One absolute file path (or one folder with directory:true); exclusive with paths.',
        },
        paths: {
          type: 'array',
          items: { type: 'string' },
          description: 'Absolute file paths (input needs multiple); exclusive with path.',
        },
        directory: {
          type: 'boolean',
          description: 'true: path is one folder for a webkitdirectory input; ordinary inputs refuse folders.',
        },
        triggerSelector: {
          type: 'string',
          description: 'Button that opens a file chooser (intercepted; no OS dialog); exclusive with selector.',
        },
        space: spaceParam,
      },
      hostExecute: async (args) => {
        const checked = await preflightUploadArgs(args)
        if (!checked.ok) {
          return {
            ok: false,
            upload: null,
            code: 'INVALID_ARGS',
            retry: 'never',
            actionSent: false,
            reason: checked.code,
            error: checked.code + ': ' + checked.error,
            text: checked.code + ': ' + checked.error,
          }
        }
        return undefined
      },
      buildScript: (args) => {
        const checked = normalizeUploadArgs(args)
        if (!checked.ok) {
          return `console.log('${SENTINEL}' + JSON.stringify({ ok: false, upload: null, code: ${j(checked.code)}, error: ${j(checked.error)}, actionSent: false }))\n`
        }
        const plan = checked.plan
        const run = plan.triggerSelector
          ? `var __bcdpUploadRun = (${UPLOAD_CHOOSER_SOURCE});\n` +
            `var __bcdpUploadOut = await __bcdpUploadRun(page, ${j({ triggerSelector: plan.triggerSelector, files: plan.paths, directory: plan.directory, timeoutMs: UPLOAD_DEFAULT_TIMEOUT_MS })});\n`
          : `var __bcdpUploadRun = (${UPLOAD_DIRECT_SOURCE});\n` +
            `var __bcdpUploadOut = await __bcdpUploadRun(page, ${j({ selector: plan.selector, files: plan.paths, directory: plan.directory })});\n`
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          run +
          `console.log('${SENTINEL}' + JSON.stringify(__bcdpUploadOut))\n`
        )
      },
    }),
  )
  const failFetch = (error: DownloadFetchError): Record<string, unknown> => ({
    ok: false,
    error: error.message,
    code: error.code,
    retry: error.retry,
  })
  reg(
    t({
      name: 'bcdp_download',
      description:
        'Get a file to disk. EVENT: triggerSelector/triggerScript, then wait for the download event. FETCH: linkSelector (one anchor — its CURRENT href) or url — the only lane for inline resources (e.g. an inline PDF), which never fire a download event. Fetch needs savePath; creates parent directories; never overwrites.',
      parameters: {
        triggerSelector: { type: 'string', description: 'EVENT lane: CSS selector of the button/link whose click starts the download.' },
        triggerScript: { type: 'string', description: 'EVENT lane: JS snippet that triggers the download (runs before waiting).' },
        linkSelector: {
          type: 'string',
          description: 'FETCH: one anchor on the page; fetch its current href (no click, no navigation). Exclusive with url/trigger*; savePath required.',
        },
        url: {
          type: 'string',
          description: 'FETCH: absolute http(s) URL fetched with the browser login state. Exclusive with linkSelector/trigger*; savePath required.',
        },
        savePath: {
          type: 'string',
          description: 'Absolute path to write. Required for the fetch lane; extra copy for the event lane.',
        },
        timeout: { type: 'number', description: 'Timeout in ms (default 30000).' },
        space: spaceParam,
      },
      // Lightpanda backend — the engine never fires Page.downloadWillBegin/
      // downloadProgress, so `page.waitForEvent('download')` would just hang
      // until the timeout. Fail fast with the engine-aware reason instead.
      // issue #35: only the EVENT lane is refused here — the fetch lane needs a
      // CDP endpoint rather than a download event, so hostExecute answers for it
      // with the channel's own wording.
      gate: (args) => {
        if (str(args.url, '') !== '' || str(args.linkSelector, '') !== '') return null
        const eng = defaultAttachCache.get().engine
        if (eng === 'lightpanda')
          return 'engine-unsupported: Lightpanda has no Page download events, bcdp_download cannot capture files. Use fetch() in-page instead.'
        if (eng === 'tabbit')
          return 'engine-unsupported: Tabbit CLI mode does not expose Playwright download events. Use page.fetch() in bcdp_script to download via browser network.'
        return null
      },
      // issue #35: an inline or login-gated resource has NO download event to
      // wait for, so the event lane can only time out. This lane asks the
      // browser for the bytes instead (profile cookie jar, background tab closed
      // in finally). Returning undefined keeps the event lane on the heredoc.
      hostExecute: async (args, exec) => {
        const parsed = parseFetchSource(args)
        if (parsed.ok === false) return failFetch(parsed)
        if (parsed.enabled === false) {
          const blocked = preflightEventDownloadSavePath(str(args.savePath, '').trim(), existsSync)
          if (blocked) return failFetch(blocked)
          return undefined
        }
        const endpoint = await resolveDownloadEndpoint(resolveEffectiveLinkForConfig(cfg.links, cfg)?.link ?? null)
        if (endpoint.ok === false) return failFetch(endpoint)
        let targetUrl = parsed.mode === 'url' ? parsed.url : ''
        if (parsed.mode === 'link') {
          // Read the anchor's CURRENT href from the live page: the point of this
          // lane is that the caller never guesses a URL. No click, no navigation.
          const probe = await runWithStaleSpaceRetry(
            ctx,
            cfg,
            { signal: (exec as { signal?: AbortSignal } | undefined)?.signal } as ToolExec,
            () =>
              buildHrefProbeScript({
                pre: useSpace(str(args.space, cfg.activeSpace)) + ensureRealTab(),
                selector: parsed.linkSelector,
                sentinel: SENTINEL,
              }),
          )
          if (!probe.ok) {
            return failFetch(
              downloadError(
                'probe-failed',
                'the href probe did not run (' + String(probe.error ?? 'no output') + '). Confirm a page is open with bcdp_page_info, then retry, or pass an absolute url.',
              ),
            )
          }
          const href = parseHrefProbe(parseSentinel(mergeCliOutput(probe)))
          if (href.ok === false) return failFetch(href)
          targetUrl = href.href
        }
        const fetched = await fetchUrlBytes({ wsUrl: endpoint.wsUrl, url: targetUrl, timeoutMs: num(args.timeout, 30000) })
        if (fetched.ok === false) return failFetch(fetched)
        const saved = await saveBytes({ savePath: parsed.savePath, bytes: fetched.bytes, contentType: fetched.contentType })
        if (saved.ok === false) return failFetch(saved)
        return {
          ok: true,
          mode: 'fetch',
          path: saved.path,
          url: fetched.finalUrl,
          status: fetched.status,
          contentType: fetched.contentType,
          bytes: saved.bytes,
          via: fetched.via,
        }
      },
      buildScript: (args) =>
        buildEventDownloadScript({
          pre: useSpace(str(args.space, cfg.activeSpace)) + ensureRealTab(),
          sentinel: SENTINEL,
          triggerSelector: str(args.triggerSelector, ''),
          triggerScript: str(args.triggerScript, ''),
          savePath: str(args.savePath, ''),
          timeoutMs: num(args.timeout, 30000),
        }),
    }),
  )
  reg(
    t({
      name: 'bcdp_check',
      description:
        'Check (tick) or uncheck a checkbox/radio element. Does nothing if already in the desired state.',
      parameters: {
        selector: { type: 'string', required: true, description: 'CSS selector of the checkbox/radio.' },
        checked: { type: 'boolean', description: 'true=check (default), false=uncheck.' },
        snapId: { type: 'string', description: 'Generation of the @N; stale = fail.' },
        space: spaceParam,
      },
      hostExecute: async (args) => staleRefFailure(args) ?? undefined,
      buildScript: (args) => {
        const chk = bool(args.checked, true)
        return (
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          `await page.locator(${j(str(args.selector, ''))}).${chk ? 'check' : 'uncheck'}()\n` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, checked: ${chk} }))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_dialog',
      description:
        'Accept or dismiss a native browser dialog (alert/confirm/prompt), optionally supplying text for a prompt. Use right after the action that triggers the dialog.',
      parameters: {
        accept: { type: 'boolean', description: 'true=Accept/OK (default), false=Dismiss/Cancel.' },
        text: { type: 'string', description: 'Text to type into a prompt dialog.' },
        space: spaceParam,
      },
      buildScript: (args) => {
        const accept = bool(args.accept, true)
        const text = str(args.text, '')
        const params = `{ accept: ${accept}${
          text !== '' ? `, promptText: ${j(text)}` : ''
        } }`
        // Do NOT run any page.evaluate here: while a dialog is showing the page
        // JS is paused, so a Runtime.evaluate would hang. handleJavaScriptDialog
        // is a CDP command and works even under a blocking dialog.
        //
        // Issue #28: a fresh process can never answer a dialog it did not open
        // (the opening event only reaches the session that enabled Page first),
        // so a bare "No dialog is showing" was a dead end. The failure path now
        // reports WHY, WHERE (active target) and, when the tab stops answering
        // CDP entirely, that it is wedged plus the recovery coordinates.
        // Every probe is bounded (4s/2s) so this stays inside the host grace.
        return (
          `const __out = { ok: true, handled: false, accept: ${accept}, error: null, wedged: false, target: null, hint: null }\n` +
          `try {\n` +
          `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}` +
          `const __r = await cdp("Page.handleJavaScriptDialog", ${params}, undefined, 4000).catch((e) => ({ error: String((e && e.message) || e) }))\n` +
          `__out.handled = !!(__r && !__r.error)\n` +
          `__out.error = (__r && __r.error) || null\n` +
          `} catch (e) { __out.error = String((e && e.message) || e) }\n` +
          `if (!__out.handled) {\n` +
          `  const __tabs = await browser.listTabs().catch(() => [])\n` +
          `  const __active = __tabs.find((t) => t.active === true) || __tabs[0] || null\n` +
          `  __out.target = __active ? { targetId: __active.targetId, url: __active.url } : null\n` +
          // Issue #50: a wedged tab can answer the dialog handle with a FAST
          // error ("No dialog is showing") instead of a timeout, so the probes
          // run on every unhandled failure — never gated on the error text.
          // Both probes are bounded (2s each) to stay inside the host grace.
          `  const __enable = await cdp("Page.enable", {}, undefined, 2000).then(() => true).catch(() => false)\n` +
          `  const __live = await cdp("Runtime.evaluate", { expression: "1+1", returnByValue: true }, undefined, 2000).then(() => true).catch(() => false)\n` +
          `  __out.wedged = !__enable && !__live\n` +
          `  __out.hint = __out.wedged ? ${j(DIALOG_WEDGED_HINT)} : ${j(DIALOG_OWNERSHIP_HINT)}\n` +
          `}\n` +
          `console.log('${SENTINEL}' + JSON.stringify(__out))\n`
        )
      },
    }),
  )
  reg(
    t({
      name: 'bcdp_http',
      description:
        "Make an HTTP request and return status + body. Default runs in the page's browser context; mode=server uses Node-side fetch.server (may crash on the vendored ego-linux Windows runtime, so prefer browser mode). To render a page use bcdp_navigate; server mode is not bound by page CORS.",
      parameters: {
        url: { type: 'string', required: true, description: 'Absolute URL to request.' },
        method: { type: 'string', description: 'HTTP method (default GET).' },
        headers: { type: 'object', additionalProperties: true, description: "Request headers, e.g. { 'Content-Type': 'application/json' }." },
        body: { type: 'string', description: 'Request body (POST/PUT).' },
        timeout: { type: 'number', description: 'Timeout in ms (default 20000).' },
        mode: { type: 'string', description: "'browser' (default) or 'server' (Node-side fetch)." },
        credentials: { type: 'string', description: "Browser mode: 'include' sends the profile's cookies cross-origin; 'omit'/'same-origin' also accepted. Default: engine default." },
        space: spaceParam,
      },
      buildScript: (args) => {
        const opts: Record<string, unknown> = {
          method: str(args.method, 'GET'),
          headers: args.headers && typeof args.headers === 'object' ? args.headers : {},
          timeout: num(args.timeout, 20000),
        }
        if (str(args.body, '') !== '') opts.body = str(args.body, '')
        const mode = str(args.mode, 'browser')
        // issue #1 (feature ask): let browser-mode requests carry the profile's
        // login cookies cross-origin. Whitelisted values only — anything else
        // stays exactly the pre-existing behavior (field absent = engine default).
        const cred = str(args.credentials, '')
        if (mode !== 'server' && (cred === 'include' || cred === 'omit' || cred === 'same-origin')) opts.credentials = cred
        const pre = mode === 'server' ? '' : `${useSpace(str(args.space, cfg.activeSpace))}${ensureRealTab()}`
        return (
          `${pre}${SAFE_FN}` +
          `const __r = await fetch.${mode === 'server' ? 'server' : 'browser'}(${j(
            str(args.url, ''),
          )}, ${j(opts)})\n` +
          `const __status = typeof __r.status !== "undefined" ? __r.status : 200\n` +
          `let __body = null\n` +
          `try { __body = typeof __r.text === "function" ? await __r.text() : (typeof __r === "string" ? __r : JSON.stringify(safe(__r))) } catch { __body = null }\n` +
          `console.log('${SENTINEL}' + JSON.stringify({ ok: true, mode: ${j(mode)}, status: __status, body: __body, url: ${j(
            str(args.url, ''),
          )} }))\n`
        )
      },
    }),
  )
}

// ── bcdp_help: built-in tool / category index ───────────────────────────────
/** Register bcdp_help / bcdp_doctor / bcdp_script. */
function registerHelpAndDoctor(ctx: EgoContext, cfg: EgoRuntimeConfig, reg: (tool: ToolHandle) => void, tiers: TierView, lookupTool: (name: string) => ToolHandle | undefined): void {
  reg(
    defineTool({
      name: 'bcdp_captcha',
      description:
        'Check the page for a human-verification challenge (reCAPTCHA / hCaptcha / Cloudflare / Turnstile) and return { detected, kind }. If detected, alert the user to complete it in the ego lite agent window, then continue.',
      parameters: {
        space: { type: 'string', description: 'Task-space name or numeric id; defaults to the configured defaultSpace.' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...FAILURE_PROPS,
            ok: { type: 'boolean', required: true },
            detected: { type: 'boolean', required: true },
            kind: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            /** T11 — true when a DETECTED challenge promoted the instance to a visible window. */
            promoted: { type: 'boolean' },
            /** Why the promotion did not happen (present only when promoted is false). */
            promotedWhy: { type: 'string' },
            /** Lightpanda backend —知情元数据: the probe is DOM-based, so detection works unchanged. */
            engine: { type: 'string' },
            rendering: { type: 'string' },
          },
        },
        render: renderText,
      },
      timeoutMs: 15_000,
      execute: async (args: Record<string, unknown>, exec: ToolExec) => {
        const base = await withEgoLock(async () => {
          cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? ''); markEgoToolCall(callingSessionId(exec), 'bcdp_captcha')
          pendingViewport = cfg
          const result = await runWithStaleSpaceRetry(
            ctx,
            cfg,
            { signal: exec?.signal } as ToolExec,
            () => humanCheckScript(str(args.space, cfg.activeSpace)),
          )
          if (!result.ok)
            return { ok: false, detected: false, kind: null, error: result.error }
          const p = (parseSentinel(mergeCliOutput(result)) || {}) as Record<string, unknown>
          const hc = p.humanCheck as { detected?: boolean; kind?: string } | undefined
          return {
            ok: true,
            detected: !!hc?.detected,
            kind: hc?.kind ?? null,
            ...(defaultAttachCache.get().engine === 'lightpanda' ? { engine: 'lightpanda', rendering: 'text' } : {}),
          }
        })
        // T11 — a DETECTED challenge is the strongest "a human is needed" signal
        // there is, and the instructions we are about to give point at a window.
        // Promote BEFORE returning them, or the user is told to solve a captcha
        // in a browser that has no window. Not detected → zero side effects:
        // nothing spawns, and the result says nothing about windows.
        if (base.ok !== true || base.detected !== true) return base
        const promotion = await maybeUpgradeToHeaded(ctx, cfg, 'captcha')
        return {
          ...base,
          promoted: promotion.promoted,
          ...(promotion.promoted ? {} : { promotedWhy: promotion.skipped ?? promotion.error ?? 'could not promote' }),
        }
      },
      presentCall: () => ({ card: 'generic', title: 'bcdp_captcha', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )
  reg(
    defineTool({
      name: 'bcdp_wait_for_human',
      description:
        'Block until a human clears a CAPTCHA / completes a login or 2FA on the page, optionally until `selector` appears as the "done" signal. Say what you need in the conversation FIRST, then call this. Returns { needed, resolved, waitedMs, polls, detected, kind, url }. A timeout is NOT an error: resolved=false means "still not done" — report back and call again, or escalate with bcdp_space({op:"handoff"}). A deliberate blocking poll, NOT an approval flow.',
      parameters: {
        space: { type: 'string', description: 'Task-space name or numeric id; defaults to the active space.' },
        selector: { type: 'string', description: 'Optional CSS selector that signals completion (e.g. ".dashboard"); the poll succeeds once the challenge is gone AND this element exists.' },
        timeoutMs: { type: 'number', description: 'Max wait in ms (default 120000, capped at 300000).' },
        reason: { type: 'string', description: 'Short human-readable reason (shown in the tool card; not enforced).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...FAILURE_PROPS,
            ok: { type: 'boolean', required: true },
            needed: { type: 'boolean', required: true },
            resolved: { type: 'boolean', required: true },
            waitedMs: { type: 'number', required: true },
            polls: { type: 'number' },
            detected: { type: 'boolean' },
            kind: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            url: { oneOf: [{ type: 'string' }, { type: 'null' }] },
            hint: { type: 'string' },
          },
        },
        render: renderText,
      },
      // Larger than the max wait so the poll itself is not cut off by the tool timeout.
      timeoutMs: 320_000,
      // R2 (1.22.0) — this is the other human-step entry point: in auto mode the
      // instance is promoted to a visible window BEFORE the (possibly 5-minute)
      // blocking poll, otherwise the human is asked to solve a captcha in a
      // browser that has no window at all.
      beforeExecute: async () => {
        await maybeUpgradeToHeaded(ctx, cfg, 'wait_for_human')
      },
      execute: async (args: Record<string, unknown>, exec: ToolExec) =>
        withEgoLock(async () => {
          cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? ''); markEgoToolCall(callingSessionId(exec), 'bcdp_wait_for_human')
          pendingViewport = cfg
          const timeoutMs = Math.max(1000, Math.min(300_000, num(args.timeoutMs, 120_000)))
          const selector = str(args.selector, '')
          const result = await runWithStaleSpaceRetry(
            ctx,
            cfg,
            { signal: exec?.signal } as ToolExec,
            () => waitForHumanScript(str(args.space, cfg.activeSpace), { timeoutMs, selector }),
          )
          if (!result.ok)
            return { ok: false, needed: false, resolved: false, waitedMs: 0, polls: 0, error: result.error, hint: 'the wait call failed before polling; retry once' }
          const p = (parseSentinel(mergeCliOutput(result)) || {}) as Record<string, unknown>
          const resolved = !!p.resolved
          return {
            ok: true,
            needed: !!p.needed,
            resolved,
            waitedMs: typeof p.waitedMs === 'number' ? p.waitedMs : 0,
            polls: typeof p.polls === 'number' ? p.polls : 0,
            detected: !!p.detected,
            kind: (p.kind as string) ?? null,
            url: (p.url as string) ?? null,
            hint: resolved
              ? 'human cleared the challenge; continue with the task'
              : 'still waiting — ask the user again, call bcdp_wait_for_human again, or use bcdp_space op=handoff for a full takeover',
          }
        }),
      presentCall: (args: unknown) => {
        const r = str((args as Record<string, unknown>)?.reason, '')
        return { card: 'generic', title: r ? `bcdp_wait_for_human — ${r}` : 'bcdp_wait_for_human', kind: 'other', rawInput: null }
      },
    } as unknown as DefineToolOpts),
  )
  reg(
    defineTool({
      name: 'bcdp_help',
      description:
        'Start here before browser work: returns the live backend, task space, unlocked bcdp_* tiers, and a per-topic guide via `topic` (overview/navigate/form/wait/login/script or a tool name). Load the bcdp-browser skill for workflows.',
      parameters: {
        topic: {
          type: 'string',
          description:
            'Category or tool name to look up; omitted/all returns the overview index.',
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            ...FAILURE_PROPS,
            ok: { type: 'boolean', required: true },
            topic: { type: 'string', required: true },
            text: { type: 'string', required: true },
            backend: { type: 'string' },
            space: { type: 'string' },
            injection: { type: 'string' },
            windowForm: { type: 'string' },
          },
        },
        render: renderText,
      },
      timeoutMs: 10_000,
      execute: async (args: Record<string, unknown>, exec: ToolExec) => {
        // 常驻入口：调用即 pulse，推进解锁批次（幂等）；help 本身零副作用。
        tiers.pulse(callingSessionId(exec), exec.agent)
        // 运行态：模型第一步就要知道“在哪条通道 / 哪个空间 / 工具面铺开到哪”。
        const surface = tiers.surface()
        const backend = resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.kind ?? 'none'
        const space = cfg.activeSpace
        // P1-C (T9): the form the channel answers for - "which window am I
        // driving?" is the first thing a human-visible failure has to name.
        const formNow = windowFormOf(cfg)
        const injection = `mode=${cfg.toolInjection} live=${surface.live.length} sealed=${surface.sealed.length}`
        const runtime = `backend=${backend} · space=${space} · form=${describeWindowForm(formNow)} · ${injection}`
        const q = str(args.topic, '').trim().toLowerCase()
        const key = Object.prototype.hasOwnProperty.call(EGO_HELP_INDEX, q) ? q : ''
        const text = key
          ? EGO_HELP_INDEX[key]!
          : (q
              ? `未找到 topic "${q}"。可选 ` +
                Object.keys(EGO_HELP_INDEX)
                  .filter((k) => k !== 'overview')
                  .join(', ') +
                '\n\noverview: ' +
                EGO_HELP_INDEX.overview
              : EGO_HELP_INDEX.overview)
        return { ok: true, topic: q || 'overview', text: `${runtime}\n\n${text}`, backend, space, injection, windowForm: formNow ?? '' }
      },
      presentCall: () => ({ card: 'generic', title: 'bcdp_help', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )
  reg(
    defineTool({
      name: 'bcdp_doctor',
      description:
        'Preflight the ego-browser environment: vendored runtime present, Chrome/Edge/Brave candidates, state dir, CDP/browser.json, ego-cast worker, task spaces. Run first when the browser fails to start (update, reboot, port conflict) or before a long session.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ...FAILURE_PROPS, ok: { type: 'boolean', required: true }, report: { type: 'string', required: true } },
        },
        render: renderText,
      },
      timeoutMs: 25_000,
      execute: async (_args: Record<string, unknown>, exec: ToolExec) => {
        // doctor 同样视为一次浏览器活动，推进批次深度。
        tiers.pulse(callingSessionId(exec), exec.agent)
        // Same session seeding as bcdp_status: a diagnostics-first host must not
        // leave the frame poller observing the global/null slot.
        cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? '')
        const lines: string[] = []
        // 工具注入面：每个开关的当前状态与实际注册了多少工具，一行说完—
        {
          const s = tiers.surface()
          const key = judgeConfigured({ jevKey: cfg.jevKey, layaKey: cfg.layaKey })
          lines.push(
            `tool injection: mode=${cfg.toolInjection}` +
            ` browse=${cfg.toolBrowse ? 'open' : 'sealed'} extended=${cfg.toolExtended ? 'open' : 'sealed'}` +
            ` escape=${cfg.toolEscape ? 'open' : 'sealed'}` +
            ` judge=${cfg.toolJudge ? 'open' : 'sealed'} judgeKey=${key ? 'set' : 'none'}` +
            ` active=${tiers.active() ? 'yes' : 'no'} — live ${s.live.length} / sealed ${s.sealed.length}`,
          )
          // 会话维度：谁是会话、各自解锁到第几批、子代理白名单开没开。
          lines.push(tiers.gateLine())
        }
        // Automatic sources: the panel's failure mode is "nothing happens and
        // P1-B (T4): which activation the config resolved and where it came from.
        lines.push(`activation: ${cfg.activationSource} (headed=${cfg.activeTargetIdHeaded || 'none'} headless=${cfg.activeTargetIdHeadless || 'none'})`)
        // nobody can say why", so the doctor quotes the counters and names the
        // most common skip reason instead of leaving the user with a still
        // picture. `consistent: false` means a timer forgot a terminal reason.
        {
          const stats = snapshotStats() as {
            probe?: { passes?: number; lastLatencyMs?: number }
            tick?: { scheduled?: number; ran?: number; dropped?: number; byReason?: Record<string, number>; consistent?: boolean }
            frame?: { total?: number }
            lastError?: string
          }
          const skip = Object.entries(stats.tick?.byReason ?? {})
            .filter(([reason]) => reason !== 'ran' && reason !== 'scheduled')
            .sort((a, b) => b[1] - a[1])[0]
          lines.push(
            `auto sources: probe=${stats.probe?.passes ?? 0} run(s), last ${stats.probe?.lastLatencyMs ?? 0}ms` +
            ` | ticks ${stats.tick?.ran ?? 0}/${stats.tick?.scheduled ?? 0} ran, dropped=${stats.tick?.dropped ?? 0}` +
            (skip ? ` (top skip: ${skip[0]}×${skip[1]})` : '') +
            ` | frames=${stats.frame?.total ?? 0}` +
            (stats.tick?.consistent === false ? ' ⚠ tick counters inconsistent' : '') +
            (stats.lastError ? ` | last error: ${stats.lastError}` : ''),
          )
        }
        lines.push(scopeProbeLine())
        // Tabbit receipt budget: the wall is total (every `nodejs` run answers
        // with empty stdout), so the doctor must show how close we are and
        // whether we already recycled this session.
        lines.push(`tabbit receipts: ${describeReceipts(tabbitReceipts, _tabbitLastTaskName)}`)
        // Frame health: "ok" alone is useless — what matters is how much the lane
        // threw away (dropped-busy) and how much the CLI skipped (blank/timeout).
        {
          const snap = snapshotStats()
          const reasons = snap.frame.byReason
          lines.push(
            `frame: ok=${reasons.ok ?? 0} skipped=${reasons.skipped ?? 0} dropped-busy=${reasons['dropped-busy'] ?? 0} backoff=${reasons.backoff ?? 0} no-owner=${reasons['no-owner'] ?? 0}`,
          )
        }
        // vendored runtime
        lines.push(`egoBin: ${cfg.egoBin}`)
        try { lines.push(`egoBin exists: ${existsSync(cfg.egoBin)}`) } catch { lines.push('egoBin exists: n/a') }
        // 1.17.0 runtime identity: the doctor must say WHICH browser the tools
        // drive — either the active user-owned CLI channel's own browser, or
        // the vendored ego-LITE runtime (a system Chrome with
        // --class=ego-lite-linux and its OWN profile), never the user's ego
        // app. Two runtimes = two cookie stores; conflating them sent users
        // hunting for tabs that only exist in the LITE window (2026-11-30).
        {
          const active = effectiveChannel(cfg).effective?.link
          const userOwnedKind = active !== undefined && runtimeOfLink(active)?.ownsUserBrowser === true ? active.kind : null
          let bjPort: number | null = null
          let bjPid: number | null = null
          let bjProfile = ''
          try {
            const raw = readFileSync(join(resolveEgoStateDir(process.env), 'browser.json'), 'utf8')
            const j = JSON.parse(raw) as { port?: unknown; pid?: unknown; profileDir?: unknown }
            if (typeof j.port === 'number') bjPort = j.port
            if (typeof j.pid === 'number') bjPid = j.pid
            if (typeof j.profileDir === 'string') bjProfile = j.profileDir
          } catch { /* no live LITE browser */ }
          const alive = bjPort !== null && bjPid !== null && (() => { try { process.kill(bjPid!, 0); return true } catch { return false } })()
          lines.push(runtimeIdentityLine({
            userOwnedKind,
            liteAlive: alive,
            litePid: bjPid,
            litePort: bjPort,
            liteProfile: bjProfile || join(resolveEgoStateDir(process.env), 'profile'),
          }))
        }
        // Chrome candidates
        const chrome = findChromeBinary()
        const configured = cfg.chromePath
        if (configured) {
          lines.push(`browser binary: ${configured} (from settings)`)
        } else {
          lines.push(`browser binary: ${chrome || '(none found — set chromePath in settings, or set EGO_LINUX_CHROME, or install Chrome/Edge/Brave)'}`)
        }
        // User-configured extra CLI args (effective after filtering). ego-CLI
        // args take effect on the next bcdp_* call; Chrome args only on the next
        // browser cold start (the browser is a singleton — run `ego-browser
        // --stop` or restart DSH to relaunch).
        const cliArgs = filterArgs(cfg.runtimeArgs ?? '', EGO_CLI_BLOCKED)
        const chrArgs = filterArgs(cfg.chromeArgs ?? '', CHROME_BLOCKED)
        lines.push(`runtimeArgs (effective): ${cliArgs.length ? cliArgs.join(' ') : '(none)'}`)
        // T2.16/T2.18 — attach provenance + the remote switch, in the doctor.
        const attachNow = defaultAttachCache.get()
        // Channel ownership: which link owns routing right now and WHY — an
        // activated entry that is disabled/gone shows the priority fallback
        // that took over instead of silently routing somewhere.
        const channel = effectiveChannel(cfg)
        lines.push(
          `channel: ${channel.effective
            ? `${channel.effective.link.label} [${channel.effective.link.id}] (${channel.effective.reason}${channel.effective.demotedId ? `, over ${channel.effective.demotedId}` : ''})`
            : '(none — activate a link or enable one)'}`,
        )
        // P1-C (T9) - the form, and whether it can put a window in front of a
        // human. hasWindow comes from the ONE projection (never re-derived): a
        // form the engine cannot serve reports false, not the form's own answer.
        {
          const formNow = windowFormOf(cfg)
          const caps = capabilitiesFor(
            attachNow.engine ?? 'unknown',
            cfg.moliLayout ?? 'mock',
            formNow ?? undefined,
          )
          lines.push(
            `window form: ${describeWindowForm(formNow)} (hasWindow=${caps.hasWindow})` +
            (channel.effective ? ` — link=${channel.effective.link.id}` : ''),
          )
        }
        lines.push(`remote CDP: ${cfg.remoteEnabled === false ? 'DISABLED by switch (sequence preserved)' : 'enabled'}`)
        lines.push(`attach: ${attachNow.status}${attachNow.endpointSource ? ` (source: ${attachNow.endpointSource})` : ''}${attachNow.endpoint ? ` @ ${attachNow.endpoint}` : ''}`)
        // Frame source for the watch panel: screencast worker when a CDP ws is
        // resolved, the ego-cli 5s poller in the degraded case, or none.
        const cliPoll = getCliPollStatus()
        const frameSource = getAttachEndpoint()
          ? 'screencast (CDP)'
          : cliPoll.running
            ? `cli-poll (3s interval, seq ${cliPoll.frameSeq}${cliPoll.lastFrameAgeMs !== null ? `, last frame ${cliPoll.lastFrameAgeMs}ms ago` : ', no frame yet'})`
            : cfg.cliFramePollEnabled === false
              ? 'none (cliFramePollEnabled off)'
              : 'none'
        lines.push(`frame source: ${frameSource}`)
        // Poller health. Without this the stall was invisible: `running` stayed
        // true while no frame ever landed, and nothing said which gate ate the
        // tick. `stale` is the panel's honest-signal switch.
        {
          const h = cliPoll.health
          if (h !== null) {
            lines.push(
              `poller health: ${h.stale ? 'STALE' : 'fresh'}  attempts=${h.attempts} ok=${h.ok}` +
              `  skip{in-flight=${h.skippedInFlight} busy=${h.skippedBusy} no-space=${h.skippedNoSpace}}` +
              `  timeout=${h.timeouts} no-sentinel=${h.noSentinel} watchdog=${h.watchdogResets}` +
              `  last=${h.lastOutcome}`,
            )
          }
        }
        // Capture-level diagnostic for the degraded poller: when frame source is
        // cli-poll but seq stays 0, this line says WHY (exit code / whether a
        // sentinel was printed / stderr tail).
        {
          const d = getCliFrameDiag()
          if (d !== null) {
            lines.push(
              `last frame try: exit=${d.exitCode ?? 'n/a'} stdout=${d.stdoutLen}B sentinel=${d.hasSentinel}` +
              `${d.stderrTail !== '' ? ` stderr=${JSON.stringify(d.stderrTail)}` : ''}`,
            )
          }
        }
        // Session-scope diagnostic: the ego-cli poller observes
        // spaceTracker.lastActiveSpace(); a `default` there means the agent's
        // own bcdp_* calls are NOT carrying a session id (exec.agent.session.id
        // absent → global slot → shared `default`), i.e. isolation is off at the
        // harness layer, not a poller bug. Print all three so the next smoke is
        // evidence, not inference.
        {
          const sid = callingSessionId(exec)
          const pollSpace = cfg.spaceTracker.lastActiveSpace()
          lines.push(
            `session scope: id=${sid ?? '(none → global slot)'}` +
            ` thisCallSpace=${cfg.activeSpace}` +
            ` pollerObserves=${pollSpace ?? '(null: poller will skip / no default registered)'}` +
            ` defaultSpace=${cfg.defaultSpace} isolateSpaces=${cfg.isolateSpaces}`,
          )
        }
        // ── Lightpanda backend: engine, degradation list, per-OS install hint ──
        if (attachNow.engine !== undefined) {
          lines.push(`engine: ${attachNow.engine}`)
        }
        if (attachNow.engine === 'lightpanda') {
          lines.push('degraded on this engine: live view (no screencast) · panel pick (no Overlay/bindingCalled) · bcdp_download (no Page download events) · screenshots are PNG text-renders · auth_flush is a no-op')
        }
        if (attachNow.engine === 'lightpanda' || process.platform === 'win32') {
          lines.push(
            process.platform === 'win32'
              ? 'lightpanda on win32: no native build — use WSL2: `wsl --install` (admin), then inside WSL: `curl -fsSL https://pkg.lightpanda.io/install.sh | bash` + `lightpanda serve --host 127.0.0.1 --port 9222`; WSL2 maps the port to Windows localhost, then add http://127.0.0.1:9222 as a CDP endpoint. Docker alternative: `docker run -d -p 127.0.0.1:9222:9222 lightpanda/browser:nightly`.'
              : 'lightpanda (linux/macOS): `curl -fsSL https://pkg.lightpanda.io/install.sh | bash` (installs to ~/.local/bin) then `lightpanda serve --host 127.0.0.1 --port 9222`.',
          )
        }
        // ── R7: connection kinds, the local CLI, and the conflict guard ────
        const kindCount = (kind: string): number => cfg.links.filter((link) => link.kind === kind).length
        const dropped = cfg.droppedEgoCli
        lines.push(`links: ${cfg.links.length} (cdp ${kindCount('cdp')}, ego-cli ${kindCount(EGO_CLI_KIND)}, lightpanda ${kindCount(LP_KIND)}, obscura ${kindCount('obscura')}, moli ${kindCount(MOLI_KIND)})${dropped > 0 ? ` — ${dropped} extra ego-cli row(s) dropped (local-only singleton)` : ''}`)
        // Lightpanda backend — managed-serve row status + the quick-trial vs
        // headed-backstop positioning, in the doctor where confusion gets solved.
        if (kindCount(LP_KIND) > 0) {
          const lpRow = cfg.links.find((link) => link.kind === LP_KIND) as LightpandaLink | undefined
          lines.push(`lightpanda row: servePath=${lpRow?.servePath === undefined || lpRow.servePath === '' ? '(auto: PATH —~/.local/bin; win32 via WSL2)' : lpRow.servePath} — headless quick-trial engine; headed kinds (CDP / local Chrome / ego CLI) are the manual-fallback backstop`)
        }
        // Moli backend — task_57: the row's identity in ONE place. "Which serve
        // is this?" was previously answerable only by reading launcher.json:
        // version, pid/port, and the profile dir the serve persists cookies in
        // all shard across the row, the record and the binary.
        if (kindCount(MOLI_KIND) > 0) {
          const moliRow = cfg.links.find((link) => link.kind === MOLI_KIND) as MoliLink | undefined
          const { discoverMoliBinary, moliBinaryVersion, localBrowserRecord } = await import('./cdp/launcher.ts')
          const bin = discoverMoliBinary(moliRow?.servePath ?? '', process.platform, existsSync)
          const version = bin === '' ? '' : moliBinaryVersion(bin)
          lines.push(
            `moli row: servePath=${moliRow?.servePath === undefined || moliRow.servePath === '' ? `(auto: ${bin === '' ? 'not found — install moli yourself, the plugin never downloads it' : bin})` : moliRow.servePath} · layout=${moliRow?.layout ?? 'mock'}${moliRow?.layout === 'mock' || moliRow?.layout === undefined ? ' (no screenshot / screencast / coordinate input)' : ''}`,
          )
          if (bin !== '') lines.push(`moli binary: ${bin} — version ${version === '' ? '(did not answer --version)' : version}`)
          const record = localBrowserRecord()
          if (record !== null && record.engine === 'moli') {
            const alive = record.pid > 0 && await (async () => { try { process.kill(record.pid, 0); return true } catch (x) { return (x as NodeJS.ErrnoException)?.code === 'EPERM' } })()
            lines.push(`moli serve: pid=${record.pid} alive=${alive} port=${record.port} profile=${record.storageDir ?? '(unrecorded)'} layout=${record.layout ?? 'mock'} endpoint=${record.endpoint}`)
          } else {
            lines.push('moli serve: (no managed record — nothing launched by this plugin yet)')
          }
        }
        // Resolve the CLI for real (no process is spawned for resolution) so the
        // doctor reports what a call would actually launch, not what was probed.
        const cliLink = cfg.links.find((link) => link.kind === EGO_CLI_KIND)
        if (cliLink && cliLink.kind === EGO_CLI_KIND) {
          const resolved = resolveCliBinary({ cliPath: storedCliPath(cliLink), bundled: VENDORED_EGO_BIN }, createSubprocessCliIo(ctx.subprocess))
          lines.push(resolved.ok
            ? `cli: ${resolved.path} (${resolved.origin}${attachNow.cliShape ? `, shape ${attachNow.cliShape}` : ''})`
            : `cli: (missing) — ${resolved.message}`)
        }
        const toolCount = ((EGO_HELP_INDEX['tools'] ?? '').match(/bcdp_/g) ?? []).length
        const legacy = cfg.legacyEgoToolNames === true
        lines.push(`naming: ${toolCount} bcdp_* tools; legacy ego_* aliases ${legacy ? 'ON (mutually exclusive with the old dsh-ego-browser plugin)' : 'OFF (coexists with the old dsh-ego-browser plugin)'}`)
        const upstream = findUpstreamPluginInstall()
        if (upstream !== '') {
          lines.push(`conflict: old dsh-ego-browser installed at ${upstream} — only one plugin should drive the local ego browser (they would share its task spaces)`)
        }
        // Issue #22 M-C: show what the launcher will ACTUALLY pass, including the
        // auto-added `--no-sandbox` on root — otherwise the doctor says "(none)"
        // while Chromium is being handed a flag the user never wrote.
        const autoNoSandbox = process.platform !== 'win32'
          && typeof process.geteuid === 'function'
          && process.geteuid() === 0
          && !chrArgs.some((a) => a === '--no-sandbox' || a === '--no-sandbox=true')
        const effArgs = autoNoSandbox ? ['--no-sandbox', ...chrArgs] : chrArgs
        lines.push(`chromeArgs (effective, next cold start): ${effArgs.length ? effArgs.join(' ') : '(none)'}${autoNoSandbox ? ' (--no-sandbox auto-added: running as root)' : ''}`)
        // egress task_4.3 — the two questions "did my proxy take?" and "why is that
        // window still open?" both used to require reading source. Report the
        // effective value WITH its source, then the pool slot by slot.
        lines.push(describeBrowserProxy(cfg))
        lines.push(...await egressDoctorLines(cfg, ctx))
        // R3 — the resolved font dirs, so "did my setting take?" is answerable from the
        // doctor instead of from source. Volatile field: no cold start = no new serve.
        lines.push(...obscuraFontDoctorLines(cfg))
        // task_3d — the ladder legend is where "API engine ≠ browser tier" is stated
        // in-product, so nobody hunts for a fallback `google` never had.
        lines.push(describeChannelLadderLegend())
        // state dir + runtime state
        const isWin = process.platform === 'win32'
        const e = process.env
        const home = e.HOME || e.USERPROFILE || (isWin ? e.LOCALAPPDATA || '' : homedir())
        const stateDir =
          e.EGO_LINUX_STATE_DIR ||
          (isWin
            ? (e.LOCALAPPDATA || `${home}\\AppData\\Local`) + '\\ego-lite-linux'
            : `${e.XDG_STATE_HOME || `${home}/.local/state`}/ego-lite-linux`)
        lines.push(`state dir: ${stateDir} (exists: ${existsSync(stateDir)})`)
        const bjson = `${stateDir}/browser.json`
        let browserReport = 'browser.json: (none — agent browser not running)'
        if (existsSync(bjson)) {
          try {
            const { readFile } = await import('node:fs/promises')
            const b = JSON.parse(await readFile(bjson, 'utf8')) as { port?: unknown; pid?: number; headless?: unknown }
            const alive = b.pid ? await (async () => { try { process.kill(b.pid!, 0); return true } catch (x) { return (x as NodeJS.ErrnoException)?.code === 'EPERM' } })() : false
            browserReport = `browser.json: port=${b.port} pid=${b.pid} alive=${alive} headless=${b.headless}`
          } catch (err) {
            browserReport = `browser.json: unreadable (${(err as Error)?.message})`
          }
        }
        lines.push(browserReport)
        // task spaces
        const tjson = `${stateDir}/task-spaces.json`
        if (existsSync(tjson)) {
          try {
            const { readFile } = await import('node:fs/promises')
            const t = JSON.parse(await readFile(tjson, 'utf8')) as { spaces?: unknown[] }
            lines.push(`task spaces: ${(t.spaces || []).length}`)
          } catch { /* ignore */ }
        }
        lines.push('headless override: ' + (e.EGO_LINUX_HEADLESS ? 'yes (' + e.EGO_LINUX_HEADLESS + ')' : 'no'))
        lines.push('npm/node: ' + process.version)
        // ── 阶段 10: the judgement chain, in the doctor because a judge that
        // silently skips every hop is the single hardest failure to diagnose
        // from a tool's output alone. Reporting the chain here means one command
        // separates "the page had no candidates" from "nothing could answer".
        {
          const judge = judgeCfg()
          const runtime = buildJudgeRuntime(judge, { now: () => Date.now() })
          const ready = describeJudge(runtime).filter((line) => line.includes('ready')).length
          lines.push(`judge: ${runtime.order.join(' -> ')} (${ready} http hop(s) ready)`)
          lines.push(`judge jev: ${judge.jevUrl === '' ? 'not configured' : `${judge.jevUrl} key=${judge.jevKey === '' ? 'MISSING' : 'set'}`}`)
          lines.push(`judge laya: ${judge.layaUrl} key=${judge.layaKey === '' ? 'MISSING (hop will be SKIPPED)' : 'set'}`)
          lines.push(`judge budgets: chunk=${judge.chunkSize} steps=${judge.stepBudget} wall=${judge.wallMs}ms imageBytes=${judge.maxImageBytes === 0 ? 'unbounded' : judge.maxImageBytes}`)
          lines.push(`judge worker: ${existsSync(RENDER_WORKER_BIN) ? RENDER_WORKER_BIN : `MISSING at ${RENDER_WORKER_BIN}`}`)
        }
        // cookie-proxy（rc.22）：库体量 + 代理组。库坏掉也不能让 doctor 崩。
        {
          let vault: { domains: number; cookies: number; path: string } | { error: string } | undefined
          try {
            const stateDir = resolveEgoStateDir(process.env)
            const rows = await listDomains(stateDir)
            vault = { domains: rows.length, cookies: rows.reduce((sum, row) => sum + row.count, 0), path: join(stateDir, 'cookie-vault.json') }
          } catch (error) {
            vault = { error: error instanceof Error ? error.message : String(error) }
          }
          const group = cfg.proxyGroup ?? []
          const cached = group.length === 0 ? null : peekProxyProbeCache(group, cfg.proxyProbeTimeoutMs ?? 3000)
          lines.push(...proxyGroupDoctorLines(cfg, cached, vault))
        }
        return { ok: true, report: lines.join('\n') }
      },
      presentCall: () => ({ card: 'generic', title: 'bcdp_doctor', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )
  // cookie-proxy F3/F1 的工具面（rc.18）：库管理 + 桥，一个 op 开关。
  // 返回值里**永远没有 cookie 值**：只有计数、域名、时间戳与错误文本。
  reg(
    defineTool({
      name: 'bcdp_vault',
      description:
        "Cookie vault + cookie bridge. op=list|purge|remove manage the stored domains (counts only, never values); op=capture|inject|bridge move cookies between CDP browsers through the vault. Needs CDP: without it the capture reports the degraded limit instead of silently keeping only the non-HttpOnly half.",
      parameters: {
        op: { type: 'string', required: true, description: 'list|purge|remove|capture|inject|bridge' },
        domain: { type: 'string', description: 'remove: bucket to forget.' },
        domains: { type: 'string', description: 'Comma-separated carry list; empty = all.' },
        sourceWsUrl: { type: 'string', description: 'capture/bridge: read-from CDP ws.' },
        targetWsUrl: { type: 'string', description: 'inject/bridge: write-to CDP ws.' },
        label: { type: 'string', description: 'capture: provenance tag.' },
      },
      output: {
        schema: {
          type: 'object',
          // Field set depends on op; only the counts every op can promise are declared.
          additionalProperties: true,
          properties: { ...FAILURE_PROPS, ok: { type: 'boolean', required: true }, total: { type: 'number' }, removed: { type: 'number' }, captured: { type: 'number' }, injected: { type: 'number' }, skippedExpired: { type: 'number' } },
        },
        render: renderText,
      },
      timeoutMs: 30_000,
      execute: async (args: Record<string, unknown>) => runVaultOp(String(args.op ?? ''), args),
      presentCall: () => ({ card: 'generic', title: 'bcdp_vault', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )
  // cookie-proxy F2 的手动检查面（rc.19）：op=probe 重跑双端点，op=status 只读缓存。
  reg(
    defineTool({
      name: 'bcdp_proxy',
      description:
        'Inspect the proxy group: op=probe clears the cache and probes every candidate against the overseas (Google) and domestic (Baidu) endpoints, returning the matrix plus the pick for this mode; op=status reads the cached matrix without touching the network.',
      parameters: {
        op: { type: 'string', required: true, description: 'probe|status' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: true,
          properties: { ...FAILURE_PROPS, ok: { type: 'boolean', required: true }, active: { type: 'string' }, degraded: { type: 'boolean' } },
        },
        render: renderText,
      },
      timeoutMs: 30_000,
      execute: async (args: Record<string, unknown>) =>
        runProxyOp(String(args.op ?? ''), { group: cfg.proxyGroup ?? [], mode: cfg.proxyMode ?? 'auto', timeoutMs: cfg.proxyProbeTimeoutMs ?? 3000 }),
      presentCall: () => ({ card: 'generic', title: 'bcdp_proxy', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )
  // record-replay-cdp (task_3_3): the session recording / replay tool face.
  // Logic lives in src/record/record-tool.ts; this is only the definition.
  // Channel gate (cdpMode=local) is answered inside runRecordOp. Replay runs
  // through the registered action-tool executes (same gates/retry as live).
  reg(
    defineTool({
      name: 'bcdp_record',
      description:
        'Record and replay browser actions on the persistent CDP channel (cdpMode=local only; every other backend answers a structured backend-unsupported). op=start begins a recording (capture_network:true also records redacted request summaries — never headers, bodies or cookie values); op=stop writes a TraceV3 JSON file under the state dir and returns its path; op=status reports live counters; op=list/show inspect stored traces; op=replay re-runs a stored trace (id or path; stop_on_error default true) through the tool layer and reports each step.',
      parameters: {
        op: { type: 'string', required: true, description: 'start|stop|status|list|show|replay' },
        id: { type: 'string', description: 'show/replay: trace id.' },
        path: { type: 'string', description: 'replay: explicit trace.json path.' },
        capture_network: { type: 'boolean', description: 'start: also capture network request summaries (redacted URLs only). Default false.' },
        targetId: { type: 'string', description: 'start: tab whose network to capture (defaults to the last tab an action tool drove).' },
        stop_on_error: { type: 'boolean', description: 'replay: stop at the first failed step (default true).' },
      },
      output: {
        schema: {
          type: 'object',
          // Field set depends on op; the shared failure props + ok are declared.
          additionalProperties: true,
          properties: { ...FAILURE_PROPS, ok: { type: 'boolean', required: true } },
        },
        render: renderText,
      },
      timeoutMs: 120_000,
      execute: async (args: Record<string, unknown>, exec: ToolExec) =>
        runRecordOp(String(args.op ?? ''), args, {
          cdpMode: cfg.cdpMode,
          recorder: getRecorder(),
          execute: async (tool, toolArgs) => {
            const handle = lookupTool(tool)
            if (handle === undefined) return { ok: false, code: 'unknown-tool', error: `replay: no registered tool named ${tool}` }
            return handle.execute(toolArgs, exec as never)
          },
        }),
      presentCall: () => ({ card: 'generic', title: 'bcdp_record', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )
  reg(
    (() => {
      const def = defineTool({
        name: 'bcdp_script',
        description:
          'Run an `ego-browser nodejs` heredoc script in ONE invocation (page, browser, taskSpaces, site, fetch, cdp preloaded); returns {ok, stdout, stderr, result, durationMs, timedOut}. A task space is selected and a real non-blank tab activated first, so page.* works. verbatim:true skips the preamble. For one page expression use bcdp_js. On tabbit the body runs in the browser Playwright runtime: no taskSpaces/cdp()/fetch.*, verbatim refused. Scripts expose the vendored SDK (`taskSpaces`, `page.locator()`, global `cdp()`, `fetch.browser|server`) — NOT the official docs\' `taskSpace()` / `page.click()`.',
        parameters: {
          script: {
            type: 'string',
            required: true,
            description:
              'Full JS script body. You may end with console.log(JSON.stringify(payload)) — bare or prefixed with the sentinel — and it is returned as `result`. Without one, `output` still carries everything the script printed.',
          },
          timeoutMs: { type: 'integer', description: 'Per-run timeout in ms (default plugin grace).' },
          verbatim: {
            type: 'boolean',
            description:
              'Run the body verbatim with NO preamble (no task-space selection, no real-tab activation) — the retired bcdp_cli behaviour. Default false prepends the preamble so page.* works directly. In verbatim mode select the space yourself (`await taskSpaces.useOrCreate(name)`) before touching page.*.',
          },
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              ok: { type: 'boolean', required: true },
              stdout: { type: 'string', required: true },
              stderr: { type: 'string' },
              output: {
                type: 'string',
                description:
                  'Merged stdout+stderr text of the CLI run. The ego CLI writes script output to stderr on Windows, so read this when `stdout` looks empty.',
              },
              result: { type: 'json' },
              durationMs: { type: 'integer' },
              timedOut: { type: 'boolean' },
              error: { type: 'string' },
              // tabbit 通道标记：不声明就会被 additionalProperties:false 拒掉。
              backend: { type: 'string' },
              // 溢出读回只拿到一部分时的上报字段（同样必须声明）。
              resultTruncated: { type: 'boolean' },
              hint: { type: 'string' },
            },
          },
          render: renderText,
        },
        timeoutMs: TOOL_TIMEOUT_MS,
        execute: async (args: Record<string, unknown>, exec: ToolExec) => {
          cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? ''); markEgoToolCall(callingSessionId(exec), 'bcdp_script')
          pendingViewport = cfg
          // P0-4：`bcdp_script` 是宿主侧 defineTool（不走 defineEgoTool），所以
          // 必须在这里自己进一次 tabbit 分派闸——否则逃生舱在最需要它的通道上
          // 永远碰不到 tryTabbitExecute 的那个 case。与 defineEgoTool 同式：
          // tabbit 为激活链路时硬锁，绝不回落到 ego。
          {
            const effLink = resolveEffectiveLinkForConfig(cfg.links, cfg)
            const scriptRuntime = runtimeOfLink(effLink?.link)
            if (scriptRuntime?.exec) {
              const tabName = _tabbitLastTaskName || `dsh-${sessionSpaceToken(callingSessionId(exec) ?? '')}`
              const tabResult = await scriptRuntime.exec({ tool: 'bcdp_script', args, task: tabName })
              return tabResult ?? {
                ok: false,
                text: 'tabbit-cli is the active backend but bcdp_script dispatch failed unexpectedly. Not falling back to ego.',
              }
            }
          }
          // Honor the documented per-run timeout override (integer ms). Falls
          // back to the plugin's default grace when absent/invalid.
          const timeoutMs =
            typeof args.timeoutMs === 'number' && Number.isFinite(args.timeoutMs) && args.timeoutMs > 0
              ? args.timeoutMs
              : undefined
          const start = Date.now()
          // bcdp_script (when verbatim is false) is the "just give me a working page"
          // entry point, so it carries the same preamble every structured tool
          // does: pick the task space, then activate a real (non-blank) tab.
          // Without it a plain `page.evaluate(...)` body dies with
          // "Task space not selected" — which reads as a plugin failure.
          // A body that already selects its own space keeps it: useOrCreate is
          // idempotent by name, so the preamble is skipped when the script
          // mentions taskSpaces.useOrCreate itself.
          // verbatim:true reproduces the retired bcdp_cli: the body runs with NO
          // preamble, so the caller owns task-space selection.
          const verbatimMode = bool(args.verbatim, false)
          const preamble = (body: string): string => {
            if (verbatimMode) return body
            if (/taskSpaces\s*\.\s*useOrCreate\s*\(/.test(body)) return body
            return `${useSpace(cfg.activeSpace)}${ensureRealTab()}${body}`
          }
          const result = await runWithStaleSpaceRetry(
            ctx, cfg, exec, () => preamble(str(args.script, '')), timeoutMs,
          )
          const durationMs = Date.now() - start
          if (!result.ok)
            return {
              ok: false,
              stdout: result.stdout,
              stderr: result.stderr,
              output: attachSessionHint(mergeCliOutput(result)),
              durationMs,
              timedOut: false,
              error: attachSessionHint(result.error),
            }
          const parsed = parseSentinel(mergeCliOutput(result))
          return {
            ok: true,
            stdout: result.stdout,
            stderr: result.stderr,
            output: mergeCliOutput(result),
            result: parsed ?? null,
            durationMs,
            timedOut: false,
          }
        },
        presentCall: () => ({ card: 'generic', title: 'bcdp_script', kind: 'other', rawInput: null }),
      } as unknown as DefineToolOpts)
      return def
    })(),
  )

  // ── 阶段 10: JEV/Laya judge tools ────────────────────────────────────────
  //
  // Four HOST-SIDE tools (defineTool, not t()): the judge call is an HTTP
  // request from this Node process, not a script inside the ego runtime. The
  // browser-facing half still goes through the render worker, which is the only
  // holder of a CDP channel.

  /**
   * The judge settings, read live off the runtime config.
   *
   * Assembled field-by-field here rather than carried as one object on `cfg`,
   * because `EgoRuntimeConfig` must stay structurally assignable to
   * `ResolvedConfig` (see the interface note) and a nested object would break
   * that. Each field is a live getter, so a settings edit lands on the next call.
   */
  const judgeCfg = (): JudgeSettings => ({
    jevUrl: cfg.jevUrl,
    jevKey: cfg.jevKey,
    jevModel: cfg.jevModel,
    layaUrl: cfg.layaUrl,
    layaKey: cfg.layaKey,
    layaModel: cfg.layaModel,
    prefer: cfg.judgePrefer,
    chunkSize: cfg.jevChunkSize,
    maxImageBytes: cfg.jevMaxImageBytes,
    historyLimit: cfg.jevHistoryLimit,
    archiveImage: cfg.jevArchiveImage,
    evaluate: cfg.jevEvaluate,
    stepBudget: cfg.jevStepBudget,
    wallMs: cfg.jevWallMs,
  })

  /** Build the intent from tool args. Hints stay hints — never selectors. */
  const intentFrom = (args: Record<string, unknown>): IntentSpec => {
    const hints = str(args.hints, '')
    const criteria = str(args.successCriteria, '')
    const stops = str(args.stopConditions, '')
    return {
      goal: str(args.goal, ''),
      kind: (str(args.kind, 'other') || 'other') as IntentSpec['kind'],
      targetHints: hints === '' ? [] : hints.split('\n').map((line) => line.trim()).filter((line) => line !== ''),
      successCriteria: criteria === '' ? [] : criteria.split('\n').map((line) => line.trim()).filter((line) => line !== ''),
      stopConditions: stops === '' ? [] : stops.split('\n').map((line) => line.trim()).filter((line) => line !== ''),
      // Recorded so a misjudgement can be attributed later: an intent a USER
      // typed and one a rule inferred are not equally trustworthy.
      source: 'user',
    }
  }

  /** The judge runtime, rebuilt per call so a settings edit takes effect now. */
  const judgeRuntimeOf = () =>
    buildJudgeRuntime(judgeCfg(), {
      // The injected clock is the real one here; only tests inject otherwise.
      now: () => Date.now(),
    })

  /**
   * The effects, bound to this plugin's worker + the live attach cache.
   *
   * `wsUrl` comes from the attach cache, which is the same source the panel's
   * badge reads. When it is empty there is no live browser and EVERY jev tool
   * must say so rather than failing later with a confusing worker error.
   */
  const effectsOf = (judge: ReturnType<typeof judgeRuntimeOf>, onFrame?: (frame: Frame) => void) => {
    const { attach } = effectiveChannel(cfg)
    return makeJudgeEffects({
      subprocess: ctx.subprocess,
      workerPath: RENDER_WORKER_BIN,
      wsUrl: attach.wsUrl,
      targetId: attach.targetId,
      ...(attach.engine === undefined ? {} : { engine: attach.engine }),
      judge,
      maxImageBytes: cfg.jevMaxImageBytes,
      candidateLimit: cfg.jevChunkSize,
      now: () => Date.now(),
      sleep: (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms) }),
      ...(onFrame === undefined ? {} : { onFrame }),
    })
  }

  /** The browser must be attached before any frame exists. Shared by 3 tools. */
  const attachGate = (): string => {
    const { attach } = effectiveChannel(cfg)
    if (attach.wsUrl === '') {
      return (
        'no live browser: the activated link has no CDP endpoint yet. ' +
        // The attach pass is driven by mount / settings changes / death, not by
        // a tool call, so "run status first" was never the real requirement —
        // naming the automatic path keeps the model from burning a round trip
        // on a warm-up that already happened.
        'The plugin probes it automatically on mount and on settings changes; retry in a moment, ' +
        'or call bcdp_status with refresh:true to force a probe. ' +
        `(attach status=${attach.status}${attach.code === '' ? '' : `, code=${attach.code}`})`
      )
    }
    return ''
  }

  reg(
    defineTool({
      name: 'bcdp_jev_status',
      description:
        'Report the JEV/Laya judgement chain WITHOUT calling anything: which hops are configured, which will be skipped and why, thresholds, budgets, and the browser attach state. Run this first when judging fails.',
      parameters: {},
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ...FAILURE_PROPS, ok: { type: 'boolean', required: true }, text: { type: 'string', required: true } },
        },
        render: renderText,
      },
      timeoutMs: 10_000,
      execute: async (_args: Record<string, unknown>, exec: ToolExec) => {
        cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? ''); markEgoToolCall(callingSessionId(exec), 'bcdp_jev_status')
          pendingViewport = cfg
        const judge = judgeCfg()
        const runtime = judgeRuntimeOf()
        const { attach } = effectiveChannel(cfg)
        const lines: string[] = [
          'judgement chain (priority order):',
          ...describeJudge(runtime),
          '',
          `prefer (raw)      : ${judge.prefer}`,
          `prefer (parsed)   : ${runtime.order.join(' -> ')}`,
          `jev               : ${judge.jevUrl === '' ? '(not configured)' : judge.jevUrl} model=${judge.jevModel} key=${judge.jevKey === '' ? 'MISSING' : 'set'}`,
          `laya              : ${judge.layaUrl} model=${judge.layaModel} key=${judge.layaKey === '' ? 'MISSING' : 'set'}`,
          '',
          `chunk ceiling     : ${judge.chunkSize} candidates`,
          `image budget      : ${judge.maxImageBytes === 0 ? 'unbounded (measured default)' : `${judge.maxImageBytes} B`}`,
          `history depth     : ${judge.historyLimit}`,
          `archive image     : ${judge.archiveImage ? 'embedded' : 'metadata only'}`,
          `loop budgets      : steps=${judge.stepBudget} wall=${judge.wallMs}ms captures=${DEFAULT_BUDGETS.captures}`,
          '',
          `browser attach    : ${attach.wsUrl === '' ? `NOT ATTACHED (status=${attach.status}${attach.code === '' ? '' : `, code=${attach.code}`})` : `${attach.endpoint} (${attach.endpointSource ?? 'unknown'})`}`,
        ]
        if (judge.layaKey === '') {
          // Called out explicitly because it is the single most common reason
          // judging returns nothing: an absent key is a GUARANTEED 401, so the
          // hop is skipped instead of tried, and silence looks like a dead server.
          lines.push(
            '',
            'laya has no key, so that hop is SKIPPED — the chain is running on the offline rule hop alone.',
            'laya-api has no anonymous branch, so a keyless call is a guaranteed 401; skipping it is deliberate.',
            '',
            'To bring laya up locally:',
            '  1. start the sidecar (it serves 8000, and JevLoop\'s 7789 is a different tool):',
            '       ENGINE=laya LAYA_PRELOAD=true LAYA_DEVICE=cpu uvicorn laya_api.main:app',
            '     with ALLOW_DEV_LOGIN=true you can sign in without Google.',
            '  2. open http://localhost:8000, create an API key (it is shown once, format laya_...).',
            '  3. paste it into this panel\'s Laya key field and save.',
          )
        }
        return { ok: true, text: lines.join('\n') }
      },
      presentCall: () => ({ card: 'generic', title: 'bcdp_jev_status', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )

  reg(
    defineTool({
      name: 'bcdp_jev_ask',
      description:
        'Assemble the JEV/Laya judgement request for the current page + intent; return it (dryRun) or send it.',
      parameters: {
        goal: { type: 'string', required: true, description: 'What we are trying to accomplish.' },
        kind: { type: 'string', description: 'navigate | extract | fill | click | verify | other.' },
        hints: { type: 'string', description: 'Target hint per line; never a selector.' },
        successCriteria: { type: 'string', description: 'Success condition per line.' },
        stopConditions: { type: 'string', description: 'Stop condition per line.' },
        dryRun: { type: 'boolean', description: 'Assemble only, do not send (default true).' },
        includeImage: { type: 'boolean', description: 'Also return the base64 frame (default false).' },
        maxCandidates: { type: 'integer', description: 'Candidate ceiling for this call.' },
        round: { type: 'string', description: "'control' | 'chapter' | 'pick' (default control)." },
        chapter: { type: 'string', description: "Chapter key for a 'pick' round, e.g. form#1." },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ...FAILURE_PROPS, ok: { type: 'boolean', required: true }, text: { type: 'string', required: true } },
        },
        render: renderText,
      },
      timeoutMs: 60_000,
      execute: async (args: Record<string, unknown>, exec: ToolExec) => {
        cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? ''); markEgoToolCall(callingSessionId(exec), 'bcdp_jev_ask')
          pendingViewport = cfg
        const blocked = attachGate()
        if (blocked !== '') return { ok: false, text: blocked }
        const goal = str(args.goal, '')
        if (goal === '') return { ok: false, text: 'bcdp_jev_ask: goal is required' }

        const judge = judgeCfg()
        const runtime = judgeRuntimeOf()
        const effects = effectsOf(runtime)
        let frame: Frame
        try {
          frame = (await effects.capture()).frame
        } catch (error) {
          return { ok: false, text: `capture failed: ${error instanceof Error ? error.message : String(error)}` }
        }

        const maxCandidates = num(args.maxCandidates, judge.chunkSize)
        const asked = str(args.round, 'control')
        const roundKind = asked === 'chapter' || asked === 'pick' ? asked : 'control'
        const chapterKey = str(args.chapter, '')
        let round: ReturnType<typeof buildRound>
        try {
          round = buildRound({
            frame,
            intent: intentFrom(args),
            round: roundKind,
            ...(chapterKey === '' ? {} : { chapterKey }),
            config: {
              chunkSize: maxCandidates,
              maxImageBytes: judge.maxImageBytes,
              historyLimit: judge.historyLimit,
              archiveImageBudget: judge.archiveImage ? 1 : 0,
              model: judge.layaModel,
            },
          })
        } catch (error) {
          return { ok: false, text: `could not assemble the ${roundKind} round: ${error instanceof Error ? error.message : String(error)}` }
        }

        // Show the body for the hop that would actually take it, so a preview
        // cannot disagree with the request.
        const firstHttp = runtime.order.find((name) => name === 'jev' || name === 'laya')
        const assembland = firstHttp === undefined
          ? null
          : assembleSystemOneBody(
              { state: round.state, questions: round.questions, model: firstHttp === 'jev' ? judge.jevModel : judge.layaModel },
              { name: firstHttp, baseUrl: firstHttp === 'jev' ? judge.jevUrl : judge.layaUrl },
            )

        const chaptersInFrame = chaptersOf(frame.dom.nodes)
        const lines: string[] = [
          `round      : ${round.round}`,
          `frame      : ${frame.frameId}  ${frame.viewport.width}x${frame.viewport.height} @${frame.viewport.devicePixelRatio}x`,
          `page       : ${frame.target.url}`,
          `candidates : ${frame.dom.nodes.length}${frame.dom.truncated ? ' (TRUNCATED)' : ''}`,
          `chapters   : ${chaptersInFrame.length}  ${chaptersInFrame.map((c) => `${c.key}(${c.nodes.length})`).join(' ')}`,
          `image      : ${frame.image === null ? 'none' : `${frame.image.format} ${frame.image.bytes} B q=${frame.image.quality ?? '-'}${frame.image.overBudget ? ' OVER BUDGET' : ''}`}`,
          `chunk plan : total=${round.plan.chunkTotal} size=${round.plan.chunkSize} reason=${round.plan.reason}`,
          `questions  : ${Object.keys(round.questions).join(', ')}`,
        ]
        if (round.round === 'pick' && chapterKey === '') {
          lines.push(
            '',
            'note: this pick round was assembled WITHOUT a chapter filter, so it offers every candidate in the chunk.',
            'During a real run the loop asks the chapter question first and then restricts the pick to that section — ',
            'which is what keeps both questions inside a stricter threshold bucket.',
          )
        }
        if (round.issues.length > 0) {
          lines.push(`ISSUES     : ${round.issues.map((issue) => `${issue.code}(${issue.questionId})`).join(', ')}  <- must be fixed before sending`)
        }
        if (assembland !== null) {
          lines.push(`POST       : ${assembland.url}`)
          lines.push('', '── assembled request body (exactly the three allowed keys) ──', JSON.stringify(assembland.body, null, 2))
        } else {
          lines.push('', '(no HTTP hop configured — only the rule hop is available)')
        }

        if (bool(args.dryRun, true)) {
          lines.push('', 'dryRun: nothing was sent.')
          return { ok: true, text: lines.join('\n') }
        }

        const answer = await sendJudge(runtime, { questions: round.questions, state: round.state })
        lines.push(
          '',
          '── answer ──',
          `provider   : ${answer.provider}${answer.degraded ? ' (DEGRADED)' : ''} model=${answer.model} ${answer.latencyMs}ms`,
          `chain      : ${answer.chain.join(' -> ') || '(none)'}`,
          `trace      : ${answer.trace.join(' | ') || '(none)'}`,
          `answers    : ${JSON.stringify(answer.answers)}`,
        )
        if (answer.missing.length > 0) lines.push(`MISSING    : ${answer.missing.join(', ')}`)
        if (answer.dropped.length > 0) lines.push(`DROPPED    : ${answer.dropped.join(', ')}`)
        if (judge.archiveImage) lines.push('', `(archive image omitted from this report: ${frame.image?.dataBase64.length ?? 0} base64 chars)`)
        if (bool(args.includeImage, false) && frame.image !== null) {
          lines.push('', '── frame image (base64) ──', frame.image.dataBase64)
        }
        lines.push('', `── Laya archive bundle (${serializeLaya(round).length} chars) ──`, 'write it with bcdp_script if you need it on disk')
        return { ok: true, text: lines.join('\n') }
      },
      presentCall: () => ({ card: 'generic', title: 'bcdp_jev_ask', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )

  reg(
    defineTool({
      name: 'bcdp_jev_frame',
      description:
        'Capture one judgement FRAME from the current page: numbered interactive candidates plus a budgeted screenshot. Inspect this to see exactly what a judge would be shown.',
      parameters: {
        limit: { type: 'integer', description: 'Candidate ceiling (default: the configured chunk size).' },
        maxBytes: { type: 'integer', description: 'Screenshot byte budget; 0 = unbounded (default).' },
        showCandidates: { type: 'boolean', description: 'List every numbered candidate (default true).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ...FAILURE_PROPS, ok: { type: 'boolean', required: true }, text: { type: 'string', required: true } },
        },
        render: renderText,
      },
      timeoutMs: 60_000,
      execute: async (args: Record<string, unknown>, exec: ToolExec) => {
        cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? ''); markEgoToolCall(callingSessionId(exec), 'bcdp_jev_frame')
          pendingViewport = cfg
        const blocked = attachGate()
        if (blocked !== '') return { ok: false, text: blocked }
        const judge = judgeCfg()
        const effects = makeJudgeEffects({
          subprocess: ctx.subprocess,
          workerPath: RENDER_WORKER_BIN,
          wsUrl: defaultAttachCache.get().wsUrl,
          targetId: defaultAttachCache.get().targetId,
          engine: defaultAttachCache.get().engine,
          judge: judgeRuntimeOf(),
          maxImageBytes: num(args.maxBytes, judge.maxImageBytes),
          candidateLimit: num(args.limit, judge.chunkSize),
          now: () => Date.now(),
          sleep: async () => {},
        })
        let frame: Frame
        try {
          frame = (await effects.capture()).frame
        } catch (error) {
          return { ok: false, text: `capture failed: ${error instanceof Error ? error.message : String(error)}` }
        }
        const lines: string[] = [
          `frameId    : ${frame.frameId}`,
          `page       : ${frame.target.url}`,
          `target     : ${frame.target.targetId}`,
          `viewport   : ${frame.viewport.width}x${frame.viewport.height} @${frame.viewport.devicePixelRatio}x scroll(${frame.viewport.scrollX},${frame.viewport.scrollY})`,
          `image      : ${frame.image === null ? 'none' : `${frame.image.format} ${frame.image.bytes} B (${(frame.image.bytes / 1024).toFixed(1)} KiB) q=${frame.image.quality ?? '-'}`}`,
          `budget     : ${frame.image === null || frame.image.maxBytes === 0 ? 'unbounded' : frame.image.maxBytes + ' B'}${frame.image?.overBudget === true ? '  *** OVER BUDGET ***' : ''}`,
          `candidates : ${frame.dom.nodes.length} of ${frame.dom.total}${frame.dom.truncated ? ' (TRUNCATED)' : ''}`,
        ]
        if (defaultAttachCache.get().engine === 'lightpanda') {
          // Lightpanda backend —知情元数据: the PNG is a TEXT-level layout
          // render (no pixel engine), so visual fidelity differs from Chrome.
          lines.push(`engine     : lightpanda (rendering: text — screenshot fidelity differs from Chrome)`)
        }
        if (frame.image?.overBudget === true) {
          // Reported rather than hidden: a caller that set a budget must be able
          // to tell "I got what I asked for" from "I got the closest thing".
          lines.push('', 'The image exceeded the byte budget even at floor quality. Raise jevMaxImageBytes, or accept it and let the count drive chunking.')
        }
        if (bool(args.showCandidates, true)) {
          lines.push('', '── candidates (the judge answers with these numbers) ──')
          for (const node of frame.dom.nodes) {
            lines.push(`${node.n}. ${node.role} "${node.name}" [${node.container}]`)
          }
        }
        lines.push('', 'note: rects are NOT carried on this path (the AX tree has none) — the executor re-measures before any action.')
        return { ok: true, text: lines.join('\n') }
      },
      presentCall: () => ({ card: 'generic', title: 'bcdp_jev_frame', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )

  reg(
    defineTool({
      name: 'bcdp_jev_run',
      description:
        'Run the JEV loop for one goal; returns a step trace.',
      parameters: {
        goal: { type: 'string', required: true, description: 'The goal, in your own words.' },
        kind: { type: 'string', description: 'navigate | extract | fill | click | verify | other.' },
        hints: { type: 'string', description: 'Target hint per line (never a selector).' },
        successCriteria: { type: 'string', description: 'Success condition per line; required for done.' },
        stopConditions: { type: 'string', description: 'Stop condition per line.' },
        stepBudget: { type: 'integer', description: 'Max judgement rounds (default settings).' },
        wallMs: { type: 'integer', description: 'Wall-clock ceiling in ms (default settings).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ...FAILURE_PROPS, ok: { type: 'boolean', required: true }, text: { type: 'string', required: true } },
        },
        render: renderText,
      },
      timeoutMs: TOOL_TIMEOUT_MS,
      execute: async (args: Record<string, unknown>, exec: ToolExec) => {
        cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? ''); markEgoToolCall(callingSessionId(exec), 'bcdp_jev_run')
          pendingViewport = cfg
        const blocked = attachGate()
        if (blocked !== '') return { ok: false, text: blocked }
        const goal = str(args.goal, '')
        if (goal === '') return { ok: false, text: 'bcdp_jev_run: goal is required' }

        const judge = judgeCfg()
        const runtime = judgeRuntimeOf()
        const intent = intentFrom(args)
        const effects = effectsOf(runtime)
        const started = Date.now()
        const result = await runLoop({
          intent,
          effects,
          budgets: {
            ...DEFAULT_BUDGETS,
            steps: num(args.stepBudget, judge.stepBudget),
            wallMs: num(args.wallMs, judge.wallMs),
          },
          pipe: {
            chunkSize: judge.chunkSize,
            maxImageBytes: judge.maxImageBytes,
            historyLimit: judge.historyLimit,
            archiveImageBudget: judge.archiveImage ? 1 : 0,
            model: judge.jevModel,
          },
        })

        const lines: string[] = [
          `status     : ${result.status.toUpperCase()}${result.exhaustedKind === undefined ? '' : ` (${result.exhaustedKind})`}`,
          `reason     : ${result.reason}`,
          `steps      : ${result.steps.length}  elapsed=${Date.now() - started}ms  degraded=${result.degraded}`,
          `remaining  : steps=${result.remaining.steps} judge=${result.remaining.judge} captures=${result.remaining.captures} wall=${result.remaining.wallMs}ms`,
        ]
        if (effects.lastError() !== '') lines.push(`lastError  : ${effects.lastError()}`)
        if (intent.successCriteria.length === 0 && result.status === 'done') {
          lines.push('', 'WARNING: this run reported `done` with NO successCriteria, so the claim could only be checked against the goal text. Add criteria for a trustworthy verdict.')
        }
        lines.push('', '── steps ──')
        if (result.steps.length === 0) lines.push('(none)')
        for (const step of result.steps) {
          lines.push(
            `${String(step.index).padStart(3)}. ${step.control.padEnd(20)} n=${String(step.n).padStart(3)} ${step.action.padEnd(7)} ${step.ok ? 'ok  ' : 'FAIL'} ${step.provider}${step.degraded ? '*' : ' '} ${step.note}`,
          )
        }
        if (result.excluded.length > 0) {
          lines.push('', `ruled out: ${result.excluded.join(', ')}  (these are no longer OFFERED to the judge)`)
        }
        return { ok: true, text: lines.join('\n') }
      },
      presentCall: () => ({ card: 'generic', title: 'bcdp_jev_run', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )

  reg(
    defineTool({
      name: 'bcdp_jev_attempt',
      description:
        "Open a URL and let the decision model attempt one goal: each round it picks from the page's DOM candidates plus `end`, up to N actions. Returns a receipt; verify yourself via bcdp_cdp/bcdp_screenshot (a receipt is a report, not proof).",
      parameters: {
        url: { type: 'string', required: true, description: 'Absolute URL to open.' },
        goal: { type: 'string', required: true, description: 'The goal, in your own words.' },
        successCriteria: { type: 'string', description: 'Success condition per line; helps the model decide when to stop.' },
        maxActions: { type: 'integer', description: 'Action budget (default 5, max 20).' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ...FAILURE_PROPS, ok: { type: 'boolean', required: true }, text: { type: 'string', required: true } },
        },
        render: renderText,
      },
      timeoutMs: TOOL_TIMEOUT_MS,
      execute: async (args: Record<string, unknown>, exec: ToolExec) => {
        cfg.spaceTracker.setCurrentSession(callingSessionId(exec), resolveEffectiveLinkForConfig(cfg.links, cfg)?.link.id ?? ''); markEgoToolCall(callingSessionId(exec), 'bcdp_jev_attempt')
          pendingViewport = cfg
        const blocked = attachGate()
        if (blocked !== '') return { ok: false, text: blocked }
        const url = str(args.url, '')
        const goal = str(args.goal, '')
        if (url === '') return { ok: false, text: 'bcdp_jev_attempt: url is required' }
        if (goal === '') return { ok: false, text: 'bcdp_jev_attempt: goal is required' }
        const maxActions = Math.min(20, Math.max(1, num(args.maxActions, 5)))

        const runtime = judgeRuntimeOf()
        const effects = effectsOf(runtime)
        const criteria = str(args.successCriteria, '')
        const intent: IntentSpec = {
          goal,
          kind: 'click',
          targetHints: [],
          successCriteria: criteria === '' ? [] : criteria.split('\n').map((line) => line.trim()).filter((line) => line !== ''),
          stopConditions: [],
          source: 'user',
        }

        const started = Date.now()
        const nav = await effects.navigate(url)
        if (!nav.ok) return { ok: false, text: `bcdp_jev_attempt: navigation failed — ${nav.error ?? 'unknown error'}` }

        const result = await runAttempt({ intent, effects, maxActions })

        const lines: string[] = [
          `status     : ${result.status.toUpperCase()}  actions=${result.actions.length}/${maxActions}`,
          `reason     : ${result.reason}`,
          `page       : ${result.lastUrl || nav.url}`,
          `elapsed    : ${Date.now() - started}ms  candidates(last round)=${result.candidates}`,
          `verify via : bcdp_cdp / bcdp_screenshot on targetId=${effects.frames().at(-1)?.target.targetId ?? 'unknown'} — the receipt is a report, not a proof`,
        ]
        if (effects.lastError() !== '') lines.push(`lastError  : ${effects.lastError()}`)
        lines.push('', result.actions.length === 0 ? '── actions ──  (none)' : '── actions ──')
        for (const step of result.actions) {
          lines.push(
            `${String(step.index).padStart(3)}. n=${String(step.n).padStart(3)} ${step.ok ? 'ok  ' : 'FAIL'} top=${step.top.toFixed(2)} ${step.provider}${step.degraded ? '*' : ' '} ${step.label}${step.anchor === undefined ? '' : `  [${step.anchor}]`}`,
          )
        }
        if (result.status === 'ended') {
          lines.push('', 'The model ENDED BY ITSELF. Check the page state through CDP before treating the goal as achieved.')
        }
        if (result.status === 'exhausted') {
          lines.push('', 'The action budget ran out WITHOUT the model ending. Raise maxActions, or take over via CDP tools.')
        }
        return { ok: true, text: lines.join('\n') }
      },
      presentCall: () => ({ card: 'generic', title: 'bcdp_jev_attempt', kind: 'other', rawInput: null }),
    } as unknown as DefineToolOpts),
  )
}
