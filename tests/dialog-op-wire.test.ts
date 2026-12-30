// dialog-op-wire.test.ts -- the scenario runner has to be REACHABLE, or it is a library nobody calls.
//
// WHY A SOURCE-LEVEL TEST. `bcdp_space op=dialog` lives inside the tool table's `hostExecute`, which needs
// a browser subprocess to run. What can be pinned without one is the wiring, and the wiring is where this
// feature silently dies: a parameter the model cannot see, a branch that is never reached because
// `op !== 'window'`, or a sidecar that outlives the call. Each link is asserted separately so a break
// names its own byte.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const INDEX = readFileSync(fileURLToPath(new URL('../src/index.ts', import.meta.url)), 'utf8')

describe('bcdp_space op=dialog', () => {
  it('is declared in the op vocabulary the model reads', () => {
    expect(INDEX).toContain('open|close|list|handoff|takeover|window|dialog|extensions.')
  })

  it('declares the scenario parameter, because an undiscoverable op is an unusable one', () => {
    expect(INDEX).toMatch(/scenario: \{\s*type: 'string',\s*description: 'op=dialog: open-picker/)
  })

  it('reaches the runner BEFORE the script path, so no page script is built for it', () => {
    // The branch sits above `if (op !== 'window') return undefined`; below it, every dialog call would
    // fall through to the ego script builder and try to drive the page instead of the dialog.
    const branch = INDEX.indexOf("if (op === 'dialog')")
    const fallthrough = INDEX.indexOf("if (op !== 'window') return undefined")
    expect(branch).toBeGreaterThan(0)
    expect(fallthrough).toBeGreaterThan(branch)
  })

  it('closes the sidecar on every path, including a refusal', () => {
    // `finally`, not "at the end": a throw inside the runner must not leak a child process holding the
    // desktop door open for the rest of the session.
    const branch = INDEX.indexOf("if (op === 'dialog')")
    expect(branch).toBeGreaterThan(0)
    const end = INDEX.indexOf("if (op !== 'window') return undefined", branch)
    expect(end).toBeGreaterThan(branch)
    const body = INDEX.slice(branch, end)
    expect(body).toContain('finally')
    expect(body).toContain('support.close()')
    // the new orchestrator is wired through the same branch (not a page script)
    expect(body).toContain('runNativeDialog(')
    expect(body).toContain('createNativeDialogPagePort(evaluate, trustedClick)')
  })

  it('evaluates page scripts through the SAME runner the other tools use', () => {
    expect(INDEX).toContain('await page.evaluate(')
    expect(INDEX).toContain('runEgoScript(ctx.subprocess, body, exec, cfg, 20_000)')
  })

  it('does not let the dialog path swallow a page failure as a dialog result', () => {
    // A failed page evaluation must throw so the runner reports trigger_failed -- not return a value the
    // proof step would read as "the page said yes".
    expect(INDEX).toContain("if (!r.ok) throw new Error(r.error ?? 'the page evaluation failed')")
  })
})
