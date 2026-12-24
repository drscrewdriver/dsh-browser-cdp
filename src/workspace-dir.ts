/** Resolve the per-Session picks directory across DSH 0.3 and 0.4 workspace shapes. */

export interface WorkspaceLike {
  readonly sessionIds: readonly string[]
  /** Pre-0.4 Workspace.path (removed in 0.4). */
  readonly path?: string
  /** DSH 0.4: identifies the workspace's default environment. */
  readonly defaultEnvironmentId?: string
}

export interface WorkspaceRegistryLike {
  list(): readonly WorkspaceLike[] | undefined
  /** DSH 0.4 environment store; absent on older hosts. */
  readonly environments?: {
    mainDirectory(id: string): string
  }
}

/**
 * Return `<workspace>/picks` for the Session's workspace (or the only workspace).
 * DSH 0.4 removed Workspace.path; its directory now comes from the workspace's
 * default environment. Keep the legacy path first so older hosts stay supported.
 */
export function resolveWorkspacePicksDir(
  registry: WorkspaceRegistryLike,
  sessionId: string | undefined,
): string | undefined {
  let workspaces: readonly WorkspaceLike[] | undefined
  try {
    workspaces = registry.list() ?? []
  } catch {
    return undefined
  }

  const directoryOf = (workspace: WorkspaceLike): string | undefined => {
    if (typeof workspace.path === "string" && workspace.path !== "") return workspace.path
    if (typeof workspace.defaultEnvironmentId !== "string" || workspace.defaultEnvironmentId === "") return undefined
    try {
      return registry.environments?.mainDirectory(workspace.defaultEnvironmentId)
    } catch {
      return undefined
    }
  }
  const picksOf = (workspace: WorkspaceLike): string | undefined => {
    const directory = directoryOf(workspace)
    return directory === undefined ? undefined : `${directory}/picks`
  }

  const owned = sessionId === undefined
    ? undefined
    : workspaces.find((workspace) => workspace.sessionIds.includes(sessionId))
  if (owned !== undefined) return picksOf(owned)
  if (workspaces.length === 1) return picksOf(workspaces[0]!)
  return undefined
}
