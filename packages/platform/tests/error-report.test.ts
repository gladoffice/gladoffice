// SPDX-License-Identifier: Apache-2.0
// The user-driven bug report (docs/spec/quality.md, Bug reports): plain text the user
// copies and sends, with no document content and no request.
import { describe, expect, it, vi } from 'vitest'
import {
  BUG_REPORT_EMAIL,
  BUG_REPORT_ISSUES,
  canCopyEditorError,
  copyEditorError,
  copyText,
  errorDetails,
  isInputError,
  lastUncaughtError,
  loadReportPage,
  openErrorReport,
  recordUncaughtError,
  setEditorErrorHandler,
  setReportFileNames,
  watchUncaughtErrors,
} from '../src/error-report'
import { PlatformError } from '../src/errors'
import { browserAndSystem, formatErrorReport, issueUrl } from '../src/report-page'

describe('Report on GitHub', () => {
  const report = { version: '1', userAgent: '', message: 'Broken' }

  it('without the text of the report, the click opens the issue list and copies nothing', async () => {
    const open = vi.fn()
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('window', { open })
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    vi.doMock('../src/report-page', () => {
      throw new Error('Failed to fetch dynamically imported module')
    })
    expect(await openErrorReport(report)).toEqual({ url: BUG_REPORT_ISSUES, copied: false })
    expect(open).toHaveBeenCalledWith(BUG_REPORT_ISSUES, '_blank', 'noopener,noreferrer')
    expect(writeText).not.toHaveBeenCalled()

    // fetched later, the next click opens the prefilled page before it awaits anything
    vi.doUnmock('../src/report-page')
    await loadReportPage()
    open.mockClear()
    const done = openErrorReport(report)
    expect(open).toHaveBeenCalledTimes(1)
    expect(open.mock.calls[0]![0]).toContain('/issues/new?title=')
    expect((await done).copied).toBe(true)
    vi.unstubAllGlobals()
  })
})

describe('error reports', () => {
  it('an error report names version, browser, editor and error, and no document content', () => {
    const error = new Error('Could not read the workbook')
    error.stack = 'Error: Could not read the workbook\n    at open (assets/sheets-1a2b.js:1:2)'
    const text = formatErrorReport({
      version: '1.0.0-alpha.1 (abc1234)',
      userAgent: 'Mozilla/5.0 Test',
      language: 'fr',
      editor: 'sheets',
      time: new Date('2026-10-25T10:00:00Z'),
      ...errorDetails(error),
    })
    expect(text).toContain('Version: 1.0.0-alpha.1 (abc1234)')
    expect(text).toContain('Browser: Mozilla/5.0 Test')
    expect(text).toContain('Language: fr')
    expect(text).toContain('Editor: sheets')
    expect(text).toContain('Time: 2026-10-25T10:00:00.000Z')
    expect(text).toContain('Error: Could not read the workbook')
    expect(text).toContain('at open (assets/sheets-1a2b.js:1:2)')
    expect(text).toContain('No document content is included.')
    expect(BUG_REPORT_ISSUES).toBe('https://github.com/gladoffice/gladoffice/issues')
    expect(BUG_REPORT_EMAIL).toBe('contact@gladoffice.com')
  })

  it('names the shell and an unknown version when there is no editor or build version', () => {
    const text = formatErrorReport({ version: '', userAgent: 'UA', message: 'Broken' })
    expect(text).toContain('Version: unknown')
    expect(text).toContain('Editor: shell')
    expect(text).not.toContain('Stack:')
  })

  it('a long stack is cut', () => {
    const text = formatErrorReport({
      version: '1',
      userAgent: 'UA',
      message: 'Deep',
      stack: 'x'.repeat(10_000),
    })
    expect(text.length).toBeLessThan(4_600)
    expect(text).toContain('…')
  })

  it('an error report reads a thrown string or object', () => {
    expect(errorDetails('plain failure')).toEqual({ message: 'plain failure' })
    expect(errorDetails({ message: 'from a frame', stack: 'at frame' })).toEqual({
      message: 'from a frame',
      stack: 'at frame',
    })
    expect(errorDetails(undefined).message).toBe('Unknown error')
  })
})

describe('copying', () => {
  it('copies through the clipboard API', async () => {
    const writeText = vi.fn(async () => {})
    expect(await copyText('report', { clipboard: { writeText } })).toBe(true)
    expect(writeText).toHaveBeenCalledWith('report')
  })

  it('copying an error report falls back to a selected text area', async () => {
    const area = { value: '', style: {}, setAttribute: vi.fn(), select: vi.fn(), remove: vi.fn() }
    const document = {
      createElement: vi.fn(() => area),
      body: { append: vi.fn() },
      execCommand: vi.fn(() => true),
    }
    const clipboard = { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) }
    expect(await copyText('report', { clipboard, document })).toBe(true)
    expect(area.value).toBe('report')
    expect(area.select).toHaveBeenCalled()
    expect(document.execCommand).toHaveBeenCalledWith('copy')
    expect(area.remove).toHaveBeenCalled()
  })

  it('says so when neither way can copy', async () => {
    expect(await copyText('report', {})).toBe(false)
  })
})

describe('editor errors and uncaught errors', () => {
  it('an uncaught error or rejection is kept for the next report', () => {
    const target = new EventTarget() as unknown as Window
    const stop = watchUncaughtErrors(target)
    const thrown = new Error('Layout failed')
    thrown.stack = 'Error: Layout failed\n    at layout (artboard.js:9:9)'
    const failed = Object.assign(new Event('error'), { error: thrown, message: 'Uncaught Error' })
    target.dispatchEvent(failed)
    expect(lastUncaughtError()).toMatchObject({ message: 'Layout failed', stack: thrown.stack })
    target.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'No worker' }))
    expect(lastUncaughtError()).toMatchObject({ message: 'No worker' })
    expect(lastUncaughtError()!.time).toBeInstanceOf(Date)
    stop()
    target.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: 'Later' }))
    expect(lastUncaughtError()!.message).toBe('No worker')
  })

  it('a report names the last uncaught error unless it is the one reported', () => {
    recordUncaughtError(
      Object.assign(new Error('Render crashed'), {
        stack: 'Error: Render crashed\n    at r (r.js:1:1)',
      }),
      new Date('2026-10-25T09:00:00Z'),
    )
    const base = { version: '1', userAgent: 'UA', time: new Date('2026-10-25T10:00:00Z') }
    const text = formatErrorReport({
      ...base,
      message: 'Could not export',
      lastUncaught: lastUncaughtError(),
    })
    expect(text).toContain(
      'Last uncaught error (2026-10-25T09:00:00.000Z): Render crashed\nError: Render crashed\n    at r (r.js:1:1)',
    )
    const same = formatErrorReport({
      ...base,
      ...lastUncaughtError()!,
      lastUncaught: lastUncaughtError(),
    })
    expect(same).not.toContain('Last uncaught error')
  })

  it("an editor's Copy error details goes to the host's handler", () => {
    setEditorErrorHandler(undefined)
    expect(canCopyEditorError()).toBe(false)
    // without a host the action does nothing
    copyEditorError(new Error('Lost'))
    const handler = vi.fn()
    setEditorErrorHandler(handler)
    expect(canCopyEditorError()).toBe(true)
    const error = Object.assign(new Error('Export failed'), {
      stack: 'Error: Export failed\n  at x',
    })
    copyEditorError(error, 'code')
    copyEditorError('Plain message')
    expect(handler).toHaveBeenNthCalledWith(1, {
      message: 'Export failed',
      stack: 'Error: Export failed\n  at x',
      editor: 'code',
    })
    expect(handler).toHaveBeenNthCalledWith(2, { message: 'Plain message' })
    setEditorErrorHandler(undefined)
  })

  it("a refusal about the user's own input offers no report", () => {
    setEditorErrorHandler(vi.fn())
    const named = new PlatformError('Choose a file name ending in .webm.', 'wrong-extension', 'x')
    expect(isInputError(named)).toBe(true)
    expect(isInputError(new PlatformError('Not allowed.', 'read-denied', 'x'))).toBe(true)
    // the shell's export rewords it in the UI language, the cause still says what it was
    expect(isInputError(new Error('Wählen Sie .webm', { cause: named }))).toBe(true)
    // the frame's error, from the shell's `exported` answer
    expect(isInputError(Object.assign(new Error('Choose…'), { input: true }))).toBe(true)
    expect(canCopyEditorError(named)).toBe(false)
    for (const unexpected of [
      new PlatformError('Write failed: disk full', 'io-error', 'x'),
      new Error('Export failed'),
      'Plain message',
      undefined,
    ]) {
      expect(isInputError(unexpected)).toBe(false)
      expect(canCopyEditorError(unexpected)).toBe(true)
    }
    setEditorErrorHandler(undefined)
  })
})

const CHROME_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

/** The title and body an issue address carries. */
function issueParts(url: string) {
  const parsed = new URL(url)
  return {
    page: `${parsed.origin}${parsed.pathname}`,
    keys: [...parsed.searchParams.keys()],
    title: parsed.searchParams.get('title')!,
    body: parsed.searchParams.get('body')!,
  }
}

describe('the GitHub issue page', () => {
  it('the issue address is a GitHub new-issue page whose title and body decode to the report', () => {
    recordUncaughtError(
      Object.assign(new Error('Worker died'), { stack: 'Error: Worker died\n    at w (w.js:1:1)' }),
      new Date('2026-11-13T08:00:00Z'),
    )
    const url = issueUrl({
      version: '1.0.0-alpha.1 (abc1234)',
      userAgent: CHROME_WINDOWS,
      language: 'fr',
      editor: 'sheets',
      time: new Date('2026-11-13T09:00:00Z'),
      message: 'Could not read the workbook\nsecond line',
      stack: 'Error: Could not read the workbook\n    at open (assets/sheets-1a2b.js:1:2)',
      lastUncaught: lastUncaughtError(),
      fileNames: [],
    })
    const { page, keys, title, body } = issueParts(url)
    expect(page).toBe('https://github.com/gladoffice/gladoffice/issues/new')
    expect(url.startsWith(`${BUG_REPORT_ISSUES}/new?`)).toBe(true)
    expect(keys).toEqual(['title', 'body'])
    expect(title).toBe('[sheets] Could not read the workbook')
    const sections = body.split('\n').filter((line) => line.startsWith('### '))
    expect(sections).toEqual([
      '### What I did',
      '### Error',
      '### Stack',
      '### Environment',
      '### Last uncaught error (2026-11-13T08:00:00.000Z)',
    ])
    // the user's own line comes first, before anything else
    expect(body.indexOf('### What I did')).toBe(0)
    expect(body).toContain('Describe what you were doing')
    // a parser may show its source in the lines after the first
    expect(body).toContain('Could not read the workbook')
    expect(body).not.toContain('second line')
    expect(body).toContain('at open (assets/sheets-1a2b.js:1:2)')
    expect(body).toContain('- Version: 1.0.0-alpha.1 (abc1234)')
    expect(body).toContain('- Browser: Chrome 131 on Windows')
    expect(body).toContain(`- User agent: \`${CHROME_WINDOWS}\``)
    expect(body).toContain('- Language: fr')
    expect(body).toContain('- Editor: sheets')
    expect(body).toContain('- Time: 2026-11-13T09:00:00.000Z')
    expect(body).toContain('at w (w.js:1:1)')
    expect(body).toContain('No document content or file names are included.')
  })

  it('the issue title names the editor and the first line of the message, cut to 80 characters', () => {
    const base = { version: '1', userAgent: 'UA', fileNames: [] }
    expect(issueParts(issueUrl({ ...base, message: 'Broken' })).title).toBe('[shell] Broken')
    const title = issueParts(issueUrl({ ...base, editor: 'docs', message: 'x'.repeat(200) })).title
    expect(title.length).toBe(80)
    expect(title.startsWith('[docs] xxx')).toBe(true)
    expect(title.endsWith('…')).toBe(true)
  })

  it('a huge stack and a non-ASCII message keep the issue address under 8,000 characters', () => {
    const message = 'Не удалось открыть 文件 😀 '.repeat(400)
    const huge = (label: string) =>
      Array.from({ length: 3000 }, (_, i) => `    at ${label}${i} (x.js:${i}:1)`).join('\n')
    recordUncaughtError({ message: 'Ещё одна ошибка 💥', stack: huge('uncaught') })
    const url = issueUrl({
      version: '1',
      userAgent: CHROME_WINDOWS,
      editor: 'docs',
      message,
      stack: huge('frame'),
      lastUncaught: lastUncaughtError(),
      fileNames: [],
    })
    expect(url.length).toBeLessThanOrEqual(8000)
    // it still decodes: no character was split
    const { title, body } = issueParts(url)
    expect(title.startsWith('[docs] Не удалось открыть 文件 😀')).toBe(true)
    expect(body.indexOf('### What I did')).toBe(0)
    expect(body).toContain('### Environment')
    expect(body).toContain('- Browser: Chrome 131 on Windows')
    expect(body).toContain('…')
    expect(body).not.toContain('\uFFFD')
    // the stack is cut before the message: a short message survives a huge stack
    const short = issueParts(
      issueUrl({
        version: '1',
        userAgent: 'UA',
        message: 'Short',
        stack: huge('s'),
        fileNames: [],
      }),
    ).body
    expect(short).toContain('Short')
    expect(short).toContain('at s0 (x.js:0:1)')
  })

  it('the report replaces known file names, file-like names and blob, data and file URLs and local paths', () => {
    setReportFileNames(() => ['Quarterly plan.docx', 'notes'])
    const report = {
      version: '1',
      userAgent: 'UA',
      editor: 'docs',
      message:
        'Could not open Quarterly plan.docx; “Budget 2027.xlsx” and photo.heic failed; notes too',
      stack: [
        'Error: Could not open Quarterly plan.docx',
        '    at load (blob:https://gladoffice.com/2b9c-41d7)',
        '    at read (data:application/pdf;base64,JVBERi0xLjcK)',
        '    at f (file:///home/tom/Secret%20Folder/a.js:1:1)',
        '    at g (/Users/tom/Documents/x.js:2:2)',
        '    at h (C:\\Users\\Tom\\Desktop\\y.js:3:3)',
        '    at open (https://gladoffice.com/assets/docs-1a2b.js:4:4)',
      ].join('\n'),
    }
    const text = formatErrorReport(report)
    const { title, body } = issueParts(issueUrl(report))
    for (const shown of [text, title, body]) {
      expect(shown).not.toMatch(/Quarterly|Budget|photo|notes too|tom|Tom|Secret|2b9c|JVBERi/)
    }
    expect(text).toContain('Could not open <file>; “<file>” and <file> failed; <file> too')
    expect(title).toBe('[docs] Could not open <file>; “<file>” and <file> failed; <file> too')
    expect(body).toContain('at load (blob:<url>)')
    expect(body).toContain('at read (data:<…>)')
    expect(body).toContain('at f (file:<path>)')
    expect(body).toContain('at g (<path>)')
    expect(body).toContain('at h (<path>)')
    // the app's own script addresses stay readable
    expect(body).toContain('at open (https://gladoffice.com/assets/docs-1a2b.js:4:4)')
    setReportFileNames(undefined)
  })

  it('the browser and system read from common user agents', () => {
    expect(browserAndSystem(CHROME_WINDOWS)).toBe('Chrome 131 on Windows')
    expect(
      browserAndSystem(
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
      ),
    ).toBe('Safari 18.1 on macOS')
    expect(
      browserAndSystem('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0'),
    ).toBe('Firefox 133 on Linux')
    expect(
      browserAndSystem(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.70',
      ),
    ).toBe('Edge 131 on Windows')
    expect(
      browserAndSystem(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari 18.1 on iOS')
    expect(
      browserAndSystem(
        'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      ),
    ).toBe('Chrome 131 on Android')
    expect(browserAndSystem('')).toBe('unknown')
  })
})
