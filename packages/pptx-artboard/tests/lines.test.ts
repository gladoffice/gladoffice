// SPDX-License-Identifier: Apache-2.0
// Outline dashes (docs/spec/parity/slides-replacement.md, row 189).
import { describe, expect, it } from 'vitest'
import {
  createDocument,
  createLine,
  createShape,
  createText,
  type LineElement,
  type ShapeElement,
  type TextElement,
} from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

describe('dash styles', () => {
  it('dash-dot outlines and lines round-trip as PowerPoint dashDot', async () => {
    const doc = createDocument({ width: 1920, height: 1080, name: 'Lines' })
    doc.pages[0]!.elements.push(
      createShape({ stroke: '#000000', strokeWidth: 4, strokeStyle: 'dash-dot' }),
      createLine({ y: 500, strokeStyle: 'dash-dot' }),
    )
    const { bytes } = await exportPptx(doc)
    const back = (await importPptx(bytes)).doc.pages[0]!.elements
    expect(back.map((e) => (e as { strokeStyle?: string }).strokeStyle)).toEqual([
      'dash-dot',
      'dash-dot',
    ])
  })
})

describe('shape and picture effects', () => {
  it('glow, soft edges and reflection round-trip through PowerPoint', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Effects' })
    doc.pages[0]!.elements.push(
      createShape({
        fill: '#4472c4',
        glow: { color: '#ffc000', size: 20 },
        softEdge: 10,
        reflection: { size: 0.5, distance: 8, transparency: 0.5 },
      }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as ShapeElement
    expect(back.glow).toMatchObject({ color: '#ffc000', size: 20 })
    expect(back.softEdge).toBe(10)
    expect(back.reflection).toMatchObject({ size: 0.5, distance: 8, transparency: 0.5 })
  })
})

describe('shadows', () => {
  it('outer, inner and perspective shadows round-trip through PowerPoint', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Shadows' })
    doc.pages[0]!.elements.push(
      createShape({ fill: '#4472c4', shadow: { x: 0, y: 6, blur: 8, color: '#00000066' } }),
      createShape({
        x: 400,
        fill: '#4472c4',
        shadow: { x: 8, y: 0, blur: 10, color: '#00000080', inner: true },
        glow: { color: '#ffc000', size: 20 },
      }),
      createShape({
        x: 800,
        fill: '#4472c4',
        shadow: {
          x: 0,
          y: 12,
          blur: 12,
          color: '#00000033',
          sx: 1,
          sy: -0.23,
          kx: 13.34,
          align: 'b',
        },
      }),
      createText({ y: 600, text: 'Shadowed', shadow: { x: 4, y: 4, blur: 6, color: '#ff0000' } }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as (ShapeElement | TextElement)[]
    expect(back[0]!.shadow).toEqual({ x: 0, y: 6, blur: 8, color: '#00000066' })
    expect(back[1]!.shadow).toEqual({ x: 8, y: 0, blur: 10, color: '#00000080', inner: true })
    expect((back[1] as ShapeElement).glow).toMatchObject({ color: '#ffc000', size: 20 })
    expect(back[2]!.shadow).toEqual({
      x: 0,
      y: 12,
      blur: 12,
      color: '#00000033',
      sy: -0.23,
      kx: 13.34,
    })
    expect(back[3]!.shadow).toEqual({ x: 4, y: 4, blur: 6, color: '#ff0000' })
  })
})

describe('shape outlines', () => {
  const gradient = {
    type: 'linear' as const,
    angle: 90,
    stops: [
      { color: '#ff0000', offset: 0 },
      { color: '#0000ff', offset: 1 },
    ],
  }

  it('gradient outlines round-trip through PowerPoint', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Outlines' })
    doc.pages[0]!.elements.push(
      createShape({ stroke: '#ff0000', strokeWidth: 8, strokeGradient: gradient }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements[0] as ShapeElement
    expect(back.strokeGradient).toEqual(gradient)
    expect(back.stroke).toBe('#ff0000')
  })

  it('compound, cap and join round-trip through PowerPoint', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const doc = createDocument({ width: 1920, height: 1080, name: 'Outlines' })
    doc.pages[0]!.elements.push(
      createShape({
        stroke: '#000000',
        strokeWidth: 12,
        strokeStyle: 'dashed',
        strokeCap: 'round',
        strokeJoin: 'miter',
        strokeCompound: 'thickThin',
      }),
      createShape({
        x: 400,
        stroke: '#000000',
        strokeWidth: 12,
        strokeJoin: 'bevel',
        strokeCap: 'square',
      }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as ShapeElement[]
    expect(back[0]).toMatchObject({
      strokeStyle: 'dashed',
      strokeCap: 'round',
      strokeJoin: 'miter',
      strokeCompound: 'thickThin',
    })
    expect(back[1]).toMatchObject({ strokeCap: 'square', strokeJoin: 'bevel' })
    expect(back[1]!.strokeCompound).toBeUndefined()
  })

  it('compound lines and style fields round-trip through PowerPoint', async () => {
    const { validatePptx, xmllintAvailable } =
      await import('../../../tools/ooxml-validate/validate-pptx.mjs')
    const params = { wobble: 0.4, pressure: 0.6, grain: 0.2, taper: 0.5, segment: 0 }
    const doc = createDocument({ width: 1920, height: 1080, name: 'Rules' })
    doc.style = {
      id: 'ukiyo-e',
      items: {
        colour: 'a',
        fonts: 'b',
        lines: 'c',
        shapes: 'd',
        layout: 'e',
        motion: 'f',
        texture: 'g',
        ornaments: 'h',
        icons: 'i',
        charts: 'j',
        photos: 'k',
      },
      version: 1,
    }
    doc.pages[0]!.elements.push(
      createLine({ y: 300, strokeWidth: 6, strokeCompound: 'dbl', deco: 'divider' }),
      createLine({
        y: 600,
        strokeWidth: 8,
        strokeStyle: 'dashed',
        strokeCompound: 'tri',
        strokeKind: 'stitch',
        strokeParams: params,
        custom: ['stroke'],
      }),
      createLine({
        x: 200,
        y: 800,
        width: 400,
        height: 200,
        strokeWidth: 6,
        strokeCompound: 'thinThick',
        connector: { kind: 'elbow' },
      }),
      createShape({
        x: 900,
        stroke: '#000000',
        strokeWidth: 4,
        strokeKind: 'brush',
        strokeParams: params,
        deco: 'ornament',
        ornamentKind: 'corner',
      }),
    )
    const { bytes } = await exportPptx(doc)
    if (xmllintAvailable()) expect(await validatePptx(bytes)).toEqual([])
    const back = (await importPptx(bytes)).doc.pages[0]!.elements as (LineElement | ShapeElement)[]
    expect(back.map((e) => [e.type, e.strokeCompound])).toEqual([
      ['line', 'dbl'],
      ['line', 'tri'],
      ['line', 'thinThick'],
      ['shape', undefined],
    ])
    expect((back[1] as LineElement).strokeStyle).toBe('dashed')
    // GladOffice's own fields stay in .glad files: a drawn line goes out as its plain stroke
    expect(back[3]!.strokeWidth).toBe(4)
    for (const e of back)
      expect([e.deco, e.ornamentKind, e.custom, e.strokeKind]).toEqual([
        undefined,
        undefined,
        undefined,
        undefined,
      ])
  })
})
