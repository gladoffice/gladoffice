// SPDX-License-Identifier: Apache-2.0
// Start blank in a style (docs/spec/stylepick.md 5.8.13).
import {
  createDocument,
  type ArtboardDocument,
  type CanvasElement,
} from '@gladoffice/artboard/model'
import { isSample } from '@gladoffice/artboard/utils/sample'
import { describe, expect, it } from 'vitest'
import { ornamentSlots, styleBlank, stylePath } from '../src/engine/blank'
import { resolveStyle } from '../src/engine/resolve'
import { staticFiles } from '../tools/engine/build-static'

const files = staticFiles()

/** a blank poster with a title and a subtitle placeholder, as the editor makes one */
function blankPoster(): ArtboardDocument {
  const doc = createDocument({ width: 1296, height: 1728 })
  doc.pages[0]!.elements = (['title', 'subtitle'] as const).map(
    (placeholder, i) =>
      ({
        id: placeholder,
        type: 'text',
        placeholder,
        text: '',
        x: 100,
        y: 600 + i * 300,
        width: 1096,
        height: 200,
        rotation: 0,
        opacity: 1,
        fontFamily: 'Inter',
        fontSize: 96,
        fontWeight: 400,
        color: '#000000',
        align: 'center',
      }) as unknown as CanvasElement,
  )
  return doc
}

const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])

describe('start blank in a style', () => {
  it("a style's bucket names its own option of every item", () => {
    const style = resolveStyle('ukiyo-e')
    const bucket = JSON.parse(files.get(stylePath('ukiyo-e'))!) as Record<string, unknown>
    expect(bucket['ukiyo-e']).toEqual(style.items)
  })

  it('a blank document takes the whole style: ground, texture, ornaments, fonts and colours', () => {
    const style = resolveStyle('ukiyo-e')
    const { doc } = styleBlank(blankPoster(), 'ukiyo-e', style.items, style.values)
    const page = doc.pages[0]!
    const els = flat(page.elements)
    // the ground and the record of the style's design items
    expect(page.background).not.toBe('#ffffff')
    expect(doc.design?.items.colour).toBe(style.items.colour)
    expect(doc.design?.items.fonts).toBe(style.items.fonts)
    expect(page.decor).toEqual({
      texture: style.items.texture,
      ornaments: style.items.ornaments,
    })
    expect(doc.colorScheme?.light).toBeTruthy()
    // the texture and the ornaments, under the text
    expect(els.some((el) => el.deco === 'texture')).toBe(true)
    const ornaments = els.filter((el) => el.deco === 'ornament' && !el.hidden)
    expect(ornaments.length).toBeGreaterThan(0)
    // the style's, not the user's: another template takes them away
    expect(els.filter((el) => el.deco).every(isSample)).toBe(true)
    const title = page.elements.findIndex((el) => el.id === 'title')
    expect(page.elements.findIndex((el) => el.deco === 'ornament')).toBeLessThan(title)
    // the placeholders in the style's fonts
    const heading = (style.values.fonts as { heading: { family: string } }).heading.family
    expect(els.find((el) => el.id === 'title')).toMatchObject({ fontFamily: heading })
  })

  it('the ornaments go where the style has pieces: corners first, then a frame, an edge or a divider', () => {
    const doc = blankPoster()
    const page = doc.pages[0]!
    const piece = { svg: '<svg/>', aspect: 1 }
    expect(
      ornamentSlots(page, doc, { corner: piece, frame: piece }).map((e) => e.ornamentKind),
    ).toEqual(['corner', 'corner', 'corner', 'corner'])
    expect(ornamentSlots(page, doc, { frame: piece, edge: piece })).toHaveLength(1)
    expect(ornamentSlots(page, doc, { edge: piece }).map((e) => e.ornamentKind)).toEqual([
      'edge',
      'edge',
    ])
    const [divider] = ornamentSlots(page, doc, { divider: { svg: '<svg/>', aspect: 4 } })
    // under the title
    expect(divider!.y).toBeGreaterThan(800)
    expect(ornamentSlots(page, doc, { sticker: piece })).toEqual([])
  })
})
