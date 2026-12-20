import { describe, it, expect } from "vitest";
import type { EgoContext } from "../src/types.ts";
import type { SpawnReq, ToolHandle } from "./_mount-harness.ts";
import { apply } from "../src/index.ts";
import { SENTINEL } from "../src/util.ts";

// Issue #110: bcdp_scroll used to fire one wheel event, read page.info() once
// and report ok:true even when the compositor had not applied the scroll (or
// the page was at a boundary / preventDefault-ed it). These tests drive the
// *generated* script against a fake page whose info() sequence is controlled,
// so we assert the reported semantics rather than a source string.

const mountCapturing = (config: Record<string, unknown> = {}) => {
  config = { toolInjection: "always", ...config };
  let lastScript = "";
  const payload: Record<string, unknown> = { ok: true };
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
    effect: (fn: () => unknown) => {
      try {
        fn();
      } catch {
        /* the fake host tolerates partial mounts */
      }
    },
    logger: { info() {}, warn() {}, error() {} },
  } as unknown as EgoContext;
  apply(ctx, config as never);
  return {
    run: async (name: string, args: Record<string, unknown>) => {
      await handles.get(name)!.execute(args, {});
      return { script: lastScript };
    },
  };
};

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => (...values: unknown[]) => Promise<unknown>;

type ScrollInfo = { sx: number; sy: number };

const runScrollScript = async (script: string, sequence: ScrollInfo[]) => {
  const logs: string[] = [];
  const wheels: Array<[number, number]> = [];
  let cursor = 0;
  const page = {
    async info() {
      const value = sequence[Math.min(cursor, sequence.length - 1)];
      cursor += 1;
      return { url: "https://example.test", title: "", w: 1280, h: 720, ...value, pw: 1280, ph: 720 };
    },
    mouse: {
      async wheel(dx: number, dy: number) {
        wheels.push([dx, dy]);
      },
    },
    locator: () => ({ async scrollIntoViewIfNeeded() {} }),
  };
  const taskSpaces = { useOrCreate: async (name: string) => ({ id: name, name }) };
  const browser = {
    listTabs: async () => [{ targetId: "tab-1", url: "https://example.test", active: true }],
    newTab: async () => "tab-1",
    switchTab: async (id: string) => id,
  };
  const fakeConsole = { log: (...args: unknown[]) => logs.push(args.map(String).join(" ")) };
  // The generated loop sleeps 50ms per poll; inject an immediate setTimeout so
  // the test stays fast while still exercising the real polling logic.
  const run = new AsyncFunction(
    "taskSpaces", "browser", "page", "console", "setTimeout", script,
  );
  await run(taskSpaces, browser, page, fakeConsole, (fn: () => void) => fn());
  const line = logs.find((entry) => entry.startsWith(SENTINEL));
  return {
    payload: line ? (JSON.parse(line.slice(SENTINEL.length)) as Record<string, unknown>) : null,
    wheels,
  };
};

describe("bcdp_scroll settle reporting (#110)", () => {
  it("reports moved:true, settled:true and deltaY>0 once the scroll lands", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_scroll", { deltaY: 120 });
    const { payload, wheels } = await runScrollScript(script, [
      { sx: 0, sy: 0 }, { sx: 0, sy: 40 }, { sx: 0, sy: 120 }, { sx: 0, sy: 120 },
    ]);
    expect(wheels).toEqual([[0, 120]]);
    expect(payload).not.toBeNull();
    expect(payload!.ok).toBe(true);
    expect(payload!.moved).toBe(true);
    expect(payload!.settled).toBe(true);
    expect((payload!.deltaY as number) > 0).toBe(true);
  });

  it("reports moved:false but ok:true when the page cannot move (boundary)", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_scroll", { deltaY: 120 });
    const { payload } = await runScrollScript(script, [
      { sx: 0, sy: 0 }, { sx: 0, sy: 0 }, { sx: 0, sy: 0 },
    ]);
    expect(payload).not.toBeNull();
    expect(payload!.ok).toBe(true);
    expect(payload!.moved).toBe(false);
    expect(payload!.settled).toBe(true);
    expect(payload!.atEnd).toBe(true);
  });

  it("keeps the legacy scrollX/scrollY aliases equal to after.x/after.y", async () => {
    const { run } = mountCapturing();
    const { script } = await run("bcdp_scroll", { deltaX: 12, deltaY: 30 });
    const { payload } = await runScrollScript(script, [
      { sx: 5, sy: 7 }, { sx: 17, sy: 37 }, { sx: 17, sy: 37 },
    ]);
    const after = payload!.after as { x: number; y: number };
    expect(payload!.scrollX).toBe(after.x);
    expect(payload!.scrollY).toBe(after.y);
    const before = payload!.before as { x: number; y: number };
    expect(payload!.deltaX).toBe(after.x - before.x);
    expect(payload!.deltaY).toBe(after.y - before.y);
  });
});
