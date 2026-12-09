/**
 * Type declarations for occlusion-policy.mjs.
 *
 * Sibling declaration, same precedent as dialog-policy.d.mts and
 * screenshot-clip.d.mts: the runtime ships plain ESM `.mjs`, and
 * `tests/occlusion-policy.test.ts` needs types for it under tsconfig's tests/
 * scope (TS7016 otherwise).
 */
export const ALLOW_OCCLUDED_CLICK_ENV: string

export const OCCLUDED_TARGET_TAG: string

/** Minimal shape of the page-side hit-test result. */
export interface HitTestProbe {
  reachable?: unknown
  point?: { x?: number; y?: number }
  top?: {
    tag?: string
    id?: string | null
    cls?: string
    role?: string | null
    ariaModal?: string | null
  } | null
  stack?: unknown[]
}

export type HitTestVerdict = 'reachable' | 'occluded' | 'unknown'

export interface OcclusionError extends Error {
  code: 'occluded'
  blocker: HitTestProbe['top']
  stackTop: unknown[]
}

export function occlusionProbeSelector(
  target: unknown,
  options?: { force?: boolean },
  env?: Record<string, string | undefined>,
): string | null

export function classifyHitTest(probe: HitTestProbe | null | undefined): HitTestVerdict

export function describeOccluder(top: HitTestProbe['top'] | undefined): string

export function buildOcclusionMessage(selector: string, probe?: HitTestProbe): string

export function buildOcclusionError(selector: string, probe?: HitTestProbe): OcclusionError
