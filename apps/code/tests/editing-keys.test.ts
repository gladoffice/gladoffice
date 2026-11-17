// SPDX-License-Identifier: Apache-2.0
// The keys Code & Text binds (CodeMirror's history, editing, bracket and Tab keymaps), quick
// access and the syntax choice, each checked by the text or the highlighting they leave
// (docs/spec/editors.md, Code & Text; docs/testing/coverage/code.json).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { mountEditor } from '../src/index'

const file = (name: string, text: string): OfficeFile => ({
  id: 'f1',
  name,
  bytes: new TextEncoder().encode(text),
  mimeType: 'text/plain',
  lastModified: 1,
})

async function open(name: string, contents: string) {
  const host = document.body.appendChild(document.createElement('div'))
  const context = {
    file: file(name, contents),
    lang: 'en',
    platform: { files: { save: vi.fn() }, dialogs: { alert: vi.fn() } },
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  } as unknown as EditorContext
  const handle = await mountEditor(host, context)
  const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
  /** A key as CodeMirror's keymaps see it; Ctrl is Mod off a Mac. */
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const handled = runScopeHandlers(
      view,
      new KeyboardEvent('keydown', { key, cancelable: true, ...init }),
      'editor',
    )
    flushSync()
    return handled
  }
  const text = () => view.state.doc.toString()
  const at = (pos: number) => view.dispatch({ selection: { anchor: pos } })
  const quick = (name: string) =>
    host.querySelector<HTMLButtonElement>(`.gladoffice-quick-access [aria-label="${name}"]`)!
  return { host, handle, view, press, text, at, quick, context }
}

// jsdom lays nothing out: CodeMirror's scroll into view measures empty ranges
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()

afterEach(() => document.body.replaceChildren())

describe('Code & Text keys', () => {
  it('Ctrl+Z undoes, Ctrl+Y and Ctrl+Shift+Z redo', async () => {
    const { view, press, text, handle } = await open('a.txt', 'one')
    view.dispatch({ changes: { from: 3, insert: ' two' } })
    expect(press('z', { ctrlKey: true })).toBe(true)
    expect(text()).toBe('one')
    // CodeMirror's redo is Ctrl+Y on Windows and Ctrl+Shift+Z on Linux: one of them here
    const redoKeys = [
      { key: 'y', ctrlKey: true },
      { key: 'z', ctrlKey: true, shiftKey: true },
    ]
    const redoing = redoKeys.filter((init) => {
      if (text() !== 'one') press('z', { ctrlKey: true })
      press(init.key, init)
      return text() === 'one two'
    })
    expect(redoing.length).toBeGreaterThan(0)
    handle.dispose()
  })

  it('the editing keys move a line and indent it', async () => {
    const { press, text, at, handle } = await open('a.txt', 'first\nsecond\nthird')
    at(1)
    press('ArrowDown', { altKey: true })
    expect(text()).toBe('second\nfirst\nthird')
    press(']', { ctrlKey: true })
    expect(text().split('\n')[1]).toMatch(/^\s+first$/)
    press('[', { ctrlKey: true })
    expect(text()).toBe('second\nfirst\nthird')
    handle.dispose()
  })

  it('Backspace inside an empty bracket pair deletes both brackets', async () => {
    const { press, text, at, handle } = await open('a.js', 'call()')
    at(5)
    press('Backspace')
    expect(text()).toBe('call')
    handle.dispose()
  })

  it('Tab indents the line and Shift+Tab takes the indent away', async () => {
    const { press, text, at, handle } = await open('a.txt', 'line')
    at(0)
    expect(press('Tab')).toBe(true)
    expect(text()).toMatch(/^\s+line$/)
    press('Tab', { shiftKey: true })
    expect(text()).toBe('line')
    handle.dispose()
  })

  it('quick access Undo, Redo and Save act on the text and the shell', async () => {
    const { view, text, quick, context, handle } = await open('a.txt', 'one')
    expect(quick('Save').disabled).toBe(true)
    view.dispatch({ changes: { from: 3, insert: ' two' } })
    flushSync()
    quick('Undo').click()
    flushSync()
    expect(text()).toBe('one')
    quick('Redo').click()
    flushSync()
    expect(text()).toBe('one two')
    expect(quick('Save').disabled).toBe(false)
    quick('Save').click()
    expect(context.request).toHaveBeenCalledWith('save')
    handle.dispose()
  })

  it('choosing a syntax highlights the text in that language', async () => {
    const { host, handle } = await open('notes', '{"a": 1, "b": true}')
    const tokens = () => host.querySelectorAll('.cm-line span').length
    const plain = tokens()
    const select = host.querySelector<HTMLSelectElement>('.code-syntax')!
    select.value = 'json'
    select.dispatchEvent(new Event('change'))
    flushSync()
    await vi.waitFor(() => expect(tokens()).toBeGreaterThan(plain + 2))
    select.value = 'plain'
    select.dispatchEvent(new Event('change'))
    flushSync()
    await vi.waitFor(() => expect(tokens()).toBe(plain))
    handle.dispose()
  })
})
