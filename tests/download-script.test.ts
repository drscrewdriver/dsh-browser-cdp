import { describe, expect, it } from 'vitest'

import { buildEventDownloadScript } from '../src/download-source.ts'

const build = (over: Partial<Parameters<typeof buildEventDownloadScript>[0]> = {}): string =>
  buildEventDownloadScript({
    pre: '',
    sentinel: '@@DSH_RESULT@@',
    triggerSelector: '#go',
    triggerScript: '',
    savePath: '/tmp/out/report.pdf',
    timeoutMs: 30000,
    ...over,
  })

describe('bcdp_download event lane — issue #35 half 2 (swallowed failures)', () => {
  // The trojan assertion: reverting the fix puts `.catch(()=>null)` back and this
  // test goes red. It is the whole reason the save step was silent.
  it('never swallows a saveAs / path failure with .catch(()=>null)', () => {
    for (const script of [build(), build({ savePath: '' }), build({ triggerSelector: '', triggerScript: 'clickGo()' })]) {
      expect(script).not.toContain('.catch(()=>null)')
      expect(script).not.toContain('.catch(() => null)')
    }
  })

  it('reports a coded message when saveAs cannot write', () => {
    const script = build()
    expect(script).toContain('download save-failed')
    expect(script).toContain('the file was downloaded but not saved')
    expect(script).toContain(JSON.stringify('/tmp/out/report.pdf'))
    // The throw replaces the old null fallback: no "= null" assignment survives.
    expect(script).not.toMatch(/await __dl\.saveAs\([^)]*\)\.catch/)
  })

  it('treats an empty path() as a failure, not as a null result', () => {
    const script = build({ savePath: '' })
    expect(script).toContain('download path-failed')
    expect(script).toContain('if (!__final) throw new Error')
    expect(script).not.toMatch(/await __dl\.path\(\)\.catch/)
  })

  it('keeps the event-lane contract intact', () => {
    const script = build()
    expect(script).toContain("page.waitForEvent(\"download\", { timeout: 30000 })")
    expect(script).toContain('await page.locator("#go").click()')
    expect(script).toContain('suggestedFilename')
    expect(script).toContain('@@DSH_RESULT@@')
  })

  it('still explains itself when no trigger is supplied', () => {
    const script = build({ triggerSelector: '', triggerScript: '' })
    expect(script).toContain('no trigger given')
  })
})
