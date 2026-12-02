/**
 * src/entryGate.ts — 工具入口门控的**纯判定**（零宿主依赖：不 import 任何 DSH 包，也不碰 DI 框架）。
 *
 * 背景：`bcdp_*` 工具体量最大（37 个），此前靠「活动 → 反注册」封印来省 schema
 * 成本。反注册让 `ctx.tools.restrict()` / preset `toolFilter` 的静态名单全部失效
 * （未知名抛错），也让「同一 host 进程里会话 A 的解锁漏给会话 B」成为必然——活动
 * 状态是进程级布尔。本模块把「谁此刻看得见哪个工具面」收成一张规则表，注册面
 * 交给宿主的 `when` 谓词（`ToolRegistrationOptions.when`，false 时从声明与派发
 * 两者移除），于是注册面固定、判定按 agent/session 逐次生效。
 *
 * 规则表（唯一真值，tests/fixtures/gate-rules.ts 与 tests/entry-gate.test.ts
 * 都以它为准）：
 *
 *   无 agent（全局视图 / doctor / 非会话装配） → true        fail-open
 *   depth > 0（子代理）                        → 白名单命中 ? true : false（含 core）
 *   depth = 0（根会话）                        → core ? true
 *                                                : eager(surface)
 *                                                  || shared(surface)   // deprecated 逃生阀
 *                                                  || 本会话 grant
 *   任何异常                                    → true        fail-open
 *
 * 注意 core（`bcdp_help`）**只在 depth = 0 时**无条件可见。子代理下它与其余 36
 * 个一样封死：help 是「把 37 个工具拖回上下文」的开关，子代理持开关等于
 * deny-by-default 形同虚设。
 *
 * 纯函数的意义：判定会跑在**每步每个可见工具**上（宿主 `resolve()` 循环），必须
 * 同步、无 IO、绝不抛错——抛错在宿主侧会被包成 `ToolActivationError` 并让整个
 * step 准备失败（见 findings.md R-1）。
 */

/** 面名：本插件只有一个面（浏览器），保留字符串是为了平移 mcp-registry 时复用。 */
export const BROWSER_SURFACE = 'browser'

/**
 * 规则表版本。改动 `allowed()` 的语义必须同时改这里与
 * `tests/fixtures/gate-rules.ts` —— 平移 `dsh-mcp-registry` 时靠它对漂移。
 */
export const GATE_RULES_VERSION = 2

/**
 * 判定只需要 agent 的这两个字段（结构型：脱离 DI 框架也能 typecheck 与单测）。
 * 与 `delegationDepthOf(agent)`（宿主 `subagent/src/depth.ts`）同源：以 session
 * header 为准，resume/续跑后仍成立。
 */
export interface AgentLike {
  id?: string
  session?: {
    id?: string
    header?: { delegationDepth?: number; parentSession?: string }
  }
}

/** 配置级事实（进程级、与 agent 无关）。 */
export interface EntryPolicy {
  /** 该面是否配置级 eager（`toolInjection: 'always'` 等）：true = 不看作封印。 */
  eager(surface: string): boolean
  /** 子代理白名单：面名或工具名。默认空 = 子代理零工具。 */
  subagentAllow(): readonly string[]
  /**
   * 进程级共享槽（`sessionScopedPulse: false` 的 deprecated 逃生阀）：true 时
   * 根会话不查 per-session grant。缺席 = 永不共享（默认语义）。
   */
  shared?(surface: string): boolean
}

/**
 * 会话级解锁记忆：sessionKey → 已解锁的面。
 * 内存性是有意的（与 mcp-client on-demand「never persisted」一致）：解锁是
 * 「本进程本次会话的能力记忆」，持久化会带来跨重启的陈旧 grant。
 */
export interface EntryState {
  grants: Map<string, Set<string>>
}

/** 空状态（测试与调用方方便构造）。 */
export const createEntryState = (): EntryState => ({ grants: new Map() })

/** agent 的 session key：优先 session.id，其次 id；都缺 = 空串（全局槽）。 */
export function sessionKeyOf(agent: AgentLike | undefined): string {
  const sid = agent?.session?.id
  if (typeof sid === 'string' && sid !== '') return sid
  const id = agent?.id
  return typeof id === 'string' ? id : ''
}

/**
 * 会话深度（子代理 > 0）。缺失/非法一律 0：header 不存在时按根会话处理，与
 * 改造前「所有会话都是根」的行为一致（fail-open）。
 */
export function depthOf(agent: AgentLike | undefined): number {
  const raw = agent?.session?.header?.delegationDepth
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
}

/** 是否子代理。 */
export const isChild = (agent: AgentLike | undefined): boolean => depthOf(agent) > 0

/**
 * 白名单命中判定：工具名全名（`bcdp_click`）、裸名（`click`，前缀无关）或面名
 * （`browser`）任一命中即放行。undefined / 非字符串项被忽略，不抛错。
 */
export function allowListed(list: readonly string[] | undefined, toolName: string, surface: string): boolean {
  if (!Array.isArray(list) || list.length === 0) return false
  const bare = toolName.replace(/^(?:bcdp|ego)_/, '')
  for (const raw of list) {
    if (typeof raw !== 'string') continue
    const item = raw.trim()
    if (item === '') continue
    if (item === toolName || item === surface) return true
    if (item.replace(/^(?:bcdp|ego)_/, '') === bare) return true
  }
  return false
}

/** 给某会话解锁一个面（幂等）。 */
export function grant(state: EntryState, sessionKey: string, surface: string): void {
  if (typeof sessionKey !== 'string' || sessionKey === '') return
  let set = state.grants.get(sessionKey)
  if (!set) {
    set = new Set()
    state.grants.set(sessionKey, set)
  }
  set.add(surface)
}

/** 该会话是否已解锁该面。 */
export const hasGrant = (state: EntryState, sessionKey: string, surface: string): boolean =>
  state.grants.get(sessionKey)?.has(surface) === true

/** 收回某会话的全部 grant（idle 回收 / 会话结束时用）。 */
export function sealSession(state: EntryState, sessionKey: string): void {
  state.grants.delete(sessionKey)
}

/** 收回全部 grant（闲置回收的批量路径）。 */
export function clearGrants(state: EntryState): void {
  state.grants.clear()
}

/**
 * 唯一的可见性判定。调用方负责把分级闸（tier / batch / kind）叠在外面——本函数
 * 只回答「入口这一层」：这个 agent 有没有资格看见这个面。
 *
 * @param agent - 装配/派发时的 agent；undefined = 全局视图（fail-open）
 * @param toolName - 注册用的工具名（`bcdp_click` / `ego_click`）
 * @param surface - 面名（本插件恒 `browser`）
 * @param core - 是否常驻入口级（本插件 = `bcdp_help`）
 * @param state - 会话级解锁记忆
 * @param policy - 配置级事实
 */
export function allowed(
  agent: AgentLike | undefined,
  toolName: string,
  surface: string,
  core: boolean,
  state: EntryState,
  policy: EntryPolicy,
): boolean {
  // fail-open：判定绝不能让整轮准备失败（findings R-1）。
  try {
    if (agent == null) return true
    if (isChild(agent)) return allowListed(policy.subagentAllow(), toolName, surface)
    if (core) return true
    if (policy.eager(surface)) return true
    // deprecated 逃生阀：`sessionScopedPulse: false` 时退化为进程级共享槽，
    // 而不是让开关失效（旧 YAML 的语义是「解锁跨会话可见」）。
    if (policy.shared?.(surface) === true) return true
    return hasGrant(state, sessionKeyOf(agent), surface)
  } catch {
    return true
  }
}

/**
 * prompt 装配上下文里的深度（`AssembleContext` 没有 agent：0.2.3 线是
 * `context.session.header`，0.2.1 线 scope key 恰好是 agent，于是
 * `context.scope.session.header`）。两条路都试，读不到 = 0（fail-open）。
 * @internal exported for tests
 */
export function depthOfAssembleContext(context: unknown): number {
  try {
    const c = context as
      | { session?: AgentLike['session']; scope?: { session?: AgentLike['session'] } }
      | undefined
    const direct = c?.session?.header?.delegationDepth
    if (typeof direct === 'number') return depthOf({ session: c?.session })
    return depthOf(c?.scope as AgentLike | undefined)
  } catch {
    return 0
  }
}
