// SPDX-License-Identifier: Apache-2.0
// The Email viewer in its frame (docs/spec/viewers.md, Email).
import type { EditorContext, OfficeFile, Platform } from '@gladoffice/platform'
import { PDFDocument } from 'pdf-lib'
import { afterEach, expect, test, vi } from 'vitest'
import { mountEditor } from '../src/index'
import { emailPdf } from '../src/email-pdf'
import { parseEml } from '../src/mime'

HTMLElement.prototype.showPopover ??= () => {}
HTMLElement.prototype.hidePopover ??= () => {}

const eml = new TextEncoder().encode(
  [
    'From: Ann <ann@example.com>',
    'To: bob@example.com',
    'Subject: Lunch',
    'Date: Tue, 10 Nov 2026 09:30:00 +0000',
    'Content-Type: multipart/mixed; boundary=b',
    '',
    '--b',
    'Content-Type: text/html; charset=utf-8',
    '',
    '<p>Noon at <b>the café</b>?</p><script>parent.alert(1)</script>',
    '--b',
    'Content-Type: text/plain; name=menu.txt',
    'Content-Disposition: attachment; filename=menu.txt',
    '',
    'Soup',
    '--b--',
  ].join('\r\n'),
)

function file(bytes: Uint8Array, name: string): OfficeFile {
  return { id: 'f', name, bytes, mimeType: 'message/rfc822', lastModified: 1 }
}

let container: HTMLElement
afterEach(() => container?.remove())

function context(overrides: Partial<EditorContext> = {}): EditorContext {
  return {
    file: file(eml, 'Lunch.eml'),
    platform: {} as Platform,
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    openNew: vi.fn(),
    onOpenFailed: vi.fn(),
    ...overrides,
  }
}

/** what the app sends a content frame once its page says it is ready (content-frame.ts) */
function shownIn(frame: HTMLIFrameElement): string {
  const sent: unknown[] = []
  frame.contentWindow!.postMessage = ((message: unknown) =>
    sent.push(message)) as Window['postMessage']
  dispatchEvent(
    new MessageEvent('message', {
      source: frame.contentWindow,
      origin: 'null',
      data: { type: 'gladoffice-content-ready' },
    }),
  )
  return String((sent[0] as { html?: unknown } | undefined)?.html ?? '')
}

test('an eml opens with its headers, a sandboxed body and its attachments', async () => {
  container = document.createElement('div')
  document.body.append(container)
  const ctx = context()
  const handle = await mountEditor(container, ctx)
  expect(container.querySelector('[data-email-subject]')!.textContent).toBe('Lunch')
  expect(container.querySelector('[data-email-header="from"]')!.textContent).toBe(
    'Ann <ann@example.com>',
  )
  const frame = container.querySelector<HTMLIFrameElement>('iframe[data-email-body]')!
  // on the content origin, never with the app's: its page runs only its own script
  expect(frame.getAttribute('sandbox')).not.toContain('allow-same-origin')
  expect(frame.getAttribute('src')).toMatch(/^http:\/\/localhost:\d+\/show\.html$/)
  expect(frame.hasAttribute('srcdoc')).toBe(false)
  const body = shownIn(frame)
  expect(body).toContain('the café')
  expect(body).not.toContain('<script')
  const open = container.querySelector<HTMLButtonElement>('[aria-label="Open menu.txt"]')!
  open.click()
  expect(ctx.openNew).toHaveBeenCalledWith(expect.objectContaining({ name: 'menu.txt' }))
  container.querySelector<HTMLButtonElement>('[aria-label="Save menu.txt"]')!.click()
  expect(ctx.exportFile).toHaveBeenCalledWith(expect.objectContaining({ name: 'menu.txt' }))
  // the saved and the opened file are the attachment's own bytes and type
  for (const [given] of [
    vi.mocked(ctx.exportFile).mock.calls.at(-1)!,
    vi.mocked(ctx.openNew!).mock.calls.at(-1)!,
  ]) {
    expect(new TextDecoder().decode(given.bytes)).toBe('Soup')
    expect(given.mimeType).toBe('text/plain')
  }
  expect(handle.saveFormats!().map((f) => f.id)).toEqual(['pdf', 'eml'])
  // an eml saves as itself
  const saved = await handle.save({ format: 'eml' })
  expect(saved.bytes).toEqual(eml)
  handle.dispose()
})

test('an attachment that cannot be saved says why, until the next Save', async () => {
  container = document.createElement('div')
  document.body.append(container)
  const exportFile = vi.fn(async () => true)
  exportFile.mockRejectedValueOnce(new Error('Write permission was denied.'))
  const handle = await mountEditor(container, context({ exportFile }))
  const alert = () => container.querySelector('[role="alert"]')?.textContent
  const save = container.querySelector<HTMLButtonElement>('[aria-label="Save menu.txt"]')!
  save.click()
  await vi.waitFor(() => expect(alert()).toBe('Write permission was denied.'))
  save.click()
  await vi.waitFor(() => expect(alert()).toBeUndefined())
  handle.dispose()
})

test('an attachment the shell does not open can only be saved', async () => {
  container = document.createElement('div')
  document.body.append(container)
  const ctx = context({ canOpen: vi.fn(() => false) })
  const handle = await mountEditor(container, ctx)
  expect(container.querySelector('[aria-label="Save menu.txt"]')).not.toBeNull()
  expect(ctx.canOpen).toHaveBeenCalledWith('menu.txt', expect.any(String))
  expect(container.querySelector('[aria-label="Open menu.txt"]')).toBeNull()
  handle.dispose()
})

test('a message saves as a PDF with its headers and body', async () => {
  const labels = {
    from: 'From',
    to: 'To',
    cc: 'Cc',
    date: 'Date',
    attachments: 'Attachments',
    noSubject: '(no subject)',
  }
  const bytes = await emailPdf(parseEml(eml), labels, 'Tuesday', { standardFonts: true })
  const pdf = await PDFDocument.load(bytes)
  expect(pdf.getPageCount()).toBe(1)
  expect(pdf.getTitle()).toBe('Lunch')
})

test('a file that is not a message reports the failure', async () => {
  container = document.createElement('div')
  const ctx = context({ file: file(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2]), 'x.msg') })
  await expect(mountEditor(container, ctx)).rejects.toThrow()
  expect(ctx.onOpenFailed).toHaveBeenCalledWith(
    'This file is not an email message that can be read',
    // not a browser limit (platform EditorContext.onOpenFailed)
    false,
  )
})

test('bytes with no header field are not a message', async () => {
  container = document.createElement('div')
  const noise = new Uint8Array([0x26, 0xe4, 0x5a, 0x57, 0x9c, 0x0a, 0xaf, 0xa1, 0x3a, 0x73, 0xb9])
  const ctx = context({ file: file(noise, 'bad.eml') })
  await expect(mountEditor(container, ctx)).rejects.toThrow()
  expect(ctx.onOpenFailed).toHaveBeenCalledWith(
    'This file is not an email message that can be read',
    false,
  )
  // an empty file is an empty message, not a failure
  expect(parseEml(new Uint8Array()).subject).toBe('')
})
