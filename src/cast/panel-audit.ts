// panel-audit.ts -- one JSONL line per hand-operation action in the observation panel.
//
// WHY THE CODE LIVES HERE AND THE FILE DOES NOT GET SHARED WITH wpm. The sibling desktop plugin
// already writes `%LOCALAPPDATA%\wpm\audit.log`; two processes appending to one file without a lock
// interleave and produce broken lines, and a broken line is worse than a missing one because a
// reader cannot tell corruption from a refusal. So the two write their own files and agree only on
// the FIELD NAMES below (docs/handoff-contract.md owns the vocabulary).
//
// WHAT IS DELIBERATELY NOT HERE: the typed text, the clicked label's full text, clipboard contents.
// The line carries lengths (`payloadLen`) and a truncated target, which is what an incident review
// needs; a log that copies user input is a second copy of their data with a longer lifetime.
//
// WHY EVERY FAILURE IS NON-FATAL: the audit is a record of an action that already happened. If the
// disk is full or the directory is read-only, the action still stands and the caller learns there is
// no record via `audit: "unlogged"`. Refusing the panel action because logging failed would let a
// logging bug become a usability outage.

import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path'
import { pluginCacheRoot } from '../dsh-home.ts';

/** The field set the two plugins agree on. Additive changes only; readers must tolerate unknown keys. */
export interface PanelAuditEntry {
  /** Epoch milliseconds. Filled by the writer so callers never format a timestamp themselves. */
  ts?: number;
  /** `human` for a panel click; `agent` for a tool call that went through the panel path. */
  actor: 'human' | 'agent';
  /** Logical surface, e.g. `bcdp_click`. Never a command line. */
  tool: string;
  /** The operation, e.g. `click`, `scroll`, `type`, `tab`. */
  action: string;
  /** Disturbance level the operation was admitted at, when one was decided. */
  level?: number | null;
  /** Which door served it (`cdp`, `window`, `uia`, `none`). */
  door?: string | null;
  /** What the engine could prove afterwards (`applied`, `unverified`, ...). */
  effect?: string | null;
  /** A truncated description of the target (label / selector / tab id). Never user content. */
  target?: string;
  /** The refusal code or short reason, when the action did not happen. */
  reason?: string;
  /** How many characters/BYTES the action carried. The content itself is never logged. */
  payloadLen?: number;
}

export interface PanelAuditDeps {
  /** Directory override (tests). */
  dir?: string;
  /** Clock override (tests). */
  now?: () => number;
  /** fs seam (tests): must behave like appendFileSync. */
  append?: (file: string, text: string) => void;
  /** fs seam (tests): must behave like mkdirSync with `recursive: true`. */
  mkdir?: (dir: string) => void;
}

/** Longest `target` the log keeps; longer values are marked, not silently shortened. */
export const TARGET_MAX = 120;
/** Longest `reason` the log keeps. */
export const REASON_MAX = 240;

/**
 * The file this plugin owns. It sits beside the launcher cache (`launcher.json`, the browser
 * binaries) because that directory is already the plugin's state root; no new convention is
 * invented for the log.
 */
export function panelAuditPath(home?: string): string {
  // An explicit `home` is the OS home and keeps its historical layout; the
  // default follows `$DSH_HOME` (blank = unset) like every other plugin state.
  if (home !== undefined) return join(home, '.dsh', 'cache', 'dsh-browser-cdp', 'panel-audit.log');
  return join(pluginCacheRoot(), 'panel-audit.log');
}

/** Truncate with an explicit marker so a reader can tell "short value" from "cut value". */
function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

/**
 * Build the one line. Pure and deterministic given `now`, which is what lets the test assert the
 * exact bytes rather than a regex.
 */
export function auditLine(entry: PanelAuditEntry, now: number = Date.now()): string {
  const record: Record<string, unknown> = {
    ts: entry.ts ?? now,
    actor: entry.actor === 'agent' ? 'agent' : 'human',
    tool: clip(String(entry.tool ?? ''), 60),
    action: clip(String(entry.action ?? ''), 40),
  };
  if (entry.level !== undefined) record.level = entry.level;
  if (entry.door !== undefined) record.door = entry.door;
  if (entry.effect !== undefined) record.effect = entry.effect;
  if (entry.target !== undefined) record.target = clip(String(entry.target), TARGET_MAX);
  if (entry.reason !== undefined) record.reason = clip(String(entry.reason), REASON_MAX);
  if (entry.payloadLen !== undefined) record.payloadLen = Math.max(0, Math.trunc(Number(entry.payloadLen) || 0));
  // Stable key order: ts/actor/tool/action/level/door/effect/target/reason/payloadLen. JSON.stringify
  // preserves insertion order, and a stable order is what makes a diff of two logs readable.
  return JSON.stringify(record);
}

/**
 * Append one line. Never throws and never blocks on a caller's decision:
 *   { ok: true }                 the line is on disk;
 *   { ok: false, unlogged: true } no record exists, and the result must say so.
 */
export function appendPanelAudit(
  entry: PanelAuditEntry,
  deps: PanelAuditDeps = {},
): { ok: true; file: string } | { ok: false; unlogged: true; file: string; error: string } {
  const file = deps.dir ? join(deps.dir, 'panel-audit.log') : panelAuditPath();
  const append = deps.append ?? ((f: string, text: string) => appendFileSync(f, text, 'utf8'));
  const mkdir = deps.mkdir ?? ((d: string) => { mkdirSync(d, { recursive: true }); });
  let line: string;
  try {
    line = auditLine(entry, deps.now ? deps.now() : Date.now()) + '\n';
  } catch (err) {
    return { ok: false, unlogged: true, file, error: String((err as Error)?.message ?? err) };
  }
  try {
    mkdir(dirname(file));
    append(file, line);
    return { ok: true, file };
  } catch (err) {
    return { ok: false, unlogged: true, file, error: String((err as Error)?.message ?? err) };
  }
}

/**
 * The narrow view a tool result needs: never the path, never the error text (a host path can leak
 * a user name into a model context for no benefit), only whether the line exists.
 */
export function auditOutcome(result: ReturnType<typeof appendPanelAudit>): 'logged' | 'unlogged' {
  return result.ok ? 'logged' : 'unlogged';
}
