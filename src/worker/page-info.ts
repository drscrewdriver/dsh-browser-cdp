// page-info.ts -- the bcdp_page_info heredoc, as a function so its SHAPE can be asserted.
//
// WHY IT IS NOT INLINE IN index.ts ANY MORE: the result grew a field (`needsHuman`) that changes what the
// model does next, and an inline template string can only be reviewed by reading the source. As a
// function, a test can generate the script and prove that the old fields survived and the new one is
// derived from the probe -- a revert to the inline string fails that test instead of shipping silently.
//
// `needsHuman` is computed IN THE PAGE (one expression, no second round-trip) and is purely additive:
// `page` and `humanCheck` keep their exact shapes, so every existing reader keeps working.

/**
 * Compose the script.
 * @param prefix    `useSpace(...)` + `ensureRealTab()` -- the runtime-specific head the caller owns.
 * @param sentinel  Marker the CLI prints before the JSON payload.
 * @param probe     The human-check probe expression (usually HUMAN_CHECK_PROBE).
 */
export function pageInfoScript(prefix: string, sentinel: string, probe: string): string {
  return prefix +
    `const pginfo = await page.info()\n` +
    `let __hc = null\n` +
    `try { __hc = await page.evaluate(${probe}).catch(() => null); } catch { __hc = null }\n` +
    // The consequence, next to the evidence: a wall means a PERSON has to act before the page moves on.
    // A report only -- the call succeeds and the agent is not paused or gated by it.
    `const __needsHuman = !!(__hc && __hc.detected === true)\n` +
    // The command, not the deed: `canPromote` names the argument that WOULD help, and nothing else.
    // The tool never promotes by itself (T13) -- a report that acted would take the next step away from
    // the agent, which is the one thing `needsHuman` exists not to do.
    `console.log('${sentinel}' + JSON.stringify({ ok: true, page: pginfo, humanCheck: __hc, needsHuman: __needsHuman, canPromote: __needsHuman ? 'headed' : null }))\n`
}
