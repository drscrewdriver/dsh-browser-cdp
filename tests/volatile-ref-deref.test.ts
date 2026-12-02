/**
 * Volatile refs must be unwrapped before the settings card renders them.
 *
 * Reported: the proxy group editor showed an empty list and rejected every write
 * ("写入失败，宿主拒绝了这次修改") on a profile whose `cordis.patch.yml` clearly
 * contained `proxyGroup: [http://127.0.0.1:30987]`. The same profile's connection
 * targets block was also empty.
 *
 * Root cause: on the NATIVE track (`configForms.get(ns)` — the rc.1+ hosts) a
 * `.volatile()` field reaches the card as a live ref `{ get() }`, not as its
 * contents. 0.1.7+ delivers volatile-only edits that way so the plugin does not
 * remount. The card rendered those refs directly, so:
 *   - `Array.isArray(ref)` → false → the proxy list rendered empty;
 *   - an object is always truthy → booleans/switches rendered as on;
 *   - clicking "add" then committed `[]` (built from the failed read) over the
 *     real stored value, which the host rejected as a no-op write.
 *
 * The bridge track already reshaped its descriptor; `derefConfigRecord` is the
 * native-track counterpart. These tests pin the exact shapes the host produces.
 */
import { describe, it, expect } from 'vitest'

import { derefConfigRecord, derefVolatile, proxyRowsOf } from '../src/client/proxy-locale.ts'

/** A live ref exactly as 0.1.7+ hands it to the client. */
function ref<T>(value: T): { get(): T } {
  return { get: () => value }
}

describe('derefVolatile', () => {
  it('unwraps a ref to its current value', () => {
    expect(derefVolatile(ref(['http://127.0.0.1:30987']))).toEqual(['http://127.0.0.1:30987'])
    expect(derefVolatile(ref(true))).toBe(true)
    expect(derefVolatile(ref('auto'))).toBe('auto')
  })

  it('passes a plain value through untouched', () => {
    const arr = ['a']
    expect(derefVolatile(arr)).toBe(arr)
    expect(derefVolatile('headed')).toBe('headed')
    expect(derefVolatile(undefined)).toBeUndefined()
    expect(derefVolatile(null)).toBeNull()
  })

  it('treats a ref that throws on read as absent instead of crashing the card', () => {
    const broken = { get(): never { throw new Error('revoked') } }
    expect(derefVolatile(broken)).toBeUndefined()
  })

  it('does not confuse a plain object with a ref', () => {
    const plain = { get: 'not-a-function' }
    expect(derefVolatile(plain)).toBe(plain)
  })
})

describe('derefConfigRecord: the whole card payload at once', () => {
  it('unwraps every volatile field, leaving plain ones alone', () => {
    const snapshot = {
      proxyGroup: ref(['http://127.0.0.1:30987']),
      proxyMode: ref('auto'),
      localHeadless: ref('headless'),
      autoHeadedOnHuman: ref(true),
      links: ref([{ id: 'l1' }]),
      cdpProbeTimeoutMs: 2000,
      chromePath: 'C:\\chrome.exe',
    }
    const plain = derefConfigRecord(snapshot)
    expect(plain.proxyGroup).toEqual(['http://127.0.0.1:30987'])
    expect(plain.proxyMode).toBe('auto')
    expect(plain.localHeadless).toBe('headless')
    expect(plain.autoHeadedOnHuman).toBe(true)
    expect(plain.links).toEqual([{ id: 'l1' }])
    expect(plain.cdpProbeTimeoutMs).toBe(2000)
    expect(plain.chromePath).toBe('C:\\chrome.exe')
  })

  it('is a no-op for a bridge-track snapshot that is already plain', () => {
    const already = { proxyGroup: ['http://a:1'], proxyMode: 'proxy' }
    expect(derefConfigRecord(already)).toEqual(already)
  })

  it('keeps the boolean false visible (an object ref would read as truthy)', () => {
    // This is the failure that made switches look "on" regardless of the value.
    const plain = derefConfigRecord({ autoHeadedOnHuman: ref(false) })
    expect(plain.autoHeadedOnHuman).toBe(false)
    expect(Boolean(plain.autoHeadedOnHuman)).toBe(false)
  })
})

describe('proxyRowsOf follows the same rule (this is what rendered empty)', () => {
  it('reads a stored group out of a ref', () => {
    expect(proxyRowsOf(ref(['http://127.0.0.1:30987']))).toEqual(['http://127.0.0.1:30987'])
  })

  it('still normalises, de-dupes and trims plain arrays', () => {
    expect(proxyRowsOf([' http://a:1 ', 'http://a:1', ''])).toEqual(['http://a:1'])
  })

  it('returns empty for genuine junk, ref or not', () => {
    expect(proxyRowsOf(ref({ not: 'an array' }))).toEqual([])
    expect(proxyRowsOf('nope')).toEqual([])
    expect(proxyRowsOf(undefined)).toEqual([])
  })
})
