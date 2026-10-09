// SPDX-License-Identifier: Apache-2.0
// The toolbar and status bar around the text: find, wrap, preview, syntax,
// cursor position, encoding and line endings.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView } from '@codemirror/view'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { mountEditor } from '../src/index'

const save = vi.fn(async (file: OfficeFile) => file)
const context = (file?: OfficeFile): EditorContext => ({
  file,
  lang: 'en',
  platform: { files: { save } } as unknown as EditorContext['platform'],
  onDirty: vi.fn(),
  onTitle: vi.fn(),
  request: vi.fn(),
})
const file = (name: string, bytes: Uint8Array | string): OfficeFile => ({
  id: 'f1',
  name,
  bytes: typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes,
  mimeType: 'text/plain',
  lastModified: 1,
})

async function open(original?: OfficeFile) {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, context(original))
  const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
  const status = () => host.querySelector('.code-status')!.textContent!.replace(/\s+/g, ' ')
  const button = (name: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('.code-toolbar button')].find(
      (b) => b.textContent?.trim() === name,
    )!
  return { host, handle, view, status, button }
}

afterEach(() => document.body.replaceChildren())

describe('Code & Text chrome', () => {
  it('shows the cursor position and follows it', async () => {
    const { view, status, handle } = await open(file('a.txt', 'one\ntwo\nthree'))
    expect(status()).toContain('Ln 1, Col 1')
    view.dispatch({ selection: { anchor: 6 } })
    flushSync()
    expect(status()).toContain('Ln 2, Col 3')
    handle.dispose()
  })

  it('names the encoding, byte-order mark and line endings', async () => {
    const utf16 = await open(
      file('w.txt', new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x0d, 0x00, 0x0a, 0x00])),
    )
    expect(utf16.status()).toContain('UTF-16 LE BOM')
    expect(utf16.status()).toContain('CRLF')
    utf16.handle.dispose()
    const plain = await open(file('u.txt', 'a\nb'))
    expect(plain.status()).toContain('UTF-8')
    expect(plain.status()).not.toContain('BOM')
    expect(plain.status()).toContain('LF')
    plain.handle.dispose()
  })

  it('wrap is a pressed/unpressed toggle that wraps the text', async () => {
    const { host, button, handle } = await open(file('a.txt', 'x'))
    const wrap = button('Wrap lines')
    expect(wrap.getAttribute('aria-pressed')).toBe('false')
    wrap.click()
    flushSync()
    expect(wrap.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('.cm-content')!.classList.contains('cm-lineWrapping')).toBe(true)
    handle.dispose()
  })

  it('find opens the search panel', async () => {
    const { host, button, handle } = await open(file('a.txt', 'x'))
    expect(host.querySelector('.cm-search')).toBeNull()
    button('Find').click()
    flushSync()
    expect(host.querySelector('.cm-search')).not.toBeNull()
    handle.dispose()
  })

  it('preview is a toggle only for previewable files', async () => {
    const md = await open(file('a.md', '# A'))
    const preview = md.button('Preview')
    expect(preview.getAttribute('aria-pressed')).toBe('true')
    expect(md.host.querySelector('.code-preview')).not.toBeNull()
    preview.click()
    flushSync()
    expect(md.host.querySelector('.code-preview')).toBeNull()
    md.handle.dispose()
    const txt = await open(file('a.txt', 'x'))
    expect(txt.button('Preview')).toBeUndefined()
    txt.handle.dispose()
  })

  it('the syntax follows the file name and can be changed', async () => {
    const { host, status, handle } = await open(file('notes', 'x'))
    const select = host.querySelector<HTMLSelectElement>('.code-syntax')!
    expect(select.value).toBe('plain')
    expect(status()).toContain('Plain text')
    select.value = 'json'
    select.dispatchEvent(new Event('change'))
    flushSync()
    expect(status()).toContain('JSON')
    handle.dispose()
    const md = await open(file('a.md', '# A'))
    expect(md.host.querySelector<HTMLSelectElement>('.code-syntax')!.value).toBe('markdown')
    md.handle.dispose()
  })

  it('File › Print prints from a sandboxed frame that cannot run script', async () => {
    const { host, handle } = await open(file('a.md', '# Printed'))
    host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    const item = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) =>
      b.textContent?.startsWith('Print…'),
    )!
    expect(item).toBeDefined()
    item.click()
    await vi.waitFor(() => expect(document.querySelector('iframe.code-print')).not.toBeNull())
    const frame = document.querySelector<HTMLIFrameElement>('iframe.code-print')!
    expect(frame.getAttribute('sandbox')).toBe('allow-modals allow-same-origin')
    expect(frame.srcdoc).toContain('<h1>Printed</h1>')
    handle.dispose()
  })

  it('the preview frame never runs script', async () => {
    const { host, handle } = await open(file('a.md', '# A'))
    const sandbox = host.querySelector('.code-preview iframe')!.getAttribute('sandbox')!
    expect(sandbox.split(/\s+/)).not.toContain('allow-scripts')
    handle.dispose()
  })

  it('File › Export as Word saves a .docx of a Markdown file through the platform', async () => {
    save.mockClear()
    const md = await open(file('report.md', '# Report\n\n- one\n'))
    md.host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    const item = [...md.host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((b) =>
      b.textContent?.startsWith('Export as Word…'),
    )!
    item.click()
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1), { timeout: 10_000 })
    const [docx, options] = save.mock.calls[0]! as unknown as [OfficeFile, { saveAs?: boolean }]
    expect(docx.name).toBe('report.docx')
    expect([...docx.bytes.subarray(0, 2)]).toEqual([0x50, 0x4b])
    expect(options).toEqual({ saveAs: true })
    md.handle.dispose()
    // plain text has no Word export
    const txt = await open(file('a.txt', 'x'))
    txt.host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    expect(txt.host.textContent).not.toContain('Export as Word')
    txt.handle.dispose()
  })

  it('saving under a new name switches the preview and syntax to match', async () => {
    const { host, handle } = await open()
    expect(host.querySelector('.code-preview')).toBeNull()
    handle.saved?.({ ...file('notes.md', '# Notes'), id: 'n1' })
    flushSync()
    await vi.waitFor(() => expect(host.querySelector('.code-preview')).not.toBeNull())
    expect(host.querySelector<HTMLSelectElement>('.code-syntax')!.value).toBe('markdown')
    expect((await handle.save()).name).toBe('notes.md')
    handle.dispose()
  })

  it('spelling is off for code and can be turned on', async () => {
    const { host, button, handle } = await open(file('notes.txt', 'teh'))
    const content = host.querySelector('.cm-content')!
    expect(content.getAttribute('spellcheck')).toBe('false')
    const spelling = button('Check spelling')
    expect(spelling.getAttribute('aria-pressed')).toBe('false')
    spelling.click()
    flushSync()
    expect(spelling.getAttribute('aria-pressed')).toBe('true')
    expect(content.getAttribute('spellcheck')).toBe('true')
    handle.dispose()
  })

  it('a Markdown outline lists the headings and jumps to one', async () => {
    const { host, button, status, handle } = await open(
      file('doc.md', '# Title\n\ntext\n\n## Part two\n\nmore\n'),
    )
    button('Outline').click()
    flushSync()
    const entries = [...host.querySelectorAll<HTMLButtonElement>('.code-outline [role="menuitem"]')]
    expect(entries.map((e) => e.textContent?.trim())).toEqual(['Title', 'Part two'])
    entries[1]!.click()
    flushSync()
    expect(status()).toContain('Ln 5, Col 1')
    expect(host.querySelector('.code-outline')).toBeNull()
    handle.dispose()
    const txt = await open(file('a.txt', 'x'))
    expect(txt.button('Outline')).toBeUndefined()
    txt.handle.dispose()
  })

  it('a new document is UTF-8 plain text', async () => {
    const { status, handle } = await open()
    expect(status()).toContain('UTF-8')
    expect(status()).toContain('Plain text')
    handle.dispose()
  })
})
