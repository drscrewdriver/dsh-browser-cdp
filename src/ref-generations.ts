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
  /**
   * The rendered line for each element, keyed by backendNodeId. R3 needs it to
   * answer "did this element CHANGE" — the anchor set alone can only say
   * added/removed, because a node that stayed in place keeps its id while its
   * text, value or checked state moves on.
   */
  lines: Map<number, string>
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
export function remember(
  snapId: string,
  backendNodeIds: Iterable<number>,
  lines?: Map<number, string>,
): Generation {
  const ids = new Set<number>()
  const anchors = new Set<string>()
  for (const id of backendNodeIds) {
    if (!Number.isFinite(id)) continue
    ids.add(id)
    anchors.add(anchorFor(snapId, id))
  }
  const generation: Generation = { snapId, anchors, backendNodeIds: ids, lines: lines ?? new Map() }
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

/**
 * R3 — what changed between a generation and the one that replaced it.
 *
 * Counting is by backendNodeId, and "changed" is a LINE comparison, not an id
 * comparison: an element that keeps its node id but changes its text, value or
 * checked state is exactly the thing a reader needs to see, and the anchor set
 * by itself reports it as unchanged.
 *
 * `unchanged` is a count, not a list: the whole point is to stop re-sending a
 * tree that did not move.
 */
export interface GenerationDelta {
  sinceSnapId: string
  snapId: string
  added: { backendNodeId: number; line: string }[]
  removed: { backendNodeId: number; line: string }[]
  changed: { backendNodeId: number; before: string; after: string }[]
  unchanged: number
}

export function deltaBetween(sinceSnapId: string, current: Generation): GenerationDelta | null {
  const before = generations.find((entry) => entry.snapId === sinceSnapId)
  if (!before) return null
  const added: GenerationDelta["added"] = []
  const removed: GenerationDelta["removed"] = []
  const changed: GenerationDelta["changed"] = []
  let unchanged = 0
  for (const [id, line] of current.lines) {
    if (!before.lines.has(id)) {
      added.push({ backendNodeId: id, line })
      continue
    }
    const previous = before.lines.get(id) ?? ""
    if (previous === line) {
      unchanged += 1
    } else {
      changed.push({ backendNodeId: id, before: previous, after: line })
    }
  }
  for (const [id, line] of before.lines) {
    if (!current.lines.has(id)) removed.push({ backendNodeId: id, line })
  }
  return { sinceSnapId, snapId: current.snapId, added, removed, changed, unchanged }
}

/**
 * Render a delta as the text the model reads.
 *
 * Three lines maximum when nothing moved, and only the changed rows otherwise:
 * the entire reason for this feature is that the previous tree was already paid
 * for once and does not need paying for again.
 */
export function renderDelta(delta: GenerationDelta): string {
  const head = `delta since ${delta.sinceSnapId} -> ${delta.snapId}: ` +
    `+${delta.added.length} added, -${delta.removed.length} removed, ` +
    `~${delta.changed.length} changed, ${delta.unchanged} unchanged`
  if (delta.added.length === 0 && delta.removed.length === 0 && delta.changed.length === 0) {
    return `${head}\nno changes since ${delta.sinceSnapId}`
  }
  const rows: string[] = [head]
  for (const entry of delta.added) rows.push(`+ ${entry.line}`)
  for (const entry of delta.removed) rows.push(`- ${entry.line}`)
  for (const entry of delta.changed) rows.push(`~ ${entry.before}  =>  ${entry.after}`)
  return rows.join("\n")
}

/** Test seam: forget everything. */
export function resetGenerations(): void {
  generations.length = 0
  sequence = 0
}
