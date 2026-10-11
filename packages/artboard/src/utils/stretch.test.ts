// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A stretched picture (schema 3): PowerPoint's crop fractions, the rest fills the box.
import { describe, expect, it } from 'vitest'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { pageToSvg } from '../export/svg'
import type { ImageElement } from '../types'
import { cropGeometry } from './crop'
import { createDocument, createImage } from './factory'

const picture = (stretch?: ImageElement['stretch']) =>
  createImage({
    src: 'data:image/png;base64,AA==',
    width: 400,
    height: 100,
    naturalAspect: 1,
    stretch,
  })

describe('a stretched picture fills its box and round-trips through pptx', () => {
  it('cuts the fractions off and stretches the rest over the box', () => {
    // half the width cut on the left: the right half fills 400 × 100
    expect(cropGeometry(picture({ l: 0.5, t: 0, r: 0, b: 0 }))).toEqual({
      imgW: 800,
      imgH: 100,
      left: -400,
      top: 0,
    })
    // nothing cut: the whole square image squashed into the box
    expect(cropGeometry(picture({ l: 0, t: 0, r: 0, b: 0 }))).toEqual({
      imgW: 400,
      imgH: 100,
      left: 0,
      top: 0,
    })
    // negative fractions leave a margin (PowerPoint's letterbox)
    const letterbox = cropGeometry(picture({ l: -0.25, t: 0, r: -0.25, b: 0 }))
    expect(letterbox.imgW).toBeCloseTo(400 / 1.5, 6)
    expect(letterbox.left).toBeCloseTo(0.25 * (400 / 1.5), 6)
    // without it the cover-fit crop applies
    expect(cropGeometry(picture())).toMatchObject({ imgW: 400, imgH: 400 })
  })

  it('save keeps it; malformed values are dropped', () => {
    const doc = createDocument({ name: 's', width: 800, height: 600 })
    doc.pages[0].elements.push(
      picture({ l: 0.1, t: 0.2, r: 0.3, b: 0 }),
      picture({ l: 0.9, t: 0, r: 0.5, b: 0 } as ImageElement['stretch']),
      picture('wide' as unknown as ImageElement['stretch']),
    )
    const [a, b, c] = parseGladOfficeFile(serializeDoc(doc)).pages[0].elements as ImageElement[]
    expect(a.stretch).toEqual({ l: 0.1, t: 0.2, r: 0.3, b: 0 })
    expect(b.stretch).toBeUndefined()
    expect(c.stretch).toBeUndefined()
  })

  it('svg export draws the stretched geometry', () => {
    const doc = createDocument({ name: 's', width: 800, height: 600 })
    doc.pages[0].elements.push(picture({ l: 0.5, t: 0, r: 0, b: 0 }))
    const image = new DOMParser()
      .parseFromString(pageToSvg(doc, 0), 'image/svg+xml')
      .querySelector('image')!
    expect(['x', 'width', 'height'].map((k) => image.getAttribute(k))).toEqual([
      '-400',
      '800',
      '100',
    ])
  })
})
