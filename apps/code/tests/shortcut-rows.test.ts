// SPDX-License-Identifier: Apache-2.0
// Code & Text's Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button): its
// button ends the status bar and opens the shared list, and every row is a key the editor binds.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import type { EditorContext } from '@gladoffice/platform'
import { keyEvent } from '../../../packages/ui/tests/key-event'
import { mountEditor } from '../src/index'
import { CODE_SHORTCUT_ROWS, rowLabel } from '../src/shortcut-rows'
import ShortcutsList from '../src/ShortcutsList.svelte'
import { en } from '../src/strings'

/** the shell's keys, bound outside the editor (command-search.md, Keys; accessibility.md, No trap) */
const SHELL = new Set(['searchCommands', 'regions', 'statusBar'])

async function open() {
  const host = document.body.appendChild(document.createElement('div'))
  const context = {
    file: {
      id: 'f1',
      // a syntax with comments, for Comment or uncomment
      name: 'notes.js',
      bytes: new TextEncoder().encode('zero\nfirst (one)\nsecond\n'),
      mimeType: 'text/plain',
      lastModified: 1,
    },
    lang: 'en',
    platform: { files: { save: vi.fn() }, dialogs: { alert: vi.fn() } },
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  } as unknown as EditorContext
  const handle = await mountEditor(host, context)
  flushSync()
  return { host, handle }
}

afterEach(() => document.body.replaceChildren())
// jsdom has no layout; CodeMirror measures a drawn selection
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList

describe('Code & Text Keyboard shortcuts list', () => {
  it('every Code & Text shortcut row is a key the editor binds', async () => {
    const { host, handle } = await open()
    const view = EditorView.findFromDOM(host.querySelector<HTMLElement>('.cm-editor')!)!
    // the syntax loads on use
    await vi.waitFor(
      () => expect(view.state.languageDataAt('commentTokens', 0).length).toBeGreaterThan(0),
      { timeout: 10000 },
    )
    // Print asks the browser to print
    vi.spyOn(window, 'print').mockImplementation(() => {})
    const put = (text: string, anchor: number, head: number) =>
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
        selection: { anchor, head },
      })
    const press = (keys: string) => {
      const handled = runScopeHandlers(view, keyEvent(keys), 'editor')
      flushSync()
      return handled
    }
    for (const row of CODE_SHORTCUT_ROWS) {
      if (SHELL.has(row.id)) continue
      for (const keys of row.keys) {
        // "one" selected inside the bracket pair on the second line: Select every match needs a
        // selection, Go to the matching bracket a bracket beside it, Move the line a line above
        put('zero\nfirst (one)\nsecond\n', 12, 15)
        expect(press(keys), `${row.id} ${keys}`).toBe(true)
      }
    }
    // the keys that make several selections act on every match
    for (const keys of ['⇧⌘L', '⌘D']) {
      put('one one\n', 0, 3)
      press(keys)
      view.dispatch(view.state.replaceSelection('x'))
      expect(view.state.doc.toString(), keys).toBe('x x\n')
    }
    put('zero\n', 0, 0)
    press('⌘/')
    expect(view.state.doc.toString()).toBe('// zero\n')
    handle.dispose()
  }, 30000)

  it('the shortcuts button is the status bar’s last control and opens the list', async () => {
    const { host, handle } = await open()
    const controls = host.querySelectorAll('.code-status button')
    const button = controls[controls.length - 1] as HTMLButtonElement
    expect(button.matches('[data-shortcuts-button]')).toBe(true)
    // `?` is typed text here: the tooltip is the name alone
    expect(button.title).toBe('Keyboard shortcuts')
    button.click()
    await vi.waitFor(() => expect(document.querySelector('[data-shortcuts-dialog]')).toBeTruthy(), {
      timeout: 10000,
    })
    const dialog = document.querySelector<HTMLElement>('[data-shortcuts-dialog]')!
    const rows = [...dialog.querySelectorAll<HTMLElement>('[data-shortcut-row]')]
    expect(rows.map((row) => row.dataset.shortcutRow)).toEqual(CODE_SHORTCUT_ROWS.map((r) => r.id))
    expect(dialog.querySelector('[data-shortcut-row="moveLine"]')!.textContent).toContain('Alt+↑')
    // the rows' English loads with the list, not with the editor (shortcut-rows.ts)
    expect(dialog.querySelector('[data-shortcut-row="moveLine"]')!.textContent).toContain(
      'Move the line up or down',
    )
    dialog.querySelector<HTMLButtonElement>('[data-close]')!.click()
    flushSync()
    expect(document.querySelector('[data-shortcuts-dialog]')).toBeNull()
    handle.dispose()
  }, 30000)

  it('the shortcut list shows its labels in English and in the dictionary’s language', async () => {
    const { default: de } = await import('../src/i18n/de')
    const german = { ...de, scMoveLine: 'Zeile nach oben oder unten verschieben' }
    expect(rowLabel(en, 'scMoveLine')).toBe('Move the line up or down')
    expect(rowLabel(en, 'shortcuts')).toBe('Keyboard shortcuts')
    expect(rowLabel(german, 'scMoveLine')).toBe('Zeile nach oben oder unten verschieben')
    const host = document.body.appendChild(document.createElement('div'))
    const list = mount(ShortcutsList, {
      target: host,
      props: { lang: 'de', strings: german, onClose: () => {} },
    })
    flushSync()
    const row = host.ownerDocument.querySelector('[data-shortcut-row="moveLine"]')!
    expect(row.textContent).toContain('Zeile nach oben oder unten verschieben')
    unmount(list)
  })
})
