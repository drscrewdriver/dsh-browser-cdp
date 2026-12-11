/**
 * src/ref-generations.ts — which snapshot a `@N` came from.
 *
 * The read surface has always told callers to prefer `loc=` over `@N` because
 * refs renumber on every snapshot. Nothing ENFORCED that: each bcdp_* call is a
 * fresh subprocess with a fresh in-process ref map, so an `@N` carried over from
 * an older snapshot does not miss — it resolves to whatever element happens to
 * hold that number NOW, and the click lands on the wrong control. A silent
 * wrong-target action is worse than a failure, because everything after it is
 * reasoning built on a false premise.
 *
 * This module is the bookkeeping that makes the failure possible to raise: the
 * host records which backendNodeIds each snapshot produced, keyed by a snapshot
 * id, and keeps the last TWO generations. Two, not one, because the very common
 * pattern is "snapshot, act, snapshot, act" — with capacity 1 every second call
 * would be stale. A third generation is genuinely stale and says so.
 *
 * The generation fingerprint reuses anchorFor()'s `sb-<16hex>`, which is already
 * the codebase's answer to "a name for a node that is scoped to one capture".
 * Only ids are stored: names and roles would double the memory for no benefit,
 * since a stale ref is rejected without ever being described.
 */

import { anchorFor } from './jev/anchors.ts'

/** How many generations stay resolvable. `[0]` current, `[1]` previous. */
export const GENERATION_CAPACITY = 2

export interface Generation {
  snapId: string
  /** `sb-<16hex>` per element, minted from this snapId + backendNodeId. */
  anchors: Set<string>
  /** The raw ids too, so a caller can map an anchor back without rehashing. */
  backendNodeIds: Set<number>
}

/** Newest first. Exported for tests; production code goes through the helpers. */
const generations: Generation[] = []

let sequence = 0

/**
 * Mint a snapshot id. The timestamp keeps ids ordered in a log; the sequence
 * keeps two snapshots inside the same millisecond distinguishable, which a bare
 * timestamp does not.
 */
export function mintSnapId(now: number = Date.now()): string {
  sequence += 1
  return `snap-${now}-${sequence}`
}

/** Record a generation and drop the ones that fell out of the window. */
export function remember(snapId: string, backendNodeIds: Iterable<number>): Generation {
  const ids = new Set<number>()
  const anchors = new Set<string>()
  for (const id of backendNodeIds) {
    if (!Number.isFinite(id)) continue
    ids.add(id)
    anchors.add(anchorFor(snapId, id))
  }
  const generation: Generation = { snapId, anchors, backendNodeIds: ids }
  const existing = generations.findIndex((entry) => entry.snapId === snapId)
  if (existing !== -1) generations.splice(existing, 1)
  generations.unshift(generation)
  generations.length = Math.min(generations.length, GENERATION_CAPACITY)
  return generation
}

/** True when this snapId is the generation the caller just took. */
export function isCurrent(snapId: string): boolean {
  return generations.length > 0 && generations[0]!.snapId === snapId
}

/**
 * True when the snapId is still inside the window (current or previous).
 * Anything older — or anything this process never minted — is stale.
 */
export function isKnown(snapId: string): boolean {
  return generations.some((entry) => entry.snapId === snapId)
}

/** The anchor set of a known generation, or null. */
export function anchorsFor(snapId: string): Set<string> | null {
  return generations.find((entry) => entry.snapId === snapId)?.anchors ?? null
}

/** The previous generation, which is what `sinceSnapId` diffs against. */
export function previousGeneration(): Generation | null {
  return generations[1] ?? null
}

/** Test seam: forget everything. */
export function resetGenerations(): void {
  generations.length = 0
  sequence = 0
}
