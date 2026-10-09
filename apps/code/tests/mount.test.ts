// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView } from '@codemirror/view'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { mountEditor } from '../src/index'

function context(file?: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
  }
}
const file = (name: string, bytes: Uint8Array): OfficeFile => ({
  id: 'f1',
  name,
  bytes,
  mimeType: 'text/plain',
  lastModified: 1,
})

afterEach(() => document.body.replaceChildren())

describe('Code & Text editor', () => {
  it('saves an unedited file byte for byte, BOM and encoding included', async () => {
    const original = file('notes.txt', new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00]))
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context(original))
    expect(await handle.save()).toBe(original)
    handle.dispose()
  })

  it('reports edits and writes them in the original encoding', async () => {
    const original = file('notes.txt', new Uint8Array([0xff, 0xfe, 0x48, 0x00]))
    const ctx = context(original)
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, ctx)
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    editor.dispatch({ changes: { from: 1, insert: 'i' } })
    flushSync()
    expect(ctx.onDirty).toHaveBeenCalledWith(true)
    const saved = await handle.save()
    expect([...saved.bytes]).toEqual([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00])
    handle.dispose()
  })

  it('keeps Windows line endings through an edit', async () => {
    const original = file('crlf.txt', new TextEncoder().encode('one\r\ntwo\r\n'))
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context(original))
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    editor.dispatch({ changes: { from: 0, insert: 'zero\r\n' } })
    flushSync()
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('zero\r\none\r\ntwo\r\n')
    handle.dispose()
  })

  it('refuses binary files', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    await expect(
      mountEditor(host, context(file('blob.bin', new Uint8Array([0, 1, 2, 3])))),
    ).rejects.toThrow(/not a text file/)
  })

  it('offers the shared File menu, routed to the shell', async () => {
    const ctx = context(file('a.md', new TextEncoder().encode('# A')))
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, ctx)
    host.querySelector<HTMLButtonElement>('.gladoffice-file-menu-trigger')!.click()
    flushSync()
    const items = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
    expect(items.map((item) => item.textContent?.trim().split(/\s/)[0])).toEqual([
      'Open…',
      'Save',
      'Save',
      'Export',
      'Print…',
    ])
    items[2]!.click()
    expect(ctx.request).toHaveBeenCalledWith('save-as')
    handle.dispose()
  })
})
