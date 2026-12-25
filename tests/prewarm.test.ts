// prewarm.test.ts -- 暖实例 1（P1-E / T14）：首次解锁后台预热，绝不阻塞首调用。
import { describe, expect, it } from 'vitest'
import { resolveConfig } from '../src/config.ts'
import { createPrewarmer, decidePrewarm } from '../src/prewarm.ts'

describe('decidePrewarm - the three mutual-exclusion rules (T14)', () => {
  it('an explicit off never warms, whatever the policy says', () => {
    expect(decidePrewarm({ enabled: false, policy: 'eager', localLinkAvailable: true, alreadyRunning: false })).toEqual({ action: 'skip', reason: 'disabled' })
  })
  it('manual policy is skipped: the human said only /bcdp browser start may start it', () => {
    expect(decidePrewarm({ enabled: true, policy: 'manual', localLinkAvailable: true, alreadyRunning: false })).toEqual({ action: 'skip', reason: 'manual' })
  })
  it('a form with no locally launchable link is skipped', () => {
    expect(decidePrewarm({ enabled: true, policy: 'on-demand', localLinkAvailable: false, alreadyRunning: false })).toEqual({ action: 'skip', reason: 'no-local-link' })
  })
  it('an instance that is already up reads ready, never a second spawn', () => {
    expect(decidePrewarm({ enabled: true, policy: 'on-demand', localLinkAvailable: true, alreadyRunning: true })).toEqual({ action: 'ready', reason: 'already-running' })
  })
  it('the only spawn case is on + on-demand/eager + a local link + nothing up', () => {
    expect(decidePrewarm({ enabled: true, policy: 'on-demand', localLinkAvailable: true, alreadyRunning: false })).toEqual({ action: 'spawn' })
  })
})

describe('prewarmFirst default-off policy (T14)', () => {
  it('default config skips the warm on the first unlock', () => {
    const cfg = resolveConfig({})
    expect(cfg.prewarmFirst).toBe(false)
    expect(decidePrewarm({
      enabled: cfg.prewarmFirst,
      policy: cfg.localLaunchPolicy,
      localLinkAvailable: true,
      alreadyRunning: false,
    })).toEqual({ action: 'skip', reason: 'disabled' })
  })

  it('explicit prewarmFirst=true on cdpMode=local opts back into the warm', () => {
    const cfg = resolveConfig({ prewarmFirst: true, cdpMode: 'local' })
    expect(cfg.prewarmFirst).toBe(true)
    expect(cfg.cdpMode).toBe('local')
    expect(decidePrewarm({
      enabled: cfg.prewarmFirst,
      policy: cfg.localLaunchPolicy,
      localLinkAvailable: true,
      alreadyRunning: false,
    })).toEqual({ action: 'spawn' })
  })
})

describe('createPrewarmer - fire and forget (T14)', () => {
  it('does not block the caller: the spawn has not even started when trigger returns', async () => {
    let started = 0
    let release: (v: { ok: boolean }) => void = () => {}
    const gate = new Promise<{ ok: boolean }>((resolve) => { release = resolve })
    const pre = createPrewarmer({
      isUp: () => false,
      start: () => { started += 1; return gate },
    })
    const status = pre.trigger({ enabled: true, policy: 'on-demand', localLinkAvailable: true })
    expect(status).toBe('warming')
    // 同步返回：没有任何 await 漏进首调用（start 尚未被调用）。
    expect(started).toBe(0)
    release({ ok: true })
    await pre.settle()
    expect(started).toBe(1)
    expect(pre.view().status).toBe('ready')
  })
  it('a manual policy never calls start at all', async () => {
    let started = 0
    const pre = createPrewarmer({ isUp: () => false, start: async () => { started += 1; return { ok: true } } })
    expect(pre.trigger({ enabled: true, policy: 'manual', localLinkAvailable: true })).toBe('skipped')
    await pre.settle()
    expect(started).toBe(0)
    expect(pre.view()).toEqual({ status: 'skipped', reason: 'manual' })
  })
  it('an instance that is already up reads ready and spawns nothing', async () => {
    let started = 0
    const pre = createPrewarmer({ isUp: () => true, start: async () => { started += 1; return { ok: true } } })
    pre.trigger({ enabled: true, policy: 'on-demand', localLinkAvailable: true })
    await pre.settle()
    expect(started).toBe(0)
    expect(pre.view()).toEqual({ status: 'ready', reason: 'already-running' })
  })
  it('a finished warm is not repeated; a reap re-arms the next unlock', async () => {
    let started = 0
    const pre = createPrewarmer({ isUp: () => false, start: async () => { started += 1; return { ok: true } } })
    pre.trigger({ enabled: true, policy: 'on-demand', localLinkAvailable: true })
    await pre.settle()
    // 预热已 ready 后再来一次活动：不重复 spawn。
    pre.trigger({ enabled: true, policy: 'on-demand', localLinkAvailable: true })
    await pre.settle()
    expect(started).toBe(1)
    // 回收（idle reaper / 人关掉）→ idle；下一次解锁重新预热。
    pre.reset()
    expect(pre.view()).toEqual({ status: 'idle', reason: '' })
    pre.trigger({ enabled: true, policy: 'on-demand', localLinkAvailable: true })
    await pre.settle()
    expect(started).toBe(2)
    expect(pre.view()).toEqual({ status: 'ready', reason: '' })
  })
  it('a failed start lands failed, and the reason only goes to the log', async () => {
    const logged: string[] = []
    const pre = createPrewarmer({
      isUp: () => false,
      start: async () => ({ ok: false, message: 'no chrome candidate' }),
      log: (line) => logged.push(line),
    })
    pre.trigger({ enabled: true, policy: 'on-demand', localLinkAvailable: true })
    await pre.settle()
    expect(pre.view().status).toBe('failed')
    expect(logged.join('\n')).toContain('prewarm failed (no chrome candidate)')
  })
  it('a warming warm is not started twice (concurrent unlocks)', async () => {
    let started = 0
    let release: (v: { ok: boolean }) => void = () => {}
    const gate = new Promise<{ ok: boolean }>((resolve) => { release = resolve })
    const pre = createPrewarmer({ isUp: () => false, start: () => { started += 1; return gate } })
    const input = { enabled: true as const, policy: 'on-demand' as const, localLinkAvailable: true }
    pre.trigger(input)
    pre.trigger(input)
    pre.trigger(input)
    release({ ok: true })
    await pre.settle()
    expect(started).toBe(1)
  })
})
// ── 源码契约：模块全绿还不够，接线必须也在（否则「预热」只是一个没人调的库）──
import { readFileSync } from 'node:fs'
const INDEX_SOURCE = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8')

describe('wiring contracts in src/index.ts (T14)', () => {
  it('the first unlock (depth>0) triggers the warm, and a reap reset re-arms it', () => {
    expect(INDEX_SOURCE).toMatch(/depth > 0[\s\S]{0,400}prewarm\.trigger\(/)
    expect(INDEX_SOURCE).toMatch(/prewarm\.reset\(\)/)
  })
  it('bcdp_status carries the prewarm field on the cached AND the probed branch', () => {
    const hits = INDEX_SOURCE.match(/prewarm: prewarmLine\(\)/g) ?? []
    expect(hits.length).toBeGreaterThanOrEqual(2)
  })
  it('the switch and the status field are resolved from config (no hardcoded answer)', () => {
    expect(INDEX_SOURCE).toMatch(/cfg\.prewarmFirst/)
    expect(INDEX_SOURCE).toMatch(/get prewarmFirst\(\)/)
  })
  it('the warm gate requires the explicit opt-in and cdpMode=local', () => {
    expect(INDEX_SOURCE).toMatch(/enabled:\s*cfg\.prewarmFirst\s*&&\s*localBrowserPower\s*!==\s*'off'/)
    expect(INDEX_SOURCE).toMatch(/const prewarmLinkAvailable = \(\): boolean => \{[\s\S]{0,160}if \(cfg\.cdpMode !== 'local'\) return false/)
  })
})
