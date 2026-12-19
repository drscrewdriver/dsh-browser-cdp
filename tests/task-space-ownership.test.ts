import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

describe("task-space reconciliation by browser ownership", () => {
  let dir: string;
  let stateFile: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "bcdp-task-spaces-"));
    const stateDir = join(dir, "ego-lite-linux");
    await mkdir(stateDir);
    stateFile = join(stateDir, "task-spaces.json");
    vi.stubEnv("XDG_STATE_HOME", dir);
    vi.stubEnv("LOCALAPPDATA", dir);
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  const url = "https://example.test/article";
  const restoredTab = { type: "page", targetId: "fixture-restored", url };
  const unclaimedTab = { type: "page", targetId: "fixture-unclaimed", url: "https://example.test/other" };

  beforeEach(async () => {
    await writeFile(stateFile, JSON.stringify({
      spaces: [{ id: "space", name: "Reading", targetIds: ["gone"], urls: [url] }],
      selectedId: "space",
      orphans: { [unclaimedTab.targetId]: Date.now() - 180_000 },
    }));
  });

  async function reconcile(ownsBrowser: boolean) {
    // @ts-expect-error — vendored runtime .mjs is excluded from tsconfig.
    const { createTaskSpacesApi } = await import("../runtime/ego-linux/src/task-spaces.mjs");
    const call = vi.fn(async (method: string, _params?: { targetId: string }) => {
      if (method === "Target.getTargets") return { targetInfos: [restoredTab, unclaimedTab] };
      return {};
    });
    const api = createTaskSpacesApi({ call }, { ownsBrowser });
    const result = await api.listTaskSpaces();
    return { ...result, call, state: JSON.parse(await readFile(stateFile, "utf8")) };
  }

  it("leaves unclaimed external tabs alone, even when a URL matches an old space", async () => {
    const { taskSpaces, call, state } = await reconcile(false);
    expect(taskSpaces).toEqual([]);
    expect(call.mock.calls).toEqual([["Target.getTargets"]]);
    expect(state.orphans).toEqual({});
    expect(state.closedSpaces).toEqual([]);
  });

  it("still restores spaces and cleans up orphaned tabs on a managed browser", async () => {
    const { taskSpaces, call } = await reconcile(true);
    expect(taskSpaces).toEqual([expect.objectContaining({ name: "Reading" })]);
    expect(call).toHaveBeenCalledWith("Target.closeTarget", { targetId: unclaimedTab.targetId });
    expect(call).not.toHaveBeenCalledWith("Target.closeTarget", { targetId: restoredTab.targetId });
  });
});
