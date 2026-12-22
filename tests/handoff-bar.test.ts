import { describe, expect, it } from 'vitest'
import { handoffBarModel, handoffButtonHint } from '../src/client/handoff-bar.ts'
import { SPACE_META_EN, SPACE_META_ZH } from '../src/client/locales.ts'

// 面板横幅是「人正拿着页面」这件事唯一的可视证据。它算错一边，后果都具体：该亮的
// 不亮，人就不知道 agent 已被自己的接管封住了；不该亮的亮，人就以为页面被抢走了。
// 所以这里逐格钉住租约快照 → 横幅态的那条映射。

describe('handoff bar model', () => {
  it('hides itself when there is no lease to read', () => {
    expect(handoffBarModel(null).show).toBe(false)
    expect(handoffBarModel(undefined).show).toBe(false)
    expect(handoffBarModel({} as unknown as Parameters<typeof handoffBarModel>[0]).show).toBe(false)
  })

  it('hides itself on an owner it does not know (host/client protocol skew)', () => {
    const bar = handoffBarModel({ owner: 'robot', handoffActive: true, remainingMs: 5000 })
    expect(bar.show).toBe(false)
    expect(bar.buttons).toEqual([])
  })

  it('lights up while a person holds the lease and offers only release', () => {
    const bar = handoffBarModel({ owner: 'human', handoffActive: true, remainingMs: 61_400, expiresAt: 0 })
    expect(bar.show).toBe(true)
    expect(bar.active).toBe(true)
    expect(bar.tone).toBe('active')
    // 61.4s 剩余按「还有 62 秒」报：向上取整，只多不少，绝不显示 0s 让租约看起来已死。
    expect(bar.detailParams).toEqual({ n: 62 })
    expect(bar.buttons.map((b) => b.op)).toEqual(['release'])
    expect(bar.buttons[0].kind).toBe('primary')
  })

  it('never reports a zero-countdown banner for a live lease', () => {
    const bar = handoffBarModel({ owner: 'human', handoffActive: true, remainingMs: 1 })
    expect(bar.detailParams).toEqual({ n: 1 })
  })

  it('offers takeover when the page is idle or the agent owns it', () => {
    for (const owner of ['none', 'agent']) {
      const bar = handoffBarModel({ owner, handoffActive: false, remainingMs: 0 })
      expect(bar.show).toBe(true)
      expect(bar.active).toBe(false)
      expect(bar.buttons.map((b) => b.op)).toEqual(['takeover'])
      expect(bar.buttons[0].kind).toBe('quiet')
    }
  })

  it('derives the countdown from expiresAt when the host sent no remainingMs', () => {
    const now = 1_000_000
    const bar = handoffBarModel({ owner: 'human', handoffActive: true, expiresAt: now + 9_000 }, now)
    expect(bar.detailParams).toEqual({ n: 9 })
  })

  it('treats a human lease with zero time left as released, not active', () => {
    const bar = handoffBarModel({ owner: 'human', handoffActive: false, remainingMs: 0 })
    expect(bar.active).toBe(false)
    expect(bar.buttons.map((b) => b.op)).toEqual(['takeover'])
  })

  it('names the hint for each verb', () => {
    expect(handoffButtonHint('release')).toBe('handoffReleaseHint')
    expect(handoffButtonHint('takeover')).toBe('handoffTakeoverHint')
  })
})

describe('handoff bar idle copy by owner', () => {
  it('names the waiting state for owner=none', () => {
    const bar = handoffBarModel({ owner: 'none', handoffActive: false, remainingMs: 0 })
    expect(bar.titleKey).toBe('handoffWaiting')
  })

  it('names agent control for owner=agent', () => {
    const bar = handoffBarModel({ owner: 'agent', handoffActive: false, remainingMs: 0 })
    expect(bar.titleKey).toBe('handoffAgentControl')
  })

  it('keeps the active banner untouched for a human holding the lease', () => {
    const bar = handoffBarModel({ owner: 'human', handoffActive: true, remainingMs: 61_400 })
    expect(bar.active).toBe(true)
    expect(bar.titleKey).toBe('handoffTitle')
    expect(bar.buttons.map((b) => b.op)).toEqual(['release'])
  })

  it('falls back to agent-control copy for a released human', () => {
    const bar = handoffBarModel({ owner: 'human', handoffActive: false, remainingMs: 0 })
    expect(bar.titleKey).toBe('handoffAgentControl')
    expect(bar.buttons.map((b) => b.op)).toEqual(['takeover'])
  })

  it('ships both idle keys in zh and en and drops handoffIdle', () => {
    expect(SPACE_META_EN.handoffWaiting).toBe('Waiting')
    expect(SPACE_META_EN.handoffAgentControl).toBe('The agent has control')
    expect(SPACE_META_ZH.handoffWaiting).toBe('等待指令')
    expect(SPACE_META_ZH.handoffAgentControl).toBe('agent 持有控制权')
    expect('handoffIdle' in SPACE_META_EN).toBe(false)
    expect('handoffIdle' in SPACE_META_ZH).toBe(false)
  })
})
