// SPDX-License-Identifier: Apache-2.0
// The layout of document.json (docs/spec/editors/design.md, The .glad file, Git-friendly).
import { describe, expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { formatGladJson } from './glad-json'
import { readGlad, writeGlad } from './glad-package'
import { parseGladOfficeFile, serializeDoc } from './gladoffice-file'
import { createDocument, createShape, createText } from '../utils/factory'
import type { ArtboardDocument, GroupElement } from '../types'
import { layoutOfPage, mastersOf } from '../masters/masters'
import { builtinLayouts } from '../layouts/layouts'
import GLAD_SCHEMA from './glad-schema.json'

function sample(): ArtboardDocument {
  const doc = createDocument({ name: 'Layout', width: 1080, height: 1080 })
  doc.kind = 'design'
  doc.pages[0]!.elements.push(
    createShape({ x: 10, y: 20, width: 30, height: 40, fill: '#112233' }),
    createText({
      text: 'A heading long enough that its element does not fit on one line of the file',
      fontSize: 64,
    }),
  )
  return doc
}

describe('document.json layout', () => {
  it('document.json is laid out one field or element per line, keys in a fixed order', () => {
    const doc = sample()
    const text = serializeDoc(doc)
    const lines = text.split('\n')
    expect(lines[0]).toBe('{')
    expect(lines[1]).toBe('  "format": "glad",')
    expect(lines[2]).toBe('  "schema": 6,')
    expect(lines[3]).toBe(`  "id": ${JSON.stringify(doc.id)},`)
    expect(lines[4]).toBe('  "kind": "design",')
    expect(lines[5]).toBe('  "name": "Layout",')
    expect(text.indexOf('"pages": [')).toBeGreaterThan(text.indexOf('"height": 1080'))
    // the shape is small: one line; the text box a field per line
    const shape = doc.pages[0]!.elements[0]!
    const shapeLine = lines.find((line) => line.includes(`"id": ${JSON.stringify(shape.id)}`))
    expect(shapeLine).toMatch(
      /^ {8}\{"id": "\w+", "type": "shape", "x": 10, "y": 20, "width": 30, "height": 40, .*\},$/,
    )
    expect(lines).toContain('          "fontSize": 64,')
    // the same document in another key order gives the same text
    const shuffled = JSON.parse(JSON.stringify(doc), (_key, value: unknown) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse())
        : value,
    ) as ArtboardDocument
    expect(serializeDoc(shuffled)).toBe(text)
  })

  it('a small object stays on one line and a long one is a field per line', () => {
    expect(formatGladJson({ a: { width: 333, height: 333 }, list: [1, 2] })).toBe(
      '{\n  "a": {"width": 333, "height": 333},\n  "list": [1, 2]\n}\n',
    )
    const long = { note: 'x'.repeat(140), tile: { width: 1, height: 2 } }
    expect(formatGladJson({ a: long })).toBe(
      `{\n  "a": {\n    "note": "${'x'.repeat(140)}",\n    "tile": {"width": 1, "height": 2}\n  }\n}\n`,
    )
    // the lists of pages and elements are an item per line even when short
    expect(formatGladJson({ pages: [{ id: 'p', elements: [] }] })).toBe(
      '{\n  "pages": [\n    {\n      "id": "p",\n      "elements": []\n    }\n  ]\n}\n',
    )
    expect(formatGladJson({ elements: [{ id: 'a' }, { id: 'b' }] })).toBe(
      '{\n  "elements": [\n    {"id": "a"},\n    {"id": "b"}\n  ]\n}\n',
    )
  })

  it('the contents of extensions keep their own key order', () => {
    const text = formatGladJson({
      extensions: { 'com.b': { z: 1, a: 2 }, 'com.a': true },
      b: 1,
      a: 2,
    })
    expect(text).toBe(
      '{\n  "a": 2,\n  "b": 1,\n  "extensions": {"com.b": {"z": 1, "a": 2}, "com.a": true}\n}\n',
    )
  })

  it('writes what JSON.stringify writes: no undefined fields, null for odd numbers', () => {
    const value = { a: undefined, b: [undefined, Number.NaN, -0, 0.1 + 0.2], c: 'é\n"' }
    expect(JSON.parse(formatGladJson(value))).toEqual(JSON.parse(JSON.stringify(value)))
  })

  it('document.json has LF line ends, no trailing whitespace and a final newline', async () => {
    const files = unzipSync(await writeGlad(sample()))
    const text = strFromU8(files['document.json']!)
    expect(text.endsWith('}\n')).toBe(true)
    expect(text).not.toContain('\r')
    expect(text.split('\n').filter((line) => /\s$/.test(line))).toEqual([])
  })

  it('an unchanged document saves to the same bytes after a reopen', async () => {
    const first = await writeGlad(sample())
    const second = await writeGlad(await readGlad(first))
    expect(second).toEqual(first)
  })

  it('document.json carries no createdAt or updatedAt', async () => {
    const doc = { ...sample(), createdAt: 123, updatedAt: 456 }
    const text = strFromU8(unzipSync(await writeGlad(doc))['document.json']!)
    expect(text).not.toContain('createdAt')
    expect(text).not.toContain('updatedAt')
  })

  it('createdAt and updatedAt are no fields of the published schema, and the reader ignores them', () => {
    expect(Object.keys(GLAD_SCHEMA.properties)).not.toContain('createdAt')
    expect(Object.keys(GLAD_SCHEMA.properties)).not.toContain('updatedAt')
    const raw = { ...JSON.parse(serializeDoc(sample())), createdAt: 1, updatedAt: 2 }
    expect(() => parseGladOfficeFile(JSON.stringify(raw))).not.toThrow()
  })

  it('document.json says format glad; another format is refused and a file without one reads', () => {
    const raw = JSON.parse(serializeDoc(sample()))
    expect(raw.format).toBe('glad')
    expect(parseGladOfficeFile(JSON.stringify(raw))).not.toHaveProperty('format')
    expect(() => parseGladOfficeFile(JSON.stringify({ ...raw, format: 'gladdoc' }))).toThrow(
      'format is not "glad"',
    )
    const { format: _format, ...before } = raw
    expect(() => parseGladOfficeFile(JSON.stringify(before))).not.toThrow()
  })

  it("a composed pixel map's assetIds are an app field kept through a save; malformed ones go", async () => {
    // a composed map is one plain group (svg-asset-library.md, 15)
    const map: GroupElement = {
      id: 'map',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      rotation: 0,
      opacity: 1,
      type: 'group',
      children: [createShape({ x: 0, y: 0, width: 10, height: 10 })],
      assetIds: ['animals-fox-pixel', 'tiles-pf-grass-top-pixel'],
    } as GroupElement
    const doc = sample()
    doc.pages[0]!.elements.push(map)
    const back = await readGlad(await writeGlad(doc))
    expect(back.pages[0]!.elements.at(-1)).toMatchObject({ assetIds: map.assetIds })
    const raw = JSON.parse(serializeDoc(doc))
    const last = raw.pages[0].elements.at(-1)
    ;(last.app ?? last).assetIds = [1]
    expect(parseGladOfficeFile(JSON.stringify(raw)).pages[0]!.elements.at(-1)).not.toHaveProperty(
      'assetIds',
    )
  })

  it("a page's decor is an app field kept through a save and a reopen", async () => {
    const doc = sample()
    doc.pages[0]!.decor = { texture: 'paper', ornaments: 'dotted-rule' }
    const back = await readGlad(await writeGlad(doc))
    expect(back.pages[0]!.decor).toEqual({ texture: 'paper', ornaments: 'dotted-rule' })
    const files = unzipSync(await writeGlad(doc))
    const page = Object.entries(files).find(([name]) => name.startsWith('pages/'))![1]
    expect(JSON.parse(strFromU8(page)).app).toMatchObject({ decor: doc.pages[0]!.decor })
  })

  it('a deck with masters writes no layouts and reads them back from its layout pages', () => {
    const doc = sample()
    doc.kind = 'deck'
    doc.masters = mastersOf({ ...doc, layouts: builtinLayouts(doc.width, doc.height) })
    doc.layouts = doc.masters.filter((m) => m.kind === 'layout').map(layoutOfPage)
    const text = serializeDoc(doc)
    expect(JSON.parse(text).layouts).toBeUndefined()
    // as JSON: in-memory marks (symbols) are no part of the file
    const json = (v: unknown) => JSON.parse(JSON.stringify(v))
    expect(json(parseGladOfficeFile(text).layouts)).toEqual(json(doc.layouts))
    // a deck without masters (imported from PowerPoint) keeps its layouts
    const imported = { ...doc, masters: undefined, layouts: builtinLayouts(100, 100) }
    expect(json(parseGladOfficeFile(serializeDoc(imported)).layouts)).toEqual(
      json(imported.layouts),
    )
  })

  it('a minified document.json reads as the laid-out one', () => {
    const text = serializeDoc(sample())
    const minified = JSON.stringify(JSON.parse(text))
    expect(parseGladOfficeFile(minified)).toEqual(parseGladOfficeFile(text))
  })
})
