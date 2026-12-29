/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * task_5_6 — channel gate + cleanup contract (source-level, same style as
 * client-switch.test.ts): the overlay only exists on the local persistent CDP
 * channel, and every lifecycle exit (disable / tab switch / detach / close /
 * disconnect) strips it.
 */
import { describe, it, expect } from 'vitest'
import { readFile } from 'node:fs/promises'
import { overlayEligibleMode } from '../src/worker/overlay-channel.ts'

const read = (rel: string) => readFile(new URL('../' + rel, import.meta.url), 'utf8')

describe('overlay gate: cdpMode=local only', () => {
  it('overlayEligibleMode accepts only local', () => {
    expect(overlayEligibleMode('local')).toBe(true)
    for (const mode of ['auto', 'remote', '', undefined, 'LOCAL', 'local ', 'tabbit']) {
      expect(overlayEligibleMode(mode as any)).toBe(false)
    }
  })

  it('host proxy refuses injection before the worker for every non-local mode', async () => {
    const src = await read('src/cast-server.ts')
    const start = src.indexOf('const _disposeOverlay = server.register')
    expect(start).toBeGreaterThan(0)
    const block = src.slice(start, start + 1600)
    expect(block).toContain('if (!overlayEligibleMode(cfg.cdpMode))')
    expect(block).toContain("code: 'backend-unsupported'")
    expect(block).toContain('eligible: false')
    // the gate precedes ensureWorker() so a refused mode never spawns/proxies
    expect(block.indexOf('overlayEligibleMode')).toBeLessThan(block.indexOf('await ensureWorker()'))
  })

  it('worker exposes /api/overlay only through the channel (no direct evaluate)', async () => {
    const src = await read('src/worker/cdp-cast-worker.ts')
    expect(src).toContain("url.pathname === '/api/overlay'")
    expect(src).toContain('ensureOverlayChannel()')
    expect(src).toContain('await channel.attach(targetId, labels, ui)')
  })
})

describe('overlay cleanup on every lifecycle exit', () => {
  it('worker: switch retargets, stop/focus/close/disconnect strip, pick suspends/resumes', async () => {
    const src = await read('src/worker/cdp-cast-worker.ts')
    expect(src).toContain('await overlayChannel.retarget(body.targetId)')
    expect(src).toContain('if (overlayChannel) await overlayChannel.detach()')
    expect(src).toContain('overlayChannel.state().targetId === targetId) await overlayChannel.detach()')
    expect(src).toContain('overlayChannel.dispose()')
    expect(src).toContain('if (enabling && overlayChannel) await overlayChannel.suspend()')
    expect(src).toContain('await overlayChannel.resume()')
  })

  it('client: only a cdp link is eligible, the overlay follows the active tab, dispose detaches', async () => {
    const src = await read('src/client/index.ts')
    expect(src).toMatch(/overlayControl\.sync\(currentTargetId \|\| null, !!\(this\.link && this\.link\.kind === 'cdp'\)\)/)
    expect(src).toMatch(/overlayControl\.tick\(self\.currentActiveId \|\| null, !!\(self\.link && self\.link\.kind === 'cdp'\)\)/)
    expect(src).toMatch(/if \(this\.overlayTimer\) \{ window\.clearInterval\(this\.overlayTimer\)/)
    expect(src).toMatch(/void this\.overlayControl\.detach\(\)/)
  })

  it('client: quote reuses the existing pick control (M1.6 delivery), never a new channel', async () => {
    const src = await read('src/client/index.ts')
    expect(src).toContain("this.overlayControl = createOverlayControl(ctx, function (targetId: any) { self.pickControl.toggle(targetId) })")
    // the M1.6 delivery path is untouched: still archives picks/ and inserts the @ token
    expect(src).toContain("const token = '@\"picks/' + sres.value.file + '\"'")
    expect(src).toContain('input.setDraft(cur)')
  })

  it('client: "send" only appends to the draft via setDraft — never sends', async () => {
    const src = await read('src/client/index.ts')
    const start = src.indexOf('function insertOverlayDraft')
    const block = src.slice(start, start + 900)
    expect(block).toContain('input.setDraft(')
    expect(block).not.toMatch(/\.send\(|submit|autoSend/i)
  })

  it('locale: every overlay label exists in both dictionaries (en + zh), no zh literal in the UI program', async () => {
    const client = await read('src/client/index.ts')
    const copy = await read('src/client/overlay-locale.ts')
    for (const key of ['overlayQuote', 'overlayRecord', 'overlayStop', 'overlaySend', 'overlayIdle', 'overlayRecording', 'overlaySteps']) {
      expect((copy.match(new RegExp('\\b' + key + ':', 'g')) ?? []).length, key).toBe(2)
    }
    expect(client).toContain('...OVERLAY_COPY_EN,')
    expect(client).toContain('...OVERLAY_COPY_ZH,')
    expect(client).toContain("quote: wt('overlayQuote')")
    expect(client).toContain("steps: wt('overlaySteps')")
    // labels are passed in from the panel — the page program carries no literal copy
    const ui = await read('src/worker/overlay-ui.ts')
    const expr = ui.slice(ui.indexOf('export function overlayExpression'), ui.indexOf('function removeExpression'))
    expect(expr).not.toMatch(/[\u4e00-\u9fff]/)
  })
})

describe('record bridge for the overlay buttons', () => {
  it('gateway routes record-start/stop/status through recordOp only', async () => {
    const g = await read('src/gateway.ts')
    expect(g).toContain("method === 'record-start' || method === 'record-stop' || method === 'record-status'")
    expect(g).toContain('const op = method.slice(\'record-\'.length)')
    expect(g).toContain('const result = await picks.recordOp(op, {})')
    expect(g).toContain("envelopeError('record-unavailable'")
  })

  it('index wires recordOp to runRecordOp with the same cdpMode + recorder singleton as bcdp_record', async () => {
    const idx = await read('src/index.ts')
    expect(idx).toMatch(/recordOp: async \(op, args\) => runRecordOp\(op, args \?\? \{\}, \{\s*cdpMode: cfg\.cdpMode,\s*recorder: getRecorder\(\),/)
  })
})
