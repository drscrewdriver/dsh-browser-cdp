// desktop-support.test.ts -- the narrow door to the desktop side.
//
// WHAT IS BEING PINNED. The support channel exists so a browser session can answer a native dialog
// without holding the whole desktop surface. Every test below is one promise that keeps it narrow:
//   1. the whitelist and the levels are COPIES of the wpm contract, checked against it (drift = red);
//   2. an action not on the list is refused before anything is spawned;
//   3. an action louder than the caller's ceiling is refused, and the answer says which numbers met;
//   4. a missing sidecar is a refusal the model can act on, not a throw and not a hang;
//   5. a real answer travels back with `via:"support"` and the caller stamped on it.
// The fake child process below is deliberately a real line protocol (newline JSON-RPC): the parts that
// break in production are the framing and the timeout, not the object graph.
import { describe, expect, it } from 'vitest'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_CEILING,
  DesktopSupport,
  policyVerdict,
  precheckSupportBatch,
  resolveBinary,
  SUPPORT_DENIED,
  SUPPORT_POLICY,
  SUPPORT_TOOLS,
  SUPPORT_UNAVAILABLE,
  unpackToolResult,
} from '../src/support/desktop-support.ts'
import { DIALOG_RECIPES } from '../src/support/dialog-recipes.ts'

const WPM_SCHEMA = join(
  fileURLToPath(new URL('../../dsh-windows-parallel-mcp/src/schema/tools.json', import.meta.url)),
)

interface FakeChild extends EventEmitter {
  stdout: EventEmitter
  stdin: { write: (s: string) => boolean; writes: string[] }
  killed: boolean
  kill: () => void
}

/** A stand-in for `wpm-mcp`: answers initialize, then echoes whatever tool it was asked for. */
function fakeChild(answer?: (tool: string) => unknown): { child: FakeChild; sent: string[] } {
  const child = new EventEmitter() as FakeChild
  const sent: string[] = []
  child.stdout = new EventEmitter()
  child.stdin = {
    writes: sent,
    write(line: string) {
      sent.push(line)
      const msg = JSON.parse(line) as { id?: number; method?: string; params?: { name?: string } }
      if (typeof msg.id !== 'number') return true // notifications get no answer
      const reply =
        msg.method === 'initialize'
          ? { id: msg.id, result: { protocolVersion: '2024-11-05', serverInfo: { name: 'fake-wpm' } } }
          : msg.method === 'tools/call'
            ? { id: msg.id, result: answer ? answer(msg.params?.name ?? '') : {} }
            : { id: msg.id, error: { message: 'method not found' } }
      setImmediate(() => child.stdout.emit('data', Buffer.from(JSON.stringify(reply) + '\n')))
      return true
    },
  }
  child.killed = false
  child.kill = () => {
    child.killed = true
  }
  return { child, sent }
}

function withFake(child: FakeChild, opts: Record<string, unknown> = {}) {
  const audits: unknown[] = []
  const support = new DesktopSupport({
    binary: 'C:\\fake\\wpm-mcp.exe',
    env: { PATH: '' },
    audit: (row) => audits.push(row),
    // The spawn signature is wider than this stub needs; the cast keeps the fake readable.
    spawn: (() => child) as unknown as typeof import('node:child_process').spawn,
    timeoutMs: 2000,
    ...opts,
  })
  return { support, audits }
}

describe('the whitelist is a copy of the wpm contract', () => {
  const hasSchema = existsSync(WPM_SCHEMA)
  const levels = hasSchema
    ? (() => {
        const schema = JSON.parse(readFileSync(WPM_SCHEMA, 'utf8')) as {
          tools: Array<{ name: string; worstLevel: number }>
        }
        return new Map(schema.tools.map((t) => [t.name, t.worstLevel]))
      })()
    : new Map<string, number>()

  it.skipIf(!hasSchema)('every whitelisted tool exists in wpm and carries the same loudest level', () => {
    for (const [tool, entry] of Object.entries(SUPPORT_TOOLS)) {
      expect(levels.has(tool), `${tool} is whitelisted but wpm does not have it`).toBe(true)
      expect(entry.worstLevel, `${tool} loudest level drifted from the wpm contract`).toBe(
        levels.get(tool),
      )
    }
  })

  it('keeps the four bulk/launch actions out, so a page cannot start programs or batch input', () => {
    for (const absent of ['wpm_launch', 'wpm_drag', 'wpm_mouse', 'wpm_sequence']) {
      expect(SUPPORT_TOOLS[absent], `${absent} must not be on the support whitelist`).toBeUndefined()
    }
  })
})

describe('the policy verdict', () => {
  it('refuses an action that is not on the whitelist, and names the ones that are', () => {
    const v = policyVerdict('wpm_launch', DEFAULT_CEILING)
    expect(v.ok).toBe(false)
    if (v.ok) return
    expect(v.refusal).toBe(SUPPORT_DENIED)
    expect(v.text).toContain('wpm_launch')
    expect(v.text).toContain('wpm_status')
  })

  it('refuses a raw keystroke under the default ceiling (L1 is louder than L2)', () => {
    const v = policyVerdict('wpm_key', DEFAULT_CEILING)
    expect(v.ok).toBe(false)
    if (v.ok) return
    expect(v.refusal).toBe(SUPPORT_POLICY)
    // Both numbers are in the answer: a refusal that hides the arithmetic cannot be argued with.
    expect(v.text).toContain('level 1')
    expect(v.text).toContain('ceiling 2')
  })

  it('allows the same keystroke when the caller has genuinely raised its own ceiling', () => {
    expect(policyVerdict('wpm_key', 1)).toEqual({ ok: true, worstLevel: 1 })
  })

  it('reads the level as loudness, not as permission: quiet reads pass every ceiling', () => {
    expect(policyVerdict('wpm_snapshot', 4).ok).toBe(true)
    expect(policyVerdict('wpm_snapshot', 1).ok).toBe(true)
    // ...and a click (worst 2) is louder than an L3 ceiling, so it is refused there.
    expect(policyVerdict('wpm_click', 3).ok).toBe(false)
  })
})

describe('the default ceiling admits every native recipe step', () => {
  it('every step of every native recipe passes policy at ceiling 2 (no hidden L1 fallback)', () => {
    // The plan's rule: the DEFAULT policy must be able to finish every file scenario. A recipe
    // step that only works by injecting real keyboard/mouse input is refused here by name, tool
    // and level rather than discovered as a policy_denied halfway through a live run.
    const violations: string[] = []
    for (const [id, recipe] of Object.entries(DIALOG_RECIPES)) {
      for (const [index, step] of recipe.steps.entries()) {
        const verdict = policyVerdict(step.tool, DEFAULT_CEILING)
        if (!verdict.ok) {
          const worstLevel = SUPPORT_TOOLS[step.tool]?.worstLevel ?? 'not-whitelisted'
          violations.push(
            `${id}.steps[${index}]: tool=${step.tool} worstLevel=${worstLevel} refusal=${verdict.refusal}`,
          )
        }
      }
    }
    expect(violations, `ceiling ${DEFAULT_CEILING} refuses native recipe steps:\n${violations.join('\n')}`).toEqual([])
  })
})

describe('finding the sidecar', () => {
  it('uses an explicit path as-is', () => {
    const r = resolveBinary({ PATH: '' }, 'C:\\tools\\wpm-mcp.exe')
    expect(r?.source).toBe('env')
    expect(r?.args).toEqual([])
  })

  it.skipIf(process.platform !== 'win32')('wraps a .cmd shim so Windows can run it', () => {
    const r = resolveBinary({ ComSpec: 'C:\\WINDOWS\\system32\\cmd.exe' }, 'C:\\npm\\wpm-mcp.cmd')
    expect(r?.command).toBe('C:\\WINDOWS\\system32\\cmd.exe')
    expect(r?.args.slice(0, 3)).toEqual(['/d', '/s', '/c'])
  })

  it('finds it on PATH', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wpm-bin-'))
    const exe = join(dir, process.platform === 'win32' ? 'wpm-mcp.exe' : 'wpm-mcp')
    writeFileSync(exe, '#!/bin/sh\n')
    const r = resolveBinary({ PATH: dir }, undefined, { installedCandidates: [] })
    expect(r?.command).toBe(exe)
  })

  it('answers null for an empty PATH, which the channel turns into support_unavailable', () => {
    expect(resolveBinary({ PATH: '' }, undefined, { installedCandidates: [] })).toBeNull()
  })

  it('precedence: explicit override beats env / config / installed / PATH', () => {
    const r = resolveBinary({ DSH_WPM_MCP: 'C:\\env\\wpm.exe', PATH: '' }, 'C:\\explicit\\wpm.exe', {
      configuredBinary: 'C:\\cfg\\wpm.exe',
      installedCandidates: ['C:\\nonexistent-pkg'],
    })
    expect(r).toMatchObject({ command: 'C:\\explicit\\wpm.exe', source: 'env' })
  })

  it('precedence: DSH_WPM_MCP (legacy env override) beats config / installed / PATH', () => {
    const r = resolveBinary({ DSH_WPM_MCP: 'C:\\env\\wpm.exe', PATH: '' }, undefined, {
      configuredBinary: 'C:\\cfg\\wpm.exe',
      installedCandidates: ['C:\\nonexistent-pkg'],
    })
    expect(r).toMatchObject({ command: 'C:\\env\\wpm.exe', source: 'env' })
  })

  it('precedence: configuredBinary beats installed / PATH, and .cmd still goes through ComSpec', () => {
    const plain = resolveBinary({ PATH: '' }, undefined, {
      configuredBinary: 'C:\\cfg\\wpm-mcp.exe',
      installedCandidates: ['C:\\nonexistent-pkg'],
    })
    expect(plain).toMatchObject({ command: 'C:\\cfg\\wpm-mcp.exe', source: 'config' })
    const cmd = resolveBinary({ ComSpec: 'C:\\Windows\\System32\\cmd.exe', PATH: '' }, undefined, {
      configuredBinary: 'C:\\Program Files\\wpm\\wpm-mcp.cmd',
      platform: 'win32',
    })
    expect(cmd?.source).toBe('config')
    expect(cmd?.command).toBe('C:\\Windows\\System32\\cmd.exe')
    expect(cmd?.args.slice(0, 3)).toEqual(['/d', '/s', '/c'])
    expect(cmd?.args[3]).toContain('wpm-mcp.cmd')
  })

  it('discovers the host-installed package bin.wpm-mcp and runs an .mjs entry with Node', () => {
    const pkg = mkdtempSync(join(tmpdir(), 'wpm-host-pkg-'))
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'dsh-windows-parallel-mcp', version: '0.40.0', bin: { 'wpm-mcp': 'lib/mcp-server.mjs' } }))
    // package bin target needs to exist: make the tiny lib dir + entry
    const lib = join(pkg, 'lib')
    mkdirSync(lib, { recursive: true })
    writeFileSync(join(lib, 'mcp-server.mjs'), '// entry\n')
    const pathDir = mkdtempSync(join(tmpdir(), 'wpm-onpath-'))
    const onPath = join(pathDir, process.platform === 'win32' ? 'wpm-mcp.exe' : 'wpm-mcp')
    writeFileSync(onPath, '')
    const r = resolveBinary({ PATH: pathDir, ComSpec: 'C:\\Windows\\System32\\cmd.exe' }, undefined, {
      installedCandidates: [pkg],
      nodeExecutable: 'C:\\node\\node.exe',
    })
    expect(r).toMatchObject({ source: 'installed', command: 'C:\\node\\node.exe' })
    expect(r?.args).toEqual([join(lib, 'mcp-server.mjs')])
  })

  it('skips malformed / missing-bin packages and falls through to PATH', () => {
    const bad = mkdtempSync(join(tmpdir(), 'wpm-badpkg-'))
    writeFileSync(join(bad, 'package.json'), JSON.stringify({ name: 'dsh-windows-parallel-mcp', bin: { 'wpm-other': 'x.js' } }))
    const pathDir = mkdtempSync(join(tmpdir(), 'wpm-path-fallback-'))
    const exe = join(pathDir, process.platform === 'win32' ? 'wpm-mcp.exe' : 'wpm-mcp')
    writeFileSync(exe, '#!/bin/sh\n')
    const r = resolveBinary({ PATH: pathDir }, undefined, { installedCandidates: [bad] })
    expect(r).toMatchObject({ command: exe, source: 'path-exe' })
  })

  it('finds the real desktop-profile WPM bin.wpm-mcp when that profile exists', () => {
    const home = process.env.USERPROFILE ?? process.env.HOME ?? ''
    const realPkg = join(home, '.dsh', 'profiles', 'desktop', 'node_modules', 'dsh-windows-parallel-mcp')
    if (!existsSync(join(realPkg, 'package.json'))) return // machine without the profile is not a failure
    const r = resolveBinary({ PATH: '', ComSpec: 'C:\\Windows\\System32\\cmd.exe' }, undefined, { installedCandidates: [realPkg] })
    expect(r?.source).toBe('installed')
    expect(r?.command).toBe(process.execPath)
    expect(String(r?.args[0])).toContain('mcp-server.mjs')
    expect(existsSync(String(r?.args[0]))).toBe(true)
  })
})

describe('batch precheck (whole scenario before any spawn / UI action)', () => {
  it('allows fill / click / snapshot under the default ceiling 2', () => {
    const v = precheckSupportBatch(['wpm_windows', 'wpm_snapshot', 'wpm_type', 'wpm_click', 'wpm_get', 'wpm_wait'], DEFAULT_CEILING)
    expect(v.ok).toBe(true)
    if (!v.ok) return
    expect(v.ceiling).toBe(2)
    expect(v.tools).toEqual(['wpm_windows', 'wpm_snapshot', 'wpm_type', 'wpm_click', 'wpm_get', 'wpm_wait'])
  })

  it('refuses a batch whose ANY step is wpm_key, naming the tool and policy', () => {
    const v = precheckSupportBatch(['wpm_windows', 'wpm_snapshot', 'wpm_type', 'wpm_click', 'wpm_key'], DEFAULT_CEILING)
    expect(v.ok).toBe(false)
    if (v.ok) return
    expect(v.refusal).toBe(SUPPORT_POLICY)
    expect(v.tool).toBe('wpm_key')
    expect(v.text).toContain('before any spawn or UI action')
    expect(v.text).toContain('level 1')
    expect(v.text).toContain('ceiling 2')
  })

  it('refuses non-whitelisted bulk/input actions in a batch with support_denied', () => {
    for (const tool of ['wpm_launch', 'wpm_drag', 'wpm_mouse', 'wpm_sequence', 'not_a_real_tool']) {
      const v = precheckSupportBatch(['wpm_windows', tool], DEFAULT_CEILING)
      expect(v.ok, tool).toBe(false)
      if (v.ok) continue
      expect(v.refusal, tool).toBe(SUPPORT_DENIED)
      expect(v.tool, tool).toBe(tool)
    }
  })

  it('DesktopSupport.precheck refuses without spawning a child (spy spawn calls = 0)', () => {
    let spawned = 0
    const support = new DesktopSupport({
      binary: 'C:\\fake\\wpm-mcp.exe',
      env: { PATH: '' },
      spawn: (() => { spawned += 1; throw new Error('must not spawn during precheck') }) as unknown as typeof import('node:child_process').spawn,
    })
    const refused = support.precheck(['wpm_windows', 'wpm_snapshot', 'wpm_type', 'wpm_get', 'wpm_click', 'wpm_key'])
    expect(refused.ok).toBe(false)
    expect(spawned).toBe(0)
    const allowed = support.precheck(['wpm_windows', 'wpm_snapshot', 'wpm_type', 'wpm_get', 'wpm_click'])
    expect(allowed.ok).toBe(true)
    expect(spawned).toBe(0)
    support.close()
  })
})

describe('calling through the channel', () => {
  it('refuses a non-whitelisted tool without spawning anything', async () => {
    const { support, audits } = withFake(fakeChild().child, { spawn: () => {
      throw new Error('must not spawn for a refused tool')
    } })
    const res = await support.call({ tool: 'wpm_launch', args: { target: 'cmd.exe' } })
    expect(res.ok).toBe(false)
    expect(res.refusal).toBe(SUPPORT_DENIED)
    expect(res.via).toBe('support')
    expect(audits).toHaveLength(1)
    support.close()
  })

  it('reports support_unavailable with actionable text and zero spawns when no sidecar can be found', async () => {
    let spawned = 0
    const support = new DesktopSupport({ env: { PATH: '' }, installedCandidates: [], spawn: (() => { spawned += 1; throw new Error('must not spawn') }) as unknown as typeof import('node:child_process').spawn })
    const res = await support.call({ tool: 'wpm_status' })
    expect(spawned).toBe(0)
    expect(res.ok).toBe(false)
    expect(res.refusal).toBe(SUPPORT_UNAVAILABLE)
    expect(String(res.text)).toContain('DSH_WPM_MCP')
    expect(String(res.text)).toContain('bin.wpm-mcp')
    expect(String(res.text)).toContain('nothing was dispatched')
    support.close()
  })

  it('carries a real answer back, stamped with via and the caller', async () => {
    const { child } = fakeChild(() => ({
      content: [{ type: 'text', text: 'windows ok: 3 window(s)' }],
      structuredContent: { action: 'windows', ok: true },
    }))
    const { support, audits } = withFake(child, { caller: 'bcdp_dialog', origin: 'bcdp_space', reason: 'file picker' })
    const res = await support.call({ tool: 'wpm_windows', args: {} })
    expect(res.ok).toBe(true)
    expect(res.via).toBe('support')
    expect(res.caller).toBe('bcdp_dialog')
    expect(res.origin).toBe('bcdp_space')
    expect(res.reason).toBe('file picker')
    expect(res.text).toBe('windows ok: 3 window(s)')
    expect(res.data).toEqual({ action: 'windows', ok: true })

    // One audit row per call, and it records the budget that was spent.
    expect(audits).toHaveLength(1)
    const row = audits[0] as { tool: string; ceiling: number; ok: boolean; worstLevel: number }
    expect(row).toMatchObject({ tool: 'wpm_windows', ceiling: DEFAULT_CEILING, ok: true, worstLevel: 4 })

    // A second call reuses the same process: one handshake, not one per call.
    const again = await support.call({ tool: 'wpm_status' })
    expect(again.ok).toBe(true)
    const initializes = child.stdin.writes.filter((l) => l.includes('"initialize"'))
    expect(initializes).toHaveLength(1)
    expect(audits).toHaveLength(2)
    support.close()
    expect(child.killed).toBe(true)
  })

  it('speaks the installed WPM 0.40 single-tool protocol: tools/call name=wpm with action', async () => {
    const { child, sent } = fakeChild(() => ({
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { action: 'snapshot', ok: true, snapId: 's1', elements: [] },
    }))
    const { support } = withFake(child)
    const res = await support.call({ tool: 'wpm_snapshot', args: { hwnd: '42', maxElements: 10 } })
    expect(res.ok).toBe(true)
    const call = sent.map((l) => JSON.parse(l) as { method?: string; params?: { name?: string; arguments?: Record<string, unknown> } }).find((m) => m.method === 'tools/call')
    expect(call?.params).toEqual({ name: 'wpm', arguments: { action: 'snapshot', hwnd: '42', maxElements: 10 } })
    support.close()
  })

  it('turns structuredContent ok:false into a support refusal even when isError is absent', async () => {
    const { child } = fakeChild(() => ({
      content: [{ type: 'text', text: 'no_hwnd: gone' }],
      structuredContent: { action: 'snapshot', ok: false, refusal: 'no_hwnd', text: 'no_hwnd: gone' },
    }))
    const { support } = withFake(child)
    const res = await support.call({ tool: 'wpm_snapshot', args: { hwnd: '1' } })
    expect(res.ok).toBe(false)
    expect(res.refusal).toBe('support_failed')
    expect(res.text).toContain('no_hwnd')
    support.close()
  })

  it('refuses an L1 request under an L2 ceiling WITHOUT spawning, and names both numbers', async () => {
    // task_47, at the channel: asking someone else to press the key must not widen the caller's policy.
    let spawned = 0
    const { support, audits } = withFake(fakeChild().child, {
      spawn: () => {
        spawned += 1
        throw new Error('must not spawn for a policy refusal')
      },
    })
    const res = await support.call({ tool: 'wpm_key', args: { key: 'Enter' } })
    expect(spawned).toBe(0)
    expect(res.ok).toBe(false)
    expect(res.refusal).toBe('policy_denied')
    expect(String(res.text)).toContain('level 1')
    expect(String(res.text)).toContain('ceiling 2')
    expect(audits).toHaveLength(1)
    support.close()
  })

  it('surfaces a sidecar error as support_failed, not as a throw', async () => {
    const { child } = fakeChild(() => ({ content: [{ type: 'text', text: 'x' }], isError: true }))
    const { support } = withFake(child)
    const res = await support.call({ tool: 'wpm_snapshot' })
    expect(res.ok).toBe(false)
    expect(res.refusal).toBe('support_failed')
    support.close()
  })

  it('times out into support_failed instead of hanging the tool call', async () => {
    const child = new EventEmitter() as FakeChild
    child.stdout = new EventEmitter()
    child.stdin = { write: () => true, writes: [] } // never answers -- not even initialize
    child.kill = () => {}
    const support = new DesktopSupport({
      binary: 'C:\\fake\\wpm-mcp.exe',
      env: { PATH: '' },
      spawn: (() => child) as unknown as typeof import('node:child_process').spawn,
      timeoutMs: 40,
    })
    const res = await support.call({ tool: 'wpm_status' })
    expect(res.ok).toBe(false)
    expect(res.refusal).toBe(SUPPORT_UNAVAILABLE) // the handshake never completed
    support.close()
  })
})

describe('unpacking an MCP tool result', () => {
  it('joins text parts and keeps the structured payload', () => {
    const out = unpackToolResult({
      content: [
        { type: 'text', text: 'a' },
        { type: 'text', text: 'b' },
      ],
      structuredContent: { ok: true },
    })
    expect(out).toEqual({ text: 'a\nb', data: { ok: true }, isError: false })
  })

  it('treats a missing result as empty rather than throwing', () => {
    expect(unpackToolResult(undefined)).toEqual({ text: '', data: undefined, isError: false })
  })
})

describe('explicit L1 opt-in channel', () => {
  it('keeps wpm_mouse denied by default without spawning anything', async () => {
    let spawned = 0
    const support = new DesktopSupport({
      binary: 'C:\\fake\\wpm-mcp.exe', env: { PATH: '' },
      spawn: (() => { spawned += 1; throw new Error('must not spawn for wpm_mouse') }) as unknown as typeof import('node:child_process').spawn,
      audit: () => {},
    })
    expect(support.precheck(['wpm_mouse']).ok).toBe(false)
    const res = await support.call({ tool: 'wpm_mouse', args: { hwnd: '1', x: 1, y: 1, takeover: true } })
    expect(res.ok).toBe(false)
    expect(res.refusal).toBe(SUPPORT_DENIED)
    expect(spawned).toBe(0)
    expect(SUPPORT_TOOLS.wpm_mouse).toBeUndefined()
  })

  it('allows only wpm_mouse on an opted-in instance, passes complete sidecar gates, and surfaces L1 audit metadata', async () => {
    const { child, sent } = fakeChild(() => ({
      content: [{ type: 'text', text: 'mouse ok' }],
      structuredContent: { ok: true, action: 'mouse', level: 1, takeover: 'true', focusTaken: 'false' },
    }))
    let spawnOptions: Record<string, unknown> | undefined
    const audits: Array<Record<string, unknown>> = []
    const support = new DesktopSupport({
      binary: 'C:\\fake\\wpm-mcp.exe', env: { PATH: '', WPM_POLICY: 'quiet' },
      allowSystemInput: true,
      audit: (row) => audits.push(row as unknown as Record<string, unknown>),
      spawn: ((_cmd: string, _args: string[], opts: Record<string, unknown>) => { spawnOptions = opts; return child }) as unknown as typeof import('node:child_process').spawn,
      timeoutMs: 2000,
    })
    expect(support.precheck(['wpm_mouse']).ok).toBe(true)
    expect(support.precheck(['wpm_key']).ok).toBe(false)
    const res = await support.call({ tool: 'wpm_mouse', args: { hwnd: '9', x: 10, y: 20, mouseButton: 'left', direction: 'down', takeover: true, forceUserActive: true } })
    expect(res.ok).toBe(true)
    expect(res.level).toBe(1)
    expect(res.takeover).toBe(true)
    expect(res.foregroundTaken).toBe(false)
    expect(audits.at(-1)).toMatchObject({ tool: 'wpm_mouse', ok: true, ceiling: 1, level: 1, takeover: true, foregroundTaken: false })
    const env = spawnOptions?.env as Record<string, string>
    expect(env).toMatchObject({ WPM_POLICY: 'full', WPM_TAKEOVER_ALLOWED: '1', WPM_MOUSE_INJECT_ALLOWED: '1', WPM_REQUIRE_SYSTEM_INPUT_APPROVAL: '0', WPM_MCP_SYSTEM_INPUT: 'allow' })
    expect(env.WPM_KEY_INJECT_ALLOWED).toBeUndefined()
    const call = sent.map((line) => JSON.parse(line)).find((m) => m.method === 'tools/call')
    expect(call?.params?.name).toBe('wpm')
    expect(call?.params?.arguments).toMatchObject({ action: 'mouse', hwnd: '9', x: 10, y: 20, takeover: true, forceUserActive: true })
    support.close()
  })

  it('does not pass opt-in sidecar env on a default-constructed channel', async () => {
    const { child } = fakeChild(() => ({ content: [{ type: 'text', text: 'ok' }], structuredContent: { ok: true } }))
    let spawnOptions: Record<string, unknown> | undefined
    const support = new DesktopSupport({
      binary: 'C:\\fake\\wpm-mcp.exe', env: { PATH: '' },
      spawn: ((_cmd: string, _args: string[], opts: Record<string, unknown>) => { spawnOptions = opts; return child }) as unknown as typeof import('node:child_process').spawn,
      timeoutMs: 2000, audit: () => {},
    })
    const res = await support.call({ tool: 'wpm_snapshot', args: { hwnd: '9' } })
    expect(res.ok).toBe(true)
    expect(spawnOptions?.env).toBeUndefined()
    support.close()
  })
})
