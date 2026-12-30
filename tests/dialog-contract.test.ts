/**
 * Contract test for issue #28 (JS dialogs are handled by the call that
 * triggers them). The behaviour itself is covered by tests/dialog-settle.test.ts
 * (harness) and tests/dialog-policy.test.ts (pure decision). This file pins the
 * HOST half: the env bridge, the per-tool policy, the tool surfaces, and the
 * recovery wording — the parts a revert would silently drop.
 */
import { describe, it, expect } from "vitest";

import {
  TAB_STUCK_RE,
  applyDialogPolicy,
  dialogPolicyFor,
  isTabStuckFailure,
  resolveEgoEnv,
  DIALOG_OWNERSHIP_HINT,
  DIALOG_WEDGED_HINT,
} from "../src/index.ts";
import { FAILURE_HINTS } from "../src/errors.ts";
import { SENTINEL } from "../src/util.ts";
import type { SpawnReq, ToolHandle } from "./_mount-harness.ts";
import type { EgoContext } from "../src/types.ts";

const { apply } = await import("../src/index.ts");
const { makeHarness } = await import("./_mount-harness.ts");

const mount = () => {
  const h = makeHarness();
  apply(h.ctx, { toolInjection: "lazy" } as never);
  return h;
};

const warn = (text: string) => ({ ok: false, error: text, stdout: "", stderr: "" });

/**
 * Capture the heredoc a tool hands to `ego-browser nodejs` without starting a
 * browser: the fake subprocess records stdin and answers with a sentinel
 * payload so `execute()` resolves and the generated script can be asserted on.
 */
const mountCapturing = () => {
  let lastScript = "";
  const handles = new Map<string, ToolHandle>();
  const reader = (text: string) => ({
    readFrom: () => ({ text, nextOffset: text.length, lossy: false }),
  });
  const ctx = {
    tools: {
      register: (tool: ToolHandle) => {
        handles.set(tool.name, tool);
        return () => {};
      },
    },
    subprocess: {
      spawn: (req: SpawnReq) => {
        lastScript = req?.stdio?.stdin?.data ?? "";
        const text = SENTINEL + JSON.stringify({ ok: true, handled: false });
        return {
          done: Promise.resolve({ exitCode: 0, signal: null }),
          collected: { stdout: reader(text), stderr: reader("") },
        };
      },
    },
    on: () => () => {},
    effect: (fn: () => unknown) => {
      try {
        fn();
      } catch {
        /* stand-in: sub-module mounts may fail without hurting the capture */
      }
    },
    logger: { info() {}, warn() {}, error() {} },
  } as unknown as EgoContext;
  apply(ctx, { toolInjection: "always" } as never);
  const run = async (name: string, args: Record<string, unknown>) => {
    const value = await handles.get(name)!.execute(args, {});
    return { script: lastScript, value };
  };
  return { run, handles };
};

describe("dialog policy -> harness env", () => {
  it("injects BCDP_DIALOG_POLICY / BCDP_DIALOG_TEXT for the call", () => {
    const env = applyDialogPolicy({ PATH: "/bin" }, { policy: "accept", text: "ok" });
    expect(env.BCDP_DIALOG_POLICY).toBe("accept");
    expect(env.BCDP_DIALOG_TEXT).toBe("ok");
    expect(env.PATH).toBe("/bin");
  });

  it("omits the prompt text when none was given", () => {
    const env = applyDialogPolicy({}, { policy: "dismiss" });
    expect(env.BCDP_DIALOG_POLICY).toBe("dismiss");
    expect("BCDP_DIALOG_TEXT" in env).toBe(false);
  });

  it("returns the SAME object for ignore/absent policy (pre-#28 env is untouched)", () => {
    const base = { PATH: "/bin" };
    expect(applyDialogPolicy(base, undefined)).toBe(base);
    expect(applyDialogPolicy(base, { policy: "ignore" })).toBe(base);
  });

  it("resolveEgoEnv stays byte-identical when no policy is passed", () => {
    const env = resolveEgoEnv({}, { platform: "linux", baseEnv: { HOME: "/root" } });
    expect("BCDP_DIALOG_POLICY" in env).toBe(false);
    expect("BCDP_DIALOG_TEXT" in env).toBe(false);
    const withPolicy = resolveEgoEnv({}, { platform: "linux", baseEnv: { HOME: "/root" } }, { policy: "dismiss" });
    expect(withPolicy.BCDP_DIALOG_POLICY).toBe("dismiss");
    expect(withPolicy.HOME).toBe("/root");
  });
});

describe("dialogPolicyFor", () => {
  it("defaults the two input tools to dismiss", () => {
    expect(dialogPolicyFor("bcdp_click", {})).toEqual({ policy: "dismiss" });
    expect(dialogPolicyFor("bcdp_key", { key: "Enter" })).toEqual({ policy: "dismiss" });
  });

  it("honours dialog:'accept' and dialogText (case/space tolerant)", () => {
    expect(dialogPolicyFor("bcdp_click", { dialog: " ACCEPT ", dialogText: "ok" })).toEqual({
      policy: "accept",
      text: "ok",
    });
  });

  it("covers js / navigate / wait with the same dismiss|accept policy", () => {
    for (const name of ["bcdp_js", "bcdp_navigate", "bcdp_wait"]) {
      expect(dialogPolicyFor(name, {})).toEqual({ policy: "dismiss" });
      expect(dialogPolicyFor(name, { dialog: "accept:yes" })).toEqual({ policy: "accept", text: "yes" });
    }
  });

  it("leaves non-dialog tools on ignore", () => {
    for (const name of ["bcdp_page_info", "bcdp_dialog", "bcdp_snapshot"]) {
      expect(dialogPolicyFor(name, { dialog: "accept" })).toEqual({ policy: "ignore" });
    }
  });
});

describe("tool surface", () => {
  const h = mount();
  const params = (name: string): Record<string, unknown> =>
    (((h.handles.get(name)?.parameters ?? {}) as { properties?: Record<string, unknown> })
      .properties ?? {}) as Record<string, unknown>;
  const description = (name: string): string => String(h.handles.get(name)?.description ?? "");

  it("click / key expose dialog + dialogText; js / navigate / wait expose compact dialog", () => {
    for (const name of ["bcdp_click", "bcdp_key"]) {
      expect(Object.keys(params(name))).toContain("dialog");
      expect(Object.keys(params(name))).toContain("dialogText");
    }
    for (const name of ["bcdp_js", "bcdp_navigate", "bcdp_wait"]) {
      expect(Object.keys(params(name))).toContain("dialog");
      expect(Object.keys(params(name))).not.toContain("dialogText");
    }
  });

  it("bcdp_page_info no longer promises a cross-call dialog", () => {
    const text = description("bcdp_page_info");
    expect(text).not.toMatch(/whether a native dialog is open/i);
    expect(text).toMatch(/lastDialog/);
  });

  it("bcdp_click/bcdp_key descriptions say the SAME call settles the dialog", () => {
    for (const name of ["bcdp_click", "bcdp_key"]) {
      expect(description(name)).toMatch(/lastDialog/);
    }
  });
});

describe("bcdp_dialog recovery wording", () => {
  it("DIALOG_BLOCKING stops pointing the model back at bcdp_dialog", () => {
    const hint = FAILURE_HINTS.DIALOG_BLOCKING;
    expect(hint.startsWith("先 bcdp_dialog")).toBe(false);
    expect(hint).toContain("bcdp_tab op=close");
    // The hint is an instruction-position string: keep it short.
    expect(hint.length).toBeLessThanOrEqual(60);
  });

  it("the ownership hint names the tools that CAN settle it", () => {
    expect(DIALOG_OWNERSHIP_HINT).toContain("bcdp_click");
    expect(DIALOG_OWNERSHIP_HINT).toContain("dialog");
  });

  it("the wedged hint carries the executable recovery (close + reopen)", () => {
    expect(DIALOG_WEDGED_HINT).toContain("bcdp_tab op=close");
    expect(DIALOG_WEDGED_HINT).toMatch(/open the page again/i);
  });
});

describe("tab-stuck signature for a dialog-wedged tab", () => {
  it("matches handle failure + Page.enable timeout (issue #28 probe 4)", () => {
    expect(isTabStuckFailure(warn("No dialog is showing\nCDP request timed out: Page.enable"))).toBe(true);
  });

  it("does NOT match a lone Runtime.evaluate timeout (ordinary slow page)", () => {
    expect(isTabStuckFailure(warn("CDP request timed out: Runtime.evaluate"))).toBe(false);
  });

  it("keeps matching the pre-existing wedged-renderer samples", () => {
    for (const sample of [
      "page.waitForSelector timed out after 5000ms",
      "navigation timeout",
      "net::ERR_CONNECTION_REFUSED",
      "target closed",
    ]) {
      expect(TAB_STUCK_RE.test(sample)).toBe(true);
    }
  });
});

describe("bcdp_dialog wedged probe (issue #50)", () => {
  it("probes on EVERY unhandled failure — no __slow timeout-only gate", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_dialog", { accept: true });

    // A fast "No dialog is showing" from a wedged tab must still be probed:
    // the timeout-text gate is gone, not merely renamed.
    expect(script).not.toContain("__slow");
    expect(script).not.toMatch(/\/timed out\|timeout\/i/);

    // Both probes run unconditionally and stay bounded at 2s each.
    expect(script).toContain(
      'const __enable = await cdp("Page.enable", {}, undefined, 2000).then(() => true).catch(() => false)',
    );
    expect(script).toContain(
      'const __live = await cdp("Runtime.evaluate", { expression: "1+1", returnByValue: true }, undefined, 2000).then(() => true).catch(() => false)',
    );
    expect(script).toContain("__out.wedged = !__enable && !__live");

    // The two hints are still wired to the verdict.
    expect(script).toContain(`__out.hint = __out.wedged ? ${JSON.stringify(DIALOG_WEDGED_HINT)} : ${JSON.stringify(DIALOG_OWNERSHIP_HINT)}`);
  });
});

describe("native ego-cli dialog accept fallback", () => {
  it("embeds a concurrent accept in bcdp_click when dialog:'accept' is requested", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_click", { selector: "#dialog", dialog: " ACCEPT " });
    expect(script).toContain("Page.handleJavaScriptDialog");
    expect(script).toContain("{ accept: true }");
    expect(script).toContain("__bcdpDialogWon = true");
    expect(script).toContain("clearInterval(__bcdpDialogTimer)");
    expect(script).toContain("__bcdpDialogWon && !pginfo.lastDialog");
    expect(script).toContain('"accept":true,"handled":true');
  });

  it("wraps key press and carries dialogText as promptText", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_key", { key: "Enter", dialog: "accept", dialogText: "blue whale" });
    expect(script).toContain("Page.handleJavaScriptDialog");
    expect(script).toContain('{ accept: true, promptText: "blue whale" }');
    expect(script).toContain("await page.keyboard.press(\"Enter\")");
    expect(script).toContain("__bcdpDialogWon && !pginfo.lastDialog");
  });

  it("wraps typed key text when dialog accept is explicit", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_key", { text: "hi", dialog: "accept" });
    expect(script).toContain("__bcdpDialogTimer");
    expect(script).toContain("await page.keyboard.type(\"hi\")");
    expect(script).toContain("pginfo.lastDialog ?");
  });

  it("leaves default dismiss on the existing harness settlement path", async () => {
    const { run } = mountCapturing();
    const { script: click } = await run("bcdp_click", { selector: "#dialog" });
    expect(click).not.toContain("__bcdpDialogTimer");
    expect(click).not.toContain("Page.handleJavaScriptDialog");
    const { script: key } = await run("bcdp_key", { key: "Enter" });
    expect(key).not.toContain("__bcdpDialogTimer");
    expect(key).not.toContain("Page.handleJavaScriptDialog");
  });

  it("wraps bcdp_js / bcdp_navigate / bcdp_wait with the concurrent accept watcher and reports page.lastDialog", async () => {
    const { run } = mountCapturing();
    const js = (await run("bcdp_js", { expression: "prompt('name?')", dialog: "accept:blue whale" })).script;
    expect(js).toContain("Page.handleJavaScriptDialog");
    expect(js).toContain('{ accept: true, promptText: "blue whale" }');
    expect(js).toContain("await page.evaluate");
    expect(js).toContain("pginfo.lastDialog");
    const nav = (await run("bcdp_navigate", { url: "https://example.test/", dialog: "accept" })).script;
    expect(nav).toContain("__bcdpDialogTimer");
    expect(nav).toContain("Page.handleJavaScriptDialog");
    expect(nav).toContain("pginfo.lastDialog");
    const wait = (await run("bcdp_wait", { op: "function", expression: "confirm('w?')", dialog: "accept:yes" })).script;
    expect(wait).toContain("__bcdpDialogTimer");
    expect(wait).toContain('{ accept: true, promptText: "yes" }');
    expect(wait).toContain("__pginfo.lastDialog");
  });

  it("default dismiss for js/navigate/wait adds no polling watcher; js still reads page info for the harness-settled dialog", async () => {
    const { run } = mountCapturing();
    const js = (await run("bcdp_js", { expression: "alert('x')" })).script;
    expect(js).not.toContain("__bcdpDialogTimer");
    expect(js).toContain("const pginfo = await page.info()");
    const nav = (await run("bcdp_navigate", { url: "https://example.test/" })).script;
    expect(nav).not.toContain("__bcdpDialogTimer");
    const wait = (await run("bcdp_wait", { op: "function", expression: "true" })).script;
    expect(wait).not.toContain("__bcdpDialogTimer");
    expect(wait).toContain("__pginfo.lastDialog");
  });
});
