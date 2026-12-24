// SPDX-License-Identifier: Apache-2.0
// Ungroup keeps the design (docs/spec/editors.md, Group and ungroup).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { editor, findElement } from '../store/editorStore.svelte'
import { createDocument, createLine, createShape, createText, docFromTemplate } from './factory'
import type {
  ArtboardDocument,
  AutoLayout,
  CanvasElement,
  GroupElement,
  Page,
  Template,
} from '../types'
import { checkWidths, compareDrawn, drawnAt, relaid, type Difference } from './ungroup-check'
import { effectsOf } from '../animation/effects'

const group = (
  id: string,
  children: CanvasElement[],
  extra: Partial<GroupElement> = {},
): GroupElement => ({
  id,
  type: 'group',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  opacity: 1,
  children,
  ...extra,
})

const stack = (
  direction: AutoLayout['direction'],
  extra: Partial<AutoLayout> = {},
): AutoLayout => ({
  direction,
  gap: 0,
  padding: { t: 0, r: 0, b: 0, l: 0 },
  align: 'start',
  justify: 'start',
  ...extra,
})

function docOf(
  page: Partial<Page>,
  kind: ArtboardDocument['kind'] = 'design',
  width = 1000,
  height = 800,
) {
  const doc = createDocument({ width, height })
  doc.kind = kind
  doc.pages = [{ ...doc.pages[0]!, ...page }]
  return { ...doc, pages: doc.pages.map((p) => relaid(doc, p)) }
}

/** ungroups `id` with the editor's command; what moved at each checked width, and the undo */
function ungroup(
  doc: ArtboardDocument,
  id: string,
): { diffs: Difference[]; undo: boolean; after: Page } {
  const widths = checkWidths(doc)
  const page = doc.pages[0]!
  const before = widths.map((w) => drawnAt(doc, page, w))
  editor.loadDoc(doc)
  editor.select([id])
  editor.ungroupSelection()
  const after = editor.doc.pages[0]!
  const diffs = widths.flatMap((w, i) => compareDrawn(before[i]!, drawnAt(editor.doc, after, w), w))
  expect(findElement(after, id)).toBeUndefined()
  editor.undo()
  const undo = JSON.stringify(editor.doc.pages[0]) === JSON.stringify(page)
  return { diffs, undo, after }
}

describe('ungroup keeps the design', () => {
  it('ungrouping a turned group keeps each child where it is drawn', () => {
    const a = createShape({
      id: 'a',
      x: 10,
      y: 10,
      width: 40,
      height: 20,
      rotation: 15,
      opacity: 0.5,
    })
    const b = createText({ id: 'b', x: 60, y: 50, width: 80, height: 30, text: 'Hi' })
    const doc = docOf({
      elements: [
        group('g', [a, b], { x: 200, y: 100, width: 140, height: 80, rotation: 30, opacity: 0.8 }),
      ],
    })
    const { diffs, undo, after } = ungroup(doc, 'g')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
    expect(after.elements.map((e) => e.id)).toEqual(['a', 'b'])
    expect(after.elements[0]!.rotation).toBe(45)
    expect(after.elements[0]!.opacity).toBeCloseTo(0.4)
  })

  it('ungrouping a nested group keeps its children in place and order', () => {
    const a = createShape({ id: 'a', x: 5, y: 5, width: 20, height: 20 })
    const b = createShape({ id: 'b', x: 30, y: 5, width: 20, height: 20 })
    const inner = group('inner', [a, b], { x: 40, y: 30, width: 60, height: 40, rotation: 90 })
    const c = createShape({ id: 'c', x: 0, y: 0, width: 30, height: 30 })
    const d = createShape({ id: 'd', x: 120, y: 0, width: 30, height: 30 })
    const outer = group('outer', [c, inner, d], {
      x: 300,
      y: 200,
      width: 160,
      height: 120,
      rotation: -20,
    })
    const doc = docOf({ elements: [outer] })
    const { diffs, undo, after } = ungroup(doc, 'inner')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
    expect((after.elements[0] as GroupElement).children.map((e) => e.id)).toEqual([
      'c',
      'a',
      'b',
      'd',
    ])
  })

  it('ungrouping a section keeps its slot and every child in place at every width', () => {
    const title = createText({
      id: 'title',
      x: 0,
      y: 0,
      width: 600,
      height: 60,
      fontSize: 48,
      text: 'A title',
    })
    const body = createText({
      id: 'body',
      x: 0,
      y: 0,
      width: 500,
      height: 80,
      fontSize: 18,
      text: 'Some words here and there',
      layout: { width: 'fill' },
    })
    const pic = createShape({
      id: 'pic',
      x: 0,
      y: 0,
      width: 300,
      height: 200,
      layout: { margin: { t: 12, r: 0, b: 0, l: 0 } },
    })
    const section = group('section', [title, body, pic], {
      autoLayout: stack('column', {
        gap: 24,
        padding: { t: 80, r: 120, b: 80, l: 120 },
        align: 'center',
      }),
      layout: { width: 'fill', height: 'hug' },
      responsive: {
        tablet: { autoLayout: { padding: { t: 48, r: 40, b: 48, l: 40 } } },
        phone: { autoLayout: { gap: 12, padding: { t: 32, r: 20, b: 32, l: 20 }, align: 'start' } },
      },
    })
    const top = createShape({
      id: 'top',
      x: 0,
      y: 0,
      width: 1440,
      height: 80,
      layout: { width: 'fill' },
    })
    const foot = createShape({
      id: 'foot',
      x: 0,
      y: 0,
      width: 1440,
      height: 120,
      layout: { width: 'fill' },
    })
    const doc = docOf(
      { autoLayout: stack('column', { gap: 16 }), elements: [top, section, foot] },
      'site',
      1440,
      900,
    )
    const { diffs, undo, after } = ungroup(doc, 'section')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
    // the largest child keeps the slot; the others are placed
    expect(findElement(after, 'pic')!.layout?.absolute).toBeFalsy()
    expect(findElement(after, 'title')!.layout?.absolute).toBe(true)
  })

  it('fix positions keeps every child where the layout put it at every width', () => {
    const a = createText({
      id: 'a',
      x: 0,
      y: 0,
      width: 300,
      height: 40,
      fontSize: 24,
      text: 'Heading text',
    })
    const b = createShape({
      id: 'b',
      x: 0,
      y: 0,
      width: 400,
      height: 200,
      layout: { width: 'fill', margin: { t: 10, r: 0, b: 0, l: 0 } },
    })
    const card = group('card', [a, b], {
      autoLayout: stack('column', {
        gap: 16,
        padding: { t: 24, r: 24, b: 24, l: 24 },
        align: 'center',
      }),
      layout: { width: 'fill', height: 'hug' },
      responsive: { phone: { autoLayout: { gap: 8, align: 'start' } } },
    })
    const doc = docOf(
      {
        autoLayout: stack('column', { padding: { t: 0, r: 120, b: 0, l: 120 } }),
        elements: [card],
      },
      'site',
      1440,
      900,
    )
    const widths = checkWidths(doc)
    const before = widths.map((w) => drawnAt(doc, doc.pages[0]!, w))
    editor.loadDoc(doc)
    editor.select(['card'])
    editor.fixPositionsOfSelection()
    const after = editor.doc.pages[0]!
    const g = findElement(after, 'card') as GroupElement
    expect(g.autoLayout).toBeUndefined()
    expect(g.children.map((c) => c.id)).toEqual(['a', 'b'])
    expect(
      widths.flatMap((w, i) => compareDrawn(before[i]!, drawnAt(editor.doc, after, w), w)),
    ).toEqual([])
    editor.undo()
    expect(JSON.stringify(editor.doc.pages[0])).toBe(JSON.stringify(doc.pages[0]))
  })

  it('fix positions leaves a menu its auto layout', () => {
    const links = group(
      'links',
      [createText({ id: 'l1', text: 'Home' }), createText({ id: 'l2', text: 'About' })],
      {
        autoLayout: stack('row', { gap: 20 }),
        responsive: { phone: { collapse: true } },
      },
    )
    const doc = docOf({ autoLayout: stack('column'), elements: [links] }, 'site', 1440, 900)
    editor.loadDoc(doc)
    editor.select(['links'])
    editor.fixPositionsOfSelection()
    expect((findElement(editor.doc.pages[0]!, 'links') as GroupElement).autoLayout).toBeDefined()
    editor.ungroupSelection()
    expect(findElement(editor.doc.pages[0]!, 'links')).toBeDefined()
  })

  it('ungrouping a row inside a column keeps the slot with its largest child', () => {
    const a = createShape({ id: 'a', x: 0, y: 0, width: 200, height: 150 })
    const b = createShape({ id: 'b', x: 0, y: 0, width: 100, height: 100 })
    const row = group('row', [a, b], {
      autoLayout: stack('row', {
        gap: 20,
        align: 'center',
        padding: { t: 10, r: 10, b: 10, l: 10 },
      }),
      layout: { width: 'hug', height: 'hug' },
    })
    const below = createShape({ id: 'below', x: 0, y: 0, width: 400, height: 50 })
    const doc = docOf(
      { autoLayout: stack('column', { gap: 30, align: 'center' }), elements: [row, below] },
      'site',
      1440,
      900,
    )
    const { diffs, undo, after } = ungroup(doc, 'row')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
    expect(findElement(after, 'a')!.layout?.absolute).toBeFalsy()
    expect(findElement(after, 'b')!.layout?.absolute).toBe(true)
  })

  it('ungrouping a row on a right-to-left page keeps every child in place at every width', () => {
    const say = (id: string, text: string, w: number) =>
      createText({
        id,
        x: 0,
        y: 0,
        width: w,
        height: 40,
        fontSize: 20,
        text,
        autoHeight: false,
        layout: { width: 'fixed', height: 'fixed' },
      })
    const head = say('head', 'عنوان القسم', 300)
    const body = say('body', 'نص قصير تحت العنوان', 500)
    const row = group('row', [head, body], {
      autoLayout: stack('row', { gap: 40, padding: { t: 10, r: 60, b: 10, l: 20 } }),
      layout: { width: 'fill', height: 'hug' },
      responsive: { phone: { autoLayout: { direction: 'column', gap: 12 } } },
    })
    const below = createShape({ id: 'below', x: 0, y: 0, width: 400, height: 50 })
    const doc = docOf(
      { autoLayout: stack('column', { gap: 30 }), elements: [row, below] },
      'site',
      1440,
      900,
    )
    // laid out right to left: the heading is the rightmost child
    expect(findElement(doc.pages[0]!, 'head')!.x).toBeGreaterThan(
      findElement(doc.pages[0]!, 'body')!.x,
    )
    const tablet = drawnAt(doc, doc.pages[0]!, 768)
    expect(tablet.get('head')!.corners[0]![0]).toBeGreaterThan(tablet.get('body')!.corners[0]![0])
    const { diffs, undo } = ungroup(doc, 'row')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
  })

  it("ungrouping keeps a row's fill children at their width", () => {
    const a = createShape({
      id: 'a',
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      layout: { width: 'fill' },
    })
    const b = createShape({
      id: 'b',
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      layout: { width: 'fill', grow: 2 },
    })
    const inner = group('inner', [a, b], {
      autoLayout: stack('row', { gap: 10 }),
      layout: { width: 'fill', grow: 3 },
    })
    const c = createShape({
      id: 'c',
      x: 0,
      y: 0,
      width: 100,
      height: 80,
      layout: { width: 'fill' },
    })
    const outer = group('outer', [inner, c], {
      autoLayout: stack('row', { gap: 40, padding: { t: 0, r: 30, b: 0, l: 30 } }),
      layout: { width: 'fill' },
    })
    const doc = docOf({ autoLayout: stack('column'), elements: [outer] }, 'site', 1440, 900)
    const { diffs, undo } = ungroup(doc, 'inner')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
  })

  it('ungrouping a group hidden at phone hides its children there', () => {
    const a = createShape({ id: 'a', x: 0, y: 0, width: 100, height: 80 })
    const b = createShape({ id: 'b', x: 0, y: 0, width: 100, height: 80 })
    const g = group('g', [a, b], {
      autoLayout: stack('column', { gap: 8 }),
      responsive: { phone: { hidden: true } },
    })
    const after0 = createShape({ id: 'z', x: 0, y: 0, width: 100, height: 80 })
    const doc = docOf(
      { autoLayout: stack('column', { gap: 20 }), elements: [g, after0] },
      'site',
      1440,
      900,
    )
    const { diffs, after } = ungroup(doc, 'g')
    expect(diffs).toEqual([])
    expect(findElement(after, 'a')!.responsive?.phone?.hidden).toBe(true)
  })

  it("ungrouping scaled art keeps its children's scale at tablet and phone", () => {
    const t = createText({
      id: 't',
      x: 100,
      y: 100,
      width: 400,
      height: 60,
      fontSize: 40,
      text: 'Big',
      layout: { height: 'fixed' },
    })
    const s = createShape({ id: 's', x: 600, y: 50, width: 500, height: 300 })
    const art = group('art', [t, s], {
      width: 1200,
      height: 400,
      scaleContent: true,
      layout: { width: 'fill', height: 'ratio' },
    })
    const doc = docOf(
      { autoLayout: stack('column', { padding: { t: 0, r: 120, b: 0, l: 120 } }), elements: [art] },
      'site',
      1440,
      900,
    )
    const { diffs, undo } = ungroup(doc, 'art')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
  })

  it('ungrouping scaled art in a row keeps its slot with a child that fits it at tablet and phone', () => {
    // a thin ornament blown up at tablet: its turned lines are far wider than the row there,
    // and a fixed box is never drawn wider than its parent (max-width: 100 %)
    const l0 = createLine({ id: 'l0', x: -230, y: 248, width: 500, height: 4, rotation: 90 })
    const l1 = createLine({ id: 'l1', x: -210, y: 248, width: 500, height: 4, rotation: 86 })
    const dot = createShape({ id: 'dot', x: 10, y: 230, width: 20, height: 40 })
    const art = group('art', [l0, l1, dot], {
      width: 40,
      height: 500,
      scaleContent: true,
      layout: { width: 'fill', height: 'ratio', grow: 1 },
      responsive: { tablet: { layout: { minWidth: 342 } } },
    })
    const other = createShape({ id: 'o', x: 40, y: 0, width: 300, height: 200 })
    const row = group('row', [art, other], {
      width: 1440,
      height: 500,
      autoLayout: stack('row'),
      layout: { width: 'fill', height: 'hug' },
      responsive: { phone: { autoLayout: { direction: 'column', gap: 0 } } },
    })
    const after0 = createShape({ id: 'z', x: 0, y: 500, width: 100, height: 80 })
    const doc = docOf({ autoLayout: stack('column'), elements: [row, after0] }, 'site', 1440, 900)
    const { diffs, undo, after } = ungroup(doc, 'art')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
    // the small dot keeps the slot; the lines are placed
    expect(findElement(after, 'dot')!.layout?.absolute).toBeFalsy()
    expect(findElement(after, 'l0')!.layout?.absolute).toBe(true)
  })

  it('ungrouping a fill card keeps its width limits at tablet and phone', () => {
    const inner = group('inner', [createShape({ id: 's', x: 0, y: 0, width: 400, height: 196 })], {
      width: 400,
      height: 196,
      layout: { width: 'fill', height: 'fixed' },
    })
    const card = group('card', [inner], {
      width: 400,
      height: 196,
      rotation: -0.8,
      autoLayout: stack('column'),
      layout: { width: 'fill', height: 'hug', grow: 400, minWidth: 400, maxWidth: 400 },
      responsive: {
        tablet: { layout: { minWidth: 300, maxWidth: 400 } },
        phone: { layout: { minWidth: 0, maxWidth: 320 } },
      },
    })
    const twin = group('twin', [createShape({ id: 't', x: 0, y: 0, width: 400, height: 196 })], {
      x: 424,
      width: 400,
      height: 196,
      layout: { width: 'fill', height: 'fixed', grow: 400, minWidth: 400, maxWidth: 400 },
      responsive: {
        tablet: { layout: { minWidth: 300, maxWidth: 400 } },
        phone: { layout: { minWidth: 0, maxWidth: 320 } },
      },
    })
    const row = group('row', [card, twin], {
      width: 1248,
      height: 196,
      autoLayout: stack('row', { gap: 24, lineGap: 24, wrap: true }),
      layout: { width: 'fill', height: 'hug' },
    })
    const doc = docOf(
      { autoLayout: stack('column', { padding: { t: 0, r: 96, b: 0, l: 96 } }), elements: [row] },
      'site',
      1440,
      900,
    )
    const { diffs, undo } = ungroup(doc, 'card')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
  })

  it('ungrouping a card in a swipe row keeps its slot with a child as wide as the card', () => {
    const bar = createShape({
      id: 'bar',
      x: 0,
      y: 120,
      width: 300,
      height: 8,
      layout: { width: 'fill', height: 'fixed' },
    })
    const icon = createShape({
      id: 'icon',
      x: 0,
      y: 0,
      width: 120,
      height: 120,
      layout: { width: 'fixed', height: 'fixed' },
    })
    const card = group('card', [icon, bar], {
      width: 300,
      height: 150,
      autoLayout: stack('column'),
      layout: { width: 'fill', height: 'hug' },
    })
    const other = group('other', [createShape({ id: 'o', x: 0, y: 0, width: 300, height: 150 })], {
      x: 320,
      width: 300,
      height: 150,
      layout: { width: 'fill', height: 'fixed' },
    })
    const row = group('row', [card, other], {
      width: 1440,
      height: 150,
      autoLayout: stack('row', { gap: 20 }),
      layout: { width: 'fill', height: 'hug' },
      responsive: { phone: { autoLayout: { swipe: true, gap: 16 } } },
    })
    const doc = docOf({ autoLayout: stack('column'), elements: [row] }, 'site', 1440, 900)
    const { diffs, undo, after } = ungroup(doc, 'card')
    expect(diffs).toEqual([])
    expect(undo).toBe(true)
    expect(findElement(after, 'bar')!.layout?.absolute).toBeFalsy()
  })

  it('ungrouping leaves a group as it is when its children cannot keep every element in place', () => {
    // a card with inner padding in a swipe row: the phone draws each card at the swipe width,
    // and no child as narrow as the card's content can keep that slot
    const bar = createShape({
      id: 'bar',
      x: 20,
      y: 140,
      width: 260,
      height: 8,
      layout: { width: 'fill', height: 'fixed' },
    })
    const icon = createShape({
      id: 'icon',
      x: 20,
      y: 20,
      width: 120,
      height: 120,
      layout: { width: 'fixed', height: 'fixed' },
    })
    const card = group('card', [icon, bar], {
      width: 300,
      height: 168,
      autoLayout: stack('column', { padding: { t: 20, r: 20, b: 20, l: 20 } }),
      layout: { width: 'fill', height: 'hug' },
    })
    const other = group('other', [createShape({ id: 'o', x: 0, y: 0, width: 300, height: 168 })], {
      x: 320,
      width: 300,
      height: 168,
      layout: { width: 'fill', height: 'fixed' },
    })
    const row = group('row', [card, other], {
      width: 1440,
      height: 168,
      autoLayout: stack('row', { gap: 20 }),
      layout: { width: 'fill', height: 'hug' },
      responsive: { phone: { autoLayout: { swipe: true, gap: 16 } } },
    })
    const doc = docOf({ autoLayout: stack('column'), elements: [row] }, 'site', 1440, 900)
    const page = doc.pages[0]!
    editor.loadDoc(doc)
    editor.select(['card'])
    editor.ungroupSelection()
    expect(editor.doc.pages[0]).toBe(page)
  })

  it('ungrouping scaled art leaves it a group when no child fits its slot', () => {
    const l0 = createLine({ id: 'l0', x: -230, y: 248, width: 500, height: 4, rotation: 90 })
    const l1 = createLine({ id: 'l1', x: -210, y: 248, width: 500, height: 4, rotation: 86 })
    const art = group('art', [l0, l1], {
      width: 40,
      height: 500,
      scaleContent: true,
      layout: { width: 'fill', height: 'ratio', grow: 1 },
      responsive: { tablet: { layout: { minWidth: 342 } } },
    })
    const other = createShape({ id: 'o', x: 40, y: 0, width: 300, height: 200 })
    const row = group('row', [art, other], {
      width: 1440,
      height: 500,
      autoLayout: stack('row'),
      layout: { width: 'fill', height: 'hug' },
      responsive: { tablet: { autoLayout: { wrap: true } } },
    })
    const doc = docOf({ autoLayout: stack('column'), elements: [row] }, 'site', 1440, 900)
    const page = doc.pages[0]!
    editor.loadDoc(doc)
    editor.select(['art'])
    editor.ungroupSelection()
    expect(editor.doc.pages[0]).toBe(page)
  })

  it("ungrouping hands the group's effect to its children", () => {
    const a = createShape({ id: 'a', x: 0, y: 0, width: 20, height: 20 })
    const b = createShape({ id: 'b', x: 30, y: 0, width: 20, height: 20 })
    const own = {
      effect: 'fade' as const,
      duration: 300,
      delay: 0,
      trigger: 'auto' as const,
      order: 5,
    }
    const c = createShape({ id: 'c', x: 60, y: 0, width: 20, height: 20, animation: own })
    const g = group('g', [a, b, c], {
      animation: { effect: 'rise', duration: 600, delay: 200, trigger: 'click', order: 2 },
    })
    const { after } = ungroup(docOf({ elements: [g] }), 'g')
    const fx = (id: string) => effectsOf(findElement(after, id)!)
    expect(fx('a')).toEqual([
      { effect: 'rise', duration: 600, delay: 200, trigger: 'click', order: 2 },
    ])
    expect(fx('b')).toEqual([
      { effect: 'rise', duration: 600, delay: 0, trigger: 'click', order: 2 },
    ])
    expect(fx('c')).toEqual([own])
  })

  it('gives each child its part of a members effect', () => {
    const kids = [0, 1, 2, 3].map((i) =>
      createShape({ id: `k${i}`, x: i * 40, y: 0, width: 30, height: 30 }),
    )
    const g = group('g', kids, {
      width: 160,
      height: 30,
      animation: { effect: 'radial-stagger', duration: 900, delay: 100, trigger: 'auto', order: 1 },
    })
    const { after } = ungroup(docOf({ elements: [g] }), 'g')
    const all = kids.map((k) => effectsOf(findElement(after, k.id)!))
    expect(all.every((list) => list.length === 1)).toBe(true)
    // they play one after another, in the order the effect played them
    const orders = all.map((l) => l[0]!.order)
    expect(new Set(orders).size).toBe(4)
    expect(orders.every((o) => o > 1 && o < 2)).toBe(true)
  })

  it('effects that followed the group follow its first child', () => {
    const a = createShape({ id: 'a', x: 0, y: 0, width: 20, height: 20 })
    const g = group('g', [a, createShape({ id: 'b', x: 30, y: 0, width: 20, height: 20 })])
    const other = createShape({
      id: 'o',
      x: 300,
      y: 0,
      width: 20,
      height: 20,
      animation: { effect: 'fade', duration: 300, delay: 0, trigger: 'auto', order: 1, sync: 'g' },
    })
    const { after } = ungroup(docOf({ elements: [g, other] }), 'g')
    expect(effectsOf(findElement(after, 'o')!)[0]!.sync).toBe('a')
  })

  it('effects a click on the group started start by a click on its largest child, the upper of two', () => {
    const box = { y: 0, width: 20, height: 20 }
    const g = group('g', [
      createShape({ id: 'a', x: 0, ...box }),
      createShape({ id: 'plate', x: 30, ...box, width: 60 }),
      createText({ id: 'label', x: 30, ...box, width: 60 }),
      createShape({ id: 'dot', x: 95, ...box, width: 5 }),
    ])
    const other = createShape({
      id: 'o',
      x: 300,
      ...box,
      animation: {
        effect: 'fade',
        duration: 300,
        delay: 0,
        trigger: 'click',
        order: 1,
        clickOn: 'g',
      },
    })
    const { after } = ungroup(docOf({ elements: [g, other] }), 'g')
    expect(effectsOf(findElement(after, 'o')!)[0]!.clickOn).toBe('label')
  })

  it('undo restores the group', () => {
    const g = group('g', [createShape({ id: 'a', x: 1, y: 2, width: 3, height: 4 })], {
      x: 10,
      y: 20,
      rotation: 12,
    })
    expect(ungroup(docOf({ elements: [g] }), 'g').undo).toBe(true)
  })
})

// a small fixed set of real templates: a website, an app with scaled art and motion, a deck
// with turned and animated groups, a design with turned groups
const REAL = [
  'website-tres-gestos-luanda-g12005',
  'mobile-app-verandah-club-g31600',
  'presentation-under-the-tent-g30739',
  'whiteboard-pip-launch-retro-tl002',
]
const TEMPLATES = join(__dirname, '../../../templates/templates')

describe('ungrouping real templates moves nothing', () => {
  for (const id of REAL)
    it(`ungrouping real templates moves nothing: ${id}`, () => {
      const t = JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), 'utf8')) as Template
      const raw = docFromTemplate(t)
      const doc = { ...raw, pages: raw.pages.map((p) => relaid(raw, p)) }
      const widths = checkWidths(doc)
      const bad: string[] = []
      doc.pages.forEach((page, pi) => {
        const before = widths.map((w) => drawnAt(doc, page, w))
        const ids: string[] = []
        const walk = (els: CanvasElement[]) => {
          for (const el of els)
            if (el.type === 'group') {
              ids.push(el.id)
              walk(el.children)
            }
        }
        walk(page.elements)
        for (const gid of ids) {
          editor.loadDoc(doc)
          editor.setPageIndex(pi)
          editor.select([gid])
          editor.ungroupSelection()
          const diffs = widths.flatMap((w, i) =>
            compareDrawn(before[i]!, drawnAt(editor.doc, editor.doc.pages[pi]!, w), w),
          )
          if (diffs.length)
            bad.push(`${gid}: ${diffs.length} moved at ${[...new Set(diffs.map((d) => d.width))]}`)
          editor.undo()
          if (JSON.stringify(editor.doc.pages[pi]) !== JSON.stringify(page))
            bad.push(`${gid}: undo`)
        }
      })
      expect(bad).toEqual([])
    }, 120_000)
})
