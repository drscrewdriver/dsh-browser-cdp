/**
 * Serialize operations on one quick-search slot (key = statePathFor(stateDir, key)).
 * FIFO; different keys run independently; a rejected task never poisons its queue.
 */
const tails = new Map<string, Promise<void>>()

export async function withSlotLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = tails.get(key) ?? Promise.resolve()
  let release!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const tail = prev.then(() => gate)
  tails.set(key, tail)
  await prev
  try {
    return await fn()
  } finally {
    release()
    if (tails.get(key) === tail) tails.delete(key)
  }
}
