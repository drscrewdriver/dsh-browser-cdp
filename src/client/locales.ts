/**
 * src/client/locales.ts — 侧栏元数据行的词条（zh/en 双份）。
 *
 * 为什么单独一个文件，而不直接写进 index.ts 的 `watchZh`/`watchEn`：
 * 本仓的 locale 守卫（`tests/locale-guard.test.ts`）对客户端源码做**硬编码中文
 * 棘轮**，`watchZh` 里每一条中文字面量都计入基线。把新词条搬进一个**字典文件**
 * （守卫约定：文件名含 `locale`/`i18n`/`copy` 或位于 `locales/` 目录即视为译文
 * 所在处）既不抬高基线，也不丢词条——index.ts 在启动时把它们 `Object.assign`
 * 进两个字典，`wt()` 取词路径完全不变。
 *
 * 键名与 spec §7 一致；`{n}` 由 `wt(key, {n})` 的占位符替换填充。
 */

/** 英文词条（缺 zh 时 `wt` 的最后回退）。 */
export const SPACE_META_EN: Record<string, string> = {
  capturingOff: 'not capturing',
  agoJustNow: 'just now',
  agoSeconds: '{n}s ago',
  agoMinutes: '{n}m ago',
  agoHours: '{n}h ago',
  ownerAgent: 'agent',
  ownerYou: 'you',
  ownerSession: 'session {n}',
  zoomSuffix: '{n}%',
  dprSuffix: '@{n}',
  readyLoading: 'loading',
  captchaTabBadge: '\u26a0',
  pagesCount: '{n} pages',
  // Stale-frame honesty label: the panel keeps showing the last captured frame
  // when the capture pipeline stalls (silent degrade by design), so it must say
  // how old that picture is instead of implying it is live.
  staleTitle: 'Frame not updating',
  staleAgo: 'last update {n}m ago',
  staleReconnect: 'Reconnect',
  staleSent: 'reconnecting…',
  staleReconnectFailed: 'Reconnect failed · {reason}',
  // 侧栏引导卡副标题（1.27.4）。新词条必须住在字典文件：写进 index.ts 的 watchZh
  // 会被本仓 locale 守卫计作硬编码（C-ui 棘轮只降不升）。
  tabDesc: 'Live view of the agent browser driven by bcdp_* tools',
  // 接管横幅（handoff-bar）。这四个词是面板上唯一解释「为什么 agent 停了」的字，
  // 所以一条都不能省：谁在驱动、还剩多久、按钮各叫什么。
  supportOk: 'Desktop support: {tool} ({caller}) · {age}s ago — a native window was driven, not this page.',
  supportRefused: 'Desktop support refused {tool} ({caller}) · {code}',
  handoffTitle: 'You are driving',
  handoffDetail: 'the agent is paused on this page and gets it back in {n}s',
  handoffWaiting: 'Waiting',
  handoffAgentControl: 'The agent has control',
  handoffRelease: 'Hand back',
  handoffTakeover: 'Take over',
  handoffReleaseHint: 'Give the page back to the agent now -- nothing is queued',
  handoffTakeoverHint: 'Drive this page yourself; page-changing bcdp_* calls answer USER_CONTROLLING immediately',
  panelResizeHint: 'Drag to resize this floating panel',
}

/** 中文词条。 */
export const SPACE_META_ZH: Record<string, string> = {
  capturingOff: '未截流',
  agoJustNow: '刚刚',
  agoSeconds: '{n}s 前',
  agoMinutes: '{n}m 前',
  agoHours: '{n}h 前',
  ownerAgent: 'agent',
  ownerYou: '你',
  ownerSession: '会话 {n}',
  zoomSuffix: '{n}%',
  dprSuffix: '@{n}',
  readyLoading: '加载中',
  captchaTabBadge: '\u26a0',
  pagesCount: '{n} 页',
  staleTitle: '画面未更新',
  staleAgo: '已停更 {n} 分钟',
  staleReconnect: '重连',
  staleSent: '重连中…',
  staleReconnectFailed: '重连失败 · {reason}',
  tabDesc: '实时观察 agent 浏览器画面（bcdp_* 工具）',
  supportOk: '桌面支持：{tool}（{caller}）· {age} 秒前——驱动的是原生窗口，不是本页。',
  supportRefused: '桌面支持被拒：{tool}（{caller}）· {code}',
  handoffTitle: '你正在操作',
  handoffDetail: 'agent 已暂停动这个页面，{n}s 后自动交还',
  handoffWaiting: '等待指令',
  handoffAgentControl: 'agent 持有控制权',
  handoffRelease: '交还',
  handoffTakeover: '我接手',
  handoffReleaseHint: '立刻把页面交回 agent——不排队、不延迟',
  handoffTakeoverHint: '自己操作这个页面；期间改页面的 bcdp_* 调用会立刻返回 USER_CONTROLLING',
  panelResizeHint: '拖动调整悬浮窗大小',
}
