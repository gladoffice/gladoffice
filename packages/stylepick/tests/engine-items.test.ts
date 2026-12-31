// SPDX-License-Identifier: Apache-2.0
// Items one at a time (docs/spec/stylepick.md 5.9).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { ArtboardDocument, CanvasElement, Page } from '@gladoffice/artboard/model'
import { describe, expect, it } from 'vitest'
import type { ColourValues } from '../src/items/colour'
import { applyStyle } from '../src/engine/apply'
import {
  applyItems,
  DESIGN_ITEMS,
  designOf,
  ownerOf,
  type DesignItem,
  type ItemChoice,
} from '../src/engine/items'
import { optionValues, resolveStyle } from '../src/engine/resolve'
import { readJson } from '../tools/lib/data'
import type { ShapeValues } from '../src/items/types'

const optionValuesAll = (item: 'shapes') =>
  Object.fromEntries(
    readJson<{ id: string; values: ShapeValues }[]>(`data/items/${item}.json`).map((o) => [
      o.id,
      o.values,
    ]),
  )

const DIR = join(import.meta.dirname, '..', '..', 'templates', 'templates')
const FILES = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
const docOf = (file: string): ArtboardDocument => {
  const t = JSON.parse(readFileSync(join(DIR, file), 'utf8'))
  return {
    schema: 6,
    id: file,
    name: t.name,
    width: t.width,
    height: t.height,
    pages: t.pages,
    ...(t.masters ? { masters: t.masters } : {}),
    kind: t.kind,
    createdAt: 0,
    updatedAt: 0,
  } as ArtboardDocument
}
const SAMPLE = FILES.filter((_, i) => i % 97 === 0).map(docOf)
const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])
const decor = (el: CanvasElement) => el.deco === 'ornament' || el.deco === 'texture'
// no texture and no ornaments: what applyStyle writes and applyItems never does
const A = resolveStyle('bauhaus', { texture: 'none' })
const B = resolveStyle('ukiyo-e')
const pictures = (doc: ArtboardDocument) =>
  flat(doc.pages.flatMap((p) => p.elements)).filter((el) => el.type === 'image')
/** the pictures with a border colour in `before` that `between` removed */
const bordersRemoved = (before: ArtboardDocument, between: ArtboardDocument): Set<string> => {
  const gone = new Set(
    pictures(between)
      .filter((el) => !el.borderColor)
      .map((el) => el.id),
  )
  return new Set(
    pictures(before)
      .filter((el) => el.borderColor && gone.has(el.id))
      .map((el) => el.id),
  )
}
/** `doc` with the border colour of the pictures `ids` names left out */
const withoutBorderColours = (doc: ArtboardDocument, ids: Set<string>): ArtboardDocument => {
  if (ids.size === 0) return doc
  const out = structuredClone(doc)
  for (const el of pictures(out)) if (ids.has(el.id)) delete el.borderColor
  return out
}
const choose = (item: DesignItem, id: string): ItemChoice =>
  ({ [item]: { id, values: optionValues(item, id) } }) as ItemChoice
const colourOf = (id: string) => optionValues<ColourValues>('colour', id)!

describe('applyItems', () => {
  it('with every item writes what applyStyle writes, outside texture, ornaments and the record', () => {
    const all = Object.fromEntries(
      DESIGN_ITEMS.map((item) => [item, { id: A.items[item], values: A.values[item] }]),
    ) as ItemChoice
    let compared = 0
    for (const doc of SAMPLE) {
      if (flat(doc.pages.flatMap((p) => p.elements)).some(decor)) continue
      const style = applyStyle(doc, A).doc
      const items = applyItems(doc, all).doc
      // the record of the texture and ornaments (page.decor) is a whole style's only
      expect(items.pages, doc.id).toEqual(style.pages.map(({ decor: _decor, ...page }) => page))
      expect(items.theme, doc.id).toEqual(style.theme)
      compared++
    }
    expect(compared).toBeGreaterThan(20)
  })

  it('changes only the properties the chosen item owns', () => {
    for (const item of DESIGN_ITEMS)
      for (const doc of SAMPLE) {
        const out = applyItems(doc, choose(item, B.items[item])).doc
        // ids repeat across pages: compare in paint order
        const before = flat(doc.pages.flatMap((p) => p.elements))
        for (const [i, el] of flat(out.pages.flatMap((p) => p.elements)).entries()) {
          const o = before[i] as unknown as Record<string, unknown>
          for (const prop of new Set([...Object.keys(o), ...Object.keys(el)])) {
            if (prop === 'children') continue
            const w = (el as unknown as Record<string, unknown>)[prop]
            if (JSON.stringify(o[prop]) === JSON.stringify(w)) continue
            const owner = ownerOf(o as unknown as CanvasElement, prop)
            const allowed =
              owner === item ||
              (owner === 'runs' && (item === 'fonts' || item === 'colour')) ||
              (owner === 'rows' && (item === 'fonts' || item === 'colour')) ||
              (owner === 'chart' && (item === 'charts' || item === 'fonts' || item === 'colour')) ||
              // a colour change repaints the colours inside other items' properties
              (item === 'colour' && owner !== null)
            expect(allowed, `${doc.id} ${item}: ${el.id}.${prop}`).toBe(true)
          }
        }
      }
  })

  it('leaves texture and ornaments alone', () => {
    for (const doc of SAMPLE.filter((d) => flat(d.pages.flatMap((p) => p.elements)).some(decor))) {
      const out = applyItems(doc, {
        ...choose('colour', B.items.colour),
        ...choose('lines', B.items.lines),
        ...choose('shapes', B.items.shapes),
        ...choose('motion', B.items.motion),
      }).doc
      // the motion item owns every animation, also of the parts inside an ornament's group
      const still = (key: string, value: unknown) =>
        key === 'animation' || key === 'animations' ? undefined : value
      const pick = (d: ArtboardDocument) =>
        flat(d.pages.flatMap((p: Page) => p.elements))
          .filter(decor)
          .map((el) => JSON.parse(JSON.stringify(el, still)))
      expect(pick(out), doc.id).toEqual(pick(doc))
    }
  })

  // one test per item: all items in one test take minutes, far past the test timeout
  it.each(DESIGN_ITEMS)(
    'round-trips %s: A, then B, then A equals A directly; B over A equals B',
    (item) => {
      const [a, b] = [A.items[item], B.items[item]]
      for (const doc of SAMPLE) {
        const prev = (id: string) => (item === 'colour' ? { previousColour: colourOf(id) } : {})
        const once = applyItems(doc, choose(item, a)).doc
        const twice = applyItems(once, choose(item, b), prev(a)).doc
        const back = applyItems(twice, choose(item, a), prev(b)).doc
        // the recorded exception (5.8.12): without a known colour, a picture border that the
        // style in between removed comes back in the page ink; only those colours are left out
        const removed = item === 'shapes' ? bordersRemoved(once, twice) : new Set<string>()
        expect(withoutBorderColours(back, removed), `${item} ${doc.id}`).toEqual(
          withoutBorderColours(once, removed),
        )
        expect(twice, `${item} ${doc.id}`).toEqual(applyItems(doc, choose(item, b)).doc)
      }
    },
  )

  it('without a known colour keeps the colours there are and outlines in the page ink', () => {
    const box = { rotation: 0, opacity: 1 }
    const doc = {
      ...SAMPLE[0]!,
      kind: 'design',
      masters: undefined,
      width: 1000,
      height: 600,
      pages: [
        {
          id: 'p',
          background: '#fafafa',
          elements: [
            {
              id: 'd',
              type: 'line',
              deco: 'divider',
              x: 0,
              y: 300,
              width: 1000,
              height: 0,
              ...box,
              stroke: '#c0392b',
              strokeWidth: 9,
            },
            {
              id: 'c',
              type: 'shape',
              deco: 'card',
              shapeId: 'rect',
              x: 0,
              y: 0,
              width: 300,
              height: 200,
              ...box,
              fill: '#ffffff',
              strokeWidth: 0,
            },
            {
              id: 't',
              type: 'text',
              role: 'body',
              x: 0,
              y: 400,
              width: 300,
              height: 40,
              ...box,
              text: 'Harbour lights at dusk',
              color: '#2a2a2a',
            },
          ],
        },
      ],
    } as unknown as ArtboardDocument
    const lines = applyItems(doc, choose('lines', 'hairline')).doc.pages[0]!.elements
    expect(lines[0]).toMatchObject({ stroke: '#c0392b' })
    expect((lines[0] as { strokeWidth: number }).strokeWidth).not.toBe(9)
    // a stroke the item adds takes the ink whatever role the option names, so B over A is B
    const frame = {
      ...doc,
      pages: [
        {
          ...doc.pages[0]!,
          elements: [
            {
              id: 'f',
              type: 'shape',
              deco: 'border',
              shapeId: 'frame-border',
              x: 0,
              y: 0,
              width: 1000,
              height: 600,
              ...box,
              fill: '#d4af5f',
              strokeWidth: 0,
            },
            doc.pages[0]!.elements[2]!,
            { ...doc.pages[0]!.elements[2]!, id: 'h', role: 'heading', color: '#8a1f3d' },
          ],
        },
      ],
    } as unknown as ArtboardDocument
    const overA = applyItems(
      applyItems(frame, choose('lines', 'deco-double')).doc,
      choose('lines', 'real-beads'),
    ).doc
    expect(overA).toEqual(applyItems(frame, choose('lines', 'real-beads')).doc)
    const outlined = Object.entries(optionValuesAll('shapes')).find(([, v]) => v.outline)![0]
    const card = applyItems(doc, choose('shapes', outlined)).doc.pages[0]!.elements[1]!
    expect((card as { stroke?: string }).stroke?.slice(0, 7)).toBe('#2a2a2a')
  })

  it('records the choice per item and keeps the other recorded items', () => {
    const doc = applyStyle(SAMPLE[0]!, A).doc
    expect(designOf(doc).items.colour).toBe(A.items.colour)
    const out = applyItems(doc, choose('fonts', B.items.fonts), {
      previousColour: colourOf(A.items.colour),
    }).doc
    expect('style' in out).toBe(false)
    expect(designOf(out).items).toEqual({
      ...Object.fromEntries(DESIGN_ITEMS.map((i) => [i, A.items[i]])),
      fonts: B.items.fonts,
    })
    // the texture and ornaments a whole style wrote stay recorded: the item writes neither
    expect(out.pages.map((p) => p.decor)).toEqual(doc.pages.map((p) => p.decor))
    expect(out.pages[0]!.decor?.ornaments).toBe(A.items.ornaments)
  })
})
