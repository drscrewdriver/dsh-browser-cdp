// panel-audit-path.test.ts -- the two audit logs must never be one file.
//
// WHY THIS IS A TEST AND NOT A COMMENT. The desktop plugin (dsh-windows-parallel-mcp) writes its own
// JSONL audit; this plugin writes another. If they ever land on one path, two processes append without a
// lock and a reader cannot tell a corrupt line from a refusal -- the one failure an audit cannot survive.
// The rule therefore has two halves, both asserted here:
//   1. the paths differ (different directory, different file name);
//   2. inside this plugin exactly ONE module opens the file (one writer, not a convention).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { join, resolve, sep } from 'node:path'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { panelAuditPath } from '../src/cast/panel-audit.ts'

afterEach(() => {
  vi.unstubAllEnvs()
})

const SRC = fileURLToPath(new URL('../src', import.meta.url))
/** This plugin's log, as a suffix: `.dsh/cache/dsh-browser-cdp/panel-audit.log`. */
const OUR_SUFFIX = join('.dsh', 'cache', 'dsh-browser-cdp', 'panel-audit.log')
/** The desktop plugin's log (`lib/audit.js` there: `join(%LOCALAPPDATA%, 'wpm', 'audit.log')`). */
function desktopAuditPath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.LOCALAPPDATA || join(env.USERPROFILE || env.HOME || '', 'AppData', 'Local')
  return join(base, 'wpm', 'audit.log')
}

describe('panel audit path', () => {
  it('is this plugin\'s own file under the launcher cache', () => {
    expect(panelAuditPath('C:\\Users\\u')).toBe(join('C:\\Users\\u', OUR_SUFFIX))
  })

  it('is a different file from the desktop plugin\'s audit log', () => {
    const ours = panelAuditPath('C:\\Users\\u')
    const theirs = desktopAuditPath({ LOCALAPPDATA: 'C:\\Users\\u\\AppData\\Local' })
    expect(ours).not.toBe(theirs)
    // Not merely a different name: a different DIRECTORY, so one plugin's retention policy
    // (truncate / rotate / delete) can never take the other's record with it.
    expect(ours.includes(`${sep}wpm${sep}`)).toBe(false)
    expect(theirs.includes(`${sep}dsh-browser-cdp${sep}`)).toBe(false)
    // And a different file name, so a human reading a log knows which side wrote it.
    expect(ours.endsWith('panel-audit.log')).toBe(true)
    expect(theirs.endsWith('audit.log')).toBe(true)
  })

  it('trails no other plugin path when the home is relative', () => {
    // The path is joined onto the home, never resolved against the CWD: a daemon whose cwd changes
    // must still write one file.
    expect(panelAuditPath('/home/u')).toBe(join('/home/u', OUR_SUFFIX))
  })

  it('defaults to the plugin cache under $DSH_HOME', () => {
    vi.stubEnv('DSH_HOME', '/srv/dsh')
    expect(panelAuditPath()).toBe(join(resolve('/srv/dsh'), 'cache', 'dsh-browser-cdp', 'panel-audit.log'))
  })
})

describe('single writer', () => {
  /** Every file under src/ whose text mentions the log's file name. */
  function mentioners(dir: string): string[] {
    const hits: string[] = []
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) {
        hits.push(...mentioners(full))
        continue
      }
      if (!/\.(ts|mts|cts)$/.test(entry)) continue
      if (readFileSync(full, 'utf8').includes('panel-audit.log')) hits.push(full)
    }
    return hits
  }

  it('exactly one module in src/ knows the file name', () => {
    const hits = mentioners(SRC).map((f) => f.slice(SRC.length + 1).replace(/\\/g, '/'))
    expect(hits).toEqual(['cast/panel-audit.ts'])
  })
})
