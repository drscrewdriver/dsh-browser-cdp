/**
 * The orphan sweep must spare tabs a space's own page opened.
 *
 * selectOrphans() closes page targets no space claims (issue #67) after a grace
 * period. A popup is claimed by nobody — it is never in `targetIds` — so the
 * sweep used to close the agent's own brand-new tab two minutes in, right after
 * listTabs() had been told to ignore it as well.
 *
 * The opener chain fixes both halves: a page that descends from a claimed tab is
 * that tab's work. Tabs with no opener (a person's own tab, crash-restore
 * residue) keep the behaviour #67 introduced.
 */
import { describe, expect, it } from "vitest";

type LiveTarget = { targetId: string; url?: string; openerId?: string };

const GRACE = 120_000;
const NOW = 1_000_000;

const page = (
  targetId: string,
  url: string,
  openerId?: string,
): [string, LiveTarget] => [targetId, { targetId, url, openerId }];

const live = (entries: Array<[string, LiveTarget]>) => new Map(entries);
const spaces = [{ targetIds: ["T1"] }];

async function sweep(
  targets: Map<string, LiveTarget>,
  seenAt: Record<string, number>,
  at: number,
) {
  // @ts-ignore — runtime .mjs is excluded from tsconfig
  const { selectOrphans } = await import("../runtime/ego-linux/src/task-spaces.mjs");
  return selectOrphans(targets as never, spaces as never, seenAt, at, GRACE) as {
    orphans: string[];
    next: Record<string, number>;
  };
}

/**
 * Two-phase sweep: reconcile() records a newly unclaimed target on the first
 * pass and closes it only once it has outlived the grace, so a single call can
 * never close anything.
 */
async function sweepTwice(targets: Map<string, LiveTarget>) {
  const first = await sweep(targets, {}, NOW);
  const second = await sweep(targets, first.next, NOW + GRACE + 1);
  return { first, second };
}

describe("selectOrphans", () => {
  it("never treats a claimed tab as an orphan", async () => {
    const result = await sweep(live([page("T1", "https://a.example/")]), {}, NOW);

    expect(result.orphans).toEqual([]);
    expect(result.next).toEqual({});
  });

  it("closes an unclaimed tab with no opener, after the grace", async () => {
    const targets = live([
      page("T1", "https://a.example/"),
      page("U1", "https://unrelated.example/"),
    ]);
    const { first, second } = await sweepTwice(targets);

    expect(first.orphans).toEqual([]);
    expect(first.next.U1).toBe(NOW);
    expect(second.orphans).toEqual(["U1"]);
  });

  it("spares a tab the claimed tab opened", async () => {
    const targets = live([
      page("T1", "https://a.example/"),
      page("P1", "https://b.example/", "T1"),
    ]);
    const { first, second } = await sweepTwice(targets);

    expect(first.orphans).toEqual([]);
    expect(first.next.P1).toBeUndefined();
    expect(second.orphans).toEqual([]);
  });

  it("spares a whole chain of popups", async () => {
    const targets = live([
      page("T1", "https://a.example/"),
      page("P1", "https://b.example/", "T1"),
      page("P2", "https://c.example/", "P1"),
      page("P3", "https://d.example/", "P2"),
    ]);

    expect((await sweepTwice(targets)).second.orphans).toEqual([]);
  });

  it("still closes a popup whose opener is unclaimed", async () => {
    const targets = live([
      page("T1", "https://a.example/"),
      page("U1", "https://x.example/"),
      page("U2", "https://y.example/", "U1"),
    ]);

    expect((await sweepTwice(targets)).second.orphans).toEqual(["U1", "U2"]);
  });

  it("skips blank and browser-internal pages", async () => {
    const targets = live([
      page("T1", "https://a.example/"),
      page("B1", "about:blank", "T1"),
      page("C1", "chrome://settings"),
    ]);

    expect((await sweepTwice(targets)).second.orphans).toEqual([]);
  });

  it("terminates on an opener cycle", async () => {
    const targets = live([
      page("T1", "https://a.example/"),
      page("A", "https://a.cn/", "B"),
      page("B", "https://b.cn/", "A"),
    ]);

    expect((await sweepTwice(targets)).second.orphans).toEqual(["A", "B"]);
  });

  it("treats an opener id that points at nothing as unclaimed", async () => {
    const targets = live([
      page("T1", "https://a.example/"),
      page("P9", "https://z.example/", "GONE"),
    ]);

    expect((await sweepTwice(targets)).second.orphans).toEqual(["P9"]);
  });
});
