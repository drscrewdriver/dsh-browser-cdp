import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import {
  BROWSER_SURFACE,
  GATE_RULES_VERSION,
  allowListed,
  allowed,
  clearGrants,
  createEntryState,
  depthOf,
  depthOfAssembleContext,
  grant,
  hasGrant,
  isChild,
  sealSession,
  sessionKeyOf,
  type AgentLike,
  type EntryPolicy,
  type EntryState,
} from '../src/entryGate.ts'
import {
  ACT_TOOL,
  CORE_TOOL,
  FIXTURE_RULES_VERSION,
  GATE_CASES,
  agentAt,
  type GateCase,
} from './fixtures/gate-rules.ts'

const policy = (
  over: Partial<{ eager: boolean; allow: readonly string[]; shared: boolean | undefined }> = {},
): EntryPolicy => ({
  eager: () => over.eager === true,
  subagentAllow: () => over.allow ?? [],
  // undefined = 「旧宿主没有这个钩子」，与 `shared: false` 必须区分开：
  // 前者不许悄悄全局放行，后者是显式未点亮。
  ...(over.shared === undefined ? {} : { shared: () => over.shared === true }),
})

const stateFor = (c: GateCase): EntryState => {
  const st = createEntryState()
  for (const [sessionKey, surface] of c.grants ?? []) grant(st, sessionKey, surface)
  return st
}

describe('entryGate rule table', () => {
  it('fixture and module agree on the rules version', () => {
    expect(FIXTURE_RULES_VERSION).toBe(GATE_RULES_VERSION)
    expect(GATE_RULES_VERSION).toBe(2)
  })

  it('covers every row of the rule table', () => {
    // 六行规则表至少各一条用例；少了哪一行测试仍绿 = fixture 漂移。
    const names = GATE_CASES.map((c) => c.name)
    for (const rule of ['rule1:', 'rule2a:', 'rule2b:', 'rule3a:', 'rule4:', 'rule5a:', 'rule5e:', 'rule6a:', 'rule7:']) {
      expect(names.some((n) => n.startsWith(rule))).toBe(true)
    }
  })

  for (const c of GATE_CASES) {
    if (c.name.startsWith('rule7:')) continue
    it(c.name, () => {
      const p = policy({ eager: c.eager === true, allow: c.subagentAllow ?? [], shared: c.shared })
      expect(allowed(c.agent, c.toolName, c.surface, c.core, stateFor(c), p)).toBe(c.expected)
    })
  }

  it('rule7: a throwing predicate fails open (tool stays visible, turn does not fail)', () => {
    const throwing: EntryPolicy = {
      eager: () => {
        throw new Error('boom')
      },
      subagentAllow: () => [],
    }
    const c = GATE_CASES.find((x) => x.name.startsWith('rule7:'))!
    expect(() => allowed(c.agent, c.toolName, c.surface, c.core, stateFor(c), throwing)).not.toThrow()
    expect(allowed(c.agent, c.toolName, c.surface, c.core, stateFor(c), throwing)).toBe(true)
  })
})

describe('depth / identity helpers', () => {
  it('depthOf reads the persisted session header and clamps garbage to 0', () => {
    expect(depthOf(undefined)).toBe(0)
    expect(depthOf({ id: 'x' })).toBe(0)
    expect(depthOf({ id: 'x', session: { header: {} } })).toBe(0)
    expect(depthOf({ id: 'x', session: { header: { delegationDepth: 2 } } })).toBe(2)
    // 负值 / NaN / 非数一律 0：header 不可信时按根会话处理（fail-open）。
    expect(depthOf({ id: 'x', session: { header: { delegationDepth: -3 } } })).toBe(0)
    expect(depthOf({ id: 'x', session: { header: { delegationDepth: Number.NaN } } })).toBe(0)
  })

  it('isChild is exactly depth > 0', () => {
    expect(isChild(agentAt('a', 0))).toBe(false)
    expect(isChild(agentAt('a', 1))).toBe(true)
    expect(isChild(agentAt('a', 9))).toBe(true)
  })

  it('sessionKeyOf prefers session.id, then id, else empty', () => {
    expect(sessionKeyOf({ id: 'a', session: { id: 's1' } })).toBe('s1')
    expect(sessionKeyOf({ id: 'a' })).toBe('a')
    expect(sessionKeyOf({})).toBe('')
    expect(sessionKeyOf(undefined)).toBe('')
  })

  it('depthOfAssembleContext reads both host lines (session.header / scope-as-agent)', () => {
    expect(depthOfAssembleContext(undefined)).toBe(0)
    expect(depthOfAssembleContext({})).toBe(0)
    // 0.2.3 线：AssembleContext.session.header
    expect(depthOfAssembleContext({ session: { header: { delegationDepth: 2 } } })).toBe(2)
    // 0.2.1 线：scope key 恰好是 agent
    expect(depthOfAssembleContext({ scope: { session: { header: { delegationDepth: 1 } } } })).toBe(1)
    // 两条都在时以 session 为准
    expect(depthOfAssembleContext({
      session: { header: { delegationDepth: 3 } },
      scope: { session: { header: { delegationDepth: 1 } } },
    })).toBe(3)
  })
})

describe('grants are per session (R3)', () => {
  it('unlocking session A leaves session B cold', () => {
    const st = createEntryState()
    const a = agentAt('session-a', 0)
    const b = agentAt('session-b', 0)
    const p = policy()
    expect(allowed(a, ACT_TOOL, BROWSER_SURFACE, false, st, p)).toBe(false)
    grant(st, sessionKeyOf(a), BROWSER_SURFACE)
    expect(allowed(a, ACT_TOOL, BROWSER_SURFACE, false, st, p)).toBe(true)
    expect(allowed(b, ACT_TOOL, BROWSER_SURFACE, false, st, p)).toBe(false)
    expect(hasGrant(st, 'session-b', BROWSER_SURFACE)).toBe(false)
  })

  it('grant is idempotent and sealSession only drops its own key', () => {
    const st = createEntryState()
    grant(st, 'a', BROWSER_SURFACE)
    grant(st, 'a', BROWSER_SURFACE)
    grant(st, 'b', BROWSER_SURFACE)
    expect(st.grants.get('a')?.size).toBe(1)
    sealSession(st, 'a')
    expect(hasGrant(st, 'a', BROWSER_SURFACE)).toBe(false)
    expect(hasGrant(st, 'b', BROWSER_SURFACE)).toBe(true)
    clearGrants(st)
    expect(st.grants.size).toBe(0)
  })

  it('an empty session key never accumulates a grant (global slot is explicit)', () => {
    const st = createEntryState()
    grant(st, '', BROWSER_SURFACE)
    expect(st.grants.size).toBe(0)
  })

  it('a child that is allow-listed still cannot see other tools', () => {
    const child = agentAt('session-child', 1)
    const st = createEntryState()
    grant(st, 'session-child', BROWSER_SURFACE) // grant 不越过子代理封印
    expect(allowed(child, ACT_TOOL, BROWSER_SURFACE, false, st, policy({ allow: [ACT_TOOL] }))).toBe(true)
    expect(allowed(child, 'bcdp_fill', BROWSER_SURFACE, false, st, policy({ allow: [ACT_TOOL] }))).toBe(false)
    expect(allowed(child, CORE_TOOL, BROWSER_SURFACE, true, st, policy({ allow: [ACT_TOOL] }))).toBe(false)
  })
})

describe('allowListed', () => {
  it('matches full name, bare name and surface; ignores junk', () => {
    expect(allowListed(['bcdp_click'], 'bcdp_click', BROWSER_SURFACE)).toBe(true)
    expect(allowListed(['ego_click'], 'bcdp_click', BROWSER_SURFACE)).toBe(true)
    expect(allowListed(['click'], 'bcdp_click', BROWSER_SURFACE)).toBe(true)
    expect(allowListed([BROWSER_SURFACE], 'bcdp_click', BROWSER_SURFACE)).toBe(true)
    expect(allowListed(['  bcdp_click  '], 'bcdp_click', BROWSER_SURFACE)).toBe(true)
    expect(allowListed(['clicker'], 'bcdp_click', BROWSER_SURFACE)).toBe(false)
    expect(allowListed([], 'bcdp_click', BROWSER_SURFACE)).toBe(false)
    expect(allowListed(undefined, 'bcdp_click', BROWSER_SURFACE)).toBe(false)
    expect(allowListed([1 as unknown as string, ''], 'bcdp_click', BROWSER_SURFACE)).toBe(false)
  })
})

describe('entryGate stays host-free', () => {
  it('does not import cordis (typecheck must succeed without the peer)', async () => {
    const src = await readFile(new URL('../src/entryGate.ts', import.meta.url), 'utf8')
    expect(src.includes('cordis')).toBe(false)
  })

  it('the predicate is synchronous-free of side effects on the agent', () => {
    const st = createEntryState()
    const agent: AgentLike = agentAt('session-a', 0)
    const before = JSON.stringify(agent)
    allowed(agent, ACT_TOOL, BROWSER_SURFACE, false, st, policy())
    expect(JSON.stringify(agent)).toBe(before)
  })
})
