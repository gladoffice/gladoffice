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
  formatErrorReport,
  lastUncaughtError,
  recordUncaughtError,
  setEditorErrorHandler,
  watchUncaughtErrors,
} from '../src/error-report'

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
      Object.assign(new Error('Render crashed'), { stack: 'Error: Render crashed\n    at r' }),
      new Date('2026-10-25T09:00:00Z'),
    )
    const base = { version: '1', userAgent: 'UA', time: new Date('2026-10-25T10:00:00Z') }
    const text = formatErrorReport({
      ...base,
      message: 'Could not export',
      lastUncaught: lastUncaughtError(),
    })
    expect(text).toContain(
      'Last uncaught error (2026-10-25T09:00:00.000Z): Render crashed\nError: Render crashed\n    at r',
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
})
