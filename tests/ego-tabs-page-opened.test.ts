/**
 * listTabs() must see the tabs a space's own page opened.
 *
 * A context-less space (the default: EGO_ISOLATE_SPACES is off) scopes its tab
 * list to `targetIds`, which only ever holds tabs the shim created itself. A
 * popup from target=_blank / window.open / an OAuth flow is created by the site,
 * so it was filtered out of the list while the browser kept showing it — and,
 * being unclaimed, the orphan sweep then closed it two minutes later.
 *
 * CDP reports the opener chain, so "descends from a tracked tab" is a fact, not
 * an inference about which window something landed in (which is why the old
 * window-based heuristic was removed).
 */
import { describe, expect, it } from "vitest";

type TargetInfo = {
  targetId: string;
  type: string;
  url: string;
  openerId?: string;
  browserContextId?: string;
};

const page = (
  targetId: string,
  url: string,
  extra: Partial<TargetInfo> = {},
): TargetInfo => ({ targetId, type: "page", url, ...extra });

/** Minimal CDP facade: Target.getTargets plus the harness activation hint. */
function fakeCdp(targets: TargetInfo[]) {
  return {
    call: async (method: string) =>
      method === "Target.getTargets" ? { targetInfos: targets } : {},
    activeHint: () => null,
  };
}

async function listTabIds(targets: TargetInfo[], scope: unknown): Promise<string[]> {
  // @ts-ignore — runtime .mjs is excluded from tsconfig
  const { createTabsApi } = await import("../runtime/ego-linux/src/tabs.mjs");
  const api = createTabsApi(fakeCdp(targets) as never, {
    // port left unset so mruOrder() does not reach for the DevTools endpoint.
    getScope: async () => scope as never,
  });
  const { tabs } = (await api.listTabs()) as {
    tabs: Array<{ targetId: string; active: boolean }>;
  };
  return tabs.map((tab) => tab.targetId);
}

/** A space with no browser context: membership is the tracked target ids. */
const contextless = (ids: string[]) => ({
  browserContextId: null,
  targetIds: new Set(ids),
});

describe("listTabs scoping in a context-less space", () => {
  it("lists a tab the tracked page opened", async () => {
    const targets = [
      page("T1", "https://a.example/"),
      page("P1", "https://b.example/", { openerId: "T1" }),
    ];

    expect(await listTabIds(targets, contextless(["T1"]))).toEqual(["T1", "P1"]);
  });

  it("follows a chain of popups back to the tracked tab", async () => {
    const targets = [
      page("T1", "https://a.example/"),
      page("P1", "https://b.example/", { openerId: "T1" }),
      page("P2", "https://c.example/", { openerId: "P1" }),
      page("P3", "https://d.example/", { openerId: "P2" }),
    ];

    expect(await listTabIds(targets, contextless(["T1"]))).toEqual([
      "T1",
      "P1",
      "P2",
      "P3",
    ]);
  });

  it("still hides tabs that belong to no tracked tab", async () => {
    const targets = [
      page("T1", "https://a.example/"),
      page("U1", "https://unrelated.example/"),
      page("U2", "https://child.example/", { openerId: "U1" }),
    ];

    expect(await listTabIds(targets, contextless(["T1"]))).toEqual(["T1"]);
  });

  it("does not hang on an opener cycle", async () => {
    const targets = [
      page("T1", "https://a.example/"),
      page("A", "https://x.example/", { openerId: "B" }),
      page("B", "https://y.example/", { openerId: "A" }),
    ];

    expect(await listTabIds(targets, contextless(["T1"]))).toEqual(["T1"]);
  });

  it("ignores an opener id that points at nothing", async () => {
    const targets = [
      page("T1", "https://a.example/"),
      page("P9", "https://z.example/", { openerId: "GONE" }),
    ];

    expect(await listTabIds(targets, contextless(["T1"]))).toEqual(["T1"]);
  });

  it("marks the first listed tab active when nothing was activated", async () => {
    const targets = [
      page("T1", "https://a.example/"),
      page("P1", "https://b.example/", { openerId: "T1" }),
    ];
    // @ts-ignore — runtime .mjs is excluded from tsconfig
    const { createTabsApi } = await import("../runtime/ego-linux/src/tabs.mjs");
    const api = createTabsApi(fakeCdp(targets) as never, {
      getScope: async () => contextless(["T1"]) as never,
    });
    const { tabs } = (await api.listTabs()) as {
      tabs: Array<{ targetId: string; active: boolean }>;
    };

    expect(tabs.map((tab) => tab.active)).toEqual([true, false]);
  });
});

describe("listTabs scoping in a context-backed space", () => {
  it("keeps context membership authoritative, popups included", async () => {
    const targets = [
      page("T1", "https://a.example/", { browserContextId: "CTX" }),
      page("P1", "https://b.example/", { openerId: "T1", browserContextId: "CTX" }),
      page("X1", "https://other.example/", { browserContextId: "OTHER" }),
    ];
    const scope = { browserContextId: "CTX", targetIds: new Set(["T1"]) };

    expect(await listTabIds(targets, scope)).toEqual(["T1", "P1"]);
  });
});

describe("listTabs without a scope", () => {
  it("lists every page target", async () => {
    const targets = [
      page("T1", "https://a.example/"),
      page("P1", "https://b.example/"),
    ];

    expect(await listTabIds(targets, null)).toEqual(["T1", "P1"]);
  });
});
