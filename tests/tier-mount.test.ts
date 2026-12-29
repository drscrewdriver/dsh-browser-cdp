import { describe, it, expect } from "vitest";
import type { ToolHandle } from "./_mount-harness.ts";
import { apply } from "../src/index.ts";
import { TIER_MEMBERS } from "../src/toolTiers.ts";
import { TABBIT_CLI_SUPPORTED } from "../src/toolKinds.ts";
import { agentOf, makeHarness, sees, sorted } from "./_mount-harness.ts";

/**
 * 分级 + 门控的挂载级验证：真的走一遍 `apply()`，用最小宿主替身观察注册面
 * **与逐 agent 可见性**。
 *
 * 模型（1.23.0 起）：注册面固定（一次性注册 37 个），可见性由宿主的 `when`
 * 逐 agent / 逐 step 判定。所以这里断言两件事：
 *  ① `registered` 恒定 = 所有工具都注册过一次（不再有反注册 churn）；
 *  ② `sees(agent)` 才是模型真正看到的工具表。
 */
const mount = (config: Record<string, unknown> = {}) => {
  const h = makeHarness();
  apply(h.ctx, config as never);
  return { ...h, config };
};

const pulse = async (m: { handles: Map<string, ToolHandle> }, sessionId: string) => {
  await m.handles.get("bcdp_help")!.execute({}, { agent: agentOf(sessionId) });
};

const ALL_TIERS = () => [
  ...TIER_MEMBERS.core, ...TIER_MEMBERS.act, ...TIER_MEMBERS.observe, ...TIER_MEMBERS.wait,
  ...TIER_MEMBERS.power, ...TIER_MEMBERS.session, ...TIER_MEMBERS.escape,
];

describe("fixed registration face", () => {
  it("mount registers every tool exactly once, in lazy mode too", () => {
    const m = mount();
    expect(m.registered.length).toBe(39);
    expect(new Set(m.registered).size).toBe(39);
    expect(sorted(m.registered)).toEqual(sorted(Object.values(TIER_MEMBERS).flat()));
  });

  it("a root session still sees only the resident entry at depth 0", () => {
    const m = mount();
    expect(sees(m, agentOf("A"))).toEqual([...TIER_MEMBERS.core]);
  });

  it("unmounting unregisters the whole face", () => {
    const m = mount();
    expect(m.registered.length).toBeGreaterThan(0);
    m.unmount();
    expect(m.registered).toEqual([]);
  });
});

describe("per-session unlock depth", () => {
  it("the first entry call releases the act batch for THAT session only", async () => {
    const m = mount();
    await pulse(m, "A");
    const a = sees(m, agentOf("A"));
    expect(a).toContain("bcdp_click");
    expect(a).toContain("bcdp_script");
    expect(a).not.toContain("bcdp_screenshot");
    expect(a).not.toContain("bcdp_wait");
    expect(a).not.toContain("bcdp_jev_ask");
    // B 会话一点没涨——这就是「lazy 按会话」的核心断言。
    expect(sees(m, agentOf("B"))).toEqual([...TIER_MEMBERS.core]);
  });

  it("each further activity releases the next browsing batch for that session", async () => {
    const m = mount();
    await pulse(m, "A");
    expect(sees(m, agentOf("A"))).not.toContain("bcdp_screenshot");
    await pulse(m, "A");
    expect(sees(m, agentOf("A"))).toContain("bcdp_screenshot");
    expect(sees(m, agentOf("A"))).not.toContain("bcdp_wait");
    await pulse(m, "A");
    expect(sees(m, agentOf("A"))).toContain("bcdp_wait");
    expect(sorted(sees(m, agentOf("A")))).toEqual(sorted(ALL_TIERS()));
  });

  it("B's own pulse advances B without touching A", async () => {
    const m = mount();
    await pulse(m, "A");
    await pulse(m, "A");
    await pulse(m, "B");
    expect(sees(m, agentOf("A"))).toContain("bcdp_screenshot"); // depth 2
    expect(sees(m, agentOf("B"))).not.toContain("bcdp_screenshot"); // depth 1
    expect(sees(m, agentOf("B"))).toContain("bcdp_click");
  });

  it("an entry call with no session does not unlock anyone", async () => {
    const m = mount();
    await m.handles.get("bcdp_help")!.execute({}, {});
    expect(sees(m, agentOf("A"))).toEqual([...TIER_MEMBERS.core]);
  });
});

describe("always mode and switches", () => {
  it("always: everything but the keyless judge tier", () => {
    const m = mount({ toolInjection: "always" });
    expect(sorted(sees(m, agentOf("A")))).toEqual(sorted(ALL_TIERS()));
    expect(sees(m, agentOf("A"))).not.toContain("bcdp_jev_run");
  });

  it("always + a configured judge key = all 39", () => {
    const m = mount({ toolInjection: "always", layaKey: "k" });
    expect(sees(m, agentOf("A")).length).toBe(39);
  });

  it("a switch group seals live for the next step (volatile, no remount)", async () => {
    const m = mount({ toolInjection: "always" });
    expect(sees(m, agentOf("A"))).toContain("bcdp_download");
    (m.config as Record<string, unknown>).toolExtended = false;
    expect(sees(m, agentOf("A"))).not.toContain("bcdp_download");
    expect(sees(m, agentOf("A"))).toContain("bcdp_click");
  });

  it("the escape switch removes script alone", () => {
    const m = mount({ toolInjection: "always" });
    expect(sees(m, agentOf("A"))).toContain("bcdp_script");
    (m.config as Record<string, unknown>).toolEscape = false;
    expect(sees(m, agentOf("A"))).not.toContain("bcdp_script");
    expect(sees(m, agentOf("A"))).toContain("bcdp_cdp");
  });

  it("judge tools appear the moment a key is configured", () => {
    const m = mount({ toolInjection: "always", layaKey: "" });
    expect(sees(m, agentOf("A"))).not.toContain("bcdp_jev_run");
    (m.config as Record<string, unknown>).layaKey = "k";
    expect(sees(m, agentOf("A"))).toContain("bcdp_jev_run");
  });
});

describe("kind narrowing and aliases", () => {
  const tabbitConfig = (over: Record<string, unknown> = {}) => ({
    links: [{ id: "tb", kind: "tabbit-cli", label: "Tabbit", enabled: true, cliPath: "" }],
    activeTargetId: "tb",
    ...over,
  });

  it("tabbit-cli keeps the entry, then narrows to what the channel can translate", async () => {
    const m = mount(tabbitConfig());
    expect(sees(m, agentOf("A"))).toEqual([...TIER_MEMBERS.core]);
    await pulse(m, "A");
    await pulse(m, "A");
    const face = sees(m, agentOf("A"));
    expect(sorted(face)).toEqual(sorted(TABBIT_CLI_SUPPORTED));
    for (const n of ["bcdp_cdp", "bcdp_key", "bcdp_scroll", "bcdp_download", "bcdp_captcha"]) {
      expect(face).not.toContain(n);
    }
  });

  it("switching the activated channel re-narrows live", () => {
    const m = mount({
      toolInjection: "always",
      links: [{ id: "c1", kind: "cdp", label: "Chrome", endpoint: "http://127.0.0.1:9222", enabled: true }],
      activeTargetId: "c1",
    });
    expect(sees(m, agentOf("A"))).toContain("bcdp_cdp");
    const cfg = m.config as Record<string, unknown>;
    cfg.links = [{ id: "tb", kind: "tabbit-cli", label: "Tabbit", enabled: true, cliPath: "" }];
    cfg.activeTargetId = "tb";
    expect(sees(m, agentOf("A"))).not.toContain("bcdp_cdp");
    expect(sorted(sees(m, agentOf("A")))).toEqual(sorted(TABBIT_CLI_SUPPORTED));
  });

  it("ego-cli / lightpanda / unactivated channels stay unnarrowed", () => {
    for (const over of [
      { links: [{ id: "e1", kind: "ego-cli", label: "ego", enabled: true }], activeTargetId: "e1" },
      { links: [{ id: "l1", kind: "lightpanda", label: "LP", enabled: true, servePath: "" }], activeTargetId: "l1" },
      { links: [], activeTargetId: "" },
    ]) {
      const m = mount({ toolInjection: "always", ...over });
      expect(sees(m, agentOf("A"))).toContain("bcdp_cdp");
      expect(sees(m, agentOf("A"))).toContain("bcdp_key");
    }
  });

  it("the legacy ego_* alias follows its bcdp_* twin", () => {
    const m = mount({ legacyEgoToolNames: true });
    const face = sees(m, agentOf("A"));
    expect(face).toContain("ego_help");
    expect(face).not.toContain("ego_status");
    expect(face).not.toContain("ego_click");
  });
});
