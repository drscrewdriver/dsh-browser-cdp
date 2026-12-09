/**
 * Pointer-occlusion policy for the browser harness — pure, side-effect free.
 *
 * WHY this file exists: `Input.dispatchMouseEvent` addresses the viewport, not
 * the element. When a fixed overlay covers the click point, the dispatch still
 * succeeds, the overlay receives the event, and the caller sees success with no
 * state change — a false positive that costs far more than a failure, because
 * the agent goes on to reason about a page that never received the click (a
 * login modal over a link is the canonical case).
 *
 * The harness therefore hit-tests the point with `document.elementsFromPoint`
 * before dispatching. This module owns the decision: which targets are probed,
 * how a hit-test result classifies, and what the failure says. Keeping it pure
 * lets `tests/occlusion-policy.test.ts` cover the matrix without a browser, the
 * same precedent as dialog-policy.mjs (issue #28).
 *
 * Imported by `dist/out/index.js` through a relative path. No imports, no I/O,
 * no globals other than the passed-in env.
 */

/**
 * Env escape hatch. A site can legitimately draw a layer above the element it
 * also proxies the click to; the operator opts out globally instead of passing
 * `force` on every call.
 */
export const ALLOW_OCCLUDED_CLICK_ENV = 'BCDP_ALLOW_OCCLUDED_CLICK';

/** Marks the failure so callers can pattern-match it without parsing prose. */
export const OCCLUDED_TARGET_TAG = 'OCCLUDED_TARGET';

/**
 * The selector worth hit-testing, or null when there is nothing to compare.
 *
 * - raw viewport points (`[x, y]` / `{x, y}` / `{selector, x, y}`) have no
 *   element identity, so "covered" is meaningless for them;
 * - `force: true` or the env escape hatch disables the check.
 *
 * @param {unknown} target  The mouse target handed to click().
 * @param {{ force?: boolean }} [options]
 * @param {Record<string, string | undefined>} [env]
 * @returns {string | null}
 */
export function occlusionProbeSelector(target, options = {}, env = process.env) {
  if (options.force === true || env?.[ALLOW_OCCLUDED_CLICK_ENV] === '1') return null;
  if (typeof target === 'string') return target || null;
  if (
    target &&
    typeof target === 'object' &&
    typeof target.selector === 'string' &&
    target.selector &&
    target.x === undefined &&
    target.y === undefined
  ) {
    return target.selector;
  }
  return null;
}

/**
 * Classify a page-side hit-test result.
 *
 * `unknown` must never be treated as `occluded`: a probe that failed (frame
 * detached mid-check, unusual DOM, `elementFromPoint` unavailable) is not
 * evidence that the click would miss, and refusing the click on that basis
 * would break pages that work today.
 *
 * @param {{ reachable?: unknown } | null | undefined} probe
 * @returns {'reachable' | 'occluded' | 'unknown'}
 */
export function classifyHitTest(probe) {
  if (!probe || typeof probe !== 'object') return 'unknown';
  if (probe.reachable === true) return 'reachable';
  if (probe.reachable === false) return 'occluded';
  return 'unknown';
}

/**
 * Human-readable label for the element that received the pointer.
 * @param {{ tag?: string, id?: string | null, cls?: string } | null | undefined} top
 * @returns {string}
 */
export function describeOccluder(top) {
  if (!top || typeof top !== 'object' || !top.tag) return 'another element';
  const id = top.id ? `#${top.id}` : '';
  const cls = top.cls ? `.${top.cls}` : '';
  return `<${top.tag}${id}${cls}>`;
}

/**
 * The failure text. It must be actionable on its own: name the blocker, say
 * why the click would be a no-op, and give both escape hatches.
 *
 * @param {string} selector
 * @param {{ point?: { x?: number, y?: number }, top?: object | null }} probe
 * @returns {string}
 */
export function buildOcclusionMessage(selector, probe) {
  const blocker = describeOccluder(probe?.top);
  const point = probe?.point ?? {};
  const where = `${point.x ?? '?'},${point.y ?? '?'}`;
  return (
    `${OCCLUDED_TARGET_TAG}: ${blocker} covers the click point (${where}) of "${selector}"; ` +
    'the element exists but pointer events reach the overlay, so the click would be a no-op. ' +
    'Dismiss it (Escape, or its own close control) and retry — or pass force:true / ' +
    `set ${ALLOW_OCCLUDED_CLICK_ENV}=1 to dispatch anyway.`
  );
}

/**
 * Build the thrown failure, carrying the structured facts next to the prose so
 * a tool layer can surface `code` / `blocker` without re-parsing the message.
 *
 * @param {string} selector
 * @param {{ point?: object, top?: object | null, stack?: unknown[] }} probe
 * @returns {Error & { code: string, blocker: object | null, stackTop: unknown[] }}
 */
export function buildOcclusionError(selector, probe) {
  const error = /** @type {any} */ (new Error(buildOcclusionMessage(selector, probe)));
  error.code = 'occluded';
  error.blocker = probe?.top ?? null;
  error.stackTop = Array.isArray(probe?.stack) ? probe.stack : [];
  return error;
}
