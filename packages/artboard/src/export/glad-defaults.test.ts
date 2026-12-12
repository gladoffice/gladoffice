// SPDX-License-Identifier: Apache-2.0
// Defaults left out of a .glad (docs/spec/editors/design.md, The .glad file).
import { describe, expect, it } from 'vitest'
import { GLAD_DEFAULTS, omitDefaults } from './glad-defaults'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import { GLAD_ELEMENT_TYPES } from './glad-schema'
import {
  createDocument,
  createFormControl,
  createImage,
  createLine,
  createShape,
  createText,
} from '../utils/factory'
import { createTable } from '../utils/table'
import { createMedia } from '../media/media'
import { createCode } from '../code/model'
import type { ArtboardDocument, CanvasElement, ChartElement, GroupElement } from '../types'

/** a document as the editor holds it after opening: once through the reader */
const opened = (doc: ArtboardDocument) => parseGladOfficeFile(serializeDoc(doc))

/** an element's own fields, for a type with no factory */
const box = () => {
  const { shapeId: _s, fill: _f, strokeWidth: _w, ...base } = createShape()
  return base
}

function everyType(): CanvasElement[] {
  const chart = {
    ...box(),
    type: 'chart',
    chart: { type: 'bar', categories: ['a'], series: [{ name: 's', values: [1] }] },
  } as unknown as ChartElement
  const group: GroupElement = {
    ...box(),
    type: 'group',
    children: [createText({ text: 'in a group' }), createShape({ rotation: 15 })],
  } as unknown as GroupElement
  return [
    createText({ text: 'Hello', italic: true }),
    createText({ text: 'Plain' }),
    createImage({ src: 'data:image/png;base64,AAAA', cropX: 0.2 }),
    createShape({ fill: '#ff0000', opacity: 0.5 }),
    createLine({ strokeStyle: 'dashed' }),
    createTable({ rows: 2, cols: 2 }),
    chart,
    createMedia({ kind: 'video', src: 'data:video/mp4;base64,AAAA', mimeType: 'video/mp4' }),
    { ...box(), type: 'embed', kind: 'iframe', code: '', host: '' } as never,
    createFormControl('text'),
    createCode({ width: 200, height: 100 }),
    group,
  ]
}

describe('.glad defaults', () => {
  it('the writer leaves out defaults and the reader fills them back', () => {
    const doc = createDocument({ name: 'x', width: 100, height: 100 })
    doc.pages[0]!.elements.push(
      createText({ text: '', color: '#000000' }),
      createShape({ rotation: 30 }),
    )
    const json = JSON.parse(serializeDoc(doc))
    const [text, shape] = json.pages[0].elements
    expect(json.pages[0].background).toBeUndefined()
    for (const key of Object.keys({ ...GLAD_DEFAULTS.element, ...GLAD_DEFAULTS.text }))
      expect(text).not.toHaveProperty(key)
    expect(shape).toMatchObject({ rotation: 30 })
    expect(shape).not.toHaveProperty('opacity')
    // positions, sizes and ids are always written
    expect(text).toMatchObject({ id: expect.any(String), x: 100, y: 100, width: 300 })
    const read = parseGladOfficeFile(JSON.stringify(json))
    expect(read.pages[0]!.background).toBe('#ffffff')
    expect(read.pages[0]!.elements[0]).toMatchObject({ rotation: 0, opacity: 1, italic: false })
  })

  it('omitDefaults leaves the document as it was', () => {
    const doc = createDocument({ name: 'x', width: 100, height: 100 })
    doc.pages[0]!.elements.push(createText())
    const before = structuredClone(doc)
    omitDefaults(doc)
    expect(doc).toEqual(before)
  })

  it('a filled-in default is never shared between elements', () => {
    const doc = createDocument({ name: 'x', width: 100, height: 100 })
    doc.pages[0]!.elements.push(createImage(), createImage())
    const [a, b] = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements as {
      filters: object
    }[]
    expect(a!.filters).not.toBe(b!.filters)
  })

  it('read(write(doc)) equals doc for every element type', () => {
    const doc = createDocument({ name: 'Every type', width: 800, height: 600 })
    doc.pages[0]!.elements.push(...everyType())
    doc.pages.push({ id: 'p2', background: '#102030', elements: [createShape()] })
    const once = opened(doc)
    const types = new Set(once.pages[0]!.elements.map((el) => el.type))
    for (const type of GLAD_ELEMENT_TYPES)
      if (!['model3d', 'lightfield'].includes(type)) expect(types).toContain(type)
    expect(parseGladOfficeFile(serializeDoc(once))).toEqual(once)
  })
})
