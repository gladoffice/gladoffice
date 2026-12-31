// SPDX-License-Identifier: Apache-2.0
// What the pages of a design use (docs/spec/agent-editors.md, What the pages use).
import { describe, expect, it } from 'vitest'
import { createMedia } from '../media/media'
import type { CanvasElement, DocKind } from '../types'
import { createDocument, createImage, createShape, createText } from '../utils/factory'
import { describeDesign } from './design-ops'

const title = (x: number, y: number) =>
  createText({
    text: 'Forty looms',
    fontSize: 90,
    fontFamily: 'Anton',
    x,
    y,
    width: 700,
    height: 110,
  })
const cards = (y = 500) =>
  [100, 700, 1300].map((x) => createShape({ shapeId: 'rect', x, y, width: 500, height: 400 }))

function deck(kind: DocKind, ...pages: { background?: string; elements: CanvasElement[] }[]) {
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.kind = kind
  const [first] = doc.pages
  doc.pages = pages.map((page, i) => ({ ...first!, background: '#ffffff', id: `p${i}`, ...page }))
  return doc
}

describe('what the pages use', () => {
  it('design_read names the layout, the look and the motion of each page', () => {
    const picture = createImage({
      src: 'data:image/png;base64,',
      x: 1000,
      y: 0,
      width: 920,
      height: 1080,
    })
    const doc = deck(
      'deck',
      { background: '#0a1a4a', elements: [title(100, 100), picture] },
      { elements: [title(100, 100), ...cards()] },
    )
    doc.pages[0]!.transition = { effect: 'fade', duration: 400 }
    const { used } = describeDesign(doc)
    expect(used!.pages).toEqual([
      '0: title top left, picture right | dark blue, Anton | fade',
      '1: title top left, 3 in a row | light, Anton | still',
    ])
    expect(used!.repeats).toBeUndefined()
  })

  it('a video is a picture of its page, a sound is not', () => {
    const media = (kind: 'video' | 'audio') =>
      createMedia({
        kind,
        src: '',
        mimeType: `${kind}/mp4`,
        x: 1000,
        y: 0,
        width: 920,
        height: 1080,
      })
    const page = (kind: 'video' | 'audio') => ({ elements: [title(100, 100), media(kind)] })
    expect(describeDesign(deck('deck', page('video'), page('audio'))).used!.pages).toEqual([
      '0: title top left, picture right | light, Anton | still',
      '1: title top left | light, Anton | still',
    ])
  })

  it('neighbours with one layout are named', () => {
    const page = () => ({ elements: [title(100, 100), ...cards()] })
    const other = { elements: [title(600, 900)] }
    expect(
      describeDesign(deck('deck', other, page(), page(), page(), other)).used!.repeats,
    ).toEqual(['1-3'])
    // empty pages wait for their content
    expect(
      describeDesign(deck('deck', { elements: [] }, { elements: [] })).used!.repeats,
    ).toBeUndefined()
  })

  it('a shape or picture over the whole page is its ground', () => {
    const ground = createShape({
      shapeId: 'rect',
      x: 0,
      y: 0,
      width: 1920,
      height: 1080,
      fill: '#111111',
    })
    const doc = deck(
      'deck',
      { elements: [ground, title(100, 100)] },
      { elements: [title(100, 100)] },
    )
    expect(describeDesign(doc).used!.pages[0]).toBe('0: title top left | dark, Anton | still')
  })

  it('a website, an app, one page and a read of one page have none', () => {
    const pages = [{ elements: [title(100, 100)] }, { elements: [title(100, 100)] }]
    expect(describeDesign(deck('site', ...pages)).used).toBeUndefined()
    expect(describeDesign(deck('app', ...pages)).used).toBeUndefined()
    expect(describeDesign(deck('deck', pages[0]!)).used).toBeUndefined()
    expect(describeDesign(deck('deck', ...pages), 1).used).toBeUndefined()
  })
})
