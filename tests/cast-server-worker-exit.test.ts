import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/cast-server.ts', import.meta.url), 'utf8')

describe('cast-server worker early exit (#108)', () => {
  // Trojan assertions: reverting the fix restores the swallowed exit signal
  // and the unbounded loop, and both tests go red.
  it('observes worker exit via finally instead of swallowing it with catch', () => {
    expect(src).not.toContain('handle.done.catch(() => null)')
    expect(src).toContain('let workerExited = false')
    expect(src).toContain('handle.done.finally(() => { workerExited = true }).catch(() => null)')
  })

  it('breaks the port-poll loop as soon as the worker has exited', () => {
    expect(src).toContain('while (!workerExited && Date.now() < deadline)')
    expect(src).not.toContain('while (Date.now() < deadline)')
  })

  it('keeps the failure path returning null', () => {
    expect(src).toContain('return null')
  })
})
