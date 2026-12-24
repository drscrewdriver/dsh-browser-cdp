import { describe, expect, it } from "vitest";
import { resolveWorkspacePicksDir, type WorkspaceRegistryLike } from "../src/workspace-dir.ts";

describe("workspace picks directory", () => {
  it("uses the legacy Workspace.path on pre-0.4 hosts", () => {
    const registry: WorkspaceRegistryLike = {
      list: () => [
        { sessionIds: ["other"], path: "/work/other" },
        { sessionIds: ["mine"], path: "/work/project" },
      ],
    };
    expect(resolveWorkspacePicksDir(registry, "mine")).toBe("/work/project/picks");
  });

  it("reads the default environment main directory on DSH 0.4", () => {
    const requested: string[] = [];
    const registry: WorkspaceRegistryLike = {
      list: () => [
        { sessionIds: ["other"], defaultEnvironmentId: "env-other" },
        { sessionIds: ["mine"], defaultEnvironmentId: "env-mine" },
      ],
      environments: {
        mainDirectory: (id) => {
          requested.push(id);
          return id === "env-mine" ? "/work/project" : "/work/other";
        },
      },
    };
    expect(resolveWorkspacePicksDir(registry, "mine")).toBe("/work/project/picks");
    expect(requested).toEqual(["env-mine"]);
  });

  it("falls back to the only workspace and refuses to guess between several", () => {
    const environments = { mainDirectory: (id: string) => `/work/${id}` };
    const one: WorkspaceRegistryLike = {
      list: () => [{ sessionIds: [], defaultEnvironmentId: "only" }],
      environments,
    };
    expect(resolveWorkspacePicksDir(one, "unknown-session")).toBe("/work/only/picks");
    expect(resolveWorkspacePicksDir(one, undefined)).toBe("/work/only/picks");

    const many: WorkspaceRegistryLike = {
      list: () => [
        { sessionIds: [], defaultEnvironmentId: "one" },
        { sessionIds: [], defaultEnvironmentId: "two" },
      ],
      environments,
    };
    expect(resolveWorkspacePicksDir(many, undefined)).toBeUndefined();
    expect(resolveWorkspacePicksDir(many, "unknown-session")).toBeUndefined();
  });

  it("returns undefined instead of throwing when the environment lookup fails", () => {
    const registry: WorkspaceRegistryLike = {
      list: () => [{ sessionIds: ["mine"], defaultEnvironmentId: "missing" }],
      environments: {
        mainDirectory: () => {
          throw new Error("EnvironmentUnknownError");
        },
      },
    };
    expect(resolveWorkspacePicksDir(registry, "mine")).toBeUndefined();
  });
});
