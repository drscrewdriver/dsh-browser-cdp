// dsh-browser-cdp#58 — FIFO per-key async mutex contract.
import { describe, it, expect } from 'vitest'
import { withSlotLock } from '../src/slot-lock.ts'

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void
  const promise = new Promise<void>((done) => { resolve = done })
  return { promise, resolve }
}

describe('withSlotLock', () => {
  it('serializes tasks sharing one key in FIFO order', async () => {
    const order: string[] = []
    const gate = deferred()
    const first = withSlotLock('slot-a', async () => {
      order.push('first:start')
      await gate.promise
      order.push('first:end')
      return 1
    })
    const second = withSlotLock('slot-a', async () => {
      order.push('second:start')
      return 2
    })

    await Promise.resolve()
    expect(order).toEqual(['first:start'])
    gate.resolve()
    await expect(first).resolves.toBe(1)
    await expect(second).resolves.toBe(2)
    expect(order).toEqual(['first:start', 'first:end', 'second:start'])
  })

  it('runs different keys independently while the first key is still held', async () => {
    const gate = deferred()
    let markStarted!: () => void
    const started = new Promise<void>((done) => { markStarted = done })
    const held = withSlotLock('slot-held', async () => {
      markStarted()
      await gate.promise
      return 'held-done'
    })
    await started

    await expect(withSlotLock('slot-free', async () => 'free-done')).resolves.toBe('free-done')
    gate.resolve()
    await expect(held).resolves.toBe('held-done')
  })

  it('keeps the queue usable after a task rejects', async () => {
    const failing = withSlotLock('slot-error', async () => {
      throw new Error('boom')
    })
    const following = withSlotLock('slot-error', async () => 'still-runs')

    await expect(failing).rejects.toThrow('boom')
    await expect(following).resolves.toBe('still-runs')
  })
})
