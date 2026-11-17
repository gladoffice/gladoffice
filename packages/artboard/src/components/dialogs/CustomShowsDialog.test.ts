// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Slide Show › Custom Slide Show (docs/spec/editors.md, Custom slide shows): the list's
// Edit, Copy, Remove and Show, and the Define Custom Show view's Remove, Move up/down, Cancel.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import CustomShowsDialog from './CustomShowsDialog.svelte'

let app: ReturnType<typeof mount>
let ids: string[]

beforeEach(() => {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), createPage(), createPage(), createPage()]
  ids = doc.pages.map((p) => p.id)
  doc.customShows = [{ id: 'short', name: 'Short', pages: [ids[0]!, ids[2]!, ids[3]!] }]
  editor.loadDoc(doc)
  ui.dialog = 'custom-shows'
  app = mount(CustomShowsDialog, {
    target: document.body.appendChild(document.createElement('div')),
  })
  flushSync()
})
afterEach(() => {
  void unmount(app)
  ui.dialog = null
  ui.presenting = false
  ui.customShow = null
  document.body.replaceChildren()
})

const q = <T extends HTMLElement = HTMLElement>(sel: string) => document.body.querySelector<T>(sel)!
const button = (label: string, root: ParentNode = document.body) => {
  const b = [...root.querySelectorAll<HTMLButtonElement>('button')].find(
    (x) => x.textContent!.trim() === label,
  )
  if (!b) throw new Error(`no button ${label}`)
  return b
}
const press = (b: HTMLElement) => {
  b.click()
  flushSync()
}
const inShow = () =>
  [...document.body.querySelectorAll('[data-show-slides] button')].map((b) => b.textContent)

describe('the Custom Shows list', () => {
  it('Copy adds a copy of the chosen show with its own id and the same slides', () => {
    press(button('Copy'))
    const shows = editor.doc.customShows!
    expect(shows).toHaveLength(2)
    expect(shows[1]).toEqual({
      id: expect.any(String),
      name: 'Copy of Short',
      pages: shows[0]!.pages,
    })
    expect(shows[1]!.id).not.toBe('short')
    expect(shows[1]!.pages).not.toBe(shows[0]!.pages)
  })

  it('Remove deletes the chosen show, and the last one leaves no list behind', () => {
    press(button('Copy'))
    press(q('[data-custom-show="Copy of Short"]'))
    press(button('Remove', q('[data-custom-shows]')))
    expect(editor.doc.customShows!.map((s) => s.name)).toEqual(['Short'])
    press(button('Remove', q('[data-custom-shows]')))
    expect(editor.doc.customShows).toBeUndefined()
    // one undo step per change
    editor.undo()
    expect(editor.doc.customShows!.map((s) => s.name)).toEqual(['Short'])
  })

  it('Show plays the chosen show and closes the dialog', () => {
    press(q('[data-show-play]'))
    expect(ui.customShow).toBe('short')
    expect(ui.presenting).toBe(true)
    expect(ui.dialog).toBeNull()
  })
})

describe('Define Custom Show', () => {
  it('Edit opens the show; Remove, Move up and Move down change its slides on OK', () => {
    press(button('Edit…'))
    expect(q<HTMLInputElement>('[data-show-name]').value).toBe('Short')
    expect(inShow()).toEqual(['1. Slide 1', '3. Slide 3', '4. Slide 4'])
    // the third slide up to the top
    press(document.body.querySelectorAll<HTMLButtonElement>('[data-show-slides] button')[2]!)
    press(button('Move up'))
    press(button('Move up'))
    expect(inShow()).toEqual(['4. Slide 4', '1. Slide 1', '3. Slide 3'])
    press(button('Move down'))
    expect(inShow()).toEqual(['1. Slide 1', '4. Slide 4', '3. Slide 3'])
    // remove what is now the last
    press(document.body.querySelectorAll<HTMLButtonElement>('[data-show-slides] button')[2]!)
    press(button('Remove', q('[data-define-show]')))
    expect(inShow()).toEqual(['1. Slide 1', '4. Slide 4'])
    const name = q<HTMLInputElement>('[data-show-name]')
    name.value = 'Shorter'
    name.dispatchEvent(new Event('input', { bubbles: true }))
    press(q('[data-show-ok]'))
    expect(editor.doc.customShows).toEqual([
      { id: 'short', name: 'Shorter', pages: [ids[0], ids[3]] },
    ])
  })

  it('Cancel leaves the show as it was', () => {
    press(button('Edit…'))
    press(document.body.querySelectorAll<HTMLButtonElement>('[data-show-slides] button')[0]!)
    press(button('Remove', q('[data-define-show]')))
    press(button('Cancel'))
    expect(q('[data-define-show]')).toBeNull()
    expect(editor.doc.customShows).toEqual([
      { id: 'short', name: 'Short', pages: [ids[0], ids[2], ids[3]] },
    ])
  })
})
