import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import {
  BATCH_ORDER,
  TIER_MEMBERS,
  TIER_OF_TOOL,
  bareToolName,
  registeredNames,
  batchOfTool,
  judgeConfigured,
  tierAllowed,
  tierOfTool,
  toolAllowed,
  unknownTieredTools,
  type TierPolicy,
} from "../src/toolTiers.ts";

/** src/index.ts 里真实注册的全部 bcdp_* 工具名（分级表的对照源）。 */
const sourceRegisteredNames = async (): Promise<string[]> => {
  const src = await readFile(new URL("../src/index.ts", import.meta.url), "utf8");
  return [...new Set([...src.matchAll(/name: '(bcdp_[a-z0-9_]+)'/g)].map((m) => m[1]))];
};

const P = (over: Partial<TierPolicy> = {}): TierPolicy => ({
  injection: "lazy", toolBrowse: true, toolExtended: true, toolEscape: true, toolJudge: true,
  judgeConfigured: true, sessionDepth: 0, ...over,
});

/** 需要活动闸（部分还需批次深度）的非 core 批次。 */
// 1.7.0：`escape` 加入此列——它的「不吃活动闸」豁免已移除，现与其它非 core 批同闸。
const GATED = ["act", "observe", "wait", "power", "session", "escape", "judge"] as const;

describe("tier table coverage", () => {
  it("the table covers every registered bcdp_* tool, with no stale entries", async () => {
    const names = await sourceRegisteredNames();
    const listed = Object.values(TIER_MEMBERS).flat();
    // 双向对齐：源码里注册的每个名字都在表上，表上每个名字都还在源码里。
    expect(names.slice().sort()).toEqual(listed.slice().sort());
    // 37 -> 38: bcdp_console joins the observe batch (R5).
    expect(names.length).toBe(39);
    expect(unknownTieredTools(names)).toEqual([]);
  });

  it("tiers are disjoint and core is exactly the resident entry set", () => {
    const all = Object.values(TIER_MEMBERS).flat();
    expect(new Set(all).size).toBe(all.length);
    // 1.10.0：常驻入口换成 bcdp_help（纯本地查表、零副作用）；bcdp_status 降入 act。
    expect(TIER_MEMBERS.core).toEqual(["bcdp_help"]);
  });

  it("the eight batches carry the members the issues doc §9.2 assigns them", () => {
    // 1.10.0：help 升回 core 当入口，status（探测/连接，tabbit 线会起浏览器）降入 act。
    expect(TIER_MEMBERS.act).toEqual([
      "bcdp_space",
      "bcdp_navigate",
      "bcdp_click",
      "bcdp_fill",
      "bcdp_key",
      "bcdp_hover",
      "bcdp_scroll",
      "bcdp_select",
      "bcdp_check",
      "bcdp_drag",
      "bcdp_tab",
      "bcdp_status",
      "bcdp_doctor",
    ]);
    expect(TIER_MEMBERS.observe).toEqual([
      "bcdp_screenshot", "bcdp_page_info", "bcdp_read_element", "bcdp_js", "bcdp_snapshot",
      // 1.21.0: the manual proxy probe is a diagnostic read, not an action.
      "bcdp_proxy",
      // R5: reading the page's console is observation, not action.
      "bcdp_console",
    ]);
    expect(TIER_MEMBERS.wait).toEqual([
      "bcdp_wait",
    ]);
    expect(TIER_MEMBERS.power).toEqual([
      "bcdp_cdp", "bcdp_http", "bcdp_upload", "bcdp_download", "bcdp_dialog", "bcdp_record",
    ]);
    expect(TIER_MEMBERS.session).toEqual([
      "bcdp_captcha", "bcdp_wait_for_human", "bcdp_auth_flush", "bcdp_login_import",
      // 1.21.0: the cookie vault belongs to the login-state family.
      "bcdp_vault",
    ]);
    // 第八批：逃生舱独立成批，1.5.0 起合并为单工具（verbatim 切换两种形态）。
    expect(TIER_MEMBERS.escape).toEqual(["bcdp_script"]);
  });

  it("every batch fits the ≤13 rule the doc set for a batch", () => {
    // 1.4.1：act 加入 bcdp_tab 后到 9（原 ≤8 的整批上限随之放宽到 9）。
    // 1.7.0：收窄把 core 的 5 个成员并进 act（到 13），上限随之放宽到 13。
    // 放宽只针对 act：批次间的渐进放行仍然生效，变的只是一批的大小，不是批数。
    for (const [tier, names] of Object.entries(TIER_MEMBERS)) {
      expect(names.length, `${tier} has ${names.length} tools`).toBeLessThanOrEqual(13);
    }
  });

  it("only the core entry is live in the shipped default", () => {
    const p = P();
    for (const [tier, names] of Object.entries(TIER_MEMBERS)) {
      const allowed = names.every((n) => toolAllowed(n, p));
      // escape 不再特例：冷启动下它与其它批一样被封。
      expect(allowed).toBe(tier === "core");
    }
  });
});

describe("tierOfTool", () => {
  it("is prefix-agnostic: the legacy ego_* alias follows its bcdp_* twin", () => {
    expect(bareToolName("bcdp_click")).toBe("click");
    expect(bareToolName("ego_click")).toBe("click");
    expect(tierOfTool("ego_click")).toBe(tierOfTool("bcdp_click"));
    expect(tierOfTool("ego_status")).toBe(tierOfTool("bcdp_status"));
  });

  it("an unregistered name falls to the strictest tier instead of sneaking onto the resident surface", () => {
    expect(tierOfTool("bcdp_not_in_the_table")).toBe("power");
    expect(toolAllowed("bcdp_not_in_the_table", P())).toBe(false);
    expect(unknownTieredTools(["bcdp_click", "bcdp_nope"])).toEqual(["bcdp_nope"]);
  });
});

describe("tierAllowed policy gates", () => {
  it("core is never sealable — lazy mode must keep its own unlock entry", () => {
    for (const p of [
      P(), P({ injection: "always" }),
      P({ toolBrowse: false, toolExtended: false, toolEscape: false, toolJudge: false }),
    ]) {
      expect(tierAllowed("core", p)).toBe(true);
    }
  });

  it("escape now waits for activity like every other tier (its switch still seals it)", () => {
    // 1.7.0：冷启动不再可用——先调常驻的 bcdp_help（唯一 core 解锁入口）才能拿到逃生舱（代价换来常驻面收窄）。
    expect(tierAllowed("escape", P({ sessionDepth: 0 }))).toBe(false);
    // 一次活动（任意深度 >= 1）就放行；escape 不是渐进批。
    expect(tierAllowed("escape", P({ sessionDepth: 1 }))).toBe(true);
    // 但开关仍然是硬锁。
    expect(tierAllowed("escape", P({ sessionDepth: 3, toolEscape: false }))).toBe(false);
    // always 模式同样受开关约束。
    expect(tierAllowed("escape", P({ injection: "always", toolEscape: false }))).toBe(false);
  });

  it("every other gated tier still waits for browser activity in lazy mode", () => {
    const sealed = P({ sessionDepth: 0 });
    const open = P({ sessionDepth: 3 });
    for (const tier of GATED) {
      expect(tierAllowed(tier, sealed), `${tier} should be sealed`).toBe(false);
      expect(tierAllowed(tier, open), `${tier} should be open`).toBe(true);
    }
  });

  it("a tier switch is a hard lock: activity cannot open a sealed tier", () => {
    const active = P({ sessionDepth: 3 });
    expect(tierAllowed("power", { ...active, toolExtended: false })).toBe(false);
    expect(tierAllowed("session", { ...active, toolExtended: false })).toBe(false);
    expect(tierAllowed("act", { ...active, toolBrowse: false })).toBe(false);
    // 封一组不波及另一组：开关组之间互相独立。
    expect(tierAllowed("power", { ...active, toolBrowse: false })).toBe(true);
    expect(tierAllowed("act", { ...active, toolExtended: false })).toBe(true);
  });

  it("one switch covers its whole group (browse → act/observe/wait, extended → power/session)", () => {
    const off = P({ sessionDepth: 3, toolBrowse: false });
    for (const tier of ["act", "observe", "wait"] as const) expect(tierAllowed(tier, off)).toBe(false);
    const off2 = P({ sessionDepth: 3, toolExtended: false });
    for (const tier of ["power", "session"] as const) expect(tierAllowed(tier, off2)).toBe(false);
  });

  it("always mode ignores the activity flag but not the switches", () => {
    for (const tier of GATED) {
      expect(tierAllowed(tier, P({ injection: "always", sessionDepth: 0 }))).toBe(true);
      expect(tierAllowed(tier, P({ injection: "always", sessionDepth: 0, toolBrowse: false, toolExtended: false, toolEscape: false, toolJudge: false }))).toBe(false);
    }
  });

  it("the judge tier needs BOTH its switch open and a configured key", () => {
    expect(tierAllowed("judge", P({ toolJudge: false, sessionDepth: 3 }))).toBe(false);
    expect(tierAllowed("judge", P({ judgeConfigured: false, sessionDepth: 3 }))).toBe(false);
    expect(tierAllowed("judge", P({ sessionDepth: 3 }))).toBe(true);
  });

  it("judgeConfigured reads keys, not URLs (layaUrl has a non-empty default)", () => {
    expect(judgeConfigured({ jevKey: "", layaKey: "" })).toBe(false);
    expect(judgeConfigured({ jevKey: "  ", layaKey: "" })).toBe(false);
    expect(judgeConfigured({ layaKey: "k" })).toBe(true);
    expect(judgeConfigured({ jevKey: "k" })).toBe(true);
    expect(judgeConfigured({})).toBe(false);
  });
});

describe("registeredNames (fixed registration face helper)", () => {
  it("returns names in insertion order and skips anonymous handles", () => {
    expect(registeredNames([{ name: "bcdp_help" }, {}, { name: "" }, { name: "bcdp_click" }])).toEqual([
      "bcdp_help",
      "bcdp_click",
    ]);
  });

  it("the whole table can be listed once, without duplicates", () => {
    const names = registeredNames([...TIER_OF_TOOL.keys()].map((name) => ({ name })));
    expect(names.length).toBe(TIER_OF_TOOL.size);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe("progressive batches (act → observe → wait)", () => {
  it("releases the browsing trio in order as activity depth grows", () => {
    const at = (sessionDepth: number) => P({ sessionDepth });
    // depth 0: nothing browsing-related yet.
    expect(toolAllowed("bcdp_click", at(0))).toBe(false);
    // depth 1: act only.
    expect(toolAllowed("bcdp_click", at(1))).toBe(true);
    expect(toolAllowed("bcdp_screenshot", at(1))).toBe(false);
    expect(toolAllowed("bcdp_wait", at(1))).toBe(false);
    // depth 2: + observe.
    expect(toolAllowed("bcdp_screenshot", at(2))).toBe(true);
    expect(toolAllowed("bcdp_read_element", at(2))).toBe(true);
    expect(toolAllowed("bcdp_wait", at(2))).toBe(false);
    // depth 3: + wait.
    expect(toolAllowed("bcdp_wait", at(3))).toBe(true);
  });

  it("the batch gate applies to the browsing trio only — power/session/escape are not depth-gated", () => {
    const shallow = P({ sessionDepth: 1 });
    expect(toolAllowed("bcdp_status", shallow)).toBe(true);
    // power/session ride the activity gate, not the depth gate.
    expect(toolAllowed("bcdp_download", shallow)).toBe(true);
    expect(toolAllowed("bcdp_login_import", shallow)).toBe(true);
    // escape 同属活动闸批次：活动一到就放行，但不受深度限制。
    expect(toolAllowed("bcdp_script", P({ sessionDepth: 0 }))).toBe(false);
    expect(toolAllowed("bcdp_script", shallow)).toBe(true);
  });

  it("always mode ignores batch depth (historical mount-all semantics)", () => {
    const p = P({ injection: "always", sessionDepth: 0 });
    expect(toolAllowed("bcdp_wait", p)).toBe(true);
  });

  it("batchOfTool is prefix-agnostic and maps non-progressive tiers to act", () => {
    expect(batchOfTool("bcdp_click")).toBe("act");
    expect(batchOfTool("ego_click")).toBe("act");
    expect(batchOfTool("bcdp_drag")).toBe("act");
    expect(batchOfTool("bcdp_screenshot")).toBe("observe");
    expect(batchOfTool("bcdp_wait")).toBe("wait");
    // 非渐进批次不是「批」，落到默认值。
    expect(batchOfTool("bcdp_script")).toBe("act");
    expect(batchOfTool("bcdp_unlisted")).toBe("act");
    expect(BATCH_ORDER).toEqual(["act", "observe", "wait"]);
  });
});
