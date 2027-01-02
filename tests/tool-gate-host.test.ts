import { describe, it, expect } from "vitest";
import type { ToolHandle } from "./_mount-harness.ts";
import { apply } from "../src/index.ts";
import { TIER_MEMBERS } from "../src/toolTiers.ts";
import { agentOf, makeHarness, sees } from "./_mount-harness.ts";

const mount = (config: Record<string, unknown> = {}) => {
  const h = makeHarness();
  apply(h.ctx, config as never);
  return h;
};

const pulse = async (m: { handles: Map<string, ToolHandle> }, sessionId?: string) => {
  await m.handles.get("bcdp_help")!.execute({}, sessionId === undefined ? {} : { agent: agentOf(sessionId) });
};

describe("registration face is fixed (R3)", () => {
  it("pulses do not add or remove a single registration", async () => {
    const m = mount();
    const before = m.registerCalls();
    expect(before).toBe(39);
    await pulse(m, "A");
    await pulse(m, "A");
    await pulse(m, "A");
    await pulse(m, "B");
    expect(m.registerCalls()).toBe(before);
    expect(m.registered.length).toBe(39);
  });

  it("no tool is ever unregistered by the gate (only unmount disposes)", async () => {
    const m = mount();
    await pulse(m, "A");
    expect(m.registered.length).toBe(39);
    m.unmount();
    expect(m.registered).toEqual([]);
  });
});

describe("two agents are evaluated independently (R2)", () => {
  it("A unlocked, B untouched — and the evaluations do not bleed", async () => {
    const m = mount();
    await pulse(m, "A");
    expect(sees(m, agentOf("A"))).toContain("bcdp_click");
    expect(sees(m, agentOf("B"))).toEqual([...TIER_MEMBERS.core]);
    // 反过来求值也不改变结果（无隐藏状态）。
    expect(sees(m, agentOf("B"))).toEqual([...TIER_MEMBERS.core]);
    expect(sees(m, agentOf("A"))).toContain("bcdp_click");
  });

  it("a subagent sees nothing by default, not even the entry, and costs 0 chars", () => {
    const m = mount();
    const face = sees(m, agentOf("C", 1));
    expect(face).toEqual([]);
    const chars = face.reduce((sum, n) => {
      const t = m.handles.get(n);
      return sum + JSON.stringify({ name: t?.name, description: t?.description, parameters: t?.parameters }).length;
    }, 0);
    expect(chars).toBe(0);
  });

  it("subagentAllow opens the subtree's face without touching the root", async () => {
    const m = mount({ subagentAllow: ["browser"] });
    await pulse(m, "A");
    expect(sees(m, agentOf("C", 1)).length).toBe(34); // 39 − 5 keyless judge
    expect(sees(m, agentOf("B"))).toEqual([...TIER_MEMBERS.core]);
  });
});

describe("legacy host degrades loudly (R5)", () => {
  it("without when support every tool stays visible, with a warn", () => {
    const h = makeHarness();
    // 老宿主形态：没有 step 时激活解析器，register 只声明一个形参。
    h.ctx.tools = {
      register: (tool: ToolHandle) => {
        h.registered.push(tool.name);
        h.handles.set(tool.name, tool);
        return () => {};
      },
    };
    apply(h.ctx, {} as never);
    expect(h.registered.length).toBe(39);
    expect(h.whens.size).toBe(0);
    // 退化不静默：一条 warn + doctor 行（doctor 在下面的挂载级用例里断言）。
    expect(h.warns.some((w) => w.includes("does not support tools.register"))).toBe(true);
    // 老宿主下所有工具对任何 agent 都可见 —— 这就是被声明的降级。
    expect(sees(h, agentOf("C", 1)).length).toBe(39);
  });

  it("doctor reports mode=legacy on such a host", async () => {
    const h = makeHarness();
    h.ctx.tools = {
      register: (tool: ToolHandle) => {
        h.registered.push(tool.name);
        h.handles.set(tool.name, tool);
        return () => {};
      },
    };
    apply(h.ctx, { toolInjection: "always" } as never);
    const report = await h.handles.get("bcdp_doctor")!.execute({}, { agent: agentOf("A") });
    expect(String(report.report)).toContain("tool gate: mode=legacy");
  });

  it("doctor reports mode=when on a modern host, with session depth", async () => {
    const m = mount({ toolInjection: "always" });
    await pulse(m, "A");
    const report = await m.handles.get("bcdp_doctor")!.execute({}, { agent: agentOf("A") });
    const text = String(report.report);
    expect(text).toContain("tool gate: mode=when");
    expect(text).toContain("subagent=off");
    expect(text).toMatch(/depth=/);
  });
});

describe("DSH 0.4 registry host: existing Agents receive the entry face on mount", () => {
  it("apply() publishes the entry face to agents.list() after tools are registered", () => {
    const h = makeHarness();
    const existing = agentOf("existing");
    const included: Array<{ getAll(scope?: unknown): { name?: string }[] }> = [];
    // 0.4 宿主形态：tools.include(registry) 存在、无 when 解析器 → registry 路径。
    (h.ctx as unknown as { tools: unknown }).tools = {
      register: (tool: ToolHandle) => {
        h.registered.push(tool.name);
        h.handles.set(tool.name, tool);
        return () => {};
      },
      include: (registry: { getAll(scope?: unknown): { name?: string }[] }) => {
        included.push(registry);
        return () => {};
      },
    };
    // 0.4 的可选服务读取：属性读取会抛，ctx.get('agents') 是唯一入口。
    (h.ctx as unknown as { get: (name: string) => unknown }).get = (name: string) =>
      name === "agents" ? { list: () => [existing] } : undefined;
    apply(h.ctx, {} as never);
    expect(included).toHaveLength(1);
    expect(included[0]!.getAll(existing).map((t) => t.name)).toEqual(["bcdp_help"]);
  });
});
