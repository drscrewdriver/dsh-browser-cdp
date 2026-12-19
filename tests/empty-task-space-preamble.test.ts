import { describe, it, expect } from "vitest";
import type { EgoContext } from "../src/types.ts";
import type { SpawnReq, ToolHandle } from "./_mount-harness.ts";
import { apply } from "../src/index.ts";
import { SENTINEL } from "../src/util.ts";

/**
 * Issue #53: a fresh task space has no managed Page. listTabs() returns [] or
 * throws "Not allowed"/"Managed Pages ... none"; the preamble must create an
 * about:blank page before page.* runs. These tests pin both the generated
 * preamble and the branch behaviour against a fake SDK.
 */
const mountCapturing = (config: Record<string, unknown> = {}) => {
  config = { toolInjection: "always", ...config };
  let lastScript = "";
  let payload: Record<string, unknown> = { ok: true, captured: true };
  const handles = new Map<string, ToolHandle>();
  const reader = (text: string) => ({ readFrom: () => ({ text, nextOffset: text.length, lossy: false }) });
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
        const text = SENTINEL + JSON.stringify(payload);
        return {
          done: Promise.resolve({ exitCode: 0, signal: null }),
          collected: { stdout: reader(text), stderr: reader("") },
        };
      },
    },
    on: () => () => {},
    effect: (fn: () => unknown) => { try { fn(); } catch { /* the fake host tolerates partial mounts */ } },
    logger: { info() {}, warn() {}, error() {} },
  } as unknown as EgoContext;
  apply(ctx, config as never);
  const run = async (name: string, args: Record<string, unknown>) => {
    const value = await handles.get(name)!.execute(args, {});
    return { script: lastScript, value };
  };
  return { run, setPayload: (p: Record<string, unknown>) => { payload = p } };
};

type Tab = { targetId: string; url: string; title?: string; active?: boolean };

const makeBrowser = (
  initialTabs: Tab[] = [],
  options: { listError?: Error; afterNew?: Tab[] } = {},
) => {
  let tabs = initialTabs.slice();
  let firstList = true;
  const calls = { list: 0, newTab: [] as string[], switchTab: [] as string[] };
  const browser = {
    async listTabs() {
      calls.list += 1;
      if (firstList && options.listError) {
        firstList = false;
        throw options.listError;
      }
      firstList = false;
      return tabs.slice();
    },
    async newTab(url = "about:blank") {
      calls.newTab.push(url);
      tabs = (options.afterNew ?? [{ targetId: "new-1", url, title: "", active: true }]).slice();
      return tabs[0].targetId;
    },
    async switchTab(targetId: string) {
      calls.switchTab.push(targetId);
      return targetId;
    },
    async openOrReuseTab() {
      throw new Error("openOrReuseTab must not be used when newTab exists");
    },
  };
  return { browser, calls };
};

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => (...values: unknown[]) => Promise<unknown>;

/** Execute the generated page-info script against fake SDK objects. */
const runPageInfo = async (script: string, browser: ReturnType<typeof makeBrowser>["browser"]) => {
  const logs: string[] = [];
  let infoCalls = 0;
  let evaluateCalls = 0;
  const taskSpaces = { useOrCreate: async (name: string) => ({ id: name, name }) };
  const page = {
    async info() {
      infoCalls += 1;
      return { url: "about:blank", title: "", w: 1280, h: 720, sx: 0, sy: 0, pw: 1280, ph: 720 };
    },
    async evaluate() {
      evaluateCalls += 1;
      return null;
    },
  };
  const fakeConsole = { log: (...args: unknown[]) => logs.push(args.map(String).join(" ")) };
  const run = new AsyncFunction("taskSpaces", "browser", "page", "console", script);
  await run(taskSpaces, browser, page, fakeConsole);
  const line = logs.find((entry) => entry.startsWith(SENTINEL));
  const payload = line ? JSON.parse(line.slice(SENTINEL.length)) as Record<string, unknown> : null;
  return { payload, infoCalls, evaluateCalls };
};

describe("empty task space preamble (#53)", () => {
  it("bcdp_script default preamble has the create-page branch; verbatim does not", async () => {
    const { run } = mountCapturing();
    const normal = await run("bcdp_script", { script: "console.log('body')" });
    expect(normal.script).toContain("browser.newTab('about:blank')");
    expect(normal.script).toContain("if (__tabs.length === 0)");
    expect(normal.script).toContain("Not allowed|Managed Pages");
    expect(normal.script).toContain("console.log('body')");

    const verbatim = await run("bcdp_script", { script: "console.log('verbatim-only')", verbatim: true });
    expect(verbatim.script).not.toContain("browser.newTab('about:blank')");
    expect(verbatim.script).not.toContain("browser.listTabs()");
    expect(verbatim.script).toContain("verbatim-only");
  });

  it("bcdp_page_info and bcdp_navigate include the create-page branch", async () => {
    const { run } = mountCapturing();
    const info = await run("bcdp_page_info", {});
    expect(info.script).toContain("browser.newTab('about:blank')");
    expect(info.script).toContain("if (__tabs.length === 0)");
    expect(info.script).toContain("const pginfo = await page.info()");

    const nav = await run("bcdp_navigate", { url: "https://example.com" });
    expect(nav.script).toContain("browser.newTab('about:blank')");
    expect(nav.script).toContain("if (__tabs.length === 0)");
    expect(nav.script).toContain("await page.goto(");
  });

  it("empty list -> newTab('about:blank') -> re-list -> page.info succeeds", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_page_info", {});
    const { browser, calls } = makeBrowser([]);
    const result = await runPageInfo(script, browser);
    expect(calls.newTab).toEqual(["about:blank"]);
    expect(calls.list).toBe(2);
    expect(calls.switchTab).toEqual([]);
    expect(result.infoCalls).toBe(1);
    expect(result.payload?.ok).toBe(true);
    expect((result.payload?.page as Record<string, unknown>).url).toBe("about:blank");
  });

  it("listTabs throwing Not allowed or Managed Pages ... none still creates a page", async () => {
    for (const message of [
      "Not allowed at handleMessage (index.js:641:26)",
      'Managed Pages in task space "dsh-agent-x": none',
    ]) {
      const { run } = mountCapturing();
      const { script } = await run("bcdp_page_info", {});
      const { browser, calls } = makeBrowser([], { listError: new Error(message) });
      const result = await runPageInfo(script, browser);
      expect(calls.newTab).toEqual(["about:blank"]);
      expect(calls.list).toBe(2);
      expect(result.infoCalls).toBe(1);
      expect(result.payload?.ok).toBe(true);
    }
  });

  it("an existing tab is reused and never opens another page", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_page_info", {});
    const { browser, calls } = makeBrowser([
      { targetId: "existing-1", url: "https://existing.test/", title: "Existing", active: true },
    ]);
    const result = await runPageInfo(script, browser);
    expect(calls.newTab).toEqual([]);
    expect(calls.list).toBe(1);
    expect(calls.switchTab).toEqual([]);
    expect(result.infoCalls).toBe(1);
  });

  it("an existing inactive tab is switched to without opening another page", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_page_info", {});
    const { browser, calls } = makeBrowser([
      { targetId: "existing-2", url: "https://existing.test/", title: "Existing", active: false },
    ]);
    const result = await runPageInfo(script, browser);
    expect(calls.newTab).toEqual([]);
    expect(calls.switchTab).toEqual(["existing-2"]);
    expect(result.infoCalls).toBe(1);
  });

  it("an unrelated listTabs error is rethrown and no page is created", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_page_info", {});
    const { browser, calls } = makeBrowser([], { listError: new Error("browser transport exploded") });
    await expect(runPageInfo(script, browser)).rejects.toThrow("browser transport exploded");
    expect(calls.newTab).toEqual([]);
  });
});
