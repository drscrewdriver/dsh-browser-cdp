/**
 * 1.22.0 — proxy group reordering (drag + ↑/↓ share one path).
 *
 * The group order IS the fallback order, and union-search reads `proxies[0]` as
 * the browser-tier egress, so a reorder is not cosmetic. Two things must hold:
 *
 *   ① `reorderProxyRows` is pure index arithmetic — it can never fabricate or
 *      drop an entry. That matters because `proxyRowsOf` de-duplicates on read:
 *      a reorder that produced a duplicate would silently swallow a row on the
 *      very next render, and the user would watch a proxy disappear.
 *   ② the result survives the read path unchanged, i.e. what is written is
 *      exactly what is shown. The panel writes the whole array in one
 *      `commitField`, so "stored order = display order" is the invariant to pin.
 */
import { describe, it, expect } from 'vitest'

import { reorderProxyRows, proxyRowsOf } from '../src/client/proxy-locale.ts'

const ROWS = ['http://a:1', 'socks5://b:2', 'socks5h://c:3', 'http://d:4']

describe('reorderProxyRows: index arithmetic', () => {
  it('moves the first row past the last (a long move, not a swap)', () => {
    // Drag row 0 onto row 3's lower half → it becomes the last row.
    expect(reorderProxyRows(ROWS, 0, 3, false)).toEqual([
      'socks5://b:2', 'socks5h://c:3', 'http://d:4', 'http://a:1',
    ])
  })

  it('moves the last row above the first', () => {
    expect(reorderProxyRows(ROWS, 3, 0, true)).toEqual([
      'http://d:4', 'http://a:1', 'socks5://b:2', 'socks5h://c:3',
    ])
  })

  it('handles the adjacent cases that ↑/↓ produce', () => {
    // ↓ on row 0: drop onto row 1's lower half.
    expect(reorderProxyRows(ROWS, 0, 1, false)).toEqual([
      'socks5://b:2', 'http://a:1', 'socks5h://c:3', 'http://d:4',
    ])
    // ↑ on row 1: drop onto row 0's upper half.
    expect(reorderProxyRows(ROWS, 1, 0, true)).toEqual([
      'socks5://b:2', 'http://a:1', 'socks5h://c:3', 'http://d:4',
    ])
  })

  it('is a no-op (but a copy) for same-index and out-of-range moves', () => {
    const same = reorderProxyRows(ROWS, 1, 1, true)
    expect(same).toEqual(ROWS)
    // A copy, never the same array: the caller may hand it straight to a write.
    expect(same).not.toBe(ROWS)

    expect(reorderProxyRows(ROWS, -1, 2, true)).toEqual(ROWS)
    expect(reorderProxyRows(ROWS, 0, 99, true)).toEqual(ROWS)
    expect(reorderProxyRows(ROWS, 0.5, 2, true)).toEqual(ROWS)
  })

  it('never changes the length or the multiset of entries', () => {
    for (let from = 0; from < ROWS.length; from += 1) {
      for (let to = 0; to < ROWS.length; to += 1) {
        for (const before of [true, false]) {
          const moved = reorderProxyRows(ROWS, from, to, before)
          expect(moved).toHaveLength(ROWS.length)
          expect([...moved].sort()).toEqual([...ROWS].sort())
        }
      }
    }
  })

  it('treats a socks entry as an ordinary row (no scheme-specific handling)', () => {
    expect(reorderProxyRows(['socks5://a:1', 'http://b:2'], 0, 1, false)).toEqual([
      'http://b:2', 'socks5://a:1',
    ])
  })
})

describe('stored order = display order (the read path must not reorder or drop)', () => {
  it('round-trips every permutation the panel can produce', () => {
    for (let from = 0; from < ROWS.length; from += 1) {
      for (let to = 0; to < ROWS.length; to += 1) {
        for (const before of [true, false]) {
          const written = reorderProxyRows(ROWS, from, to, before)
          // What the panel renders comes from proxyRowsOf, which de-dupes. If the
          // reorder had produced a duplicate, this would come back SHORTER.
          expect(proxyRowsOf(written)).toEqual(written)
        }
      }
    }
  })

  it('union-search reads row 0, so the moved row is what the browser tier gets', () => {
    const written = reorderProxyRows(['http://old:1', 'socks5://new:2'], 1, 0, true)
    expect(written[0]).toBe('socks5://new:2')
  })
})
