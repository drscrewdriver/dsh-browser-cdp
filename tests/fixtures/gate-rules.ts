/**
 * tests/fixtures/gate-rules.ts — 规则表的数据化副本。
 *
 * 目的：`allowed()` 的六条规则只在一处（`src/entryGate.ts` 注释 + 本文件）声明，
 * 单测按数据跑。将来平移 `dsh-mcp-registry` 时**复制本文件**并靠
 * `GATE_RULES_VERSION` 比对漂移——共享依赖会把两个包的版本门禁绑在一起，本计划
 * 明确不做（see findings.md S3）。
 *
 * 改规则必须同时改这里与 `src/entryGate.ts`，否则单测红。
 */
import { BROWSER_SURFACE, GATE_RULES_VERSION, type AgentLike } from '../../src/entryGate.ts'

/** 本 fixture 对应的规则表版本（与 src 的常量必须相等）。 */
export const FIXTURE_RULES_VERSION = GATE_RULES_VERSION

export const CORE_TOOL = 'bcdp_help'
export const ACT_TOOL = 'bcdp_click'

/** 一个 agent 桩：`depth` 决定 session.header.delegationDepth。 */
export const agentAt = (id: string, depth: number): AgentLike => ({
  id,
  session: { id, header: depth > 0 ? { delegationDepth: depth } : {} },
})

export interface GateCase {
  /** 用例名（规则表行号 + 断言点）。 */
  name: string
  agent?: AgentLike
  toolName: string
  surface: string
  core: boolean
  /** 预先写入 EntryState 的解锁：[sessionKey, surface]。 */
  grants?: Array<[string, string]>
  eager?: boolean
  /** deprecated 逃生阀：进程级共享槽已点亮（`sessionScopedPulse: false`）。 */
  shared?: boolean
  subagentAllow?: readonly string[]
  expected: boolean
}

const A = agentAt('session-a', 0)
const CHILD = agentAt('session-child', 1)

export const GATE_CASES: readonly GateCase[] = [
  // ① 无 agent → true（全局视图 / doctor / 非会话装配）
  {
    name: 'rule1: no agent → visible (fail-open)',
    agent: undefined,
    toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    expected: true,
  },
  // ② depth > 0 且白名单未命中 → false；含 core（bcdp_help 也被封印）
  {
    name: 'rule2a: child + no allow + act → hidden',
    agent: CHILD, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    expected: false,
  },
  {
    name: 'rule2b: child + no allow + core(bcdp_help) → hidden',
    agent: CHILD, toolName: CORE_TOOL, surface: BROWSER_SURFACE, core: true,
    expected: false,
  },
  // ③ 白名单命中：name / bare / surface 三种写法都算
  {
    name: 'rule3a: child + allow(tool name) → visible',
    agent: CHILD, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    subagentAllow: [ACT_TOOL], expected: true,
  },
  {
    name: 'rule3b: child + allow(bare name) → visible',
    agent: CHILD, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    subagentAllow: ['click'], expected: true,
  },
  {
    name: 'rule3c: child + allow(surface) → visible',
    agent: CHILD, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    subagentAllow: [BROWSER_SURFACE], expected: true,
  },
  // ④ depth = 0 且 core → true（无论有无 grant / eager）
  {
    name: 'rule4: root + core → visible',
    agent: A, toolName: CORE_TOOL, surface: BROWSER_SURFACE, core: true,
    expected: true,
  },
  // ⑤ depth = 0 且非 core：eager 或 grant 命中才可见
  {
    name: 'rule5a: root + no grant + lazy → hidden',
    agent: A, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    expected: false,
  },
  {
    name: 'rule5b: root + grant(this session) → visible',
    agent: A, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    grants: [['session-a', BROWSER_SURFACE]], expected: true,
  },
  {
    name: 'rule5c: root + grant(other session) → hidden (R3)',
    agent: A, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    grants: [['session-b', BROWSER_SURFACE]], expected: false,
  },
  {
    name: 'rule5d: root + eager → visible without grant',
    agent: A, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    eager: true, expected: true,
  },
  // ⑤e deprecated 逃生阀：sessionScopedPulse=false 时根会话走进程级共享槽
  {
    name: 'rule5e: root + shared slot armed → visible without a per-session grant',
    agent: A, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    shared: true, expected: true,
  },
  {
    name: 'rule5f: shared() absent → per-session grant stays mandatory (no silent global unlock)',
    agent: A, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    grants: [['session-b', BROWSER_SURFACE]], expected: false,
  },
  // ⑥ header 缺失 / 负深度 → 视作深度 0（根会话）
  {
    name: 'rule6a: missing header → depth 0 → core visible',
    agent: { id: 'no-header' }, toolName: CORE_TOOL, surface: BROWSER_SURFACE, core: true,
    expected: true,
  },
  {
    name: 'rule6b: negative depth → depth 0, non-core hidden without grant',
    agent: { id: 'neg', session: { id: 'neg', header: { delegationDepth: -2 } } },
    toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    expected: false,
  },
  // ⑦ 谓词抛错 → true（fail-open）：用会抛的 policy 表达
  {
    name: 'rule7: throwing policy → visible (fail-open)',
    agent: A, toolName: ACT_TOOL, surface: BROWSER_SURFACE, core: false,
    expected: true,
    // 由测试用 throwingPolicy 覆盖 expected；保留在这里让规则集完整
  },
]
