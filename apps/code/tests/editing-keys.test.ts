// SPDX-License-Identifier: Apache-2.0
// The keys Code & Text binds (CodeMirror's history, editing, bracket and Tab keymaps), quick
// access and the syntax choice, each checked by the text or the highlighting they leave
// (docs/spec/editors.md, Code & Text; docs/testing/coverage/code.json).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import type { EditorContext, OfficeFile } from '@gladoffice/platform'
import { saveWhenUnsaved } from '../../../tools/testing/save-when-unsaved.mjs'
import { mountEditor } from '../src/index'
import { loadSyntax } from '../src/languages'

const file = (name: string, text: string): OfficeFile => ({
  id: 'f1',
  name,
  bytes: new TextEncoder().encode(text),
  mimeType: 'text/plain',
  lastModified: 1,
})

async function open(name: string, contents: string, extra: Partial<EditorContext> = {}) {
  const host = document.body.appendChild(document.createElement('div'))
  const context = {
    file: file(name, contents),
    lang: 'en',
    platform: { files: { save: vi.fn() }, dialogs: { alert: vi.fn() } },
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
    ...extra,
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
  /** a control by its data-command (docs/testing/coverage.md) */
  const control = (command: string) =>
    host.querySelector<HTMLButtonElement>(`[data-command="${command}"]`)!
  /** choose a syntax: an option of the syntax select, or a row of its menu (opened first) */
  const chooseSyntax = (id: string) => {
    const row = () => host.querySelector<HTMLElement>(`[data-command="toolbar.syntax.${id}"]`)
    if (!row()) {
      control('toolbar.syntax').click()
      flushSync()
    }
    const target = row()!
    if (target instanceof HTMLOptionElement) {
      const select = target.closest('select')!
      select.value = target.value
      select.dispatchEvent(new Event('change'))
    } else target.click()
    flushSync()
  }
  return { host, handle, view, press, text, at, control, chooseSyntax, context }
}

// jsdom lays nothing out: CodeMirror's scroll into view measures empty ranges
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()

afterEach(() => document.body.replaceChildren())

describe('Code & Text keys', () => {
  it('a press on a button of the Go to Line and Find panels leaves the focus in their field', async () => {
    const { host, press } = await open('a.txt', 'one\ntwo')
    const pressed = (button: Element) =>
      !button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    press('g', { ctrlKey: true, altKey: true })
    expect(pressed(host.querySelector('.cm-goto-line button[type="submit"]')!)).toBe(true)
    // the field itself takes the press
    expect(pressed(host.querySelector('.cm-goto-line input')!)).toBe(false)
    press('f', { ctrlKey: true })
    expect(pressed(host.querySelector('.cm-search button[name="close"]')!)).toBe(true)
  })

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

  it('Save is on for a document the shell counts as unsaved, as one restored after a reload', async () => {
    const { host, view, handle } = await open('a.txt', 'one', { unsaved: true })
    const edit = () => view.dispatch({ changes: { from: 3, insert: ' two' } })
    await saveWhenUnsaved({ host, handle, edit })
    handle.dispose()
  })

  it('quick access Undo, Redo and Save act on the text and the shell', async () => {
    const { view, text, control, context, handle } = await open('a.txt', 'one')
    expect(control('quick.save').disabled).toBe(true)
    view.dispatch({ changes: { from: 3, insert: ' two' } })
    flushSync()
    control('quick.undo').click()
    flushSync()
    expect(text()).toBe('one')
    control('quick.redo').click()
    flushSync()
    expect(text()).toBe('one two')
    expect(control('quick.save').disabled).toBe(false)
    control('quick.save').click()
    expect(context.request).toHaveBeenCalledWith('save')
    // the shell's save writes the text the editor holds, and Save is off again once saved
    const written = await handle.save()
    expect(new TextDecoder().decode(written.bytes)).toBe('one two')
    handle.saved?.(written)
    flushSync()
    expect(control('quick.save').disabled).toBe(true)
    handle.dispose()
  })

  it('Ctrl+F opens Find, and Enter in its field goes to the next match', async () => {
    const { host, view, press, handle } = await open('a.txt', 'cat dog cat dog cat')
    view.focus()
    expect(press('f', { ctrlKey: true })).toBe(true)
    const query = host.querySelector<HTMLInputElement>('.cm-search input[name="search"]')!
    expect(query).not.toBeNull()
    // the panel selects its field (input.select(), which focuses it in a browser, not in jsdom)
    query.focus()
    // the panel reads Enter by its keyCode
    const enter = () =>
      new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true, cancelable: true })
    query.value = 'dog'
    // the panel takes the query on change and key up, as typing gives it
    query.dispatchEvent(new Event('change', { bubbles: true }))
    query.dispatchEvent(enter())
    flushSync()
    expect(view.state.selection.main).toMatchObject({ from: 4, to: 7 })
    query.dispatchEvent(enter())
    flushSync()
    expect(view.state.selection.main).toMatchObject({ from: 12, to: 15 })
    handle.dispose()
  })

  it('choosing a syntax highlights the text in that language', async () => {
    const { host, handle, chooseSyntax } = await open('notes', '{"a": 1, "b": true}')
    const tokens = () => host.querySelectorAll('.cm-line span').length
    const plain = tokens()
    // the language pack is a lazy chunk the editor loads too; loading it outlasts waitFor at load
    await loadSyntax('json', 'notes')
    chooseSyntax('json')
    await vi.waitFor(() => expect(tokens()).toBeGreaterThan(plain + 2))
    chooseSyntax('plain')
    await vi.waitFor(() => expect(tokens()).toBe(plain))
    handle.dispose()
  })
})
