// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Next placeholder, PowerPoint's Ctrl+Enter (docs/spec/editors.md, Slides layouts).
import { describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { builtinLayouts, layoutElements } from '../layouts/layouts'
import { createDocument, createText } from '../utils/factory'
import { cellId } from '../utils/table'
import type { TextElement } from '../types'
import { addScene, deleteWithUndo, fitCanvas, fitOnOpen, nextPlaceholder } from './actions'
import { preview } from './responsive/preview.svelte'
import { clearToast, lastToast } from '../../dev/src/toasts'

const layouts = builtinLayouts(1920, 1080)
function deck(layoutId: string) {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  const layout = layouts.find((l) => l.id === layoutId)!
  doc.pages[0]!.elements = [
    ...layoutElements(layout),
    createText({ id: 'free', text: 'Free text', x: 40, y: 1000 }),
  ]
  doc.pages[0]!.layout = layout.id
  editor.loadDoc(doc)
  editor.clearSelection()
}
const roleOf = (id: string | null) =>
  (editor.page.elements.find((e) => e.id === id) as TextElement | undefined)?.placeholder

it('Delete and Cut leave a locked element where it is', () => {
  const open = () => {
    editor.loadDoc(createDocument({ width: 1920, height: 1080 }))
    editor.addElements([
      createText({ id: 'kept', text: 'Kept', locked: true }),
      createText({ id: 'free', text: 'Free' }),
    ])
    editor.select(['kept', 'free'])
  }
  const ids = () => editor.page.elements.map((e) => e.id)
  open()
  deleteWithUndo(editor.selection)
  expect(ids()).toEqual(['kept'])
  expect(editor.selection).toEqual(['kept'])
  deleteWithUndo(editor.selection)
  expect(ids()).toEqual(['kept'])
  expect(lastToast()!.text).toBe('Locked — unlock to edit')

  open()
  editor.cutSelection()
  expect(ids()).toEqual(['kept'])
  // what was cut comes back, the locked one is not copied
  editor.paste()
  expect(editor.page.elements.map((e) => e.type === 'text' && e.text)).toEqual(['Kept', 'Free'])
  editor.updateElements(['kept'], { locked: false })
  deleteWithUndo(['kept'])
  expect(ids()).not.toContain('kept')
})

it("a deletion's toast goes once Undo would take back something else", () => {
  deck('title-content')
  editor.setPagesHidden(true, [0])
  deleteWithUndo(['free'])
  const { action, stale } = lastToast()!
  expect(stale!()).toBe(false)
  editor.addElements([createText({ id: 'later', text: 'Later' })])
  expect(stale!()).toBe(true)
  editor.undo()
  // the deletion is the last change again
  expect(stale!()).toBe(false)
  action!.onClick()
  expect(editor.page.elements.some((e) => e.id === 'free')).toBe(true)
  expect(stale!()).toBe(true)
})

describe('next placeholder', () => {
  it('Ctrl+Enter moves to the next placeholder and adds a slide after the last', () => {
    deck('title-content')
    // nothing selected: the first placeholder
    expect(nextPlaceholder()).toBe(true)
    expect(roleOf(editor.editingTextId)).toBe('title')
    expect(nextPlaceholder()).toBe(true)
    expect(roleOf(editor.editingTextId)).toBe('body')
    // the last placeholder: a new slide with the same layout, typing in its first placeholder
    expect(nextPlaceholder()).toBe(true)
    expect(editor.doc.pages).toHaveLength(2)
    expect(editor.pageIndex).toBe(1)
    expect(editor.page.layout).toBe('title-content')
    expect(roleOf(editor.editingTextId)).toBe('title')
  })

  it('a selected placeholder, not edited, goes on to the next one', () => {
    deck('title-content')
    const title = editor.page.elements.find((e) => (e as TextElement).placeholder === 'title')!
    editor.select([title.id])
    expect(nextPlaceholder()).toBe(true)
    expect(roleOf(editor.editingTextId)).toBe('body')
    expect(editor.selection).toEqual([editor.editingTextId])
  })

  it('the slide after a title slide is Title and Content, as New Slide and PowerPoint do', () => {
    deck('title-slide')
    nextPlaceholder()
    nextPlaceholder()
    expect(roleOf(editor.editingTextId)).toBe('subtitle')
    nextPlaceholder()
    expect(editor.page.layout).toBe('title-content')
  })

  it('another box goes to the first placeholder; a slide without one ignores the key', () => {
    deck('title-content')
    editor.select(['free'])
    expect(nextPlaceholder()).toBe(true)
    expect(roleOf(editor.editingTextId)).toBe('title')
    // a table cell being edited keeps the key
    expect(nextPlaceholder(cellId('table', 0, 0))).toBe(false)
    deck('blank')
    expect(nextPlaceholder()).toBe(false)
    expect(editor.doc.pages).toHaveLength(1)
    expect(editor.editingTextId).toBe(null)
  })
})

describe('status bar fits (docs/spec/editors.md, Status bar zoom group)', () => {
  it('the fits use the preview width at a preview width', () => {
    editor.loadDoc({ ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const })
    editor.viewportSize = { width: 832, height: 1100 }
    fitCanvas('width')
    expect(editor.zoom).toBeCloseTo(0.5)
    preview.set(360)
    fitCanvas('width')
    // 832 - 2 × 56 = 720 for a 360 px preview
    expect(editor.zoom).toBeCloseTo(2)
    expect(editor.pan).toEqual({ x: 56, y: 56 })
    preview.reset()
  })

  it('fit width & height fits the whole laid-out page, never the viewport frame', () => {
    editor.loadDoc({ ...createDocument({ width: 1440, height: 3000 }), kind: 'site' as const })
    editor.viewportSize = { width: 832, height: 1100 }
    // at the design width with a frame: the whole stored page, (1100 - 38) / 3000
    preview.setHeight(900)
    fitCanvas('page')
    expect(editor.zoom).toBeCloseTo(1062 / 3000)
    // at a preview width with a phone frame: the whole laid-out page too
    preview.set(360)
    preview.setHeight(640)
    const laidOut = preview.layout!.height
    fitCanvas('page')
    expect(editor.zoom).toBeCloseTo(Math.min(1062 / laidOut, (832 - 112) / 360))
    expect(editor.zoom).not.toBeCloseTo(1062 / 640)
    preview.reset()
  })

  it("fit viewport fits the preview's width and viewport height", () => {
    editor.loadDoc({ ...createDocument({ width: 1440, height: 3000 }), kind: 'site' as const })
    editor.viewportSize = { width: 832, height: 1100 }
    // with a phone frame: the frame's height, with the tight margin above and below
    preview.set(360)
    preview.setHeight(640)
    fitCanvas('viewport')
    expect(editor.zoom).toBeCloseTo(1062 / 640)
    expect(editor.pan.x).toBeCloseTo((832 - 360 * editor.zoom) / 2)
    expect(editor.fitMode).toBe('viewport')
    // at the design width with no frame: the design height (the Desktop preset's 900)
    preview.reset()
    fitCanvas('viewport')
    expect(editor.zoom).toBeCloseTo(
      Math.max(
        Math.min((832 - 112) / 1440, (1100 - 38) / 900),
        Math.min((832 - 38) / 1440, (1100 - 112) / 900),
      ),
    )
    preview.reset()
  })

  it('each kind comes up with its own fit: design, slides and video fit width & height, website and app fit viewport', () => {
    // a portrait A4 page in a wide canvas: whole, never the old long-page width fit
    const whole = (w: number, h: number, vw: number, vh: number) =>
      Math.max(Math.min((vw - 112) / w, (vh - 38) / h), Math.min((vw - 38) / w, (vh - 112) / h))
    for (const kind of ['design', 'deck'] as const) {
      editor.loadDoc({ ...createDocument({ width: 794, height: 1123 }), kind })
      editor.viewportSize = { width: 1600, height: 700 }
      fitOnOpen()
      expect(editor.fitMode).toBe('page')
      expect(editor.zoom).toBeCloseTo(whole(794, 1123, 1600, 700))
      expect(editor.zoom * 1123).toBeLessThanOrEqual(700)
    }
    // a video: its whole frame, with the preview stage's 24 px margin
    editor.loadDoc({ ...createDocument({ width: 1080, height: 1920 }), kind: 'video' })
    editor.viewportSize = { width: 1600, height: 700 }
    fitOnOpen()
    expect(editor.fitMode).toBe('page')
    expect(editor.zoom).toBeCloseTo((700 - 48) / 1920)
    // a website and an app: the switch's screen (the design height), not the long page
    editor.loadDoc({ ...createDocument({ width: 1440, height: 3000 }), kind: 'site' })
    editor.viewportSize = { width: 832, height: 1100 }
    fitOnOpen()
    expect(editor.fitMode).toBe('viewport')
    expect(editor.zoom).toBeCloseTo(whole(1440, 900, 832, 1100))
    editor.loadDoc({ ...createDocument({ width: 390, height: 2000 }), kind: 'app' })
    fitOnOpen()
    expect(editor.fitMode).toBe('viewport')
    expect(editor.zoom).toBeCloseTo(whole(390, 844, 832, 1100))
  })
})

/** the toast on show (a call: TypeScript does not narrow it to the null set above) */
const toastNow = () => lastToast()

describe('adding a scene to a video', () => {
  it('a video 30 minutes long takes no more scenes, with a plain toast', () => {
    const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'video' as const }
    doc.pages[0]!.advanceAfter = 600_000
    editor.loadDoc(doc)
    expect(addScene()).toBe(true)
    expect(addScene()).toBe(true)
    editor.doc.pages.forEach((_, i) => {
      editor.mapDocument((d) => void (d.pages[i]!.advanceAfter = 600_000))
    })
    clearToast()
    expect(addScene()).toBe(false)
    expect(editor.doc.pages).toHaveLength(3)
    const shown = toastNow()
    expect(shown?.text).toBe('A video is at most 30 minutes long.')
    expect(shown?.action).toBeUndefined()
    // a design adds its page as before
    editor.loadDoc(createDocument({ width: 1920, height: 1080 }))
    expect(addScene()).toBe(true)
    expect(editor.doc.pages).toHaveLength(2)
  })
})
