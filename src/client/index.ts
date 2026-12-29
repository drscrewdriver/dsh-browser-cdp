/** Injected by the DSH ModuleLoader factory wrapper (tsdown banner). */
declare function require(id: string): any

// DSH can be mounted under a reverse-proxy prefix (e.g. /app/dsh/).
// Root-absolute /api/bcdp/* would then hit the proxy root (upstream
// dsh-ego-browser #100 parallel); resolve every panel route against the
// deployment's <base href> instead. No <base> (desktop root deployment)
// keeps the behaviour byte-identical to before.
const bcdpRouteBase = (function () {
	try {
		const base = document.querySelector('base[href]')
		if (!base) return ''
		const url = new URL(base.getAttribute('href') || './', document.baseURI)
		const path = url.pathname.replace(/\/+$/, '')
		return path === '/' ? '' : path
	} catch (e) { return '' }
})()
const bcdpRoute = function (path: string) { return bcdpRouteBase + path }
const fetchBcdp = function (path: string, init?: RequestInit) { return fetch(bcdpRoute(path), init) }

import { addRow, applyProbe, buildCdpRow, buildCliRow, buildLpRow, buildMoliRow, buildObscuraRow, buildTabbitRow, hasCliLink, hasLpLink, hasMoliLink, hasObscuraLink, hasTabbitLink, isFull, isValidEndpoint, MAX_LINKS, moveRow, removeRow, updateRow } from './fam-links'
import { OBSCURA_COPY_EN, OBSCURA_COPY_ZH } from './obscura-locale'
import { MOLI_COPY_EN, MOLI_COPY_ZH } from './moli-locale'
import { fromRatio, normalizeStored, toRatio, type RatioPos, type Viewport } from './fab-pos'
import { commitField } from './fam-write'
import { PROXY_COPY, PROXY_GROUP_MAX, normalizeProxyEntry, proxyDict, proxyEntryErrorKey, proxyRowsOf, reorderProxyRows, sameProxyEntry } from './proxy-locale'
import { HEADLESS_COPY } from './headless-locale'
import { CAPTURE_COPY } from './capture-locale'
import { shouldShowGen1SettingsGear } from './gen1-gate'
import { GuidePanel, GuideRestartButton, guideSteps, isGuideSkipped } from './guide'
import { BROWSER_CDP_GUIDE_STEPS } from './guide-steps'
import { mountStarRow } from './star-row-copy'
import { createWatchLease, type WatchLeaseReply, type WatchWireKind } from './watch-lease'
import { createStalePill, stalePillView, liveMainKey, type StalePill, type StalePillCopy } from './live-view'
import { openFullscreenPreview } from './screenshot-preview'
import { SCREENSHOT_COPY_EN, SCREENSHOT_COPY_ZH } from './screenshot-locale'
import { OverlayControl } from './overlay-control'
import { OVERLAY_COPY_EN, OVERLAY_COPY_ZH } from './overlay-locale'

/**
 * Which CLIENT bundle is running, shown next to the panel title.
 *
 * The host serves `lib/client.js` at a stable URL, so an Electron renderer can keep
 * an older copy after an upgrade — and then a shipped CSS/JS fix looks like it
 * "was never done". One glance at this chip settles that question; the host also
 * exposes the same constant via /api/bcdp/stats so the panel can self-heal.
 */
import { CLIENT_BUILD } from './build'
// 侧栏元数据行（M1–M8）：词条在 locales.ts（字典文件，避开 locale 守卫的硬编码棘轮），
// 格式化与 spaces 合并器在 space-meta.ts（零中文纯函数，Tab 与浮窗共用）。
import { SPACE_META_EN, SPACE_META_ZH } from './locales'
// 连接目标分节的形态/激活词条（T6）：同样住字典文件，不进 index.ts 的硬编码基线。
import { LINK_FORM_EN, LINK_FORM_ZH } from './link-form-locale'
import { FIT_EN, FIT_ZH } from './fit-locale'
import { fitClick, MIN_FIT_WIDTH, type FitApplied } from './fit'
import { activationChoices, formsOfRow, patchFor, readActivation, withReservation, withRow } from './link-form-view'
import { createSpacesCoalescer, formatPageCount, formatSpaceMeta, joinMeta, truncateLastActive } from './space-meta'
import { handoffBarModel, handoffButtonHint } from './handoff-bar'
import { PHASE_CLASS, createPhaseTracker, sessionPhase } from './session-phase'

		// #region CDP browser bridge client: realtime watch-bubble
		//
		// A floating "watch" bubble (bottom-right) plus an expandable overlay
		// panel that shows what the agent's browser is doing in real time:
		// one thumbnail per live page target (URL + title), polled from the
		// host route /api/bcdp/spaces (which the host proxies to the ego-cast
		// worker attached to the agent's own Chrome via CDP screencast).
		//
		// Design constraints (kept deliberately minimal / read-only):
		//  - NO layout takeover: it is an overlay, not a grid-sidebar, so it
		//    never reshapes the conversation area or fights other panels.
		//  - READ-ONLY: only displays what the agent browser is already doing;
		//    there is no pause/resume/navigate control here (that stays out of
		//    scope to avoid racing the running agent).
		//  - Self-cleaning: everything is registered through ctx.effect so
		//    unmount / hot-reload restores the DOM and stops the poller.
		//
		// == 内部结构（维护前先看 docs/ARCH.md）==
		//   PANEL_CSS + ICON_*        : 样式与图标（顶部常量区）
		//   apply()                   : 入口，挂载面板/浮球/事件
		//   makeZoomImage / browserXY : 主视图缩放 + 坐标逆映射
		//   makeDraggable / snapPanelToFab : 球/窗口各自拖动 + 打点吸附
		//   renderSpaces / applyFrame / openStream : 轮询 + SSE 实时帧
		//   maybeShowLoginGuide / maybeShowCaptchaGuide : 登录/人机验证提醒条
		// 注意：本前端是单文件（受 DSH 注入机制限制），不要在页面上拆文件；
		//   数据源 = 轮询 /api/bcdp/spaces + SSE /api/bcdp/stream(实时帧)。
		// #endregion

		// ── Watch panel / sidebar tab dependencies ────────────────────────
		// Required up-front so the sidebar tab (React) can share the client
		// store snapshot. The ModuleLoader factory's `require` resolves these
		// from the profile's node_modules (declared as peerDependencies).
		//
		// [0.1.2-alpha.1 migration] `@deepseek-ai/dsh-client-runtime` was renamed
		// to `@deepseek-ai/dsh-client-store` (packages/client/store); the browser
		// module graph now resolves the store as a static module under the plain
		// package id (no `/client` subpath). createSnapshotStore kept its shape.
		const React = require('react')
		// 0.1.0/0.1.1 宿主模块表没有 @deepseek-ai/dsh-client-store——静态 require
		// 会让整个 client 模块加载即砖。改为懒加载:有包用宿主的,没包用本地
		// 极简快照仓(subscribe/getSnapshot/update 三件套,watch 面板够用)。
		let runtimeClient: any = null
		let createSnapshotStore: any = null
		function ensureSnapshotStoreCreator(): any {
			if (createSnapshotStore !== null) return createSnapshotStore
			try {
				runtimeClient = require('@deepseek-ai/dsh-client-store')
				createSnapshotStore = runtimeClient.createSnapshotStore
			} catch (e) {
				createSnapshotStore = function (initial: any) {
					let value = initial
					let listeners: any[] = []
					return {
						subscribe: function (fn: any) { listeners.push(fn); return function () { listeners = listeners.filter(function (l: any) { return l !== fn }) } },
						getSnapshot: function () { return value },
						update: function (fn: any) { value = fn(value); for (let i = 0; i < listeners.length; i++) listeners[i]() },
					}
				}
			}
			return createSnapshotStore
		}
		// bindSnapshotSelector inlined from dsh-client-ui-renderer (shell-only
		// glue; business plugins depend on runtime + ui-slots only). Uses
		// React 18's built-in useSyncExternalStore with per-snapshot selector
		// memoization via useRef.
		const useSyncExternalStore = React.useSyncExternalStore
		const useRef = React.useRef
		function bindSnapshotSelector(source: any) {
			const subscribe = function (fn: any) { return source.subscribe(fn) }
			const getSnapshot = function () { return source.getSnapshot() }
			return function useSelector(sel: any, eq: any) {
				const snapshot = useSyncExternalStore(subscribe, getSnapshot)
				const prevSnapshotRef = useRef()
				const prevSelectedRef = useRef()
				if (prevSnapshotRef.current !== snapshot) {
					prevSnapshotRef.current = snapshot
					prevSelectedRef.current = sel(snapshot)
				}
				return prevSelectedRef.current
			}
		}

		// 'betterSidebar' must NOT be declared here: hosts without
		// dsh-better-sidebar have no such service, and the module loader keeps
		// any row that statically injects it pending forever — which blocks the
		// whole web boot (issue #29, reproduced on DSH 0.1.2-rc.1 without the
		// sidebar installed). Probe it defensively in apply() instead.
		// sessions + conversation：点选投递（deliverPickToConversation）与 composer
// 包装卡（mountComposerDecoration）裸访问 ctx.sessions / ctx.get('conversation')。
// 两者都是宿主 web UI 的核心服务（必然已加载），声明后 strict resolver 才放行
// ——否则抛 cannot get property "sessions" without inject（issue #29 同类）。
const inject = ['slots', 'locale', 'connection', 'sessions', 'conversation']

		// ── Watch panel locale ────────────────────────────────────────────
		const _egoLocale = (function () {
			try { const lang = navigator.language || ''; return lang.startsWith('zh') ? 'zh' : 'en' } catch { return 'en' }
		})()
		const watchEn = {
			title: 'Agent Browser',
			titleLive: 'Agent Browser · Live',
			liveView: 'Live view',
			pinned: 'Pinned',
			realtime: 'Live',
			noScreenshot: '(no screenshot — about:blank or browser not rendering)',
			engineUnsupportedBanner: '(live view unsupported on this engine — Lightpanda renders text; use bcdp_snapshot / bcdp_screenshot instead)',
			engineUnsupportedPick: 'picking is unsupported on this engine (no Overlay / no live view) — use bcdp_snapshot to locate elements',
			streamMseUnsupported: "This browser can't play this H.264 stream (MSE unsupported)",
			streamDisconnected: 'Video stream disconnected',
			streamConnectFailed: 'Video stream connect failed',
			noActivePages: 'No active browser pages',
			noActiveHint: 'Pages will appear here as the agent browses with bcdp_*',
			openExternal: 'Open real page',
		raiseWindow: 'Pop out window',
		raiseWindowHint: 'Raise the agent browser as a real window (a headless instance is replaced by a visible one on the same profile)',
			pickMode: 'Pick element',
			pickModeHint: 'Click an element in the live page to quote it into the conversation',
			picking: 'Picking… click an element in the page',
			picked: 'Element captured',
			pickFailed: 'Pick failed',
			pickQuoted: '✓ Quoted to composer',
			pickBarQuote: 'Quote to chat Ctrl+J',
			pickDeliverFailed: 'Delivery failed',
			...OVERLAY_COPY_EN,
			noUrl: 'No URL to open',
			closeTab: 'Close tab',
			closeFailed: 'Close failed: ',
			newTab: '(new tab)',
			history: 'Browsing history',
			historyHide: 'Hide history',
			historyShow: 'Show history',
			noHistory: 'No browsing history',
			current: 'current',
			atQuote: 'Quote whole page as an anchor report (@)',
			atQuoted: '✓ Page anchor report quoted',
			atQuoteFailed: 'Anchor report failed',
			refresh: 'Refresh',
			backToLive: '← Back to live',
			dragHint: 'Drag to move panel',
			loginTitle: 'If the page asks you to sign in, log in in the {where} on your desktop.',
			loginBtn: 'Logged in, save',
			loginSaving: 'Saving…',
			loginSaved: 'Saved {n} sessions',
			loginNotConnected: 'Browser not connected',
			loginFailed: 'Save failed',
			loginDismiss: 'Dismiss',
			captchaTitle: '⚠️ CAPTCHA detected',
			captchaHint: 'Complete the verification manually in the {where}; the agent will continue after that.',
			whereCdp: '“{label}” browser window',
			whereEgo: 'ego browser window',
			whereTabbit: 'Tabbit browser window',
			whereLocal: 'managed Chrome window',
			whereGeneric: 'the ego-LITE browser window (plain Chrome, no space button — NOT your ego app)',
			loginHeadless: 'The active target is Lightpanda (headless) — there is no window to sign in or verify in. Switch to a headed target (CDP endpoint / local Chrome / ego CLI / Tabbit).',
			loginSelfPersist: 'This browser keeps the login in its own profile — nothing to save here.',
			captchaDismiss: 'Dismiss',
			hintReset: 'Reset · scroll to pan · Ctrl+scroll to zoom · double-click to reset',
			liveImgHint: 'Wheel zooms · hold-drag pans · zoom all the way out or double-click to reset',
			hintPan: 'Ctrl+scroll to zoom · Ctrl+drag to pan · double-click to reset',
			hintScroll: 'Ctrl+drag to pan · scroll to pan',
			hintNotCaptured: 'Not captured · operation not delivered · click again to recover',
			failed: 'failed',
			stale: '⚠ Not captured',
			captured: 'Captured',
			fabTitle: 'Agent Browser live view',
			settingsTitle: 'Show settings',
			settingsHide: 'Hide settings',
			famTitle: 'CDP Browser',
			famIsolate: 'Space isolation',
			famIsolateDesc: 'Off = persistent profile (logins survive restarts); on = isolated sandbox',
			famIdle: 'Auto-stop idle browser (minutes, 0 = off)',
			famIdleDesc: 'Stops the backing browser after N minutes without a bcdp_* call; relaunches on demand',
			linksTitle: 'Connection targets (order = priority)',
			linksEmpty: 'No targets yet — add the first one with the form below',
			linksEnabled: 'Enabled',
			linksActive: 'active',
			badgeLpHeadless: 'LP·headless',
			linksAddCdp: 'Add CDP endpoint',
			linksAddCli: 'Add local ego CLI',
			linksAddLp: 'Add Lightpanda (managed)',
			linksAddLpExists: 'The Lightpanda link already exists — local-only, one per machine',
			// obscura 通道的文案单独成文件（src/client/obscura-locale.ts）：locale 棘轮
			// 只统计 index.ts 里的硬编码 CJK，新中文直接写在这里会顶破基线。
			...OBSCURA_COPY_EN,
			...MOLI_COPY_EN,
			linksAddTabbit: 'Add Tabbit CLI',
			linksAddTabbitExists: 'The Tabbit link already exists — local-only, one per machine',
			linksTabbitPathHint: 'Empty = auto-detect (%LOCALAPPDATA%\\Tabbit\\LocalAgent\\bin)',
			linksLpPathHint: 'Empty = auto (PATH → ~/.local/bin; Windows runs it inside WSL2)',
			linksLpHeadlessHint: 'Headless quick-trial engine — no manual fallback (login/captcha). Early in the order = quick trials use it; after the headed kinds (CDP / local Chrome / ego CLI) = backstop first.',
			linksLpRemoteWarn: 'Activating a Lightpanda link under cdpMode=remote fails with mode-kind-mismatch',
			linksAddCliExists: 'The local ego CLI link already exists — local-only, one per machine',
			linksEndpoint: 'Endpoint',
			linksEndpointHint: 'http(s)://host:port or ws(s)://…',
			linksEndpointInvalid: 'Invalid endpoint — not saved',
			linksCliPath: 'ego CLI path',
			linksCliPathHint: 'Empty = auto-detect (PATH → app bundle → bundled runtime)',
			linksLabel: 'Label',
			linksRemove: 'Remove',
			linksMoveUp: 'Move up',
			linksMoveDown: 'Move down',
			linksProbe: 'Probe',
			linksProbing: 'Probing…',
			linksProbeOk: 'reachable',
			linksProbeFail: 'unreachable',
			linksLimitReached: 'The sequence is capped at {n} entries',
			linksWriteFailed: 'Save failed — the settings layer rejected this write',
			linksCliRemoteWarn: 'Activating an ego CLI link under cdpMode=remote fails with mode-kind-mismatch',
			linksCliSdk: 'Use bundled harness',
			linksDisabledHint: 'Disabled — enable it before activating',
			linksActivate: 'activate',
			linksLocalRow: 'Local Chrome (managed)',
			linksLocalEnableHint: 'Checked = auto mode may fall back to the managed local browser when the activated target is unreachable',
			pickCardTitle: 'Browser picks',
			pickCardElements: '{n} element(s) picked',
			pickCardRemove: 'Remove these picks',
			pickCardSnapshotTag: '(capture-time snapshot)',
			pickCardRecapture: 'Recapture',
			pickCardRecaptureHint: 'Re-read this tab and overwrite the quoted report (same @ token)',
			pickCardLive: 'live',
			trackAllOn: '全模式 · 全部 tab',
			trackAllOff: '仅激活 tab',
			trackAllHintOn: '全模式：space 内每个 tab 都单独报图，外框标出当前激活的那个。点一下回到仅激活。',
			trackAllHintOff: '仅激活：只报激活 tab 的图。点一下切到全模式（track every tab）。',
			pageRefresh: 'Reload page',
			pageRefreshHint: 'Reload the agent page itself (Page.reload)',
			openUrl: 'Open URL',
			openUrlHint: 'Navigate the agent page to a URL',
			openUrlPrompt: 'URL to open in the agent browser',
			sizeSyncOff: '🔒 Size lock',
			sizeSyncOn: '🔓 Size sync',
			sizeSyncHint: 'Unlocked: dragging this panel resizes the REAL ego-LITE browser window (plain Chrome, no space button). Click again to lock.',
			sizePresets: 'Presets',
			sizePresetsHint: 'Resize the ego-LITE browser window to a fixed aspect ratio',
			maximizeWindow: 'Maximize',
			maximizeHint: 'Maximize the real ego-LITE browser window',
			resizeHint: 'Drag to resize the real agent browser window',
			sizeApiOutdated: 'Size API not ready — restart DSH to load the new host build',
			actionFailed: 'Action failed',
		}
		const watchZh = {
			title: 'CDP 浏览器',
			titleLive: 'CDP 浏览器 · 实时',
			liveView: '只读观察窗',
			pinned: '已固定查看',
			realtime: '正在实时浏览',
			noScreenshot: '（暂无截图 — about:blank 或浏览器未渲染）',
			engineUnsupportedBanner: '（当前引擎不支持实时画面 — Lightpanda 为文本渲染，可用 bcdp_snapshot / bcdp_screenshot 查看）',
			engineUnsupportedPick: '当前引擎不支持面板点选（无 Overlay/无实时画面）— 请用 bcdp_snapshot 定位元素',
			streamMseUnsupported: '当前浏览器不支持此 H.264 流',
			streamDisconnected: '视频流已断开',
			streamConnectFailed: '视频流连接失败',
			noActivePages: '暂无活跃浏览器页',
			noActiveHint: '当 agent 开始用 bcdp_* 操作网页时，这里会实时显示',
			openExternal: '⧉ 打开真实页',
		raiseWindow: '弹出窗口',
		raiseWindowHint: '把 agent 浏览器弹出为真实窗口（无头实例会被同 Profile 的有头实例替换，标签页保留）',
			pickMode: '选择元素',
			pickModeHint: '在实时页面里点选一个元素，引用到对话',
			picking: '点选中…请点击页面里的元素',
			picked: '已捕获元素',
			pickFailed: '点选失败',
			pickQuoted: '✓ 已引用到输入框',
			pickBarQuote: '引用到对话 Ctrl+J',
			pickDeliverFailed: '投递失败',
			...OVERLAY_COPY_ZH,
			noUrl: '无可打开的地址',
			closeTab: '关闭标签',
			closeFailed: '关闭失败：',
			newTab: '(新标签页)',
			history: '历史浏览轨迹',
			historyHide: '收起历史轨迹',
			historyShow: '历史浏览轨迹',
			noHistory: '暂无浏览记录',
			current: '当前',
			atQuote: '将整页引用为锚点报告（@）',
			atQuoted: '✓ 整页锚点报告已引用',
			atQuoteFailed: '锚点报告失败',
			refresh: '刷新',
			backToLive: '← 返回实时',
			dragHint: '拖动移动面板',
			loginTitle: '需要账号登录时，请到桌面上那个 {where} 完成登录。',
			loginBtn: '已登录，保存',
			loginSaving: '保存中…',
			loginSaved: '已保存 {n} 条会话',
			loginNotConnected: '未连接浏览器',
			loginFailed: '保存失败',
			loginDismiss: '关闭提示',
			captchaTitle: '⚠️ 检测到人机验证',
			captchaHint: '请在桌面那个 {where} 手动完成验证，agent 会继续。',
			whereCdp: '「{label}」浏览器窗口',
			whereEgo: 'ego 浏览器窗口',
			whereTabbit: 'Tabbit 浏览器窗口',
			whereLocal: '本机 Chrome 窗口（受管启动）',
			whereGeneric: 'agent 浏览器窗口',
			loginHeadless: '当前激活的是 Lightpanda（无头引擎），没有可登录/验证的窗口；请切换到有头目标（CDP 端点 / 本机 Chrome / ego CLI / Tabbit）。',
			loginSelfPersist: '登录态保存在该浏览器自己的 profile 里，无需手动落盘。',
			captchaDismiss: '关闭提示',
			hintReset: '已复位 · 滚轮滚动页面 · Ctrl+滚轮缩放 · 双击复位',
			liveImgHint: '滚轮缩放 · 按住拖动平移 · 缩小到最小或双击复位',
			hintPan: 'Ctrl+滚轮缩放 · Ctrl+拖动平移 · 双击复位',
			hintScroll: 'Ctrl+拖动平移 · 滚轮滚动页面',
			hintNotCaptured: '画面未接管 · 本次操作未送达 · 再点一次即可恢复',
			failed: '失败',
			stale: '⚠ 未接管',
			captured: '已接管',
			fabTitle: 'CDP 浏览器实时视图',
			settingsTitle: '展开设置',
			settingsHide: '收起设置',
			famTitle: 'CDP 浏览器',
			famIsolate: '空间隔离',
			famIsolateDesc: '关 = 持久化配置（重启保留登录态）；开 = 每次隔离沙箱',
			famIdle: '空闲自动停止（分钟，0 = 不停）',
			famIdleDesc: '超过 N 分钟没有 bcdp_* 调用即停止后台浏览器，下次调用按需重启',
			linksTitle: '连接目标（顺序即优先级）',
			linksEmpty: '暂无目标——用下方表单添加第一个连接目标',
			linksEnabled: '启用',
			linksActive: '已激活',
			badgeLpHeadless: 'LP·无头',
			linksAddCdp: '添加 CDP 端点',
			linksAddCli: '添加本机 ego CLI',
			linksAddLp: '添加 Lightpanda（受管）',
			linksAddLpExists: 'Lightpanda 连接已存在——仅限本机，一台机器只允许一条',
			...OBSCURA_COPY_ZH,
			...MOLI_COPY_ZH,
			linksAddTabbit: '添加 Tabbit CLI',
			linksAddTabbitExists: 'Tabbit 连接已存在——仅限本机，一台机器只允许一条',
			linksTabbitPathHint: '留空 = 自动检测 (%LOCALAPPDATA%\\Tabbit\\LocalAgent\\bin)',
			linksLpPathHint: '留空 = 自动检测（PATH → ~/.local/bin；Windows 经 WSL2）',
			linksLpHeadlessHint: '无头快速试验引擎：无法人工兜底（登录/验证码）。排前面 = 快速场景优先用它；排在有头类型（CDP/本机 Chrome/ego CLI）后 = 兜底优先。',
			linksLpRemoteWarn: 'cdpMode=remote 时激活 Lightpanda 行会报 mode-kind-mismatch',
			linksAddCliExists: '本机 ego CLI 连接已存在——仅限本机，一台机器只允许一条',
			linksEndpoint: '端点',
			linksEndpointHint: 'http(s)://主机:端口 或 ws(s)://…',
			linksEndpointInvalid: '端点无效，未保存',
			linksCliPath: 'ego CLI 路径',
			linksCliPathHint: '留空 = 自动检测（PATH → 应用包 → 内置运行时）',
			linksLabel: '标签',
			linksRemove: '删除',
			linksMoveUp: '上移',
			linksMoveDown: '下移',
			linksProbe: '探测',
			linksProbing: '探测中…',
			linksProbeOk: '可达',
			linksProbeFail: '不可达',
			linksLimitReached: '连接序列最多 {n} 条',
			linksWriteFailed: '保存失败——设置层拒绝了这次写入',
			linksCliRemoteWarn: 'cdpMode=remote 时激活 ego CLI 会报 mode-kind-mismatch',
			linksCliSdk: '使用内置 harness',
			linksDisabledHint: '已停用——先勾选启用才能激活',
			linksActivate: '激活',
			linksLocalRow: '本机 Chrome（受管启动）',
			linksLocalEnableHint: '勾选 = 允许 auto 模式在激活目标不可达时回落本机启动',
			pickCardTitle: '浏览器点选内容',
			pickCardElements: '已选 {n} 个元素',
			pickCardRemove: '移除这段点选',
			pickCardSnapshotTag: '（点击时快照）',
			pickCardRecapture: '重抓快照',
			pickCardRecaptureHint: '重新读取这个 tab 并覆盖引用的报告（@ token 不变）',
			pickCardLive: '实时',
			trackAllOn: '全模式 · 全部 tab',
			trackAllOff: '仅激活 tab',
			trackAllHintOn: '全模式：space 内每个 tab 都单独出图，外框标出当前激活的那个；再点一下回到仅激活。',
			trackAllHintOff: '仅激活：只出激活 tab 的图；点一下切到全模式（所有 tab 都跟踪）。',
			pageRefresh: '刷新页面',
			pageRefreshHint: '重新加载 agent 当前页面（Page.reload）',
			openUrl: '打开网址',
			openUrlHint: '让 agent 页面跳转到指定网址',
			openUrlPrompt: '要在 agent 浏览器里打开的网址',
			sizeSyncOff: '🔒 锁定尺寸',
			sizeSyncOn: '🔓 尺寸同步',
			sizeSyncHint: '解锁后拖动面板会直接改变 agent 浏览器真实窗口大小；再点一下锁定。',
			sizePresets: '尺寸预设',
			sizePresetsHint: '按固定比例设置 agent 浏览器窗口',
			maximizeWindow: '最大化',
			maximizeHint: '最大化真实 agent 浏览器窗口',
			resizeHint: '拖动调整 agent 浏览器窗口大小',
			sizeApiOutdated: '尺寸接口未就绪：请重启 DSH 以加载最新 host 构建',
			actionFailed: '操作失败',
		}
		const watchDict: Record<string, any> = { en: watchEn, zh: watchZh }
		// 元数据行词条并入两个字典：`wt()` 仍然是唯一取词路径（含 {n} 替换），
		// 只是词条本体留在 locales.ts，以便 locale 守卫把它们当作译文而不是硬编码。
		Object.assign(watchEn, SPACE_META_EN)
		Object.assign(watchZh, SPACE_META_ZH)
		Object.assign(watchEn, LINK_FORM_EN)
		Object.assign(watchZh, LINK_FORM_ZH)
		Object.assign(watchEn, FIT_EN)
		Object.assign(watchZh, FIT_ZH)
		Object.assign(watchEn, SCREENSHOT_COPY_EN)
		Object.assign(watchZh, SCREENSHOT_COPY_ZH)
		/**
		 * 动作药丸取词：host 送来的 {zh,en} 对，按当前界面语言挑一个。
		 * 不塞进 watchEn/watchZh 是因为这些词**由 host 侧单一真源产生**
		 * （`TOOL_ACTION_LABELS`），客户端只做选择，不做第二份表。
		 */
		function pickActionLabel(label: any): string {
			if (!label || typeof label !== 'object') return ''
			return _egoLocale === 'zh' ? (label.zh || label.en || '') : (label.en || label.zh || '')
		}
		function wt(key: any, params: any = undefined) {
			const dict: any = watchDict[_egoLocale] || watchEn
			let text = dict[key] || (watchEn as any)[key] || key
			if (params) { for (const k in params) { text = text.replace(new RegExp('{' + k + '}', 'g'), String(params[k])) } }
			return text
		}

		// ── backend-aware guidance copy ────────────────────────────────────────
		// The login / captcha strips must name the window the user is actually
		// looking at. `/api/bcdp/spaces` carries `link: { kind, label, engine }`
		// for the ACTIVE connection target, so one copy template covers a raw CDP
		// endpoint, the ego browser, Tabbit, and the managed local Chrome.
		function linkWhere(link: any): string {
			const kind = (link && link.kind) || ''
			const label = (link && link.label) || ''
			if (kind === 'lightpanda') return ''
			if (kind === 'ego-cli') return wt('whereEgo')
			if (kind === 'tabbit-cli') return wt('whereTabbit')
			if (kind === 'localhost' || kind === 'local') return wt('whereLocal')
			if (label) return wt('whereCdp', { label: label })
			return wt('whereGeneric')
		}
		function linkLoginLine(link: any): string {
			if ((link && link.kind) === 'lightpanda') return wt('loginHeadless')
			return wt('loginTitle', { where: linkWhere(link) })
		}
		function linkCaptchaLine(link: any): string {
			if ((link && link.kind) === 'lightpanda') return wt('loginHeadless')
			return wt('captchaHint', { where: linkWhere(link) })
		}
		// Only a CDP endpoint / managed local Chrome has a worker that can flush
		// cookies down to disk. ego CLI and Tabbit own their profiles; Lightpanda
		// has no profile UI — showing "save login" for them is a dead end.
		function linkFlushable(link: any): boolean {
			const kind = (link && link.kind) || ''
			return kind !== 'ego-cli' && kind !== 'tabbit-cli' && kind !== 'lightpanda'
		}

		const SPACES_ROUTE = bcdpRoute('/api/bcdp/spaces')
		const TRACKING_ROUTE = bcdpRoute('/api/bcdp/tracking')
		const SWITCH_TAB_ROUTE = bcdpRoute('/api/bcdp/switch-tab')
		// 接管/交还：面板上唯一的写操作入口。租约在 host 侧，客户端只是按它把按钮画出来。
		const HANDOFF_ROUTE = bcdpRoute('/api/bcdp/handoff')
		const EGO_CLOSE_ROUTE = bcdpRoute('/api/bcdp/close')
		const WATCH_START_ROUTE = bcdpRoute('/api/bcdp/watch/start')
		const WATCH_SWITCH_ROUTE = bcdpRoute('/api/bcdp/watch/switch')
		const WATCH_STOP_ROUTE = bcdpRoute('/api/bcdp/watch/stop')
		const WATCH_STATUS_ROUTE = bcdpRoute('/api/bcdp/watch/status')
		const VIDEO_ROUTE = bcdpRoute('/api/bcdp/video')
		// ego-cli degraded frame source (no CDP screencast): one viewport PNG served at
		// this route, refreshed by re-fetching /spaces on a timer. Synthetic target id
		// of the single fallback space.
		const CLI_FRAME_ROUTE = bcdpRoute('/api/bcdp/cli-frame')
		const CLI_FRAME_TARGET_ID = '__cli_frame__'

		function postJson(path: any, body: any) {
			return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then(function (res) { return res.json().catch(function () { return {} }) })
		}

		const SCREENSHOT_ROUTE = bcdpRoute('/api/bcdp/screenshot')

		/** Ask the host for a high-resolution screenshot of one tab. '' on failure or unsupported channel. */
		function captureHighResScreenshot(targetId: string): Promise<string> {
			if (typeof targetId !== 'string' || targetId === '') return Promise.resolve('')
			return postJson(SCREENSHOT_ROUTE, { targetId: targetId }).then(function (res: any) {
				if (res && res.ok === true && typeof res.dataUrl === 'string' && res.dataUrl !== '') return res.dataUrl as string
				return ''
			}).catch(function () { return '' })
		}

		/** Take a screenshot and open the fullscreen preview; falls back to a cached live frame on CLI channels. */
		function previewScreenshot(targetId: string, title: string, fallback?: () => string, onFail?: () => void): void {
			const tid = typeof targetId === 'string' ? targetId : ''
			void captureHighResScreenshot(tid).then(function (dataUrl: string) {
				if (dataUrl !== '') { openFullscreenPreview(dataUrl, title, wt); return }
				const cached = fallback ? fallback() : ''
				if (typeof cached === 'string' && cached !== '') { openFullscreenPreview(cached, title, wt); return }
				if (onFail) onFail()
			})
		}

		/** Make one tab the browser's active target (panel click = "show me that tab"). */
		function switchTabRemote(targetId: any): Promise<any> {
			if (targetId === undefined || targetId === null || targetId === '') return Promise.resolve(null)
			return postJson(SWITCH_TAB_ROUTE, { targetId: String(targetId) }).catch(function (): any { return null })
		}
		/** 全模式 switch: GET returns the current value, POST flips it. */
		function setTrackAllRemote(all: boolean): Promise<any> {
			return postJson(TRACKING_ROUTE, { all: all }).catch(function (): any { return null })
		}

		function createKeyboardProxy(send: any) {
			const input = document.createElement('textarea')
			input.className = 'dsh-ego-keyboard-proxy'
			input.tabIndex = -1
			input.setAttribute('autocomplete', 'off')
			input.setAttribute('autocapitalize', 'off')
			input.setAttribute('spellcheck', 'false')
			input.style.cssText = 'position:fixed;z-index:2147483647;width:1px;height:1px;opacity:.01;pointer-events:none;resize:none;padding:0;border:0;left:0;top:0;'
			document.body.appendChild(input)
			let composing = false
			let armed = false
			let activeTargetId: any = null
			const pressed = new Map()
			let lastCompositionText = '', lastCompositionAt = 0, lastPasteText = '', lastPasteAt = 0
			let blurCount = 0, lastBlurAt = 0
			const modifiers = function (e: any) { return (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0) }
			const keyId = function (e: any) { return e.code || e.key }
			const keyPayload = function (e: any) { return { key: e.key, code: e.code || '', modifiers: modifiers(e), autoRepeat: !!e.repeat, windowsVirtualKeyCode: Number(e.keyCode || e.which || 0) } }
			const isDshInput = function (target: any) {
				if (!target || target === input) return false
				const tag = target.tagName
				if (tag === 'INPUT' || tag === 'TEXTAREA') return true
				if (target.isContentEditable) return true
				return false
			}
			const releaseAllKeys = function () {
				for (const record of pressed.values()) send(record.targetId, 'keyUp', Object.assign({}, record.payload, { autoRepeat: false }))
				pressed.clear()
			}
			input.addEventListener('compositionstart', function (e) { composing = true; e.stopPropagation() })
			input.addEventListener('compositionend', function (e) {
				composing = false; e.stopPropagation()
				if (e.data && activeTargetId) { lastCompositionText = e.data; lastCompositionAt = Date.now(); send(activeTargetId, 'insertText', { text: e.data }) }
				window.setTimeout(function () { input.value = '' }, 0)
			})
			input.addEventListener('beforeinput', function (e) {
				e.stopPropagation()
				if (composing || /Composition/i.test(e.inputType || '')) return
				if (e.data && e.data === lastCompositionText && Date.now() - lastCompositionAt < 100) { e.preventDefault(); return }
				if (e.data && e.data === lastPasteText && Date.now() - lastPasteAt < 100) { e.preventDefault(); return }
				if (e.data && activeTargetId) { e.preventDefault(); send(activeTargetId, 'insertText', { text: e.data }); input.value = '' }
			})
			input.addEventListener('paste', function (e) {
				const text = e.clipboardData && e.clipboardData.getData('text/plain')
				if (!text) return
				e.preventDefault(); e.stopPropagation(); lastPasteText = text; lastPasteAt = Date.now(); if (activeTargetId) send(activeTargetId, 'insertText', { text: text }); input.value = ''
			})
			input.addEventListener('keydown', function (e) {
				e.stopPropagation()
				if (composing || e.key === 'Process' || e.key === 'Dead') return
				if (e.getModifierState && e.getModifierState('AltGraph') && e.key.length === 1) return
				const isShortcut = e.ctrlKey || e.metaKey || e.altKey
				const isControl = e.key.length > 1
				if (!isShortcut && !isControl) return
				if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'v') return
				if (!activeTargetId) return
				e.preventDefault(); const payload = keyPayload(e); pressed.set(keyId(e), { targetId: activeTargetId, payload: payload }); send(activeTargetId, 'keyDown', payload)
			})
			input.addEventListener('keyup', function (e) {
				e.stopPropagation()
				const id = keyId(e)
				const record = pressed.get(id)
				if (!record) return
				e.preventDefault(); pressed.delete(id); send(record.targetId, 'keyUp', keyPayload(e))
			})
			input.addEventListener('blur', function () {
				if (!armed || !activeTargetId) return
				const now = Date.now()
				if (now - lastBlurAt < 1000) { blurCount++; if (blurCount > 3) return }
				else blurCount = 0
				lastBlurAt = now
				window.setTimeout(function () { if (armed && activeTargetId) { try { input.focus({ preventScroll: true }) } catch (err) { input.focus() } } }, 0)
			})
			const onDocKeyDown = function (e: any) {
				if (!armed || !activeTargetId) return
				if (e.target === input) return
				if (composing || e.key === 'Process' || e.key === 'Dead') return
				if (e.getModifierState && e.getModifierState('AltGraph') && e.key.length === 1) return
				if (isDshInput(e.target) && document.activeElement === e.target) return
				const isShortcut = e.ctrlKey || e.metaKey || e.altKey
				const isControl = e.key.length > 1
				if (!isShortcut && !isControl) {
					e.preventDefault(); e.stopPropagation()
					send(activeTargetId, 'insertText', { text: e.key })
					return
				}
				if ((e.ctrlKey || e.metaKey) && String(e.key).toLowerCase() === 'v') return
				e.preventDefault(); e.stopPropagation()
				const payload = keyPayload(e); pressed.set(keyId(e), { targetId: activeTargetId, payload: payload }); send(activeTargetId, 'keyDown', payload)
			}
			const onDocKeyUp = function (e: any) {
				if (!armed || !activeTargetId) return
				if (e.target === input) return
				const id = keyId(e)
				const record = pressed.get(id)
				if (!record) return
				e.preventDefault(); e.stopPropagation(); pressed.delete(id); send(record.targetId, 'keyUp', keyPayload(e))
			}
			const onDocPointerDown = function (e: any) {
				if (armed && isDshInput(e.target) && e.target !== input) {
					armed = false; releaseAllKeys()
				}
			}
			document.addEventListener('keydown', onDocKeyDown, true)
			document.addEventListener('keyup', onDocKeyUp, true)
			document.addEventListener('pointerdown', onDocPointerDown, true)
			return {
				focusAt: function (e: any, targetId: any) {
					if (activeTargetId && targetId !== activeTargetId) releaseAllKeys()
					activeTargetId = targetId
					armed = true
					blurCount = 0
					input.style.left = Math.max(0, e.clientX) + 'px'; input.style.top = Math.max(0, e.clientY) + 'px'
					try { input.focus({ preventScroll: true }) } catch (err) { input.focus() }
				},
				dispose: function () {
					armed = false
					document.removeEventListener('keydown', onDocKeyDown, true)
					document.removeEventListener('keyup', onDocKeyUp, true)
					document.removeEventListener('pointerdown', onDocPointerDown, true)
					releaseAllKeys(); input.remove()
				},
			}
		}

		function createMsePlayer(video: any, generation: any, mime: any, onFailure: any) {
			if (!window.MediaSource || !window.MediaSource.isTypeSupported(mime)) { onFailure(wt('streamMseUnsupported')); return function () {} }
			const mediaSource = new MediaSource()
			const objectUrl = URL.createObjectURL(mediaSource)
			const abort = new AbortController()
			let sourceBuffer: any = null, queue: any[] = [], queuedBytes = 0, disposed = false, reader: any = null, reading = false
			const MAX_QUEUED_VIDEO_BYTES = 4 * 1024 * 1024
			video.src = objectUrl; video.muted = true; video.autoplay = true; video.playsInline = true
			function appendNext() {
				if (disposed || !sourceBuffer || sourceBuffer.updating || queue.length === 0) return
				const chunk = queue.shift(); queuedBytes -= chunk.byteLength
				try { sourceBuffer.appendBuffer(chunk) } catch (error) { onFailure(error.message) }
			}
			function pump() {
				if (disposed || reading || !reader || queuedBytes >= MAX_QUEUED_VIDEO_BYTES) return
				reading = true
				reader.read().then(function (part: any) {
					reading = false
					if (disposed) return
					if (part.done) { onFailure(wt('streamDisconnected')); return }
					queue.push(part.value); queuedBytes += part.value.byteLength; appendNext(); pump()
				}).catch(function (error: any) { reading = false; if (!disposed && error.name !== 'AbortError') onFailure(error.message) })
			}
			mediaSource.addEventListener('sourceopen', function () {
				if (disposed) return
				try { sourceBuffer = mediaSource.addSourceBuffer(mime) } catch (error) { onFailure(error.message); return }
				sourceBuffer.mode = 'segments'
				sourceBuffer.addEventListener('updateend', function () {
					if (video.buffered.length) {
						const end = video.buffered.end(video.buffered.length - 1)
						if (end - video.currentTime > .8) video.currentTime = Math.max(0, end - .15)
						if (!sourceBuffer.updating && video.buffered.start(0) < end - 3) try { sourceBuffer.remove(video.buffered.start(0), end - 2) } catch (e) {}
					}
					appendNext(); pump()
				})
				fetch(VIDEO_ROUTE + '?generation=' + encodeURIComponent(generation), { signal: abort.signal }).then(function (res) {
					if (!res.ok || !res.body) throw new Error(wt('streamConnectFailed') + ' (' + res.status + ')')
					reader = res.body.getReader(); pump()
				}).catch(function (error) { if (!disposed && error.name !== 'AbortError') onFailure(error.message) })
			})
			return function () {
				disposed = true; abort.abort(); queue = []; queuedBytes = 0
				try { video.pause(); video.removeAttribute('src'); video.load() } catch (e) {}
				try { URL.revokeObjectURL(objectUrl) } catch (e) {}
			}
		}
		const OPEN_KEY = 'dsh.ego.watch.open'
		// THE STATUS DOT IS A PHASE, NOT A LIVENESS GUESS (task_41/42). See ./session-phase.ts for the
		// machine; this is only the place it is applied to the panel. Two consequences worth naming:
		//   * no wall clock is read here any more. The old `ACTIVE_WINDOW_MS = 3000` window made the dot
		//     say "busy" for 3 s after the agent stopped and "idle" during a 4 s tool call.
		//   * a phase change writes the class list ONCE (task_42): the tracker reports `changed`, and
		//     this helper returns without touching the DOM when the phase is unchanged.
		const phaseTracker = createPhaseTracker()
		let lastLeaseOwner = 'none'
		const paintStatusPhase = (el: any, facts: any) => {
			const step = phaseTracker.observe(facts)
			if (!step.changed || !el) return step
			for (const cls of Object.values(PHASE_CLASS)) el.classList.remove(cls)
			el.classList.add(PHASE_CLASS[step.phase as keyof typeof PHASE_CLASS])
			return step
		}

		const PANEL_CSS = `
/* ---- deep Apple / macOS dark-glass chrome ---- */
:root { --ego-ios-gap: 6px; }

#dsh-ego-fab {
  position: fixed; left: 0; top: 0; z-index: 9999;
  width: 48px; height: 48px; border-radius: 50%;
  border: 1px solid rgba(255,255,255,.14);
  background: rgba(30,30,32,.72);
  -webkit-backdrop-filter: blur(22px) saturate(180%);
  backdrop-filter: blur(22px) saturate(180%);
  color: #f5f5f7; cursor: grab;
  touch-action: none; user-select: none; -webkit-user-select: none;
  box-shadow: 0 10px 30px rgba(0,0,0,.45);
  display: flex; align-items: center; justify-content: center;
}
#dsh-ego-fab.dsh-ego-dragging { cursor: grabbing; opacity:.85; }
#dsh-ego-fab:hover { transform: scale(1.09); }
#dsh-ego-fab[hidden] { display: none; }
#dsh-ego-fab .dsh-ego-dot {
  position: absolute; top: 1px; right: 1px; width: 11px; height: 11px;
  border-radius: 50%; background: #86868b;
  border: 2px solid rgba(30,30,32,.9);
}
#dsh-ego-fab svg { width: 22px; height: 22px; }
/* FAB status dot: steady green while the agent is driving the browser
   (busy), breathing green when idle (browser open, no recent action). */
#dsh-ego-fab.dsh-ego-live:not(.dsh-ego-busy) .dsh-ego-dot {
  background: #30d158; box-shadow: 0 0 8px #30d158aa;
  animation: dsh-ego-breathe 2.4s ease-in-out infinite;
}
#dsh-ego-fab.dsh-ego-busy .dsh-ego-dot {
  background: #30d158; box-shadow: 0 0 9px #30d158cc; animation: none;
}
@keyframes dsh-ego-breathe {
  0%, 100% { box-shadow: 0 0 2px #30d15822; opacity: .5; }
  50%      { box-shadow: 0 0 11px #30d158ee; opacity: 1; }
}

#dsh-ego-panel {
  position: fixed; left: 0; top: 0; z-index: 9998;
  width: 408px; max-height: 78vh;
  /* User-resizable: three grips (right / bottom / corner) resize the real
     panel and persist the chosen box; 408px stays the default column. */
  min-width: 340px; min-height: 240px;
  display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid rgba(255,255,255,.12);
  border-radius: 16px;
  background: rgba(28,28,30,.74);
  -webkit-backdrop-filter: blur(26px) saturate(180%);
  backdrop-filter: blur(26px) saturate(180%);
  color: #f5f5f7;
  box-shadow: 0 14px 44px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.08);
  /* Pop-out animation: the panel springs up-left out of the ball's spot.
     transform-origin sits near its bottom-right (closest to the FAB). */
  opacity: 0; pointer-events: none;
  transform-origin: 82% 100%;
  transform: translateY(12px) scale(.88);
  transition: opacity .26s cubic-bezier(.16,.8,.3,1.05),
              transform .26s cubic-bezier(.16,.8,.3,1.15),
              visibility .26s;
  will-change: transform, opacity;
}
#dsh-ego-panel.dsh-ego-panel-open { opacity: 1; pointer-events: auto; transform: none; }
#dsh-ego-panel[hidden] { display: none; }
/* [hidden] must beat the chrome's own flex display. The preset row and the
   live action pill both carry the attribute plus a display:inline-flex, so
   without this rule the attribute is inert: the row renders forever and the
   pill's 4s hide timer does nothing (upstream #37). */
#dsh-ego-panel [hidden] { display: none !important; }
#dsh-ego-panel.open-drawer { width: 640px; }
/* Resize grips. They sit on the inside edge so overflow:hidden keeps the
   rounded silhouette; the corner also draws a small diagonal affordance. */
#dsh-ego-panel .dsh-ego-panel-resize { position:absolute; z-index:20; background:transparent; touch-action:none; }
.dsh-ego-panel-resize-right { top:8px; bottom:20px; right:0; width:5px; cursor:col-resize; }
.dsh-ego-panel-resize-bottom { left:8px; right:20px; bottom:0; height:6px; cursor:row-resize; }
.dsh-ego-panel-resize-corner { right:0; bottom:0; width:20px; height:20px; cursor:nwse-resize; }
.dsh-ego-panel-resize-corner::after { content:""; position:absolute; right:4px; bottom:4px;
  width:8px; height:8px; border-right:2px solid rgba(255,255,255,.45);
  border-bottom:2px solid rgba(255,255,255,.45); border-bottom-right-radius:2px; }
#dsh-ego-panel .dsh-ego-panel-resize:hover { background: rgba(217,119,87,.22); }
#dsh-ego-panel .dsh-ego-panel-resize-corner:hover { background: transparent; }
#dsh-ego-panel .dsh-ego-panel-resize-corner:hover::after { border-color: rgba(255,190,160,.95); }

/* FAB press / open feedback */
#dsh-ego-fab:active { transform: scale(.95); }
#dsh-ego-fab.dsh-ego-on { transform: scale(1.12); box-shadow: 0 0 0 6px rgba(10,132,255,.22), 0 10px 30px rgba(0,0,0,.5); }
#dsh-ego-fab.dsh-ego-on:hover { transform: scale(1.18); }

/* Drag handles for the panel: its header doubles as a title-bar grip. */
#dsh-ego-head { cursor: grab; }
#dsh-ego-head.dsh-ego-grabbing { cursor: grabbing; }
#dsh-ego-head .dsh-ego-grip {
  flex: none; width: 22px; height: 22px; border-radius: 6px;
  display: inline-flex; align-items: center; justify-content: center;
  color:#86868b; opacity:.8;
}
#dsh-ego-head .dsh-ego-grip svg { width: 13px; height: 13px; }

#dsh-ego-head { display:flex; align-items:center; gap:4px; padding:10px 14px;
  border-bottom:1px solid rgba(255,255,255,.08); }
#dsh-ego-title { flex:1; font-size:13px; font-weight:600; letter-spacing:.2px;
  white-space:nowrap; overflow:hidden; text-overflow:ellipsis; display:flex; align-items:center; gap:6px; }
#dsh-ego-title svg { width:16px; height:16px; color:#0a84ff; flex-shrink:0; }
#dsh-ego-iconbtn {
  background: transparent; border:none; color: #aeaeb2; cursor: pointer;
  width: 28px; height: 28px; border-radius: 8px; padding: 0;
  display:flex; align-items:center; justify-content:center;
  transition: background .15s ease, color .15s ease;
}
#dsh-ego-iconbtn svg { width: 15px; height: 15px; }
#dsh-ego-iconbtn:hover { background: rgba(255,255,255,.12); color: #f5f5f7; }
#dsh-ego-iconbtn.off { opacity:.5; }
#dsh-ego-iconbtn.spinning svg { animation: dsh-ego-spin .7s linear infinite; }
@keyframes dsh-ego-spin { to { transform: rotate(360deg); } }

#dsh-ego-body { flex:1; overflow-y:auto; padding:12px 14px; min-height:60px; }
.dsh-ego-empty { padding:20px 12px; text-align:center; color:#86868b; font-size:12.5px; line-height:1.7; }
.dsh-ego-off { padding:6px 14px 10px; text-align:center; font-size:11px; color:#6e6e73; }
.dsh-ego-off svg { width:11px; height:11px; vertical-align:-1px; color:#6e6e73; }

/* ---- login guide strip (top of the panel body) ---- */
#dsh-ego-login { display:none; align-items:center; gap:8px; margin:0 14px 9px; padding:7px 10px;
  border-radius:9px; border:1px solid rgba(255,214,10,.28); background: rgba(255,214,10,.09);
  /* Narrow panel: let the action row fall to its own line instead of squeezing
     the sentence into a one-character column. */
  flex-wrap: wrap; row-gap:6px; container-type: inline-size; }
#dsh-ego-login.show { display:flex; }
#dsh-ego-login .dsh-ego-login-txt { flex:2 1 12em; min-width:0; font-size:11px; line-height:1.45; color:#f5f5f7;
  overflow-wrap: anywhere; }
#dsh-ego-login .dsh-ego-login-txt b { color:#ffd60a; }
#dsh-ego-login .dsh-ego-login-btn { flex:none; background:#0a84ff; color:#fff; border:none; border-radius:8px;
  font-size:11px; padding:4px 10px; cursor:pointer; white-space:nowrap; transition: background .15s ease; }
#dsh-ego-login .dsh-ego-login-btn:hover { background:#338cff; }
#dsh-ego-login .dsh-ego-login-btn.saving { opacity:.55; pointer-events:none; }
#dsh-ego-login .dsh-ego-login-note { flex:1 1 10em; min-width:0; max-width:100%; font-size:10.5px; color:#6e6e73;
  white-space:normal; overflow-wrap:anywhere; }
/* dismiss (×) on guide strips so the user can close them and reclaim the space */
.dsh-ego-dismiss { flex:none; width:18px; height:18px; line-height:1; border-radius:50%; border:none;
  background: rgba(255,255,255,.12); color:inherit; font-size:13px; cursor:pointer; opacity:.75;
  display:inline-flex; align-items:center; justify-content:center; padding:0; transition: background .15s,opacity .15s; }
.dsh-ego-dismiss:hover { background: rgba(255,69,58,.35); opacity:1; }
#dsh-ego-login .dsh-ego-dismiss { color:#ffd60a; }
#dsh-ego-captcha .dsh-ego-dismiss { color:#ffd8d5; }

/* ---- human-verification (CAPTCHA) reminder strip ---- */
#dsh-ego-captcha { display:none; align-items:center; gap:8px; margin:0 14px 9px; padding:8px 11px;
  border-radius:9px; border:1px solid rgba(255,69,58,.4); background: rgba(255,69,58,.13); color:#ffe1de;
  flex-wrap: wrap; row-gap:6px; container-type: inline-size; }
@container (max-width: 260px) {
  /* The kind pill is pure decoration — it is the only thing that steps aside.
     Text never truncates or hides: both lines shrink proportionally and wrap. */
  #dsh-ego-captcha .dsh-ego-captcha-kind { display:none; }
}
#dsh-ego-captcha.show { display:flex; }
#dsh-ego-captcha .dsh-ego-captcha-txt { flex:2 1 12em; min-width:0; font-size:11.5px; line-height:1.5;
  overflow-wrap: anywhere; }
#dsh-ego-captcha .dsh-ego-captcha-txt b { color:#ff6961; }
#dsh-ego-captcha .dsh-ego-captcha-kind { flex:none; font-size:10px; padding:2px 8px; border-radius:999px;
  background: rgba(255,255,255,.12); color:#ffd8d5; text-transform:uppercase; letter-spacing:.4px; }

/* ---- handoff strip (floating panel): who is driving this page ---- */
#dsh-ego-handoff { display:none; align-items:center; gap:8px; margin:0 14px 9px; padding:8px 11px;
  border-radius:9px; border:1px solid rgba(77,107,254,.32); background: rgba(77,107,254,.1); color:#dde3ff;
  flex-wrap: wrap; row-gap:6px; }
#dsh-ego-handoff.show { display:flex; }
#dsh-ego-handoff.live { border-color: rgba(255,159,10,.45); background: rgba(255,159,10,.14); color:#ffe8c8; }
#dsh-ego-handoff .dsh-ego-handoff-txt { flex:2 1 12em; min-width:0; font-size:11.5px; line-height:1.5;
  overflow-wrap: anywhere; }
#dsh-ego-handoff.live .dsh-ego-handoff-txt b { color:#ff9f0a; }
#dsh-ego-handoff .dsh-ego-handoff-btn { flex:none; border:none; border-radius:8px; cursor:pointer;
  font-size:10.5px; padding:5px 10px; white-space:nowrap; transition: background .15s ease;
  background: rgba(255,255,255,.14); color:inherit; }
#dsh-ego-handoff .dsh-ego-handoff-btn:hover { background: rgba(255,255,255,.24); }
#dsh-ego-handoff .dsh-ego-handoff-btn.primary { background:#0a84ff; color:#fff; }
#dsh-ego-handoff .dsh-ego-handoff-btn.primary:hover { background:#338cff; }

/* ---- support strip (floating panel): the desktop side was asked for help ----
   A support call happens on a NATIVE window, so nothing in this viewer changes while the machine is
   being driven. Without this line the panel looks idle during exactly the moments it is not. */
#dsh-ego-support { display:none; align-items:center; gap:8px; margin:0 14px 9px; padding:7px 11px;
  border-radius:9px; border:1px solid rgba(140,150,170,.34); background: rgba(140,150,170,.12); color:#dfe3ee;
  flex-wrap: wrap; row-gap:6px; }
#dsh-ego-support.show { display:flex; }
#dsh-ego-support.refused { border-color: rgba(255,110,110,.42); background: rgba(255,110,110,.12); color:#ffdcdc; }
#dsh-ego-support .dsh-ego-support-txt { flex:1 1 12em; min-width:0; font-size:11px; line-height:1.5;
  overflow-wrap: anywhere; }

/* ---- tab bar: frosted pills ---- */
/* Wrap instead of scrolling: with 4+ tabs a horizontal scrollbar hid the tabs
   the user was looking for, and the scrollbar itself ate a row of space. */
#dsh-ego-tabs { display:flex; flex-wrap:wrap; align-content:flex-start; gap:6px; padding:9px 12px;
  border-bottom:1px solid rgba(255,255,255,.08); overflow-x:hidden; overflow-y:auto; max-height:92px;
  flex-shrink:0; scrollbar-width:thin; }
#dsh-ego-tabs:empty { display:none; }
.dsh-ego-tab {
  display:inline-flex; align-items:center; gap:6px; max-width:100%; min-width:0; white-space:nowrap;
  padding:5px 12px; border-radius: 999px; cursor:pointer; font-size:11.5px; flex:0 1 auto;
  border:1px solid rgba(255,255,255,.1);
  background: rgba(72,72,74,.45); color:#aeaeb2;
  transition: background .15s ease, color .15s ease, border-color .15s ease;
}
.dsh-ego-tab > .dsh-ego-tabtxt { overflow:hidden; text-overflow:ellipsis; max-width:150px; }
/* Which browser window a pill belongs to. Two Tabbit windows with the same pages
   used to read as duplicated tabs; a W1/W2 badge explains them instead of hiding. */
.dsh-ego-tab .dsh-ego-tabwin { flex-shrink:0; font-size:9.5px; line-height:14px; padding:0 3px;
  border-radius:4px; border:1px solid currentColor; opacity:.55; letter-spacing:.2px; }
/* M4 — this tab is sitting on a human-verification screen. One glyph is all the
   room there is; the sentence lives in the title attribute. */
.dsh-ego-tab .dsh-ego-tabwarn { flex-shrink:0; color:#ffcc00; font-size:11px; line-height:14px; }
/* M8 — how many pages are open (tail of the strip). */
.dsh-ego-tabcount { flex-shrink:0; align-self:center; font-size:10px; opacity:.55; padding-left:2px; }
/* Transient failure text inside the strip (close refused, capture failed). */
.dsh-ego-taberr { flex-shrink:0; font-size:10.5px; line-height:16px; padding:0 6px; border-radius:999px;
  color:#ff453a; border:1px solid rgba(255,69,58,.45); background: rgba(255,69,58,.12); }
.dsh-ego-tab:hover { color:#f5f5f7; background: rgba(72,72,74,.65); }
.dsh-ego-tab.active {
  background: #0a84ff; color:#fff; border-color: transparent;
  box-shadow: 0 2px 10px rgba(10,132,255,.35);
}
.dsh-ego-tab .dsh-ego-tabdot { width:7px; height:7px; border-radius:50%; background:#86868b; flex-shrink:0; }
.dsh-ego-tab.active .dsh-ego-tabdot { background:#fff; }
.dsh-ego-tab .dsh-ego-tabclose { flex-shrink:0; width:14px; height:14px; line-height:13px; text-align:center;
  border-radius:50%; font-size:12px; color:#86868b; margin-left:2px; }
.dsh-ego-tab .dsh-ego-tabclose:hover { background:rgba(255,255,255,.2); color:#ff453a; }
.dsh-ego-tab.active .dsh-ego-tabclose { color:rgba(255,255,255,.85); }
.dsh-ego-tab.active .dsh-ego-tabclose:hover { color:#ff453a; background:rgba(255,255,255,.25); }

/* ---- main live view ---- */
.dsh-ego-liveview { display:flex; flex-direction:column; gap:9px; min-height:60px;
  overflow:hidden; /* clips the zoomed image so it doesn't bleed outside */ }
.dsh-ego-livebadge { font-size:11px; color:#86868b; letter-spacing:.3px;
  display:flex; align-items:center; gap:6px; flex-wrap:wrap; row-gap:5px;
  min-width:0; }
/* Stale-frame honesty pill: shown only while the capture pipeline is stalled,
   so a frozen picture never reads as live. Amber, not red — the session is
   still usable, the observation feed is just behind. */
.dsh-ego-stalepill { display:flex; align-items:center; gap:8px; font-size:11px;
  color:#f5c451; background:rgba(217,119,6,.14); border:1px solid rgba(217,119,6,.42);
  border-radius:7px; padding:3px 8px; letter-spacing:.2px; }
.dsh-ego-stalepill .dsh-ego-stalelabel { white-space:nowrap; }
.dsh-ego-state-dot { display:inline-block; width:8px; height:8px; border-radius:50%;
  background:#30d158; box-shadow:0 0 6px #30d15888; flex-shrink:0;
  animation: dsh-ego-breathe 2.4s ease-in-out infinite; }
.dsh-ego-state-dot.busy { background:#30d158; box-shadow:0 0 7px #30d158bb; animation:none; }
.dsh-ego-state-dot.pin { background:#0a84ff; box-shadow:0 0 6px #0a84ff88; animation:none; }
.dsh-ego-back {
  background: rgba(255,255,255,.12); color:#f5f5f7;
  border:1px solid rgba(255,255,255,.12); border-radius:7px;
  cursor:pointer; font-size:11px; padding:3px 9px;
  display:inline-flex; align-items:center; gap:4px;
  flex:none; white-space:nowrap; max-width:100%;
  transition: background .15s ease;
}
.dsh-ego-back:hover { background: rgba(255,255,255,.2); }
.dsh-ego-back.dsh-ego-pick-on { background: rgba(56,189,248,.3); color: #7dd3fc; }
.dsh-ego-back.on { background: rgba(217,119,87,.45); border-color: rgba(217,119,87,.7); }
.dsh-ego-presets {
  display:inline-flex; flex-wrap:wrap; gap:3px; padding:3px; border-radius:7px;
  max-width:100%;
  background: rgba(255,255,255,.1); border:1px solid rgba(255,255,255,.12);
}
.dsh-ego-preset-item {
  background:transparent; border:none; color:#f5f5f7; cursor:pointer;
  font-size:11px; padding:2px 7px; border-radius:5px;
}
.dsh-ego-preset-item:hover { background: rgba(255,255,255,.2); }
/* live/active indication: the picture that belongs to the browser's ACTIVE tab
   gets a green frame (全模式 makes this the only way to tell them apart). */
.dsh-ego-liveview.is-live img, .dsh-ego-liveview.is-live video {
  box-shadow: 0 0 0 2px #30d158, 0 0 14px rgba(48,209,88,.3);
}
.dsh-ego-tab.is-live .dsh-ego-tabdot { background:#30d158; box-shadow:0 0 6px #30d15888; }
.dsh-ego-liveimg {
  width:100%; border-radius:11px; display:block;
  height:100%; max-width:100%; max-height:100%; object-fit:contain;
  border:1px solid rgba(255,255,255,.14);
  background:#000; /* letterbox behind landscape jpeg */
  box-shadow: 0 4px 16px rgba(0,0,0,.35);
  user-select:none; -webkit-user-select:none; touch-action:none;
  will-change:transform; cursor:grab;
}
.dsh-ego-zoomhint { font-size:10.5px; color:#6e6e73; letter-spacing:.2px; margin-top:-3px; }
.dsh-ego-livetitle { font-size:13px; font-weight:600; }
.dsh-ego-liveurl { font-size:11.5px; color:#86868b; word-break:break-all; }
.dsh-ego-liveurl.dsh-ego-hint { color:#75c2ff; font-style:italic; font-weight:500; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; text-shadow:0 0 6px rgba(117,194,255,.4); }
.dsh-ego-hint { animation: dsh-ego-hint-in .2s ease; }
@keyframes dsh-ego-hint-in { from { opacity:.3 } to { opacity:1 } }

/* ---- history drawer ---- */
#dsh-ego-history { display:none; flex-direction:column; width:224px; flex-shrink:0;
  border-left:1px solid rgba(255,255,255,.08); background: rgba(0,0,0,.18); }
#dsh-ego-history.open { display:flex; }
#dsh-ego-historyhead { padding:9px 12px; font-size:12px; font-weight:600; color:#86868b;
  display:flex; align-items:center; gap:6px;
  border-bottom:1px solid rgba(255,255,255,.06); }
#dsh-ego-historyhead svg { width:12px; height:12px; }
#dsh-ego-historylist { overflow-y:auto; padding:7px; }
.dsh-ego-hitem { display:flex; gap:8px; align-items:center; padding:6px; border-radius:9px; cursor:pointer;
  transition: background .15s ease; }
.dsh-ego-hitem:hover { background: rgba(255,255,255,.1); }
.dsh-ego-hinfo { min-width:0; flex:1; }
.dsh-ego-hat { flex:none; width:24px; height:24px; border-radius:7px; border:1px solid rgba(255,255,255,.16);
  background: rgba(0,0,0,.22); color:#f5f5f7; font-size:13px; line-height:1; cursor:pointer; opacity:0;
  transition: opacity .15s ease, background .15s ease; }
.dsh-ego-hitem:hover .dsh-ego-hat { opacity:.85; }
.dsh-ego-hat:hover { opacity:1 !important; background: rgba(10,132,255,.5); }
.dsh-ego-hat.busy { opacity:1 !important; color:#86868b; }
.dsh-ego-hat.done { opacity:1 !important; background:#30d158; color:#000; }
.dsh-ego-hat.err { opacity:1 !important; background:#ff453a; color:#fff; }
.dsh-ego-hthumb { width:58px; height:42px; border-radius:6px; object-fit:cover; background:#000;
  flex-shrink:0; border:1px solid rgba(255,255,255,.14); }
.dsh-ego-hurl { font-size:10.5px; color:#86868b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.dsh-ego-htitle { font-size:10.5px; font-weight:500; color:#f5f5f7; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.dsh-ego-hactive { color:#30d158; font-size:10.5px; }
.dsh-ego-hnone { padding:16px 8px; text-align:center; font-size:11px; color:#6e6e73; }

#dsh-ego-cols { display:flex; flex:1; min-height:0; }
.dsh-ego-maincol { flex:1; min-width:0; display:flex; flex-direction:column; }

`;

		// ── SF-Symbols-style linear icons (inline SVG, zero deps) ──
		// Each icon carries explicit width/height (scaled from a 24 viewBox)
		// so it renders at a sane size even if no CSS rule targets it.
		const ICON_GLOBE = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3c2.5 2.4 3.8 5.4 3.8 9S14.5 18.6 12 21"/><path d="M12 3C9.5 5.4 8.2 8.4 8.2 12s1.3 6.6 3.8 9"/><path d="M3 12h18"/></svg>`;
		// 设置分节导航图标：与包图标 icon.svg 同一母题（浏览器窗口 + 光标），
		// 但去掉实心底板——settings.section.icon 是 currentColor 单线槽，底色由
		// 宿主导航行给。光标与窗框之间用 mask 挖 1.45u 光环（≈2.9 stroke 的一半
		// 每侧），否则同色的白叠白（这里是同色叠同色）会糊成一块。
		const ICON_SECTION_BROWSER = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><defs><mask id="dsh-cdp-sec-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/><path d="M12.6 10.6 L12.6 17.67 L14.44 15.97 L15.73 18.69 L17.09 18.08 L15.8 15.43 L18.31 15.29 Z" fill="#000" stroke="#000" stroke-width="2.9" stroke-linejoin="round"/></mask></defs><g mask="url(#dsh-cdp-sec-cut)"><rect x="3.6" y="4.6" width="16.8" height="13.4" rx="2.6" stroke="currentColor" stroke-width="1.7"/><path d="M3.6 8.6h16.8" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.5"/></g><path d="M12.6 10.6 L12.6 17.67 L14.44 15.97 L15.73 18.69 L17.09 18.08 L15.8 15.43 L18.31 15.29 Z" fill="currentColor"/></svg>`;
		// 侧栏引导卡图标（better-sidebar descriptor 用）：同一母题，两处差别都是必需的——
		// ① 尺寸由宿主请求（BS 的 descriptorIcon 会把 props.size 传进来，写死 16 在大卡位上会糊）；
		// ② mask id 另起一个。SVG 的 <mask id> 是文档级的，复用 dsh-cdp-sec-cut 会让设置导航
		// 图标与侧栏卡共用同一份定义（几何相同所以看不出毛病，但那是隐性耦合）。
		function ICON_TAB_BROWSER(size: any) {
			const s = size || 16;
			return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none"><defs><mask id="dsh-cdp-tab-cut" maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24"><rect width="24" height="24" fill="#fff"/><path d="M12.6 10.6 L12.6 17.67 L14.44 15.97 L15.73 18.69 L17.09 18.08 L15.8 15.43 L18.31 15.29 Z" fill="#000" stroke="#000" stroke-width="2.9" stroke-linejoin="round"/></mask></defs><g mask="url(#dsh-cdp-tab-cut)"><rect x="3.6" y="4.6" width="16.8" height="13.4" rx="2.6" stroke="currentColor" stroke-width="1.7"/><path d="M3.6 8.6h16.8" stroke="currentColor" stroke-width="1.6" stroke-opacity="0.5"/></g><path d="M12.6 10.6 L12.6 17.67 L14.44 15.97 L15.73 18.69 L17.09 18.08 L15.8 15.43 L18.31 15.29 Z" fill="currentColor"/></svg>';
		}
		const ICON_REFRESH = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4.5V9h-4.5"/></svg>`;
		const ICON_CLOCK = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>`;
		const ICON_CLOSE = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>`;
		// 6-dot drag grip for the panel's title bar.
		const ICON_GRIP = `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="6" r="1.8"/><circle cx="16" cy="6" r="1.8"/><circle cx="8" cy="12" r="1.8"/><circle cx="16" cy="12" r="1.8"/><circle cx="8" cy="18" r="1.8"/><circle cx="16" cy="18" r="1.8"/></svg>`;
		// ── panel action icons (size sync / presets / maximize / page actions) ──
		const ICON_LOCK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>`;
		const ICON_UNLOCK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4.5" y="10.5" width="15" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.2-2.4"/></svg>`;
		const ICON_ASPECT = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.2"/><path d="M3 10h18"/><path d="M8 5v5"/></svg>`;
		const ICON_MAXIMIZE = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H3v5"/><path d="M16 3h5v5"/><path d="M8 21H3v-5"/><path d="M16 21h5v-5"/></svg>`;
		const ICON_LINK = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M10 13.5a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11.5 6.3"/><path d="M14 10.5a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7l1.3-1.3"/></svg>`;
		// 全模式 (track every tab) vs 仅激活 (one tab).
		const ICON_GRID = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6"/></svg>`;
		const ICON_CAMERA = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8.5A2 2 0 0 1 6 6.5h2l1.4-2h5.2L16 6.5h2a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="3.4"/></svg>`;
		const ICON_SQUARE = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="5" y="5" width="14" height="14" rx="2.4"/></svg>`;

		// ── 设置卡双轨数据源的桥轨（session-guard BridgeDocHandle 同式收缩版）──
		// ≤0.1.5 宿主无 configForms 服务（代际切分：configForms 属 rc.1+ 代），
		// 卡的原生数据臂坐死 → 改走自家 webServer 桥 describe/mutate 读写宿主
		// settings 服务。快照形状对齐原生 scope（value/writable 两字段卡面消费）；
		// 路由与 server 侧 registerSettingsBridge（src/settings.ts）逐字符一致。
		const BRIDGE_ROUTES = { describe: '/api/dsh-browser-cdp/settings/describe', mutate: '/api/dsh-browser-cdp/settings/mutate' }

		// ≤0.1.5 describe 的 descriptor.value 是「每字段 → {}」骨架（真值拆在
		// base+user 两层）——命中即以 {...base, ...user} 重组（本卡字段全是
		// 顶层标量/数组，浅合并即语义；session-guard isFieldSkeleton 同款）。
		function bridgeDescriptorPlainValue(d: any) {
			const v = d && d.value
			if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
				const values = Object.keys(v)
				const skeleton = values.length > 0 && values.every(function (k) {
					const x = v[k]
					return x !== null && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 0
				})
				if (skeleton) {
					const merged: any = {}
					const pull = function (layer: any) {
						if (layer !== null && typeof layer === 'object' && !Array.isArray(layer)) {
							for (const k in layer) merged[k] = layer[k]
						}
					}
					pull(d.base)
					pull(d.user)
					return merged
				}
			}
			return v
		}

		function makeBridgeScope() {
			const listeners: any[] = []
			let snapshot: any = { status: 'loading', value: undefined, writable: true, mode: 'bridge' }
			let revision: any = undefined
			let retriesLeft = 4
			let inflight: any = undefined
			function notify() { for (let i = 0; i < listeners.length; i++) listeners[i]() }
			function applyDescriptor(d: any, writable: boolean) {
				revision = typeof d.revision === 'number' ? d.revision : undefined
				snapshot = { status: 'ready', value: bridgeDescriptorPlainValue(d), writable: writable, mode: 'bridge' }
			}
			function request(path: string, body: any) {
				return fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}) })
					.then(function (r) {
						if (!r.ok) throw new Error('bridge ' + path + ' HTTP ' + r.status)
						return r.json()
					})
			}
			function retryOrFail() {
				if (retriesLeft > 0) {
					retriesLeft -= 1
					inflight = undefined
					setTimeout(function () { void refresh() }, 1500)
					return true
				}
				snapshot = { status: 'unavailable', value: undefined, writable: false, mode: 'bridge' }
				return false
			}
			function refresh(): any {
				if (inflight !== undefined) return inflight
				inflight = request(BRIDGE_ROUTES.describe, {}).then(function (body: any) {
					if (body && body.ok && body.value && body.value.descriptor !== undefined) {
						retriesLeft = 4
						applyDescriptor(body.value.descriptor, body.value.writable !== false)
					} else if (!(body && body.code && (body.code === 'settings-unavailable' || body.code === 'ns-not-registered') && retryOrFail())) {
						snapshot = { status: 'unavailable', value: undefined, writable: false, mode: 'bridge' }
					}
					inflight = undefined
					notify()
				}, function () {
					retryOrFail() // 网络异常按瞬态处理；预算耗尽落终态
					inflight = undefined
					notify()
				})
				return inflight
			}
			void refresh()
			return {
				subscribe: function (listener: any) {
					listeners.push(listener)
					return function () {
						const i = listeners.indexOf(listener)
						if (i >= 0) listeners.splice(i, 1)
					}
				},
				getSnapshot: function () { return snapshot },
				set: function (field: string, value: any): Promise<boolean> {
					return request(BRIDGE_ROUTES.mutate, { ops: [{ op: 'set', path: [field], value: value }], expectedRevision: revision })
						.then(function (body: any) {
							if (body && body.ok && body.value && body.value.descriptor !== undefined) {
								applyDescriptor(body.value.descriptor, snapshot.writable)
								notify()
								return true
							}
							// 拒写（revision 冲突 / 宿主瞬态错 / 非法值）时不能直接返回 false：
							// 上层重试带的是 `revision`，它还是陈的。先把 describe 等到底
							// （拿到新 revision 与宿主真值）再交回失败，重试才有意义。
							return Promise.resolve(refresh()).then(function () { return false }, function () { return false })
						}, function () {
							// 网络异常同路：重读后报失败，交给上层重试预算
							return Promise.resolve(refresh()).then(function () { return false }, function () { return false })
						})
				},
			}
		}

		// 所有字段写入走 ./fam-write 的 commitField：带 revision、被拒（并发编辑
		// 冲突或瞬态故障）则有限次重试，预算用尽报 false 给调用方回滚乐观态。
		// 桥轨的 set 在返回 false 前已经把 describe 等到底，所以重试带的是新 revision。

		// ── 独立设置分节（顶层 settings.section，本插件唯一设置入口）────────
		// 以前挂在 dsh-thinking-levels 的「起子插件设置」家族 tab 里（dsh-family.tab
		// 子席位 + claimFamilyHostIfOrphaned 兜底接管）。家族聚合意味着「不装
		// thinking-levels 就没有设置面」，而本卡是一个完整的多分组设置页，不适合
		// 塞在别人的 tab 里 —— 改为自持一个顶层分节，与记忆/模型/插件并列。
		//
		// 分节 body 直接复用 FamilySettingsCard：它是自包含 grid（不消费
		// renderSlot / 家族账本），本就可作顶层分节主体。
		// 数据臂双轨不变：rc.1+ 用 configForms 原生句柄（快照身份稳定）；≤0.1.5 无
		// configForms 服务 → 落 webServer 桥轨。
		function ownSettingsScope(ctx: any) {
			const forms = typeof ctx.get === 'function' ? ctx.get('configForms') : undefined
			const scope = forms && typeof forms.get === 'function' ? forms.get('dsh-browser-cdp') : undefined
			return scope || makeBridgeScope()
		}

		function mountOwnSettingsSection(ctx: any) {
			const scope = ownSettingsScope(ctx)
			// order 210：紧随宿主内置分节（general 0 / models 10 / plugins 15 /
			// agent-presets 20）与记忆（200）。id 自带，不与任何内置 id 相撞。
			ctx.slots.inject('settings.section', function () {
				return ctx.slots.register({
					name: 'settings.section',
					id: 'dsh-browser-cdp',
					order: 210,
					label: function () { return wt('famTitle') },
					inject: function () { return { scope: scope } },
				}, FamilySettingsCard)
			}, 'dsh-browser-cdp: own settings section')
		}

		// ── 分节导航图标（0.2.2+ 的独立槽位，按分节 id 寻址）────────────────
		// 宿主把导航行图标做成 `settings.section.icon` list 槽：注册 id 必须等于目标
		// 分节的 id（未匹配的 id 永不渲染），渲染点 `renderSlot('settings.section.icon',
		// { size, active }, { only: row.id, fallback: navIcon(row.id) })`——没有注册就
		// 回退内置齿轮。所以在不支持该槽的宿主（0.2.1/0.1.7 及更早）上，这个 inject
		// 静默等待，分节退回齿轮，天然降级，不需要版本判断。
		// 0.2.2-rc.3 宿主源码：ui-settings/src/client/contract/slots.ts:67。
		function mountSettingsSectionIcon(ctx: any) {
			ctx.slots.inject('settings.section.icon', function () {
				return ctx.slots.register({
					name: 'settings.section.icon',
					id: 'dsh-browser-cdp',
					order: 210,
					inject: function () { return {} },
				}, SettingsSectionIcon)
			}, 'dsh-browser-cdp: settings section icon')
		}

		// 导航图标组件：宿主给 size（请求的方形边长）与 active（该分节是否选中）。
		// 用 currentColor 描边跟随导航行的字色，选中/悬停不用另写样式。
		function SettingsSectionIcon(props: any) {
			const size = typeof props.size === 'number' && props.size > 0 ? props.size : 16
			return React.createElement('span', {
				style: { display: 'inline-flex', width: size + 'px', height: size + 'px', alignItems: 'center', justifyContent: 'center' },
				dangerouslySetInnerHTML: { __html: ICON_SECTION_BROWSER },
			})
		}

		// 旧设置面（plugins.bundle.config 详情页卡 / settings.plugin.item Gen-2 卡 /
		// dsh-family.tab 家族 tab）已全部移除：本插件只保留一个设置入口——上面那个
		// 顶层 settings.section。三个槽位在 0.1.2 起就同时存在（实测 0.1.2-rc.1 /
		// 0.1.5-rc.3 / 0.1.7-rc.2 / 0.2.2-rc.3 的 ui-settings-plugins 都声明
		// settings.plugin.item 与 settings.plugins.tab），继续挂多份 = 设置里出现
		// 多份「CDP 浏览器」。各留一个座位 = 结构上不可能再出现两份。
		// ── Gen-1（0.1.0/0.1.1）设置齿轮（shell.overlay 浮窗补位）───────────
		// Gen-1 宿主壳无可达原生设置页（§4 farm 实测齿轮→整卡→改值→落盘全通），
		// 故在 shell.overlay 挂一枚固定齿轮，点开浮层承载同一张 FamilySettingsCard。
		// 数据臂只走桥轨（Gen-1 无 configForms，describe/mutate 打自家 webServer）。
		// 代际门控见 gen1-gate.ts：configForms 或 settings/openSettingsDocument 任一
		// 存在即判为有原生设置页（gen-2/3），不挂齿轮，避免与原生页重复 UI。
		// shell.overlay 槽在未声明的宿主上 inject 空转不阻塞（§2：0.1.x 均有此槽）。
		function mountGen1SettingsGear(ctx: any) {
			const forms = typeof ctx.get === 'function' ? ctx.get('configForms') : undefined
			const hasConfigForms = !!(forms && typeof forms.get === 'function')
			// `remote` is intentionally NOT in this plugin's top-level inject list, so a
			// strict-resolver host throws when the settings namespace is touched (the throw
			// surfaces on the `remote.settings` property access, NOT on ctx.get('remote')).
			// The whole openSettingsDocument probe must therefore sit inside the try: leaving
			// the property read outside aborts the entire gear mount. Degrading an unreachable
			// remote to hasOpenDoc=false is safe because the (reachable) configForms signal
			// still hides the gear on 0.1.7+/0.2.x, and genuine gen-1 hosts show it as intended.
			let hasOpenDoc = false
			try {
				const remote = (typeof ctx.get === 'function' ? ctx.get('remote') : undefined) || ctx.remote
				hasOpenDoc = !!(remote && remote.settings && typeof remote.settings.openSettingsDocument === 'function')
			} catch (e) {
				hasOpenDoc = false
			}
			if (!shouldShowGen1SettingsGear(hasConfigForms, hasOpenDoc)) return
			const scope = makeBridgeScope()
			ctx.slots.inject('shell.overlay', function () {
				return ctx.slots.register({
					name: 'shell.overlay',
					id: 'dsh-browser-cdp-settings-gear',
					inject: function () { return { scope: scope } },
				}, SettingsGearOverlay)
			}, 'dsh-browser-cdp: gen-1 settings gear')
		}

		// 齿轮 + 浮层：React 组件，由宿主 shell.overlay 代挂（复用 FamilySettingsCard）。
		// bottom 64px 避开宿主底部状态条；背板点击 / ✕ / Esc 关闭。文案随 _egoLocale。
		function SettingsGearOverlay(props: any) {
			const scope = props.scope
			const openState = React.useState(false)
			const isOpen = openState[0]
			const setOpen = openState[1]
			const h = React.createElement
			const zh = _egoLocale === 'zh'
			const gearTitle = zh ? 'Agent 浏览器设置' : 'Agent Browser settings'
			React.useEffect(function () {
				if (!isOpen) return
				function onKey(e: any) { if (e && e.key === 'Escape') setOpen(false) }
				window.addEventListener('keydown', onKey)
				return function () { window.removeEventListener('keydown', onKey) }
			}, [isOpen])
			return h(React.Fragment, null,
				h('button', { type: 'button', title: gearTitle, 'aria-label': gearTitle,
					onClick: function () { setOpen(function (v: boolean) { return !v }) },
					style: { position: 'fixed', right: 16, bottom: 64, zIndex: 2147483000,
						width: 34, height: 34, borderRadius: '50%', border: '1px solid rgba(0,0,0,.18)',
						background: 'rgba(255,255,255,.92)', color: '#333', cursor: 'pointer',
						display: 'flex', alignItems: 'center', justifyContent: 'center',
						boxShadow: '0 2px 8px rgba(0,0,0,.18)', padding: 0 } },
					h('span', { style: { fontSize: 18, lineHeight: 1 } }, '\u2699')),
				isOpen ? h('div', { onClick: function () { setOpen(false) },
					style: { position: 'fixed', inset: 0, zIndex: 2147483001,
						background: 'rgba(0,0,0,.35)', display: 'flex',
						alignItems: 'center', justifyContent: 'center' } },
					h('div', { onClick: function (e: any) { e.stopPropagation() },
						style: { width: 'min(720px, 92vw)', maxHeight: '86vh', overflowY: 'auto',
							background: '#fff', color: '#222', borderRadius: 12,
							boxShadow: '0 12px 40px rgba(0,0,0,.28)', padding: '16px 18px' } },
						h('div', { style: { display: 'flex', alignItems: 'center', marginBottom: 12 } },
							h('strong', { style: { flex: 1 } }, gearTitle),
							h('button', { type: 'button', 'aria-label': 'close', onClick: function () { setOpen(false) },
								style: { border: 'none', background: 'transparent', fontSize: 20, cursor: 'pointer', lineHeight: 1 } }, '\u00d7')),
						h(FamilySettingsCard, { scope: scope })))
				: null)
		}

		// 全量设置面：Config 里所有用户可调 volatile 字段按组分块渲染。
		// kind: bool=checkbox / num=数字 / str=文本 / secret=密码 / sel=下拉。
		// 文案直接内联 en/zh（跟随 wt 的 _egoLocale），不再膨胀字典键。

		// 抽屉折叠态：纯 UI 偏好，**绝不写宿主配置**（配置每写一次 = 一次 patch 落盘，
		// 折叠态不属于配置语义）。与文件内其它 localStorage 用法同构，全程 try/catch
		// （隐私模式 / 配额满都不抛）。缺省 false = 收起（抽屉语义）。
		function foldKey(gk: string) { return 'bcdp.settings.fold.' + gk }
		function readFold(gk: string) {
			try { return window.localStorage.getItem(foldKey(gk)) === '1' } catch (e) { return false }
		}
		function writeFold(gk: string, open: boolean) {
			try { window.localStorage.setItem(foldKey(gk), open ? '1' : '0') } catch (e) { /* ignore */ }
		}

		const FAM_FIELD_GROUPS = [
			// 工具封印：放在最前（与 prime-memory 的「工具封印」节同一位置）——
			// 它是“今天这个会话能看到多少个工具”的唯一开关面。
			{ gk: 'gTools', foldable: true, en: 'Tool sealing', zh: '工具封印', fields: [
				{ k: 'toolInjection', kind: 'sel', options: ['lazy', 'always'], en: ['Injection mode', 'lazy (default) = only bcdp_help stays resident — it is the unlock entry, and the rest are injected after the first bcdp_* call and sealed back on idle reaping. always = every tool registered at mount (historical)'], zh: ['工具注入模式', 'lazy（默认）= 只常驻 bcdp_help（它是解锁入口），其余在首次 bcdp_* 调用后铺开、闲置回收时收回；always = 挂载即注册全部（历史行为）'] },
				{ k: 'toolBrowse', kind: 'bool', en: ['Basic browsing tools (19)', 'On (default) = released in three waves after browser activity (act → observe → wait); off = 19 tools removed from the model tool list (space / navigate / click / fill / key / drag / screenshot / read / help / doctor / wait ...)'], zh: ['基础操作工具（19 个）', '开（默认）= 浏览器活动后按 act → observe → wait 三波放行；关 = 19 个工具从模型工具列表移除（空间/导航/点击/填写/键鼠/拖拽/截图/读取/指南/预检/等待…）'] },
				{ k: 'toolExtended', kind: 'bool', en: ['Extended tools (8)', 'On (default) = registered after browser activity; off = 8 tools removed (raw CDP / http / upload / download / dialog / captcha / auth flush / login import)'], zh: ['扩展能力工具（8 个）', '开（默认）= 浏览器活动后注册；关 = 8 个工具移除（裸 CDP/HTTP/上传/下载/对话框/验证码/登录落盘/登录导入）'] },
				{ k: 'toolEscape', kind: 'bool', en: ['Escape hatch (1: script)', 'Sealed until browser activity, like every other non-core tier — call bcdp_help first and it appears. Off = sealed'], zh: ['逃生舱（1 个：script）', '与其它非 core 档一样等浏览器活动（1.7.0 起不再有「始终可达」豁免）：先调 bcdp_help 即可拿到。关 = 封印'] },
				{ k: 'toolJudge', kind: 'bool', en: ['Judgement tools bcdp_jev_* (5)', 'On still requires a JEV or Laya key — without one they can only answer "not configured", so they stay sealed anyway'], zh: ['评审工具 bcdp_jev_*（5 个）', '开仍需配了 JEV/Laya Key；没 Key 它们本来也只能回答「未配置」，依旧不注入'] },
				{ k: 'sessionScopedPulse', kind: 'bool', en: ['Per-session unlock', 'On (default) = each session must call bcdp_help independently; one session\'s unlock does not affect others. Off = process-wide (any unlock affects all sessions, historical)'], zh: ['按会话隔离解锁', '开（默认）= 每个会话各自调 bcdp_help 解锁，不互相影响；关 = 进程级共享（任一会话解锁对所有会话生效，历史行为）'] },
			] },
			{ gk: 'gBasic', foldable: true, en: 'Basics', zh: '基础', fields: [
				{ k: 'isolateSpaces', kind: 'bool', en: ['Space isolation', 'Off = persistent profile (logins survive restarts); on = isolated sandbox'], zh: ['空间隔离', '关 = 持久化配置（重启保留登录态）；开 = 每次隔离沙箱'] },
				{ k: 'idleTimeoutMin', kind: 'num', min: 0, max: 1440, step: 1, en: ['Auto-stop idle browser (minutes, 0 = off)', 'Stops the backing browser after N minutes without a bcdp_* call; relaunches on demand'], zh: ['空闲自动停止（分钟，0 = 不停）', '超过 N 分钟没有 bcdp_* 调用即停止后台浏览器，下次调用按需重启'] },
				{ k: 'cdpMode', kind: 'sel', options: ['auto', 'local', 'remote'], en: ['Connection mode', 'auto = activated target only; remote = never start a local browser; local = always local control'], zh: ['连接模式', 'auto = 只用已激活目标；remote = 绝不静默启动本地浏览器；local = 始终本地控制'] },
				{ k: 'remoteEnabled', kind: 'bool', en: ['Remote attach master switch', 'Off = the target sequence is preserved but inert; does not affect local mode'], zh: ['远程接管总开关', '关 = 目标序列保留但不生效；不影响 local 模式'] },
				{ k: 'allowLocalFallback', kind: 'bool', en: ['Allow local fallback in auto mode', 'auto may launch a local browser when the activated target is unreachable'], zh: ['auto 模式允许本地回退', '已激活目标不可达时允许自动拉起本地浏览器'] },
				{ k: 'allowProbeColdStart', kind: 'bool', en: ['Allow the probe to launch the browser', 'Off (default) = the ego-cli readiness probe never launches the browser: when --status cannot prove it is already up, the heredoc check is skipped and the browser starts on the first real bcdp_* call (no browser window at plugin startup). On = the probe verifies the SDK harness at startup, which may open the browser window'], zh: ['探测允许拉起浏览器', '关（默认）= ego-cli 就绪探测绝不拉起 ego 浏览器：--status 证明浏览器已在跑才做 heredoc 验证，否则跳过，浏览器推迟到首个真实 bcdp_* 调用才启动（插件启动不再弹浏览器窗口）；开 = 挂载时预先验证 SDK harness，可能当场弹出浏览器窗口'] },
				{ k: 'chromePath', kind: 'str', en: ['Chrome/Chromium path', 'Empty = auto-detect'], zh: ['Chrome/Chromium 路径', '留空 = 自动探测'] },
				// 1.22.0 F1 — three-state switch. `auto` is the platform probe
				// (win32/darwin headed, display-less linux headless) PLUS the
				// human-step promotion below, which is why the option labels say
				// what each value means rather than just naming it.
				{ k: 'localHeadless', kind: 'sel', options: ['auto', 'headless', 'headed'], en: HEADLESS_COPY.en.localHeadless, zh: HEADLESS_COPY.zh.localHeadless },
				{ k: 'autoHeadedOnHuman', kind: 'bool', en: HEADLESS_COPY.en.autoHeadedOnHuman, zh: HEADLESS_COPY.zh.autoHeadedOnHuman },
				{ k: 'headlessShell', kind: 'bool', en: HEADLESS_COPY.en.headlessShell, zh: HEADLESS_COPY.zh.headlessShell },
				{ k: 'localLaunchPolicy', kind: 'sel', options: ['on-demand', 'eager', 'manual'], en: ['Local browser start policy', 'on-demand (default) = start only on the first call that really touches a page, so DSH boots with no browser window; eager = start at plugin mount (pops a window on every DSH start); manual = only via /bcdp browser start. Orthogonal to headless: on-demand + headed = clean boot, window on first page action'], zh: ['本地浏览器启动时机', 'on-demand（默认）= 只在首个真正碰页面的调用才启动，DSH 启动不再弹浏览器窗口；eager = 插件挂载即启动（每次开 DSH 都弹窗，1.12.2 及更早的行为）；manual = 只有 /bcdp browser start 能起。与无头开关正交：on-demand + 有头 = 启动干净、首次页面操作才出窗口'] },
				{ k: 'localUserDataDir', kind: 'str', en: ['Local profile dir', 'Empty = managed dir; never point at your daily Chrome profile'], zh: ['本地浏览器 Profile 目录', '留空 = 托管目录；不要指向日常使用的 Chrome 配置'] },
				{ k: 'legacyEgoToolNames', kind: 'bool', en: ['Also register legacy ego_* tool names', 'For scripts written before the bcdp_* rename; conflicts with the upstream ego-browser plugin'], zh: ['同时注册旧版 ego_* 工具名', '给 bcdp_* 更名前的脚本用；与上游 ego-browser 插件互斥'] },
			] },
			{ gk: 'gCapture', foldable: true, en: 'Capture & streaming', zh: '截图与推流', fields: [
				{ k: 'captureBackend', kind: 'sel', options: ['auto', 'cdp', 'ffmpeg'], en: ['Capture backend', 'auto, cdp, or ffmpeg'], zh: ['截取后端', 'auto / cdp / ffmpeg'] },
				{ k: 'streamProfile', kind: 'sel', options: ['low', 'balanced', 'high'], en: ['Capture quality profile', 'Overall quality preset'], zh: ['画质档位', '整体画质预设'] },
				{ k: 'cdpFps', kind: 'num', min: 5, max: 30, step: 1, en: ['CDP preview FPS', ''], zh: ['CDP 预览帧率', ''] },
				{ k: 'cdpQuality', kind: 'num', min: 1, max: 100, step: 1, en: ['CDP JPEG quality', ''], zh: ['CDP JPEG 质量', ''] },
				{ k: 'cdpMaxWidth', kind: 'num', min: 320, max: 1920, step: 40, en: ['CDP frame max width', ''], zh: ['CDP 帧最大宽度', ''] },
				{ k: 'cdpBackstopIntervalMs', kind: 'num', min: 1000, max: 10000, step: 100, en: CAPTURE_COPY.en.cdpBackstopIntervalMs, zh: CAPTURE_COPY.zh.cdpBackstopIntervalMs },
				{ k: 'cdpBackstopScreenshot', kind: 'bool', en: CAPTURE_COPY.en.cdpBackstopScreenshot, zh: CAPTURE_COPY.zh.cdpBackstopScreenshot },
				{ k: 'ffmpegFps', kind: 'num', min: 5, max: 30, step: 1, en: ['FFmpeg video FPS', ''], zh: ['FFmpeg 视频帧率', ''] },
				{ k: 'ffmpegMaxWidth', kind: 'num', min: 320, max: 1920, step: 40, en: ['FFmpeg max width', ''], zh: ['FFmpeg 最大宽度', ''] },
				{ k: 'ffmpegBitrateKbps', kind: 'num', min: 500, max: 20000, step: 250, en: ['FFmpeg bitrate (kbps)', ''], zh: ['FFmpeg 码率（kbps）', ''] },
				{ k: 'ffmpegEncoder', kind: 'sel', options: ['auto', 'software', 'h264_mf', 'h264_nvenc', 'h264_qsv', 'h264_amf', 'h264_videotoolbox', 'h264_vaapi'], en: ['FFmpeg H.264 encoder', ''], zh: ['FFmpeg H.264 编码器', ''] },
				{ k: 'ffmpegPath', kind: 'str', en: ['FFmpeg path', 'Empty = detect PATH or managed install'], zh: ['FFmpeg 路径', '留空 = 探测 PATH 或托管安装'] },
				{ k: 'cursorHud', kind: 'bool', en: ['Draw cursor HUD into screenshots', ''], zh: ['截图绘制光标 HUD', ''] },
				{ k: 'cursorName', kind: 'str', en: ['Cursor HUD label', ''], zh: ['光标 HUD 名称', ''] },
				{ k: 'githubMirror', kind: 'str', en: ['GitHub download mirror', 'HTTPS base replacing https://github.com for managed downloads'], zh: ['GitHub 下载镜像', '托管下载时替换 https://github.com 的 HTTPS 前缀'] },
				{ k: 'runtimeArgs', kind: 'str', en: ['Extra runtime args', 'Appended to the vendored runtime argv; next bcdp_* call'], zh: ['运行时附加参数', '追加到托管运行时 argv；下次 bcdp_* 调用生效'] },
				{ k: 'chromeArgs', kind: 'str', en: ['Extra Chrome args', 'Appended to the Chrome launch argv; next cold start'], zh: ['Chrome 附加启动参数', '追加到 Chrome 启动 argv；下次冷启动生效'] },
				{ k: 'cliFramePollEnabled', kind: 'bool', en: ['ego-cli fallback frames (3s)', 'With no CDP screencast (local ego-cli link active), capture one screenshot every 3s through the CLI while a watch panel is connected. Polling stops when the browser exits and never launches it. Off = panel shows a placeholder and no screenshot subprocess is spawned'], zh: ['ego-cli 降级帧（3s 一刷）', '无 CDP screencast（本机 ego-cli 激活）且观察窗已连接时，每 3s 走一次 CLI 截图填充观察窗画面区；浏览器退出即停、不会自行拉起。关 = 面板显示占位提示、不拉截图子进程'] },
				{ k: 'tabTracking', kind: 'sel', options: ['active', 'all'], en: ['Tab tracking (CLI routes)', 'active = capture only the browser-active tab; all = capture every tab in the space (one picture each), the active one outlined green'], zh: ['tab 跟踪模式（CLI 路线）', '仅激活 = 只抓浏览器激活的那个 tab；全模式 = space 内每个 tab 各出一张图，激活那个用绿框标出'] },
			] },
			// foldable：本组 14 个字段（URL / Key / 模型 / 预算 …）配好一次基本不动，
			// 收起成抽屉，点标题才铺开。四个配置组全部 foldable（gTools/gBasic/gCapture/gJudge），
			// 折叠态一律只写 localStorage，绝不落宿主配置。
			{ gk: 'gJudge', foldable: true, en: 'Judgement (JEV / Laya)', zh: '评审（JEV / Laya）', fields: [
				{ k: 'judgePrefer', kind: 'str', en: ['Judge hop order', 'Comma separated; defaults to "laya,rule"'], zh: ['评审跳序', '逗号分隔；默认 "laya,rule"'] },
				{ k: 'jevUrl', kind: 'str', en: ['JEV base URL', 'Leave empty to skip the jev hop'], zh: ['JEV 基础 URL', '留空 = 跳过 jev 跳'] },
				{ k: 'jevKey', kind: 'secret', en: ['JEV bearer key', 'Empty = the jev hop is skipped'], zh: ['JEV Bearer Key', '留空 = 跳过 jev 跳'] },
				{ k: 'jevModel', kind: 'str', en: ['JEV model', ''], zh: ['JEV 模型名', ''] },
				{ k: 'jevChunkSize', kind: 'num', min: 1, max: 255, step: 1, en: ['JEV candidates per round', ''], zh: ['JEV 每轮候选上限', ''] },
				{ k: 'jevMaxImageBytes', kind: 'num', min: 0, step: 1024, en: ['JEV frame byte budget (0 = unbounded)', ''], zh: ['JEV 单帧字节预算（0 = 不限）', ''] },
				{ k: 'jevHistoryLimit', kind: 'num', min: 0, max: 20, step: 1, en: ['JEV recent-step window', ''], zh: ['JEV 近期步数窗口', ''] },
				{ k: 'jevArchiveImage', kind: 'bool', en: ['Embed screenshot in archived bundle', ''], zh: ['归档包内嵌截图', ''] },
				{ k: 'jevEvaluate', kind: 'bool', en: ['Evaluate every action with the judge', 'Costs one judgement call per action'], zh: ['每步动作都过评审', '每步多花一次评审调用'] },
				{ k: 'jevStepBudget', kind: 'num', min: 1, max: 200, step: 1, en: ['Rounds per bcdp_jev_run', ''], zh: ['单次 bcdp_jev_run 轮数上限', ''] },
				{ k: 'jevWallMs', kind: 'num', min: 1000, max: 3600000, step: 1000, en: ['Wall-clock ceiling per run (ms)', ''], zh: ['单次运行墙钟上限（ms）', ''] },
				{ k: 'layaUrl', kind: 'str', en: ['Laya base URL', 'The sidecar serves 8000'], zh: ['Laya 基础 URL', 'sidecar 服务 8000 端口'] },
				{ k: 'layaKey', kind: 'secret', en: ['Laya key (required)', 'Keyless calls are a guaranteed 401'], zh: ['Laya Key（必填）', '无 Key 必然 401'] },
				{ k: 'layaModel', kind: 'str', en: ['Laya model', ''], zh: ['Laya 模型名', ''] },
			] },
		]

		// 文案助手：组标题/字段标题与描述（en 兜底，与 wt 同一 locale 源）。
		function famText(item: any, kind: any) {
			const pair = _egoLocale === 'zh' ? item.zh : item.en
			if (kind === 'title') return pair[0]
			return pair[1] || ''
		}

		// 「Cookie 与代理」区块（cookie-proxy rc.21 → 1.21.3 抽屉化 + 列表化）。
		// 单独组件而不是塞进 FAM_FIELD_GROUPS：proxyGroup 是**数组**，字段网格里的
		// str 只写字符串。数组的读 / 校验 / 写全部走 proxy-locale 的纯函数，界面这一层
		// 只负责「一行一值 + ×」的渲染，否则「填的」「存的」「探测的」会长出三套规则。
		// 折叠态与 FamGroup 同源（readFold / writeFold，键 gProxy，只进 localStorage）：
		// 收起时**整段不渲染**，不是 CSS 隐藏 —— 隐藏的 input 仍会被 Tab 聚焦。
		function FamProxyBlock(props: any) {
			const h = React.createElement
			const value = props.value || {}
			const writable = props.writable === true
			function t(key: any) {
				const dict = proxyDict(_egoLocale)
				return dict[key] || PROXY_COPY.en[key] || String(key)
			}
			const foldState = React.useState(function () { return readFold('gProxy') })
			const open = foldState[0], setOpen = foldState[1]
			// 输入草稿与「已存列表」是两个状态：增删只提交整组、**绝不回填草稿**，
			// 否则用户正在输入的那一行会被下一次渲染清掉（风险 §2）。
			const draftState = React.useState('')
			const entry = draftState[0], setEntry = draftState[1]
			const errState = React.useState('')
			const errKey = errState[0], setErrKey = errState[1]
			// 拖动中的源索引（null = 没在拖）。用 state 而不是 ref：拖着时要给源行
			// 降透明度，那是渲染结果。客户端这半边 React 是无类型的（bundle 里不引 @types），
			// 所以不能写 `useState<number | null>` —— 类型参数在这条链上会直接编译失败。
			const dragState = React.useState(null)
			const dragFrom = dragState[0], setDragFrom = dragState[1]
			const rows = proxyRowsOf(value.proxyGroup)
			const headStyle = { fontSize: '12px', fontWeight: 600, color: 'var(--dsw-alias-label-secondary, rgba(127,127,127,.9))', padding: '2px 0 4px' }
			const chevronStyle = { fontSize: '10px', lineHeight: '16px', flex: '0 0 auto', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))' }
			const descStyle = { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))', lineHeight: 1.5 }
			const inputStyle = { width: '100%', font: 'inherit', color: 'inherit', background: 'var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: '8px', padding: '5px 10px', boxSizing: 'border-box' }
			// 标签列不折行、不参与压缩；控件列吃掉剩余宽度且允许收缩。
			// 窄屏下标签被压成「代理模/式」的根因是 select 复用 inputStyle 的 width:100%，
			// 它作为 flex 子项拿满整行，标签只能折行 —— 只加 nowrap 治不了，必须同时收窄控件。
			const rowStyle = { display: 'flex', alignItems: 'center', gap: '12px', padding: '6px 0' }
			const labelStyle = { fontSize: '13px', flex: '0 0 auto', whiteSpace: 'nowrap', paddingRight: '12px' }
			const controlWrap = { flex: '1 1 auto', minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }
			const selectStyle = Object.assign({}, inputStyle, { width: 'auto', maxWidth: '100%' })
			const btnStyle = { font: 'inherit', fontSize: '12px', cursor: writable ? 'pointer' : 'not-allowed', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', background: 'none', color: 'var(--dsw-alias-label-primary, inherit)', borderRadius: '8px', padding: '3px 9px', flex: '0 0 auto' }
			const rowValueStyle = { flex: '1 1 auto', minWidth: 0, font: 'inherit', fontSize: '12px', color: 'inherit', background: 'var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: '8px', padding: '3px 9px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
			function toggle() {
				const next = !open
				setOpen(next)
				writeFold('gProxy', next)
			}
			// 写盘唯一通道：整组一次 commitField。宿主 schema 是 z.array(z.string())，
			// 没有行级 volatile 写，所以任何增删都是「算好整组 → 一次写」（风险 §3）。
			function writeGroup(next: any) {
				commitField(props.scope, 'proxyGroup', next).then(function (ok: any) {
					if (ok === false) setErrKey('errWrite')
				}, function () { setErrKey('errWrite') })
			}
			// Enter 与「添加」共用这一个入口，否则同一项会被加两次（风险 §3）。
			function tryAdd() {
				if (!writable) return
				const raw = String(entry || '').trim()
				if (raw === '') { setErrKey(''); return }
				const res = normalizeProxyEntry(raw)
				if (res.ok === false) { setErrKey(proxyEntryErrorKey(res.error)); return }
				// 归一化后比较：手写 `127.0.0.1:30987` 与已存的 `http://127.0.0.1:30987` 是同一项。
				const proxy = res.proxy
				if (rows.some(function (row: any) { return sameProxyEntry(row, proxy) })) { setErrKey('errDuplicate'); return }
				if (rows.length >= PROXY_GROUP_MAX) { setErrKey('errMax'); return }
				setErrKey('')
				setEntry('')
				writeGroup(rows.concat([proxy]))
			}
			function removeAt(idx: number) {
				if (!writable) return
				setErrKey('')
				writeGroup(rows.filter(function (_row: any, i: number) { return i !== idx }))
			}
			// 1.22.0 — 顺序即优先级（第一行 = union-search 浏览器档实际用的出口），
			// 所以 ↑↓ 与拖动必须走**同一个**写口。两个写口是这类列表最经典的 bug 源
			// （dsh-union-search 的 priority-drag 测试就是为它存在的）。
			function moveRow(from: number, to: number, before: boolean) {
				if (!writable) return
				if (to < 0 || to >= rows.length) return
				const next = reorderProxyRows(rows, from, to, before)
				if (next.length === rows.length && next.every(function (r: string, i: number) { return r === rows[i] })) return
				setErrKey('')
				writeGroup(next)
			}
			// 拖动落点用**行中线**判定：行上半 → 插到该行之前，下半 → 之后。
			// 只做"相邻交换"的话，拖到列表另一头要拖 N 次 —— 这里一次到位。
			function dropAt(idx: number, e: any) {
				const rect = e && e.currentTarget && typeof e.currentTarget.getBoundingClientRect === 'function'
					? e.currentTarget.getBoundingClientRect()
					: null
				const before = rect === null ? true : (e.clientY - rect.top) < rect.height / 2
				if (dragFrom === null) return
				moveRow(dragFrom, idx, before)
			}
			return h('div', { style: { borderTop: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))', paddingTop: '6px' } },
				h('button', { type: 'button', onClick: toggle, 'aria-expanded': open, 'aria-label': t('groupTitle'),
					style: { display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
						background: 'none', border: 'none', padding: 0, margin: 0,
						cursor: 'pointer', font: 'inherit', textAlign: 'left', color: 'inherit' } },
					h('span', { style: chevronStyle }, open ? '\u25be' : '\u25b8'),
					h('span', { style: Object.assign({}, headStyle, { flex: '1 1 auto', minWidth: 0 }) }, t('groupTitle')),
					h('span', { style: { fontSize: '10px', flex: '0 0 auto', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))' } },
						open ? '' : t('itemCount').replace('{n}', String(rows.length)))),
				// 收起 = 整段不渲染（与 FamGroup 同策略）。
				open
					? h('div', { style: { display: 'grid', gap: '4px' } },
						h('div', { style: descStyle }, t('groupHint')),
						h('div', { style: descStyle }, t('plaintext')),
						h('div', { style: rowStyle },
							h('span', { style: labelStyle }, t('modeLabel')),
							h('div', { style: controlWrap },
								h('select', {
									value: String(value.proxyMode || 'auto'), disabled: !writable, style: selectStyle,
									onChange: function (e: any) { void commitField(props.scope, 'proxyMode', e.target.value) },
								},
									h('option', { value: 'auto' }, t('modeAuto')),
									h('option', { value: 'proxy' }, t('modeProxy')),
									h('option', { value: 'direct' }, t('modeDirect'))))),
						h('div', { style: { display: 'grid', gap: '4px', padding: '6px 0' } },
							h('span', { style: { fontSize: '13px' } }, t('groupLabel')),
							rows.length === 0
								? h('div', { style: descStyle }, t('emptyList'))
								: h('div', { style: { display: 'grid', gap: '4px' } },
									rows.map(function (row: any, idx: number) {
										const sortable = writable && rows.length > 1
										const dragging = dragFrom === idx
										return h('div', {
											// key 用值本身：列表已去重，值唯一；带 idx 的话拖动后整行会被重建，
											// 拖动过程中丢掉高亮/把手状态（风险 R-E）。
											key: row,
											draggable: sortable,
											onDragStart: function (e: any) {
												if (!sortable) return
												setDragFrom(idx)
												try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(idx)) } catch (_) {}
											},
											onDragEnd: function () { setDragFrom(null) },
											onDragOver: function (e: any) { if (sortable && dragFrom !== null) { e.preventDefault(); try { e.dataTransfer.dropEffect = 'move' } catch (_) {} } },
											onDrop: function (e: any) { if (!sortable) return; e.preventDefault(); dropAt(idx, e); setDragFrom(null) },
											style: {
												display: 'flex', alignItems: 'center', gap: '8px',
												cursor: sortable ? 'grab' : 'default',
												opacity: dragging ? 0.4 : 1,
												borderTop: dragging ? '2px solid var(--dsw-alias-label-primary, #0a84ff)' : '2px solid transparent',
											},
										},
											sortable
												? h('span', { title: t('dragLabel'), 'aria-hidden': 'true', style: { flex: '0 0 auto', fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))', userSelect: 'none' } }, '\u2261')
												: null,
											h('span', { style: rowValueStyle, title: row }, row),
											sortable
												? h('button', { type: 'button', disabled: idx === 0, title: t('moveUpLabel'), 'aria-label': t('moveUpLabel'),
													style: Object.assign({}, btnStyle, { opacity: idx === 0 ? 0.35 : 1 }),
													onClick: function () { moveRow(idx, idx - 1, true) } }, '\u2191')
												: null,
											sortable
												? h('button', { type: 'button', disabled: idx === rows.length - 1, title: t('moveDownLabel'), 'aria-label': t('moveDownLabel'),
													style: Object.assign({}, btnStyle, { opacity: idx === rows.length - 1 ? 0.35 : 1 }),
													onClick: function () { moveRow(idx, idx + 1, false) } }, '\u2193')
												: null,
											h('button', { type: 'button', disabled: !writable, title: t('removeLabel'),
												'aria-label': t('removeLabel'), style: btnStyle,
												onClick: function () { removeAt(idx) } }, '\u00d7'))
									})),
							h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap', paddingTop: '2px' } },
								h('input', {
									type: 'text', value: entry, disabled: !writable, placeholder: t('addPlaceholder'),
									style: Object.assign({}, inputStyle, { flex: '1 1 180px', width: 'auto', minWidth: 0, fontSize: '12px', padding: '4px 8px' }),
									onChange: function (e: any) { setEntry(e.target.value); if (errKey) setErrKey('') },
									onKeyDown: function (e: any) { if (e.key === 'Enter') { e.preventDefault(); tryAdd() } },
								}),
								h('button', { type: 'button', disabled: !writable, style: btnStyle, onClick: tryAdd }, t('addButton'))),
							errKey ? h('div', { style: { fontSize: '11px', color: '#ff453a' } }, t(errKey).replace('{n}', String(PROXY_GROUP_MAX))) : null,
							h('span', { style: descStyle }, t('groupHintInput'))),
						h('div', { style: rowStyle },
							h('span', { style: labelStyle }, t('timeoutLabel')),
							h('div', { style: controlWrap },
								h(FamNumInput, { f: { k: 'proxyProbeTimeoutMs', min: 200, max: 30000, step: 100 }, v: value.proxyProbeTimeoutMs, writable: writable, scope: props.scope }))),
						h('div', { style: descStyle }, t('probeHint')),
						h('div', { style: descStyle }, t('vaultHint')))
					: null)
		}

		function FamilySettingsCard(props: any) {
			const scope = props.scope
			const snapshot = React.useSyncExternalStore(
				function (listener: any) { return scope.subscribe(listener) },
				function () { return scope.getSnapshot() }
			)
			const value = snapshot.value || {}
			const writable = snapshot.writable === true
			const h = React.createElement
			// 首次使用引导：本地标记持久化（`dsh.guide.browser-cdp.skipped`），懒初始化只读一次存储。
			// 跳过/看完都写标记 → 不再自动弹；分节上方恒定留一个重开入口。
			const guideState = React.useState(function () { return !isGuideSkipped('browser-cdp') })
			const guideOpen = guideState[0], setGuideOpen = guideState[1]
			// 顺序即语义：连接目标决定每一次 bcdp_* 打谁，是分节的第一性配置，
			// 因此排在最前（first=true 去掉块顶分隔线）；工具封印等分组随后。
			return h('div', { style: { display: 'grid', gap: '8px' } },
				// 重启入口停在设置面上方：贴士也渲染在同一位置，跳过/看完之后一眼就能重开。
				h('div', { key: 'guide-restart', style: { paddingBottom: '2px' } },
					h(GuideRestartButton, {
						ns: 'browser-cdp',
						onOpen: function () { setGuideOpen(true) },
					})),
				guideOpen
					? h(GuidePanel, {
						key: 'guide',
						ns: 'browser-cdp',
						steps: guideSteps(BROWSER_CDP_GUIDE_STEPS),
						onClose: function () { setGuideOpen(false) },
					})
					: null,
				h(FamLinks, { key: 'links', first: true, value: value, writable: writable, scope: scope }),
				FAM_FIELD_GROUPS.map(function (group) {
					return h(FamGroup, { key: group.gk, group: group, value: value, writable: writable, scope: scope })
				}),
				h(FamProxyBlock, { key: 'proxy', value: value, writable: writable, scope: scope }),
				// 面板常驻 star 快车道：仓库链接永留，求星话术可一键收起
				// （dismissed 键 dsh.star.browser-cdp；文案在 star-row-copy.ts 生成副本内，不进字典棘轮）。
				h('span', {
					key: 'star-row',
					ref: function (node: any) {
						if (node && !node.firstChild) node.appendChild(mountStarRow())
					},
				}),
			)
		}

		function FamGroup(props: any) {
			const group = props.group
			const h = React.createElement
			const title = _egoLocale === 'zh' ? group.zh : group.en
			const foldable = group.foldable === true
			// 折叠态挂在组件内（每组的 hook 数量恒定：非 foldable 组也走 useState，只是不用它）。
			const foldState = React.useState(function () { return foldable ? readFold(group.gk) : true })
			const open = foldState[0], setOpen = foldState[1]
			const headStyle = { fontSize: '12px', fontWeight: 600, color: 'var(--dsw-alias-label-secondary, rgba(127,127,127,.9))', padding: '2px 0 4px' }
			const chevronStyle = { fontSize: '10px', lineHeight: '16px', flex: '0 0 auto', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))' }
			function toggle() {
				const next = !open
				setOpen(next)
				writeFold(group.gk, next)
			}
			return h('div', { style: { borderTop: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))', paddingTop: '6px' } },
				foldable
					? h('button', { type: 'button', onClick: toggle,
						'aria-expanded': open, 'aria-label': title,
						style: { display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
							background: 'none', border: 'none', padding: 0, margin: 0,
							cursor: 'pointer', font: 'inherit', textAlign: 'left', color: 'inherit' } },
						h('span', { style: chevronStyle }, open ? '\u25be' : '\u25b8'),
						h('span', { style: { ...headStyle, flex: '1 1 auto', minWidth: 0 } }, title),
						h('span', { style: { fontSize: '10px', flex: '0 0 auto', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))' } },
							open ? '' : String(group.fields.length) + (_egoLocale === 'zh' ? ' 项' : ' items')))
					: h('div', { style: headStyle }, title),
				// 收起时整段不渲染（不是 CSS 隐藏）：隐藏的输入框仍会被 Tab 聚焦。
				foldable && !open
					? null
					: group.fields.map(function (f: any) { return h(FamField, { key: f.k, f: f, group: group, ...props }) })
			)
		}

		function FamField(props: any) {
			const f = props.f
			const value = props.value
			const writable = props.writable
			const scope = props.scope
			const h = React.createElement
			const rowStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '6px 0' }
			const textCol = { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }
			const titleStyle = { fontSize: '13px', color: 'var(--dsw-alias-label-primary, inherit)' }
			const descStyle = { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))', lineHeight: 1.5 }
			const label = h('div', { style: textCol },
				h('span', { style: titleStyle }, famText(f, 'title')),
				f.desc === false || !famText(f, 'desc') ? null : h('span', { style: descStyle }, famText(f, 'desc')))
			if (f.kind === 'bool') {
				return h(FamBoolRow, { f: f, value: value, writable: writable, scope: scope })
			}
			if (f.kind === 'num') {
				return h('div', { style: rowStyle }, label,
					h(FamNumInput, { f: f, v: value[f.k], writable: writable, scope: scope }))
			}
			if (f.kind === 'sel') {
				return h('div', { style: rowStyle }, label,
					h('select', { value: String(value[f.k] ?? f.options[0]), disabled: !writable,
						style: { font: 'inherit', color: 'inherit', background: 'var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: '8px', padding: '4px 8px' },
						onChange: function (e: any) { void commitField(scope, f.k, e.target.value) } },
						f.options.map(function (o: any) { return h('option', { key: o, value: o }, o) })))
			}
			// str / secret：文本行（宽度占满，失焦提交）
			return h('div', { style: { display: 'grid', gap: '2px', padding: '6px 0' } }, label,
				h(FamStrInput, { f: f, v: value[f.k], writable: writable, scope: scope }))
		}

		// 胶囊开关。宿主没有可借的共享 switch 组件（自动表单页是另一套 DOM），所以按
		// --dsw-alias 令牌自绘：用原生 <button role="switch"> 自带聚焦与回车/空格，
		// 不重造键盘轮子；尺寸固定 38×22、旋钮 18px，border-box 下位移 16px 刚好贴右。
		function FamSwitch(props: any) {
			const h = React.createElement
			const on = props.checked === true
			const busy = props.busy === true
			const disabled = props.writable !== true || busy
			return h('button', {
				type: 'button', role: 'switch', 'aria-checked': on, 'aria-label': props.ariaLabel || '',
				disabled: disabled, title: props.title || '',
				style: {
					flex: '0 0 auto', width: '38px', height: '22px', padding: 0, boxSizing: 'border-box',
					position: 'relative', cursor: disabled ? 'default' : 'pointer',
					borderRadius: '999px', border: '1px solid transparent',
					background: on ? 'var(--dsw-alias-bg-brand, #3a76f0)' : 'var(--dsw-alias-bg-module-platform, rgba(127,127,127,.28))',
					opacity: busy ? 0.55 : 1, transition: 'background .16s ease, opacity .16s ease',
				},
				onClick: function () { props.onToggle(!on) },
			}, h('span', {
				style: {
					position: 'absolute', top: '1px', left: '1px', width: '18px', height: '18px',
					borderRadius: '999px', boxSizing: 'border-box',
					background: 'var(--dsw-alias-label-inverse, #fff)', boxShadow: '0 1px 2px rgba(0,0,0,.35)',
					transform: on ? 'translateX(16px)' : 'translateX(0)', transition: 'transform .16s ease',
				},
			}))
		}

		// 布尔行 = 乐观态 + 胶囊开关 + 失败回滚。
		// 点下去先本地翻转（pending），提交走 commitField（带重试）；宿主快照追上来
		// 就清掉 pending，重试预算用尽则回滚到宿主真值并亮一行提示——开关停在“看起
		// 来改了其实没改”是最坑的状态，宁可弹回去并说一一声。
		function FamBoolRow(props: any) {
			const f = props.f
			const scope = props.scope
			const writable = props.writable
			const h = React.createElement
			const host = props.value[f.k] === true
			const pendingState = React.useState(undefined)
			const pending = pendingState[0], setPending = pendingState[1]
			const errState = React.useState(false)
			const failed = errState[0], setFailed = errState[1]
			React.useEffect(function () {
				if (pending !== undefined && props.value[f.k] === pending) setPending(undefined)
			}, [props.value[f.k]])
			const shown = pending === undefined ? host : pending === true
			const rowStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '6px 0' }
			const textCol = { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }
			const titleStyle = { fontSize: '13px', color: 'var(--dsw-alias-label-primary, inherit)' }
			const descStyle = { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))', lineHeight: 1.5 }
			function toggle(next: boolean) {
				if (writable !== true || pending !== undefined) return
				setFailed(false)
				setPending(next)
				void commitField(scope, f.k, next).then(function (ok: any) {
					if (ok === true) return
					setPending(undefined)
					setFailed(true)
				})
			}
			return h('div', { style: { display: 'grid', gap: '2px' } },
				h('div', { style: rowStyle },
					h('div', { style: textCol },
						h('span', { style: titleStyle }, famText(f, 'title')),
						f.desc === false || !famText(f, 'desc') ? null : h('span', { style: descStyle }, famText(f, 'desc'))),
					h(FamSwitch, {
						checked: shown, busy: pending !== undefined, writable: writable,
						ariaLabel: famText(f, 'title'), onToggle: toggle,
					})),
				failed ? h('span', { style: { fontSize: '12px', color: 'var(--dsw-alias-text-danger, #e5534b)' } },
					_egoLocale === 'zh' ? '保存未成功（已重试），开关已回到宿主当前值。' : 'Save failed after retries; the switch is back to the host value.') : null,
			)
		}

		function FamNumInput(props: any) {
			const f = props.f
			const h = React.createElement
			const draft = React.useState(props.v === undefined || props.v === null ? '' : String(props.v))
			const v = draft[0], setV = draft[1]
			React.useEffect(function () { setV(props.v === undefined || props.v === null ? '' : String(props.v)) }, [props.v])
			return h('input', { type: 'number', min: f.min, max: f.max, step: f.step, value: v, disabled: !props.writable,
				style: { width: '96px', font: 'inherit', color: 'inherit', background: 'var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: '8px', padding: '4px 8px' },
				onChange: function (e: any) { setV(e.target.value) },
				onBlur: function () {
					if (v === '') return
					let n = Number(v)
					if (!isFinite(n)) return
					n = Math.round(n / (f.step || 1)) * (f.step || 1)
					if (f.min !== undefined) n = Math.max(f.min, n)
					if (f.max !== undefined) n = Math.min(f.max, n)
					void commitField(props.scope, f.k, n)
				} })
		}

		function FamStrInput(props: any) {
			const f = props.f
			const h = React.createElement
			const draft = React.useState(props.v === undefined || props.v === null ? '' : String(props.v))
			const v = draft[0], setV = draft[1]
			React.useEffect(function () { setV(props.v === undefined || props.v === null ? '' : String(props.v)) }, [props.v])
			return h('input', { type: f.kind === 'secret' ? 'password' : 'text', value: v, disabled: !props.writable,
				style: { width: '100%', font: 'inherit', color: 'inherit', background: 'var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: '8px', padding: '5px 10px', boxSizing: 'border-box' },
				onChange: function (e: any) { setV(e.target.value) },
				onBlur: function () { void commitField(props.scope, f.k, v) },
				onKeyDown: function (e: any) { if (e.key === 'Enter') { void commitField(props.scope, f.k, v) } } })
		}

		// 连接目标（links）：按行渲染启用开关 + 激活按钮（写 activeTargetId）。
		// 行内单字段的就位编辑：FamStrInput 的行级变体——本地草稿 + onBlur/Enter
		// 提交（每次整组 set 都是宿主一次 patch 落盘，禁止每键提交），提交走
		// onCommit 回调而非顶层字段。
		function FamRowInput(props: any) {
			const h = React.createElement
			const empty = props.v === undefined || props.v === null ? '' : String(props.v)
			const draft = React.useState(empty)
			const v = draft[0], setV = draft[1]
			React.useEffect(function () { setV(props.v === undefined || props.v === null ? '' : String(props.v)) }, [props.v])
			function commit() { if (v !== empty) props.onCommit(v) }
			return h('input', { type: 'text', value: v, disabled: !props.writable, placeholder: props.placeholder || '',
				style: { flex: '1 1 140px', minWidth: 0, font: 'inherit', fontSize: '12px', color: 'inherit', background: 'var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: '8px', padding: '3px 8px' },
				onChange: function (e: any) { setV(e.target.value) },
				onBlur: commit,
				onKeyDown: function (e: any) { if (e.key === 'Enter') { commit() } } })
		}

		// 连接目标（links）v2：启用 / 激活 / 就位编辑 / 探测 / 增删 / 排序。
		// 写回只有一条通道：整组 commitField(scope, 'links', next)（行级 volatile 写不存在），
		// 每个离散动作恰好一次 set。守卫规则在 ./fam-links（与宿主 sanitize/upsert
		// 同构）：ego-cli 单例、MAX_LINKS 上限、endpoint 轻校验——空/非法端点行能过
		// 设置写入，却会在宿主下次 resolve 时被 coerceLink 静默丢弃，必须写前挡住。
		function FamLinks(props: any) {
			const value = props.value
			const writable = props.writable
			const scope = props.scope
			const h = React.createElement
			const links = Array.isArray(value.links) ? value.links : []
			const cdpMode = typeof value.cdpMode === 'string' ? value.cdpMode : 'auto'
			// P1-B（T6）：两个储备槽 + 每行形态徽标。面板只投影路由真正会用的东西：
			// 空槽按 config 的规则从旧别名派生，写法一律迁到 split（写槽 + 清别名）。
			const rawActivation = {
				headed: typeof value.activeTargetIdHeaded === 'string' ? value.activeTargetIdHeaded : '',
				headless: typeof value.activeTargetIdHeadless === 'string' ? value.activeTargetIdHeadless : '',
				legacy: typeof value.activeTargetId === 'string' ? value.activeTargetId : '',
			}
			const activation = readActivation(links, rawActivation)
			const headedChoices = activationChoices(links, 'headed')
			const headlessChoices = activationChoices(links, 'headless')

			const errState = React.useState('')
			const errText = errState[0], setErrText = errState[1]
			const probeState = React.useState('')
			const probingId = probeState[0], setProbingId = probeState[1]
			const addLabelState = React.useState('')
			const addLabel = addLabelState[0], setAddLabel = addLabelState[1]
			const addEndpointState = React.useState('')
			const addEndpoint = addEndpointState[0], setAddEndpoint = addEndpointState[1]
			const addCliPathState = React.useState('')
			const addCliPath = addCliPathState[0], setAddCliPath = addCliPathState[1]
			const addLpPathState = React.useState('')
			const addLpPath = addLpPathState[0], setAddLpPath = addLpPathState[1]
			const addTabbitPathState = React.useState('')
			const addTabbitPath = addTabbitPathState[0], setAddTabbitPath = addTabbitPathState[1]
			const addObscuraPathState = React.useState('')
			const addObscuraPath = addObscuraPathState[0], setAddObscuraPath = addObscuraPathState[1]
			const addMoliPathState = React.useState('')
			const addMoliPath = addMoliPathState[0], setAddMoliPath = addMoliPathState[1]

			const btnStyle = { font: 'inherit', fontSize: '12px', cursor: writable ? 'pointer' : 'not-allowed', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', background: 'none', color: 'var(--dsw-alias-label-primary, inherit)', borderRadius: '8px', padding: '2px 8px', flex: '0 0 auto' }
			const badgeStyle = { fontSize: '10px', fontWeight: 600, letterSpacing: '.04em', flex: '0 0 auto', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))', borderRadius: '6px', padding: '0 5px', lineHeight: '16px' }
			const inputStyle = { font: 'inherit', fontSize: '12px', color: 'inherit', background: 'var(--dsw-alias-bg-module-platform, rgba(127,127,127,.08))', border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.35))', borderRadius: '8px', padding: '3px 8px' }

			const FORM_BADGE_KEY: Record<string, string> = { headed: 'formBadgeHeaded', headless: 'formBadgeHeadless', 'headless-shell': 'formBadgeShell' }
			function formBadgeStyle(form: string) {
				return { fontSize: '10px', fontWeight: 600, letterSpacing: '.04em', flex: '0 0 auto', borderRadius: '6px', padding: '0 5px', lineHeight: '16px',
					border: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))',
					color: form === 'headed' ? '#30d158' : form === 'headless-shell' ? '#ff9f0a' : 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))' }
			}
			// 一次选择 = 一次整组写：每个差异字段恰一次 set（宿主 inFlight/pending 合并）。
			function commitActivation(next: any) {
				const patch = patchFor(rawActivation, activation, next)
				for (let pi = 0; pi < patch.length; pi++) void commitField(scope, patch[pi].field, patch[pi].value)
			}
			function slotOptions(choices: any, value: any) {
				const opts = choices.map(function (c: any) {
					return h('option', { key: c.id, value: c.id, disabled: c.disabled }, c.label)
				})
				// 值不在可选集里（行被删/形态被覆盖）时补一个占位项，避免 select 显示首项冒充已选。
				if (value !== '' && !choices.some(function (c: any) { return c.id === value })) {
					opts.unshift(h('option', { key: '__stale', value: value }, value + ' · ' + wt('linksFormStale')))
				}
				return opts
			}
			function writeLinks(next: any) {
				commitField(scope, 'links', next).then(function (ok: any) {
					if (ok === false) setErrText(wt('linksWriteFailed'))
				}, function () { setErrText(wt('linksWriteFailed')) })
			}
			function limitText() { return wt('linksLimitReached', { n: MAX_LINKS }) }
			function addCdp() {
				if (!isValidEndpoint(addEndpoint)) { setErrText(wt('linksEndpointInvalid')); return }
				const res = addRow(links, buildCdpRow({ label: addLabel, endpoint: addEndpoint }))
				if (res.code) { setErrText(res.code === 'link-limit-reached' ? limitText() : wt('linksEndpointInvalid')); return }
				writeLinks(res.links)
				if (activation.headed === '' && activation.headless === '') {
					// 空序列的第一个目标入列即激活（无歧义）；后续行保持不自动激活。
					commitActivation(withRow(activation, res.links[res.links.length - 1]))
				}
				setAddLabel(''); setAddEndpoint(''); setErrText('')
			}
			function addCli() {
				const res = addRow(links, buildCliRow({ label: '', cliPath: addCliPath }))
				if (res.code) { setErrText(res.code === 'link-limit-reached' ? limitText() : wt('linksAddCliExists')); return }
				writeLinks(res.links)
				if (activation.headed === '' && activation.headless === '') {
					// 空序列的第一个目标入列即激活（无歧义）；后续行保持不自动激活。
					commitActivation(withRow(activation, res.links[res.links.length - 1]))
				}
				setAddCliPath(''); setErrText('')
			}
			function addLp() {
				const res = addRow(links, buildLpRow({ label: '', servePath: addLpPath }))
				if (res.code) { setErrText(res.code === 'link-limit-reached' ? limitText() : wt('linksAddLpExists')); return }
				writeLinks(res.links)
				if (activation.headed === '' && activation.headless === '') {
					// 空序列的第一个目标入列即激活（无歧义）；后续行保持不自动激活。
					commitActivation(withRow(activation, res.links[res.links.length - 1]))
				}
				setAddLpPath(''); setErrText('')
			}
			function addTabbit() {
				const res = addRow(links, buildTabbitRow({ label: '', cliPath: addTabbitPath }))
				if (res.code) { setErrText(res.code === 'link-limit-reached' ? limitText() : wt('linksAddTabbitExists')); return }
				writeLinks(res.links)
				if (activation.headed === '' && activation.headless === '') {
					commitActivation(withRow(activation, res.links[res.links.length - 1]))
				}
				setAddTabbitPath(''); setErrText('')
			}
			function addObscura() {
				const res = addRow(links, buildObscuraRow({ label: '', servePath: addObscuraPath }))
				if (res.code) {
					// 单例拒绝与上限拒绝必须分开报：把「已存在」说成「到上限了」
					// 会让用户去找一个不存在的限制。
					setErrText(res.code === 'link-limit-reached'
						? limitText()
						: res.code === 'obscura-already-exists'
							? wt('linksAddObscuraExists')
							: wt('linksAddObscuraExists'))
					return
				}
				writeLinks(res.links)
				if (activation.headed === '' && activation.headless === '') {
					commitActivation(withRow(activation, res.links[res.links.length - 1]))
				}
				setAddObscuraPath(''); setErrText('')
			}
			function addMoli() {
				const res = addRow(links, buildMoliRow({ label: '', servePath: addMoliPath }))
				if (res.code) {
					setErrText(res.code === 'link-limit-reached'
						? limitText()
						: res.code === 'moli-already-exists'
							? wt('linksAddMoliExists')
							: wt('linksAddMoliExists'))
					return
				}
				writeLinks(res.links)
				if (activation.headed === '' && activation.headless === '') {
					commitActivation(withRow(activation, res.links[res.links.length - 1]))
				}
				setAddMoliPath(''); setErrText('')
			}
			function removeOne(row: any) {
				const res = removeRow(links, row.id)
				writeLinks(res.links)
				// 删激活行 = 清空命中的那个储备，不顺延（先 links 后槽位；两次触发被
				// 宿主 inFlight/pending 合并，瞬态悬挂无害）。
				const removedId = res.removed && res.removed.id !== undefined ? res.removed.id : null
				if (removedId !== null) {
					commitActivation({ headed: activation.headed === removedId ? '' : activation.headed, headless: activation.headless === removedId ? '' : activation.headless, source: 'split' })
				}
			}
			function probeOne(row: any) {
				if (probingId !== '' || !isValidEndpoint(row.endpoint)) return
				setProbingId(row.id); setErrText('')
				postJson('/bcdp/api/cdp-probe', { endpoint: row.endpoint })
					.then(function (data: any) {
						const outcome = data && data.value && data.value.outcome
							? data.value.outcome
							: { ok: false, code: 'probe-failed', message: 'no outcome' }
						// Lightpanda backend — persist the recognized engine with the probe state.
						if (outcome && outcome.engine === undefined && outcome.ok === true) outcome.engine = 'chrome'
						writeLinks(applyProbe(links, row.id, outcome, Date.now()))
					})
					.catch(function (error: any) {
						writeLinks(applyProbe(links, row.id, { ok: false, code: 'probe-failed', message: String((error && error.message) || error) }, Date.now()))
					})
					.then(function () { setProbingId('') })
			}
			// 受管本机浏览器固定行（LOCAL）：显性化本地唤起——激活 = cdpMode=local，
			// 勾选 = allowLocalFallback（auto 回落许可）。固定列在序列末尾，不可
			// 删除/排序，也无探测（本地未启动就没有端点）。
			const localActive = cdpMode === 'local'
			const localRow = h('div', { key: 'fam-links-local', style: { borderTop: '1px dashed var(--dsw-alias-border-l2, rgba(127,127,127,.18))', padding: '6px 0', display: 'grid', gap: '4px' } },
				h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
					h(FamSwitch, { checked: value.allowLocalFallback === true, writable: writable,
						title: wt('linksLocalEnableHint'),
						onToggle: function (next: boolean) { void commitField(scope, 'allowLocalFallback', next) } }),
					h('span', { style: badgeStyle }, 'LOCAL'),
					h('span', { style: { fontSize: '13px', color: 'var(--dsw-alias-label-primary, inherit)', flex: '1 1 120px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, wt('linksLocalRow')),
					localActive
						? h('span', { style: { fontSize: '11px', color: '#30d158', flex: '0 0 auto' } }, wt('linksActive'))
						: h('button', { type: 'button', disabled: !writable, style: btnStyle,
							onClick: function () { void commitField(scope, 'cdpMode', 'local') } },
							wt('linksActivate'))))
			// first=true（置顶）：块顶不再画分隔线，避免分节最上方出现无意义横线。
			const linksHeadStyle = props.first === true
				? { paddingTop: '0', display: 'grid', gap: '4px' }
				: { borderTop: '1px solid var(--dsw-alias-border-l2, rgba(127,127,127,.25))', paddingTop: '6px', display: 'grid', gap: '4px' }
			return h('div', { style: linksHeadStyle },
				h('div', { style: { fontSize: '12px', fontWeight: 600, color: 'var(--dsw-alias-label-secondary, rgba(127,127,127,.9))', padding: '2px 0 4px' } },
					wt('linksTitle')),
				// 两个激活下拉：有窗 / 无窗各自储备。空储备 = 该形态无目标，绝不回借另一形态。
				h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
					h('span', { style: { fontSize: '11px', fontWeight: 600, color: '#30d158', flex: '0 0 auto' } }, wt('linksFormHeaded')),
					h('select', { value: activation.headed, disabled: !writable, title: wt('linksFormHint'), style: inputStyle,
						onChange: function (e: any) { commitActivation(withReservation(activation, 'headed', e.target.value)) } },
						h('option', { value: '' }, wt('linksFormUnset')),
						slotOptions(headedChoices, activation.headed)),
					headedChoices.length === 0 ? h('span', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))' } }, wt('linksFormNoTarget')) : null,
					h('span', { style: { fontSize: '11px', fontWeight: 600, color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.85))', flex: '0 0 auto' } }, wt('linksFormHeadless')),
					h('select', { value: activation.headless, disabled: !writable, title: wt('linksFormHint'), style: inputStyle,
						onChange: function (e: any) { commitActivation(withReservation(activation, 'headless', e.target.value)) } },
						h('option', { value: '' }, wt('linksFormUnset')),
						slotOptions(headlessChoices, activation.headless)),
					headlessChoices.length === 0 ? h('span', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))' } }, wt('linksFormNoTarget')) : null,
					h('span', { style: badgeStyle, title: wt('linksFormHint') }, wt(activation.source === 'split' ? 'linksFormSplit' : 'linksFormLegacy'))),
				links.length === 0
					? h('div', { style: { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.8))', padding: '2px 0' } },
						wt('linksEmpty'))
					: links.map(function (row: any, idx: any) {
						const isCli = row.kind === 'ego-cli'
						const isLp = row.kind === 'lightpanda'
						const isTabbit = row.kind === 'tabbit-cli'
						const isObscura = row.kind === 'obscura'
						const isMoli = row.kind === 'moli'
						// 双储备：任一条储备点名该行即为「已激活」（同一行可以同时占据两条）。
						const isActive = row.id !== undefined && (row.id === activation.headed || row.id === activation.headless)
						let probeBadge: any = null
						if (row.probeStatus === 'ok' || row.probeStatus === 'error') {
							probeBadge = h('span', { title: row.probeError || row.probeCode || '',
								style: { fontSize: '11px', flex: '0 0 auto', color: row.probeStatus === 'ok' ? '#30d158' : '#ff453a' } },
								wt(row.probeStatus === 'ok' ? 'linksProbeOk' : 'linksProbeFail')
								+ (row.probeStatus === 'ok' && row.probeLatencyMs ? ' · ' + row.probeLatencyMs + 'ms' : ''))
						}
						return h('div', { key: row.id || idx, style: { borderTop: '1px dashed var(--dsw-alias-border-l2, rgba(127,127,127,.18))', padding: '6px 0', display: 'grid', gap: '4px' } },
							h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
								h(FamSwitch, { checked: row.enabled === true, writable: writable,
									title: wt('linksEnabled'),
									onToggle: function (next: boolean) { writeLinks(updateRow(links, row.id, { enabled: next })) } }),
								h('span', { style: badgeStyle }, isCli ? 'CLI' : isLp ? wt('badgeLpHeadless') : isTabbit ? 'TABBIT' : isMoli ? wt('badgeMoli') : isObscura ? wt('badgeObscuraHeadless') : 'CDP'),
								// 形态徽标：这一行**能**服侍哪种形态（推导 + 显式覆盖），路由只认这个集合。
								formsOfRow(row).map(function (form: any) {
									return h('span', { key: form, style: formBadgeStyle(form), title: wt('linksFormHint') }, wt(FORM_BADGE_KEY[form]))
								}),
								h(FamRowInput, { v: row.label || '', writable: writable, placeholder: wt('linksLabel'),
									onCommit: function (v: any) { writeLinks(updateRow(links, row.id, { label: v })) } }),
								probeBadge,
								isActive
									? h('span', { style: { fontSize: '11px', color: '#30d158', flex: '0 0 auto' } }, wt('linksActive'))
									: h('button', { type: 'button', disabled: !writable || row.enabled === false,
										title: row.enabled === false ? wt('linksDisabledHint') : undefined, style: btnStyle,
										onClick: function () {
											// 激活 = 该行能服侍的每条储备都指向它（只能服侍一条的，另一条保留原值）。
											commitActivation(withRow(activation, row))
											// 从受管本地切回目标序列：local 模式无视激活项，不同步模式就是点了没反应。
											if (cdpMode === 'local') { void commitField(scope, 'cdpMode', 'auto') }
										} },
										wt('linksActivate'))),
							h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
								h(FamRowInput, { v: (isCli || isTabbit ? row.cliPath : (isLp || isObscura || isMoli) ? row.servePath : row.endpoint) || '', writable: writable,
									placeholder: isCli ? wt('linksCliPathHint') : isTabbit ? wt('linksTabbitPathHint') : isObscura ? wt('linksObscuraPathHint') : isMoli ? wt('linksMoliPathHint') : isLp ? wt('linksLpPathHint') : wt('linksEndpointHint'),
									onCommit: function (v: any) {
										if (isCli || isTabbit) { writeLinks(updateRow(links, row.id, { cliPath: v })); return }
										if (isLp || isObscura || isMoli) { writeLinks(updateRow(links, row.id, { servePath: v })); return }
										if (!isValidEndpoint(v)) { setErrText(wt('linksEndpointInvalid')); return }
										writeLinks(updateRow(links, row.id, { endpoint: v }))
									} }),
								// v1.7.1-rc.5: the 「使用内置 harness」 toggle is GONE — the
								// native ego CLI has no taskSpaces facade, so OFF could only ever
								// produce `taskSpaces is not defined` on every call. The host now
								// always injects the harness (and the probe auto-drops the flag
								// for CLIs that reject it), so there is nothing left to switch.
								!isCli && !isLp && !isTabbit && !isObscura && !isMoli ? h('button', { type: 'button', disabled: !writable || probingId === row.id, style: btnStyle,
									onClick: function () { probeOne(row) } },
									probingId === row.id ? wt('linksProbing') : wt('linksProbe')) : null,
								h('button', { type: 'button', disabled: !writable || idx === 0, title: wt('linksMoveUp'), style: btnStyle,
									onClick: function () { writeLinks(moveRow(links, row.id, -1)) } }, '↑'),
								h('button', { type: 'button', disabled: !writable || idx === links.length - 1, title: wt('linksMoveDown'), style: btnStyle,
									onClick: function () { writeLinks(moveRow(links, row.id, 1)) } }, '↓'),
								h('button', { type: 'button', disabled: !writable, title: wt('linksRemove'), style: btnStyle,
									onClick: function () { removeOne(row) } }, '✕'),
								(isCli || isLp || isTabbit || isObscura || isMoli) && cdpMode === 'remote'
									? h('span', { style: { fontSize: '11px', color: '#ff9f0a', flex: '1 1 100%' } }, wt(isCli || isTabbit ? 'linksCliRemoteWarn' : 'linksLpRemoteWarn'))
									: null,
								isLp ? h('span', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))', flex: '1 1 100%' } }, wt('linksLpHeadlessHint'))
									: null,
								isMoli
									? h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 100%' } },
										h(FamRowInput, { v: row.storageDir || '', writable: writable, placeholder: wt('linksMoliStorageHint'),
											onCommit: function (v: any) { writeLinks(updateRow(links, row.id, { storageDir: v })) } }),
										h('select', { value: row.layout || 'mock', disabled: !writable, title: wt('linksMoliLayout'),
											style: inputStyle,
											onChange: function (e: any) { writeLinks(updateRow(links, row.id, { layout: e.target.value })) } },
											h('option', { value: 'mock' }, wt('linksMoliLayoutMock')),
											h('option', { value: 'lazy' }, wt('linksMoliLayoutLazy')),
											h('option', { value: 'realtime' }, wt('linksMoliLayoutRealtime'))),
										h('span', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))', flex: '1 1 100%' },
											title: wt('linksMoliLayoutHint') },
											(row.layout || 'mock') === 'mock' ? wt('linksMoliLayoutHint') : wt('linksMoliNoDownload')))
									: null,
								isObscura
									? h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flex: '1 1 100%' } },
										h(FamRowInput, { v: row.storageDir || '', writable: writable, placeholder: wt('linksObscuraStorageHint'),
											onCommit: function (v: any) { writeLinks(updateRow(links, row.id, { storageDir: v })) } }),
										h(FamSwitch, { checked: row.stealth !== false, writable: writable, title: wt('linksObscuraStealth'),
											onToggle: function (next: boolean) { writeLinks(updateRow(links, row.id, { stealth: next })) } }),
										h('span', { style: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary, rgba(127,127,127,.7))' } }, wt('linksObscuraStealth')))
									: null))
					}),
				localRow,
				h('div', { style: { display: 'grid', gap: '6px', paddingTop: '4px' } },
					h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
						h('input', { type: 'text', value: addLabel, disabled: !writable || isFull(links), placeholder: wt('linksLabel'),
							style: Object.assign({ width: '96px' }, inputStyle),
							onChange: function (e: any) { setAddLabel(e.target.value) } }),
						h('input', { type: 'text', value: addEndpoint, disabled: !writable || isFull(links), placeholder: wt('linksEndpointHint'),
							style: Object.assign({ flex: '1 1 160px', minWidth: 0 }, inputStyle),
							onChange: function (e: any) { setAddEndpoint(e.target.value) },
							onKeyDown: function (e: any) { if (e.key === 'Enter') { addCdp() } } }),
						h('button', { type: 'button', disabled: !writable || isFull(links),
							title: isFull(links) ? limitText() : undefined, style: btnStyle, onClick: addCdp }, wt('linksAddCdp'))),
					h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
						h('input', { type: 'text', value: addCliPath, disabled: !writable || isFull(links) || hasCliLink(links),
							placeholder: wt('linksCliPathHint'),
							style: Object.assign({ flex: '1 1 160px', minWidth: 0 }, inputStyle),
							onChange: function (e: any) { setAddCliPath(e.target.value) },
							onKeyDown: function (e: any) { if (e.key === 'Enter') { addCli() } } }),
h('button', { type: 'button', disabled: !writable || isFull(links) || hasCliLink(links),
							title: hasCliLink(links) ? wt('linksAddCliExists') : (isFull(links) ? limitText() : undefined),
							style: btnStyle, onClick: addCli }, wt('linksAddCli'))),
						h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
							h('input', { type: 'text', value: addLpPath, disabled: !writable || isFull(links) || hasLpLink(links),
								placeholder: wt('linksLpPathHint'),
								style: Object.assign({ flex: '1 1 160px', minWidth: 0 }, inputStyle),
								onChange: function (e: any) { setAddLpPath(e.target.value) },
								onKeyDown: function (e: any) { if (e.key === 'Enter') { addLp() } } }),
							h('button', { type: 'button', disabled: !writable || isFull(links) || hasLpLink(links),
								title: hasLpLink(links) ? wt('linksAddLpExists') : (isFull(links) ? limitText() : undefined),
								style: btnStyle, onClick: addLp }, wt('linksAddLp'))),
					h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
						h('input', { type: 'text', value: addTabbitPath, disabled: !writable || isFull(links) || hasTabbitLink(links),
							placeholder: wt('linksTabbitPathHint'),
							style: Object.assign({ flex: '1 1 160px', minWidth: 0 }, inputStyle),
							onChange: function (e: any) { setAddTabbitPath(e.target.value) },
							onKeyDown: function (e: any) { if (e.key === 'Enter') { addTabbit() } } }),
						h('button', { type: 'button', disabled: !writable || isFull(links) || hasTabbitLink(links),
							title: hasTabbitLink(links) ? wt('linksAddTabbitExists') : (isFull(links) ? limitText() : undefined),
							style: btnStyle, onClick: addTabbit }, wt('linksAddTabbit'))),
					h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
						h('input', { type: 'text', value: addObscuraPath, disabled: !writable || isFull(links) || hasObscuraLink(links),
							placeholder: wt('linksObscuraPathHint'),
							style: Object.assign({ flex: '1 1 160px', minWidth: 0 }, inputStyle),
							onChange: function (e: any) { setAddObscuraPath(e.target.value) },
							onKeyDown: function (e: any) { if (e.key === 'Enter') { addObscura() } } }),
						h('button', { type: 'button', disabled: !writable || isFull(links) || hasObscuraLink(links),
							title: hasObscuraLink(links) ? wt('linksAddObscuraExists') : (isFull(links) ? limitText() : undefined),
							style: btnStyle, onClick: addObscura }, wt('linksAddObscura'))),
					h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
						h('input', { type: 'text', value: addMoliPath, disabled: !writable || isFull(links) || hasMoliLink(links),
							placeholder: wt('linksMoliPathHint'),
							style: Object.assign({ flex: '1 1 160px', minWidth: 0 }, inputStyle),
							onChange: function (e: any) { setAddMoliPath(e.target.value) },
							onKeyDown: function (e: any) { if (e.key === 'Enter') { addMoli() } } }),
						h('button', { type: 'button', disabled: !writable || isFull(links) || hasMoliLink(links),
							title: hasMoliLink(links) ? wt('linksAddMoliExists') : (isFull(links) ? limitText() : undefined),
							style: btnStyle, onClick: addMoli }, wt('linksAddMoli'))),
					errText ? h('div', { style: { fontSize: '11px', color: '#ff453a' } }, errText) : null))
		}

		function apply(ctx: any) {
		// ── Watch panel: sidebar tab & floating watch ─────────────────────
		// Per-surface isolation: any single mount may throw on a given host line
		// (absent service/slot variants) — on 0.1.x cordis surfaces that throw
		// inside apply take every later mount down with them, so each one is
		// isolated and failures degrade to a console.warn only.
		const mounts: Array<[string, (c: any) => void]> = [
			['own settings section', mountOwnSettingsSection],
			['settings section icon', mountSettingsSectionIcon],
			['gen-1 settings gear', mountGen1SettingsGear],

			['picks dock', mountPicksDockCard],
			['picks badge', mountPicksBadge],
		]
		for (let mi = 0; mi < mounts.length; mi++) {
			try {
				mounts[mi][1](ctx)
			} catch (e: any) {
				console.warn('[dsh-browser-cdp] mount failed:', mounts[mi][0], e && e.message ? e.message : String(e))
			}
		}
		// ── Sidebar binding + floating fallback, driven by ONE reconcile loop ──
		// betterSidebar is an OPTIONAL service and is intentionally absent from the
		// static inject list (see its declaration above): on hosts without
		// dsh-better-sidebar the module loader would otherwise keep this row
		// pending forever and block the whole web boot (issue #29, reproduced on
		// DSH 0.1.2-rc.1).
		//
		//   - service bound → floating watch torn down, tab mounted on that service
		//   - no service    → sidebar tab released, floating watch mounted back
		//
		// Every betterSidebar arrival is observed through ctx.inject(['betterSidebar'])
		// (fires immediately when the service already exists, and again for every
		// replacement — HMR / plugin update re-provides it). The tab registration
		// lives on that inject scope, so withdrawal disposes it and restores the
		// floating watch; a new service rebinds instead of stranding an old tab.
		let disposeFloating: any = null
		let boundSidebar: any = null
		let boundTabDispose: any = null
		let watchDisposed = false

		const mountFloatingIfNeeded = () => {
			if (watchDisposed || boundSidebar !== null || disposeFloating !== null) return
			try {
				disposeFloating = mountFloatingWatch(ctx)
			} catch (e: any) {
				disposeFloating = null
				console.warn('[dsh-browser-cdp] floating watch mount failed:', e && e.message ? e.message : String(e))
			}
		}
		const teardownFloating = () => {
			const dispose = disposeFloating
			disposeFloating = null
			if (typeof dispose === 'function') {
				try { dispose() } catch (e: any) {
					console.warn('[dsh-browser-cdp] floating watch dispose failed:', e && e.message ? e.message : String(e))
				}
			}
		}
		/** Identity-guarded release of the currently bound sidebar tab. */
		const releaseSidebarBinding = (service?: any) => {
			if (service !== undefined && boundSidebar !== service) return
			const dispose = boundTabDispose
			boundTabDispose = null
			boundSidebar = null
			if (typeof dispose === 'function') {
				try { dispose() } catch (e: any) {
					console.warn('[dsh-browser-cdp] sidebar tab dispose failed:', e && e.message ? e.message : String(e))
				}
			}
		}
		const bindSidebar = (sidebarCtx: any, svc: any): boolean => {
			if (!svc || typeof svc.registerTab !== 'function') return false
			if (boundSidebar === svc) { teardownFloating(); return true }
			if (boundSidebar !== null) releaseSidebarBinding()
			teardownFloating()
			let disposeTab: any
			try {
				disposeTab = mountSidebarTab(sidebarCtx || ctx, svc)
			} catch (e: any) {
				disposeTab = null
				console.warn('[dsh-browser-cdp] sidebar tab mount failed:', e && e.message ? e.message : String(e))
				mountFloatingIfNeeded()
				return false
			}
			boundSidebar = svc
			boundTabDispose = disposeTab
			return true
		}
		const releaseBarScope = (svc: any) => {
			if (boundSidebar !== svc) return
			releaseSidebarBinding(svc)
			mountFloatingIfNeeded()
		}

		// Root unload cleanup: release whichever surface is still live.
		ctx.effect(() => () => {
			watchDisposed = true
			releaseSidebarBinding()
			teardownFloating()
		}, 'dsh-browser-cdp watch panel')

		// Initial surface hint: only used to avoid mounting the floating panel when
		// the service is already present at apply (Cordis fires the inject callback
		// synchronously right below). It is NOT an adoption path.
		let serviceAtApply: any
		try { serviceAtApply = typeof ctx.get === 'function' ? ctx.get('betterSidebar') : undefined } catch (e) { serviceAtApply = undefined }
		if (!serviceAtApply || typeof serviceAtApply.registerTab !== 'function') mountFloatingIfNeeded()

		if (typeof ctx.inject === 'function') {
			ctx.inject(['betterSidebar'], function (sidebarCtx: any) {
				let svc: any
				try { svc = typeof sidebarCtx.get === 'function' ? sidebarCtx.get('betterSidebar') : sidebarCtx.betterSidebar } catch (e) { svc = undefined }
				if (!svc) { try { svc = sidebarCtx && sidebarCtx.betterSidebar } catch (e) { svc = undefined } }
				if (!svc || typeof svc.registerTab !== 'function') return
				if (!bindSidebar(sidebarCtx, svc)) return
				const cleanup = function () { releaseBarScope(svc) }
				if (sidebarCtx && typeof sidebarCtx.effect === 'function') {
					sidebarCtx.effect(function () { return cleanup }, 'dsh-browser-cdp sidebar tab')
				}
				return cleanup
			})
		}
	}

	// ── Floating watch panel (vanilla DOM, fallback when no sidebar) ────────
	// This is the original self-contained overlay: a draggable FAB + pop-out
	// panel. Kept verbatim for the no-sidebar path; the sidebar Tab path uses
	// the React EgoBrowserTab component + LivePreviewController instead.
	function mountFloatingWatch(ctx: any) {
		// Guard: skip if already mounted (apply() may fire multiple times).
		if (document.getElementById('dsh-ego-fab') !== null) return () => {}
				const style = document.createElement('style')
				style.textContent = PANEL_CSS
				document.head.appendChild(style)

				const panel = document.createElement('div')
				panel.id = 'dsh-ego-panel'
				panel.hidden = true
				panel.innerHTML = `
					<div id="dsh-ego-head">
						<span class="dsh-ego-grip" title="${wt('dragHint')}">${ICON_GRIP}</span>
						<span id="dsh-ego-title">${ICON_GLOBE}<span id="dsh-ego-title-label" style="margin-left:6px;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${wt('title')}</span><span id="dsh-ego-ver" style="margin-left:6px;font-size:10px;opacity:.5;flex-shrink:0;">v${CLIENT_BUILD}</span><span id="dsh-ego-action" hidden style="margin-left:8px;flex-shrink:0;display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;font-size:10.5px;background:rgba(77,107,254,.14);color:var(--dsw-alias-label-primary,#4d6bfe);border:1px solid rgba(77,107,254,.32);"></span></span>
						<button id="dsh-ego-refresh" class="dsh-ego-iconbtn" title="${wt('refresh')}">${ICON_REFRESH}</button>
						<button id="dsh-ego-historybtn" class="dsh-ego-iconbtn off" title="${wt('historyShow')}">${ICON_CLOCK}</button>
						<button id="dsh-ego-close" class="dsh-ego-iconbtn" title="${wt('settingsHide')}">${ICON_CLOSE}</button>
					</div>
					<div id="dsh-ego-tabs"></div>
					<div id="dsh-ego-login">
						<span class="dsh-ego-login-txt" id="dsh-ego-login-txt">${wt('loginTitle', { where: wt('whereGeneric') })}</span>
						<button id="dsh-ego-login-btn" class="dsh-ego-login-btn" type="button">${wt('loginBtn')}</button>
						<span class="dsh-ego-login-note" id="dsh-ego-login-note"></span>
						<button class="dsh-ego-dismiss" type="button" title="${wt('loginDismiss')}" data-dismiss="login">×</button>
					</div>
					<div id="dsh-ego-captcha">
						<span class="dsh-ego-captcha-txt"><b>${wt('captchaTitle')}</b> — <span id="dsh-ego-captcha-hint">${wt('captchaHint', { where: wt('whereGeneric') })}</span></span>
						<span class="dsh-ego-captcha-kind" id="dsh-ego-captcha-kind"></span>
						<button class="dsh-ego-dismiss" type="button" title="${wt('captchaDismiss')}" data-dismiss="captcha">×</button>
					</div>
					<div id="dsh-ego-handoff">
						<span class="dsh-ego-handoff-txt" id="dsh-ego-handoff-txt"></span>
						<button id="dsh-ego-handoff-btn" class="dsh-ego-handoff-btn" type="button"></button>
					</div>
					<div id="dsh-ego-support"><span class="dsh-ego-support-txt" id="dsh-ego-support-txt"></span></div>
					<div id="dsh-ego-cols">
						<div class="dsh-ego-maincol">
							<div id="dsh-ego-body"></div>
						</div>
						<aside id="dsh-ego-history">
							<div id="dsh-ego-historyhead">${ICON_CLOCK} ${wt('history')}</div>
							<div id="dsh-ego-historylist"></div>
						</aside>
					</div>
					<div class="dsh-ego-off">${wt('liveView')} · ${wt('realtime')} · ${ICON_CLOCK} ${wt('historyShow')}</div>
				`

				const fab = document.createElement('button')
				fab.id = 'dsh-ego-fab'
				fab.type = 'button'
				fab.title = wt('fabTitle')
				fab.textContent = ''
				fab.innerHTML = `${ICON_GLOBE}<span class="dsh-ego-dot"></span>`

				const body = panel.querySelector('#dsh-ego-body')
				const titleEl = panel.querySelector('#dsh-ego-title')
				const refreshBtn = panel.querySelector('#dsh-ego-refresh')
				if (refreshBtn !== null) {
					refreshBtn.addEventListener('click', () => {
						// Ask the host for a fresh view of the active object (read-only on
						// tabbit, an attach pass on cdp), then re-read spaces. `refresh`
						// is declared later in this closure but only runs on click.
						void (async () => {
							try {
								// The answer is advisory (which branch ran, how many tabs); the
								// panel re-reads spaces right after, so nothing to merge here.
								await fetch(SYNC_ROUTE, { method: 'POST', cache: 'no-store' })
							} catch { /* offline: the plain refresh below still runs */ }
							refresh()
						})()
					})
				}
				const closeBtn = panel.querySelector('#dsh-ego-close')
				const historyBtn = panel.querySelector('#dsh-ego-historybtn')
				const historyEl = panel.querySelector('#dsh-ego-history')
				const historyList = panel.querySelector('#dsh-ego-historylist')
				const tabsEl = panel.querySelector('#dsh-ego-tabs')
				const loginEl = panel.querySelector('#dsh-ego-login')
				const loginTxt = panel.querySelector('#dsh-ego-login-txt')
				const loginBtn = panel.querySelector('#dsh-ego-login-btn')
				const loginNote = panel.querySelector('#dsh-ego-login-note')
				const captchaEl = panel.querySelector('#dsh-ego-captcha')
				const handoffEl = panel.querySelector('#dsh-ego-handoff')
				const handoffTxtEl = panel.querySelector('#dsh-ego-handoff-txt')
				// Typed as the real element: `hidden` / `title` / `onclick` do not exist
				// on bare Element (tsconfig.client.json has no DOM-lib fuzzy fallback).
				const handoffBtnEl = panel.querySelector<HTMLButtonElement>('#dsh-ego-handoff-btn')
				const supportEl = panel.querySelector('#dsh-ego-support')
				const supportTxtEl = panel.querySelector('#dsh-ego-support-txt')
				const captchaKindEl = panel.querySelector('#dsh-ego-captcha-kind')
				const captchaHintEl = panel.querySelector('#dsh-ego-captcha-hint')
				const FLUSH_ROUTE = bcdpRoute('/api/bcdp/flush')
				// Panel ⟳ = "sync the active object now". Until 1.9.22 the header
				// button had NO handler at all, so after a host restart the panel
				// stayed empty until a tool call created a task.
				const SYNC_ROUTE = bcdpRoute('/api/bcdp/sync')
				// 接管/交还：与侧栏面板同一条路由、同一个租约（host 侧单例）。
				const HANDOFF_PANEL_ROUTE = bcdpRoute('/api/bcdp/handoff')
				// Per-object capture: frames used to follow only the ACTIVE tab, so a
				// tab that was never active stayed on "暂无截图" forever.
				const CAPTURE_ROUTE = bcdpRoute('/api/bcdp/capture')
				const captureTab = (targetId: string): Promise<Response | null> => fetch(CAPTURE_ROUTE, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					cache: 'no-store',
					body: JSON.stringify({ targetId }),
				}).catch((): null => null)
				// Version self-heal. DSH serves plugin modules from a URL whose `rev`
				// does not change with file contents, so an upgraded host can keep an
				// old bundle cached. Compare with the host once per mount and reload
				// exactly once per target build (sessionStorage guard = no loop).
				// The handshake also LOGS this build on the host: that line is the
				// out-of-band proof of which bundle the panel really runs.
				void fetchBcdp('/api/bcdp/hello', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					cache: 'no-store',
					body: JSON.stringify({ build: CLIENT_BUILD }),
				})
					.then((res) => res.json())
					.then((data) => {
						const hostBuild = data && typeof data.hostBuild === 'string' ? data.hostBuild : ''
						if (hostBuild === '' || hostBuild === CLIENT_BUILD) return
						const key = 'bcdp:reloaded-for'
						if (window.sessionStorage.getItem(key) === hostBuild) return
						window.sessionStorage.setItem(key, hostBuild)
						window.location.reload()
					})
					.catch(() => { /* offline / unauth: stay on this bundle */ })

				// Guide strips that the user can dismiss (×). Once closed in this
				// panel lifecycle they stay closed, so they never permanently eat
				// vertical space above the main view.
				const dismissedGuides: Record<string, boolean> = { login: false, captcha: false }
				const bindGuideDismiss = (which: any, el: any) => {
					const btn = el && el.querySelector('[data-dismiss="' + which + '"]')
					if (!btn) return
					btn.addEventListener('click', () => {
						dismissedGuides[which] = true
						el.classList.remove('show')
					})
				}
				bindGuideDismiss('login', loginEl)
				bindGuideDismiss('captcha', captchaEl)

				// Title keeps a leading globe icon; update only the label span by id, so
				// the icon survives and the live action pill is never overwritten.
				const setTitle = (text: any) => {
					const label = titleEl.querySelector('#dsh-ego-title-label')
					if (label) label.textContent = text
				}

				let disposed = false
				let liveCount = 0
				let historyOpen = false
				// Cache of the most recent spaces payload, so the preview "back"
				// control can restore the list synchronously and reliably instead
				// of depending on a fresh network round-trip (which may hang when
				// the worker/host is transiently unreachable).
				let lastList: any[] = []
				// Which connection target the panel is looking at ({kind,label,engine}),
				// reported by /api/bcdp/spaces. Drives the login / captcha copy.
				let panelLink: any = null
				// 全模式 (every tab gets a picture) vs 仅激活 (one). Host-owned; mirrored here.
				let trackAll = false

				// Toggle the history drawer (side panel).
				const setHistory = (open: any) => {
					historyOpen = open
					historyEl.classList.toggle('open', open)
					panel.classList.toggle('open-drawer', open)
					historyBtn.classList.toggle('off', !open)
					;(historyBtn as HTMLElement).title = open ? wt('historyHide') : wt('historyShow')
					if (open) renderHistory(lastList)
				}

				// ---- History drawer: list every page, oldest -> newest ----
				const renderHistory = (spaces: any) => {
					historyList.innerHTML = ''
					const list = Array.isArray(spaces) ? [...spaces].sort((a, b) => (a.lastActive ?? 0) - (b.lastActive ?? 0)) : []
					if (list.length === 0) {
						historyList.innerHTML = `<div class="dsh-ego-hnone">${wt('noHistory')}</div>`
						return
					}
					for (const s of list) {
						const item = document.createElement('div')
						item.className = 'dsh-ego-hitem'
						const thumbSrc = frameCache.get(s.targetId)
						const thumb = thumbSrc
							? `<img class="dsh-ego-hthumb" src="${thumbSrc}" alt="">`
							: `<div class="dsh-ego-hthumb"></div>`
						const active = s.targetId === currentActiveId
						item.innerHTML = `${thumb}
							<div class="dsh-ego-hinfo">
								<div class="dsh-ego-htitle">${escapeHtml(s.title || (s.url || wt('newTab')))}</div>
								<div class="dsh-ego-hurl">${escapeHtml(s.url || '(about:blank)')}</div>
								${active ? '<div class="dsh-ego-hactive">● ' + wt('current') + '</div>' : ''}
							</div>
							<button class="dsh-ego-hat" type="button" title="${escapeHtml(wt('atQuote'))}">@</button>`
						item.addEventListener('click', () => openPreview(s))
						const hatBtn = item.querySelector('.dsh-ego-hat')
						if (hatBtn) hatBtn.addEventListener('click', (ev: any) => {
							ev.stopPropagation()
							hatBtn.classList.add('busy')
							deliverTabReport(ctx, s).then((r: any) => {
								hatBtn.classList.remove('busy')
								if (r && r.ok) { hatBtn.classList.add('done'); setTimeout(() => hatBtn.classList.remove('done'), 1200) }
								else { hatBtn.classList.add('err'); setTimeout(() => hatBtn.classList.remove('err'), 1500); console.warn('dsh-browser-cdp: tab anchor report failed', r && r.code) }
							}).catch(() => { hatBtn.classList.remove('busy') })
						})
						historyList.appendChild(item)
					}
				}

				// "pinned" = the user clicked a history entry and the main view is
				// now locked to that page. null = live view (auto-follows the
				// agent's current active page). Polling must NOT overwrite a
				// pinned view, or it would snap back to live every poll tick.
				let pinned: any = null
				// Which page is "current" (the live one shown in the main view).
				let currentActiveId: any = null
				// The page the AGENT is actually on — the browser's MRU-active tab,
				// reported by the worker as `active: true` in the spaces payload.
				// Distinct from currentActiveId (what the user is viewing): gating
				// auto-follow on agentActiveId stops a background repainting tab
				// (video/animation) from hijacking the view.
				let agentActiveId: any = null
				// selectedTabId = the tab the user last clicked on the tab bar. When
				// set to a live tab, the main view shows that tab (and sticks with
				// it across polls) instead of auto-following the agent's newest page.
				let selectedTabId: any = null
				// Zoom/pan state for the main live image, persisted across renders
				// so a re-render (poll refresh) keeps the user's zoom & position.
				let zoomState = { scale: 1, tx: 0, ty: 0 }
				// ── realtime SSE frame pipeline ──
				// frameCache: targetId -> dataURL of the newest JPEG that arrived
				// over the stream. liveImg: the <img> currently in the main view,
				// so a frame event for the shown tab swaps its src in place without
				// tearing down the zoom/pan state.
				const frameCache = new Map()
				let pickBtnEl: any = null
				let pickUrlLine: any = null
				let liveImg: any = null
				let liveImgTargetId: any = null
				// 1s ticker that decides whether the live view must be labelled
				// stale (no SSE event fires for the ABSENCE of frames).
				let staleTicker: any = null
				// T5.17 — the floating window's pick control. Lives at closure
				// scope so it survives renderLiveMain re-renders; its status is
				// echoed on the URL line, the same surface hints use.
				const pickCtl = createPickControl(function (pick: any, message: any) {
					if (pickUrlLine) pickUrlLine.textContent = message || ''
					if (pickBtnEl) {
						pickBtnEl.textContent = pick === 'failed' ? wt('pickFailed') : pick === 'on' ? wt('picking') : wt('pickMode')
						pickBtnEl.classList.toggle('dsh-ego-pick-on', pick === 'on')
						// 失败详情（worker 的 code/message）挂到 hover，别再只有一句泛化文案。
						pickBtnEl.title = pick === 'failed' ? (message || '') : ''
					}
				}, function (el: any, a: any) { return deliverPickToConversation(ctx, el, a) })
				// rAF-coalesced live-frame flush: newest frame is applied at display
				// cadence instead of decoding every source frame (bounds CPU under
				// an uncapped screencast).
				let pendingLiveFrame: any = null
				let liveFlushRaf: any = null
				// pageMeta: targetId -> { url, title }, kept authoritative for the
				// auto-follow path. Polled /api/bcdp/spaces data lags the SSE frame
				// stream, so a brand-new page (frame-first, list-later) would never
				// be findable in lastList in time to follow it. We merge updates
				// from both sources here and follow from this map instead.
				const pageMeta = new Map()
				// M5/M6 — 谁在驱动这个 tab。唯一来源是 host 的 `focus` 事件（工具结果带
				// sessionId，人手点选不带）。随 spaces 的 live ids 剪枝、不落 localStorage：
				// targetId 是运行时句柄，持久化它就是第二个真相源。
				const owners = new Map<string, { source?: string; sessionId?: string }>()
				// 当前状态行的节点与它对应的行：focus 到达时只改文字，不重建视图
				// （重建会把 <img> 拆掉再贴，闪一下）。
				let metaEl: HTMLElement | null = null
				let metaRow: any = null
				const ownerOf = (targetId: any) => owners.get(targetId) || null
				const metaLineOf = (row: any) => (row ? joinMeta(formatSpaceMeta({ row: row, owner: ownerOf(row.targetId) }, Date.now(), wt)) : '')
				const paintMeta = () => {
					if (!metaEl) return
					metaEl.textContent = metaLineOf(metaRow)
					metaEl.hidden = metaEl.textContent === ''
				}
				const watchClientId = 'floating-' + Math.random().toString(36).slice(2)
				let captureBackend = 'cdp', streamGeneration = 0, streamState = 'idle', streamMessage = '', streamMime = 'video/mp4; codecs="avc1.42E01E"', videoCleanup: any = null
				let streamEngineUnsupported = false
				const effectiveVisible = () => !panel.hidden
				const stopVideo = () => { if (videoCleanup) try { videoCleanup() } catch {}; videoCleanup = null }
				const applyCaptureStatus = (status: any) => {
					if (!status || typeof status !== 'object') return
					if (Number.isFinite(status.generation) && status.generation < streamGeneration) return
					if (status.generation === streamGeneration && streamState === 'streaming' && status.state === 'starting') return
					const nextBackend = status.backend || captureBackend
					const nextGeneration = status.generation ?? streamGeneration
					const nextState = status.state || streamState
					const nextMime = status.mime || streamMime
					const nextUnsupported = status.engineUnsupported === true
					const changed = captureBackend !== nextBackend || streamGeneration !== nextGeneration || streamState !== nextState || streamMime !== nextMime || streamEngineUnsupported !== nextUnsupported
					captureBackend = nextBackend; streamGeneration = nextGeneration; streamState = nextState; streamMessage = status.message || status.code || ''; streamMime = nextMime; streamEngineUnsupported = nextUnsupported
					if (changed) { stopVideo(); const current = lastList.find((s) => s.targetId === (selectedTabId || currentActiveId)); if (current) renderLiveMain(current, selectedTabId !== null) }
				}
				// postWatch normalizes fetch results into the lease reply shape: HTTP non-2xx,
				// network exceptions, and Abort all settle as {ok:false, error}, and signal is
				// passed through transparently — a hung port no longer drags down the caller.
				const postWatch = async (kind: WatchWireKind, body: Record<string, unknown>, signal?: AbortSignal): Promise<WatchLeaseReply> => {
					const route = kind === 'start' ? WATCH_START_ROUTE : WATCH_STOP_ROUTE
					try {
						const res = await fetch(route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}), signal })
						const json = (await res.json().catch(() => ({}))) as Record<string, unknown>
						return { ...json, ok: res.ok && json.ok !== false, httpStatus: res.status, error: typeof json.error === 'string' ? json.error : (res.ok ? undefined : `HTTP ${res.status}`) }
					} catch (err) {
						return { ok: false, error: err instanceof Error ? err.message : String(err) }
					}
				}
				// The watch lease state machine lives in ./watch-lease (single-flight + token, timeout
				// Abort, bounded backoff, 1.5s grace stop). Here we only wire callbacks:
				// onStatus → capture status; onAcquired → reset stale baseline (renew never reaches it);
				// onError → record the failure reason for the yellow bar.
				let liveReconnectPending = false
				let liveWatchError: string | null = null
				const watchLease = createWatchLease({
					clientId: watchClientId,
					transport: { post: postWatch },
					visible: effectiveVisible,
					supported: () => {
						// CDP screencast does not exist on CLI channels (tabbit / ego-cli /
						// lightpanda): frames arrive over the SSE poll instead. Asking
						// `/watch/start` there returns 409, and the old retry chain turned
						// that into a request storm (observed: 1728 POSTs, all 409).
						const kind = panelLink && panelLink.kind ? String(panelLink.kind) : ''
						return !(kind === 'tabbit-cli' || kind === 'ego-cli' || kind === 'lightpanda')
					},
					onStatus: (reply) => { applyCaptureStatus(reply) },
					onAcquired: (_reply, targetId) => {
						// Successful acquire/switch/reconnect: reset the stale baseline.
						liveStaleLastTs = Date.now()
						if (liveStaleTargetId !== targetId) {
							liveStaleTargetId = targetId
							// Host returned a different target: align panel selection (old syncWatch semantics).
							if (targetId !== (selectedTabId || currentActiveId)) { selectedTabId = null; currentActiveId = targetId }
						}
						liveReconnectPending = false
						liveWatchError = null
					},
					onError: (message) => {
						liveReconnectPending = false
						liveWatchError = message
					},
				})

				// ── browser interaction: map panel pointer → real browser pixels ──
				const INPUT_ROUTE = bcdpRoute('/api/bcdp/input')
				let inputBusy = false
				/**
				 * Send a pointer/wheel intention to the agent browser. Coordinates
				 * are already in browser CSS pixels; the worker turns them into CDP
				 * Input.dispatchMouseEvent on the page the panel is showing.
				 * `type`: mouseMoved | mousePressed | mouseReleased | mouseWheel.
				 */
				const sendInput = (targetId: any, type: any, params: any) => {
					const targetValid = !!targetId
					if (!targetValid || ((type !== 'mouseReleased' && type !== 'keyUp') && !effectiveVisible())) return
					if (inputBusy && type === 'mouseMoved') return
					if (type === 'mouseMoved') { inputBusy = true; window.setTimeout(() => { inputBusy = false }, 24) }
					void fetch(INPUT_ROUTE, {
						method: 'POST',
						headers: { 'content-type': 'application/json' },
						body: JSON.stringify({ targetId, type, ...params }),
					}).then((res) => { if (res.status === 409) { liveImgTargetId = null; refresh() } }).catch(() => {})
				}
				const keyboardProxy = createKeyboardProxy((targetId: any, type: any, params: any) => sendInput(targetId, type, params))
				/**
				 * Map an event's client coords to the agent page's CSS pixels.
				 *
				 * The shown <img> is the screencast frame laid out with
				 * object-fit:contain, so the page fills a centered letterboxed box
				 * inside the element. We find that box from the image's natural
				 * (frame) size vs its rendered box, then scale into the page's CSS
				 * viewport (vw/vh), which the worker attaches to each frame.
				 */
				const browserXY = (e: any) => {
					if (liveImgTargetId == null) return null
					const m = pageMeta.get(liveImgTargetId)
					const vw = m?.vw, vh = m?.vh
					if (!Number.isFinite(vw) || !Number.isFinite(vh)) return null
					const img = liveImg
					if (!img) return null
					const rect = img.getBoundingClientRect()
					const natW = img.naturalWidth || img.videoWidth || rect.width
					const natH = img.naturalHeight || img.videoHeight || rect.height
					if (!natW || !natH) return null
					const scale = Math.min(rect.width / natW, rect.height / natH)
					const contentW = natW * scale
					const contentH = natH * scale
					const ox = (rect.width - contentW) / 2
					const oy = (rect.height - contentH) / 2
					const rx = e.clientX - rect.left - ox
					const ry = e.clientY - rect.top - oy
					const x = (rx / contentW) * vw
					const y = (ry / contentH) * vh
					return { x, y }
				}

				// Build the zoomable main-view <img>. Wheel zooms around the cursor,
				// drag pans, double-click resets. State is shared via zoomState.
				// `urlEl` is the URL line below the image: while the user is zooming
				// or panning it briefly shows the relevant hint instead of the URL.
				// Interaction modes:
				//   plain wheel  → scroll the agent page (sent to the browser)
				//   Ctrl+wheel   → zoom the view (magnifier, local only)
				//   plain drag   → drag inside the agent page (sent to the browser)
				//   Ctrl+drag    → pan the view (local only)
				//   click        → click the agent page
				//   dblclick     → reset the view zoom
				const makeZoomImage = (urlEl: any, tagName = 'img') => {
					const img = document.createElement(tagName) as any
					img.className = 'dsh-ego-liveimg'
					if (tagName === 'img') img.draggable = false
					else { img.muted = true; img.autoplay = true; img.playsInline = true }
					img.title = wt('liveImgHint')
					// Hint swap: remember the real URL, show a tip while operating,
					// restore it after a short quiet period.
					const realText = urlEl ? urlEl.textContent : ''
					let hintTimer: any = null
					const clearHint = () => { if (hintTimer) { window.clearTimeout(hintTimer); hintTimer = null } }
					const showHint = (txt: any) => {
						if (!urlEl) return
						urlEl.textContent = txt
						urlEl.classList.add('dsh-ego-hint')
						clearHint()
						hintTimer = window.setTimeout(() => {
							urlEl.textContent = realText
							urlEl.classList.remove('dsh-ego-hint')
							hintTimer = null
						}, 2000)
					}
					const apply = () => {
						img.style.transformOrigin = '0 0'
						img.style.transform = `translate(${zoomState.tx}px, ${zoomState.ty}px) scale(${zoomState.scale})`
					}
					let viewPanning = false   // Ctrl+drag → local pan
					let browserDrag = false   // plain drag → send to agent
					let sx = 0, sy = 0, stx = 0, sty = 0
					let lastDragPos: any = null     // last browser coords sent during drag
					let dragTargetId: any = null
					let downButtons = 0

					const resetView = () => {
						zoomState = { scale: 1, tx: 0, ty: 0 }
						apply()
						showHint(wt('hintReset'))
					}
					img.title = wt('hintReset')

					// Wheel: plain = scroll the agent page; Ctrl+wheel = view zoom.
					img.addEventListener('wheel', (e: any) => {
						e.preventDefault()
						e.stopPropagation()
						if (e.ctrlKey || e.metaKey) {
							const rect = img.getBoundingClientRect()
							const mx = e.clientX - rect.left, my = e.clientY - rect.top
							const next = Math.min(8, Math.max(1, zoomState.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
							if (next <= 1) { resetView(); return }
							zoomState.tx = mx - (mx - zoomState.tx) * (next / zoomState.scale)
							zoomState.ty = my - (my - zoomState.ty) * (next / zoomState.scale)
							zoomState.scale = next
							apply()
							showHint(wt('hintPan'))
							return
						}
						// Plain wheel → scroll the real page.
						const p = browserXY(e)
						if (p && liveImgTargetId) {
							sendInput(liveImgTargetId, 'mouseWheel', { x: p.x, y: p.y, deltaX: e.deltaX || 0, deltaY: e.deltaY || (e.deltaMode === 1 ? 40 : (e.deltaY || 100)) })
						}
					}, { passive: false })

					img.addEventListener('pointerdown', (e: any) => {
						if (e.button !== 0) return // left button only
						// T5.1b: while picking, a click on the live image IS the pick.
						if (pickCtl.isEnabled()) {
							const pp = browserXY(e)
							if (pp && liveImgTargetId) pickCtl.clickAt(pp.x, pp.y, liveImgTargetId)
							return
						}
						img.setPointerCapture(e.pointerId)
						sx = e.clientX; sy = e.clientY
						stx = zoomState.tx; sty = zoomState.ty
						if (e.ctrlKey || e.metaKey) {
							// Ctrl+drag → pan the view (magnifier), no browser input.
							viewPanning = true
							img.style.cursor = 'grabbing'
							showHint(wt('hintScroll'))
							return
						}
						// Plain press → start a browser interaction (click or drag).
						browserDrag = true
						dragTargetId = liveImgTargetId
						keyboardProxy.focusAt(e, dragTargetId)
						lastDragPos = null
						downButtons = 1
						const p = browserXY(e)
						if (p) {
							lastDragPos = p
							sendInput(dragTargetId, 'mousePressed', { x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 })
						}
					})
					img.addEventListener('pointermove', (e: any) => {
						if (viewPanning) {
							zoomState.tx = stx + (e.clientX - sx)
							zoomState.ty = sty + (e.clientY - sy)
							apply()
							return
						}
						// Hover feedback even when not dragging: move the browser pointer.
						if (!browserDrag) {
							const p = browserXY(e)
							if (p) sendInput(liveImgTargetId, 'mouseMoved', { x: p.x, y: p.y, buttons: 0 })
							return
						}
						// Active drag → stream pointer moves to the browser.
						const p = browserXY(e)
						if (p) {
							// Skip a first tiny jitter if the press also set lastDragPos.
							sendInput(dragTargetId, 'mouseMoved', { x: p.x, y: p.y, buttons: downButtons })
							lastDragPos = p
						}
					})
					const stopDrag = (e: any) => {
						if (viewPanning) { viewPanning = false; img.style.cursor = e.ctrlKey ? 'grab' : 'grab' }
						if (browserDrag) {
							browserDrag = false
							if (lastDragPos && dragTargetId) {
								sendInput(dragTargetId, 'mouseReleased', { x: lastDragPos.x, y: lastDragPos.y, button: 'left', buttons: 0, clickCount: 1 })
							}
							dragTargetId = null
						}
						img.style.cursor = 'grab'
					}
					img.addEventListener('pointerup', stopDrag)
					img.addEventListener('pointercancel', stopDrag)
					img.addEventListener('pointerleave', (e: any) => { if (browserDrag || viewPanning) stopDrag(e) })
					img.addEventListener('dblclick', (e: any) => { e.preventDefault(); resetView() })
					img.style.cursor = 'grab'
					apply()
					return img
				}


				// ---- tab bar ----
				const renderTabs = (spaces: any) => {
					tabsEl.innerHTML = ''
					// Enforced inline, not only by the stylesheet: a host sheet (or an older
					// cached client) can override `#dsh-ego-tabs` rules, and a strip that
					// cannot wrap hides tabs behind a horizontal scrollbar.
					const strip = tabsEl as HTMLElement
					strip.style.display = 'flex'
					strip.style.flexWrap = 'wrap'
					strip.style.alignContent = 'flex-start'
					strip.style.overflowX = 'hidden'
					strip.style.overflowY = 'auto'
					strip.style.maxHeight = '92px'
					// A wrapping flex container only wraps if something CONSTRAINS its
					// width. Inside a content-sized ancestor the strip is as wide as its
					// children and happily renders one long row (that is the horizontal
					// scrollbar the user kept seeing). Pin the width chain here.
					strip.style.width = '100%'
					strip.style.maxWidth = '100%'
					strip.style.minWidth = '0'
					strip.style.boxSizing = 'border-box'
					const panelEl = strip.parentElement as HTMLElement | null
					if (panelEl) {
						panelEl.style.minWidth = '0'
						panelEl.style.maxWidth = '100%'
						panelEl.style.boxSizing = 'border-box'
					}
					const list = Array.isArray(spaces) ? spaces : []
					if (list.length === 0) { if (selectedTabId) selectedTabId = null; return }
					// Window badges: only when more than one window is in play, numbered by
					// first appearance (W1, W2) — the raw windowId is meaningless to a user.
					const winIds: number[] = []
					for (const s of list) {
						const id = Number(s && s.windowId) || 0
						if (!winIds.includes(id)) winIds.push(id)
					}
					const winLabel = (raw: any): string => {
						if (winIds.length < 2) return ''
						const idx = winIds.indexOf(Number(raw) || 0)
						return idx >= 0 ? `W${idx + 1}` : ''
					}
					for (const s of list) {
						const tab = document.createElement('div')
						tab.className = 'dsh-ego-tab'
						tab.title = s.url || ''
						;(tab as any).__tid = s.targetId
						const badge = winLabel(s.windowId)
						if (badge !== '') {
							const win = document.createElement('span')
							win.className = 'dsh-ego-tabwin'
							win.textContent = badge
							tab.appendChild(win)
						}
						const dot = document.createElement('span')
						dot.className = 'dsh-ego-tabdot'
						const txt = document.createElement('span')
						txt.className = 'dsh-ego-tabtxt'
						txt.textContent = s.title || (s.url || wt('newTab'))
						// Inline too: the pill must be able to shrink and wrap, and the title
						// must ellipsize instead of pushing the strip into a single row.
						tab.style.flex = '0 1 auto'
						tab.style.minWidth = '0'
						tab.style.maxWidth = '100%'
						txt.style.maxWidth = '150px'
						txt.style.overflow = 'hidden'
						txt.style.textOverflow = 'ellipsis'
						tab.appendChild(dot)
						// M4 — 这个 tab 正在跟人机验证屏：一个小符号把"该我上手的那个"从
						// 一排 tab 里筛出来，悬停才给完整句子（空间只够一个符号）。
						if (s.humanCheck && s.humanCheck.detected) {
							const warn = document.createElement('span')
							warn.className = 'dsh-ego-tabwarn'
							warn.textContent = wt('captchaTabBadge')
							warn.title = wt('captchaTitle')
							tab.appendChild(warn)
						}
						tab.appendChild(txt)
						// Tab close "×": POST to the host close route, then refresh.
						const closeBtn = document.createElement('span')
						closeBtn.className = 'dsh-ego-tabclose'
						closeBtn.title = wt('closeTab')
						closeBtn.textContent = '×'
						closeBtn.addEventListener('click', (e) => {
							e.stopPropagation()
							// Optimistic: the row goes NOW, then the host closes the real tab and a
							// refresh reconciles. Without this the × looked dead whenever the close
							// route answered slowly (or 501 on a channel that cannot close).
							tab.remove()
							if (selectedTabId === s.targetId) { selectedTabId = null; pinned = null }
							void (async () => {
								try {
									const res = await fetch(EGO_CLOSE_ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ targetId: s.targetId }) })
									if (!res.ok) {
										// A silent 501 is why × looked dead: say WHY it failed, inline in the
										// strip (this scope owns the strip, not the URL line).
										const body = await res.json().catch((): null => null)
										const reason = body && typeof body.reason === 'string' ? body.reason : ('http-' + res.status)
										const err = document.createElement('span')
										err.className = 'dsh-ego-taberr'
										err.textContent = wt('closeFailed') + reason
										;(tabsEl as HTMLElement).appendChild(err)
										window.setTimeout(() => { err.remove() }, 5000)
									}
								} catch {
									/* refresh below restores the row if the close did not happen */
								}
								window.setTimeout(() => { void refresh() }, 700)
							})()
						})
						tab.appendChild(closeBtn)
						if (s.targetId === selectedTabId || (selectedTabId === null && s.targetId === currentActiveId)) tab.classList.add('active')
						if (s.active === true) tab.classList.add('is-live')
						tab.addEventListener('click', () => {
							// Clicking the already-selected tab returns to live follow.
							if (selectedTabId === s.targetId) { selectedTabId = null; pinned = null; renderSpaces(lastList); return }
							// Otherwise: activate it in the browser (so the poller captures it),
							// then pin the view on that tab.
							if (s.targetId !== currentActiveId) void switchTabRemote(s.targetId).then(() => refresh())
							selectedTabId = s.targetId
							pinned = null
							renderLiveMain(s, true)
							watchLease.sync(s.targetId)
							// No cached picture for this tab: ask the host for one instead of
							// showing "暂无截图" until it happens to become active.
							if (!frameCache.has(s.targetId)) {
								void captureTab(String(s.targetId)).then(() => window.setTimeout(() => { void refresh() }, 600))
							}
							;[...tabsEl.querySelectorAll('.dsh-ego-tab')].forEach(t => t.classList.toggle('active', (t as any).__tid === s.targetId))
						})
						tabsEl.appendChild(tab)
					}
					// M8 — 打开页面数。条里只有几行时这个数字也能回答"是不是还开着别的东西"。
					const pageCount = formatPageCount(list.length, wt)
					if (pageCount !== null) {
						const tail = document.createElement('span')
						tail.className = 'dsh-ego-tabcount'
						tail.textContent = pageCount
						strip.appendChild(tail)
					}
				}

				// Render one page's screenshot in the main view. `pinned` controls
				// whether this is the sticky (user-selected) view or the live one.
				// Reuses the SAME large landscape layout as the live view so aspect
				// ratio / sizing never changes between live and history preview.
				const renderSingleView = (s: any) => {
					body.innerHTML = ''
					const view = document.createElement('div')
					view.className = 'dsh-ego-liveview'
					const badge = document.createElement('div')
					badge.className = 'dsh-ego-livebadge'
					badge.innerHTML = pinned
						? `<span class="dsh-ego-state-dot pin"></span> ${wt('pinned')}`
						: `<span class="dsh-ego-state-dot${fab.classList.contains('dsh-ego-busy') ? ' busy' : ''}"></span> ${wt('realtime')}`
					view.appendChild(badge)
					if (pinned) {
						const back = document.createElement('button')
						back.className = 'dsh-ego-back'
						back.type = 'button'
						back.textContent = wt('backToLive')
						back.addEventListener('click', () => { pinned = null; renderSpaces(lastList) })
						badge.appendChild(back)
					}
					const t = document.createElement('div')
					t.className = 'dsh-ego-livetitle'
					t.textContent = s.title || (s.url || wt('newTab'))
					// URL line — also the surface the hint is shown on while operating.
					const u = document.createElement('div')
					u.className = 'dsh-ego-liveurl'
					u.textContent = s.url || ''
					// The thumbnail is no longer in the spaces payload — pull the
					// latest cached JPEG from the SSE frame pipeline. attachLiveImg
					// wires up the live <img> so future SSE frame events for this
					// target swap its src in place.
					const cached = frameCache.get(s.targetId)
					if (captureBackend === 'ffmpeg' || cached) {
						const img = makeZoomImage(u, captureBackend === 'ffmpeg' ? 'video' : 'img')
						if (captureBackend === 'ffmpeg' && streamState === 'streaming') { stopVideo(); videoCleanup = createMsePlayer(img, streamGeneration, streamMime, (message: any) => { streamMessage = message }) }
						else img.src = cached
						img.alt = 'live'
						attachLiveImg(s.targetId, img)
						view.appendChild(img)
					} else {
						// 没有可贴的图：必须把 liveImg 登记清空。否则它还挂着上一轮已被
						// body.innerHTML='' 拆掉的节点，后续 frame 事件比对 targetId 失败，
						// 面板就停在“无截图”上不再回来。
						liveImg = null
						liveImgTargetId = null
						const n = document.createElement('div')
						n.className = 'dsh-ego-liveurl'
						n.textContent = streamEngineUnsupported ? wt('engineUnsupportedBanner') : wt('noScreenshot')
						view.appendChild(n)
					}
					view.appendChild(t)
					view.appendChild(u)
					body.appendChild(view)
				}

				// Secondary view: open a specific history page in the main view,
				// pinned until the user returns to live.
				const openPreview = (s: any) => {
					if (disposed) return
					pinned = s
					renderSingleView(s)
				}

				const renderSpaces = (spaces: any) => {
					if (disposed) return
					// 全模式: keep the whole inventory. 仅激活: render one tab (the active one).
					// lastActive 先截到秒（spaces 每 ~500ms 一推，毫秒尾数只会让渲染白白比出差异）。
					const incoming = truncateLastActive(Array.isArray(spaces) ? spaces : [] as any[])
					// owners 只留活着的 tab（关掉的 tab 不留残影）。按 incoming 剪而不是
					// lastList：仅激活模式下 lastList 只留一行，按它剪会误删其它 tab 的归属。
					const liveAll = new Set(incoming.map((s: any) => s && s.targetId))
					for (const id of [...owners.keys()]) if (!liveAll.has(id)) owners.delete(id)
					lastList = trackAll ? incoming : incoming.filter((s: any) => s && s.active === true).slice(0, 1)
					// "No active row" is NOT "no browser". A freshly attached worker has
					// no focus yet, and a remote CDP attach has no /json/list to observe,
					// so every row can legitimately be active:false. Rendering the empty
					// state there was terminal: this panel renders active rows only, so it
					// never started the watch that would have filled one in. Fall back to
					// the first row (the worker sorts by recency) and let the focus event
					// correct it a moment later.
					if (lastList.length === 0 && incoming.length > 0) lastList = incoming.slice(0, 1)
					// Keep pageMeta authoritative for the auto-follow AND for the
					// viewport-based coordinate mapping. Merge (do not overwrite) so
					// vw/vh learned from an SSE frame are not lost on the next poll;
					// also pick up viewportW/H now that /api/bcdp/spaces carries them.
					for (const s of lastList) {
						const prev = pageMeta.get(s.targetId) || { targetId: s.targetId }
						pageMeta.set(s.targetId, {
							url: s.url,
							title: s.title,
							targetId: s.targetId,
							...(Number.isFinite(s.viewportW) ? { vw: s.viewportW } : prev.vw !== undefined ? { vw: prev.vw } : {}),
							...(Number.isFinite(s.viewportH) ? { vh: s.viewportH } : prev.vh !== undefined ? { vh: prev.vh } : {}),
						})
					}
					// Prune caches for tabs that no longer exist, so long sessions
					// never grow frameCache/pageMeta unboundedly on closed pages.
					const liveIds = new Set(lastList.map(s => s.targetId))
					for (const id of [...pageMeta.keys()]) if (!liveIds.has(id)) pageMeta.delete(id)
					for (const id of [...frameCache.keys()]) if (!liveIds.has(id)) frameCache.delete(id)
					const sorted = [...lastList].sort((a, b) => (b.lastActive ?? 0) - (a.lastActive ?? 0))
					// Authoritative active page: the worker marks it `active: true`
					// (the browser's MRU tab, not "last repaint"). Prefer it over the
					// recency sort so a repainting background tab (video/animation)
					// with a high lastActive cannot steal the view.
					const activeMarked = lastList.find(s => s.active === true) || sorted[0] || null
					if (activeMarked) {
						agentActiveId = activeMarked.targetId
						currentActiveId = activeMarked.targetId
					}
					// Reflect whether a page is present (for the login guide).
					maybeShowLoginGuide()
					// Reflect whether the agent is being asked to verify (CAPTCHA).
					maybeShowCaptchaGuide()
					// Reflect who holds the page lease (agent vs a person at the panel).
					refreshHandoff()
					// Tab bar always reflects the current open tabs.
					renderTabs(lastList)
					if (historyOpen) renderHistory(lastList)
					// While the user pinned a history page, do NOT overwrite the main
					// view — otherwise the standing poll snaps it back to live.
					if (pinned) return
					if (lastList.length === 0) {
						setTitle(wt('title'))
						body.innerHTML = `<div class="dsh-ego-empty">${wt('noActivePages')}<br><span style="font-size:11px;">${wt('noActiveHint')}</span></div>`
						liveCount = 0
						fab.classList.remove('dsh-ego-live', 'dsh-ego-busy')
						return
					}
				liveCount = lastList.length
				fab.classList.add('dsh-ego-live')
					// If the user picked a tab on the bar, keep showing that tab
					// (even as the agent opens new pages); else follow the newest.
					const sel = selectedTabId !== null ? lastList.find(x => x.targetId === selectedTabId) : null
					const current = sel || activeMarked
					currentActiveId = current.targetId
					// THE STATUS DOT IS A PHASE, NOT A LIVENESS GUESS (task_41). The old line here asked
					// "was any page touched in the last 3 s?", which lit the dot for quiet stretches and
					// blanked it during a slow call. The phase comes from WHO drove the tab (the focus
					// record's sessionId) and whether a person holds the lease -- events, never a clock.
					paintStatusPhase(fab, {
						sessionId: ownerOf(current.targetId)?.source ? ownerOf(current.targetId)?.sessionId ?? null : null,
						focusSessionId: ownerOf(current.targetId)?.sessionId ?? null,
						handoffOwner: lastLeaseOwner
					})
					watchLease.sync(current.targetId)
					setTitle(sel ? wt('title') : wt('titleLive'))
					renderLiveMain(current, sel)
				}

				// Point the realtime pipeline at this <img> so incoming SSE frames
				// for `targetId` swap its src in place (no view teardown).
				const attachLiveImg = (targetId: any, img: any) => {
					liveImg = img
					liveImgTargetId = targetId
					const cached = frameCache.get(targetId)
					if (cached) img.src = cached
				}

				// ── stale-frame honesty ────────────────────────────────────────
				// `liveStaleLastTs` is the ts of the newest frame the panel has
				// seen; `liveStaleAfterMs` is the host-declared budget (0 = the
				// host has not said, so fall back to 2× the 3s CLI cadence). The
				// pill is recomputed on a 1s timer because the whole point is to
				// notice the ABSENCE of frames — no event fires for silence.
				let liveStalePill: StalePill | null = null
				let liveStaleLastTs = 0
				let liveStaleTargetId: any = null
				let liveStaleAfterMs = 0
				const staleBudget = () => (liveStaleAfterMs > 0 ? liveStaleAfterMs : 6000)
				// Copy is injected via wt() (task_10): the module itself never hardcodes zh/en.
				const stalePillCopy = (): StalePillCopy => ({
					staleTitle: wt('staleTitle'),
					staleAgo: (mins) => wt('staleAgo', { n: mins }),
					reconnecting: wt('staleSent'),
					reconnect: wt('staleReconnect'),
					reconnectFailed: (reason) => wt('staleReconnectFailed', { reason }),
				})
				const refreshStalePill = () => {
					if (!liveStalePill) return
					liveStalePill.update(stalePillView({
						pending: liveReconnectPending,
						error: liveWatchError,
						lastTs: liveStaleLastTs,
						now: Date.now(),
						budget: staleBudget(),
					}, stalePillCopy()))
				}
				if (staleTicker !== null) window.clearInterval(staleTicker)
				staleTicker = window.setInterval(refreshStalePill, 1000)

				let liveViewEl: HTMLElement | null = null
				let renderedLiveKey: string | null = null
				const renderLiveMain = (current: any, isPinned: any) => {
					// Early-exit key: only render fields participate (./live-view liveMainKey);
					// heartbeat fields like lastActive/capturing do not — 1 Hz never rebuilds.
					const key = liveMainKey({
						current,
						isPinned: !!isPinned,
						trackAll,
						captureBackend,
						streamGeneration,
						streamState,
						streamMime,
						streamEngineUnsupported,
						hasFrame: captureBackend === 'ffmpeg' || frameCache.has(current.targetId),
					})
					if (liveViewEl && renderedLiveKey === key && liveViewEl.parentNode === body) {
						// View still in the DOM and fields unchanged: refresh the meta row only.
						metaRow = current
						paintMeta()
						return
					}
					body.innerHTML = ''
					const view = document.createElement('div')
					view.className = 'dsh-ego-liveview' + (isPinned ? '' : ' is-live')
					const badge = document.createElement('div')
					badge.className = 'dsh-ego-livebadge'
					badge.innerHTML = isPinned
						? `<span class="dsh-ego-state-dot pin"></span> ${wt('pinned')}`
						: `<span class="dsh-ego-state-dot${fab.classList.contains('dsh-ego-busy') ? ' busy' : ''}"></span> ${wt('realtime')}`
					view.appendChild(badge)
					// Stale-frame honesty label. The capture pipeline degrades
					// silently by design (the last frame is kept instead of blanking
					// the panel), so without this the panel rendered a 66-minute-old
					// picture as if it were live — from a tab that no longer existed.
					// The pill node is created once and lives forever (./live-view): re-renders
					// only MOVE the node, never rebuild it — that is what stops the flicker.
					if (!liveStalePill) {
						liveStalePill = createStalePill(document, stalePillCopy(), () => {
							// Reconnect = re-ensure the watch lease + reopen SSE; the bar enters
							// pending, and onAcquired resets the baseline on success.
							liveReconnectPending = true
							liveWatchError = null
							refreshStalePill()
							// A fresh EventSource re-subscribes to the host frame route and
							// the poller's watchdog resets its guard on the same nudge, so
							// one click revives a stalled pipeline.
							try { openStream() } catch {}
							watchLease.reconnect(selectedTabId || currentActiveId)
						})
						liveStalePill.root.className = 'dsh-ego-stalepill'
						liveStalePill.label.className = 'dsh-ego-stalelabel'
						liveStalePill.button.type = 'button'
						liveStalePill.button.className = 'dsh-ego-back'
					}
					view.appendChild(liveStalePill.root)
					const t = document.createElement('div')
					t.className = 'dsh-ego-livetitle'
					t.textContent = current.title || (current.url || wt('newTab'))
					// URL line — also the surface the hint is shown on while operating.
					const u = document.createElement('div')
					u.className = 'dsh-ego-liveurl'
					u.textContent = current.url || ''
					pickUrlLine = u
					// T5.17 — pick toggle, LEFT of "open real page".
					const pickBtn = document.createElement('button')
					pickBtn.type = 'button'
					pickBtn.className = 'dsh-ego-back'
					pickBtn.title = wt('pickModeHint')
					pickBtn.textContent = wt('pickMode')
					pickBtnEl = pickBtn
					pickBtn.addEventListener('click', () => { pickCtl.toggle(current.targetId) })
					badge.appendChild(pickBtn)
					const openHere = document.createElement('button')
					openHere.type = 'button'
					openHere.className = 'dsh-ego-back'
					openHere.title = wt('openExternal')
					openHere.textContent = wt('openExternal')
					openHere.addEventListener('click', () => {
						const url = current.url
						if (url && !url.startsWith('about:') && !url.startsWith('chrome://')) window.open(url, '_blank', 'noopener')
						else openHere.textContent = wt('noUrl')
					})
					badge.appendChild(openHere)
					// Raise the real agent window (issue #51): headless instances
					// get replaced by a headed one on the same profile.
					const raiseBtn = document.createElement('button')
					raiseBtn.type = 'button'
					raiseBtn.className = 'dsh-ego-back'
					raiseBtn.title = wt('raiseWindowHint')
					raiseBtn.textContent = wt('raiseWindow')
					raiseBtn.addEventListener('click', () => {
						fetchBcdp('/api/bcdp/raise', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
							.then((r) => r.json().catch((): any => null))
							.catch((): any => null)
					})
					badge.appendChild(raiseBtn)
					// ── Page-level actions (task 13/19/20/21) ────────────────────────
					// These drive the SAME host routes as the sidebar tab, so the
					// floating panel and the tab share one protocol: CDP-worker
					// route → worker; ego-cli route → heredoc (both injected host-side).
					const liveNotice = (text: any) => {
						if (!text) return
						u.textContent = String(text)
						u.classList.add('dsh-ego-hint')
					}
					const runPanelAction = (btn: any, promise: Promise<any>, onOk: any) => {
						btn.disabled = true
						promise.then((res: any) => {
							if (res && res.ok === true) { if (onOk) onOk(res) }
							else liveNotice((res && res.error) || wt('actionFailed'))
						}).catch(() => { liveNotice(wt('actionFailed')) })
							.then(() => { btn.disabled = false })
					}
					const pageRefreshBtn = document.createElement('button')
					pageRefreshBtn.type = 'button'
					pageRefreshBtn.className = 'dsh-ego-back'
					pageRefreshBtn.title = wt('pageRefreshHint')
					pageRefreshBtn.textContent = wt('pageRefresh')
					pageRefreshBtn.addEventListener('click', () => {
						runPanelAction(pageRefreshBtn, panelNavigate('', true), () => {
							// A reloaded page has no frame until someone captures it, and the
							// 3 s poller only follows the ACTIVE tab — so capture THIS tab.
							if (current && current.targetId) {
								void captureTab(String(current.targetId)).then(() => window.setTimeout(() => { void refresh() }, 600))
							} else {
								refresh()
							}
						})
					})
					badge.appendChild(pageRefreshBtn)
					const openUrlBtn = document.createElement('button')
					openUrlBtn.type = 'button'
					openUrlBtn.className = 'dsh-ego-back'
					openUrlBtn.title = wt('openUrlHint')
					openUrlBtn.textContent = wt('openUrl')
					openUrlBtn.addEventListener('click', () => {
						const entered = window.prompt(wt('openUrlPrompt'), current.url || 'https://')
						if (entered === null) return
						const url = normalizeUrlInput(entered)
						if (url === '') return
						runPanelAction(openUrlBtn, panelNavigate(url, false), () => refresh())
					})
					badge.appendChild(openUrlBtn)
					const maximizeBtn = document.createElement('button')
					maximizeBtn.type = 'button'
					maximizeBtn.className = 'dsh-ego-back'
					maximizeBtn.title = wt('maximizeHint')
					maximizeBtn.innerHTML = `${ICON_MAXIMIZE}<span style="margin-left:4px">${wt('maximizeWindow')}</span>`
					maximizeBtn.addEventListener('click', () => {
						runPanelAction(maximizeBtn, panelWindowSize({ maximize: true }), () => refresh())
					})
					badge.appendChild(maximizeBtn)
					// 纵向填充（T22 / P2-A）：铺满面板高度并保持当前视口比例。计算是纯函数
					// （`src/client/fit.ts`），尺寸仍走既有 `window-size` 通道 —— 不新增路由。
					// 填充后按钮保持 on；面板重排或比例换掉时 `fitClick` 判过期，点一下即释放。
					const ICON_FIT = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="M6.5 7.5L12 3l5.5 4.5"/><path d="M6.5 16.5L12 21l5.5-4.5"/></svg>`
					const fitBtn = document.createElement('button')
					fitBtn.type = 'button'
					fitBtn.id = 'dsh-ego-fitbtn'
					fitBtn.className = 'dsh-ego-back'
					fitBtn.title = wt('fitHint')
					fitBtn.innerHTML = `${ICON_FIT}<span style="margin-left:4px">${wt('fitLabel')}</span>`
					let fitApplied: FitApplied | null = null
					let fitPrev: { width: number; height: number } | null = null
					const viewportDims = () => {
						const w = Number(current && (current as any).vw)
						const h = Number(current && (current as any).vh)
						return Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0 ? { width: Math.round(w), height: Math.round(h) } : null
					}
					const viewportRatio = () => {
						const dims = viewportDims()
						if (dims) return dims.width / dims.height
						const rect = view.getBoundingClientRect()
						return rect.width > 0 && rect.height > 0 ? rect.width / rect.height : 0
					}
					fitBtn.addEventListener('click', () => {
						const rect = view.getBoundingClientRect()
						const ratio = viewportRatio()
						const verdict = fitClick({ applied: fitApplied, panelW: rect.width, panelH: rect.height, ratio: ratio })
						if (verdict.action === 'blocked') { liveNotice(wt('fitTooNarrow')); return }
						if (verdict.action === 'release') {
							const back = fitPrev
							fitApplied = null
							fitPrev = null
							fitBtn.classList.remove('on')
							if (!back) { refresh(); return }
							runPanelAction(fitBtn, panelWindowSize({ width: back.width, height: back.height }), () => refresh())
							return
						}
						fitPrev = viewportDims()
						fitApplied = { panelW: rect.width, ratio: ratio }
						fitBtn.classList.add('on')
						runPanelAction(fitBtn, panelWindowSize({ width: verdict.target.width, height: verdict.target.height }), () => refresh())
					})
					badge.appendChild(fitBtn)
					const shotBtn = document.createElement('button')
					shotBtn.type = 'button'
					shotBtn.className = 'dsh-ego-back'
					shotBtn.title = wt('screenshotHint')
					shotBtn.innerHTML = `${ICON_CAMERA}<span style="margin-left:4px">${wt('screenshot')}</span>`
					shotBtn.addEventListener('click', () => {
						previewScreenshot(String(current.targetId || ''), current.title || current.url || wt('fsPreviewTitle'), () => { const c = frameCache.get(String(current.targetId || '')); return typeof c === 'string' ? c : '' }, () => liveNotice(wt('screenshotFailed')))
					})
					badge.appendChild(shotBtn)
					const presetBtn = document.createElement('button')
					presetBtn.type = 'button'
					presetBtn.className = 'dsh-ego-back'
					presetBtn.title = wt('sizePresetsHint')
					presetBtn.innerHTML = `${ICON_ASPECT}<span style="margin-left:4px">${wt('sizePresets')}</span>`
					const presetRow = document.createElement('div')
					presetRow.className = 'dsh-ego-presets'
					presetRow.hidden = true
					for (const preset of (SIZE_PRESETS || [])) {
						const item = document.createElement('button')
						item.type = 'button'
						item.className = 'dsh-ego-preset-item'
						item.textContent = preset.label
						item.addEventListener('click', () => {
							presetRow.hidden = true
							presetBtn.classList.remove('on')
							runPanelAction(presetBtn, panelWindowSize({ aspect: preset.ratio }), () => refresh())
						})
						presetRow.appendChild(item)
					}
					presetBtn.addEventListener('click', () => {
						presetRow.hidden = !presetRow.hidden
						presetBtn.classList.toggle('on', !presetRow.hidden)
					})
					badge.appendChild(presetBtn)
					badge.appendChild(presetRow)
					// 全模式 / 仅激活: done through the host route so the poller behaves.
					const trackBtn = document.createElement('button')
					trackBtn.type = 'button'
					trackBtn.className = 'dsh-ego-back' + (trackAll ? ' on' : '')
					trackBtn.title = trackAll ? wt('trackAllHintOn') : wt('trackAllHintOff')
					trackBtn.innerHTML = `${trackAll ? ICON_GRID : ICON_SQUARE}<span style="margin-left:4px">${trackAll ? wt('trackAllOn') : wt('trackAllOff')}</span>`
					trackBtn.addEventListener('click', () => {
						trackAll = !trackAll
						void setTrackAllRemote(trackAll).then(() => refresh())
					})
					badge.appendChild(trackBtn)
					const cached = frameCache.get(current.targetId)
					if (captureBackend === 'ffmpeg' || cached) {
						const img = makeZoomImage(u, captureBackend === 'ffmpeg' ? 'video' : 'img')
						if (captureBackend === 'ffmpeg' && streamState === 'streaming') { stopVideo(); videoCleanup = createMsePlayer(img, streamGeneration, streamMime, (message: any) => { streamMessage = message }) }
						else img.src = cached
						img.alt = 'live'
						attachLiveImg(current.targetId, img)
						view.appendChild(img)
					} else {
						// 同上：本轮没有图可贴，liveImg 必须清空，后续 frame 才能重新拉起视图。
						liveImg = null
						liveImgTargetId = null
						const n = document.createElement('div')
						n.className = 'dsh-ego-liveurl'
						n.textContent = streamEngineUnsupported ? wt('engineUnsupportedBanner') : wt('noScreenshot')
						view.appendChild(n)
					}
					view.appendChild(t)
					view.appendChild(u)
					// M1–M8 状态行：与侧栏 Tab 走同一个纯函数，两处文案因此不会漂移。
					// 没东西可说时就整行不占位（老 worker 不推新字段是常态）。
					metaEl = document.createElement('div')
					metaEl.className = 'dsh-ego-liveurl'
					metaEl.style.fontSize = '10.5px'
					metaEl.style.opacity = '.7'
					metaRow = current
					metaEl.textContent = metaLineOf(current)
					metaEl.hidden = metaEl.textContent === ''
					view.appendChild(metaEl)
					body.appendChild(view)
					liveViewEl = view
					renderedLiveKey = key
					refreshStalePill()
				}

				// ── spaces loading ────────────────────────────────────────────
				// The watch panel is now pure SSE-driven (spaces + frame events
				// from /api/bcdp/stream). This `refresh` is NO LONGER called on a
				// timer — it is only used as a one-shot fallback when:
				//   • the SSE stream errors / reconnects (to re-sync the tab list),
				//   • the user manually clicks the refresh button,
				//   • the user closes a tab (to re-sync),
				//   • initial mount (the SSE `spaces` event on connect covers this
				//     too, but we do an explicit fetch to surface any error early).
				// The response carries NO thumbnail bytes (worker /api/spaces is
				// pure metadata now); thumbnails come from the SSE frame cache.
				// ego-cli degraded frame source: when /spaces reports cliFrameMode (no CDP
				// screencast worker, a local ego-cli link active), the host returns ONE
				// synthetic space; we seed frameCache with the cli-frame route URL for an
				// instant first image. Ongoing frames arrive through the host's live SSE
				// `spaces`/`frame` push (the poller broadcasts them), so no client poll loop.
				const refresh = () => {
					void (async () => {
						try {
							const res = await fetch(SPACES_ROUTE, { cache: 'no-store' })
							if (disposed || !res.ok) { renderEmpty(); return }
							const data = await res.json()
							if (!data || data.ok !== true) { renderEmpty(); return }
							// Backend identity for the login / captcha copy (CDP endpoint label,
							// ego browser, Tabbit, Lightpanda, …) — refreshed with the spaces list.
							if (data.link) panelLink = data.link
							applyCaptureStatus(data.capture)
							if (data.cliFrameMode === true && Array.isArray(data.spaces)) {
								// Seed an instant image from the route; ongoing updates arrive
								// via the host's SSE `frame`/`spaces` push (no client poll needed).
								// The route serves the newest capture, which belongs to the tab the
								// capture reported (`cliFrameTargetId`) — bind it to that row so a
								// multi-tab strip shows the picture under the right tab.
								const cliActive = data.spaces.find((s: any) => s && (s.targetId === data.cliFrameTargetId || s.active === true)) || data.spaces[0]
								if (cliActive) frameCache.set(cliActive.targetId || CLI_FRAME_TARGET_ID, `${CLI_FRAME_ROUTE}?targetId=${encodeURIComponent(String(cliActive.targetId || ''))}&t=${cliActive.lastActive || Date.now()}`)
								renderSpaces(data.spaces)
								return
							}
							renderSpaces(data.spaces)
						} catch {
							renderEmpty()
						}
					})()
				}
				const renderEmpty = () => {
					if (body.children.length === 0) renderSpaces([])
				}

				// ── realtime SSE: live frames + active-page auto-follow ──
				// The cast worker pushes two kinds of events on /api/bcdp/stream:
				//   • `frame`  — per-repaint JPEG for any page (real-time video)
				//   • `spaces` — pure metadata (url/title/active/viewport/humanCheck),
				//                broadcast on every keepalive tick (~500ms) and on
				//                tab churn, so the tab bar + main view stay in sync
				//                WITHOUT any client-side polling.
				// The panel no longer polls /api/bcdp/spaces on a timer. A one-shot
				// `refresh()` is only called on initial mount and on SSE reconnect
				// (via the `onerror` debouncer below) to re-sync after a stream gap.
				let sse: any = null
				let lastFrameAt = 0
				const FRAME_FOLLOW_MIN_MS = 350 // throttle live-follow view swaps
				let followTimer: any = null

				const applyFrame = (targetId: any, dataUrl: any, vw: any, vh: any) => {
					if (disposed) return
					frameCache.set(targetId, dataUrl)
					// Bounded cache: cap live frames to the most recent few pages so a
					// busy session can never accumulate unbounded JPEG dataURLs.
					const MAX_CACHED_FRAMES = 12
					if (frameCache.size > MAX_CACHED_FRAMES) {
						for (const [id] of frameCache) {
							if (id === targetId || id === liveImgTargetId) continue
							frameCache.delete(id)
							if (frameCache.size <= MAX_CACHED_FRAMES) break
						}
					}
					// Snapshot the page viewport for coordinate mapping.
					if (Number.isFinite(vw) && Number.isFinite(vh)) {
						const cur = pageMeta.get(targetId) || { targetId }
						pageMeta.set(targetId, { ...cur, vw, vh })
					}
					// Swap the currently shown image in place, no view rebuild.
					if (liveImg && liveImgTargetId === targetId) {
						// Coalesce to display cadence: with an uncapped screencast the
						// frames can arrive faster than the panel can present, and
						// setting img.src on every frame decodes each one. Instead keep
						// only the newest frame and apply it on the next animation
						// frame — the browser samples the latest, so bursts cost one
						// decode per presentation instead of per source frame.
						pendingLiveFrame = dataUrl
						if (!liveFlushRaf && !disposed) {
							liveFlushRaf = window.requestAnimationFrame(() => {
								liveFlushRaf = null
								if (disposed || !liveImg || pendingLiveFrame == null) return
								// Pre-decode BEFORE swapping src: a direct img.src
								// assignment drops the old bitmap while the new frame
								// decodes — the per-frame blank window upstream
								// dsh-ego-browser measured as panel black-flash
								// (#82/#81). The detached probe decodes off-screen and
								// the swap happens only once the new bitmap is ready;
								// a decode() rejection falls back to the direct swap,
								// which is no worse than before.
								const frame = pendingLiveFrame
								const apply = () => {
									if (disposed || !liveImg) return
									try { liveImg.src = frame } catch {}
									if (pendingLiveFrame === frame) pendingLiveFrame = null
								}
								const probe = new window.Image()
								probe.src = frame
								if (typeof probe.decode === 'function') probe.decode().then(apply, apply)
								else apply()
							})
						}
						return
					}
					// Auto-follow: while not pinned to a history page and not pinned to
					// a manually chosen tab, jump to the page the agent is ACTIVELY on.
					// Only follow when this frame belongs to the agent's current page
					// (worker-reported MRU-active tab). Frames from a background
					// repainting tab (video/animation) must NOT hijack the view; we
					// merely swap its cached frame so the moment the user/agent brings
					// the tab forward the correct picture is already there.
					if (!pinned && selectedTabId === null && (targetId === agentActiveId || liveImg === null)) {
						const now = Date.now()
						if (now - lastFrameAt >= FRAME_FOLLOW_MIN_MS) {
							lastFrameAt = now
							if (followTimer) window.clearTimeout(followTimer)
							followTimer = window.setTimeout(() => {
								if (disposed || pinned || selectedTabId !== null) return
								if (liveImg && liveImgTargetId === targetId) return
								const meta = pageMeta.get(targetId)
								if (!meta) return
								currentActiveId = targetId
								renderLiveMain({ ...meta, targetId }, false)
							}, 0)
						}
					}
				}

				// spaces 尾部合并：worker 每个 keepalive tick（~500ms）推一次全量，tab churn
				// 时更密；每一条都换一次视图没有信息价值（全量快照，中间态没人看得到）。
				const spacesCoalescer = createSpacesCoalescer<any[]>((list: any[]) => { renderSpaces(list) }, 300)
				let reconnectFallbackTimer: any = null
				const openStream = () => {
					if (disposed) return
					fetch(WATCH_STATUS_ROUTE, { cache: 'no-store' }).then((res) => res.ok ? res.json() : null).then(applyCaptureStatus).catch(() => {})
					try { if (sse) sse.close() } catch {}
					doConnected = false
					sse = new EventSource(bcdpRoute('/api/bcdp/stream'))
					sse.onopen = () => { doConnected = true }
					// A frame event looks like: { targetId, data (base64 jpeg), ts, vw, vh }.
					sse.addEventListener('frame', (ev: any) => {
						try {
							const m = JSON.parse(ev.data)
							if (!m || !m.targetId || !m.data) return
							if (Number.isFinite(m.vw) && Number.isFinite(m.vh)) {
								const cur = pageMeta.get(m.targetId) || { targetId: m.targetId }
								pageMeta.set(m.targetId, { ...cur, vw: m.vw, vh: m.vh })
							}
							applyFrame(m.targetId, `data:image/${m.fmt === 'png' ? 'png' : 'jpeg'};base64,${m.data}`, m.vw, m.vh)
							// Fresh frame ⇒ clear the stale label immediately
							// instead of waiting up to 1s for the ticker.
							if (Number.isFinite(m.ts)) {
																if (liveStaleTargetId == null || m.targetId === liveStaleTargetId) {
									liveStaleLastTs = m.ts
									if (Number.isFinite(m.staleAfterMs) && m.staleAfterMs > 0) liveStaleAfterMs = m.staleAfterMs
								}
								refreshStalePill()
							}
						} catch {}
					})
				// The worker also sends the live list on open (and on tab
				// churn); treat it as the authoritative tab-list + main-view
				// update. This replaces the old /api/bcdp/spaces polling loop.
					sse.addEventListener('spaces', (ev: any) => {
					if (disposed) return
					try {
						const list = JSON.parse(ev.data)
						if (Array.isArray(list)) {
							// Even for an empty list, we want to call renderSpaces
							// so the "no live browser" placeholder shows up.
							// 300ms 尾部合并（D4）：最后一条赢。
							spacesCoalescer.push(list)
						}
					} catch {}
				})
				// M5/M6 — ownership / 会话归属。host 在每次工具结果与面板点选后推一条
				// `focus`；这里只累积 targetId→{source,sessionId}，不推断、不持久化。
				sse.addEventListener('focus', (ev: any) => {
					if (disposed) return
					try {
						const f = JSON.parse(ev.data)
						// null = focus 被清（tab 没了）：留着旧归属就是撒谎。
						if (!f || typeof f.targetId !== 'string') { owners.clear(); paintMeta(); return }
						owners.set(f.targetId, {
							source: typeof f.source === 'string' ? f.source : undefined,
							sessionId: typeof f.sessionId === 'string' ? f.sessionId : undefined,
						})
						paintMeta()
					} catch {}
				})
				sse.addEventListener('capture-status', (ev: any) => {
					try {
						applyCaptureStatus(JSON.parse(ev.data))
					} catch {}
				})
				// 活动药丸（浮窗侧）：与页面内角标、侧栏 Tab 的药丸同一句话。
				// 三处渲染各自独立（浮窗是 vanilla DOM、Tab 是 React），但词表只有
				// host 一份（TOOL_ACTION_LABELS），所以它们不会说岔。
				let actionTimer: any = null
				sse.addEventListener('tool-call', (ev: any) => {
					if (disposed) return
					try {
						const m = JSON.parse(ev.data)
						const label = m && m.label
						if (!label) return
						const el = panel.querySelector('#dsh-ego-action') as HTMLElement | null
						if (!el) return
						const text = pickActionLabel(label)
						if (text === '') return
						el.textContent = 'DSH · ' + text
						el.title = 'DSH · ' + text
						el.hidden = false
						if (actionTimer) clearTimeout(actionTimer)
						actionTimer = setTimeout(() => { actionTimer = null; try { el.hidden = true } catch {} }, 4000)
					} catch {}
				})
				// Debounced reconnect fallback: when the SSE stream drops,
				// EventSource auto-reconnects, but we also kick off a one-shot
				// /api/bcdp/spaces fetch so the panel re-syncs immediately on the
				// next successful connect (without waiting for the worker's next
				// keepalive broadcast). The 1.5s delay gives EventSource room to
				// reconnect cleanly first, avoiding a redundant fetch on a
				// momentary blip.
				sse.onerror = () => {
					doConnected = false
					if (reconnectFallbackTimer) return
					reconnectFallbackTimer = window.setTimeout(() => {
						reconnectFallbackTimer = null
						if (disposed) return
						refresh()
					}, 1500)
				}
				}
				let doConnected = false

				// ── draggable FAB + panel, independently positioned ──
				// The ball and its pop-out window each keep their own spot: dragging
				// the ball moves only the ball, dragging the panel header moves only
				// the panel. When you open the panel by tapping the ball it snaps to
				// a corner next to the ball (flipping below when near the top edge),
				// so it never pops up in a surprising spot.
				const DRAG_KEY = 'dsh.ego.watch.pos'
				const DRAG_PANEL_KEY = 'dsh.ego.watch.panelPos'
				const FAB_W = 48, FAB_H = 48
				const PANEL_W = 408, PANEL_GAP = 8
				// Viewport-fraction persistence (issue #4): ratio is the stored truth, pos a
				// pixel cache; conversion happens only at the read/write boundary, the
				// existing pixel clamp still guards on-screen placement. Legacy {x,y}
				// archives are normalized against the current viewport on load.
				const vpFab = (): Viewport => ({ vw: window.innerWidth, vh: window.innerHeight, w: FAB_W, h: FAB_H })
				const vpPanel = (): Viewport => {
					const w = panel.offsetWidth || PANEL_W
					const h = panel.offsetHeight || 520
					return { vw: window.innerWidth, vh: window.innerHeight, w, h }
				}
				const loadRatio = (key: string, vp: Viewport): RatioPos | null => {
					try { return normalizeStored(JSON.parse(localStorage.getItem(key) || 'null'), vp) } catch { return null }
				}
				let ratio: RatioPos | null = loadRatio(DRAG_KEY, vpFab())
				let pos = ratio ? fromRatio(ratio, vpFab()) : { x: window.innerWidth - 18 - FAB_W, y: window.innerHeight - 104 - FAB_H }
				let panelRatio: RatioPos | null = loadRatio(DRAG_PANEL_KEY, vpPanel())
				let panelPos = panelRatio ? fromRatio(panelRatio, vpPanel()) : null
				const clampFab = () => {
					const vw = window.innerWidth, vh = window.innerHeight
					pos.x = Math.max(4, Math.min(vw - FAB_W - 4, pos.x))
					pos.y = Math.max(4, Math.min(vh - FAB_H - 4, pos.y))
				}
				/** Paint current pixel state: clamp, mirror into ratio, write style.
				 *  Used by drags (which set pos directly) — never re-derives from ratio. */
				const paintFab = () => { clampFab(); ratio = toRatio(pos, vpFab()); fab.style.left = pos.x + 'px'; fab.style.top = pos.y + 'px' }
				/** Full re-layout from the stored ratio (init + viewport resize): the ball
				 *  keeps its corner at any window size, then clamps back on-screen. */
				const placeFab = () => { if (ratio) pos = fromRatio(ratio, vpFab()); paintFab() }
				const placePanel = () => { panel.style.left = panelPos.x + 'px'; panel.style.top = panelPos.y + 'px' }
				/** Position the panel against the ball: just above it (below when near
				 *  the top edge), clamped inside the viewport. */
				const snapPanelToFab = () => {
					const vw = window.innerWidth, vh = window.innerHeight
					// Real box width, not the constant: the drawer variant is 640px and a
					// future resizable panel would move too. offsetWidth reads 0 while the
					// panel is hidden, so the constant stays as the fallback.
					const pw = panel.offsetWidth > 0
						? panel.offsetWidth
						: (panel.classList.contains('open-drawer') ? 640 : PANEL_W)
					const ph = panel.offsetHeight > 0 ? panel.offsetHeight : Math.min(Math.round(vh * 0.7), 520)
					// Panel's right edge hugs the ball's left edge.
					let px = pos.x + FAB_W - pw
					let py = pos.y - ph - PANEL_GAP
					if (py < 8) py = pos.y + FAB_H + PANEL_GAP // ball near top -> panel below
					px = Math.max(8, Math.min(vw - pw - 8, px))
					py = Math.max(8, Math.min(vh - ph - 8, py))
					panelPos = { x: Math.round(px), y: Math.round(py) }
					placePanel()
				}
				placeFab()
				if (panelPos) placePanel()
				// Re-anchor the ball on its stored fraction whenever the viewport
				// changes (maximize / resolution / zoom); an open panel re-snaps to the
				// moved ball, a closed one re-snaps when it next opens.
				window.addEventListener('resize', () => { placeFab(); clampPanelSize(); if (!panel.hidden) snapPanelToFab() })
				let suppressFabClick = false
				/**
				 * Make `el` drag the FAB or the panel (`which` = 'fab' | 'panel').
				 * Movement under ~5px is treated as a click, so the FAB still toggles.
				 * Interactive children (buttons/icons) never start a drag.
				 */
				const makeDraggable = (el: any, which: any) => {
					const state = () => (which === 'fab' ? pos : panelPos)
					let sx = 0, sy = 0, bx = 0, by = 0, active = false, dragged = false
					const down = (e: any) => {
						if (e.button !== 0) return
						if (e.target && e.target.closest) {
							const hit = e.target.closest('button, a, input, [role="button"]')
							if (hit && hit !== el) return
						}
						active = true; dragged = false
						sx = e.clientX; sy = e.clientY
						const s = state(); bx = s.x; by = s.y
						try { el.setPointerCapture(e.pointerId) } catch {}
						el.classList.add('dsh-ego-dragging')
						e.preventDefault()
					}
					const move = (e: any) => {
						if (!active) return
						const dx = e.clientX - sx, dy = e.clientY - sy
						if (!dragged && Math.abs(dx) + Math.abs(dy) > 5) dragged = true
						if (dragged) {
							const s = state(); s.x = bx + dx; s.y = by + dy
							if (which === 'fab') paintFab()
							else placePanel()
						}
					}
					const up = (e: any) => {
						if (!active) return
						active = false
						el.classList.remove('dsh-ego-dragging')
						try { el.releasePointerCapture(e.pointerId) } catch {}
						if (dragged) {
							if (which === 'fab') suppressFabClick = true
							try {
								const r = toRatio(state(), which === 'fab' ? vpFab() : vpPanel())
								if (which === 'fab') ratio = r; else panelRatio = r
								localStorage.setItem(which === 'fab' ? DRAG_KEY : DRAG_PANEL_KEY, JSON.stringify(r))
							} catch {}
						}
					}
					el.addEventListener('pointerdown', down)
					el.addEventListener('pointermove', move)
					el.addEventListener('pointerup', up)
					el.addEventListener('pointercancel', up)
				}
				// Ball drags the ball; the panel header drags the panel. Independent.
				makeDraggable(fab, 'fab')
				makeDraggable(panel.querySelector('#dsh-ego-head'), 'panel')

				// ── user-resizable panel ─────────────────────────────────────
				// Three grips on the inside edge resize the floating panel itself;
				// the chrome's 尺寸预设 / 尺寸同步 still size the REAL browser window.
				// The chosen box persists in localStorage; 408px stays the default.
				const PANEL_SIZE_KEY = 'dsh.ego.watch.panelSize'
				const PANEL_MIN_W = 340, PANEL_MIN_H = 240
				let panelW = PANEL_W
				const clampPanelBox = (w: number, h: number) => ({
					w: Math.max(PANEL_MIN_W, Math.min(Math.max(PANEL_MIN_W, window.innerWidth - 16), w)),
					h: Math.max(PANEL_MIN_H, Math.min(Math.max(PANEL_MIN_H, window.innerHeight - 16), h)),
				})
				const applyPanelSize = (w: number, h: number | null) => {
					const box = clampPanelBox(w, h != null ? h : (panel.offsetHeight || PANEL_MIN_H))
					panelW = box.w
					panel.style.width = box.w + 'px'
					if (h != null) {
						panel.style.height = box.h + 'px'
						panel.style.maxHeight = 'none'
					}
				}
				const savePanelSize = () => {
					try {
						localStorage.setItem(PANEL_SIZE_KEY, JSON.stringify({ w: Math.round(panelW), h: Math.round(panel.offsetHeight) }))
					} catch {}
				}
				const clampPanelSize = () => {
					if (panel.hidden) return
					applyPanelSize(panel.offsetWidth || panelW, panel.offsetHeight)
				}
				try {
					const savedSize = JSON.parse(localStorage.getItem(PANEL_SIZE_KEY) || 'null')
					if (savedSize && Number.isFinite(savedSize.w)) {
						applyPanelSize(savedSize.w, Number.isFinite(savedSize.h) ? savedSize.h : null)
					}
				} catch {}
				const makePanelResizeHandle = (el: any, horizontal: boolean, vertical: boolean) => {
					let sx = 0, sy = 0, bw = 0, bh = 0, active = false
					const down = (e: any) => {
						if (e.button !== 0) return
						active = true
						sx = e.clientX; sy = e.clientY
						bw = panel.offsetWidth; bh = panel.offsetHeight
						try { el.setPointerCapture(e.pointerId) } catch {}
						el.classList.add('dsh-ego-dragging')
						e.preventDefault()
						e.stopPropagation()
					}
					const move = (e: any) => {
						if (!active) return
						applyPanelSize(horizontal ? bw + (e.clientX - sx) : bw, vertical ? bh + (e.clientY - sy) : bh)
					}
					const up = (e: any) => {
						if (!active) return
						active = false
						el.classList.remove('dsh-ego-dragging')
						try { el.releasePointerCapture(e.pointerId) } catch {}
						savePanelSize()
					}
					el.addEventListener('pointerdown', down)
					el.addEventListener('pointermove', move)
					el.addEventListener('pointerup', up)
					el.addEventListener('pointercancel', up)
				}
				const resizeRight = document.createElement('div')
				resizeRight.className = 'dsh-ego-panel-resize dsh-ego-panel-resize-right'
				resizeRight.title = wt('panelResizeHint')
				const resizeBottom = document.createElement('div')
				resizeBottom.className = 'dsh-ego-panel-resize dsh-ego-panel-resize-bottom'
				resizeBottom.title = wt('panelResizeHint')
				const resizeCorner = document.createElement('div')
				resizeCorner.className = 'dsh-ego-panel-resize dsh-ego-panel-resize-corner'
				resizeCorner.title = wt('panelResizeHint')
				panel.appendChild(resizeCorner)
				panel.appendChild(resizeRight)
				panel.appendChild(resizeBottom)
				makePanelResizeHandle(resizeRight, true, false)
				makePanelResizeHandle(resizeBottom, false, true)
				makePanelResizeHandle(resizeCorner, true, true)

				const setOpen = (open: any) => {
					if (open) {
						// Reveal then transition in, so the pop-out animation plays
						// (hidden -> display:flex would otherwise jump with no tween).
						panel.hidden = false
						panel.classList.remove('dsh-ego-panel-hide')
						// Snap the panel next to the ball each time it opens, so it
						// never appears at a surprise location.
						snapPanelToFab()
						// force a reflow so the browser sees the closed state first
						void panel.offsetHeight
						panel.classList.add('dsh-ego-panel-open')
						fab.classList.add('on')
						// Adopt the host's tracking mode (全模式 / 仅激活) before the first paint.
						void fetch(TRACKING_ROUTE, { cache: 'no-store' }).then((r) => r.json().catch((): any => null)).then((data: any) => {
							if (data && typeof data.all === 'boolean' && data.all !== trackAll) { trackAll = data.all; refresh() }
						}).catch(() => {})
						refresh()
						openStream()
						if (currentActiveId) watchLease.sync(selectedTabId || currentActiveId)
					} else {
						panel.classList.remove('dsh-ego-panel-open')
						// after the close transition ends, fully hide to free layout.
clearTimeout((panel as any)._dshHideT)
					;(panel as any)._dshHideT = setTimeout(() => {
							panel.classList.add('dsh-ego-panel-hide')
							panel.hidden = true
							fab.classList.remove('on')
						}, 280)
						try { if (sse) sse.close() } catch {}
						sse = null
						watchLease.deactivate()
						stopVideo()
					}
					try { localStorage.setItem(OPEN_KEY, open ? '1' : '0') } catch {}
				}
				// A real click (not a drag) toggles the panel; a drag suppresses it.
				fab.addEventListener('click', () => {
					if (suppressFabClick) { suppressFabClick = false; return }
					setOpen(panel.hidden)
				})
				closeBtn.addEventListener('click', () => setOpen(false))
				refreshBtn.addEventListener('click', () => {
					// Show a spinner so a manual refresh has clear feedback even when
					// the underlying picture is static (no visible change).
					refreshBtn.classList.add('spinning')
					window.setTimeout(() => refreshBtn.classList.remove('spinning'), 800)
					refresh()
				})
				historyBtn.addEventListener('click', () => setHistory(!historyOpen))

				// Show a login guide when an agent browser is actually showing
				// something, so the user knows where to log in (the separate
				// 'ego lite — agent' Chrome window) and can persist the login.
				const maybeShowLoginGuide = () => {
					if (disposed || dismissedGuides.login) return
					const hasPage = lastList.some(s => s.url && !s.url.startsWith('about:'))
					// Avoid stacking two guide strips above the main view (which would
					// squash it): the captcha strip takes priority when both apply.
					const show = hasPage && !captchaEl.classList.contains('show')
					loginEl.classList.toggle('show', show)
					loginNote.textContent = ''
					// Name the backend actually in use and drop the "save login" action
					// when it cannot apply (ego CLI / Tabbit own their profiles; headless
					// Lightpanda has no window at all).
					if (loginTxt) loginTxt.textContent = linkLoginLine(panelLink)
					const canFlush = linkFlushable(panelLink)
					if (loginBtn instanceof HTMLElement) loginBtn.hidden = !canFlush
					if (!canFlush) loginNote.textContent = wt('loginSelfPersist')
				}
				// Human-verification (CAPTCHA) reminder: if any live page reports a
				// challenge, flash a strip asking the user to complete it in the
				// browser window the panel is actually viewing.
				const maybeShowCaptchaGuide = () => {
					if (disposed || dismissedGuides.captcha) return
					const hit = lastList.find(s => s.humanCheck && s.humanCheck.detected)
					const show = !!hit
					captchaEl.classList.toggle('show', show)
					if (show && captchaKindEl) captchaKindEl.textContent = hit.humanCheck.kind || 'captcha'
					if (captchaHintEl) captchaHintEl.textContent = linkCaptchaLine(panelLink)
				}
				// Handoff strip: who is driving the page, and the one button that flips it.
				// The words and the button come from the same pure model the sidebar tab
				// uses (handoff-bar), so the two panels cannot disagree.
				let lastHandoffAt = 0
				const applyHandoff = (lease: any) => {
					lastLeaseOwner = String((lease && lease.owner) || 'none')
					if (disposed || !handoffEl) return
					const bar = handoffBarModel(lease)
					handoffEl.classList.toggle('show', bar.show)
					handoffEl.classList.toggle('live', bar.active)
					if (!handoffTxtEl) return
					handoffTxtEl.textContent = ''
					const b = document.createElement('b')
					b.textContent = wt(bar.titleKey)
					handoffTxtEl.appendChild(b)
					if (bar.detailKey) handoffTxtEl.appendChild(document.createTextNode(' — ' + wt(bar.detailKey, bar.detailParams)))
					if (!handoffBtnEl) return
					const btn = bar.buttons[0] || null
					handoffBtnEl.hidden = !btn
					if (!btn) return
					handoffBtnEl.textContent = wt(btn.labelKey)
					handoffBtnEl.title = wt(handoffButtonHint(btn.op))
					handoffBtnEl.classList.toggle('primary', btn.kind === 'primary')
					handoffBtnEl.onclick = () => {
						void fetch(HANDOFF_PANEL_ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: btn.op }) })
							.then(r => r.json())
							.then((j: any) => { if (j && j.lease) applyHandoff(j.lease); if (j) applySupport(j.support) })
							.catch(() => {})
					}
				}
				// Support strip: the desktop side was asked for help with a NATIVE window. Nothing in this
				// viewer changes during that call, so the only way a watcher learns it happened is this
				// line -- which is why it is rendered from the host's answer rather than inferred here.
				const applySupport = (support: any) => {
					if (disposed || !supportEl) return
					const active = !!(support && support.active)
					supportEl.classList.toggle('show', active)
					supportEl.classList.toggle('refused', active && support.ok === false)
					if (!active || !supportTxtEl) return
					supportTxtEl.textContent = wt(support.ok === false ? 'supportRefused' : 'supportOk', {
						tool: String(support.tool || 'wpm'),
						caller: String(support.caller || 'bcdp'),
						age: String(support.ageSec ?? 0),
						code: String(support.refusal || ''),
					})
				}
				// 4s 节流：租约倒计时会走，但绝不为了一条横幅把 SSE 的每个事件都变成
				// 一次 POST；面板本来就在 500ms 级别刷新。
				const refreshHandoff = () => {
					if (disposed) return
					const now = Date.now()
					if (now - lastHandoffAt < 4000) return
					lastHandoffAt = now
					void fetch(HANDOFF_PANEL_ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op: 'status' }) })
						.then(r => r.json())
						.then((j: any) => { if (j && j.lease) applyHandoff(j.lease); if (j) applySupport(j.support) })
						.catch(() => {})
				}
				// "已登录，保存" → POST /api/bcdp/flush, which forces the agent
				// browser's persistent cookies down to its on-disk profile so a
				// later DSH/browser restart does not drop the login.
				loginBtn.addEventListener('click', () => {
					void (async () => {
						loginBtn.classList.add('saving')
						loginBtn.textContent = wt('loginSaving')
						try {
							const r = await fetch(FLUSH_ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
							const j = await r.json()
							if (j && j.ok) loginNote.textContent = wt('loginSaved', { n: j.total ?? '' })
							else loginNote.textContent = (j?.error ? wt('loginNotConnected') : wt('loginFailed'))
						} catch {
							loginNote.textContent = wt('loginFailed')
						} finally {
							loginBtn.classList.remove('saving')
							loginBtn.textContent = wt('loginBtn')
						}
					})()
				})

				document.body.appendChild(fab)
				document.body.appendChild(panel)

				// Start collapsed: the FAB is the persistent entry point and should
				// not disappear just because a previous session left the panel open.
				// Ignore any stale OPEN_KEY so the ball always shows on load.
				try { localStorage.removeItem(OPEN_KEY) } catch {}
				panel.hidden = true
				fab.classList.remove('on')
				refresh()
				const onVisibility = () => { if (document.visibilityState !== 'hidden' && !panel.hidden) { if (!sse) openStream(); watchLease.sync(selectedTabId || currentActiveId) } }
				document.addEventListener('visibilitychange', onVisibility)

				return () => {
					disposed = true
					spacesCoalescer.cancel()
					if (liveFlushRaf != null) try { window.cancelAnimationFrame(liveFlushRaf) } catch {}
					if (followTimer) window.clearTimeout(followTimer)
					if (reconnectFallbackTimer) window.clearTimeout(reconnectFallbackTimer)
					document.removeEventListener('visibilitychange', onVisibility)
					watchLease.dispose(); stopVideo()
					keyboardProxy.dispose()
					try { pickCtl.disable() } catch {}
					try { if (sse) sse.close() } catch {}
					fab.remove()
					panel.remove()
					style.remove()
				}
		}

		// ── Sidebar Tab (React UI + vanilla LivePreviewController) ─────────────
		// Registered via ctx.betterSidebar.registerTab() when the sidebar service
		// is available. The Tab reuses the same /api/bcdp/spaces + /api/bcdp/stream
		// data sources as the floating panel but renders through React into the
		// sidebar's tab content area instead of a fixed-position overlay.
		const INPUT_ROUTE = bcdpRoute('/api/bcdp/input')
		const FLUSH_ROUTE = bcdpRoute('/api/bcdp/flush')
		const WINDOW_SIZE_ROUTE = bcdpRoute('/api/bcdp/window-size')
		const PANEL_NAVIGATE_ROUTE = bcdpRoute('/api/bcdp/navigate')
		const FRAME_FOLLOW_MIN_MS = 350

		// ── Panel size → real browser window (size sync) ────────────────────────
		// With the toggle unlocked, resizing the live stage resizes the REAL agent
		// browser window (Browser.setWindowBounds host-side), so the page reflows
		// at the size the user is drawing. Sends are debounced (a drag emits per
		// pixel), skipped when the stage did not actually change, and blocked
		// unless the change came from the user's OWN pointer drag — otherwise a
		// window resize that follows our own request would chase the sidebar
		// width and shrink the browser to nothing.
		const SIZE_SYNC_KEY = 'dsh-browser-cdp:size-sync'
		function sizeSyncStored(): boolean {
			try { return window.localStorage.getItem(SIZE_SYNC_KEY) === '1' } catch (e) { return false }
		}
		function sizeSyncStore(enabled: boolean) {
			try { window.localStorage.setItem(SIZE_SYNC_KEY, enabled ? '1' : '0') } catch (e) { /* ignore */ }
		}
		function createWindowSizeSync() {
			let enabled = false
			let element: any = null
			let observer: any = null
			let timer: any = null
			let inFlight = false
			let baseWidth = 0
			let pointerDown = false
			let dragUntil = 0
			let lastAt = 0
			function onPointerDown() { pointerDown = true }
			function onPointerUp() {
				if (!pointerDown) return
				pointerDown = false
				dragUntil = Date.now() + 350
				if (enabled) schedule()
			}
			function stageWidth() { return Math.round((element && element.clientWidth) || 0) }
			function schedule() {
				if (timer !== null) return
				timer = setTimeout(send, 180)
			}
			function send() {
				timer = null
				if (!enabled || !element) return
				const w = stageWidth()
				if (w < 120) return
				const now = Date.now()
				if (!pointerDown && now > dragUntil) { baseWidth = w; return }
				const delta = w - baseWidth
				if (Math.abs(delta) < 12) return
				if (now - lastAt < 200) { schedule(); return }
				if (inFlight) { schedule(); return }
				inFlight = true
				lastAt = now
				const sentBase = w
				postJson(WINDOW_SIZE_ROUTE, { delta: delta }).then(function (parsed: any) {
					if (parsed && parsed.ok === true) baseWidth = sentBase
				}).catch(function (): any { return null }).then(function () { inFlight = false })
			}
			function attach(el: any) {
				element = el || null
				if (!enabled) return
				if (observer !== null) { observer.disconnect(); observer = null }
				if (element && typeof ResizeObserver !== 'undefined') {
					try {
						observer = new ResizeObserver(function () { if (enabled) schedule() })
						observer.observe(element)
					} catch (e) { observer = null }
				}
				if (baseWidth === 0) baseWidth = stageWidth()
			}
			function setEnabled(next: any) {
				enabled = next === true
				sizeSyncStore(enabled)
				if (!enabled) {
					if (timer !== null) { clearTimeout(timer); timer = null }
					if (observer !== null) { observer.disconnect(); observer = null }
					document.removeEventListener('pointerdown', onPointerDown, true)
					document.removeEventListener('pointerup', onPointerUp, true)
					return
				}
				// Unlocking arms the drag mapping only: the browser window keeps its
				// current size until the user actually drags.
				baseWidth = stageWidth()
				lastAt = 0
				document.addEventListener('pointerdown', onPointerDown, true)
				document.addEventListener('pointerup', onPointerUp, true)
				if (element) attach(element)
			}
			function dispose() {
				if (timer !== null) { timer = null }
				if (observer !== null) { observer.disconnect(); observer = null }
				document.removeEventListener('pointerdown', onPointerDown, true)
				document.removeEventListener('pointerup', onPointerUp, true)
				element = null
			}
			return {
				isEnabled: function () { return enabled },
				setEnabled: setEnabled,
				attach: attach,
				dispose: dispose,
			}
		}

		// Aspect-ratio presets shared by both surfaces (label → height/width).
		const SIZE_PRESETS = [
			{ label: '16:9', ratio: '16:9' },
			{ label: '4:3', ratio: '4:3' },
			{ label: '21:9', ratio: '21:9' },
			{ label: '1:1', ratio: '1:1' },
			{ label: '9:16', ratio: '9:16' },
		]

		/** Panel refresh / URL: ONE body shape for both host routes. */
		function panelNavigate(url: any, reload: any): Promise<any> {
			const body = reload ? { reload: true } : { url: String(url || '') }
			return postJson(PANEL_NAVIGATE_ROUTE, body)
		}
		/** Size sync / presets / maximize. */
		function panelWindowSize(body: any): Promise<any> {
			return postJson(WINDOW_SIZE_ROUTE, body || {})
		}
		/** Normalize whatever the user typed into an absolute URL. */
		function normalizeUrlInput(entered: any): string {
			let url = String(entered || '').trim()
			if (url === '') return ''
			if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = 'https://' + url
			return url
		}

		// ── Tab CSS (scoped under .dsh-ego-side-root) ──────────────────────────
		// Separate from PANEL_CSS (the floating panel's styles): the Tab lives
		// inside the sidebar's content area, so no fixed positioning / FAB / drag.
		// Selectors are class-scoped to avoid clashing with the floating panel's
		// #dsh-ego-* IDs (both paths can coexist in the bundle, only one runs).
		const TAB_CSS = `
.dsh-ego-side-root {
  display: flex; flex-direction: column; height: 100%; min-height: 0;
  overflow: hidden; color: inherit; background: transparent;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
}
.dsh-ego-side-root * { box-sizing: border-box; }

.dsh-ego-side-head {
  display: flex; align-items: center; gap: 4px; padding: 8px 10px;
  border-bottom: 1px solid rgba(128,128,128,.18); flex-shrink: 0;
}
.dsh-ego-side-title {
  flex: 1; font-size: 12.5px; font-weight: 600; letter-spacing: .2px;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  display: flex; align-items: center; gap: 5px; opacity: .85;
}
.dsh-ego-side-title svg { width: 14px; height: 14px; flex-shrink: 0; }
.dsh-ego-side-iconbtn {
  background: transparent; border: none; cursor: pointer;
  width: 26px; height: 26px; border-radius: 7px; padding: 0;
  display: flex; align-items: center; justify-content: center;
  color: inherit; opacity: .6;
  transition: background .15s ease, opacity .15s ease;
}
.dsh-ego-side-iconbtn:hover { background: rgba(128,128,128,.18); opacity: 1; }
.dsh-ego-side-iconbtn.off { opacity: .4; }
.dsh-ego-side-iconbtn.spinning svg { animation: dsh-ego-side-spin .7s linear infinite; }
@keyframes dsh-ego-side-spin { to { transform: rotate(360deg); } }

/* ---- guide strips (login / captcha) ---- */
.dsh-ego-side-login, .dsh-ego-side-captcha {
  display: flex; align-items: center; gap: 7px; margin: 0 10px 7px; padding: 6px 9px;
  border-radius: 8px; font-size: 11px; line-height: 1.4;
  /* Narrow sidebar: wrap instead of squeezing the sentence to one character. */
  flex-wrap: wrap; row-gap: 5px;
  /* The strip is a query container so the secondary bits can step aside when the
     sidebar gets too narrow for them (see @container below). */
  container-type: inline-size;
}
@container (max-width: 260px) {
  /* Decoration only: the captcha kind pill steps aside. Every text line keeps
     rendering — it just shrinks proportionally and wraps. */
  .dsh-ego-side-captcha-kind { display: none; }
}
.dsh-ego-side-login {
  border: 1px solid rgba(255,214,10,.3); background: rgba(255,214,10,.1);
}
.dsh-ego-side-captcha {
  border: 1px solid rgba(255,69,58,.4); background: rgba(255,69,58,.13);
}
.dsh-ego-side-login .dsh-ego-side-login-txt { flex: 2 1 11em; min-width: 0; overflow-wrap: anywhere; }
.dsh-ego-side-login .dsh-ego-side-login-txt b { color: #ffd60a; }
.dsh-ego-side-login-btn {
  flex: none; background: #0a84ff; color: #fff; border: none; border-radius: 7px;
  font-size: 10.5px; padding: 4px 9px; cursor: pointer; white-space: nowrap;
  transition: background .15s ease;
}
.dsh-ego-side-login-btn:hover { background: #338cff; }
.dsh-ego-side-login-btn.saving { opacity: .55; pointer-events: none; }
.dsh-ego-side-login-note { flex: 1 1 9em; min-width: 0; max-width: 100%; font-size: 10px; opacity: .6;
  white-space: normal; overflow-wrap: anywhere; }
.dsh-ego-side-captcha-txt { flex: 2 1 11em; min-width: 0; overflow-wrap: anywhere; }
.dsh-ego-side-captcha-txt b { color: #ff6961; }
.dsh-ego-side-captcha-kind {
  flex: none; font-size: 9.5px; padding: 2px 7px; border-radius: 999px;
  background: rgba(255,255,255,.15); text-transform: uppercase; letter-spacing: .3px;
}

/* ---- handoff strip: who is driving this page ---- */
/* Blue when a person holds the lease (the agent is blocked, that is the point of
   the banner); neutral when idle so it reads as a quiet affordance, not a warning. */
.dsh-ego-side-handoff {
  display: flex; align-items: center; gap: 7px; margin: 0 10px 7px; padding: 6px 9px;
  border-radius: 8px; font-size: 11px; line-height: 1.4; flex-wrap: wrap; row-gap: 5px;
  border: 1px solid rgba(77,107,254,.3); background: rgba(77,107,254,.08);
}
.dsh-ego-side-handoff.live {
  border-color: rgba(255,159,10,.45); background: rgba(255,159,10,.14);
}
.dsh-ego-side-handoff-txt { flex: 2 1 11em; min-width: 0; overflow-wrap: anywhere; }
.dsh-ego-side-handoff.live .dsh-ego-side-handoff-txt b { color: #ff9f0a; }
.dsh-ego-side-handoff-btn {
  flex: none; background: rgba(255,255,255,.14); color: inherit; border: none; border-radius: 7px;
  font-size: 10.5px; padding: 4px 9px; cursor: pointer; white-space: nowrap;
  transition: background .15s ease;
}
.dsh-ego-side-handoff-btn:hover { background: rgba(255,255,255,.24); }
.dsh-ego-side-handoff-btn.primary { background: #0a84ff; color: #fff; }
.dsh-ego-side-handoff-btn.primary:hover { background: #338cff; }

/* ---- tab strip: frosted pills ---- */
/* The SIDEBAR strip is a different component from the floating panel's, and it
   used to scroll horizontally — that is the scrollbar the user kept reporting
   while every wrap fix landed on the floating panel's strip. Wrap here too, and
   pin the width chain so the flex container is actually constrained. */
.dsh-ego-side-tabs {
  display: flex; flex-wrap: wrap; align-content: flex-start; gap: 5px; padding: 7px 10px;
  flex-shrink: 0; border-bottom: 1px solid rgba(128,128,128,.12);
  overflow-x: hidden; overflow-y: auto; max-height: 96px;
  scrollbar-width: thin; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box;
}
.dsh-ego-side-tabs:empty { display: none; }
.dsh-ego-side-tab {
  display: inline-flex; align-items: center; gap: 5px; max-width: 100%; min-width: 0;
  white-space: nowrap; padding: 4px 10px; border-radius: 999px; cursor: pointer;
  font-size: 11px; flex: 0 1 auto;
  border: 1px solid rgba(128,128,128,.2); background: rgba(128,128,128,.12);
  opacity: .7; transition: background .15s, opacity .15s, border-color .15s;
}
.dsh-ego-side-tab > .dsh-ego-side-tabtxt { overflow: hidden; text-overflow: ellipsis; max-width: 150px; }
/* Window badge: two Tabbit windows with the same pages otherwise read as
   duplicated tabs. */
.dsh-ego-side-tab > .dsh-ego-side-tabwin {
  flex-shrink: 0; font-size: 9px; line-height: 12px; padding: 0 3px; border-radius: 4px;
  border: 1px solid currentColor; opacity: .55; letter-spacing: .2px;
}
/* M4 — human-verification glyph on the row; M8 — open-page count at the tail. */
.dsh-ego-side-tab > .dsh-ego-side-tabwarn { flex-shrink: 0; color: #e0a520; font-size: 10px; }
.dsh-ego-side-tabcount { flex-shrink: 0; align-self: center; font-size: 10px; opacity: .55; padding-left: 2px; }
.dsh-ego-side-tab:hover { opacity: 1; background: rgba(128,128,128,.2); }
.dsh-ego-side-tab.active {
  background: #0a84ff; color: #fff; border-color: transparent; opacity: 1;
  box-shadow: 0 2px 8px rgba(10,132,255,.3);
}
.dsh-ego-side-tabdot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; opacity: .5; flex-shrink: 0; }
.dsh-ego-side-tab.active .dsh-ego-side-tabdot { background: #fff; opacity: 1; }
.dsh-ego-side-tabclose {
  flex-shrink: 0; width: 13px; height: 13px; line-height: 12px; text-align: center;
  border-radius: 50%; font-size: 11px; opacity: .5; margin-left: 1px;
}
.dsh-ego-side-tabclose:hover { background: rgba(255,255,255,.2); color: #ff453a; opacity: 1; }

/* ---- main body ---- */
.dsh-ego-side-body { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow-y: auto; padding: 10px; }
.dsh-ego-side-empty { padding: 20px 12px; text-align: center; font-size: 12px; opacity: .5; line-height: 1.7; }

/* flex:1 makes this a definite-height flex item so the img height:100% resolves.
   Keep min-height:60px as the original floor (do NOT add a second min-height:0). */
.dsh-ego-side-liveview { display: flex; flex-direction: column; flex: 1; gap: 7px; min-height: 60px; overflow: hidden; }
.dsh-ego-side-livebadge {
  font-size: 10.5px; opacity: .6; letter-spacing: .2px;
  display: flex; align-items: center; gap: 6px; flex-wrap: wrap;
}
.dsh-ego-side-state-dot {
  display: inline-block; width: 7px; height: 7px; border-radius: 50%;
  background: #30d158; box-shadow: 0 0 5px #30d15888; flex-shrink: 0;
  animation: dsh-ego-side-breathe 2.4s ease-in-out infinite;
}
.dsh-ego-side-state-dot.busy { background: #30d158; box-shadow: 0 0 6px #30d158bb; animation: none; }
.dsh-ego-side-state-dot.pin { background: #0a84ff; box-shadow: 0 0 5px #0a84ff88; animation: none; }
@keyframes dsh-ego-side-breathe {
  0%, 100% { box-shadow: 0 0 2px #30d15822; opacity: .5; }
  50%      { box-shadow: 0 0 10px #30d158ee; opacity: 1; }
}
.dsh-ego-side-back {
  background: rgba(128,128,128,.18); border: 1px solid rgba(128,128,128,.2);
  border-radius: 6px; cursor: pointer; font-size: 10.5px; padding: 2px 8px;
  display: inline-flex; align-items: center; gap: 3px;
  transition: background .15s ease; color: inherit;
}
.dsh-ego-side-back:hover { background: rgba(128,128,128,.3); }
.dsh-ego-side-back.dsh-ego-pick-on { background: rgba(56,189,248,.28); color: #0ea5e9; }
.dsh-ego-side-back.on { background: rgba(217,119,87,.35); border-color: rgba(217,119,87,.6); }
.dsh-ego-side-presets {
  display: inline-flex; gap: 3px; padding: 3px; border-radius: 7px;
  background: rgba(128,128,128,.12); border: 1px solid rgba(128,128,128,.18);
}
.dsh-ego-side-preset-item {
  background: transparent; border: none; color: inherit; cursor: pointer;
  font-size: 10.5px; padding: 2px 7px; border-radius: 5px; opacity: .8;
}
.dsh-ego-side-preset-item:hover { background: rgba(128,128,128,.24); opacity: 1; }
/* size-sync stage: the live image sits in a positioned box so the edge/
   corner handles can overlay it. */
.dsh-ego-side-stage { position: relative; display: flex; align-items: center; justify-content: center; flex: 1; min-height: 0; min-width: 0; overflow: hidden; }
.dsh-ego-side-resize { position: absolute; z-index: 6; background: transparent; }
.dsh-ego-side-resize-right { top: 0; bottom: 0; right: 0; width: 10px; cursor: col-resize; }
.dsh-ego-side-resize-bottom { left: 0; right: 0; bottom: 0; height: 10px; cursor: row-resize; }
.dsh-ego-side-resize-corner { right: 0; bottom: 0; width: 18px; height: 18px; cursor: nwse-resize; }
.dsh-ego-size-unlocked .dsh-ego-side-resize-right,
.dsh-ego-size-unlocked .dsh-ego-side-resize-bottom { background: rgba(217,119,87,.14); }
.dsh-ego-size-unlocked .dsh-ego-side-resize-corner {
  background: rgba(217,119,87,.3); border-bottom-right-radius: 9px;
}
/* Green frame = this image belongs to the browser's ACTIVE tab. In 全模式 every
   tab has its own picture, so the outline is what marks the live one. */
.dsh-ego-side-stage.is-live { box-shadow: 0 0 0 2px #30d158, 0 0 12px rgba(48,209,88,.3); border-radius: 11px; }
.dsh-ego-side-tab.is-live .dsh-ego-side-tabdot { background: #30d158; box-shadow: 0 0 6px #30d158; }
.dsh-ego-side-tab.is-live .dsh-ego-side-tabtxt { font-weight: 600; }
.dsh-ego-side-resize:hover { background: rgba(217,119,87,.5) !important; }
.dsh-ego-side-liveimg {
  width: 100%; border-radius: 9px; display: block;
  height: 100%; max-width: 100%; max-height: 100%; object-fit: contain;
  border: 1px solid rgba(128,128,128,.2); background: #000;
  user-select: none; -webkit-user-select: none; touch-action: none;
  will-change: transform; cursor: grab;
}
.dsh-ego-side-livetitle { font-size: 12px; font-weight: 600; }
.dsh-ego-side-liveurl { font-size: 10.5px; opacity: .55; word-break: break-all; }
.dsh-ego-side-liveurl.dsh-ego-side-hint { color: #75c2ff; font-style: italic; font-weight: 500; opacity: 1; }
.dsh-ego-side-hint { animation: dsh-ego-side-hint-in .2s ease; }
@keyframes dsh-ego-side-hint-in { from { opacity: .3 } to { opacity: 1 } }

/* ---- history overlay (covers the body area) ---- */
.dsh-ego-side-history {
  flex: 1; min-height: 0; display: flex; flex-direction: column;
  overflow: hidden;
}
.dsh-ego-side-historyhead {
  padding: 8px 10px; font-size: 11px; font-weight: 600; opacity: .6;
  display: flex; align-items: center; gap: 5px;
  border-bottom: 1px solid rgba(128,128,128,.1); flex-shrink: 0;
}
.dsh-ego-side-historyhead svg { width: 11px; height: 11px; }
.dsh-ego-side-historylist { overflow-y: auto; padding: 5px; }
.dsh-ego-side-hitem {
  display: flex; gap: 7px; align-items: center; padding: 5px; border-radius: 8px;
  cursor: pointer; transition: background .15s ease;
}
.dsh-ego-side-hitem:hover { background: rgba(128,128,128,.15); }
.dsh-ego-side-hitem.active { background: rgba(10,132,255,.15); }
.dsh-ego-side-hat { flex: none; width: 22px; height: 22px; border-radius: 6px; font: inherit; font-size: 12px;
  line-height: 1; cursor: pointer; border: 1px solid rgba(128,128,128,.28); background: transparent; opacity: 0;
  transition: opacity .15s ease, background .15s ease; color: inherit; }
.dsh-ego-side-hitem:hover .dsh-ego-side-hat { opacity: .8; }
.dsh-ego-side-hat:hover { opacity: 1; background: rgba(10,132,255,.4); color: #fff; }
.dsh-ego-side-hat.busy { opacity: 1; color: rgba(128,128,128,.6); }
.dsh-ego-side-hat.done { opacity: 1; background: #30d158; color: #000; border-color: transparent; }
.dsh-ego-side-hat.err { opacity: 1; background: #ff453a; color: #fff; border-color: transparent; }
.dsh-ego-side-hthumb {
  width: 52px; height: 38px; border-radius: 5px; object-fit: cover; background: #000;
  flex-shrink: 0; border: 1px solid rgba(128,128,128,.2);
}
.dsh-ego-side-hinfo { min-width: 0; flex: 1; }
.dsh-ego-side-htitle { font-size: 10px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-ego-side-hurl { font-size: 9.5px; opacity: .5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dsh-ego-side-hactive { color: #30d158; font-size: 9.5px; }
.dsh-ego-side-hnone { padding: 16px 8px; text-align: center; font-size: 10.5px; opacity: .4; }
`

		// ── LivePreviewController ───────────────────────────────────────────────
		// Vanilla class holding all mutable watch state + SSE/poll/input/zoom
		// logic. Extracted from the floating panel's imperative DOM code so the
		// React Tab component can subscribe to a snapshot store and delegate
		// pointer/wheel events to controller methods. The controller holds a ref
		// to the live <img> element (set via setLiveImg) so it can swap src in
		// place at rAF cadence without triggering React re-renders per frame.
		// `ctx` is stored so the controller can call ctx.get('betterSidebar')
		// to auto-open the Tab on the first bcdp_* tool call.
		/**
		 * M1.6 — quote a picked element into the conversation composer.
		 * 2026-09-23 revision 2: NO auto-submit, ever. Elements from ONE page
		 * accumulate into ONE dictionary block, wrapped like the image
		 * attachments are — the block carries its source CDP connection
		 * (endpoint + targetId) so the agent can find the element's DOM again
		 * (backendNodeId is directly addressable via bcdp_cdp DOM.describeNode).
		 * Format inside the draft（@mention 精髓：被替换字段以 @ 开头）:
		 *   @"picks/<file>.json"
		 * — 显示层把该 token 替换成文件片；归档 JSON
		 *   {"cdpEndpoint":..., "targetId":..., "pageUrl":..., "elements":[...]}
		 *   存 <workspace>/picks/<file>.json，dock 卡按引用取回渲染。
		 */
		// ── 点选引用卡（conversation.input.dock 贡献者，order 0 = todo 同级）──
		// @mention 模型：composer 只留 @"picks/<file>.json" 短引用（宿主显示层
		// 把它替换成文件片），卡片按引用异步取回归档内容渲染 chip；同页合并
		// 改写归档后每 5s 重读刷新；✕ 只摘引用 token（归档文件保留）。样式走
		// 幂等 <style>（不透明实底 + input-traffic 同款限宽公式 + auto margins
		// 居中，亮暗双态）。
		// 诊断：window.__dshBrowserCdpDeco { stage, refs, draftLen }。
		function injectPickCardStyles() {
			if (document.getElementById('dsh-cdp-picks-styles') !== null) return
			const style = document.createElement('style')
			style.id = 'dsh-cdp-picks-styles'
			style.textContent = "[data-dsh-cdp-picks-card] {\n  box-sizing: border-box; flex: none;\n  display: grid; gap: 4px; padding: 8px 10px;\n  font: inherit; font-size: 12px;\n  color: #1d1d1f; background: #f7f7f9;\n  border: 1px solid rgba(0, 0, 0, 0.16); border-radius: 12px;\n  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);\n  /* input-traffic 同款限宽 + 居中：卡宽限制在内容列（拖动范围）内，两侧留出\n     clearance，auto margins 在 dock 带内居中，永不顶满整窗 */\n  margin-left: auto;\n  margin-right: auto;\n  width: min(\n    calc(100% - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-side-clearance, 16px) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px)),\n    calc(var(--dsh-chat-content-width, 100%) - var(--dsh-composer-dock-inset, 8px) - var(--dsh-composer-dock-inset, 8px))\n  );\n  overflow-y: auto; max-height: 40vh;\n}\n@media (prefers-color-scheme: dark) {\n  [data-dsh-cdp-picks-card] { color: #f2f2f7; background: #1c1c1e; border-color: rgba(255, 255, 255, 0.18); }\n}\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-sub { font-size: 11px; color: rgba(60, 60, 67, 0.62); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-chip { display: flex; align-items: baseline; gap: 6px; padding: 3px 8px; background: rgba(120, 120, 128, 0.12); border: 1px solid rgba(0, 0, 0, 0.1); border-radius: 8px; min-width: 0; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-num { font-weight: 700; flex: none; color: rgba(60, 60, 67, 0.62); }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-tag { font-weight: 600; flex: none; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-desc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-close { margin-left: auto; flex: none; font: inherit; font-size: 12px; cursor: pointer; border: none; background: none; color: rgba(60, 60, 67, 0.62); padding: 0 2px; border-radius: 6px; }\n[data-dsh-cdp-picks-card] .dsh-cdp-picks-close:hover { background: rgba(120, 120, 128, 0.18); }\n@media (prefers-color-scheme: dark) {\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-sub { color: rgba(235, 235, 245, 0.62); }\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-chip { background: rgba(120, 120, 128, 0.24); border-color: rgba(255, 255, 255, 0.12); }\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-num { color: rgba(235, 235, 245, 0.62); }\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-close { color: rgba(235, 235, 245, 0.62); }\n  [data-dsh-cdp-picks-card] .dsh-cdp-picks-close:hover { background: rgba(120, 120, 128, 0.3); }\n}"
			document.head.appendChild(style)
		}
		function CdpPicksDockCard(props: any) {
			const input = props.input
			const h = React.createElement
			const tick = React.useState(0)
			const setTick = tick[1]
			// 宿主标准 props（SessionStandardProps）带 Session 身份 + 公共输入动作
			// ——latch 供 deliver 插原子引用片用（effect 里写，render 期无副作用）
			const offeredSession = props && props.sessionId !== undefined && props.sessionId !== null ? String(props.sessionId) : null
			const offeredActions = props && props.inputActions ? props.inputActions : null
			React.useEffect(function () {
				if (offeredSession === null) return
				latchPickInputActions(offeredSession, offeredActions)
			}, [offeredSession, offeredActions])
			// picks-load 的会话来源：inject 下发的字符串优先，宿主标准 props 兜底
			const sid = typeof props.session === 'string' && props.session !== '' ? props.session : offeredSession
			React.useEffect(function () {
				const timer = window.setInterval(function () { setTick(function (n: any) { return n + 1 }) }, 1000)
				return function () { window.clearInterval(timer) }
			}, [])
			const snap = readDraftText(input)
			const refRe = /@"(picks\/[^"\s]+\.json)"/g
			const refs: any[] = []
			let mm
			while ((mm = refRe.exec(snap)) !== null) refs.push({ file: mm[1], line: mm[0] })
			try { (window as any).__dshBrowserCdpDeco = { stage: refs.length ? 'rendered' : 'no-refs', refs: refs.length, draftLen: snap.length, sid: sid ? 'yes' : 'no', latch: pickInputActionsLatch.sessionId ? 'yes' : 'no' } } catch (e) {}
			const loadedState = React.useState({})
			const contents = loadedState[0], setContents = loadedState[1]
			const errState = React.useState({})
			const errs = errState[0], setErrs = errState[1]
			const filesKey = refs.map(function (r: any) { return r.file }).join('|')
			const reloadState = React.useState(0)
			const reloadKey = reloadState[0]
			const setReloadKey = reloadState[1]
			// Live tab metadata for the quoted targets. The @ bucket and the panel
			// read the SAME /api/bcdp/spaces list, so a quoted tab's title/url track
			// the real page at ~3s (the element list below stays the capture-time
			// snapshot it was when the user clicked @).
			const liveState = React.useState({})
			const liveMeta = liveState[0]
			const setLiveMeta = liveState[1]
			React.useEffect(function () {
				let cancelled = false
				fetch(SPACES_ROUTE, { cache: 'no-store' }).then(function (res) { return res.json().catch(function (): any { return null }) }).then(function (data: any) {
					if (cancelled || !data || !Array.isArray(data.spaces)) return
					const map: any = {}
					for (let i = 0; i < data.spaces.length; i++) {
						const s = data.spaces[i]
						if (s && s.targetId != null) map[String(s.targetId)] = { url: s.url || '', title: s.title || '', active: s.active === true }
					}
					setLiveMeta(map)
				}).catch(function () {})
				return function () { cancelled = true }
			}, [Math.floor(tick[0] / 3)])
			// 归档文件可能被同页合并改写（deliver 原文件重写），快照里看不出——
			// 每 5s 重读一次引用的归档（本地文件读，开销可忽略），token→归档名
			// 去掉 picks/ 前缀（网关文件名校验只收 basename）。失败显码不吞：
			// 计数恒 0 而用户看不到原因是上次真机排障的最大代价。
			React.useEffect(function () {
				let cancelled = false
				refs.forEach(function (r: any) {
					postJson('/bcdp/api/picks-load', { file: r.file.slice('picks/'.length), session: sid }).then(function (res: any) {
						if (cancelled) return
						if (res && res.ok !== false && res.value) {
							const content = String(res.value.content || '')
							setContents(function (prev: any) { const n = Object.assign({}, prev); n[r.file] = content; return n })
							setErrs(function (prev: any) { if (!(r.file in prev)) return prev; const n = Object.assign({}, prev); delete n[r.file]; return n })
						} else {
							const code = res && res.error && res.error.code ? String(res.error.code) : 'load-failed'
							setContents(function (prev: any) { const n = Object.assign({}, prev); n[r.file] = ''; return n })
							setErrs(function (prev: any) { const n = Object.assign({}, prev); n[r.file] = code; return n })
						}
					}).catch(function () {
						if (cancelled) return
						setContents(function (prev: any) { const n = Object.assign({}, prev); n[r.file] = ''; return n })
						setErrs(function (prev: any) { const n = Object.assign({}, prev); n[r.file] = 'load-failed'; return n })
					})
				})
				return function () { cancelled = true }
			}, [filesKey, reloadKey, Math.floor(tick[0] / 5)])
			if (refs.length === 0) return null
			function removeRef(line: any) {
				const cur = readDraftText(input)
				const idx = cur.indexOf(line)
				if (idx < 0) return
				let next = cur.slice(0, idx) + cur.slice(idx + line.length)
				next = next.replace(/^\s*\n+/, '').replace(/\n+\s*$/, '')
				input.setDraft(next)
			}
			function recapture(r: any, targetId: string, live: any) {
				if (targetId === '') return
				postJson('/bcdp/api/tab-anchor-report', {
					targetId: targetId,
					session: sid,
					file: r.file.slice('picks/'.length),
					...(live && live.url ? { url: live.url } : {}),
					...(live && live.title ? { title: live.title } : {}),
				}).then(function (res: any) {
					if (res && res.ok !== false) setReloadKey(function (n: number) { return n + 1 })
				}).catch(function () {})
			}
			return h('div', { style: { display: 'grid', gap: '6px' } }, refs.map(function (r: any) {
				const content = contents[r.file]
				let elements: any[] = []
				let pageTitle = ''
				let pageUrl = ''
				let isTabReport = false
				let truncated = false
				let degraded = ''
				let targetId = ''
				let reportSource = ''
				if (typeof content === 'string' && content !== '') {
					try {
						const obj = JSON.parse(content)
						elements = (obj && obj.elements) || []
						pageTitle = (obj && obj.pageTitle) || ''
						pageUrl = (obj && obj.pageUrl) || ''
						isTabReport = !!(obj && obj.type === 'tab-anchor-report')
						truncated = !!(obj && obj.truncated)
						degraded = (obj && obj.degraded) || ''
						targetId = (obj && obj.targetId) ? String(obj.targetId) : ''
						reportSource = (obj && obj.source) ? String(obj.source) : ''
					} catch (e) { pageTitle = '' }
				}
				const live = targetId !== '' ? (liveMeta as any)[targetId] : null
				const liveTitle = (live && live.title) || ''
				const liveUrl = (live && live.url) || ''
				// 计数三态：空内容不给 0——要么加载中（…），要么亮错误码（⚠ no-workspace
				// / not-found / load-failed），用户看得见故障不再瞎猜。
				let countText: any
				if (typeof content !== 'string' || content === '') countText = errs[r.file] ? '⚠ ' + errs[r.file] : '…'
				else if (degraded) countText = wt('pickCardElements', { n: 0 }) + ' · ⚠ ' + degraded
				else countText = wt('pickCardElements', { n: elements.length }) + (truncated ? '+' : '') + (isTabReport ? ' ' + wt('pickCardSnapshotTag') : '')
				const head = h('div', { className: 'dsh-cdp-picks-head' },
					h('span', { style: { fontWeight: 700 } }, isTabReport ? '🌐 ' + (liveTitle || pageTitle || wt('pickCardTitle')) : '🌐 ' + wt('pickCardTitle')),
					h('span', { className: 'dsh-cdp-picks-sub' }, '@' + r.file),
					h('span', { className: 'dsh-cdp-picks-sub' }, liveUrl || pageUrl || pageTitle),
					isTabReport && live ? h('span', { className: 'dsh-cdp-picks-sub', title: reportSource || 'live' }, '● ' + wt('pickCardLive')) : null,
					h('span', { className: 'dsh-cdp-picks-sub' }, countText),
					isTabReport && targetId !== '' ? h('button', { type: 'button', title: wt('pickCardRecaptureHint'), className: 'dsh-cdp-picks-close', onClick: function () { recapture(r, targetId, live) } }, '⟳') : null,
					h('button', { type: 'button', title: wt('pickCardRemove'), className: 'dsh-cdp-picks-close', onClick: function () { removeRef(r.line) } }, '✕'))
				const chips: any = []
				if (typeof content !== 'string') chips.push(h('div', { key: 'loading', className: 'dsh-cdp-picks-sub' }, '…'))
				for (let i = 0; i < elements.length && i < 6; i++) {
					const el = elements[i] || {}
					// Tab 报告用 role + anchor 片段，点选块用 tag + describe（保持原行为）。
					const tagText = isTabReport ? (el.role || '?') : (el.tag || '?')
					const descText = isTabReport ? ((el.name || '') + (el.anchor ? '  ' + String(el.anchor).slice(0, 8) : '')) : (el.describe || el.name || '')
					chips.push(h('div', { key: el.n || i, className: 'dsh-cdp-picks-chip' },
						h('span', { className: 'dsh-cdp-picks-num' }, '#' + (el.n || (i + 1))),
						h('span', { className: 'dsh-cdp-picks-tag' }, tagText),
						h('span', { className: 'dsh-cdp-picks-desc' }, descText)))
				}
				if (elements.length > 6) chips.push(h('div', { key: 'more', className: 'dsh-cdp-picks-sub' }, '… +' + (elements.length - 6)))
				return h('div', { key: r.file, 'data-dsh-cdp-picks-card': '' }, head, chips)
			 }))
		}
		

		// ── 点选引用徽标（conversation.input.overlay 贡献者）────────────────
		// 草稿含我们的引用行时，composer 卡内浮出 🌐 徽标（paste-dock 文档徽标的
		// 同位）——悬停显示连接/页面/元素数。组件按会话探测，解析不了渲染 null。
		function CdpPicksBadge(props: any) {
			const h = React.createElement
			const tick = React.useState(0)
			const setTick = tick[1]
			React.useEffect(function () {
				const timer = window.setInterval(function () { setTick(function (n: any) { return n + 1 }) }, 1000)
				return function () { window.clearInterval(timer) }
			}, [])
			let countRefs = 0
			const refs: any[] = []
			try {
				const sessionId = props && props.sessionId !== undefined && props.sessionId !== null ? String(props.sessionId) : null
				const sid = sessionId
				if (sid) {
					const draft = typeof props.getDraft === 'function' ? String(props.getDraft() || '') : ''
					const refRe = /\[(?:🌐 )?CDP-PICKS/g
					countRefs = (draft.match(refRe) || []).length
					const refRe2 = /@"(picks\/[^"\s]+\.json)"/g
					let mm
					while ((mm = refRe2.exec(draft)) !== null) refs.push({ file: mm[1] })
				}
			} catch (e) {}
			try { (window as any).__dshBrowserCdpDeco = Object.assign({}, (window as any).__dshBrowserCdpDeco, { badgeRefs: refs.length, blockMarkers: countRefs }) } catch (e) {}
			if (refs.length === 0) return null
			return h('div', { className: 'dsh-cdp-picks-badges' }, refs.map(function (r: any, i: any) {
				return h('span', { key: r.file, className: 'dsh-cdp-picks-badge', title: '🌐 @' + r.file }, '🌐' + (refs.length > 1 ? ' ×' + (i + 1) : ''))
			}))
		}

		// 注册：order 110 = 排在 paste-dock 徽标（90/100）之后。
		function mountPicksBadge(ctx: any) {
			ctx.slots.inject('conversation.input.overlay', function () {
				return ctx.slots.register({
					name: 'conversation.input.overlay',
					id: 'dsh-browser-cdp.picks-badge',
					order: 110,
					label: 'dsh-browser-cdp picks badge',
				}, CdpPicksBadge)
			}, 'dsh-browser-cdp: picks badge')
		}

		// 注册：order 0 = 与 todo 同级（带区上沿、浮在对话区一侧）；无 priority
		// 字段（独立 cell id）。dsh-input-traffic/paste-dock 同缝。
		function mountPicksDockCard(ctx: any) {
			injectPickCardStyles()
			try { (window as any).__dshBrowserCdpDeco = Object.assign({}, (window as any).__dshBrowserCdpDeco, { stage: 'registered' }) } catch (e) {}
			ctx.slots.inject('conversation.input.dock', function () {
				return ctx.slots.register({
					name: 'conversation.input.dock',
					id: 'dsh-browser-cdp.picks',
					locale: 'dsh-browser-cdp',
					order: 0,
					inject: function (sessionId: any) {
						let input: any = null, session: any = null
						try {
							const actx = ctx.sessions.scope(sessionId)
							const conversation = actx.get('conversation')
							input = conversation.input.for(actx)
							session = String(sessionId)
						} catch (e) { input = null; session = null }
						return {
							input: input,
							session: session,
							getDraft: function () { return readDraftText(input) }
						}
					},
				}, CdpPicksDockCard)
			}, 'dsh-browser-cdp: picks dock card')
		}
		// 草稿活值读取：0.1.7-rc.1+ 的 input 门面把 Lexical 编辑器的文本真值暴露为
		// `input.draft`（facade.ts `readonly draft: string`）；`input.state.getSnapshot()`
		// 是 InputState 组合快照（phase/queue/notices/projections），没有 draft 字段——
		// 读它恒得空串。门面字段优先，state 快照兜底。
		function readDraftText(input: any) {
			if (!input) return ''
			try { if (typeof input.draft === 'string') return input.draft } catch (e) {}
			try {
				const snap = input.state && input.state.getSnapshot ? input.state.getSnapshot() : null
			if (snap && typeof snap.draft === 'string') return snap.draft
			} catch (e) {}
			return ''
		}

		// 「当前会话」推导：宿主在 0.1.6-alpha.2（6830e1460d）把 list 快照的
		// `current` 字段删掉了（契约注释 "navigation belongs to view owners"），
		// 现行推导 = 扫 byId 找 retainedBy.mainView > 0 的行——与宿主侧边栏同款
		// （ui-workspace tree.ts:40）。≤0.1.6 快照仍有 current，兼容读取放最前。
		// （dsh-arrowkey-nav 同款破坏点：点选投递一直读 current，在 0.1.7/0.2.0
		// 上恒 undefined → no-active-session → 输入框无变化。）
		function currentSessionId(list: any) {
			if (!list || typeof list !== 'object') return ''
			if (typeof list.current === 'string') return list.current
			const byId = list.byId
			if (!byId || typeof byId !== 'object') return ''
			const ids = Object.keys(byId)
			for (let i = 0; i < ids.length; i++) {
				const row = byId[ids[i]]
				if (row && row.retainedBy && ((row.retainedBy.mainView ?? 0) > 0)) return ids[i]
			}
			return ''
		}

		// Session 槽位渲染时 latch 的公共输入动作（dsh-paste-dock 同款）：
		// captureInsertion() 是宿主 insertReference CAS 校验的 TokenSpan 唯一
		// 合法来源，只能在槽位组件 props（SessionStandardProps）里拿到。按
		// session 配对，切会话后旧 actions 不可跨用。
		let pickInputActionsLatch: any = { sessionId: null, actions: null }
		function latchPickInputActions(sessionId: any, actions: any) {
			if (!sessionId || !actions || typeof actions.captureInsertion !== 'function') return
			pickInputActionsLatch = { sessionId: String(sessionId), actions: actions }
		}
		// 引用片前的边界空格：宿主两处引用扫描都锚定 (^|\s)，片紧贴前字符时
		// 两处都看不见（paste-dock 2026-10-02 实测）。从 composer DOM 读 caret
		// 前文本；拿不准就给空格——多余空格无害，缺边界误整个特性。
		// 归档文件名 slug：时间戳名对识别没用（真机反馈），用首元素特征的开头
		// 几个字符（describe → name → tag 兜底页标题）——清成网关文件名白名单
		// [A-Za-z0-9._-]，中文等清空时回退时间戳。后缀保留 5 位 base36 时间：
		// 不同页面的同特征元素各归各档，防同名归档互相覆盖。
		function pickSlugOf(entry: any) {
			let raw = String((entry && entry.name) || (entry && entry.describe) || (entry && entry.tag) || '')
			raw = raw.replace(/["'`]/g, '').trim()
			return raw.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+/, '').slice(0, 12).replace(/-+$/, '')
		}
		function pickArchiveFileName(entry: any) {
			const slug = pickSlugOf(entry)
			const tail = Date.now().toString(36).slice(-5)
			return slug ? 'picks-' + slug + '-' + tail + '.json' : 'picks-' + tail + '.json'
		}
		function needsBoundarySpace() {
			const root: any = document.querySelector('[data-input-scroll] [contenteditable="true"]')
			const selection = window.getSelection()
			if (root === null || selection === null || selection.rangeCount === 0) return true
			const caret = selection.getRangeAt(0)
			if (!root.contains(caret.startContainer)) return true
			const before = document.createRange()
			before.selectNodeContents(root)
			before.setEnd(caret.startContainer, caret.startOffset)
			const text = before.toString()
			if (text === '') return false
			return !/\s/u.test(text.slice(-1))
		}
		// 把归档引用插成 composer 的原子引用片（ReferenceChipNode，宿主自家附件
		// 同款）：箭头跨步、退格整片删除、显示层就是"替换后的 @ 字段"。插入前
		// 先 serializeReference 做能力证明（发送路径读同一注册表，字符串应答 =
		// 发送不会抛）。任何一步不成 → false，调用方回退文本 token。
		async function tryInsertPickChip(ctx: any, sessionId: any, actx: any, input: any, token: any, label: any) {
			try {
				const latch = pickInputActionsLatch
				if (!latch.actions || latch.sessionId !== String(sessionId)) return false
				const triggers = typeof ctx.get === 'function' ? ctx.get('inputTriggers') : null
				const controller = triggers && typeof triggers.sessionOf === 'function' ? triggers.sessionOf(actx) : null
				const modelText = controller && typeof controller.serializeReference === 'function'
					? await controller.serializeReference('reference', token, new AbortController().signal)
					: null
				if (typeof modelText !== 'string') return false
				if (needsBoundarySpace() && typeof input.insertText === 'function') {
					input.insertText(' ', latch.actions.captureInsertion())
				}
				// 空格编辑挪动了 draftRev，insertReference CAS 校验 span——必须重取
				const span = latch.actions.captureInsertion()
				return input.insertReference({ source: 'reference', ref: token, label: label || '🌐 ' + token.slice(1, -1), appearance: 'file', clipboardText: token }, span) === true
			} catch (e) {
				return false
			}
		}

		function deliverPickToConversation(ctx: any, element: any, action: any) {
			try {
				const describe = element && typeof element.describe === 'string' ? element.describe : ''
				if (describe === '') return { ok: false, code: 'empty-describe' }
				if (action !== 'quote') return { ok: false, code: 'bad-action' }
				const sessionId = currentSessionId(ctx.sessions.list.getSnapshot())
				if (!sessionId) return { ok: false, code: 'no-active-session' }
				const actx = ctx.sessions.scope(sessionId)
				if (!actx) return { ok: false, code: 'no-session-scope' }
				const conversation = ctx.get('conversation')
				if (!conversation || !conversation.input) return { ok: false, code: 'no-conversation-service' }
				const input = conversation.input.for(actx)
				if (!input || typeof input.setDraft !== 'function') return { ok: false, code: 'no-input-facade' }
				const draft = readDraftText(input)
				const src = element.source || { endpoint: '', targetId: '', pageUrl: '', pageTitle: '' }
				const entry = { n: 1, backendNodeId: element.backendNodeId, tag: element.tag, id: element.id, name: element.name, focusable: !!element.keyboardFocusable, describe: describe }
				// @mention 模型（dsh-paste-dock 的 @"…" 同精髓）：块体归档进会话工作区
				// 的 picks/ 目录（网关按 session 经 workspaceRegistry 解析），composer
				// 只留 @"picks/<file>.json" 短引用——被替换字段以 @ 开头，显示层替换
				// 成文件片，本插件的 dock 卡按引用取回归档渲染 chip。同页合并 = 扫
				// 草稿各引用 → 逐个读归档比对 cdpEndpoint → 命中者原文件重写（token
				// 不含元素数，草稿无需改动）。
				const reRef = /@"(picks\/([^"\s]+\.json))"/g
				const mentions: any[] = []
				let mm
				while ((mm = reRef.exec(draft)) !== null) mentions.push({ token: mm[0], file: mm[2] })
				void (async function () {
					try {
						let found: any = null, hit: any = null, obj: any = null
						for (let i = 0; i < mentions.length; i++) {
							const lres = await postJson('/bcdp/api/picks-load', { file: mentions[i].file, session: sessionId })
							if (!lres || lres.ok === false || !lres.value) continue
							obj = JSON.parse(lres.value.content)
							if (obj && obj.cdpEndpoint === src.endpoint) { found = mentions[i]; hit = obj.elements || []; break }
						}
						if (found) {
							// 同页合并：追加本元素 → 原文件重写（token 不变）
							let maxN = 0
							for (let k = 0; k < hit.length; k++) if (hit[k].n > maxN) maxN = hit[k].n
							entry.n = maxN + 1
							hit.push(Object.assign({}, entry))
							const page = { cdpEndpoint: obj.cdpEndpoint || src.endpoint, targetId: obj.targetId || src.targetId, pageUrl: obj.pageUrl || src.pageUrl, pageTitle: obj.pageTitle || src.pageTitle, elements: hit }
							await postJson('/bcdp/api/picks-save', { block: JSON.stringify(page, null, 2), file: found.file, session: sessionId })
							return
						}
						// 首次投递：新归档文件（首元素特征 slug 名，可识别）+ @"picks/…"
						// 引用入草稿——优先插原子引用片（宿主附件同款，显示层替换即片
						// 本体），插不进再回退文本 token（空框不加换行）。
						const pageNew = { cdpEndpoint: src.endpoint, targetId: src.targetId, pageUrl: src.pageUrl, pageTitle: src.pageTitle, elements: [Object.assign({ n: 1 }, entry)] }
						const newFile = pickArchiveFileName(entry)
						const sres = await postJson('/bcdp/api/picks-save', { block: JSON.stringify(pageNew, null, 2), file: newFile, session: sessionId })
						if (!sres || sres.ok === false || !sres.value) return
						const token = '@"picks/' + sres.value.file + '"'
						const chipLabel = '🌐 ' + (pickSlugOf(entry) || sres.value.file.replace(/\.json$/, ''))
						const chipOk = await tryInsertPickChip(ctx, sessionId, actx, input, token, chipLabel)
						if (!chipOk) {
							let cur = readDraftText(input)
							cur = cur ? cur + (cur.charAt(cur.length - 1) === '\n' ? '' : '\n') + token : token
							input.setDraft(cur)
						}
					} catch (e) {}
				})()
				return { ok: true, code: 'archiving', count: 1 }
			} catch (err) {
				return { ok: false, code: 'deliver-failed', message: String((err && err.message) || err) }
			}
		}
		// ── 整页 Tab 锚点报告投递（@引用精髓，与点选 picks 同一归档体系）──
		// 侧栏/浮窗 tab 行的 @ 按钮调用：一次点击 = 一份整页报告（role+name+
		// anchor），归档进会话工作区 picks/ 目录，composer 只留 @"picks/<file>.json"
		// 短引用。同 targetId 二次点击扫草稿各引用比对 targetId → 命中者复用原文件
		// 名覆盖（token 不变）。数据由 host 半 /bcdp/api/tab-anchor-report 一次抓取。
		async function deliverTabReport(ctx: any, space: any) {
			try {
				const sessionId = currentSessionId(ctx.sessions.list.getSnapshot())
				if (!sessionId) return { ok: false, code: 'no-active-session' }
				const actx = ctx.sessions.scope(sessionId)
				if (!actx) return { ok: false, code: 'no-session-scope' }
				const conversation = ctx.get('conversation')
				if (!conversation || !conversation.input) return { ok: false, code: 'no-conversation-service' }
				const input = conversation.input.for(actx)
				if (!input || typeof input.setDraft !== 'function') return { ok: false, code: 'no-input-facade' }
				const draft = readDraftText(input)
				// 同 targetId 覆盖：扫草稿各 picks 引用 → 逐个读归档比对 type+targetId。
				const reRef = /@"(picks\/([^"\s]+\.json))"/g
				const mentions: any[] = []
				let mm
				while ((mm = reRef.exec(draft)) !== null) mentions.push(mm[2])
				let existingFile: any = null
				for (let i = 0; i < mentions.length; i++) {
					const lres = await postJson('/bcdp/api/picks-load', { file: mentions[i], session: sessionId })
					if (!lres || lres.ok === false || !lres.value) continue
					try {
						const obj = JSON.parse(lres.value.content)
						if (obj && obj.type === 'tab-anchor-report' && obj.targetId === space.targetId) { existingFile = mentions[i]; break }
					} catch (e) {}
				}
				const body: any = { targetId: space.targetId, session: sessionId }
				if (space.url) body.url = space.url
				if (space.title) body.title = space.title
				if (existingFile) body.file = existingFile
				const res = await postJson('/bcdp/api/tab-anchor-report', body)
				if (!res || res.ok === false || !res.value) return { ok: false, code: (res && res.error && res.error.code) || 'report-failed' }
				const token = typeof res.value.token === 'string' ? res.value.token : '@"picks/' + res.value.file + '"'
				const pageCount = Number(res.value.count) || 0
				const chipLabel = '🌐 ' + (space.title || space.url || 'tab') + ' · ' + pageCount
				const chipOk = await tryInsertPickChip(ctx, sessionId, actx, input, token, chipLabel)
				if (!chipOk) {
					let cur = readDraftText(input)
					cur = cur ? cur + (cur.charAt(cur.length - 1) === '\n' ? '' : '\n') + token : token
					input.setDraft(cur)
				}
				return { ok: true, code: 'delivered', file: res.value.file, count: pageCount, truncated: !!res.value.truncated }
			} catch (err) {
				return { ok: false, code: 'deliver-failed', message: String((err && err.message) || err) }
			}
		}
		// T5.3 — the panel pick state machine. Both observation windows share
		// this control: POST toggles the worker's resident-connection picker,
		// GET polls the state to observe (`lastPick`/`lastAction` arrive via
		// the worker's event subscription, never page polling). Tab switches
		// and unmount disable the mode and strip the injected UI (T5.21).
		// `deliver(element, action)` is the M1.6 seam — the conversation write
		// path — invoked exactly once per delivered pick.
		// ── task_5_4/5_5/5_6 — overlay controller glue ────────────────────────
		// The composer write for "send": a plain draft append (setDraft, never
		// send), same no-auto-submit rule as the pick chip.
		function insertOverlayDraft(ctx: any, text: any) {
			try {
				if (typeof text !== 'string' || text === '') return false
				const sessionId = currentSessionId(ctx.sessions.list.getSnapshot())
				if (!sessionId) return false
				const actx = ctx.sessions.scope(sessionId)
				if (!actx) return false
				const conversation = ctx.get('conversation')
				if (!conversation || !conversation.input) return false
				const input = conversation.input.for(actx)
				if (!input || typeof input.setDraft !== 'function') return false
				const cur = readDraftText(input)
				input.setDraft(cur ? cur + (cur.charAt(cur.length - 1) === '\n' ? '' : '\n') + text : text)
				return true
			} catch (e) { return false }
		}
		function createOverlayControl(ctx: any, onQuote: any) {
			return new OverlayControl({
				fetchOverlay: function (method: any, body?: any) {
					if (method === 'POST') {
						return fetchBcdp('/api/bcdp/overlay', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) })
							.then(function (r: any) { return r.json().catch(function (): any { return null }) }).catch(function (): any { return null })
					}
					return fetchBcdp('/api/bcdp/overlay').then(function (r: any) { return r.json().catch(function (): any { return null }) }).catch(function (): any { return null })
				},
				postRecord: function (op: any, args?: any) {
					return fetch(bcdpRoute('/bcdp/api/record-' + op), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(args || {}) })
						.then(function (r: any) { return r.json().catch(function (): any { return null }) }).catch(function (): any { return null })
				},
				labels: function () {
					return {
						quote: wt('overlayQuote'), record: wt('overlayRecord'), stop: wt('overlayStop'), send: wt('overlaySend'),
						idle: wt('overlayIdle'), recording: wt('overlayRecording'), steps: wt('overlaySteps'),
					}
				},
				onQuote: onQuote,
				insertDraft: function (text: any) { return insertOverlayDraft(ctx, text) },
				onError: function (message: any) { try { console.warn('[bcdp overlay]', message) } catch (e) {} },
			})
		}
		function createPickControl(onState: any, deliver: any) {
			let enabled = false
			let timer: any = null
			let seenPicks = 0
			let deliveredPicks = -1
			let request: any = null
			function emit(pick: any, message: any) { onState(pick, message) }
			function stopPolling() {
				if (timer) { window.clearInterval(timer); timer = null }
			}
			function post(enabledNow: any, targetId: any) {
				const body: { enabled: unknown; targetId?: string; labels?: { quote: string; quoted: string } } = {
					enabled: enabledNow,
					// The injected page overlay is drawn by the worker — pass the
					// localized bar labels so en users don't get a zh button.
					labels: { quote: wt('pickBarQuote'), quoted: wt('pickQuoted') },
				}
				if (targetId) body.targetId = targetId
				return fetchBcdp('/api/bcdp/pick', {
					method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
				}).then(function (r) { return r.json().catch(function (): any { return null }) }).catch(function (): any { return null })
			}
			function applyState(state: any) {
				if (!state || typeof state !== 'object') return
				// M1.6: deliver exactly once per pick — the worker re-arms fast,
				// so the reliable trigger is `picks` advancing with an action set.
				if (state.lastPick && state.lastAction && state.picks !== deliveredPicks && typeof deliver === 'function') {
					deliveredPicks = state.picks
					const result = deliver(state.lastPick, state.lastAction)
					if (result && result.ok) {
						emit('picked', wt('pickQuoted') + ' (' + result.count + ')')
					} else {
						emit('failed', wt('pickDeliverFailed') + (result && result.code ? ' (' + result.code + ')' : ''))
					}
				}
				if (state.picks !== seenPicks) seenPicks = state.picks
				if (state.enabled) {
					emit('on', state.code === 'picking' ? wt('picking') : (state.message || wt('picking')))
				} else if (state.code === 'picked') {
					// Intermediate: the element is captured and the page bar is
					// waiting for an action — not a failure, not yet delivered.
					emit('picked', state.lastPick ? state.lastPick.describe : wt('picked'))
				} else if (state.code && state.code !== 'idle' && state.code !== 'delivered') {
					emit('failed', state.message || state.code)
					enabled = false
					stopPolling()
				} else if (!state.enabled) {
					// Delivered or idle: the picker re-arms itself after an action,
					// so reaching here disabled means the worker is done.
					enabled = false
					stopPolling()
					if (state.code === 'idle' && !(state.lastPick && state.lastAction)) emit('off', '')
				}
			}
			function pollOnce() {
				if (request) return
				request = fetchBcdp('/api/bcdp/pick').then(function (r) { return r.json().catch(function (): any { return null }) }).catch(function (): any { return null })
				request.then(function (res: any) {
					request = null
					if (res && res.ok !== false && res.state) applyState(res.state)
					else { enabled = false; stopPolling(); emit('off', '') }
				})
			}
			function toggle(targetId: any) {
				if (enabled) { disable(); return }
				if (!targetId) { emit('failed', wt('noActivePages')); return }
				post(true, targetId).then(function (res) {
					const state = res && res.ok !== false ? res.state : null
					if (!state || state.enabled !== true) {
						// Lightpanda backend — the worker returns the engine-aware code;
						// map it so the panel shows a localized reason, not raw text.
						if (res && res.code === 'engine-unsupported') { emit('failed', wt('engineUnsupportedPick')); return }
						emit('failed', (state && state.message) || (res && res.error) || wt('pickFailed'))
						return
					}
					enabled = true
					seenPicks = state.picks || 0
					// deliveredPicks = the last pick whose ACTION was already
					// delivered. An actionless pick at arm time (lastAction null)
					// is still pending — its action must fire a delivery, so the
					// baseline sits one below. (Synchronising to picks would
					// swallow a pick made before the panel armed.)
					deliveredPicks = state.lastAction ? (state.picks || 0) : (state.picks || 0) - 1
					emit('on', wt('picking'))
					stopPolling()
					timer = window.setInterval(pollOnce, 1000)
				})
			}
			// T5.1b — coordinate fallback: a click on the live screenshot picks
			// via a server-side hit test instead of an Overlay inspect event.
			function clickAt(x: any, y: any, targetId: any) {
				if (!enabled || !targetId) return
				fetchBcdp('/api/bcdp/pick/click', {
					method: 'POST', headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ targetId: targetId, x: x, y: y }),
				}).then(function (r) { return r.json().catch(function (): any { return null }) }).catch(function (): any { return null })
					.then(function (res) {
						if (res && res.ok !== false && res.state) applyState(res.state)
						else emit('failed', (res && (res.error || res.code)) || wt('pickFailed'))
					})
			}
			function disable() {
				const wasEnabled = enabled
				enabled = false
				stopPolling()
				emit('off', '')
				if (wasEnabled) post(false, '')
			}
			return {
				toggle: toggle, disable: disable, clickAt: clickAt,
				isEnabled: function () { return enabled },
			}
		}

		function LivePreviewController(ctx: any, sessionId?: string) {
			this.ctx = ctx
			// #15 — the session this panel belongs to. The sidebar tab passes its
			// scope's session id; the floating panel (no scope) passes undefined
			// and keeps the 1.13.x global-foreground behavior. A defined id makes
			// watch bodies carry it so the worker can slot per-session focus.
			this.sessionId = typeof sessionId === 'string' && sessionId !== '' ? sessionId : null
			// Set from spaces rows marked activeSource === 'focus-session'.
			this.sessionTargetId = null
			// Host-side kill switch (multiSessionWatch); fetched in start().
			this.multiSessionWatch = true
			this.store = ensureSnapshotStoreCreator()(this._initialState())
			this.frameCache = new Map()
			this.pageMeta = new Map()
			// M5/M6 — targetId → 谁在驱动（focus 事件累积）。随 live ids 剪枝、不持久化。
			this.owners = new Map()
			// spaces 尾部合并器（openStream 时重建）
			this.spacesCoalescer = null
			this.lastList = []
			this.pinned = null
			this.currentActiveId = null
			this.agentActiveId = null
			this.selectedTabId = null
			this.zoomState = { scale: 1, tx: 0, ty: 0 }
			this.liveCount = 0
			this.disposed = false
			this.visible = false
			this.clientId = 'sidebar-' + Math.random().toString(36).slice(2)
			this.watchStarted = false
			this.watchTargetId = null
			this.watchRenewTimer = null
			this.watchStopTimer = null
			this.watchRequest = null
			this.backend = 'cdp'
			this.streamGeneration = 0
			this.streamState = 'idle'
			this.streamMessage = ''
			this.engineUnsupported = false
			this.streamMime = 'video/mp4; codecs="avc1.42E01E"'
			this.liveVideo = null
			this.videoCleanup = null
			this.documentVisible = document.visibilityState !== 'hidden'
			this.onDocumentVisibility = this._handleDocumentVisibility.bind(this)
			this.sse = null
			this.reconnectFallbackTimer = null
			this.lastSawActive = false
			this.lastFrameAt = 0
			this.followTimer = null
			this.pendingLiveFrame = null
			this.liveFlushRaf = null
			this.liveImg = null
			this.liveImgTargetId = null
			this.wiringStale = false
			this._lastUnwiredAt = 0
			this._wiredRecomputeQueued = false
			this.historyOpen = false
			this._zoomHint = null
			this._zoomHintTimer = null
			this._pointerState = null
			// Backend identity from /api/bcdp/spaces ({kind,label,engine}).
			this.link = null
			// 全模式: track EVERY tab in the space (one image per tab). Off = only the
			// active tab is captured/rendered. The value lives on the host (the CLI
			// poller reads it each tick); this copy mirrors it for rendering.
			this.trackAll = false
			const self = this
			this.keyboardProxy = createKeyboardProxy(function (targetId: any, type: any, params: any) { self.sendInput(targetId, type, params) })
			this.dismissedGuides = { login: false, captcha: false }
			this._pick = 'off'
			this._pickMessage = ''
			this._pickTargetId = null
			// 活动药丸状态：4s 后自动清（与页面覆盖层同寿命）
			this._actionLabel = null
			this._actionTimer = null
			this.pickControl = createPickControl(function (pick: any, message: any) { self._setPickState(pick, message) }, function (el: any, a: any) { return deliverPickToConversation(ctx, el, a) })
			// task_5_4/5_5 — resident overlay controller: quote reuses the pick
			// control (→ M1.6 delivery), record/send use the host record routes.
			this.overlayControl = createOverlayControl(ctx, function (targetId: any) { self.pickControl.toggle(targetId) })
			this.overlayTimer = null
		}
		LivePreviewController.prototype._initialState = function (): any {
			return {
				spaces: [],
				pinned: null,
				selectedTabId: null,
				currentTargetId: null,
				currentSpace: null,
				liveCount: 0,
				busy: false,
				showLoginGuide: false,
				captchaKind: null,
				// 接管租约快照（`/api/bcdp/handoff` 的 `lease`）。null = 还没问过，
				// 此时 handoff-bar 不显示——客户端不猜自己的所有权。
				handoff: null,
				link: null,
				trackAll: false,
				agentActiveId: null,
				historyOpen: false,
				zoomHint: null,
				wiringStale: false,
				// M1–M8 状态行（viewport·设备·距今·加载态·未截流·谁在驱动），
				// 由 _recompute 用 formatSpaceMeta 拼出；这是与浮窗逐字一致的那一串。
				spaceMeta: '',
				backend: 'cdp', streamState: 'idle', streamMessage: '', streamGeneration: 0, streamMime: 'video/mp4; codecs="avc1.42E01E"', engineUnsupported: false,
				pick: 'off', pickMessage: '',
				// 活动药丸（与页面内覆盖层同一句话）：{zh,en} 由 host 的
				// TOOL_ACTION_LABELS 查表后随 `tool-call` SSE 送来，客户端只显示。
				actionLabel: null,
			}
		}
		LivePreviewController.prototype.subscribe = function (cb: any) {
			return this.store.subscribe(cb)
		}
		LivePreviewController.prototype.getSnapshot = function () {
			return this.store.getSnapshot()
		}
		LivePreviewController.prototype._setPickState = function (pick: any, message: any) {
			this._pick = pick
			this._pickMessage = message || ''
			const self = this
			this.store.update(function (s: any) {
				s.pick = self._pick
				s.pickMessage = self._pickMessage
			})
		}
		LivePreviewController.prototype._recompute = function () {
			const hasPage = this.lastList.some(function (s: any) { return s.url && !s.url.startsWith('about:') })
			const captchaHit = this.lastList.find(function (s: any) { return s.humanCheck && s.humanCheck.detected })
			const self = this
			let currentSpace: any = null
			let currentTargetId: any = null
			if (this.pinned) {
				currentSpace = this.pinned
				currentTargetId = this.pinned.targetId
			} else if (this.selectedTabId !== null) {
				currentSpace = this.lastList.find(function (s: any) { return s.targetId === self.selectedTabId }) || null
				currentTargetId = this.selectedTabId
				// spaces payloads never carry thumbnails, and the SSE `frame` handler
				// paints the newest image IMPERATIVELY onto <img>. If this snapshot kept
				// an older thumbnail, every re-render would set `src` back to it and the
				// panel would flash new→old→new between 3s captures. Always take the
				// newest cached frame so React and the stream agree.
				if (currentSpace) {
					const cached = this.frameCache.get(currentTargetId)
					if (cached) currentSpace = Object.assign({}, currentSpace, { thumbnail: cached })
				}
			} else {
				// #15 — session-first routing (kill switch: multiSessionWatch=false
				// restores the pre-1.14 foreground behavior verbatim). Prefer the
				// tab THIS session's tools last drove, then browser foreground, then MRU.
				const sessionTarget = this.multiSessionWatch && this.sessionId ? this.sessionTargetId : null
				let activeMarked = sessionTarget ? this.lastList.find(function (s: any) { return s.targetId === sessionTarget }) || null : null
				if (!activeMarked) activeMarked = this.lastList.find(function (s: any) { return s.active === true })
				if (!activeMarked && this.lastList.length > 0) {
					activeMarked = this.lastList.slice().sort(function (a: any, b: any) { return (b.lastActive || 0) - (a.lastActive || 0) })[0]
				}
				if (activeMarked) {
					currentSpace = Object.assign({}, activeMarked)
					currentTargetId = activeMarked.targetId
					// Same rule as the pinned branch: the newest cached frame wins, so a
					// re-render can never repaint a stale image over the live one.
					const cached2 = this.frameCache.get(currentTargetId)
					if (cached2) currentSpace.thumbnail = cached2
				}
			}
			this.currentActiveId = currentTargetId
			// M1–M8 状态行：与浮窗共用 formatSpaceMeta（同一份字符串），这里只负责把
			// 「这个 targetId 归谁」喂进去。没有当前页就整行空着，不留占位符。
			const metaLine = currentSpace
				? joinMeta(formatSpaceMeta({ row: currentSpace, owner: self.owners.get(currentTargetId) || null }, Date.now(), wt))
				: ''
			// Wiring watchdog: the live <img>/<video> is bound to this controller by a
			// ref callback at attach time. If the binding was ever missed (mount-order
			// race) or the element was replaced, liveImgTargetId drifts from the
			// current target and every click/keypress would be silently dropped.
			// Surface the drift on the badge instead of hiding it.
			this.wiringStale = currentTargetId != null && this.liveImgTargetId !== currentTargetId
			const showLogin = hasPage && !captchaHit && !this.dismissedGuides.login
			const captchaKind = (captchaHit && !this.dismissedGuides.captcha) ? (captchaHit.humanCheck.kind || 'captcha') : null
			// T5.21: a tab switch leaves the picker pointing at the wrong page —
			// exit and strip the injected UI rather than picking into a hidden tab.
			if (this.pickControl.isEnabled() && currentTargetId !== this._pickTargetId) {
				this.togglePick()
			}
			this.store.update(function (s: any) {
				s.spaces = self.lastList
				s.pinned = self.pinned
				s.selectedTabId = self.selectedTabId
				s.currentTargetId = currentTargetId
				s.currentSpace = currentSpace
				s.liveCount = self.liveCount
				s.busy = self.lastSawActive
				s.showLoginGuide = showLogin
				s.captchaKind = captchaKind
				s.historyOpen = self.historyOpen
				s.zoomHint = self._zoomHint
				s.wiringStale = self.wiringStale
				s.backend = self.backend
				s.streamState = self.streamState
				s.streamMessage = self.streamMessage
				s.streamGeneration = self.streamGeneration
				s.streamMime = self.streamMime
				s.engineUnsupported = self.engineUnsupported
				s.pick = self._pick
				s.pickMessage = self._pickMessage
				s.link = self.link
				s.trackAll = self.trackAll
				s.agentActiveId = self.agentActiveId
				s.spaceMeta = metaLine
			})
			this._syncWatch(currentTargetId)
			// task_5_6 — the overlay follows the active tab; only the CDP link is
			// eligible (the host gate additionally requires cdpMode=local).
			if (this.overlayControl) void this.overlayControl.sync(currentTargetId || null, !!(this.link && this.link.kind === 'cdp'))
		}
		LivePreviewController.prototype.start = function () {
			document.addEventListener('visibilitychange', this.onDocumentVisibility)
			const self = this
			// Adopt the host's tracking mode (全模式 / 仅激活) before the first render.
			fetch(TRACKING_ROUTE, { cache: 'no-store' }).then(function (res) { return res.json().catch(function (): any { return null }) }).then(function (data: any) {
				if (data && typeof data.all === 'boolean') { self.trackAll = data.all; self._recompute() }
				// #15 — host decides whether session-scoped routing is on. Default
				// true; false restores the pre-1.14 global-foreground behavior.
				self.multiSessionWatch = data ? data.multiSessionWatch !== false : true
				self._recompute()
			}).catch(function () {})
			this._recompute()
			if (this.visible) { this.refresh(); this.openStream() }
			// task_5_3/5_5 — one poll tick per second delivers overlay actions
			// (worker state → client) and keeps the recording status live.
			if (!this.overlayTimer) {
				this.overlayTimer = window.setInterval(function () {
					if (self.disposed) return
					void self.overlayControl.tick(self.currentActiveId || null, !!(self.link && self.link.kind === 'cdp'))
				}, 1000)
			}
		}
		LivePreviewController.prototype.setTrackAll = function (all: any) {
			this.trackAll = all === true
			this._recompute()
			void setTrackAllRemote(this.trackAll)
		}
		LivePreviewController.prototype.togglePick = function () {
			const targetId = this.currentActiveId
			if (this.pickControl.isEnabled()) {
				this._pickTargetId = null
				this.pickControl.toggle(targetId)
				return
			}
			this._pickTargetId = targetId
			this.pickControl.toggle(targetId)
		}
		LivePreviewController.prototype.dispose = function () {
			this.keyboardProxy.dispose()
			this.disposed = true
			if (this.spacesCoalescer) this.spacesCoalescer.cancel()
			try { this.pickControl.disable() } catch (e) {}
			if (this.overlayTimer) { window.clearInterval(this.overlayTimer); this.overlayTimer = null }
			try { void this.overlayControl.detach() } catch (e) {}
			if (this.liveFlushRaf != null) try { window.cancelAnimationFrame(this.liveFlushRaf) } catch (e) {}
			if (this.followTimer) window.clearTimeout(this.followTimer)
			if (this.reconnectFallbackTimer) window.clearTimeout(this.reconnectFallbackTimer)
			if (this._zoomHintTimer) window.clearTimeout(this._zoomHintTimer)
			document.removeEventListener('visibilitychange', this.onDocumentVisibility)
			if (this.watchRenewTimer) window.clearInterval(this.watchRenewTimer)
			if (this.watchStopTimer) window.clearTimeout(this.watchStopTimer)
			this._stopWatch(true)
			this._destroyVideo()
			this.closeStream()
		}
		LivePreviewController.prototype._handleDocumentVisibility = function () {
			this.documentVisible = document.visibilityState !== 'hidden'
			if (this.documentVisible && this.visible) {
				this.refresh()
				if (!this.sse) this.openStream()
				this._syncWatch(this.currentActiveId)
			}
		}
		LivePreviewController.prototype.setVisible = function (v: any) {
			const changed = this.visible !== v
			this.visible = v
			const effective = v
			if (effective) {
				// On becoming visible again, do a one-shot fallback fetch to
				// re-sync immediately (the SSE `spaces` event will also catch
				// up on the next keepalive tick, but this avoids a blank gap).
				this.refresh()
				this.openStream()
				this._syncWatch(this.currentActiveId)
			} else {
				this.closeStream()
				this._stopWatch(false)
				this._destroyVideo()
			}
		}
		LivePreviewController.prototype._requestWatch = function (route: any, body: any) {
			if (this.watchRequest) return null
			const self = this
			this.watchRequest = postJson(route, body).finally(function () { self.watchRequest = null })
			return this.watchRequest
		}
		LivePreviewController.prototype._applyCaptureStatus = function (status: any) {
			if (!status || typeof status !== 'object') return
			if (Number.isFinite(status.generation) && status.generation < this.streamGeneration) return
			if (status.generation === this.streamGeneration && this.streamState === 'streaming' && status.state === 'starting') return
			const nextBackend = status.backend || this.backend
			const nextGeneration = status.generation ?? this.streamGeneration
			const nextState = status.state || this.streamState
			const generationChanged = this.streamGeneration !== nextGeneration
			this.backend = nextBackend; this.streamState = nextState; this.streamMessage = status.message || status.code || ''; this.streamGeneration = nextGeneration; this.streamMime = status.mime || this.streamMime
			this.engineUnsupported = status.engineUnsupported === true
			if (generationChanged || this.backend !== 'ffmpeg') this._destroyVideo()
			this._recompute()
		}
		LivePreviewController.prototype._syncWatch = function (targetId: any) {
			if (this.disposed || !this.visible || !targetId) return
			const self = this
			if (this.watchStopTimer) { window.clearTimeout(this.watchStopTimer); this.watchStopTimer = null }
			const route = this.watchStarted ? WATCH_SWITCH_ROUTE : WATCH_START_ROUTE
			if (this.watchStarted && this.watchTargetId === targetId) return
			// #15 — session-scoped watch bodies: the worker slots per-session focus
			// from this. Undefined (floating panel) sends nothing, preserving the
			// 1.13.x global path verbatim.
			const body = { clientId: this.clientId, targetId: targetId, ...(this.sessionId ? { sessionId: this.sessionId } : {}) }
			const request = this._requestWatch(route, body)
			if (!request) { this.watchRequest.finally(function () { self._syncWatch(targetId) }); return }
			request.then(function (status: any) {
				self.watchStarted = status && status.ok !== false
				self.watchTargetId = status && status.targetId || targetId
				if (self.watchTargetId !== targetId) { self.selectedTabId = null; self.currentActiveId = self.watchTargetId }
				self._applyCaptureStatus(status)
				if (!self.visible) self._stopWatch(true)
			}).catch(function () {})
			if (!this.watchRenewTimer) this.watchRenewTimer = window.setInterval(function () {
				if (self.visible && self.watchTargetId) { const renewal = self._requestWatch(WATCH_START_ROUTE, { clientId: self.clientId, targetId: self.watchTargetId }); if (renewal) renewal.then(function (status: any) { self._applyCaptureStatus(status) }).catch(function () {}) ; self._refreshHandoff() }
			}, 5000)
		}
		LivePreviewController.prototype._stopWatch = function (immediate: any) {
			const self = this
			if (this.watchRenewTimer) { window.clearInterval(this.watchRenewTimer); this.watchRenewTimer = null }
			const stop = function () {
				self.watchStopTimer = null
				self.watchStarted = false; self.watchTargetId = null
				postJson(WATCH_STOP_ROUTE, { clientId: self.clientId }).catch(function () {})
			}
			if (immediate) stop()
			else { if (this.watchStopTimer) window.clearTimeout(this.watchStopTimer); this.watchStopTimer = window.setTimeout(stop, 1500) }
		}
		LivePreviewController.prototype._destroyVideo = function () {
			if (this.videoCleanup) try { this.videoCleanup() } catch (e) {}
			this.videoCleanup = null; this.liveVideo = null
		}
		LivePreviewController.prototype.setLiveVideo = function (video: any, targetId: any) {
			this._destroyVideo()
			this.liveVideo = video; this.liveImg = video; this.liveImgTargetId = targetId
			if (!video || this.backend !== 'ffmpeg' || this.streamState !== 'streaming') return
			const self = this
			this.videoCleanup = createMsePlayer(video, this.streamGeneration, this.streamMime, function (message: any) {
				self.streamState = 'failed'; self.streamMessage = message; self._recompute()
			})
		}
		LivePreviewController.prototype.setLiveImg = function (img: any, targetId: any) {
			this.liveImg = img
			this.liveImgTargetId = targetId
			if (img && targetId != null) {
				const cached = this.frameCache.get(targetId)
				if (cached) {
					try { img.src = cached } catch (e) {}
				}
			}
		}
		// `refresh` is NOT a polling loop anymore. It is a one-shot fallback
		// used at start / setVisible(true) / SSE reconnect to re-sync the tab
		// list immediately. The authoritative metadata source is the SSE
		// `spaces` event broadcast by the worker every ~500ms.
		LivePreviewController.prototype.refresh = function () {
			const self = this
			this._refreshHandoff()
			void (async function () {
				try {
					const res = await fetch(SPACES_ROUTE, { cache: 'no-store' })
					if (self.disposed || !res.ok) { self._renderEmpty(); return }
					const data = await res.json()
					if (!data || data.ok !== true) { self._renderEmpty(); return }
					if (data.link) self.link = data.link
					self._applyCaptureStatus(data.capture)
					// ego-cli degraded frame source: poll the single synthetic space and
					// seed frameCache with the cli-frame route URL (same trick as the FAB
					// controller) so the existing cached-branch renders a refreshing <img>.
					if (data.cliFrameMode === true && Array.isArray(data.spaces)) {
						const cliActive = data.spaces.find(function (s: any) { return s && (s.targetId === data.cliFrameTargetId || s.active === true) }) || data.spaces[0]
						if (cliActive) self.frameCache.set(cliActive.targetId || CLI_FRAME_TARGET_ID, CLI_FRAME_ROUTE + '?targetId=' + encodeURIComponent(String(cliActive.targetId || '')) + '&t=' + (cliActive.lastActive || Date.now()))
						self._processSpaces(data.spaces)
						return
					}
					self._processSpaces(data.spaces)
				} catch (e) {
					self._renderEmpty()
				}
			})()
		}
		// 接管横幅的数据源：`POST /api/bcdp/handoff {op:'status'}`。只读，不改租约。
		// 5s 一个节拍与镜头续期同频，不额外开一条轮询链；失败时**保留上一份快照**
		// （网络抖动不该把「有人正在操作」的横幅闪掉），下一次成功再覆盖。
		LivePreviewController.prototype._refreshHandoff = function () {
			const self = this
			if (this.disposed) return
			postJson(HANDOFF_ROUTE, { op: 'status' }).then(function (payload: any) {
				if (self.disposed) return
				const lease = payload && payload.lease ? payload.lease : (payload && payload.ok === false ? null : undefined)
				if (lease === undefined) return
				self._setHandoff(lease, false)
			}).catch(function () {})
		}
		// 按钮按下去的路径。`optimistic=true` 时先把结果写进 store —— takeover/release 的
		// 回包本身就是新快照，所以这就是权威值，不是猜测。
		LivePreviewController.prototype.requestHandoff = function (op: any) {
			const self = this
			return postJson(HANDOFF_ROUTE, { op: op }).then(function (payload: any): any {
				if (self.disposed) return null
				if (payload && payload.lease) self._setHandoff(payload.lease, true)
				return payload
			}).catch(function (): any { return null })
		}
		LivePreviewController.prototype._setHandoff = function (lease: any, force: any): void {
			const self = this
			// 同一个租约重复入库会让 React 每 5s 重渲染一次横幅（倒计时也会跳），
			// 所以只在「人是不是在驱动 / 剩余秒数」变化时才写 store。
			const prev = this.handoff || null
			const prevActive = handoffBarModel(prev).active
			const nextActive = handoffBarModel(lease).active
			const prevSecs = handoffBarModel(prev).detailParams.n
			const nextSecs = handoffBarModel(lease).detailParams.n
			this.handoff = lease
			if (!force && prevActive === nextActive && prevSecs === nextSecs && prev && prev.owner === lease.owner) return
			this.store.update(function (s: any) { s.handoff = lease })
		}
		LivePreviewController.prototype._renderEmpty = function () {			if (this.lastList.length === 0) this._processSpaces([])
		}
		LivePreviewController.prototype._processSpaces = function (spaces: any) {
			if (this.disposed) return
			// lastActive 截到秒（spaces 每 ~500ms 一推，毫秒尾数只会白白制造重渲染差异）。
			const incoming = truncateLastActive(Array.isArray(spaces) ? spaces : [])
			// owners 只留活着的 tab。按 incoming 而不是 this.lastList 剪：仅激活模式下
			// lastList 只留一行，按它剪会误删其它 tab 的归属。
			const liveAll = new Set(incoming.map(function (s: any) { return s && s.targetId }))
			const own = this.owners
			own.forEach(function (_: any, id: any) { if (!liveAll.has(id)) own.delete(id) })
			// 仅激活: the panel renders ONE tab (the browser-active one). 全模式 keeps
			// the whole inventory so every tab has its own row and picture.
			this.lastList = this.trackAll ? incoming : incoming.filter(function (s: any) { return s && s.active === true }).slice(0, 1)
			if (this.lastList.length === 0 && incoming.length === 1) this.lastList = incoming.slice(0, 1)
			const self = this
			for (let i = 0; i < this.lastList.length; i++) {
				const s = this.lastList[i]
				const prev = this.pageMeta.get(s.targetId) || { targetId: s.targetId }
			const meta = {
				url: s.url,
				title: s.title,
				targetId: s.targetId,
			} as any
				if (Number.isFinite(s.viewportW)) meta.vw = s.viewportW
				else if (prev.vw !== undefined) meta.vw = prev.vw
				if (Number.isFinite(s.viewportH)) meta.vh = s.viewportH
				else if (prev.vh !== undefined) meta.vh = prev.vh
				this.pageMeta.set(s.targetId, meta)
			}
			const liveIds = new Set(this.lastList.map(function (s: any) { return s.targetId }))
			const pm = this.pageMeta
			pm.forEach(function (_: any, id: any) { if (!liveIds.has(id)) pm.delete(id) })
			const fc = this.frameCache
			fc.forEach(function (_: any, id: any) { if (!liveIds.has(id)) fc.delete(id) })
			const activeMarked = this.lastList.find(function (s: any) { return s.active === true })
			if (activeMarked) this.agentActiveId = activeMarked.targetId
			// #15 — remember which row the worker marked as THIS session's driven
			// tab; _recompute prefers it over the browser foreground.
			this.sessionTargetId = this.sessionId && this.multiSessionWatch
				? (this.lastList.find(function (s: any) { return s.activeSource === 'focus-session' }) || null)?.targetId ?? null
				: null
			this.liveCount = this.lastList.length
			// THE PHASE COMES FROM OWNERSHIP EVENTS (task_41), not from "was a page touched in the last
			// 3 s". `busy` remains the store-facing boolean (the renderer paints one dot), but it is now
			// DERIVED from the phase instead of from a timestamp: acting means THIS session drove the
			// page, settling means somebody else did, handoff means a person holds the lease.
			const focusRec = this.owners.get(this.agentActiveId || '')
			const phase = sessionPhase({
				sessionId: this.sessionId || null,
				focusSessionId: (focusRec && focusRec.sessionId) || null,
				handoffOwner: (this.handoff && this.handoff.owner) || lastLeaseOwner,
			})
			this.phase = phase
			this.lastSawActive = phase === 'acting'
			this._recompute()
		}
		/**
		 * M5/M6 — 记下「谁在驱动这个 tab」（焦点事件累积）。
		 *
		 * focus 每次工具调用都会推一条（高频），所以同值不重算：一次白重渲染的
		 * 代价在这里被幂等写入吃掉（R6）。
		 */
		LivePreviewController.prototype._noteFocus = function (f: any) {
			let changed = false
			if (!f || typeof f.targetId !== 'string') {
				// null = focus 被清（tab 没了）：留着旧归属就是撒谎。
				if (this.owners.size > 0) { this.owners.clear(); changed = true }
			} else {
				const next = {
					source: typeof f.source === 'string' ? f.source : undefined,
					sessionId: typeof f.sessionId === 'string' ? f.sessionId : undefined,
				}
				const prev = this.owners.get(f.targetId)
				if (!prev || prev.source !== next.source || prev.sessionId !== next.sessionId) {
					this.owners.set(f.targetId, next)
					changed = true
				}
			}
			if (changed) this._recompute()
		}
		LivePreviewController.prototype.openStream = function () {
			if (this.disposed || !this.visible) return
			this.closeStream()
			const self = this
			// spaces 尾部合并（D4）：worker 每个 keepalive tick 推一次全量，连推 5 条只
			// 落 1 次 store.update。重建前先取消旧的，避免两套计时器同时存在。
			if (this.spacesCoalescer) this.spacesCoalescer.cancel()
			this.spacesCoalescer = createSpacesCoalescer(function (list: any[]) { self._processSpaces(list) }, 300)
			fetch(WATCH_STATUS_ROUTE, { cache: 'no-store' }).then(function (res) { return res.ok ? res.json() : null }).then(function (status) { self._applyCaptureStatus(status) }).catch(function () {})
			try {
				this.sse = new EventSource(bcdpRoute('/api/bcdp/stream'))
			} catch (e) { return }
			this.sse.addEventListener('frame', function (ev: any) {
				try {
					const m = JSON.parse(ev.data)
					if (!m || !m.targetId || !m.data) return
					if (Number.isFinite(m.vw) && Number.isFinite(m.vh)) {
						const cur = self.pageMeta.get(m.targetId) || { targetId: m.targetId }
						self.pageMeta.set(m.targetId, Object.assign({}, cur, { vw: m.vw, vh: m.vh }))
					}
					self.applyFrame(m.targetId, 'data:image/' + (m.fmt === 'png' ? 'png' : 'jpeg') + ';base64,' + m.data, m.vw, m.vh)
				} catch (e) {}
			})
			this.sse.addEventListener('spaces', function (ev: any) {
				if (self.disposed) return
				try {
					const list = JSON.parse(ev.data)
					if (Array.isArray(list)) {
						// _processSpaces is the authoritative path: it merges
						// pageMeta, prunes dead tabs from the caches, recomputes
						// the active page, and pushes a store snapshot. The
						// worker broadcasts this every keepalive tick (~500ms)
						// and on tab churn, replacing the old polling loop.
						// 300ms 尾部合并：最后一条赢。
						if (self.spacesCoalescer) self.spacesCoalescer.push(list)
						else self._processSpaces(list)
					}
				} catch (e) {}
			})
			this.sse.addEventListener('focus', function (ev: any) {
				if (self.disposed) return
				try { self._noteFocus(JSON.parse(ev.data)) } catch (e) {}
			})
			// 活动药丸：host 在每个 bcdp_* 调用的顶部推一条带 label 的
			// `tool-call` 事件。面板与页面内角标说同一句话（同一个词表），
			// 4s 后淡出——与页面覆盖层的时间窗一致，避免两处不同步。
			this.sse.addEventListener('tool-call', function (ev: any) {
				if (self.disposed) return
				try {
					const m = JSON.parse(ev.data)
					const label = m && m.label
					if (!label || (typeof label.zh !== 'string' && typeof label.en !== 'string')) return
					self._actionLabel = label
					self.store.update(function (st: any) { st.actionLabel = label })
					if (self._actionTimer) clearTimeout(self._actionTimer)
					self._actionTimer = setTimeout(function () {
						self._actionTimer = null
						self._actionLabel = null
						try { self.store.update(function (st: any) { st.actionLabel = null }) } catch (e) {}
					}, 4000)
				} catch (e) {}
			})
			this.sse.addEventListener('capture-status', function (ev: any) {
				try {
					self._applyCaptureStatus(JSON.parse(ev.data))
				} catch (e) {}
			})
			// Debounced reconnect fallback: EventSource auto-reconnects on
			// error; we also kick off a one-shot /api/bcdp/spaces fetch so the
			// panel re-syncs immediately after a successful reconnect, without
			// waiting for the worker's next keepalive broadcast. The 1.5s
			// delay lets EventSource reconnect first, avoiding a redundant
			// fetch on a momentary blip.
			this.sse.onerror = function () {
				if (self.reconnectFallbackTimer) return
				self.reconnectFallbackTimer = window.setTimeout(function () {
					self.reconnectFallbackTimer = null
					if (self.disposed || !self.visible) return
					self.refresh()
				}, 1500)
			}
		}
		LivePreviewController.prototype.closeStream = function () {
			try { if (this.sse) this.sse.close() } catch (e) {}
			this.sse = null
		}
		LivePreviewController.prototype.applyFrame = function (targetId: any, dataUrl: any, vw: any, vh: any) {
			if (this.disposed) return
			this.frameCache.delete(targetId)
			this.frameCache.set(targetId, dataUrl)
			const MAX_CACHED_FRAMES = 12
			if (this.frameCache.size > MAX_CACHED_FRAMES) {
				const self = this
				this.frameCache.forEach(function (_: any, id: any) {
					if (self.frameCache.size <= MAX_CACHED_FRAMES) return
					if (id === targetId || id === self.liveImgTargetId) return
					self.frameCache.delete(id)
				})
			}
			if (Number.isFinite(vw) && Number.isFinite(vh)) {
				const cur = this.pageMeta.get(targetId) || { targetId: targetId }
				this.pageMeta.set(targetId, Object.assign({}, cur, { vw: vw, vh: vh }))
			}
			if (this.liveImg && this.liveImgTargetId === targetId) {
				const self2 = this
				this.pendingLiveFrame = dataUrl
				if (!this.liveFlushRaf && !this.disposed) {
					this.liveFlushRaf = window.requestAnimationFrame(function () {
						self2.liveFlushRaf = null
						if (self2.disposed || !self2.liveImg || self2.pendingLiveFrame == null) return
						// Pre-decode BEFORE swapping src (upstream #82/#81 parallel):
						// a direct img.src assignment drops the old bitmap while the
						// new frame decodes. The detached probe decodes off-screen;
						// a decode() rejection falls back to the direct swap.
						const frame = self2.pendingLiveFrame
						const apply = function () {
							if (self2.disposed || !self2.liveImg) return
							try { self2.liveImg.src = frame } catch (e) {}
							if (self2.pendingLiveFrame === frame) self2.pendingLiveFrame = null
						}
						const probe = new window.Image()
						probe.src = frame
						if (typeof probe.decode === 'function') probe.decode().then(apply, apply)
						else apply()
					})
				}
				return
			}
			if (!this.pinned && this.selectedTabId === null && targetId === this.agentActiveId) {
				const now = Date.now()
				if (now - this.lastFrameAt >= FRAME_FOLLOW_MIN_MS) {
					this.lastFrameAt = now
					if (this.followTimer) window.clearTimeout(this.followTimer)
					const self3 = this
					this.followTimer = window.setTimeout(function () {
						if (self3.disposed || self3.pinned || self3.selectedTabId !== null) return
						if (self3.liveImg && self3.liveImgTargetId === targetId) return
						const meta = self3.pageMeta.get(targetId)
						if (!meta) return
						self3.currentActiveId = targetId
						self3._recompute()
					}, 0)
				}
			}
		}
		LivePreviewController.prototype.sendInput = function (targetId: any, type: any, params: any) {
			const targetValid = !!targetId
			if (!targetValid || this.disposed || ((type !== 'mouseReleased' && type !== 'keyUp') && !this.visible)) return
			const self = this
			void fetch(INPUT_ROUTE, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(Object.assign({ targetId: targetId, type: type }, params)),
			}).then(function (res) {
				if (res.status === 409) {
					self.liveImgTargetId = null
					self._pointerState = null
					self.refresh()
				}
			}).catch(function () {})
		}
		LivePreviewController.prototype.browserXY = function (e: any) {
			if (this.liveImgTargetId == null || !this.liveImg) return null
			const m = this.pageMeta.get(this.liveImgTargetId)
			const vw = m && m.vw, vh = m && m.vh
			if (!Number.isFinite(vw) || !Number.isFinite(vh)) return null
			const img = this.liveImg
			const rect = img.getBoundingClientRect()
			const natW = img.naturalWidth || img.videoWidth || rect.width
			const natH = img.naturalHeight || img.videoHeight || rect.height
			if (!natW || !natH) return null
			const scale = Math.min(rect.width / natW, rect.height / natH)
			const contentW = natW * scale
			const contentH = natH * scale
			const ox = (rect.width - contentW) / 2
			const oy = (rect.height - contentH) / 2
			const rx = e.clientX - rect.left - ox
			const ry = e.clientY - rect.top - oy
			return { x: (rx / contentW) * vw, y: (ry / contentH) * vh }
		}
		LivePreviewController.prototype.pinTo = function (space: any) {
			if (this.disposed) return
			this.pinned = space
			this.selectedTabId = null
			this._recompute()
		}
		LivePreviewController.prototype.unpin = function () {
			this.pinned = null
			this._recompute()
		}
		LivePreviewController.prototype.selectTab = function (targetId: any) {
			// Clicking a tab means "show me that tab": activate it in the browser so
			// the poller captures it, then pin the view locally (click again = live).
			if (targetId !== this.currentActiveId) void switchTabRemote(targetId)
			if (this.selectedTabId === targetId) {
				this.selectedTabId = null
				this.pinned = null
			} else {
				this.selectedTabId = targetId
				this.pinned = null
			}
			this._recompute()
			this._syncWatch(this.selectedTabId || this.currentActiveId)
		}
		LivePreviewController.prototype.closeTab = function (targetId: any) {
			const self = this
			void (async function () {
				try {
					await fetch(EGO_CLOSE_ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ targetId: targetId }) })
				} catch (e) {}
				if (self.selectedTabId === targetId) { self.selectedTabId = null; self.pinned = null }
				self.refresh()
			})()
		}
		LivePreviewController.prototype.toggleHistory = function () {
			this.historyOpen = !this.historyOpen
			this._recompute()
		}
		LivePreviewController.prototype.dismissGuide = function (which: any) {
			this.dismissedGuides[which] = true
			this._recompute()
		}
		LivePreviewController.prototype.flushLogin = function () {
			return (async function () {
				const r = await fetch(FLUSH_ROUTE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
				return r.json()
			})()
		}
		// Zoom/pan/input handlers (called from React JSX)
		LivePreviewController.prototype._showHint = function (txt: any) {
			this._zoomHint = txt
			this._recompute()
			if (this._zoomHintTimer) window.clearTimeout(this._zoomHintTimer)
			const self = this
			this._zoomHintTimer = window.setTimeout(function () {
				self._zoomHint = null
				self._recompute()
			}, 2000)
		}
		// Called by the element ref callbacks right after a (re)bind. If the badge
		// was showing ⚠未接管, clear it via a microtask recompute — store updates
		// scheduled from the commit phase are safe and cannot loop (the flag is
		// already false when the next render runs).
		LivePreviewController.prototype.noteWired = function () {
			if (!this.wiringStale) return
			this.wiringStale = false
			if (this._wiredRecomputeQueued) return
			this._wiredRecomputeQueued = true
			const self = this
			Promise.resolve().then(function () {
				self._wiredRecomputeQueued = false
				if (!self.disposed) self._recompute()
			})
		}
		// Record the page viewport a resize preset/drag just produced, so the
		// panel's pointer→browser coordinate mapping stays accurate before the
		// next spaces/frame event arrives.
		LivePreviewController.prototype.noteViewport = function (targetId: any, width: any, height: any) {
			if (targetId == null) return
			if (!Number.isFinite(width) || !Number.isFinite(height)) return
			if (width <= 0 || height <= 0) return
			const meta = this.pageMeta.get(targetId) || {}
			meta.vw = width
			meta.vh = height
			this.pageMeta.set(targetId, meta)
		}
		// Fail visible, never silent: a pointer/wheel intent that cannot be mapped
		// (browserXY → null because the live view was never wired) used to vanish
		// without a trace. Warn once per 5s and show a hint; _showHint triggers a
		// recompute → re-render → ref callback re-fires → the view rebinds, so the
		// NEXT click already works (self-healing through the retry).
		LivePreviewController.prototype._signalUnwired = function () {
			const now = Date.now()
			if (now - this._lastUnwiredAt < 5e3) return
			this._lastUnwiredAt = now
			try { console.warn('[dsh-browser-cdp] live view not wired (liveImgTargetId=' + this.liveImgTargetId + ', current=' + this.currentActiveId + ') — input dropped') } catch (e) {}
			this._showHint(wt('hintNotCaptured'))
		}
		LivePreviewController.prototype._applyZoom = function () {
			if (!this.liveImg) return
			this.liveImg.style.transformOrigin = '0 0'
			this.liveImg.style.transform = 'translate(' + this.zoomState.tx + 'px,' + this.zoomState.ty + 'px) scale(' + this.zoomState.scale + ')'
		}
		LivePreviewController.prototype.resetZoom = function () {
			this.zoomState = { scale: 1, tx: 0, ty: 0 }
			this._applyZoom()
			this._showHint(wt('hintReset'))
		}
		LivePreviewController.prototype.handleWheel = function (e: any) {
			e.preventDefault()
			e.stopPropagation()
			if (e.ctrlKey || e.metaKey) {
				if (!this.liveImg) return
				const rect = this.liveImg.getBoundingClientRect()
				const mx = e.clientX - rect.left, my = e.clientY - rect.top
				const next = Math.min(8, Math.max(1, this.zoomState.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))
				if (next <= 1) { this.resetZoom(); return }
				this.zoomState.tx = mx - (mx - this.zoomState.tx) * (next / this.zoomState.scale)
				this.zoomState.ty = my - (my - this.zoomState.ty) * (next / this.zoomState.scale)
				this.zoomState.scale = next
				this._applyZoom()
				this._showHint(wt('hintPan'))
				return
			}
			const p = this.browserXY(e)
			if (p && this.liveImgTargetId) {
				this.sendInput(this.liveImgTargetId, 'mouseWheel', {
					x: p.x, y: p.y,
					deltaX: e.deltaX || 0,
					deltaY: e.deltaY || (e.deltaMode === 1 ? 40 : (e.deltaY || 100)),
				})
			} else {
				this._signalUnwired()
			}
		}
		LivePreviewController.prototype.handlePointerDown = function (e: any) {
			if (e.button !== 0) return
			// T5.1b: while picking, a click on the live image IS the pick — the
			// coordinates go to the hit-test fallback instead of the browser.
			if (this.pickControl.isEnabled()) {
				const pp = this.browserXY(e)
				if (pp) this.pickControl.clickAt(pp.x, pp.y, this.liveImgTargetId)
				return
			}
			this._pointerState = {
				viewPanning: false, browserDrag: false,
				sx: e.clientX, sy: e.clientY,
				stx: this.zoomState.tx, sty: this.zoomState.ty,
				lastDragPos: null, downButtons: 0, targetId: this.liveImgTargetId,
			}
			try { e.currentTarget.setPointerCapture(e.pointerId) } catch (err) {}
			if (e.ctrlKey || e.metaKey) {
				this._pointerState.viewPanning = true
				e.currentTarget.style.cursor = 'grabbing'
				this._showHint(wt('hintScroll'))
				return
			}
			this._pointerState.browserDrag = true
			this.keyboardProxy.focusAt(e, this._pointerState.targetId)
			this._pointerState.downButtons = 1
			const p = this.browserXY(e)
			if (p) {
				this._pointerState.lastDragPos = p
				this.sendInput(this._pointerState.targetId, 'mousePressed', { x: p.x, y: p.y, button: 'left', buttons: 1, clickCount: 1 })
			} else {
				this._signalUnwired()
			}
		}
		LivePreviewController.prototype.handlePointerMove = function (e: any) {
			if (!this._pointerState) {
				const p = this.browserXY(e)
				if (p) this.sendInput(this.liveImgTargetId, 'mouseMoved', { x: p.x, y: p.y, buttons: 0 })
				return
			}
			if (this._pointerState.viewPanning) {
				this.zoomState.tx = this._pointerState.stx + (e.clientX - this._pointerState.sx)
				this.zoomState.ty = this._pointerState.sty + (e.clientY - this._pointerState.sy)
				this._applyZoom()
				return
			}
			if (this._pointerState.browserDrag) {
				const p2 = this.browserXY(e)
				if (p2) {
					this.sendInput(this._pointerState.targetId, 'mouseMoved', { x: p2.x, y: p2.y, buttons: this._pointerState.downButtons })
					this._pointerState.lastDragPos = p2
				}
			}
		}
		LivePreviewController.prototype.handlePointerUp = function (e: any) {
			if (!this._pointerState) return
			if (this._pointerState.viewPanning) {
				if (e.currentTarget) e.currentTarget.style.cursor = 'grab'
			}
			if (this._pointerState.browserDrag) {
				if (this._pointerState.lastDragPos && this._pointerState.targetId) {
					this.sendInput(this._pointerState.targetId, 'mouseReleased', {
						x: this._pointerState.lastDragPos.x, y: this._pointerState.lastDragPos.y,
						button: 'left', buttons: 0, clickCount: 1,
					})
				}
			}
			if (e.currentTarget) e.currentTarget.style.cursor = 'grab'
			this._pointerState = null
		}
		LivePreviewController.prototype.handleDoubleClick = function (e: any) {
			e.preventDefault()
			this.resetZoom()
		}

		// ── EgoBrowserTab: React component for the sidebar tab ─────────────────
		// Renders header + guide strips + tab strip + main live view (or history
		// overlay). Subscribes to the controller's snapshot store; delegates
		// pointer/wheel events on the live <img> to controller methods. The
		// controller holds a direct ref to the <img> so SSE frames swap src at rAF
		// cadence without triggering React re-renders per frame.
		function EgoBrowserTab(props: any) {
			const visible = props.visible
			const ctx = props.ctx
			// #15 — scope.sessionId scopes this panel's watch: the worker prefers
			// this session's driven tab over the browser foreground.
			const scope = props.scope || {}
			const sessionScopeId = typeof scope.sessionId === 'string' && scope.sessionId !== '' ? scope.sessionId : undefined
			const controllerRef = React.useRef(null)
			if (controllerRef.current === null) controllerRef.current = new (LivePreviewController as any)(ctx, sessionScopeId)
			const controller = controllerRef.current

			// Create the snapshot hook once per controller instance
			const useSnapshotRef = React.useRef(null)
			if (useSnapshotRef.current === null) {
				useSnapshotRef.current = bindSnapshotSelector(controller.store)
			}
			// bindSnapshotSelector returns a selector hook that REQUIRES a selector
			// function arg (it uses useSyncExternalStoreWithSelector internally).
			// Calling it with no args → "w is not a function" (w is the minified
			// selector param). Pass identity selector to get the whole snapshot.
			const state = useSnapshotRef.current(function (s: any) { return s })

			const imgRef = React.useRef(null)
			const videoRef = React.useRef(null)
			const stageRef = React.useRef(null)

			// ── size sync / presets / maximize (tasks 19–21) ──────────────────
			const sizeSyncRef = React.useRef(null)
			if (sizeSyncRef.current === null) {
				sizeSyncRef.current = createWindowSizeSync()
				sizeSyncRef.current.setEnabled(sizeSyncStored())
			}
			const sizeSync = sizeSyncRef.current
			const sizeSyncState = React.useState(sizeSync.isEnabled())
			const sizeSyncOn = sizeSyncState[0]
			const setSizeSyncOn = sizeSyncState[1]
			const presetState = React.useState(false)
			const presetOpen = presetState[0]
			const setPresetOpen = presetState[1]
			const noticeState = React.useState('')
			const sizeNotice = noticeState[0]
			const setSizeNotice = noticeState[1]

			// Surface a host/client version mismatch instead of failing silently:
			// the client bundle can be newer than the running host process.
			const noteSizeResult = function (status: any, parsed: any) {
				if (status === 400 || status === 404) setSizeNotice(wt('sizeApiOutdated'))
				else if (parsed && parsed.ok === true) setSizeNotice('')
			}
			const noteViewport = function (targetId: any, parsed: any) {
				if (parsed && parsed.ok === true && parsed.viewport) {
					controller.noteViewport(targetId, parsed.viewport.width, parsed.viewport.height)
				}
			}
			const applyPreset = function (ratio: any) {
				setPresetOpen(false)
				const targetId = state.currentTargetId
				panelWindowSize({ aspect: ratio }).then(function (parsed: any) {
					noteSizeResult(200, parsed)
					noteViewport(targetId, parsed)
					if (parsed && parsed.ok === true) controller.refresh()
				}).catch(function () { setSizeNotice(wt('actionFailed')) })
			}
			const openUrlInPanel = function () {
				const current = state.currentSpace
				const entered = window.prompt(wt('openUrlPrompt'), (current && current.url) || 'https://')
				if (entered === null) return
				const url = normalizeUrlInput(entered)
				if (url === '') return
				const targetId = state.currentTargetId
				setSizeNotice('')
				panelNavigate(url, false).then(function (parsed: any) {
					if (parsed && parsed.ok === true) { setSizeNotice(''); noteViewport(targetId, parsed); controller.refresh() }
					else setSizeNotice((parsed && parsed.error) || wt('actionFailed'))
				}).catch(function () { setSizeNotice(wt('actionFailed')) })
			}
			const reloadPage = function () {
				setSizeNotice('')
				panelNavigate('', true).then(function (parsed: any) {
					if (parsed && parsed.ok === true) { setSizeNotice(''); controller.refresh() }
					else setSizeNotice((parsed && parsed.error) || wt('actionFailed'))
				}).catch(function () { setSizeNotice(wt('actionFailed')) })
			}
			const maximizeWindow = function () {
				const targetId = state.currentTargetId
				setSizeNotice('')
				panelWindowSize({ maximize: true }).then(function (parsed: any) {
					noteSizeResult(200, parsed)
					noteViewport(targetId, parsed)
					if (parsed && parsed.ok === true) controller.refresh()
					else setSizeNotice((parsed && parsed.error) || wt('actionFailed'))
				}).catch(function () { setSizeNotice(wt('actionFailed')) })
			}
			React.useEffect(function () {
				if (!presetOpen) return
				return function () { /* menu closes on selection / toggle */ }
			}, [presetOpen])
			// Resize handles over the live stage: dragging the right/bottom edge or
			// the corner resizes the REAL browser window, independent of the lock
			// (the lock only governs whether sidebar-width changes follow).
			const beginResize = function (axis: any) {
				return function (event: any) {
					event.preventDefault()
					event.stopPropagation()
					const startX = event.clientX
					const startY = event.clientY
					let sentX = 0
					let sentY = 0
					let lastAt = 0
					let inFlight = false
					const targetId = state.currentTargetId
					const sendStep = function (stepX: number, stepY: number) {
						const payload: any = {}
						if (Math.abs(stepX) >= 1) payload.delta = Math.round(stepX)
						if (Math.abs(stepY) >= 1) payload.dy = Math.round(stepY)
						if (payload.delta === undefined && payload.dy === undefined) return
						panelWindowSize(payload).then(function (parsed: any) {
							noteSizeResult(200, parsed)
							noteViewport(targetId, parsed)
						}).catch(function (): any { return null }).then(function () { inFlight = false })
					}
					const onMove = function (ev: any) {
						const dxTotal = axis === 'y' ? 0 : ev.clientX - startX
						const dyTotal = axis === 'x' ? 0 : ev.clientY - startY
						const stepX = dxTotal - sentX
						const stepY = dyTotal - sentY
						if (Math.abs(stepX) < 3 && Math.abs(stepY) < 3) return
						const now = Date.now()
						if (inFlight || now - lastAt < 120) return
						inFlight = true
						lastAt = now
						sentX = dxTotal
						sentY = dyTotal
						sendStep(stepX, stepY)
					}
					const onUp = function () {
						document.removeEventListener('pointermove', onMove)
						document.removeEventListener('pointerup', onUp)
						document.removeEventListener('pointercancel', onUp)
					}
					document.addEventListener('pointermove', onMove)
					document.addEventListener('pointerup', onUp)
					document.addEventListener('pointercancel', onUp)
				}
			}

			// Bind the live <img>/<video> to the controller the moment the element
			// attaches. The deps-based effect below only fires when target/backend/
			// generation change — but the <img> typically mounts LATER (placeholder →
			// first cached frame → thumbnail branch), with no dep change at that
			// moment, so the effect never wires it: liveImgTargetId stays null and
			// every click/keypress is silently dropped. A ref callback fires on every
			// attach, so the wiring cannot be missed regardless of mount order.
			const bindLiveImg = function (el: any) {
				imgRef.current = el
				if (el && state.currentTargetId != null &&
					(controller.liveImg !== el || controller.liveImgTargetId !== state.currentTargetId)) {
					controller.setLiveImg(el, state.currentTargetId)
					controller.noteWired()
				}
				if (sizeSyncOn) sizeSync.attach(stageRef.current || el)
			}
			const bindLiveVideo = function (el: any) {
				videoRef.current = el
				if (el && state.currentTargetId != null &&
					(controller.liveImg !== el || controller.liveImgTargetId !== state.currentTargetId)) {
					controller.setLiveVideo(el, state.currentTargetId)
					controller.noteWired()
				}
				if (sizeSyncOn) sizeSync.attach(stageRef.current || el)
			}

			React.useEffect(function () {
				controller.start()
				return function () { controller.dispose() }
			}, [controller])

			React.useEffect(function () {
				controller.setVisible(visible)
			}, [visible, controller])

			// Size sync follows visibility: a hidden tab must stop observing the
			// stage, and unhiding re-arms it without changing any window size.
			React.useEffect(function () {
				if (!visible) sizeSync.attach(null)
				else if (sizeSyncOn) sizeSync.attach(stageRef.current || imgRef.current || videoRef.current)
			}, [visible, sizeSyncOn, sizeSync, state.currentTargetId, state.backend])

			React.useEffect(function () {
				return function () { sizeSync.dispose() }
			}, [sizeSync])

			// Attach the live <img> to the controller whenever the target changes
			React.useEffect(function () {
				if (imgRef.current && state.currentTargetId != null) {
					controller.setLiveImg(imgRef.current, state.currentTargetId)
				}
				if (videoRef.current && state.currentTargetId != null) controller.setLiveVideo(videoRef.current, state.currentTargetId)
			}, [state.currentTargetId, state.backend, state.streamGeneration, state.streamState, controller])

			// Native wheel listener (React onWheel is passive, can't preventDefault)
			React.useEffect(function () {
				const img = imgRef.current || videoRef.current
				if (!img) return
				const handler = function (e: any) { controller.handleWheel(e) }
				img.addEventListener('wheel', handler, { passive: false })
				return function () { img.removeEventListener('wheel', handler) }
			}, [controller, state.currentTargetId, state.backend, state.streamGeneration])

			const h = React.createElement
			const icon = function (svg: any) {
				return h('span', { style: { display: 'inline-flex', alignItems: 'center' }, dangerouslySetInnerHTML: { __html: svg } })
			}

			// Header
			const header = h('div', { className: 'dsh-ego-side-head' },
				h('span', { className: 'dsh-ego-side-title' },
					h('span', { dangerouslySetInnerHTML: { __html: ICON_GLOBE } }),
					h('span', { style: { marginLeft: '5px' } }, state.busy ? wt('titleLive') : wt('title')),
					// Build chip: the only way to tell "did the fix ship?" from a
					// screenshot (the sidebar panel is a separate component from the
					// floating one, and both read the same bundle).
					h('span', { style: { marginLeft: '6px', fontSize: '9.5px', opacity: '.5', flexShrink: '0' } }, 'v' + CLIENT_BUILD),
					// 活动药丸：与页面内覆盖层同一句话、同一 4s 窗口。它回答的问题是
					// 「现在这一下是 agent 在读还是在点」——面板上只有光标位置是看不出
					// 意图的，而人正好奇「它为什么动了」。
					state.actionLabel
						? h('span', {
							style: {
								marginLeft: '8px', flexShrink: '0', display: 'inline-flex', alignItems: 'center', gap: '5px',
								padding: '2px 8px', borderRadius: '999px', fontSize: '10.5px',
								background: 'rgba(77,107,254,.14)', color: 'var(--dsw-alias-label-primary, #4d6bfe)',
								border: '1px solid rgba(77,107,254,.32)',
							},
							title: 'DSH · ' + pickActionLabel(state.actionLabel),
						},
							h('span', { style: { width: '5px', height: '5px', borderRadius: '50%', background: '#4d6bfe', display: 'inline-block' } }),
							'DSH · ' + pickActionLabel(state.actionLabel))
						: null
				),
				h('button', {
					className: 'dsh-ego-side-iconbtn' + (state.busy ? ' spinning' : ''),
					title: wt('refresh'),
					onClick: function () {
						controller.refresh()
					},
				}, h('span', { dangerouslySetInnerHTML: { __html: ICON_REFRESH } })),
				h('button', {
					className: 'dsh-ego-side-iconbtn' + (state.historyOpen ? '' : ' off'),
					title: state.historyOpen ? wt('historyHide') : wt('historyShow'),
					onClick: function () { controller.toggleHistory() },
				}, h('span', { dangerouslySetInnerHTML: { __html: ICON_CLOCK } }))
			)

			// History overlay: covers the body area
			if (state.historyOpen) {
				const sorted = state.spaces.slice().sort(function (a: any, b: any) { return (a.lastActive || 0) - (b.lastActive || 0) })
				return h('div', { className: 'dsh-ego-side-root' },
					header,
					h('div', { className: 'dsh-ego-side-history' },
						h('div', { className: 'dsh-ego-side-historyhead' },
							h('span', { dangerouslySetInnerHTML: { __html: ICON_CLOCK } }),
							' ' + wt('history')
						),
						h('div', { className: 'dsh-ego-side-historylist' },
							sorted.length === 0
								? h('div', { className: 'dsh-ego-side-hnone' }, wt('noHistory'))
								: sorted.map(function (s: any) {
									return h('div', {
										key: s.targetId,
										className: 'dsh-ego-side-hitem' + (s.targetId === state.currentTargetId ? ' active' : ''),
										onClick: function () { controller.pinTo(s); controller.toggleHistory() },
									},
										s.thumbnail
											? h('img', { className: 'dsh-ego-side-hthumb', src: s.thumbnail, alt: '' })
											: h('div', { className: 'dsh-ego-side-hthumb' }),
										h('div', { className: 'dsh-ego-side-hinfo' },
											h('div', { className: 'dsh-ego-side-htitle' }, s.title || s.url || wt('newTab')),
											h('div', { className: 'dsh-ego-side-hurl' }, s.url || '(about:blank)'),
											s.targetId === state.currentTargetId ? h('div', { className: 'dsh-ego-side-hactive' }, '● ' + wt('current')) : null
										),
										h('button', {
											className: 'dsh-ego-side-hat',
											type: 'button',
											title: wt('atQuote'),
											onClick: function (ev: any) {
												ev.stopPropagation()
												const el = ev.currentTarget
												if (el) el.className = 'dsh-ego-side-hat busy'
												deliverTabReport(ctx, s).then(function (r: any) {
													if (!el) return
													if (r && r.ok) { el.className = 'dsh-ego-side-hat done'; setTimeout(function () { el.className = 'dsh-ego-side-hat' }, 1200) }
													else { el.className = 'dsh-ego-side-hat err'; setTimeout(function () { el.className = 'dsh-ego-side-hat' }, 1500); console.warn('dsh-browser-cdp: tab anchor report failed', r && r.code) }
												}).catch(function () { if (el) el.className = 'dsh-ego-side-hat' })
											},
										}, '@')
									)
								})
						)
					)
				)
			}

			// Guide strips
			const guides = []
			if (state.showLoginGuide) {
				guides.push(h(EgoLoginGuide, { key: 'login', controller: controller, link: state.link }))
			}
			if (state.captchaKind) {
				guides.push(h(EgoCaptchaGuide, { key: 'captcha', kind: state.captchaKind, controller: controller, link: state.link }))
			}
			// 接管横幅。它排在最前：一行字说清「谁在驱动这个页面」，比登录/验证码提示
			// 都紧急——它解释的是为什么 agent 停了。
			const handoffBar = handoffBarModel(state.handoff)
			if (handoffBar.show) {
				guides.unshift(h(EgoHandoffGuide, { key: 'handoff', controller: controller, bar: handoffBar }))
			}

			// Tab strip
			// Window numbering: only when more than one window is present, numbered by first
			// appearance. Two Tabbit windows with the same pages otherwise read as duplicates.
			const sideWinIds: number[] = []
			state.spaces.forEach(function (s: any) {
				const id = Number(s && s.windowId) || 0
				if (sideWinIds.indexOf(id) < 0) sideWinIds.push(id)
			})
			const sideWinLabel = function (raw: any): string {
				if (sideWinIds.length < 2) return ''
				const idx = sideWinIds.indexOf(Number(raw) || 0)
				return idx >= 0 ? ('W' + (idx + 1)) : ''
			}
			const tabsEl = state.spaces.length > 0
				? h('div', {
					className: 'dsh-ego-side-tabs',
					// Inline too: a host stylesheet can win against the class.
					style: { display: 'flex', flexWrap: 'wrap', alignContent: 'flex-start', overflowX: 'hidden', overflowY: 'auto', maxHeight: '96px', width: '100%', minWidth: '0', boxSizing: 'border-box' },
				},
					state.spaces.map(function (s: any) {
						const isActive = s.targetId === state.selectedTabId || (state.selectedTabId === null && s.targetId === state.currentTargetId)
						const badge = sideWinLabel(s.windowId)
						return h('div', {
							key: s.targetId,
							className: 'dsh-ego-side-tab' + (isActive ? ' active' : '') + (s.active === true ? ' is-live' : ''),
							title: s.url || '',
							style: { flex: '0 1 auto', minWidth: '0', maxWidth: '100%' },
							onClick: function () { controller.selectTab(s.targetId) },
						},
							badge !== '' ? h('span', { className: 'dsh-ego-side-tabwin' }, badge) : null,
							h('span', { className: 'dsh-ego-side-tabdot' }),
							// M4 — 该 tab 正在跟人机验证屏：角标只占一个字符，句子放 title。
							s.humanCheck && s.humanCheck.detected
								? h('span', { className: 'dsh-ego-side-tabwarn', title: wt('captchaTitle') }, wt('captchaTabBadge'))
								: null,
							h('span', { className: 'dsh-ego-side-tabtxt', style: { maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis' } }, s.title || s.url || wt('newTab')),
							h('span', {
								className: 'dsh-ego-side-tabclose',
								title: wt('closeTab'),
								onClick: function (e: any) { e.stopPropagation(); controller.closeTab(s.targetId) },
							}, '×')
						)
					}),
					// M8 — 打开页面数（尾部）。仅激活模式下真就是 1（条里真只有一行）。
					formatPageCount(state.spaces.length, wt) !== null
						? h('span', { className: 'dsh-ego-side-tabcount' }, formatPageCount(state.spaces.length, wt))
						: null
				)
				: null
			// Main live view
			let body
			const currentSpace = state.currentSpace
			if (!currentSpace) {
				body = h('div', { className: 'dsh-ego-side-body' },
					h('div', { className: 'dsh-ego-side-empty' },
						h('div', null, wt('noActivePages')),
						h('div', { style: { fontSize: '11px' } }, wt('noActiveHint'))
					)
				)
			} else {
				const liveImg = state.backend === 'ffmpeg'
					? h('video', {
						ref: bindLiveVideo, key: 'livevideo-' + state.streamGeneration, className: 'dsh-ego-side-liveimg', muted: true, autoPlay: true, playsInline: true,
						onPointerDown: function (e: any) { controller.handlePointerDown(e) }, onPointerMove: function (e: any) { controller.handlePointerMove(e) }, onPointerUp: function (e: any) { controller.handlePointerUp(e) }, onPointerCancel: function (e: any) { controller.handlePointerUp(e) }, onDoubleClick: function (e: any) { controller.handleDoubleClick(e) },
					})
					: currentSpace.thumbnail
					? h('img', {
						ref: bindLiveImg,
						key: 'liveimg',
						className: 'dsh-ego-side-liveimg',
						src: currentSpace.thumbnail,
						alt: 'live',
						draggable: false,
						onPointerDown: function (e: any) { controller.handlePointerDown(e) },
						onPointerMove: function (e: any) { controller.handlePointerMove(e) },
						onPointerUp: function (e: any) { controller.handlePointerUp(e) },
						onPointerCancel: function (e: any) { controller.handlePointerUp(e) },
						onDoubleClick: function (e: any) { controller.handleDoubleClick(e) },
					})
					: h('div', { className: 'dsh-ego-side-liveurl' }, state.engineUnsupported ? wt('engineUnsupportedBanner') : (state.streamMessage || wt('noScreenshot')))

				body = h('div', { className: 'dsh-ego-side-body' },
					h('div', { className: 'dsh-ego-side-liveview' },
						h('div', { className: 'dsh-ego-side-livebadge' },
							h('span', { className: 'dsh-ego-side-state-dot' + (state.pinned ? ' pin' : state.busy ? ' busy' : '') }),
							h('span', { style: { flex: '0 1 auto', minWidth: 0 } }, (state.backend === 'ffmpeg' ? 'FFmpeg · H.264' : 'CDP') + ' · ' + (state.streamState === 'failed' ? (state.streamMessage || wt('failed')) : state.streamState === 'unsupported' ? wt('engineUnsupportedBanner') : state.streamState) + (state.currentTargetId ? (state.wiringStale ? ' · ' + wt('stale') : ' · ' + wt('captured')) : '') + (state.spaceMeta ? ' · ' + state.spaceMeta : '')),
							state.pinned
								? h('button', {
									className: 'dsh-ego-side-back', type: 'button',
									onClick: function () { controller.unpin() },
								}, wt('backToLive'))
								: null,
							// T5.16 — pick-element toggle, LEFT of "open real page".
							h('button', {
								className: 'dsh-ego-side-back' + (state.pick === 'on' ? ' dsh-ego-pick-on' : ''),
								type: 'button',
								title: state.pick === 'failed' ? (state.message || wt('pickFailed')) : wt('pickModeHint'),
								onClick: function () { controller.togglePick() },
							}, state.pick === 'failed' ? wt('pickFailed') : state.pick === 'on' ? wt('picking') : wt('pickMode')),
							h('button', {
								className: 'dsh-ego-side-back', type: 'button',
								title: wt('openExternal'),
								onClick: function () {
									const url = currentSpace.url
									if (url && !url.startsWith('about:') && !url.startsWith('chrome://')) window.open(url, '_blank', 'noopener')
								},
							}, wt('openExternal')),
							// Raise the real agent window (issue #51): headless
							// instances get replaced by a headed one on the same
							// profile; headed ones just pop to the front.
							h('button', {
								className: 'dsh-ego-side-back', type: 'button',
								title: wt('raiseWindowHint'),
								onClick: function () {
									fetchBcdp('/api/bcdp/raise', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
										.then(function (r) { return r.json().catch(function (): any { return null }) })
										.catch(function (): any { return null })
								},
							}, wt('raiseWindow')),
							// ── task 13: page reload / manual URL ──
							h('button', {
								className: 'dsh-ego-side-back', type: 'button',
								title: wt('pageRefreshHint'),
								onClick: reloadPage,
							}, icon(ICON_REFRESH), wt('pageRefresh')),
							h('button', {
								className: 'dsh-ego-side-back', type: 'button',
								title: wt('openUrlHint'),
								onClick: openUrlInPanel,
							}, icon(ICON_LINK), wt('openUrl')),
							// ── tasks 19–21: size sync / presets / maximize ──
							// 全模式: every tab in the space is captured and rendered; the green
							// frame marks the active one. Off = only the active tab is shown.
							h('button', {
								className: 'dsh-ego-side-back' + (state.trackAll ? ' on' : ''), type: 'button',
								title: state.trackAll ? wt('trackAllHintOn') : wt('trackAllHintOff'),
								onClick: function () { controller.setTrackAll(!state.trackAll) },
							}, icon(state.trackAll ? ICON_GRID : ICON_SQUARE), state.trackAll ? wt('trackAllOn') : wt('trackAllOff')),
							h('button', {
								className: 'dsh-ego-side-back' + (sizeSyncOn ? ' on' : ''), type: 'button',
								title: wt('sizeSyncHint'),
								onClick: function () {
									const next = !sizeSyncOn
									setSizeSyncOn(next)
									sizeSync.setEnabled(next)
									if (next) sizeSync.attach(stageRef.current || imgRef.current || videoRef.current)
								},
							}, icon(sizeSyncOn ? ICON_LOCK : ICON_UNLOCK), sizeSyncOn ? wt('sizeSyncOn') : wt('sizeSyncOff')),
							h('button', {
								className: 'dsh-ego-side-back' + (presetOpen ? ' on' : ''), type: 'button',
								title: wt('sizePresetsHint'),
								onClick: function () { setPresetOpen(!presetOpen) },
							}, icon(ICON_ASPECT), wt('sizePresets')),
							h('button', {
								className: 'dsh-ego-side-back', type: 'button',
								title: wt('maximizeHint'),
								onClick: maximizeWindow,
							}, icon(ICON_MAXIMIZE), wt('maximizeWindow')),
							h('button', {
								className: 'dsh-ego-side-back', type: 'button',
								title: wt('screenshotHint'),
								onClick: function () {
									previewScreenshot(String(state.currentTargetId || ''), currentSpace.title || currentSpace.url || wt('fsPreviewTitle'), function () { const c = controller.frameCache.get(String(state.currentTargetId || '')); return typeof c === 'string' ? c : '' }, function () { setSizeNotice(wt('screenshotFailed')) })
								},
							}, icon(ICON_CAMERA), wt('screenshot')),
							presetOpen
								? h('div', { className: 'dsh-ego-side-presets' },
									SIZE_PRESETS.map(function (preset: any) {
										return h('button', {
											key: preset.label, type: 'button', className: 'dsh-ego-side-preset-item',
											onClick: function () { applyPreset(preset.ratio) },
										}, preset.label)
									})
								)
								: null
						),
						h('div', { className: 'dsh-ego-side-stage' + (sizeSyncOn ? ' dsh-ego-size-unlocked' : '') + (state.currentTargetId != null && state.currentTargetId === state.agentActiveId ? ' is-live' : ''), ref: stageRef },
							liveImg,
							h('div', { className: 'dsh-ego-side-resize dsh-ego-side-resize-right', title: wt('resizeHint'), onPointerDown: beginResize('x') }),
							h('div', { className: 'dsh-ego-side-resize dsh-ego-side-resize-bottom', title: wt('resizeHint'), onPointerDown: beginResize('y') }),
							h('div', { className: 'dsh-ego-side-resize dsh-ego-side-resize-corner', title: wt('resizeHint'), onPointerDown: beginResize('xy') })
						),
						h('div', { className: 'dsh-ego-side-livetitle' }, currentSpace.title || currentSpace.url || wt('newTab')),
						h('div', { className: 'dsh-ego-side-liveurl' + ((state.zoomHint || sizeNotice) ? ' dsh-ego-side-hint' : '') }, sizeNotice || state.zoomHint || currentSpace.url || '')
					)
				)
			}

			return h('div', { className: 'dsh-ego-side-root' }, header, guides, tabsEl, body)
		}

		function EgoLoginGuide(props: any) {
			const controller = props.controller
			const h = React.createElement
			const noteState = React.useState('')
			const note = noteState[0], setNote = noteState[1]
			const savingState = React.useState(false)
			const saving = savingState[0], setSaving = savingState[1]
			// Headless engines have no window to sign in to, and ego CLI / Tabbit keep
			// the login in their own profiles — no "save login" action for those.
			const canFlush = linkFlushable(props.link)
			return h('div', { className: 'dsh-ego-side-login' },
				h('span', { className: 'dsh-ego-side-login-txt' },
					linkLoginLine(props.link)
				),
				canFlush ? h('button', {
					className: 'dsh-ego-side-login-btn' + (saving ? ' saving' : ''),
					type: 'button',
					disabled: saving,
					onClick: function () {
						setSaving(true)
						setNote('')
						controller.flushLogin().then(function (j: any) {
							if (j && j.ok) setNote(wt('loginSaved', { n: j.total || '' }))
							else setNote(j && j.error ? wt('loginNotConnected') : wt('loginFailed'))
						}).catch(function () { setNote(wt('loginFailed')) }).finally(function () { setSaving(false) })
					},
				}, saving ? wt('loginSaving') : wt('loginBtn')) : null,
				!canFlush ? h('span', { className: 'dsh-ego-side-login-note' }, wt('loginSelfPersist')) : null,
				note ? h('span', { className: 'dsh-ego-side-login-note' }, note) : null,
				h('button', {
					className: 'dsh-ego-side-iconbtn', type: 'button', title: wt('loginDismiss'),
					onClick: function () { controller.dismissGuide('login') },
				}, '×')
			)
		}

		function EgoCaptchaGuide(props: any) {
			const controller = props.controller
			const kind = props.kind
			const h = React.createElement
			return h('div', { className: 'dsh-ego-side-captcha' },
				h('span', { className: 'dsh-ego-side-captcha-txt' },
					h('b', null, wt('captchaTitle')),
					' — ' + linkCaptchaLine(props.link)
				),
				h('span', { className: 'dsh-ego-side-captcha-kind' }, kind),
				h('button', {
					className: 'dsh-ego-side-iconbtn', type: 'button', title: wt('captchaDismiss'),
					onClick: function () { controller.dismissGuide('captcha') },
				}, '×')
			)
		}

		// 「谁在驱动这个页面」——面板上唯一由人按的租约开关。文案与按钮都由
		// handoff-bar 的模型给出（纯函数，单测已钉住），这里只负责画与转发点击。
		function EgoHandoffGuide(props: any) {
			const controller = props.controller
			const bar = props.bar
			const h = React.createElement
			return h('div', { className: 'dsh-ego-side-handoff' + (bar.active ? ' live' : '') },
				h('span', { className: 'dsh-ego-side-handoff-txt' },
					h('b', null, wt(bar.titleKey)),
					bar.detailKey ? (' — ' + wt(bar.detailKey, bar.detailParams)) : ''
				),
				(bar.buttons || []).map(function (btn: any) {
					return h('button', {
						key: btn.op,
						className: 'dsh-ego-side-handoff-btn' + (btn.kind === 'primary' ? ' primary' : ''),
						type: 'button',
						// 两个动词都不排队、不重试：title 里说明这一点，别让人以为会稍后生效。
						title: wt(handoffButtonHint(btn.op)),
						onClick: function () { void controller.requestHandoff(btn.op) },
					}, wt(btn.labelKey))
				})
			)
		}

		// ── shared TAB_CSS <style> handle: refcounted so concurrent/quick re-binds
		//    never duplicate styles and the last release removes the element ──────
		let sidebarTabStyleEl: any = null
		let sidebarTabStyleRefs = 0
		function acquireSidebarTabStyle() {
			sidebarTabStyleRefs += 1
			if (sidebarTabStyleEl === null) {
				const el = document.createElement('style')
				el.textContent = TAB_CSS
				document.head.appendChild(el)
				sidebarTabStyleEl = el
			}
			let released = false
			return function releaseSidebarTabStyle() {
				if (released) return
				released = true
				sidebarTabStyleRefs = Math.max(0, sidebarTabStyleRefs - 1)
				if (sidebarTabStyleRefs === 0 && sidebarTabStyleEl !== null) {
					const el = sidebarTabStyleEl
					sidebarTabStyleEl = null
					try { el.remove() } catch (e) {}
				}
			}
		}

		// ── mountSidebarTab: register the CDP browser bridge watch tab ────────────────
		// Returns an idempotent disposer: releases the tab registration (probe SSE,
		// baseline fetch and the refcounted TAB_CSS style all belong to it).
		function mountSidebarTab(ctx: any, betterSidebar: any) {
			if (!betterSidebar) return function () {}
			const releaseStyle = acquireSidebarTabStyle()
			let disposeTab: any
			try {
				disposeTab = betterSidebar.registerTab({
					id: 'dsh-browser-cdp:watch',
					title: function () { return wt('title') },
					// 引导页卡片两样都不能缺：宿主契约里 descriptor 没有 icon 就画占位方块，
					// 没有 description 就只剩标题（同屏其它卡都是图标 + 一行说明）。
					description: function () { return wt('tabDesc') },
					icon: function (size: any) {
						const s = size || 16
						return React.createElement('span', {
							style: { display: 'inline-flex', width: s + 'px', height: s + 'px', alignItems: 'center', justifyContent: 'center' },
							dangerouslySetInnerHTML: { __html: ICON_TAB_BROWSER(s) },
						})
					},
					order: 70,
					single: true,
					// No urlTarget: this tab is a live screencast of the AGENT
					// browser, not a renderer for arbitrary URLs. Claiming http(s)
					// links here stole every chat link from the built-in browser
					// tab and dead-ended on the empty state (issue #48).
					component: EgoBrowserTab,
				})
			} catch (e) {
				releaseStyle()
				throw e
			}

			// ── Auto-open probe (SSE-driven, no polling) ─────────────────────
			// Listens for `tool-call` events on the SSE stream to detect when
			// the agent first calls an bcdp_* tool, then opens the sidebar Tab.
			// No /api/bcdp/spaces polling — the host-side markEgoToolCall()
			// pushes the event into the SSE stream the moment a tool runs.
			//
			// Why "increase beyond baseline" not "0 → >0": toolCallCount is a
			// host-process counter that persists across page reloads. The
			// baseline is fetched ONCE at mount via a single /api/bcdp/spaces
			// request; after that, only a NEW tool call (count goes up)
			// triggers the open.
			//
			// Per-session scope: the event carries the CALLING session id, so the
			// Tab opens with that session's scope — a background conversation's
			// tool call lands in ITS OWN sidebar instead of the sidebar the user
			// happens to be looking at. The one-shot guard is therefore per
			// session, and the probe stream stays open (a later session must
			// still be able to auto-open).
			let probeDisposed = false
			let baseline: any = null // null = not yet observed; set on first fetch
			// Sessions whose sidebar already auto-opened this page load. Keyed PER
			// SESSION: each conversation gets its own one-shot, and the open is scoped to
			// the CALLING session, so a background conversation's tool call opens the Tab
			// in ITS OWN sidebar instead of the one the user is looking at.
			const autoOpened: Record<string, boolean> = {}
			const openWatchTab = function (sessionId: any) {
				const key = sessionId || ''
				if (autoOpened[key] === true) return
				autoOpened[key] = true
				try {
					// The second argument is the session scope; without it the open lands
					// in whatever sidebar is currently on screen.
					betterSidebar.openTab({ type: 'dsh-browser-cdp:watch' }, sessionId ? { sessionId: sessionId } : undefined)
				} catch (e) {}
			}
			// One-shot baseline fetch (NOT a polling loop). After this, the
			// SSE `tool-call` event is the sole signal.
			void (async function () {
				if (probeDisposed) return
				try {
					const res = await fetch(SPACES_ROUTE, { cache: 'no-store' })
					if (probeDisposed) return
					if (!res.ok) return
					const data = await res.json()
					if (data && typeof data.toolCallCount === 'number') {
						baseline = data.toolCallCount
					}
				} catch (e) {}
			})()
			// Listen for tool-call events on the shared SSE stream. The probe
			// opens its OWN EventSource so it works even before the Tab is
			// mounted (the Tab's controller only connects after the Tab opens).
			let probeSse: any = null
			try { probeSse = new EventSource(bcdpRoute('/api/bcdp/stream')) } catch (e) {}
			if (probeSse) {
				probeSse.addEventListener('tool-call', function (ev: any) {
					if (probeDisposed) return
					try {
						const m = JSON.parse(ev.data)
						if (!m || typeof m.count !== 'number') return
						const sid = typeof m.sessionId === 'string' && m.sessionId !== '' ? m.sessionId : undefined
						if (baseline === null) {
							// Event arrived before the baseline fetch resolved —
							// treat this count as the baseline (it's the first
							// we've seen) and open on the NEXT one. But if count
							// is already >0, the agent has called a tool this
							// session, so open now.
							baseline = m.count
							if (m.count > 0) openWatchTab(sid)
							return
						}
						if (m.count > baseline) openWatchTab(sid)
					} catch (e) {}
				})
			}

			let cleaned = false
			return function () {
				if (cleaned) return
				cleaned = true
				probeDisposed = true
				try { if (probeSse) probeSse.close() } catch (e) {}
				try { if (typeof disposeTab === 'function') disposeTab() } catch (e) {}
				releaseStyle()
			}
		}
		function escapeHtml(s: any) {
			return String(s).replace(/[&<>"']/g, (c) => ({
				'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
			}[c]))
		}


export const name = 'dsh-browser-cdp'
export { apply, inject }
