/**
 * src/toolSink.ts — 工具注册面的**三路分派**（把「可见性怎么收窄」从注册调用里抽出来）。
 *
 * 宿主在 0.2.3-alpha.3 换掉了注册面（2026-12-13 七 tag 复核）：
 *
 *   A: register(def,{when})         >= 0.2.2-alpha.2   宿主逐 agent/逐 step 求值 -> mode=when
 *   B: include(registry)            >= 0.2.3-alpha.3   AgentToolRegistry.set + include -> mode=registry
 *   C: 都没有                        <  0.2.2-alpha.2   无收窄手段（实例级全量） -> mode=legacy
 *
 * 为什么不是「有 include 就用 include」：A 比 B 更细（逐 step 而非逐 agent），过渡型宿主上
 * 两者可能同时成立，此时 A 优先。为什么不是「没有 when 就叫 legacy」：0.2.3-alpha.3+ 上
 * `when` 不存在是**正常的**，把它当成降级会让 37 个工具在每个 agent 上都常驻——正是这次要修的回归。
 *
 * 失败方向：B 的 pipeline 解析不到 -> 退回 C 并 warn 一次（绝不静默）；
 * set() 抛错（cannot add unregistered）-> 该 agent 记为全量可见（fail-open）并 warn 一次，
 * 绝不把异常抛回宿主、打断装配。
 */
import { createRequire } from 'node:module'

/** 宿主 ctx.tools 的最小结构面（结构型：不 import cordis / dsh-tools 值）。 */
export interface SinkTools {
  /** 注册一个定义。0.2.3-alpha.3+ 只接受一个参数；A 路径才接受 options。 */
  register(tool: unknown, options?: unknown): () => void
  /** 把一个注册表并入本作用域（0.2.3-alpha.3+）。 */
  include?(registry: unknown): () => void
  /** when 的同批判据之一（可缺省）。 */
  resolve?: unknown
}

/** AgentToolRegistry 的最小结构面。 */
export interface ScopedRegistry {
  register(tool: unknown): () => void
  get(name: string, scope?: unknown): unknown
  getAll(scope?: unknown): readonly { name?: string }[]
  set(agent: unknown, names: readonly string[]): void
}

/** 测试可注入的注册表加载器；默认走 {@link loadPipelineRegistry}。 */
export type RegistryLoader = (ctx: SinkCtx) => ScopedRegistry | undefined

/** sink 需要的宿主上下文（结构型）。 */
export interface SinkCtx {
  tools: SinkTools
  logger?: { warn?(message: unknown, ...args: unknown[]): void }
  on?(event: string, listener: (payload: unknown) => void): (() => void) | undefined
  effect?(dispose: () => unknown): unknown
}

/** bcdp_status / doctor 用的模式串。 */
export type ToolSinkMode = 'when' | 'registry' | 'legacy'

export interface ToolSink {
  readonly mode: ToolSinkMode
  /** 注册一个工具定义；A 路径带 when，B/C 路径忽略它（收窄由 sync 负责）。 */
  register(tool: unknown, when?: unknown): () => void
  /** B 路径：把内部注册表接进宿主作用域，并挂上 agent/created。其它路径是空操作。 */
  bind(): void
  /** B 路径：设置某个 agent 此刻能看见的工具名。其它路径是空操作。 */
  sync(agent: unknown, names: readonly string[]): void
}
/**
 * 选一条路径并造出 sink。
 * @param ctx - 宿主上下文（至少 ctx.tools）。
 * @param hostWhen - hostSupportsWhen(ctx.tools) 的结果（A 路径判据）。
 * @param namesFor - 调用方注入的「某深度下该 agent 能看见的名字」（toolSink 不反向依赖 index.ts）。
 * @returns 三路 sink；mode 供 doctor 与状态行使用。
 */
export function createToolSink(
  ctx: SinkCtx,
  hostWhen: boolean,
  namesFor: (depth: number) => readonly string[],
  loadRegistry: RegistryLoader = loadPipelineRegistry,
): ToolSink {
  const tools = ctx.tools
  if (hostWhen) {
    return {
      mode: 'when',
      register: (tool, when) => callRegister(tools, tool, when ? { when } : undefined),
      bind: () => undefined,
      sync: () => undefined,
    }
  }
  // B 路径的两条判据缺一不可：宿主**真的**有 include（否则注册表进不了作用域，
  // 工具会静默消失），且 /pipeline 可解析。少了前一条就是「装上了但一个工具都没有」。
  const registry = typeof tools.include === 'function' ? loadRegistry(ctx) : undefined
  if (registry === undefined) {
    return {
      mode: 'legacy',
      register: tool => callRegister(tools, tool, undefined),
      bind: () => undefined,
      sync: () => undefined,
    }
  }
  /** 已被注册表拒绝的 agent：保持全量可见（fail-open），不再重复 warn。 */
  const full = new WeakSet<object>()
  const setOne = (agent: unknown, names: readonly string[]): void => {
    // 注册表用 WeakMap 以 agent 为键，非对象无从下手：直接跳过，绝不在事件里抛。
    if (agent === null || typeof agent !== 'object') return
    if (full.has(agent)) return
    try {
      registry.set(agent, names)
    } catch (error) {
      full.add(agent)
      ctx.logger?.warn?.(
        `dsh-browser-cdp: tool registry refused the tool set for one agent (${(error as Error).message}); ` +
          'that agent keeps every bcdp_* tool visible (fail-open).',
      )
    }
  }
  return {
    mode: 'registry',
    // 只进内部注册表：定义一旦直接交给宿主，每个 agent 都会继承它，set() 也就收不回来了。
    register: tool => registry.register(tool),
    bind: () => {
      const include = tools.include
      if (typeof include === 'function') {
        // 成员调用：宿主 close over `this`（见 types.ts 里 register 的同一条注释）。
        const dispose = (tools.include as (r: unknown) => () => void).call(tools, registry)
        ctx.effect?.(() => dispose)
      }
      const on = ctx.on
      if (typeof on === 'function') {
        const handler = (payload: { agent?: unknown }): void => {
          const agent = payload?.agent
          if (agent !== undefined) setOne(agent, namesFor(0))
        }
        const off = on.call(ctx, 'agent/created', handler as (p: unknown) => void)
        if (typeof off === 'function') ctx.effect?.(() => off)
      }
    },
    sync: (agent, names) => setOne(agent, names),
  }
}

/** 宿主 agents 服务里插件用到的只读面（DSH 0.4 起经 ctx.get('agents') 读取）。 */
export interface LiveAgents {
  get?(id: string): unknown
  list?(): readonly unknown[]
}

/**
 * 取宿主 `agents` 服务（可能不存在，也可能**读一下就抛**）。
 *
 * cordis 对未 `inject` 的服务做属性访问会直接抛（`cannot get property "agents"
 * without inject`），`?.` 拦不住「读取本身抛错」。0.3.0-alpha.1 的 headless 实测
 * 就是这样把 `bcdp_help` 整只工具打挂的（会话 JSONL：`tool/result` 原文如此）。
 * 0.4 起 `ctx.get('agents')` 是可选服务的无注入读取入口（0.4.0-alpha.1 ~ rc.2 的
 * AgentRegistry 都提供 get()/list()）；先走它，再兼容旧宿主上的属性读取。
 *
 * @param ctx - 任意宿主上下文（结构型）。
 * @returns 服务对象，或 `undefined`（当作「这台宿主没有该服务」）。
 */
export function safeAgents(ctx: unknown): LiveAgents | undefined {
  const get = (ctx as { get?: unknown } | undefined)?.get
  if (typeof get === 'function') {
    try {
      const service = (get as (name: string) => unknown).call(ctx, 'agents')
      if (service !== undefined && service !== null) return service as LiveAgents
    } catch {
      // fall through to the property lookup for older Cordis hosts
    }
  }
  try {
    return (ctx as { agents?: LiveAgents } | undefined)?.agents
  } catch {
    return undefined
  }
}

/**
 * Registry-mode hosts only announce `agent/created` for Agents created after the
 * provider subscribed. Publish the entry face to Agents that were already live
 * when this plugin was installed or hot-reloaded (e.g. re-applying an existing
 * session). The caller runs this after all entry tools are registered so
 * `set()` accepts the names.
 */
export function syncExistingAgents(
  sink: ToolSink,
  ctx: unknown,
  names: readonly string[],
): void {
  if (sink.mode !== 'registry') return
  let agents: readonly unknown[]
  try {
    const listed = safeAgents(ctx)?.list?.()
    if (!Array.isArray(listed)) return
    agents = listed
  } catch {
    return
  }
  for (const agent of agents) sink.sync(agent, names)
}

/**
 * Pick the Agent a pulse should rewrite the visible set for.
 *
 * The calling tool already carries its own Agent (`ToolRunContext.agent`), and
 * that is the only reliable source: `ctx.agents` cannot be read unless the
 * plugin injects the service, and cordis throws on the read when it does not —
 * `safeAgents` swallows that, so a lookup-only pulse silently never synced and
 * every registry-mode host (0.2.3-alpha.3+, including 0.3.0-rc.1) stayed on the
 * creation-time face. Fall back to the service for calls that carry no Agent.
 * @param callingAgent - `exec.agent` of the tool call that pulsed, if any.
 * @param sessionId - session id of that call, used for the fallback lookup.
 * @param service - `ctx.agents` if it was readable, else undefined.
 * @returns the Agent to narrow, or undefined when neither source has it.
 */
export function pulseAgent(
  callingAgent: unknown,
  sessionId: string | undefined,
  service: { get?(id: string): unknown } | undefined,
): unknown {
  if (callingAgent !== undefined) return callingAgent
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  return service?.get?.(sessionId)
}

/** Member call, never a detached reference: the host closes over `this`. */
function callRegister(tools: SinkTools, tool: unknown, options: unknown): () => void {
  return (tools.register as (t: unknown, o?: unknown) => () => void).call(tools, tool, options)
}

const PIPELINE_SPECIFIER = '@deepseek-ai/dsh-tools/pipeline'


/**
 * 惰性解析 @deepseek-ai/dsh-tools/pipeline 的 AgentToolRegistry（默认加载器）。
 *
 * 解析不到时**不退回实例级**：0.3.0-alpha.1 的 `include()` 只要求
 * `Pick<ToolRegistry, 'get' | 'getAll'>`，所以本文件自带一个同形注册表即可，
 * 逐 agent 收窄照样成立。实测（farm 0.3.0-alpha.1 格）：从插件目录
 * `createRequire(import.meta.url)('@deepseek-ai/dsh-tools/pipeline')` 会解析到上层
 * node_modules 的旧副本（0.2.x，无 AgentToolRegistry、`register.length === 1` 但无
 * include），若把它当成「宿主不支持」就会把 38 个工具放回每个 agent——本函数存在的
 * 理由就是不让一次脆弱的模块解析决定门控成败。
 */
function loadPipelineRegistry(_ctx: SinkCtx): ScopedRegistry | undefined {
  try {
    const Ctor = resolveAgentToolRegistry()
    if (typeof Ctor === 'function') {
      const reg = new Ctor()
      if (typeof (reg as { set?: unknown }).set === 'function') return reg
    }
  } catch {
    // 解析失败不是错误路径，只是换成自带实现；不 warn（用户无法据此做任何事）。
  }
  return createLocalRegistry()
}

/** 取 AgentToolRegistry 构造器：先按 import.meta.url，再按宿主包根。 */
function resolveAgentToolRegistry(): (new () => ScopedRegistry) | undefined {
  const attempts: (() => unknown)[] = [
    () => createRequire(import.meta.url)(PIPELINE_SPECIFIER),
    () => createRequire(createRequire(import.meta.url).resolve('@deepseek-ai/dsh-tools/package.json'))(PIPELINE_SPECIFIER),
  ]
  for (const attempt of attempts) {
    try {
      const mod = attempt() as { AgentToolRegistry?: new () => ScopedRegistry } | undefined
      const Ctor = mod?.AgentToolRegistry
      if (typeof Ctor === 'function') return Ctor
    } catch {
      // try the next resolution route
    }
  }
  return undefined
}

/**
 * 自带的最小注册表：语义对齐宿主的 `AgentToolRegistry`——
 * `set(agent, names)` 只接受**已登记**的名字（否则抛错，与宿主同文案），
 * `get/getAll` 按 agent 收窄，无 scope 时给出全部（供 include 的静态名单与目录使用）。
 *
 * @returns 可以直接交给 `ctx.tools.include()` 的注册表。
 */
export function createLocalRegistry(): ScopedRegistry {
  const entries: unknown[] = []
  const byName = new Map<string, unknown>()
  const added = new WeakMap<object, ReadonlySet<string>>()
  const nameOf = (tool: unknown): string => String((tool as { name?: unknown })?.name ?? '')
  return {
    register: (tool) => {
      const name = nameOf(tool)
      if (name === '' || byName.has(name)) throw new Error(`tool "${name}" is already registered`)
      entries.push(tool)
      byName.set(name, tool)
      return () => {
        const idx = entries.indexOf(tool)
        if (idx >= 0) entries.splice(idx, 1)
        byName.delete(name)
      }
    },
    get: (name, scope) => {
      if (scope !== undefined && scope !== null
        && (typeof scope === 'object' || typeof scope === 'function')
        && added.get(scope)?.has(name) !== true) return undefined
      return byName.get(name)
    },
    getAll: (scope) => {
      const all = entries as readonly { name?: string }[]
      if (scope === undefined || scope === null) return all
      const names = (typeof scope === 'object' || typeof scope === 'function') ? added.get(scope) : undefined
      return names === undefined ? [] : all.filter(tool => names.has(String(tool.name)))
    },
    set: (agent, names) => {
      if (agent === null || (typeof agent !== 'object' && typeof agent !== 'function')) {
        throw new Error('cannot add tools to a non-object agent')
      }
      const unknown = names.filter(name => !byName.has(name))
      if (unknown.length > 0) {
        throw new Error(`cannot add unregistered tool${unknown.length > 1 ? 's' : ''} ${unknown.map(n => `"${n}"`).join(', ')} to an Agent`)
      }
      added.set(agent, new Set(names))
    },
  }
}
