/**
 * Workspace directory resolution shared by the picks gateway.
 *
 * Workspace v3 removed `Workspace.path`; the main directory is derived from the
 * default environment (`workspaceRegistry.environments.mainDirectory(id)`).
 * Old hosts still expose a non-empty `path`, which stays authoritative.
 */
export interface WorkspaceLike {
  path?: string
  defaultEnvironmentId?: string
  sessionIds: readonly string[]
}

export interface WorkspaceRegistryLike {
  list(): readonly WorkspaceLike[]
  environments?: {
    mainDirectory?(id: string): string
  }
}

/** Return the workspace's main directory, or undefined when neither source yields one. */
export function workspaceMainDirectory(
  registry: WorkspaceRegistryLike | undefined,
  workspace: WorkspaceLike,
): string | undefined {
  if (typeof workspace.path === 'string' && workspace.path !== '') return workspace.path
  const id = workspace.defaultEnvironmentId
  if (typeof id !== 'string' || id === '') return undefined
  try {
    const dir = registry?.environments?.mainDirectory?.(id)
    return typeof dir === 'string' && dir !== '' ? dir : undefined
  } catch {
    return undefined
  }
}
