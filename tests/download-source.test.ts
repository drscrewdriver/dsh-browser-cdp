import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import {
  DOWNLOAD_FETCH_CODES,
  buildHrefProbeScript,
  downloadError,
  parseFetchSource,
  parseHrefProbe,
  resolveDownloadEndpoint,
  retryForDownloadCode,
  saveBytes,
  sniffContentType,
} from '../src/download-source.ts'

const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1')

let dir = ''
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'bcdp-dl-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('parseFetchSource', () => {
  it('stays on the event lane when neither fetch param is present', () => {
    expect(parseFetchSource({ triggerSelector: '#go', savePath: '' })).toEqual({ ok: true, enabled: false })
  })

  it('accepts an absolute http url with a savePath', () => {
    const parsed = parseFetchSource({ url: ' https://example.test/a.pdf ', savePath: '/tmp/a.pdf' })
    expect(parsed).toMatchObject({ ok: true, enabled: true, mode: 'url', url: 'https://example.test/a.pdf' })
  })

  it('accepts linkSelector and keeps relative resolution to the page', () => {
    expect(parseFetchSource({ linkSelector: 'a#inline', savePath: '/tmp/a.pdf' })).toMatchObject({
      ok: true,
      enabled: true,
      mode: 'link',
      linkSelector: 'a#inline',
    })
  })

  it('refuses url + linkSelector together', () => {
    const parsed = parseFetchSource({ url: 'https://x.test/a', linkSelector: 'a', savePath: '/tmp/a.pdf' })
    expect(parsed).toMatchObject({ ok: false, code: 'bad-args', retry: 'never' })
  })

  it('refuses a fetch lane combined with a click trigger', () => {
    for (const args of [
      { url: 'https://x.test/a', triggerSelector: '#go', savePath: '/tmp/a.pdf' },
      { linkSelector: 'a', triggerScript: 'go()', savePath: '/tmp/a.pdf' },
    ]) {
      expect(parseFetchSource(args)).toMatchObject({ ok: false, code: 'bad-args' })
    }
  })

  it('requires savePath on the fetch lane', () => {
    expect(parseFetchSource({ url: 'https://x.test/a' })).toMatchObject({ ok: false, code: 'bad-args' })
    expect(parseFetchSource({ linkSelector: 'a', savePath: '  ' })).toMatchObject({ ok: false, code: 'bad-args' })
  })

  it('refuses non-http(s) schemes', () => {
    for (const url of ['file:///etc/passwd', 'data:text/plain,hi', 'ftp://x.test/a']) {
      expect(parseFetchSource({ url, savePath: '/tmp/a.bin' })).toMatchObject({ ok: false, code: 'non-http-url' })
    }
  })

  it('explains that a relative url belongs on the linkSelector lane', () => {
    const parsed = parseFetchSource({ url: '/inline', savePath: '/tmp/a.pdf' })
    expect(parsed).toMatchObject({ ok: false, code: 'bad-args' })
    if (parsed.ok === false) expect(parsed.message).toContain('linkSelector')
  })
})

describe('parseHrefProbe', () => {
  it('resolves the single match into an absolute href', () => {
    expect(parseHrefProbe({ n: 1, attr: '/inline', href: 'http://127.0.0.1:18997/inline' })).toEqual({
      ok: true,
      href: 'http://127.0.0.1:18997/inline',
    })
  })

  it('zero matches is a terminal no-match that points back at the page', () => {
    const parsed = parseHrefProbe({ n: 0 })
    expect(parsed).toMatchObject({ ok: false, code: 'no-match', retry: 'never' })
    if (parsed.ok === false) expect(parsed.message).toContain('Read the real href from the page')
  })

  it('multiple matches is a terminal multiple-match', () => {
    const parsed = parseHrefProbe({ n: 3, href: 'http://x.test/a' })
    expect(parsed).toMatchObject({ ok: false, code: 'multiple-match', retry: 'never' })
    if (parsed.ok === false) expect(parsed.message).toContain('matched 3 elements')
  })

  it('refuses javascript: / empty hrefs', () => {
    expect(parseHrefProbe({ n: 1, attr: 'javascript:go()', href: '' })).toMatchObject({ ok: false, code: 'bad-href' })
    expect(parseHrefProbe({ n: 1, attr: null, href: null })).toMatchObject({ ok: false, code: 'bad-href' })
    expect(parseHrefProbe({ n: 1, attr: 'mailto:a@b.test', href: 'mailto:a@b.test' })).toMatchObject({ ok: false, code: 'non-http-url' })
  })

  it('a missing probe payload is its own failure, not a silent miss', () => {
    expect(parseHrefProbe(undefined)).toMatchObject({ ok: false, code: 'probe-failed' })
    expect(parseHrefProbe({})).toMatchObject({ ok: false, code: 'probe-failed' })
  })
})

describe('buildHrefProbeScript', () => {
  it('reads the live href and never navigates or clicks', () => {
    const script = buildHrefProbeScript({ pre: 'PRE\n', selector: 'a#inline', sentinel: '@@DSH_RESULT@@' })
    expect(script.startsWith('PRE\n')).toBe(true)
    expect(script).toContain('querySelectorAll(sel)')
    expect(script).toContain('new URL(attr, location.href).href')
    expect(script).toContain('console.log(\'@@DSH_RESULT@@\'')
    expect(script).not.toContain('.click(')
    expect(script).not.toContain('page.goto')
    expect(script).not.toContain('location.href =')
  })
})

describe('resolveDownloadEndpoint', () => {
  const probeOk = async (): Promise<string | null> => 'ws://127.0.0.1:9555/devtools/browser/abc'

  it('passes a ws endpoint straight through', async () => {
    const out = await resolveDownloadEndpoint({ kind: 'cdp', endpoint: 'ws://127.0.0.1:9555/devtools/browser/abc' }, probeOk)
    expect(out).toEqual({ ok: true, wsUrl: 'ws://127.0.0.1:9555/devtools/browser/abc' })
  })

  it('derives the debugger websocket from an http endpoint', async () => {
    const out = await resolveDownloadEndpoint({ kind: 'cdp', endpoint: 'http://127.0.0.1:9555/' }, probeOk)
    expect(out).toEqual({ ok: true, wsUrl: 'ws://127.0.0.1:9555/devtools/browser/abc' })
  })

  it('reports engine-unsupported for the channels that have no CDP endpoint', async () => {
    for (const kind of ['obscura', 'tabbit-cli', 'lightpanda', 'ego-cli']) {
      const out = await resolveDownloadEndpoint({ kind, endpoint: '' }, probeOk)
      expect(out).toMatchObject({ ok: false, code: 'engine-unsupported', retry: 'never' })
      if (out.ok === false) expect(out.message).toContain('CDP endpoint')
    }
    expect(await resolveDownloadEndpoint(null, probeOk)).toMatchObject({ ok: false, code: 'engine-unsupported' })
  })

  it('reports a dead http endpoint instead of pretending there is a browser', async () => {
    const out = await resolveDownloadEndpoint({ kind: 'cdp', endpoint: 'http://127.0.0.1:1' }, async () => null)
    expect(out).toMatchObject({ ok: false, code: 'fetch-failed' })
  })
})

describe('saveBytes', () => {
  it('writes the bytes and creates a missing parent directory', async () => {
    const savePath = path.join(dir, 'nested', 'deep', 'report.pdf')
    const out = await saveBytes({ savePath, bytes: PDF })
    expect(out).toEqual({ ok: true, path: savePath, bytes: PDF.length })
    expect(await readFile(savePath)).toEqual(PDF)
    expect((await readdir(path.dirname(savePath))).some((name) => name.includes('.part-'))).toBe(false)
  })

  it('refuses to overwrite an existing file and leaves it untouched', async () => {
    const savePath = path.join(dir, 'keep.pdf')
    await writeFile(savePath, 'original')
    const out = await saveBytes({ savePath, bytes: PDF })
    expect(out).toMatchObject({ ok: false, code: 'save-exists', retry: 'never' })
    expect(await readFile(savePath, 'utf8')).toBe('original')
  })

  it('answers empty-body for a zero-byte response', async () => {
    const out = await saveBytes({ savePath: path.join(dir, 'a.pdf'), bytes: Buffer.alloc(0) })
    expect(out).toMatchObject({ ok: false, code: 'empty-body' })
  })

  it('answers html-response for a login wall and writes nothing', async () => {
    const html = Buffer.from('<!DOCTYPE html><html><body>Please sign in</body></html>')
    const savePath = path.join(dir, 'wall.pdf')
    const out = await saveBytes({ savePath, bytes: html })
    expect(out).toMatchObject({ ok: false, code: 'html-response' })
    if (out.ok === false) expect(out.message).toContain('login wall')
    expect(await readdir(dir)).toEqual([])
  })

  it('answers not-pdf when a .pdf target receives something else', async () => {
    const out = await saveBytes({ savePath: path.join(dir, 'fake.pdf'), bytes: Buffer.from('{"error":"nope"}') })
    expect(out).toMatchObject({ ok: false, code: 'not-pdf' })
    expect(await readdir(dir)).toEqual([])
  })

  it('reports save-failed without leaving a .part-* file behind', async () => {
    const blocker = path.join(dir, 'blocker')
    await writeFile(blocker, 'not a directory')
    const out = await saveBytes({ savePath: path.join(blocker, 'child.pdf'), bytes: PDF })
    expect(out).toMatchObject({ ok: false, code: 'save-failed' })
    if (out.ok === false) expect(out.message).toContain('could not write')
    expect(await readdir(dir)).toEqual(['blocker'])
  })
})

describe('sniffContentType', () => {
  it('recognises PDF magic, HTML pages and opaque bytes', () => {
    expect(sniffContentType(PDF)).toBe('application/pdf')
    expect(sniffContentType(Buffer.from('\n  <!doctype html><html></html>'))).toBe('text/html')
    expect(sniffContentType(Buffer.from('<html>'))).toBe('text/html')
    expect(sniffContentType(Buffer.from([0x89, 0x50, 0x4e, 0x47]))).toBe('application/octet-stream')
  })
})

describe('error contract', () => {
  it('every declared code carries a retry verdict and a terminal set', () => {
    for (const code of DOWNLOAD_FETCH_CODES) {
      expect(['never', 'retry', 'reobserve']).toContain(retryForDownloadCode(code))
    }
    expect(retryForDownloadCode('save-exists')).toBe('never')
    expect(retryForDownloadCode('bad-args')).toBe('never')
    expect(retryForDownloadCode('timeout')).toBe('reobserve')
    expect(retryForDownloadCode('save-failed')).toBe('retry')
    expect(downloadError('http-status', 'boom')).toMatchObject({ ok: false, code: 'http-status', message: 'boom', retry: 'retry' })
  })
})
