// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The editor's keyboard map (docs/spec/editors.md, Slides layout: presenter view).
import { afterEach, describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { builtinLayouts } from '../layouts/layouts'
import { createDocument, createText } from '../utils/factory'
import { bindShortcuts } from './shortcuts'
import { ui } from './uiState.svelte'
import { annotate } from '@gladoffice/annotate/state'
import { preview } from './responsive/preview.svelte'

let unbind: (() => void) | undefined
afterEach(() => {
  unbind?.()
  ui.presenter = false
  ui.presenting = false
  document.body.replaceChildren()
})

function deck(mac = true) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages[0]!.elements = [createText({ id: 'keep', text: 'Keep me' })]
  editor.loadDoc(doc)
  editor.select(['keep'])
  const root = document.body.appendChild(document.createElement('div'))
  unbind = bindShortcuts({}, root, mac)
}
const press = (key: string, mod = false) =>
  window.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: mod, bubbles: true }))
const ids = () => editor.doc.pages[0]!.elements.map((e) => e.id)
/** a keydown on `target`, as the browser sends it; true when the editor took it */
const keyOn = (target: Element, key: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  target.dispatchEvent(e)
  return e.defaultPrevented
}

describe('quick insert', () => {
  it('T makes 96 px text at a 1080 px short side in a video, and as before in a design', () => {
    const sizes: number[] = []
    for (const [kind, width, height] of [
      ['video', 1920, 1080],
      ['video', 1080, 1920],
      ['design', 1920, 1080],
    ] as const) {
      editor.loadDoc({ ...createDocument({ width, height }), kind })
      unbind?.()
      unbind = bindShortcuts({}, document.body.appendChild(document.createElement('div')))
      press('t')
      const added = editor.doc.pages[0]!.elements.at(-1)!
      sizes.push(added.type === 'text' ? added.fontSize : 0)
      editor.stopTextEdit()
    }
    expect(sizes).toEqual([96, 96, 48])
  })
})

describe('shortcuts', () => {
  it('keys typed in presenter view leave the deck behind it alone', () => {
    deck()
    ui.presenter = true
    for (const [key, mod] of [
      ['Delete', false],
      ['d', true],
      ['t', false],
      ['r', false],
      ['1', false],
    ] as const)
      press(key, mod)
    expect(ids()).toEqual(['keep'])
    expect(editor.dirty).toBe(false)
    // without presenter view the same Delete removes the selection
    ui.presenter = false
    press('Delete')
    expect(ids()).toEqual([])
  })

  it('keys pressed in a modal dialog leave the slide behind it alone', () => {
    deck()
    // what Modal.svelte renders (Edit data, Insert table), inside the editor root
    const dialog = document.body.firstElementChild!.appendChild(document.createElement('div'))
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    const button = dialog.appendChild(document.createElement('button'))
    for (const key of ['Backspace', 'Delete', 'c', 't', 'Tab']) keyOn(button, key)
    keyOn(button, 'd', { ctrlKey: true })
    expect(ids()).toEqual(['keep'])
    expect(editor.dirty).toBe(false)
  })

  it('keys pressed while annotating leave the document alone', () => {
    deck()
    annotate.setApp(true)
    annotate.open()
    try {
      for (const key of ['Delete', 'Backspace', 'ArrowLeft', 't', 'r']) keyOn(document.body, key)
      for (const key of ['x', 'd', 'g', 'a']) keyOn(document.body, key, { ctrlKey: true })
      expect(ids()).toEqual(['keep'])
      expect(editor.doc.pages[0]!.elements[0]!.x).toBe(createText({ id: 'x' }).x)
      expect(editor.dirty).toBe(false)
      // zoom still works
      const zoom = editor.zoom
      expect(keyOn(document.body, '=', { ctrlKey: true })).toBe(true)
      expect(editor.zoom).not.toBe(zoom)
      // Esc leaves annotate mode; then Delete edits again
      keyOn(document.body, 'Escape')
      expect(annotate.active).toBe(false)
      keyOn(document.body, 'Delete')
      expect(ids()).toEqual([])
    } finally {
      annotate.reset()
      annotate.setApp(false)
    }
  })

  // UI sweep rerun 2026-11-18: Esc pressed on the toolbar's own Format Painter button
  it('Escape ends Format Painter before it deselects', () => {
    deck()
    const button = document.body.firstElementChild!.appendChild(document.createElement('button'))
    for (const mode of ['once', 'sticky'] as const) {
      ui.painter = mode
      keyOn(button, 'Escape')
      expect(ui.painter).toBe(null)
      expect(editor.selection).toEqual(['keep'])
    }
  })

  it('Tab on the page body moves the focus, not the selection', () => {
    deck()
    editor.clearSelection()
    expect(keyOn(document.body, 'Tab')).toBe(false)
    expect(keyOn(document.body, 'Tab', { shiftKey: true })).toBe(false)
    expect(editor.selection).toEqual([])
  })

  it('Tab steps through the elements on the canvas and wraps past either end', () => {
    deck()
    editor.doc.pages[0]!.elements.push(createText({ id: 'second', text: 'Second' }))
    editor.clearSelection()
    const viewport = document.body.firstElementChild!.appendChild(document.createElement('div'))
    viewport.className = 'artboard-viewport'
    expect(keyOn(viewport, 'Tab')).toBe(true)
    expect(editor.selection).toEqual(['keep'])
    expect(keyOn(viewport, 'Tab')).toBe(true)
    expect(editor.selection).toEqual(['second'])
    // past the last element Tab wraps to the first, as PowerPoint (F6 leaves the canvas)
    expect(keyOn(viewport, 'Tab')).toBe(true)
    expect(editor.selection).toEqual(['keep'])
    expect(keyOn(viewport, 'Tab', { shiftKey: true })).toBe(true)
    expect(editor.selection).toEqual(['second'])
    // a page with nothing on it leaves Tab to the browser
    editor.mapDocument((d) => void (d.pages[0]!.elements = []))
    expect(keyOn(viewport, 'Tab')).toBe(false)
  })

  it('Alt+F5 opens the presenter view in a deck and leaves a design alone', () => {
    deck()
    expect(keyOn(document.body, 'F5', { altKey: true })).toBe(true)
    expect(ui.presenter).toBe(true)
    expect(ui.presenting).toBe(false)
    ui.presenter = false
    editor.mapDocument((d) => void (d.kind = 'design'))
    expect(keyOn(document.body, 'F5', { altKey: true })).toBe(false)
    expect(ui.presenter).toBe(false)
  })

  /** a deck of two slides on slide 2; `start` presses a key that must start the show */
  function twoSlides(mac: boolean) {
    deck(mac)
    editor.addPage()
    editor.setPageIndex(1)
    return (key: string, init: KeyboardEventInit, page: number) => {
      ui.presenting = false
      editor.setPageIndex(1)
      expect(keyOn(document.body, key, init)).toBe(true)
      expect(ui.presenting).toBe(true)
      expect(editor.pageIndex).toBe(page)
    }
  }

  it('F5, Shift+F5 and Cmd+Return start the show on a Mac', () => {
    const start = twoSlides(true)
    // PowerPoint for Windows: from the beginning, from the current slide
    start('F5', {}, 0)
    start('F5', { shiftKey: true }, 1)
    // PowerPoint for the web
    start('F5', { ctrlKey: true }, 0)
    start('F5', { ctrlKey: true, shiftKey: true }, 1)
    // PowerPoint for Mac: ⌘Return from here, ⌘⇧Return from the start
    start('Enter', { metaKey: true }, 1)
    start('Enter', { metaKey: true, shiftKey: true }, 0)
  })

  it('F5 and Shift+F5 start the show elsewhere, and Ctrl+Enter moves to the next placeholder', () => {
    const start = twoSlides(false)
    start('F5', {}, 0)
    start('F5', { shiftKey: true }, 1)
    start('F5', { ctrlKey: true }, 0)
    ui.presenting = false
    // PowerPoint for Windows: Ctrl+Enter is Next placeholder, never the show
    editor.applyPageLayout(builtinLayouts(1920, 1080)[1]!)
    editor.clearSelection()
    expect(keyOn(document.body, 'Enter', { ctrlKey: true })).toBe(true)
    expect(ui.presenting).toBe(false)
    const editing = editor.page.elements.find((e) => e.id === editor.editingTextId)
    expect(editing).toMatchObject({ placeholder: 'title' })
    editor.stopTextEdit()
    // Ctrl+Shift+Enter is not a show key here
    expect(keyOn(document.body, 'Enter', { ctrlKey: true, shiftKey: true })).toBe(false)
    expect(ui.presenting).toBe(false)
  })

  it('Ctrl+P opens the Print dialog from a text field too, never the browser print', () => {
    deck()
    const root = document.body.firstElementChild!
    const field = root.appendChild(document.createElement('input'))
    expect(keyOn(field, 'p', { ctrlKey: true })).toBe(true)
    expect(ui.dialog).toBe('print')
    ui.dialog = null
  })

  it('V puts an armed tool down', () => {
    deck()
    ui.pen = 'eraser'
    ui.drawShape = 'rect'
    expect(keyOn(document.body, 'v')).toBe(true)
    expect(ui.pen).toBeNull()
    expect(ui.drawShape).toBeNull()
    // with nothing armed, V types into the selected text box as before (jsdom has no
    // execCommand)
    document.execCommand = () => true
    expect(editor.editingTextId).toBeNull()
    keyOn(document.body, 'v')
    expect(editor.editingTextId).toBe('keep')
  })

  it('F5 leaves a design alone', () => {
    deck()
    editor.mapDocument((d) => {
      d.kind = 'design'
    })
    expect(keyOn(document.body, 'F5')).toBe(false)
    expect(ui.presenting).toBe(false)
  })

  it("Ctrl+Shift+> and < grow and shrink a deck's text along PowerPoint's sizes", () => {
    deck()
    editor.updateElements(['keep'], { fontSize: 36 })
    const size = () => (editor.doc.pages[0]!.elements[0] as { fontSize: number }).fontSize
    expect(keyOn(document.body, '>', { ctrlKey: true, shiftKey: true, code: 'Period' })).toBe(true)
    expect(size()).toBe(40)
    expect(keyOn(document.body, '<', { ctrlKey: true, shiftKey: true, code: 'Comma' })).toBe(true)
    expect(keyOn(document.body, '<', { ctrlKey: true, shiftKey: true, code: 'Comma' })).toBe(true)
    expect(size()).toBe(32)
  })
})

describe('zoom shortcuts (docs/spec/editors.md, Status bar zoom group)', () => {
  function design() {
    editor.loadDoc(createDocument({ width: 1000, height: 3000 }))
    editor.viewportSize = { width: 1112, height: 912 }
    const root = document.body.appendChild(document.createElement('div'))
    unbind = bindShortcuts({}, root, false)
    editor.setViewport(2, { x: 0, y: 0 })
  }

  it('Canvas zoom follows digit positions', () => {
    design()
    keyOn(document.body, 'à', { code: 'Digit0', ctrlKey: true })
    expect.soft(editor.zoom).toBeCloseTo((912 - 2 * 19) / 3000)
    keyOn(document.body, '1', { code: 'Numpad1', ctrlKey: true, altKey: true })
    expect(editor.zoom).toBe(1)
  })

  it('Ctrl+0 fits width and height', () => {
    design()
    expect(keyOn(document.body, '0', { ctrlKey: true, code: 'Digit0' })).toBe(true)
    expect(editor.fitMode).toBe('page')
    // all of the long page, not just its width (the tight margin above and below)
    expect(editor.zoom).toBeCloseTo((912 - 2 * 19) / 3000)
    expect(editor.isFitted()).toBe(true)
  })

  it('Ctrl+Alt+0 fits the width, matched by key code', () => {
    design()
    // Alt+0 types "}" on some layouts: the code still says Digit0
    expect(keyOn(document.body, '}', { ctrlKey: true, altKey: true, code: 'Digit0' })).toBe(true)
    expect(editor.fitMode).toBe('width')
    expect(editor.zoom).toBeCloseTo(1)
    expect(editor.pan.y).toBe(56)
  })

  it('Ctrl+Alt+1 resets the zoom to 100 %, matched by key code', () => {
    design()
    expect(keyOn(document.body, '¡', { metaKey: true, altKey: true, code: 'Digit1' })).toBe(true)
    expect(editor.zoom).toBe(1)
    // typing in a field leaves the zoom alone
    editor.setViewport(2, { x: 0, y: 0 })
    const input = document.body.appendChild(document.createElement('input'))
    keyOn(input, '1', { ctrlKey: true, altKey: true, code: 'Digit1' })
    expect(editor.zoom).toBe(2)
  })

  it('Ctrl+Alt+2 fits the viewport of a website, matched by key code', () => {
    design()
    // a design has no viewport: the key does nothing
    expect(keyOn(document.body, '2', { ctrlKey: true, altKey: true, code: 'Digit2' })).toBe(false)
    expect(editor.zoom).toBe(2)
    editor.loadDoc({ ...createDocument({ width: 1000, height: 3000 }), kind: 'site' as const })
    editor.setViewport(2, { x: 0, y: 0 })
    // AltGr+2 types "²" or "@" on some layouts: the code still says Digit2
    expect(keyOn(document.body, '@', { metaKey: true, altKey: true, code: 'Digit2' })).toBe(true)
    expect(editor.fitMode).toBe('viewport')
    // the design width × the design height (900): (912 - 2 × 19) / 900 or the wider way
    expect(editor.zoom).toBeCloseTo(
      Math.max(
        Math.min((1112 - 112) / 1000, (912 - 38) / 900),
        Math.min((1112 - 38) / 1000, (912 - 112) / 900),
      ),
    )
    preview.reset()
  })
})

it("a website's and an app's shortcuts list Fit viewport after Fit width", async () => {
  const { shortcutGroups } = await import('./dialogs/shortcut-groups')
  const view = (kind: string) => shortcutGroups(kind).find((g) => g.title === 'View')!.rows
  for (const kind of ['site', 'app']) {
    const rows = view(kind)
    const at = rows.findIndex((r) => r[1] === 'Fit width')
    expect(rows[at + 1]).toEqual(['⌥⌘2', 'Fit viewport'])
  }
  expect(view('design').some((r) => r[1] === 'Fit viewport')).toBe(false)
})
