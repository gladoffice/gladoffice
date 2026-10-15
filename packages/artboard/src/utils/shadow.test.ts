// SPDX-License-Identifier: Apache-2.0
// PowerPoint's shadows (docs/spec/editors.md, Shape and picture effects).
import { describe, expect, it } from 'vitest'
import { isPlainShadow, presetShadow, shadowMatrix, shadowOffset, shadowPolar } from './shadow'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { createDocument, createShape } from './factory'

describe('shadows', () => {
  it('shadow presets and distance and angle', () => {
    expect(presetShadow('outer-br')).toEqual({ x: 4.24, y: 4.24, blur: 8, color: '#00000066' })
    expect(presetShadow('inner-c', 2, '#ff000080')).toEqual({
      x: 0,
      y: 0,
      blur: 36,
      color: '#ff000080',
      inner: true,
    })
    expect(presetShadow('perspective-ul')).toMatchObject({
      sx: 1,
      sy: -0.23,
      kx: 13.34,
      align: 'b',
    })
    expect(shadowPolar({ x: 0, y: 10, blur: 0, color: '#000' })).toEqual({
      distance: 10,
      angle: 90,
    })
    expect(shadowPolar({ x: -3, y: -3, blur: 0, color: '#000' }).angle).toBe(225)
    expect(shadowOffset(10, 180)).toEqual({ x: -10, y: 0 })
    expect(isPlainShadow(presetShadow('outer-b'))).toBe(true)
    expect(isPlainShadow(presetShadow('inner-b'))).toBe(false)
    expect(isPlainShadow(presetShadow('perspective-b'))).toBe(false)
  })

  it('a perspective shadow draws a transformed silhouette', () => {
    // flipped and squashed onto the bottom edge, then moved by the offset
    const m = shadowMatrix({ x: 0, y: 12, blur: 0, color: '#000', sy: -0.5 }, 100, 40)
    const [a, b, c, d, e, f] = m.slice(7, -1).split(' ').map(Number)
    const at = (px: number, py: number) => [a! * px + c! * py + e!, b! * px + d! * py + f!]
    expect(at(0, 40)).toEqual([0, 52])
    expect(at(0, 0)).toEqual([0, 72])
    // a skew leans the far edge; the anchor stays
    const lean = shadowMatrix({ x: 0, y: 0, blur: 0, color: '#000', kx: 45, align: 'bl' }, 100, 40)
    expect(lean).toBe('matrix(1 0 1 1 -40 0)')
  })

  it('inner and perspective shadows keep in gladoffice, and bad parts go', () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push(
      createShape({ shadow: { ...presetShadow('perspective-ul'), inner: false } }),
      createShape({
        shadow: { x: 1, y: 1, blur: 2, color: '#000', sx: 99, kx: 'a', align: 'x' } as never,
      }),
    )
    const [a, b] = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements as {
      shadow?: object
    }[]
    expect(a!.shadow).toMatchObject({ sy: -0.23, kx: 13.34, align: 'b', inner: false })
    expect(b!.shadow).toEqual({ x: 1, y: 1, blur: 2, color: '#000' })
  })
})
