import { describe, it, expect } from 'vitest'
import { apply } from '../src/index.ts'
import { TIER_MEMBERS } from '../src/toolTiers.ts'

/**
 * 入口门控的**进程内**集成测试：在一个「支持 when 的宿主」上真跑 apply()。
 *
 * 为什么必须跑 apply()（而不是只测纯函数）：`createTierInjector` 的静态模式、
 * `gateFor` 的两层叠闸、`pulseActivity → grant` 的接线都在 apply() 的闭包里，
 * 只测 src/entryGate.ts 证明不了「注册时确实把 when 交给了宿主」。
 *
 * 宿主的 when 能力探测（`hostHonoursWhen`）看的是 0.2.2 线新增的 `tools.definitions`
 * / `tools.resolve`；这里的假宿主给了 `definitions`，于是走静态注册路径。
 */
function makeWhenHost() {
  const registered: Array<{
    name: string
    when?: (context: { agent?: unknown }) => boolean
    definition: Record<string, unknown>
  }> = []
  const disposals: string[] = []
  const settingsStore = { value: {} as Record<string, unknown>, revision: 1 }
  const ctx: Record<string, unknown> = {
    tools: {
      // 0.2.2+ 的公开方法——hostHonoursWhen 的判据。
      definitions: () => [],
      register: (tool: Record<string, unknown>, options?: { when?: (c: { agent?: unknown }) => boolean }) => {
        registered.push({
          name: String(tool?.name ?? ''),
          when: options?.when,
          definition: tool,
        })
        return () => { disposals.push(String(tool?.name ?? '')) }
      },
      restrict: () => () => {},
    },
    subprocess: {
      spawn: () => {
        throw new Error('entry-gate host: 子进程在集成测试里被禁止')
      },
    },
    provide: () => () => {},
    logger: { info: () => {}, warn: () => {}, error: () => {}, debug: () => {} },
    get: (name: string) => {
      if (name === 'settings') {
        return {
          describe: () => [{ ns: 'dsh-browser-cdp', value: settingsStore.value, revision: settingsStore.revision }],
        }
      }
      return undefined
    },
    on: (event: string, fn: (payload: unknown) => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), fn])
      return () => {}
    },
    effect: (fn: () => unknown) => {
      const disposer = fn()
      return () => { if (typeof disposer === 'function') (disposer as () => void)() }
    },
    inject: (deps: string[], callback: (forked: unknown) => void) => {
      if (!deps.includes('systemPrompt')) return
      callback({
        ...ctx,
        systemPrompt: {
          section: (section: { name: string; text: string | ((context: unknown) => string) }) => {
            sections.set(section.name, section.text)
          },
        },
      })
    },
  }
  const listeners = new Map<string, Array<(payload: unknown) => void>>()
  const sections = new Map<string, string | ((context: unknown) => string)>()
  return { ctx, registered, disposals, listeners, sections }
}

const rootAgent = { id: 'root-a', session: { id: 'root-a', header: {} } }
const childAgent = { id: 'child-a', session: { id: 'child-a', header: { delegationDepth: 1 } } }

const allNames = Object.values(TIER_MEMBERS).flat()

describe('entry gate on a when-capable host', () => {
  it('registers the whole tool face once, each with a when predicate (static surface)', () => {
    const { ctx, registered } = makeWhenHost()
    apply(ctx as never, {})
    // 37 个 bcdp_*（+ 无 legacy 别名）全部注册，且都带 when。
    expect(registered.map((r) => r.name).sort()).toEqual([...allNames].sort())
    expect(registered.every((r) => typeof r.when === 'function')).toBe(true)
  })

  it('a cold root session sees only the core entry; everything else is gated out', () => {
    const { ctx, registered } = makeWhenHost()
    apply(ctx as never, {})
    const when = (name: string) => registered.find((r) => r.name === name)!.when!
    expect(when('bcdp_help')({ agent: rootAgent })).toBe(true)
    for (const name of allNames.filter((n) => n !== 'bcdp_help')) {
      expect(when(name)({ agent: rootAgent }), `${name} must stay sealed in a cold root session`).toBe(false)
    }
  })

  it('a subagent sees zero bcdp_* tools — including bcdp_help (R2)', () => {
    const { ctx, registered } = makeWhenHost()
    apply(ctx as never, {})
    for (const name of allNames) {
      expect(registered.find((r) => r.name === name)!.when!({ agent: childAgent }), `${name} must be sealed for subagents`).toBe(false)
    }
  })

  it('calling bcdp_help unlocks the act batch for THAT session only (R1 + R3)', async () => {
    const { ctx, registered } = makeWhenHost()
    apply(ctx as never, {})
    const help = registered.find((r) => r.name === 'bcdp_help')!
    const execute = help.definition.execute as (args: unknown, exec: unknown) => Promise<unknown>
    const result = (await execute({}, { agent: rootAgent })) as { ok?: boolean; text?: string }
    expect(result.ok).toBe(true)

    const when = (name: string) => registered.find((r) => r.name === name)!.when!
    // 会话 A 的 act 批解锁。
    expect(when('bcdp_click')({ agent: rootAgent })).toBe(true)
    // observe 批还没到（depth=1 只放 act）。
    expect(when('bcdp_screenshot')({ agent: rootAgent })).toBe(false)
    // 会话 B 仍是冷面——没有 max() 串味（R3）。
    const otherRoot = { id: 'root-b', session: { id: 'root-b', header: {} } }
    expect(when('bcdp_click')({ agent: otherRoot })).toBe(false)
    // 子代理不受父会话解锁影响。
    expect(when('bcdp_help')({ agent: childAgent })).toBe(false)
  })

  it('a second bcdp_help call advances the next batch (act → observe → wait)', async () => {
    const { ctx, registered } = makeWhenHost()
    apply(ctx as never, {})
    const help = registered.find((r) => r.name === 'bcdp_help')!
    const execute = help.definition.execute as (args: unknown, exec: unknown) => Promise<unknown>
    const when = (name: string) => registered.find((r) => r.name === name)!.when!
    await execute({}, { agent: rootAgent })
    await execute({}, { agent: rootAgent })
    expect(when('bcdp_screenshot')({ agent: rootAgent })).toBe(true)
    expect(when('bcdp_wait')({ agent: rootAgent })).toBe(false)
    await execute({}, { agent: rootAgent })
    expect(when('bcdp_wait')({ agent: rootAgent })).toBe(true)
  })

  it('entryGateOff: true degrades to the legacy re-register path (no when, pass-through)', () => {
    const { ctx, registered } = makeWhenHost()
    apply(ctx as never, { entryGateOff: true })
    // 兼容路径：注册的是「当前策略允许的」那批（冷面只有 core），且不带 when。
    expect(registered.map((r) => r.name)).toEqual(['bcdp_help'])
    expect(registered.every((r) => r.when === undefined)).toBe(true)
  })

  it('the guide section is suppressed for subagents and honours guideSection', () => {
    const { ctx, sections } = makeWhenHost()
    apply(ctx as never, {})
    const text = sections.get('bcdp-browser')
    expect(typeof text).toBe('function')
    const render = text as (context: unknown) => string
    // 根会话：三行以内的引导。
    const rootText = render({ session: { header: {} } })
    expect(rootText.length).toBeGreaterThan(0)
    expect(rootText.split('\n').length).toBeLessThanOrEqual(3)
    // 子代理（0.2.3 线的 session.header 与 0.2.1 线的 scope-as-agent 两条路）。
    expect(render({ session: { header: { delegationDepth: 1 } } })).toBe('')
    expect(render({ scope: { session: { header: { delegationDepth: 2 } } } })).toBe('')
  })

  it('guideSection: false removes the section text entirely', () => {
    const { ctx, sections } = makeWhenHost()
    apply(ctx as never, { guideSection: false })
    const render = sections.get('bcdp-browser') as (context: unknown) => string
    expect(render({ session: { header: {} } })).toBe('')
  })

  it('agent/disposed seals only that session, leaving the other session untouched (R3)', async () => {
    const { ctx, registered, listeners } = makeWhenHost()
    apply(ctx as never, {})
    const help = registered.find((r) => r.name === 'bcdp_help')!
    const execute = help.definition.execute as (args: unknown, exec: unknown) => Promise<unknown>
    const when = (name: string) => registered.find((r) => r.name === name)!.when!
    const rootB = { id: 'root-b', session: { id: 'root-b', header: {} } }
    await execute({}, { agent: rootAgent })
    await execute({}, { agent: rootB })
    expect(when('bcdp_click')({ agent: rootAgent })).toBe(true)
    expect(when('bcdp_click')({ agent: rootB })).toBe(true)

    for (const listener of listeners.get('agent/disposed') ?? []) listener({ agent: rootAgent })
    expect(when('bcdp_click')({ agent: rootAgent })).toBe(false)
    expect(when('bcdp_click')({ agent: rootB })).toBe(true)
  })

  it('agent/created restricts a subagent scope with deny ∩ visible (best effort, never throws)', () => {
    const { ctx, registered, listeners } = makeWhenHost()
    apply(ctx as never, {})
    const restrictCalls: Array<{ deny: string[] }> = []
    const childWithScope = {
      id: 'child-b',
      session: { id: 'child-b', header: { delegationDepth: 1 } },
      ctx: {
        tools: {
          schemas: () => registered.slice(0, 3).map((r) => ({ name: r.name })),
          restrict: (filter: { deny: string[] }) => { restrictCalls.push(filter); return () => {} },
        },
      },
    }
    expect(() => {
      for (const listener of listeners.get('agent/created') ?? []) listener({ agent: childWithScope })
    }).not.toThrow()
    expect(restrictCalls).toHaveLength(1)
    expect(restrictCalls[0]!.deny).toEqual(registered.slice(0, 3).map((r) => r.name))

    // 根会话（depth=0）不装兜底。
    const rootCalls: unknown[] = []
    for (const listener of listeners.get('agent/created') ?? []) {
      listener({
        agent: {
          id: 'root-c', session: { id: 'root-c', header: {} },
          ctx: { tools: { schemas: () => [], restrict: (f: unknown) => { rootCalls.push(f) } } },
        },
      })
    }
    expect(rootCalls).toEqual([])
  })

  it('a missing agent never throws and keeps the core entry visible (R-1)', () => {
    const { ctx, registered } = makeWhenHost()
    apply(ctx as never, {})
    const when = (name: string) => registered.find((r) => r.name === name)!.when!
    // 宿主在非会话装配（全局 schemas / CLI 派发）里可能不给 agent。入口层必须
    // fail-open 且绝不抛错——抛错会让整个 step 准备失败（findings R-1）。分级层
    // 仍按冷面策略收窄，这是改造前就有的行为，不是入口闸新增的。
    expect(() => when('bcdp_click')({})).not.toThrow()
    expect(() => when('bcdp_help')({ agent: undefined })).not.toThrow()
    expect(when('bcdp_help')({})).toBe(true)
    expect(when('bcdp_click')({})).toBe(false)
  })

  it('doctor reports the per-session gate matrix from the same source as `when` (R5)', async () => {
    const { ctx, registered } = makeWhenHost()
    apply(ctx as never, {})
    const help = registered.find((r) => r.name === 'bcdp_help')!
    const doctor = registered.find((r) => r.name === 'bcdp_doctor')!
    const run = (tool: typeof help, exec: unknown) =>
      (tool.definition.execute as (a: unknown, e: unknown) => Promise<unknown>)({}, exec)
    // help 解锁 act 批；doctor 自己也会 pulse（推进到下一批），所以这里只断言
    // 「同一会话被记录、已解锁、且 live 数与 when 谓词实算结果一致」。
    await run(help, { agent: rootAgent })
    const value = (await run(doctor, { agent: rootAgent })) as { ok?: boolean; report?: string }
    const report = String(value.report ?? '')
    expect(report).toContain('entry gate: mode=when (per step) subagentAllow=(none)')
    expect(report).toMatch(/session root-a depth=\d+ unlocked=yes live=(\d+) sealed=(\d+)/)
    // 不自欺：doctor 报的 live 必须等于 `when` 谓词此刻真正放行的名字数。
    const live = allNames.filter((n) => registered.find((r) => r.name === n)!.when!({ agent: rootAgent })).length
    const reported = Number(/session root-a .*live=(\d+)/.exec(report)?.[1] ?? NaN)
    expect(reported).toBe(live)
    expect(reported).toBeGreaterThan(1)
  })

  it('sessionScopedPulse: false degrades to process-wide sharing (deprecated escape hatch, not a dead switch)', async () => {
    const { ctx, registered } = makeWhenHost()
    apply(ctx as never, { sessionScopedPulse: false })
    const help = registered.find((r) => r.name === 'bcdp_help')!
    const execute = help.definition.execute as (args: unknown, exec: unknown) => Promise<unknown>
    const when = (name: string) => registered.find((r) => r.name === name)!.when!
    const otherRoot = { id: 'root-b', session: { id: 'root-b', header: {} } }
    // 解锁前：两个会话都冷。
    expect(when('bcdp_click')({ agent: rootAgent })).toBe(false)
    expect(when('bcdp_click')({ agent: otherRoot })).toBe(false)
    // A 调一次 help：共享槽被点亮，B 也看得见——这正是「退化」该有的样子。
    await execute({}, { agent: rootAgent })
    expect(when('bcdp_click')({ agent: rootAgent })).toBe(true)
    expect(when('bcdp_click')({ agent: otherRoot })).toBe(true)
    // 但子代理仍然恒封（白名单为空），共享不等于给子代理开口子。
    expect(when('bcdp_help')({ agent: childAgent })).toBe(false)
  })

  it('entryGateOff: true also disables the subagent deny guard (1.22.9 regression lock)', () => {
    // 逃生阀过去只关掉 `when` 那条路（staticGate），installSubagentGuard 仍
    // 无条件对每个子代理 deny 全部 bcdp_*，翻开关毫无可观测变化——与 config.ts:229
    // 的字段描述「no per-subagent filtering」矛盾。1.22.9 起该 guard 也读同一个
    // 活开关：entryGateOff:true 时子代理路径必须零 restrict 调用。
    const { ctx, registered, listeners } = makeWhenHost()
    apply(ctx as never, { entryGateOff: true })
    const restrictCalls: Array<{ deny: string[] }> = []
    const childWithScope = {
      id: 'child-off', session: { id: 'child-off', header: { delegationDepth: 1 } },
      ctx: { tools: {
        schemas: () => registered.map((r) => ({ name: r.name })),
        restrict: (filter: { deny: string[] }) => { restrictCalls.push(filter); return () => {} },
      } },
    }
    for (const listener of listeners.get('agent/created') ?? []) listener({ agent: childWithScope })
    expect(restrictCalls).toEqual([])
  })
})
