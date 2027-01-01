// SPDX-License-Identifier: Apache-2.0
// Shrink text on overflow (docs/spec/editors.md, Text box options).
import { describe, expect, it } from 'vitest'
import { createText } from '../utils/factory'
import { fitted, nextShrinkStep } from './autofit'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { createDocument } from '../utils/factory'

describe('shrink autofit', () => {
  it('fitted draws a shrinking box at its scale', () => {
    const el = createText({
      text: 'Big\nsmall',
      fontSize: 40,
      lineHeight: 1.2,
      autoHeight: false,
      autofit: 'shrink',
      fontScale: 0.5,
      lnSpcReduction: 0.2,
      paragraphs: [
        { runs: [{ text: 'Big', fontSize: 80 }], spaceAfter: 20 },
        { runs: [{ text: 'small' }] },
      ],
    })
    const shown = fitted(el)
    expect(shown.fontSize).toBe(20)
    expect(shown.lineHeight).toBe(0.96)
    expect(shown.paragraphs![0]).toMatchObject({ spaceAfter: 10, runs: [{ fontSize: 40 }] })
    expect(shown.fontScale).toBeUndefined()
    // drawing it again changes nothing, and a box that does not shrink is itself
    expect(fitted(shown)).toBe(shown)
    const plain = createText({ text: 'x', fontScale: 0.5 })
    expect(fitted(plain)).toBe(plain)
    // the nominal sizes stay in the model
    expect(el.fontSize).toBe(40)
  })

  it('steps down on overflow and back up when the text fits again', () => {
    const el = createText({ text: 'x', autoHeight: false, autofit: 'shrink' })
    expect(nextShrinkStep(el, 120, 100)).toEqual({ fontScale: 0.925, lnSpcReduction: 0 })
    const small = { ...el, fontScale: 0.85, lnSpcReduction: 0.1 }
    expect(nextShrinkStep(small, 101, 100)).toEqual({ fontScale: 0.775, lnSpcReduction: 0.1 })
    expect(nextShrinkStep(small, 95, 100)).toBeNull()
    expect(nextShrinkStep(small, 40, 100)).toEqual({ fontScale: 0.925, lnSpcReduction: 0 })
    expect(nextShrinkStep({ ...el, fontScale: 0.25, lnSpcReduction: 0.2 }, 500, 100)).toBeNull()
    expect(nextShrinkStep(el, 40, 100)).toBeNull()
  })

  it('a fitting stops at the first smaller step that fits', () => {
    // three lines at full size, two from 92.5 % on
    const height = (scale: number) => (scale === 1 ? 72 : 2 * 24 * scale)
    let el = createText({ autoHeight: false, autofit: 'shrink', height: 54 })
    let shrunk = false
    for (let i = 0; i < 24; i++) {
      const next = nextShrinkStep(el, height(el.fontScale ?? 1), 54, shrunk)
      if (!next) break
      shrunk ||= next.fontScale < (el.fontScale ?? 1)
      el = { ...el, ...next }
    }
    expect(el.fontScale).toBe(0.925)
  })

  it('shrink autofit keeps its scale in gladoffice, and a bad scale goes', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push(
      createText({ autoHeight: false, autofit: 'shrink', fontScale: 0.7, lnSpcReduction: 0.2 }),
      createText({ autofit: 'grow' as never, fontScale: 3, lnSpcReduction: -1 }),
    )
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements
    expect(back[0]).toMatchObject({ autofit: 'shrink', fontScale: 0.7, lnSpcReduction: 0.2 })
    expect(back[1]).not.toHaveProperty('autofit')
    expect(back[1]).not.toHaveProperty('fontScale')
    expect(back[1]).not.toHaveProperty('lnSpcReduction')
  })

  it('internal margins and wrap keep in gladoffice, and bad ones go', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push(
      createText({ insets: { l: 1, t: 2, r: 3, b: 4 }, wrap: false }),
      createText({ insets: { l: -1, t: 2, r: 3 } as never, wrap: 'no' as never }),
    )
    const back = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements
    expect(back[0]).toMatchObject({ insets: { l: 1, t: 2, r: 3, b: 4 }, wrap: false })
    expect(back[1]).not.toHaveProperty('insets')
    expect(back[1]).not.toHaveProperty('wrap')
  })
})
