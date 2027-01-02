import { describe, it, expect } from "vitest";
import {
  ALLOW_ENTRY,
  createGateState,
  gateAllows,
  hostScopedRegistries,
  hostSupportsWhen,
  namesAtDepth,
  pulseSession,
  type GatePolicy,
} from "../src/toolGate.ts";
import { createLocalRegistry, createToolSink, pulseAgent, safeAgents, syncExistingAgents, type ScopedRegistry, type SinkCtx, type ToolSink } from "../src/toolSink.ts";

/**
 * 注册面三路分派（src/toolSink.ts）。
 *
 * 这一组用例盯的是「宿主换了注册面之后，逐 agent 收窄还在不在」：
 *   A  register(def,{when})  -> when 进第二参
 *   B  include(registry)      -> AgentToolRegistry.set(agent, names)
 *   C  两者都无               -> 实例级，mode=legacy
 * 回退即红的关键点：把 B 分支改成 C（return legacy），本文件的 #3/#5/#6/#8/#9 必须红。
 */

const NAMES = ["bcdp_help", "bcdp_status", "bcdp_click", "bcdp_screenshot"];

const P = (over: Partial<GatePolicy> = {}): GatePolicy => ({
  injection: "lazy",
  subagentAllow: [],
  tierOpen: () => true,
  kindSupports: () => true,
  judgeConfigured: true,
  ...over,
});

/** 一个可注入的假 ctx：注册面 / 事件 / logger / effect 都留痕。 */
function fakeCtx(tools: Record<string, unknown>) {
  const registered: unknown[] = []
  const registeredOptions: unknown[] = []
  const includeCalls: unknown[] = []
  const warns: string[] = []
  const listeners = new Map<string, ((payload: unknown) => void)[]>()
  const ctx = {
    tools: {
      register: (tool: unknown, options?: unknown) => {
        registered.push(tool)
        registeredOptions.push(options)
        return () => undefined
      },
      resolve: undefined,
      include: undefined,
      ...tools,
    } as SinkCtx["tools"],
    logger: { warn: (m: unknown) => { warns.push(String(m)) } },
    on: (event: string, listener: (payload: unknown) => void) => {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => undefined
    },
    effect: () => undefined,
  }
  const emit = (event: string, payload: unknown) => {
    for (const fn of listeners.get(event) ?? []) fn(payload)
  }
  const setInclude = (dispose: () => void) => {
    ;(ctx.tools as { include?: unknown }).include = (registry: unknown) => {
      includeCalls.push(registry)
      return dispose
    }
    includeCalls.length = 0
  }
  return { ctx, registered, registeredOptions, includeCalls, warns, emit, setInclude }
}

/** 假 AgentToolRegistry：记下每次 set，且可被指定为抛错。 */
function fakeRegistry(opts: { throwOnSet?: string } = {}) {
  const sets: { agent: unknown; names: readonly string[] }[] = []
  const registry: ScopedRegistry = {
    register: () => () => undefined,
    get: () => undefined,
    getAll: () => [],
    set: (agent, names) => {
      if (opts.throwOnSet !== undefined) throw new Error(opts.throwOnSet)
      sets.push({ agent, names })
    },
  }
  return { registry, sets }
}

describe("hostScopedRegistries", () => {
  it("只认 ctx.tools.include 是否是函数（0.2.3-alpha.3+ 的面）", () => {
    expect(hostScopedRegistries({ register: () => () => {}, include: () => () => {} })).toBe(true);
    expect(hostSupportsWhen({ register: () => () => {}, include: () => () => {} })).toBe(false);
    expect(hostScopedRegistries({ register: () => () => {} })).toBe(false);
    expect(hostScopedRegistries(undefined)).toBe(false);
    expect(hostScopedRegistries({})).toBe(false);
  });
});

describe("createToolSink — 三路分派", () => {
  it("#1 C 路径：只有 register → mode=legacy，register 只收到 def", () => {
    const h = fakeCtx({});
    const sink = createToolSink(h.ctx, false, () => NAMES, (c) => {
      c.logger?.warn?.("pipeline missing")
      return undefined
    });
    expect(sink.mode).toBe("legacy");
    const def = { name: "bcdp_help" };
    sink.register(def, () => true);
    expect(h.registered).toEqual([def]);
    expect(h.registeredOptions).toEqual([undefined]);
    sink.bind();
    sink.sync({}, NAMES);
    expect(h.includeCalls).toHaveLength(0);
  });

  it("#2 A 路径：register(def,opts) + resolve → mode=when，when 进第二参", () => {
    const h = fakeCtx({ resolve: () => ({}) });
    const sink = createToolSink(h.ctx, true, () => NAMES, () => undefined);
    expect(sink.mode).toBe("when");
    const when = () => true;
    sink.register({ name: "bcdp_click" }, when);
    expect(h.registeredOptions).toEqual([{ when }]);
  });

  it("#3 B 路径：include + 可解析 pipeline → mode=registry，include 被调用一次", () => {
    const h = fakeCtx({});
    const { registry, sets } = fakeRegistry();
    h.setInclude(() => () => undefined);
    const sink = createToolSink(h.ctx, false, () => NAMES, () => registry);
    expect(sink.mode).toBe("registry");
    // 定义只进内部注册表，绝不直接交给宿主。
    sink.register({ name: "bcdp_help" }, () => true);
    expect(h.registered).toHaveLength(0);
    sink.bind();
    expect(h.includeCalls).toHaveLength(1);
    expect(h.includeCalls[0]).toBe(registry);
    expect(sets).toHaveLength(0);
  });

  it("#4 B 注册表自带实现也能收窄（pipeline 解析失败不再退成 legacy）", () => {
    const h = fakeCtx({});
    h.setInclude(() => () => undefined);
    const local = createLocalRegistry();
    const sink = createToolSink(h.ctx, false, (d) => namesAtDepth(NAMES, d, P()), () => local);
    expect(sink.mode).toBe("registry");
    sink.register({ name: "bcdp_help" }, () => true);
    sink.register({ name: "bcdp_click" }, () => true);
    sink.bind();
    const agent = { id: "agent-A" };
    sink.sync(agent, [ALLOW_ENTRY]);
    expect(local.getAll(agent).map((t) => t.name)).toEqual([ALLOW_ENTRY]);
    sink.sync(agent, [ALLOW_ENTRY, "bcdp_click"]);
    expect(local.getAll(agent)).toHaveLength(2);
    // 无 scope 的中立视图仍列出全部登记项（include 的静态名单要用）。
    expect(local.getAll()).toHaveLength(2);
  });

  it("#4b 自带注册表的 set() 与宿主同语义：未登记名抛错", () => {
    const local = createLocalRegistry();
    local.register({ name: "bcdp_help" });
    expect(() => local.set({ id: "a" }, ["bcdp_nope"])).toThrow(/cannot add unregistered tool/);
    expect(() => local.set(null as unknown, [])).toThrow(/non-object agent/);
    expect(local.get("bcdp_help")).toBeDefined();
    expect(local.get("bcdp_help", { id: "a" })).toBeUndefined();
  });

  it("#5 B：depth 0 只给入口面，解锁后更多", () => {
    const h = fakeCtx({});
    const { registry, sets } = fakeRegistry();
    h.setInclude(() => () => undefined);
    const policy = P({ injection: "lazy" });
    const sink = createToolSink(h.ctx, false, (d) => namesAtDepth(NAMES, d, policy), () => registry);
    sink.bind();
    const agent = { id: "agent-A", session: { id: "A" } };
    const st = createGateState();
    sink.sync(agent, namesAtDepth(NAMES, 0, policy));
    expect(sets.at(-1)?.names).toEqual([ALLOW_ENTRY]);
    pulseSession(st, "A");
    sink.sync(agent, namesAtDepth(NAMES, 1, policy));
    const unlocked = sets.at(-1)!.names;
    expect(unlocked.length).toBeGreaterThan(1);
    expect(unlocked).toContain(ALLOW_ENTRY);
    // 同一 agent 的第二次 set 必须真的换名单（不是被 fail-open 短路掉）。
    expect(sets).toHaveLength(2);
  });

  it("#6 B：bcdp_help 在任何深度都在，且永不空集", () => {
    const policy = P({ injection: "lazy" });
    for (const depth of [0, 1, 2, 3, 9]) {
      const names = namesAtDepth(NAMES, depth, policy);
      expect(names).toContain(ALLOW_ENTRY);
      expect(names.length).toBeGreaterThan(0);
    }
    // 空候选表也不能返回空集。
    expect(namesAtDepth([], 0, policy)).toEqual([ALLOW_ENTRY]);
  });

  it("#7 B：set 抛 cannot add unregistered → warn 且不抛", () => {
    const h = fakeCtx({});
    const { registry } = fakeRegistry({ throwOnSet: 'cannot add unregistered tool "bcdp_x" to an Agent' });
    h.setInclude(() => () => undefined);
    const sink = createToolSink(h.ctx, false, () => NAMES, () => registry);
    sink.bind();
    const agent = { id: "agent-A" };
    expect(() => sink.sync(agent, NAMES)).not.toThrow();
    expect(h.warns.some((w) => w.includes("refused the tool set"))).toBe(true);
    // fail-open：该 agent 之后再 sync 也不重复 warn。
    sink.sync(agent, NAMES);
    expect(h.warns.filter((w) => w.includes("refused the tool set"))).toHaveLength(1);
  });

  it("#8 B：agent/created → set(agent, namesFor(0))", () => {
    const h = fakeCtx({});
    const { registry, sets } = fakeRegistry();
    h.setInclude(() => () => undefined);
    const policy = P({ injection: "lazy" });
    const sink = createToolSink(h.ctx, false, (d) => namesAtDepth(NAMES, d, policy), () => registry);
    sink.bind();
    const agent = { id: "agent-new" };
    h.emit("agent/created", { agent });
    expect(sets).toHaveLength(1);
    expect(sets[0]!.agent).toBe(agent);
    expect(sets[0]!.names).toEqual(namesAtDepth(NAMES, 0, policy));
  });

  it("#9 B：reap 后（depth 归零）再 set → 面收窄回入口", () => {
    const h = fakeCtx({});
    const { registry, sets } = fakeRegistry();
    h.setInclude(() => () => undefined);
    const policy = P({ injection: "lazy" });
    const sink = createToolSink(h.ctx, false, (d) => namesAtDepth(NAMES, d, policy), () => registry);
    sink.bind();
    const agent = { id: "agent-A", session: { id: "A" } };
    sink.sync(agent, namesAtDepth(NAMES, 2, policy));
    const wide = sets.at(-1)!.names.length;
    // 回收 = 深度回到 0（pruneSessions 删掉该会话）。
    sink.sync(agent, namesAtDepth(NAMES, 0, policy));
    const narrow = sets.at(-1)!.names;
    expect(narrow).toEqual([ALLOW_ENTRY]);
    expect(narrow.length).toBeLessThan(wide);
  });
});

describe("namesAtDepth 与 gateAllows 同源", () => {
  it("depth 0 收窄到入口，depth 全开时给出全部", () => {
    const st = createGateState();
    const agent = { id: "agent-A", session: { id: "A" } };
    const p = P({ injection: "lazy" });
    expect(namesAtDepth(NAMES, 0, p)).toEqual([ALLOW_ENTRY]);
    // 入口工具是无条件常驻项（gateAllows 规则③），其余在 depth 0 全部不可见。
    for (const name of NAMES) {
      expect(gateAllows(agent, name, st, p)).toBe(name === ALLOW_ENTRY);
    }
    for (let i = 0; i < 3; i += 1) pulseSession(st, "A");
    const open = namesAtDepth(NAMES, 3, p);
    expect(open).toEqual(NAMES);
  });

  it("always 注入模式不看深度", () => {
    expect(namesAtDepth(NAMES, 0, P({ injection: "always" }))).toEqual(NAMES);
  });
});
describe("safeAgents — 未 inject 的服务读一下就抛", () => {
  it("属性访问抛错时不冒泡，按「没有该服务」处理", () => {
    // 复现 0.3.0-alpha.1 的真实行为：cordis 对未 inject 的服务在 get 上直接抛
    // （cannot get property "agents" without inject），?. 拦不住。
    const throwing = Object.defineProperty({}, "agents", {
      get() {
        throw new Error('cannot get property "agents" without inject');
      },
    });
    expect(() => safeAgents(throwing)).not.toThrow();
    expect(safeAgents(throwing)).toBeUndefined();
  });

  it("正常宿主照常取到服务；缺字段为 undefined", () => {
    const svc = { get: () => ({ id: "agent-A" }) };
    expect(safeAgents({ agents: svc })).toBe(svc);
    expect(safeAgents({})).toBeUndefined();
    expect(safeAgents(undefined)).toBeUndefined();
  });

  it("DSH 0.4：未 inject 时通过 ctx.get('agents') 读取可选服务", () => {
    const svc = { list: () => [{ id: "agent-A" }] };
    const ctx = {
      get(name: string) {
        expect(name).toBe("agents");
        return svc;
      },
      get agents(): never {
        throw new Error('cannot get property "agents" without inject');
      },
    };
    expect(safeAgents(ctx)).toBe(svc);
  });

  it("ctx.get 抛错或返回空值时回退旧宿主的属性读取", () => {
    const svc = { get: () => ({ id: "agent-A" }) };
    const legacy = { get: () => undefined, agents: svc };
    expect(safeAgents(legacy)).toBe(svc);
    const throwingGet = {
      get() {
        throw new Error("not ready");
      },
      agents: svc,
    };
    expect(safeAgents(throwingGet)).toBe(svc);
  });
});

describe("syncExistingAgents — 安装/热重载时已存活的 Agent 也要拿到入口面", () => {
  it("把入口面同步给 agents.list() 里的每个已存活 Agent", () => {
    const h = fakeCtx({});
    const { registry, sets } = fakeRegistry();
    h.setInclude(() => () => undefined);
    const policy = P({ injection: "lazy" });
    const sink = createToolSink(h.ctx, false, (d) => namesAtDepth(NAMES, d, policy), () => registry);
    sink.bind();
    const a = { id: "agent-existing-a" };
    const b = { id: "agent-existing-b" };
    syncExistingAgents(sink, { get: (name: string) => (name === "agents" ? { list: () => [a, b] } : undefined) }, namesAtDepth(NAMES, 0, policy));
    expect(sets.map((entry) => entry.agent)).toEqual([a, b]);
    expect(sets[0]!.names).toEqual([ALLOW_ENTRY]);
    expect(sets[1]!.names).toEqual([ALLOW_ENTRY]);
  });

  it("agents 服务缺席、list 抛错或返回非数组时安静跳过", () => {
    const h = fakeCtx({});
    const { registry, sets } = fakeRegistry();
    h.setInclude(() => () => undefined);
    const sink = createToolSink(h.ctx, false, () => NAMES, () => registry);
    sink.bind();
    const names = [ALLOW_ENTRY];
    expect(() => syncExistingAgents(sink, {}, names)).not.toThrow();
    expect(() => syncExistingAgents(sink, { get: () => ({ list: () => { throw new Error("boom"); } }) }, names)).not.toThrow();
    expect(() => syncExistingAgents(sink, { get: () => ({ list: () => ({ not: "an array" }) }) }, names)).not.toThrow();
    expect(sets).toHaveLength(0);
  });

  it("只在 registry 路径生效；其它路径不调用 sync", () => {
    const synced: unknown[] = [];
    const fakeSink = (mode: ToolSink["mode"]): ToolSink => ({
      mode,
      register: () => () => undefined,
      bind: () => undefined,
      sync: (agent) => { synced.push(agent); },
    });
    const live = { get: () => ({ list: () => [{ id: "agent-A" }] }) };
    syncExistingAgents(fakeSink("when"), live, [ALLOW_ENTRY]);
    syncExistingAgents(fakeSink("legacy"), live, [ALLOW_ENTRY]);
    expect(synced).toHaveLength(0);
  });
});

describe("pulseAgent — 0.3 上 agents 服务不可读时仍能收窄调用方", () => {
  it("自带 agent 优先：服务缺失/读就抛也能定位", () => {
    const agent = { id: "agent-A" };
    const throwing = {
      get agents(): never {
        throw new Error('cannot get property "agents" without inject');
      },
    };
    // safeAgents 吞掉读取异常 → undefined，pulseAgent 只能靠调用方自带的 agent。
    expect(safeAgents(throwing)).toBeUndefined();
    expect(pulseAgent(agent, "sid-1", safeAgents(throwing))).toBe(agent);
    // 服务就算在，也以调用方自带的 agent 为准（同一个对象才写进 WeakMap）。
    expect(pulseAgent(agent, "sid-1", { get: () => ({ id: "other" }) })).toBe(agent);
  });

  it("没有自带 agent 时回退服务查询；没有 sessionId 就不猜", () => {
    const agent = { id: "agent-B" };
    expect(pulseAgent(undefined, "sid-2", { get: (id: string) => (id === "sid-2" ? agent : undefined) })).toBe(agent);
    expect(pulseAgent(undefined, "", { get: () => agent })).toBeUndefined();
    expect(pulseAgent(undefined, undefined, { get: () => agent })).toBeUndefined();
    expect(pulseAgent(undefined, "sid-2", undefined)).toBeUndefined();
  });

  it("同步用的就是 pulse 拿到的那个 agent 对象", () => {
    const agent = { id: "agent-C" };
    const h = fakeCtx({});
    const { registry, sets } = fakeRegistry();
    h.setInclude(() => () => undefined);
    const policy = P({ injection: "lazy" });
    const sink = createToolSink(h.ctx, false, (d) => namesAtDepth(NAMES, d, policy), () => registry);
    sink.bind();
    h.emit("agent/created", { agent });
    expect(sets.at(-1)!.agent).toBe(agent);
    expect(sets.at(-1)!.names).toEqual(namesAtDepth(NAMES, 0, policy));
    // pulse 自带 agent（agents 服务读一下就抛）→ 直接用同一对象写下一批次
    const throwing = {
      get agents(): never {
        throw new Error('cannot get property "agents" without inject');
      },
    };
    const target = pulseAgent(agent, "sid-3", safeAgents(throwing));
    sink.sync(target, namesAtDepth(NAMES, 1, policy));
    expect(sets.at(-1)!.agent).toBe(agent);
    expect(sets.at(-1)!.names).toEqual(namesAtDepth(NAMES, 1, policy));
  });
});
