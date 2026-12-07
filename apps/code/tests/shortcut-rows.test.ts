// SPDX-License-Identifier: Apache-2.0
// Code & Text's Keyboard shortcuts list (docs/spec/editors.md, Keyboard shortcuts button): its
// button ends the status bar and opens the shared list, and every row is a key the editor binds.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { EditorView, runScopeHandlers } from '@codemirror/view'
import type { EditorContext } from '@gladoffice/platform'
import { keyEvent } from '../../../packages/ui/tests/key-event'
import { mountEditor } from '../src/index'
import { CODE_SHORTCUT_ROWS } from '../src/shortcut-rows'

/** the shell's keys, bound outside the editor (command-search.md, Keys; accessibility.md, No trap) */
const SHELL = new Set(['searchCommands', 'regions'])

async function open() {
  const host = document.body.appendChild(document.createElement('div'))
  const context = {
    file: {
      id: 'f1',
      name: 'notes.txt',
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
    // Print asks the browser to print
    vi.spyOn(window, 'print').mockImplementation(() => {})
    for (const row of CODE_SHORTCUT_ROWS) {
      if (SHELL.has(row.id)) continue
      for (const keys of row.keys) {
        // "one" selected, inside the bracket pair: Select every match and Go to the matching
        // bracket act only with a selection and beside a bracket
        // on the second line, so the line can move up; the text is put back before each key
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: 'zero\nfirst (one)\nsecond\n' },
          selection: { anchor: 12, head: 15 },
        })
        expect(runScopeHandlers(view, keyEvent(keys), 'editor'), `${row.id} ${keys}`).toBe(true)
        flushSync()
      }
    }
    handle.dispose()
  })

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
    dialog.querySelector<HTMLButtonElement>('[data-close]')!.click()
    flushSync()
    expect(document.querySelector('[data-shortcuts-dialog]')).toBeNull()
    handle.dispose()
  })
})
