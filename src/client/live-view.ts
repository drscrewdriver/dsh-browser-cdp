/**
 * src/client/live-view.ts — 停更黄条与实时主视图早退判据（纯决策 + 最小 DOM）。
 *
 * 为什么单独一个模块：黄条闪动的根因是「每帧重建 DOM」——租约失效后 spaces 每秒到达，
 * 旧实现把 pill 节点拆了重建，于是「消失 1 秒再出现」。显示决策（pending > error > stale >
 * 隐藏）写成纯函数就能在 node 里逐格断言；pill 节点终身唯一，update 只改属性。主视图
 * 早退 key 只对渲染字段敏感，心跳字段（lastActive/capturing）不参与，1 Hz 不重建 DOM。
 */

/** 黄条文案由调用方注入（wt() 取词后传入），本文件不硬编码中英文。 */
export interface StalePillCopy {
  staleTitle: string
  staleAgo: (mins: number) => string
  reconnecting: string
  reconnect: string
  reconnectFailed: (reason: string) => string
}

export interface StalePillState {
  pending: boolean
  error: string | null
  lastTs: number
  now: number
  budget: number
}

export interface StalePillUpdate {
  show: boolean
  /** true = 黄条外观（is-stale 类）；false = 普通外观。 */
  stale: boolean
  label: string
  buttonText: string
  disabled: boolean
  /** 按钮 title（悬停提示），如失败原因；空串 = 无 title。 */
  errorTitle: string
}

export interface StalePill {
  root: HTMLElement
  label: HTMLElement
  button: HTMLButtonElement
  update(u: StalePillUpdate): void
}

/**
 * 显示决策，优先级 pending > error > stale > 隐藏。stale 沿用旧口径：
 * `lastTs > 0 && now - lastTs > budget`，分钟数 `max(1, round(age/60000))`。
 * requestAnimationFrame 不参与状态判断——沉默没有事件，只能按时钟算。
 */
export function stalePillView(state: StalePillState, copy: StalePillCopy): StalePillUpdate {
  if (state.pending) {
    return { show: true, stale: false, label: copy.reconnecting, buttonText: copy.reconnect, disabled: true, errorTitle: '' }
  }
  if (state.error) {
    return { show: true, stale: false, label: copy.reconnectFailed(state.error), buttonText: copy.reconnect, disabled: false, errorTitle: state.error }
  }
  const age = state.lastTs > 0 ? state.now - state.lastTs : 0
  if (state.lastTs > 0 && age > state.budget) {
    const mins = Math.max(1, Math.round(age / 60000))
    return { show: true, stale: true, label: `${copy.staleTitle} · ${copy.staleAgo(mins)}`, buttonText: copy.reconnect, disabled: false, errorTitle: '' }
  }
  return { show: false, stale: false, label: '', buttonText: copy.reconnect, disabled: false, errorTitle: '' }
}

/**
 * pill 节点终身唯一：div > span + button 建一次，update 只改属性、绝不重建。
 * 未挂载时 update 也照常写入——挂载那一刻显示的就是最新状态（不闪）。
 */
export function createStalePill(doc: Document, copy: StalePillCopy, onReconnect: () => void): StalePill {
  const root = doc.createElement('div')
  const label = doc.createElement('span')
  const button = doc.createElement('button')
  root.appendChild(label)
  root.appendChild(button)
  button.addEventListener('click', () => {
    if (!button.disabled) onReconnect()
  })
  const update = (u: StalePillUpdate) => {
    root.style.display = u.show ? '' : 'none'
    root.classList.toggle('is-stale', u.stale)
    label.textContent = u.label
    button.textContent = u.buttonText
    button.disabled = u.disabled
    if (u.errorTitle) button.title = u.errorTitle
    else button.removeAttribute('title')
  }
  return { root, label, button, update }
}

export interface LiveMainKeyInput {
  current: { targetId?: string; title?: string; url?: string; vw?: number; vh?: number; [key: string]: unknown }
  isPinned: boolean
  trackAll: boolean
  captureBackend: string
  streamGeneration: number
  streamState: string
  streamMime: string
  streamEngineUnsupported: boolean
  hasFrame: boolean
}

/**
 * 主视图早退 key：只序列化渲染字段。lastActive/capturing 这类心跳字段明确不参与——
 * 它们每秒都在变，参与进来就等于每帧重建。
 */
export function liveMainKey(input: LiveMainKeyInput): string {
  const c = input.current
  return JSON.stringify([
    c.targetId ?? '',
    c.title ?? '',
    c.url ?? '',
    c.vw ?? 0,
    c.vh ?? 0,
    input.isPinned,
    input.trackAll,
    input.captureBackend,
    input.streamGeneration,
    input.streamState,
    input.streamMime,
    input.streamEngineUnsupported,
    input.hasFrame,
  ])
}