// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Next placeholder, PowerPoint's Ctrl+Enter (docs/spec/editors.md, Slides layouts).
import { describe, expect, it } from 'vitest'
import { editor } from '../store/editorStore.svelte'
import { builtinLayouts, layoutElements } from '../layouts/layouts'
import { createDocument, createText } from '../utils/factory'
import { cellId } from '../utils/table'
import type { TextElement } from '../types'
import { fitCanvas, nextPlaceholder } from './actions'
import { preview } from './responsive/preview.svelte'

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
    // with a phone frame the page fit fits the frame's height, with the tight margin above
    // and below: (1100 - 38) / 640
    preview.setHeight(640)
    fitCanvas('page')
    expect(editor.zoom).toBeCloseTo(1062 / 640)
    expect(editor.pan.x).toBeCloseTo((832 - 360 * editor.zoom) / 2)
    preview.reset()
  })
})
