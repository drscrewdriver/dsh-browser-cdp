/**
 * src/dsh-home.ts — where this plugin's own on-disk state lives.
 *
 * DSH keeps every piece of user data under ONE root: `$DSH_HOME` when set,
 * otherwise `~/.dsh` (`@deepseek-ai/dsh-home-paths`, `resolveDshHome`).
 * Desktop hosts and multi-install setups routinely point that root somewhere
 * other than the OS home directory — the official Desktop app sets
 * `DSH_HOME` itself on every launch.
 *
 * This plugin never learned that: every path it owns was spelled
 * `join(homedir(), '.dsh', …)`, so with a relocated home the managed browser
 * profile, launcher registry, FFmpeg cache and the two diagnostic files were
 * written to a `~/.dsh` that nothing else reads — on Windows typically the
 * system drive the user had just moved DSH off of.
 *
 * One resolver, the same precedence the harness uses. `resolveDshHome` is
 * vendored here rather than imported: `@deepseek-ai/dsh-home-paths` is not a
 * (peer) dependency of this package, and the resolver is four lines.
 */

import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** The directory name DSH uses under the OS home by default. */
const DSH_HOME_DIR_NAME = '.dsh'

/** Environment variable that overrides the default harness home. */
const DSH_HOME_ENV = 'DSH_HOME'

/**
 * Resolve the harness home: `$DSH_HOME` when it names a path, else `~/.dsh`.
 *
 * An empty or whitespace-only `$DSH_HOME` counts as unset, so a blank
 * override never resolves the home to the working directory — the same rule
 * the harness applies.
 */
export function resolveDshHome(env: NodeJS.ProcessEnv = process.env): string {
  const fromEnv = env[DSH_HOME_ENV]
  if (fromEnv !== undefined && fromEnv.trim().length > 0) return resolve(expandHome(fromEnv))
  return join(homedir(), DSH_HOME_DIR_NAME)
}

/**
 * Join path segments onto the harness home, without creating anything.
 * An empty list returns the home itself.
 */
export function dshHomePath(...segments: string[]): string {
  return join(resolveDshHome(), ...segments)
}

/** `~` and `~/…` as the OS home, otherwise the path as written. */
function expandHome(path: string): string {
  if (path === '~') return homedir()
  if (path.startsWith('~/') || path.startsWith('~\\')) return join(homedir(), path.slice(2))
  return path
}

/**
 * Where this plugin caches what it downloads: `<home>/cache/dsh-browser-cdp`.
 * `cacheRoot` — when a caller has one (ffmpeg's shared manager is keyed per
 * root) — wins, as before.
 */
export function pluginCacheRoot(cacheRoot?: string): string {
  return cacheRoot || dshHomePath('cache', 'dsh-browser-cdp')
}
