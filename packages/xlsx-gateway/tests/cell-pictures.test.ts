// SPDX-License-Identifier: Apache-2.0
// The bytes and the text of a picture no cell shows any more leave the file, and the lists Excel
// reads by place keep every entry (docs/spec/editors/spreadsheet.md, Copies of cells).
import { beforeAll, describe, expect, it } from 'vitest'
import {
  cell,
  changed,
  clear,
  DRAWING,
  MARKED,
  partsOf,
  saved,
  withText,
  words,
  type Save,
} from './deleted-content-kit'

const SHEET = 'xl/worksheets/sheet1.xml'
const VALUES = 'xl/richData/rdrichvalue.xml'
const RELS = 'xl/richData/_rels/richValueRel.xml.rels'
const base64 = (text: string) => Buffer.from(text).toString('base64')
const picture = (sheetName: string, row: number, word: string) => ({
  sheetName,
  row,
  column: 0,
  mediaType: 'image/png' as const,
  base64: base64(word),
})
const removal = (index: number): Save => ({
  ops: [{ sheetName: 'Main', ops: [{ kind: 'remove-rows', index, count: 1 }] }],
})
const items = (xml: string, tag: string) =>
  xml.match(new RegExp(`<${tag}[ >/][\\s\\S]*?(?:</${tag}>|/>)`, 'g'))?.length

/** Pictures in A30 and A31 of Main and A30 of the sheet that gets deleted, each with a text. */
let bytes: Buffer
beforeAll(async () => {
  const pictures = [
    picture('Main', 29, 'TKfirstKT'),
    picture('Main', 30, 'TKsecondKT'),
    picture('TKsheetnameKT', 29, 'TKthirdKT'),
  ]
  bytes = await changed(await saved(MARKED, { pictures }), (parts) => {
    const structure = 'xl/richData/rdrichvaluestructure.xml'
    parts.set(structure, parts.get(structure)!.replace('</s>', '<k n="Text" t="s"/></s>'))
    let at = 0
    const values = parts.get(VALUES)!.replace(/<\/rv>/g, () => `<v>TKalt${'abc'[at++]}KT</v></rv>`)
    parts.set(VALUES, values)
  })
})

describe('pictures in cells', () => {
  it.each<[string, Save, string[]]>([
    ['clearing the cell', { edits: [clear(29)] }, ['TKfirstKT', 'TKaltaKT']],
    ['a value over it', { edits: [cell('Main', 29, 0, 'new')] }, ['TKfirstKT', 'TKaltaKT']],
    ['deleting its row', removal(29), ['TKfirstKT', 'TKaltaKT']],
    [
      'deleting its sheet',
      {
        sheets: {
          renames: [],
          additions: [],
          removals: ['TKsheetnameKT'],
          order: ['Main', 'Side'],
        },
      },
      ['TKthirdKT', 'TKaltcKT'],
    ],
  ])('%s takes its bytes and its text, and no other picture’s', async (_name, save, gone) => {
    const after = await saved(bytes, save)
    const left = await words(after)
    for (const word of ['first', 'second', 'third'].map((name) => `TK${name}KT`))
      expect(left.has(word), word).toBe(!gone.includes(word))
    for (const word of ['a', 'b', 'c'].map((name) => `TKalt${name}KT`))
      expect(left.has(word), word).toBe(!gone.includes(word))
    const [old, parts] = [await partsOf(bytes), await partsOf(after)]
    for (const part of ['xl/metadata.xml', 'xl/richData/richValueRel.xml'])
      expect(parts.get(part)).toBe(old.get(part))
    expect(items(parts.get(VALUES)!, 'rv')).toBe(3)
    expect(items(parts.get(RELS)!, 'Relationship')).toBe(3)
    for (const [, target] of parts.get(RELS)!.matchAll(/Target="\.\.\/([^"]*)"/g))
      expect(parts.has(`xl/${target}`), target).toBe(true)
    expect(parts.get('[Content_Types].xml')).toContain('Extension="png"')
  })

  it('a formula over it takes its bytes, and is written', async () => {
    for (const value of ['#VALUE!', null]) {
      const edit = { ...cell('Main', 29, 0, value), cell: { value, formula: '1+"a"' } }
      const after = await saved(bytes, { edits: [edit] })
      expect(await words(after)).not.toContain('TKfirstKT')
      expect((await partsOf(after)).get(SHEET)).toMatch(/<c r="A30"[^>]*><f>1\+/)
    }
  })

  it('a cell that names its picture before its address counts', async () => {
    const turned = await withText(
      bytes,
      SHEET,
      /<c r="A30"([^>]*?) vm="1"/,
      '<c vm="1" r="A30" t="e"',
    )
    expect(await words(await saved(turned, { edits: [clear(1)] }))).toContain('TKfirstKT')
    expect(await words(await saved(turned, { edits: [clear(29)] }))).not.toContain('TKfirstKT')
  })

  it('a save that leaves the cell keeps the picture and rewrites none of its parts', async () => {
    const [old, parts] = [
      await partsOf(bytes),
      await partsOf(await saved(bytes, { edits: [clear(1)] })),
    ]
    for (const part of [VALUES, RELS, 'xl/metadata.xml'])
      expect(parts.get(part)).toBe(old.get(part))
    expect([...parts.values()].join()).toContain('TKfirstKT')
  })

  it('a picture another cell, sheet or drawing shows stays', async () => {
    const vm = async (part: string, from: string, to: string) =>
      words(await saved(await withText(bytes, part, from, to), { edits: [clear(29)] }))
    const copied = '<c r="A40" t="e" vm="1"><v>#VALUE!</v></c>'
    const onSheet = await vm(SHEET, '</sheetData>', `<row r="40">${copied}</row></sheetData>`)
    expect(onSheet).toContain('TKfirstKT')
    expect(onSheet).toContain('TKaltaKT')
    const other = SHEET.replace('1.xml', '2.xml')
    const elsewhere = await vm(other, '</sheetData>', `<row r="40">${copied}</row></sheetData>`)
    expect(elsewhere).toContain('TKfirstKT')
    // a second record of the same picture
    const twice = await changed(bytes, (parts) => {
      const xml = parts.get(VALUES)!
      parts.set(VALUES, xml.replace(/<v>1<\/v>/, '<v>0</v>'))
    })
    expect(await words(await saved(twice, { edits: [clear(29)] }))).toContain('TKfirstKT')
    const media = /Target="\.\.\/(media\/[^"]*)"/.exec((await partsOf(bytes)).get(RELS)!)![1]!
    const drawn = await vm('xl/drawings/_rels/drawing1.xml.rels', 'media/image1.png', media)
    expect(drawn).toContain('TKfirstKT')
    expect((await partsOf(bytes)).has(DRAWING)).toBe(true)
  })

  it('values that name each other (linked data types) stay as they are', async () => {
    const structure = 'xl/richData/rdrichvaluestructure.xml'
    const linked = await withText(
      bytes,
      structure,
      '</rvStructures>',
      '<s t="_entity"><k n="Image" t="r"/></s></rvStructures>',
    )
    const after = await partsOf(await saved(linked, { edits: [clear(29)] }))
    expect(after.get(VALUES)).toBe((await partsOf(linked)).get(VALUES))
    expect(await words(await saved(linked, { edits: [clear(29)] }))).toContain('TKfirstKT')
  })

  it('a picture of WPS goes with the last cell that names it', async () => {
    const image = (id: string, rel: string, alt: string) =>
      `<etc:cellImage><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="ID_${id}" descr="${alt}"/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="${rel}"/></xdr:blipFill></xdr:pic></etc:cellImage>`
    const formula = (ref: string, id: string) =>
      `<c r="${ref}" t="str"><f>_xlfn.DISPIMG("ID_${id}",1)</f><v>=DISPIMG("ID_${id}",1)</v></c>`
    const wps = await changed(MARKED, (parts) => {
      const add = (part: string, before: string, text: string) =>
        parts.set(
          part,
          parts.get(part)!.replace(before, () => text + before),
        )
      add(
        SHEET,
        '</sheetData>',
        `<row r="30">${formula('A30', 'A')}</row><row r="31">${formula('A31', 'B')}</row>`,
      )
      add(
        'xl/_rels/workbook.xml.rels',
        '</Relationships>',
        '<Relationship Id="rId70" Type="http://www.wps.cn/officeDocument/2020/cellImage" Target="cellimages.xml"/>',
      )
      parts.set(
        'xl/cellimages.xml',
        `<etc:cellImages xmlns:etc="e" xmlns:xdr="x" xmlns:a="a" xmlns:r="r">${image('A', 'rId1', 'TKaltaKT')}${image('B', 'rId2', 'TKaltbKT')}</etc:cellImages>`,
      )
      const rel = (id: number, part: string) =>
        `<Relationship Id="rId${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${part}.png"/>`
      parts.set(
        'xl/_rels/cellimages.xml.rels',
        `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rel(1, 'wps1')}${rel(2, 'wps2')}</Relationships>`,
      )
      parts.set('xl/media/wps1.png', 'TKfirstKT')
      parts.set('xl/media/wps2.png', 'TKsecondKT')
    })
    const left = await words(await saved(wps, { edits: [clear(29)] }))
    expect(['TKfirstKT', 'TKaltaKT'].filter((word) => left.has(word))).toEqual([])
    expect(left).toContain('TKsecondKT')
    expect(left).toContain('TKaltbKT')
  })
})
