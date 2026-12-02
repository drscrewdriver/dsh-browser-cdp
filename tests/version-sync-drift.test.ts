/**
 * The three version literals must never drift from package.json again.
 *
 * Reported: after seven 1.22.x releases the panel still showed `v1.21.5`. The
 * cause was not a missed edit in one file but a missed TOOL: `scripts/bump.mjs`
 * already exists to move all three literals together (its own header documents
 * the last time this bit us), and the 1.22.x releases drove the bump with an
 * ad-hoc script that only touched package.json / dsh-plugin.json. So:
 *
 *   - `CLIENT_BUILD` stayed 1.21.5 → the host served a build id the panel then
 *     compared itself against, making "did my fix actually load?" unanswerable;
 *   - `STAR_VERSION` stayed 1.21.5 → that is the `v1.21.5` the user saw.
 *
 * `_tools/star-row/sync.mjs --check` DID report `DRIFT dsh-browser-cdp` the whole
 * time. Nobody ran it. A guard nobody runs is not a guard, so the invariant is
 * pinned here, inside the suite that every release already runs.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = join(__dirname, '..')
const read = (rel: string): string => readFileSync(join(ROOT, rel), 'utf8')

const pkgVersion = (): string => {
  const raw = JSON.parse(read('package.json')) as { version?: string }
  expect(typeof raw.version).toBe('string')
  return String(raw.version)
}

describe('version literals agree with package.json', () => {
  it('dsh-plugin.json matches (the manifest the host loads)', () => {
    const manifest = JSON.parse(read('dsh-plugin.json')) as { version?: string }
    expect(manifest.version).toBe(pkgVersion())
  })

  it('CLIENT_BUILD matches — the panel compares the served bundle against it', () => {
    const src = read('src/client/build.ts')
    const match = /export const CLIENT_BUILD = '([^']+)'/.exec(src)
    // A missing constant means the whole build-id mechanism was removed; fail
    // loudly rather than silently passing on a regex miss.
    expect(match, 'CLIENT_BUILD not found in src/client/build.ts').not.toBeNull()
    expect(match![1]).toBe(pkgVersion())
  })

  it('STAR_VERSION matches — this is the "v…" the user reads in the panel', () => {
    const src = read('src/client/star-row-copy.ts')
    // The literal lives inside a generated block; the generator writes it from
    // package.json, so the assertion is the same one the generator makes.
    const match = /const STAR_VERSION = "([^"]+)"/.exec(src)
    expect(match, 'STAR_VERSION not found in src/client/star-row-copy.ts').not.toBeNull()
    expect(match![1]).toBe(pkgVersion())
  })

  it('no stale 1.21.x literal survives anywhere in src/', () => {
    // A blunt backstop: any future hand-edit that reintroduces an old version
    // string in a client constant trips this even if the file was not listed
    // above. Comments carrying release history are allowed to mention versions,
    // so only the `const`/`export const` shapes are scanned.
    const files = [
      'src/client/build.ts',
      'src/client/star-row-copy.ts',
      'src/config.ts',
      'src/index.ts',
    ]
    for (const file of files) {
      const src = read(file)
      const decls = [...src.matchAll(/(?:const|let)\s+\w*(?:VERSION|BUILD)\w*\s*=\s*['"]([^'"]+)['"]/g)]
      for (const decl of decls) {
        expect(decl[1], `${file} declares a stale version literal`).not.toMatch(/^1\.21\./)
      }
    }
  })
})
