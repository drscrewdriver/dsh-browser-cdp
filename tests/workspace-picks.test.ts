import { describe, expect, it } from 'vitest'
import { workspaceMainDirectory, type WorkspaceRegistryLike } from '../src/workspace-picks.ts'

describe('workspaceMainDirectory', () => {
  it('v3: resolves defaultEnvironmentId through environments.mainDirectory when path is absent', () => {
    const calls: string[] = []
    const registry: WorkspaceRegistryLike = {
      list: () => [{ defaultEnvironmentId: 'env-main', sessionIds: ['s1'] }],
      environments: {
        mainDirectory(id) {
          calls.push(id)
          return '/work/project-v3'
        },
      },
    }
    const workspace = registry.list()[0]!
    expect('path' in workspace).toBe(false)
    expect(workspaceMainDirectory(registry, workspace)).toBe('/work/project-v3')
    expect(calls).toEqual(['env-main'])
  })

  it('legacy: non-empty path wins and never calls environments.mainDirectory', () => {
    const registry: WorkspaceRegistryLike = {
      list: () => [{ path: '/work/legacy', defaultEnvironmentId: 'env-other', sessionIds: ['s2'] }],
      environments: {
        mainDirectory() {
          throw new Error('legacy path must win before environment lookup')
        },
      },
    }
    const workspace = registry.list()[0]!
    expect(workspaceMainDirectory(registry, workspace)).toBe('/work/legacy')
    expect(workspaceMainDirectory(undefined, { path: '/work/plain', sessionIds: [] })).toBe('/work/plain')
  })

  it('missing or throwing environments.mainDirectory yields undefined, never a synthetic path', () => {
    const throwing: WorkspaceRegistryLike = {
      list: () => [{ defaultEnvironmentId: 'env-broken', sessionIds: ['s3'] }],
      environments: {
        mainDirectory() {
          throw new Error('environment vanished')
        },
      },
    }
    const broken = throwing.list()[0]!
    expect(workspaceMainDirectory(throwing, broken)).toBeUndefined()
    expect(workspaceMainDirectory(undefined, broken)).toBeUndefined()
    expect(workspaceMainDirectory({ list: () => [] }, broken)).toBeUndefined()
    expect(workspaceMainDirectory(throwing, { path: '', sessionIds: [] })).toBeUndefined()
  })
})
