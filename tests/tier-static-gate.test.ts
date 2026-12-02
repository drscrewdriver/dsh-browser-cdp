import { describe, it, expect } from 'vitest'
import {
  BATCH_ORDER,
  TIER_MEMBERS,
  createTierInjector,
  type TierGate,
  type TierPolicy,
} from '../src/toolTiers.ts'
import { BROWSER_SURFACE, allowed, createEntryState, grant } from '../src/entryGate.ts'

const P = (over: Partial<TierPolicy> = {}): TierPolicy => ({
  injection: 'lazy', toolBrowse: true, toolExtended: true, toolEscape: true, toolJudge: true,
  judgeConfigured: true, active: false, batchDepth: 0, ...over,
})

/**
 * 静态注册模式的假宿主：register 的第二参数就是 when 谓词，和 0.2.2+
 * `ToolService.register(definition, options)` 同形。
 */
const staticHarness = (initial: TierPolicy) => {
  let policy = initial
  const registrations: Array<{ name: string; when?: TierGate }> = []
  const disposals: string[] = []
  const injector = createTierInjector({
    register: (tool, when) => {
      const name = String(tool.name)
      registrations.push({ name, when })
      return () => {
        disposals.push(name)
      }
    },
    policy: () => policy,
    when: (name) => (ctx) => (ctx.agent as { depth?: number } | undefined)?.depth !== -1,
  })
  return {
    injector,
    registrations,
    disposals,
    setPolicy: (next: TierPolicy) => { policy = next },
    offer: (name: string) => injector.offer({ name }),
  }
}

describe('static registration mode (host supports `when`)', () => {
  it('registers every offered tool exactly once, during a cold lazy mount', () => {
    const h = staticHarness(P())
    for (const n of [...TIER_MEMBERS.core, ...TIER_MEMBERS.act, ...TIER_MEMBERS.escape]) h.offer(n)
    expect(h.registrations.length).toBe(TIER_MEMBERS.core.length + TIER_MEMBERS.act.length + TIER_MEMBERS.escape.length)
    // 每个注册都带 when：否则宿主不会逐 step 求值。
    expect(h.registrations.every((r) => typeof r.when === 'function')).toBe(true)
  })

  it('reapply never re-registers or unregisters — the surface is fixed (R4)', () => {
    const h = staticHarness(P())
    h.offer('bcdp_click')
    h.injector.reapply()
    h.setPolicy(P({ active: true, batchDepth: BATCH_ORDER.length }))
    h.injector.reapply()
    expect(h.registrations.map((r) => r.name)).toEqual(['bcdp_click'])
    expect(h.disposals).toEqual([])
  })

  it('surface() is derived from the policy snapshot, not from registrations', () => {
    const h = staticHarness(P())
    for (const n of [...TIER_MEMBERS.core, ...TIER_MEMBERS.act]) h.offer(n)
    // 冷面：只报 core 可见，其余「封印」——尽管它们全都注册着。
    expect(h.injector.surface().live).toEqual([...TIER_MEMBERS.core])
    expect(h.injector.surface().sealed).toContain('bcdp_click')
    h.setPolicy(P({ active: true, batchDepth: 1 }))
    // depth 1 只放 act，不放 observe/wait。
    expect(h.injector.surface().live).toEqual([...TIER_MEMBERS.core, ...TIER_MEMBERS.act])
  })

  it('the injector reports itself as static (doctor labels the mode honestly)', () => {
    expect(staticHarness(P()).injector.isStatic()).toBe(true)
  })

  it('offers are idempotent for a repeated name (legacy alias rebuild path)', () => {
    const h = staticHarness(P())
    h.offer('bcdp_help')
    h.offer('bcdp_help')
    expect(h.registrations.map((r) => r.name)).toEqual(['bcdp_help'])
  })

  it('names() lists every registered tool (subagent deny intersection source)', () => {
    const h = staticHarness(P())
    h.offer('bcdp_help')
    h.offer('bcdp_click')
    expect(h.injector.names()).toEqual(['bcdp_help', 'bcdp_click'])
  })
})

/**
 * 两层闸的组合语义（index.ts 的 gateFor 就是这样叠的）：入口层 `allowed()`
 * 管 session / 子代理，分级层 `toolAllowed()`（这里用 surface() 的策略推导表达）
 * 管 tier / batch。两者都 false 才不可见——任一层 true 不够。
 */
describe('entry gate composes with the tier gate', () => {
  const state = createEntryState()
  const policy = { eager: () => false, subagentAllow: () => [] as readonly string[] }

  it('a root session with no grant sees nothing but core, even at depth 3', () => {
    const h = staticHarness(P({ active: true, batchDepth: 3 }))
    for (const n of [...TIER_MEMBERS.core, ...TIER_MEMBERS.act]) h.offer(n)
    // 分级层放行 act……但入口层还没 grant → allowed() 为 false。
    expect(allowed({ id: 'a', session: { id: 'a' } }, 'bcdp_click', BROWSER_SURFACE, false, state, policy)).toBe(false)
    expect(h.injector.surface().live).toContain('bcdp_click')
    // core 例外：入口层对根会话恒可见。
    expect(allowed({ id: 'a', session: { id: 'a' } }, 'bcdp_help', BROWSER_SURFACE, true, state, policy)).toBe(true)
    grant(state, 'a', BROWSER_SURFACE)
    expect(allowed({ id: 'a', session: { id: 'a' } }, 'bcdp_click', BROWSER_SURFACE, false, state, policy)).toBe(true)
  })

  it('a child is hidden at the entry layer even when the tier layer is wide open', () => {
    const child = { id: 'c', session: { id: 'c', header: { delegationDepth: 1 } } }
    const h = staticHarness(P({ active: true, batchDepth: 3 }))
    for (const n of [...TIER_MEMBERS.core, ...TIER_MEMBERS.act]) h.offer(n)
    expect(h.injector.surface().live).toContain('bcdp_click')
    expect(allowed(child, 'bcdp_click', BROWSER_SURFACE, false, state, policy)).toBe(false)
    expect(allowed(child, 'bcdp_help', BROWSER_SURFACE, true, state, policy)).toBe(false)
  })
})
