/**
 * src/client/handoff-bar.ts — 面板「接管 / 交还」控件的那一行字由这里算出来。
 *
 * 为什么单独一个纯模块：横幅的文案与按钮是**状态机的一半**，另一半（谁能拿租约、
 * 拒绝码长什么样）在 `src/cast/handoff-lease.ts` 里。把它写成不碰 DOM 的纯函数，
 * 就能在 node 里逐格断言「租约给了人 → 横幅亮、按钮变成交还」，而不必起一个浏览器。
 *
 * 契约：只吃 host 的 `/api/bcdp/handoff` 回包里的 `lease`，不猜、不补默认态。回包里
 * 没有可识别的租约时**整条不显示**——宁可没有按钮，也不要一个点了不知会发生什么的按钮。
 *
 * 文案一律返回 i18n 键（`handoffTitle` 等），由组件调 `wt()` 取词：本文件不出现中文，
 * 也就不进本仓 locale 守卫的硬编码基线。
 */

/** `src/cast/handoff-lease.ts` 的 `LeaseSnapshot`，客户端只读这一片。 */
export interface HandoffLeaseView {
  owner?: string
  since?: number
  expiresAt?: number
  remainingMs?: number
  lastHumanAt?: number
  lastAgentAt?: number
  handoffActive?: boolean
}

export type HandoffOp = 'takeover' | 'release'

export interface HandoffButton {
  op: HandoffOp
  labelKey: string
  /** `primary` = 该按下去的那个；`quiet` = 有但并不催你按。 */
  kind: 'primary' | 'quiet'
}

export interface HandoffBarModel {
  /** false = 这一行整个不渲染（没有租约 info，面板保持原样）。 */
  show: boolean
  /** true = 人正拿着页面，agent 被封住；此时有横幅与倒计时。 */
  active: boolean
  tone: 'active' | 'idle'
  titleKey: string
  titleParams: Record<string, string | number>
  detailKey: string
  detailParams: Record<string, string | number>
  buttons: HandoffButton[]
}

const HIDE: HandoffBarModel = {
  show: false,
  active: false,
  tone: 'idle',
  titleKey: '',
  titleParams: {},
  detailKey: '',
  detailParams: {},
  buttons: [],
}

/**
 * 续期语义：`remainingMs` 是 host 算好的剩余时间，客户端只做展示取整。
 * 时钟偏移、跨机调度都不参与——面板与服务端同进程，`status` 回包就是权威。
 */
export function handoffBarModel(lease: HandoffLeaseView | null | undefined, now: number = Date.now()): HandoffBarModel {
  if (!lease || typeof lease !== 'object') return HIDE
  // 缺 owner 与 owner 未知是同一件事：这份快照不是本客户端能读的协议版本。不显示，
  // 也不假装自己懂——一个「点了不知道会发生什么」的按钮比没有按钮更糟。
  const owner = typeof lease.owner === 'string' ? lease.owner : ''
  const known = owner === 'human' || owner === 'agent' || owner === 'none'
  if (!known) return HIDE
  const remainingMs = Number.isFinite(lease.remainingMs)
    ? Math.max(0, Number(lease.remainingMs))
    : (Number.isFinite(lease.expiresAt) ? Math.max(0, Number(lease.expiresAt) - now) : 0)
  const active = lease.handoffActive === true || (owner === 'human' && remainingMs > 0)
  if (active) {
    const secs = Math.max(1, Math.ceil(remainingMs / 1000))
    return {
      show: true,
      active: true,
      tone: 'active',
      titleKey: 'handoffTitle',
      titleParams: {},
      detailKey: 'handoffDetail',
      detailParams: { n: secs },
      // 人拿着页面时唯一的出路是交还：`takeover` 重复按只会续期，不提供这个按钮。
      buttons: [{ op: 'release', labelKey: 'handoffRelease', kind: 'primary' }],
    }
  }
  // 空闲/agent 持有：给一个安静的「我接手」，它是人从观看切到操作的入口。
  // 文案按 owner 分：没人持有 = 等待指令；agent 持有（含已释放的空闲态）= agent 持有控制权。
  // 不再用进行时「正在操作 / is driving」——那会让人以为 agent 正在改页面。
  return {
    show: true,
    active: false,
    tone: 'idle',
    titleKey: owner === 'none' ? 'handoffWaiting' : 'handoffAgentControl',
    titleParams: {},
    detailKey: '',
    detailParams: {},
    buttons: [{ op: 'takeover', labelKey: 'handoffTakeover', kind: 'quiet' }],
  }
}

/**
 * 按钮按下去之后会发生什么，一句话说清（title 属性用它）：
 * 两个动词都不排队、不重试，所以也不该让人以为按了会「稍后生效」。
 */
export function handoffButtonHint(op: HandoffOp): string {
  return op === 'release' ? 'handoffReleaseHint' : 'handoffTakeoverHint'
}
