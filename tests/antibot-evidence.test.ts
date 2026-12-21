import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { detectVerificationPage, saveAntibotEvidence, antibotEvidenceNote, verificationRecord } from '../src/antibot-evidence.ts'
import { createBrowserFetchService } from '../src/browser-fetch.ts'
import type { CdpClient } from '../src/worker/cdp-client.ts'

const WALL_HTML = '<html><head><title>安全验证</title></head><body><div class="SourceVerifyCode">拖动滑块完成验证</div></body></html>'
const OK_HTML = '<html><head><title>DeepSeek - 搜索结果</title></head><body><h3>normal result</h3><a href="https://example.org/a">a</a></body></html>'

function fakeCdp(opts: { html: string; hc?: { detected: boolean; kind: string | null } }) {
  const handlers = new Map<string, (params: unknown, sessionId?: string) => void>()
  const client = {
    call: async (method: string, params: unknown, _sessionId?: string) => {
      if (method === 'Target.createTarget') return { targetId: 'T1' }
      if (method === 'Target.attachToTarget') return { sessionId: 'S1' }
      if (method === 'Page.navigate') {
        setTimeout(() => handlers.get('Page.loadEventFired')?.({}, 'S1'), 0)
        return {}
      }
      if (method === 'Runtime.evaluate') {
        const p = params as { expression?: string }
        if (String(p?.expression).includes('outerHTML')) {
          return { result: { value: { html: opts.html, hc: opts.hc ?? { detected: false, kind: null } } } }
        }
        return { result: { value: '' } }
      }
      return {}
    },
    on: (method: string, handler: (params: unknown, sessionId?: string) => void) => {
      handlers.set(method, handler)
      return () => handlers.delete(method)
    },
  }
  return client as unknown as CdpClient
}

describe('antibot-evidence (generic transport layer)', () => {
  it('normal page: zero signals, zero false positives', () => {
    expect(detectVerificationPage('https://example.org/search?q=x', OK_HTML)).toEqual({ suspected: false, signals: [] })
  })

  it('captcha URL/title/body signals are detected', () => {
    const r = detectVerificationPage('https://www.sogou.com/captcha/?m=1&antip=new_hd', WALL_HTML)
    expect(r.suspected).toBe(true)
    expect(r.signals).toEqual(expect.arrayContaining(['url:/captcha', 'url:/antip', 'title:captcha', 'body:SourceVerifyCode', 'body:slider']))
  })

  it('saveAntibotEvidence writes page.html + meta.json and notes the location', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-ev-'))
    const now = new Date('2026-12-21T12:00:00.000Z')
    const ev = saveAntibotEvidence({ url: 'https://www.sogou.com/baike?tab=baike&query=x', finalUrl: 'https://www.sogou.com/captcha/?m=1&antip=new_hd', statusCode: 200, html: WALL_HTML, humanCheck: { detected: false, kind: null }, signals: ['url:/captcha'], rootDir: root, now })
    expect(ev.ok).toBe(true)
    if (ev.ok) {
      expect(fs.readdirSync(ev.dir).sort()).toEqual(['meta.json', 'page.html'])
      const meta = JSON.parse(fs.readFileSync(path.join(ev.dir, 'meta.json'), 'utf8'))
      expect(meta.schema).toBe('browser-cdp-antibot-evidence/v1')
      expect(meta.finalUrl).toContain('/captcha/')
      expect(meta.signals).toEqual(['url:/captcha'])
      expect(fs.readFileSync(path.join(ev.dir, 'page.html'), 'utf8')).toBe(WALL_HTML)
      expect(antibotEvidenceNote(ev, ['url:/captcha'])).toContain('evidence retained at')
      // same millisecond: second dir gets -2 suffix instead of overwriting
      const ev2 = saveAntibotEvidence({ url: 'https://x.example/', finalUrl: 'https://x.example/captcha', html: WALL_HTML, rootDir: root, now })
      expect(ev2.ok && ev2.dir !== ev.dir).toBe(true)
    }
  })

  it('save failure is reported, never thrown; note says could not be saved', () => {
    const notDir = path.join(os.tmpdir(), 'ab-ev-not-a-dir-' + Date.now())
    fs.writeFileSync(notDir, 'x')
    const ev = saveAntibotEvidence({ url: 'https://x.example/', finalUrl: 'https://x.example/captcha', html: WALL_HTML, rootDir: notDir })
    expect(ev.ok).toBe(false)
    const rec = verificationRecord(['url:/captcha'], ev)
    expect(rec.suspected).toBe(true)
    expect(rec.note).toContain('could not be saved')
  })

  it('fetchRenderedHtml attaches verification + saves evidence under stateDir/anti-bot-evidence', async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-state-'))
    const svc = createBrowserFetchService({
      resolveEndpoint: async () => 'ws://fake',
      connect: async () => ({ client: fakeCdp({ html: WALL_HTML }), close: () => {} }),
      stateDir,
    })
    const res = await svc.fetchRenderedHtml({ url: 'https://93.184.216.34/captcha/?m=1&antip=new_hd' })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.verification?.suspected).toBe(true)
      expect(res.verification?.signals).toEqual(expect.arrayContaining(['url:/captcha', 'url:/antip', 'body:SourceVerifyCode']))
      expect(res.verification?.evidence.ok).toBe(true)
      const okEv = res.verification!.evidence as { ok: true; dir: string }
      expect(okEv.dir.startsWith(path.join(stateDir, 'anti-bot-evidence'))).toBe(true)
      expect(fs.existsSync(path.join(okEv.dir, 'page.html'))).toBe(true)
      expect(res.verification?.note).toContain('not solved automatically')
    }
  })

  it('fetchRenderedHtml on a clean result page carries no verification record and writes nothing', async () => {
    const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ab-state-'))
    const svc = createBrowserFetchService({
      resolveEndpoint: async () => 'ws://fake',
      connect: async () => ({ client: fakeCdp({ html: OK_HTML }), close: () => {} }),
      stateDir,
    })
    const res = await svc.fetchRenderedHtml({ url: 'https://93.184.216.34/search?q=x' })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.verification).toBeUndefined()
      expect(fs.existsSync(path.join(stateDir, 'anti-bot-evidence'))).toBe(false)
    }
  })
})
