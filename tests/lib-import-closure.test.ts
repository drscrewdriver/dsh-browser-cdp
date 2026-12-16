import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Git-install import closure (issue #49, 1.33.x).
 *
 * npm installs work because `prepack` rebuilds the whole `lib/` into the tarball.
 * Git installs do NOT run prepack and this repo has no `prepare` script, so the git
 * checkout's `lib/` is exactly whatever is tracked. When the hashed launcher chunks
 * were built but never `git add`-ed, `lib/index.js` imported files that only existed
 * on the maintainer's disk — git installs loaded nothing and reported no error.
 *
 * This guard names every relative `./x.js` import from a tracked `lib/*.js` and
 * requires the target to be tracked too. Revert the chunk-add and it goes red.
 */
const ROOT = fileURLToPath(new URL('..', import.meta.url))
const LIB = join(ROOT, 'lib')
const hasGit = existsSync(join(ROOT, '.git'))

function git(args: readonly string[]): string {
  return execFileSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' })
}

describe('git install: lib relative imports are all tracked', () => {
  it.skipIf(!hasGit || !existsSync(LIB))(
    'every ./x.js referenced by a tracked lib/*.js is itself tracked and present',
    () => {
      const tracked = new Set(
        git(['ls-files', 'lib/']).split('\n').map((s) => s.trim()).filter(Boolean),
      )
      const trackedLib = [...tracked].filter((f) => f.endsWith('.js'))

      // Match static `import ... from "./x.js"`, dynamic `import("./x.js")` and
      // re-export forms — anything with a quoted relative .js specifier.
      const spec = /['"]\.\/([A-Za-z0-9_.-]+\.js)['"]/g
      const missing: string[] = []
      for (const rel of trackedLib) {
        const text = readFileSync(join(ROOT, rel), 'utf8')
        for (const m of text.matchAll(spec)) {
          const target = `lib/${m[1]}`
          if (!tracked.has(target) || !existsSync(join(ROOT, target))) {
            missing.push(`${rel} -> ${target} (tracked=${tracked.has(target)})`)
          }
        }
      }
      expect(missing, missing.join('\n')).toEqual([])
    },
  )

  it.skipIf(!hasGit || !existsSync(LIB))(
    'the launcher chunks lib/index.js imports are tracked',
    () => {
      const index = readFileSync(join(LIB, 'index.js'), 'utf8')
      const launchers = [...index.matchAll(/['"]\.\/(launcher-[A-Za-z0-9_-]+\.js)['"]/g)]
        .map((m) => `lib/${m[1]}`)
      expect(launchers.length, 'lib/index.js should import launcher chunks').toBeGreaterThan(0)
      const tracked = new Set(git(['ls-files', 'lib/']).split('\n').map((s) => s.trim()))
      for (const launcher of launchers) {
        expect(tracked.has(launcher), `${launcher} must be git-tracked for git installs`).toBe(true)
        expect(existsSync(join(ROOT, launcher)), `${launcher} must exist on disk`).toBe(true)
      }
    },
  )
})
