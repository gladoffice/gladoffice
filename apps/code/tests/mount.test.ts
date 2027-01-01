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
    exportFile: vi.fn(async () => true),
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
    for (const original of [
      file('notes.txt', new Uint8Array([0xff, 0xfe, 0x48, 0x00, 0x69, 0x00])),
      file('data.json', new TextEncoder().encode('\ufeff{ "n": 1.2300 }\r\n')),
    ]) {
      const host = document.body.appendChild(document.createElement('div'))
      const handle = await mountEditor(host, context(original))
      host.querySelector<HTMLButtonElement>('[data-code-syntax]')!.click()
      flushSync()
      host.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]')!.click()
      flushSync()
      expect(await handle.save()).toMatchObject({ bytes: original.bytes, rev: 0 })
      handle.dispose()
    }
  })

  it('code runs left to right in every language, prose follows the interface', async () => {
    for (const [name, ltr] of [
      ['notes.txt', false],
      ['notes.md', false],
      ['page.ts', true],
    ] as const) {
      const host = document.body.appendChild(document.createElement('div'))
      const handle = await mountEditor(host, context(file(name, new TextEncoder().encode('a'))))
      expect(!!host.querySelector('.code-ltr .cm-scroller'), name).toBe(ltr)
      handle.dispose()
    }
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

  it('an edit made while a save writes is in the next save, after that save completes', async () => {
    // every change is a revision the shell hears (docs/spec/shell.md, Save state)
    const ctx = { ...context(file('notes.txt', new TextEncoder().encode('one'))), onEdit: vi.fn() }
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, ctx)
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    editor.dispatch({ changes: { from: 0, insert: 'a' } })
    flushSync()
    const writing = await handle.save()
    editor.dispatch({ changes: { from: 0, insert: 'b' } })
    flushSync()
    expect(ctx.onEdit).toHaveBeenLastCalledWith(2)
    handle.saved?.(writing, writing.rev)
    const next = await handle.save()
    expect(next.rev).toBe(2)
    expect(new TextDecoder().decode(next.bytes)).toBe('baone')
    expect(ctx.onDirty).not.toHaveBeenCalled()
    handle.dispose()
  })

  it('a capture reads the committed document before it awaits', async () => {
    const ctx = { ...context(file('notes.txt', new TextEncoder().encode('one'))), onEdit: vi.fn() }
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, ctx)
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    editor.dispatch({ changes: { from: 0, insert: 'a' } })
    flushSync()
    const capturing = handle.save()
    editor.dispatch({ changes: { from: 0, insert: 'b' } })
    flushSync()
    const capture = await capturing
    expect(capture.rev).toBe(1)
    expect(new TextDecoder().decode(capture.bytes)).toBe('aone')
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

  it('a new document is named from its first heading until it is saved', async () => {
    const ctx = context()
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, ctx)
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    expect((await handle.save()).name).toBe('Untitled.txt')
    editor.dispatch({ changes: { from: 0, insert: '# Trip plan\n\nDay one' } })
    flushSync()
    expect((await handle.save()).name).toBe('Trip plan.md')
    // the preview turns on for the Markdown it now is
    expect(host.querySelector('.code-preview')).not.toBeNull()
    editor.dispatch({ changes: { from: 2, to: 6, insert: 'Road' } })
    flushSync()
    expect((await handle.save()).name).toBe('Road plan.md')
    // saved under a name of the user's choosing: that name stays
    handle.saved?.({ ...(await handle.save()), name: 'mine.md' })
    editor.dispatch({ changes: { from: 0, to: 11, insert: '# Other' } })
    flushSync()
    expect((await handle.save()).name).toBe('mine.md')
    handle.dispose()
  })

  it('a new document renamed with an extension keeps that name', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context())
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    // a name without an extension leaves the heading naming on
    handle.rename?.('notes')
    expect((await handle.save()).name).toBe('Untitled.txt')
    handle.rename?.('test_inventory.py')
    expect((await handle.save()).name).toBe('test_inventory.py')
    // a heading no longer renames it
    editor.dispatch({ changes: { from: 0, insert: '# Inventory tests\n' } })
    flushSync()
    const saved = await handle.save()
    expect(saved.name).toBe('test_inventory.py')
    expect(saved.mimeType).not.toBe('text/markdown')
    handle.dispose()
  })

  it("the workspace control runs the editor's own history and goes to a line", async () => {
    const original = file('notes.txt', new TextEncoder().encode('one\ntwo\nthree'))
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context(original))
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    expect(await handle.undo!()).toBe(false)
    editor.dispatch({ changes: { from: 0, insert: 'zero\n' } })
    expect(await handle.undo!()).toBe(true)
    expect(editor.state.doc.toString()).toBe('one\ntwo\nthree')
    expect(await handle.redo!()).toBe(true)
    expect(editor.state.doc.line(1).text).toBe('zero')
    expect(await handle.navigate!({ line: 3 })).toBe(true)
    expect(editor.state.selection.main.head).toBe(editor.state.doc.line(3).from)
    expect(await handle.navigate!({ line: 9 })).toBe(false)
    expect(await handle.navigate!({ page: 1 })).toBe(false)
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
    // File starts with New (docs/spec/shell.md, New and Open with)
    expect(items.map((item) => item.textContent?.trim().split(/\s/)[0])).toEqual([
      'New',
      'Open…',
      'Save',
      'Save',
      'Rename…',
      'Export',
      'Export',
      'Print…',
    ])
    items[3]!.click()
    expect(ctx.request).toHaveBeenCalledWith('save-as')
    handle.dispose()
  })

  it('an edit typed while a save is written is kept by the next save', async () => {
    const original = file('notes.txt', new TextEncoder().encode('a'))
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context(original))
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    editor.dispatch({ changes: { from: 1, insert: 'b' } })
    flushSync()
    const captured = await handle.save()
    // typed while the shell writes "ab"
    editor.dispatch({ changes: { from: 2, insert: 'c' } })
    flushSync()
    handle.saved?.({ ...captured, lastModified: 2 })
    expect(new TextDecoder().decode((await handle.save()).bytes)).toBe('abc')
    handle.dispose()
  })

  it('a save that matches the text leaves the file unedited', async () => {
    const original = file('notes.txt', new TextEncoder().encode('a\r\nb\r\n'))
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context(original))
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    editor.dispatch({ changes: { from: 0, insert: 'z\r\n' } })
    flushSync()
    const written = { ...(await handle.save()), lastModified: 2 }
    handle.saved?.(written)
    expect((await handle.save()).bytes).toBe(written.bytes)
    handle.dispose()
  })

  it('an untitled file keeps one id across captures', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, context())
    const editor = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    editor.dispatch({ changes: { from: 0, insert: 'x' } })
    flushSync()
    const first = await handle.save({ background: true })
    editor.dispatch({ changes: { from: 1, insert: 'y' } })
    flushSync()
    const second = await handle.save({ background: true })
    expect(second.id).toBe(first.id)
    handle.dispose()
  })
})
