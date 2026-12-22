// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { createStalePill, stalePillView, liveMainKey, type StalePillCopy, type StalePillUpdate } from '../src/client/live-view.ts'

// 停更黄条与实时主视图的早退判据。黄条闪动的根因是「每帧重建 DOM」：租约失效后 spaces
// 每秒到达，旧实现把 pill 节点拆了重建，于是「消失 1 秒再出现」。这里钉住三件事：
// pill 节点终身唯一（update 只改属性）、显示决策是纯函数（pending > error > stale > 隐藏）、
// 主视图早退 key 只对渲染字段敏感（心跳字段 lastActive/capturing 不参与）。

const COPY: StalePillCopy = {
  staleTitle: '画面停止更新',
  staleAgo: (mins) => `${mins} 分钟前`,
  reconnecting: '重连中…',
  reconnect: '重连',
  reconnectFailed: (reason) => `重连失败 · ${reason}`,
}

describe('stalePillView — display decision', () => {
  const state = (over: Partial<Parameters<typeof stalePillView>[0]> = {}) => ({
    pending: false,
    error: null,
    lastTs: 0,
    now: 0,
    budget: 6000,
    ...over,
  })

  it('shows the reconnecting label and disables the button while pending', () => {
    const v = stalePillView(state({ pending: true, error: 'old' }), COPY)
    expect(v.show).toBe(true)
    expect(v.label).toBe('重连中…')
    expect(v.disabled).toBe(true)
  })

  it('shows the failure reason with a live reconnect button when errored', () => {
    const v = stalePillView(state({ error: 'boom' }), COPY)
    expect(v.show).toBe(true)
    expect(v.label).toBe('重连失败 · boom')
    expect(v.buttonText).toBe('重连')
    expect(v.disabled).toBe(false)
    expect(v.errorTitle).toBe('boom')
  })

  it('marks the pill stale once the budget is exceeded', () => {
    const v = stalePillView(state({ lastTs: 100_000, now: 230_000 }), COPY)
    expect(v.show).toBe(true)
    expect(v.stale).toBe(true)
    expect(v.label).toContain(COPY.staleTitle)
    expect(v.label).toContain(COPY.staleAgo(2))
  })

  it('stays hidden inside the budget and before the first frame', () => {
    expect(stalePillView(state({ lastTs: 99_000, now: 100_000 }), COPY).show).toBe(false)
    expect(stalePillView(state({ lastTs: 0, now: 10_000_000 }), COPY).show).toBe(false)
  })

  it('pending outranks error and error outranks stale', () => {
    const both = stalePillView(state({ pending: true, error: 'boom', lastTs: 0, now: 999_000 }), COPY)
    expect(both.label).toBe('重连中…')
    const errStale = stalePillView(state({ error: 'boom', lastTs: 0, now: 999_000 }), COPY)
    expect(errStale.label).toBe('重连失败 · boom')
  })
})

describe('createStalePill — stable nodes', () => {
  const upd = (over: Partial<StalePillUpdate> = {}): StalePillUpdate => ({
    show: true,
    stale: true,
    label: 'L',
    buttonText: 'B',
    disabled: false,
    errorTitle: '',
    ...over,
  })

  it('applies an update made before mount once appended', () => {
    const pill = createStalePill(document, COPY, () => {})
    pill.update(upd())
    expect(pill.root.isConnected).toBe(false)
    document.body.appendChild(pill.root)
    expect(pill.root.isConnected).toBe(true)
    expect(pill.label.textContent).toBe('L')
    expect(pill.button.textContent).toBe('B')
    expect(pill.root.style.display).not.toBe('none')
    expect(pill.root.classList.contains('is-stale')).toBe(true)
  })

  it('never rebuilds nodes across updates and remounts', () => {
    const pill = createStalePill(document, COPY, () => {})
    const root = pill.root
    const label = pill.label
    const button = pill.button
    document.body.appendChild(root)
    pill.update(upd({ label: 'L2' }))
    pill.update(upd({ show: false, label: 'L3' }))
    root.remove()
    document.body.appendChild(root)
    pill.update(upd({ label: 'L4' }))
    expect(pill.root).toBe(root)
    expect(pill.label).toBe(label)
    expect(pill.button).toBe(button)
    expect(pill.label.textContent).toBe('L4')
  })

  it('hides via display none and toggles the stale class', () => {
    const pill = createStalePill(document, COPY, () => {})
    document.body.appendChild(pill.root)
    pill.update(upd({ show: false, stale: false }))
    expect(pill.root.style.display).toBe('none')
    expect(pill.root.classList.contains('is-stale')).toBe(false)
  })

  it('calls onReconnect only through an enabled button', () => {
    let calls = 0
    const pill = createStalePill(document, COPY, () => {
      calls += 1
    })
    document.body.appendChild(pill.root)
    pill.update(upd({ disabled: true }))
    pill.button.click()
    expect(calls).toBe(0)
    pill.update(upd({ disabled: false, errorTitle: 'boom' }))
    pill.button.click()
    expect(calls).toBe(1)
    expect(pill.button.title).toBe('boom')
  })
})

describe('liveMainKey — sensitivity', () => {
  const base = () => ({
    current: {
      targetId: 't1',
      title: 'Title',
      url: 'https://example.com/',
      vw: 1280,
      vh: 720,
      lastActive: 111,
      capturing: true,
    },
    isPinned: false,
    trackAll: false,
    captureBackend: 'cdp',
    streamGeneration: 1,
    streamState: 'open',
    streamMime: 'image/jpeg',
    streamEngineUnsupported: false,
    hasFrame: true,
  })

  const SENSITIVE: Array<[string, (i: ReturnType<typeof base>) => void]> = [
    ['targetId', (i) => { i.current.targetId = 't2' }],
    ['title', (i) => { i.current.title = 'Other' }],
    ['url', (i) => { i.current.url = 'https://other.example/' }],
    ['vw', (i) => { i.current.vw = 1281 }],
    ['vh', (i) => { i.current.vh = 721 }],
    ['isPinned', (i) => { i.isPinned = true }],
    ['trackAll', (i) => { i.trackAll = true }],
    ['captureBackend', (i) => { i.captureBackend = 'ffmpeg' }],
    ['streamGeneration', (i) => { i.streamGeneration = 2 }],
    ['streamState', (i) => { i.streamState = 'closed' }],
    ['streamMime', (i) => { i.streamMime = 'image/png' }],
    ['streamEngineUnsupported', (i) => { i.streamEngineUnsupported = true }],
    ['hasFrame', (i) => { i.hasFrame = false }],
  ]
  for (const [name, mutate] of SENSITIVE) {
    it(`changes when ${name} changes`, () => {
      const a = base()
      const b = base()
      mutate(b)
      expect(liveMainKey(b)).not.toBe(liveMainKey(a))
    })
  }

  it('ignores heartbeat fields lastActive and capturing', () => {
    const a = base()
    const b = base()
    b.current.lastActive = 999
    b.current.capturing = false
    expect(liveMainKey(b)).toBe(liveMainKey(a))
  })

  it('is stable for identical input', () => {
    expect(liveMainKey(base())).toBe(liveMainKey(base()))
  })
})