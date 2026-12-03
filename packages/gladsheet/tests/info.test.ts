// SPDX-License-Identifier: Apache-2.0
// docs/format/gladsheet.md, Info: the common metadata in workbook.json's `info`, lifted out of
// docProps/core.xml and written back, with what Excel cannot hold kept from the previous version.
import { readFileSync } from 'node:fs'
import { strFromU8, strToU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { writeDocInfo } from '@gladoffice/ooxml-repair/doc-info-write'
import {
  checkGladsheet,
  gladsheetToXlsx,
  readGladsheetInfo,
  xlsxToGladsheet,
  type GladsheetFiles,
} from '../src/index'
import { orders, xlsxOf } from './book'

/** the hidden-data fixture: title, creator, keywords and subject in core.xml, a company */
const xlsx = new Uint8Array(
  readFileSync(new URL('../../ooxml-repair/tests/fixtures/hidden-data.xlsx', import.meta.url)),
)
const CORE = 'parts/docProps/core.xml'
const json = (files: GladsheetFiles) => JSON.parse(strFromU8(files.get('workbook.json')!))
const core = (files: GladsheetFiles) => strFromU8(files.get(CORE)!)
const withJson = (files: GladsheetFiles, edit: (j: any) => void): GladsheetFiles => {
  const j = json(files)
  edit(j)
  return new Map([...files, ['workbook.json', strToU8(JSON.stringify(j))]])
}
const coreOfXlsx = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['docProps/core.xml']!)

const FULL = {
  title: 'Order book',
  description: 'Orders of the year',
  keywords: ['north, south', 'orders'],
  authors: [{ name: 'Jane Doe', role: 'editor' }, { name: 'Ann Lee' }],
  license: 'LicenseRef-Internal',
  licenseText: 'For the team only',
  source: 'https://example.org/orders',
  language: ['de-DE', 'en'],
}
/** the fixture's own fields, which writeDocInfo would otherwise remove */
const OWN = { subject: 'Takeover', company: 'Acme Corp' }

describe('the Info of a .gladsheet', () => {
  it('info round-trips every field and the xlsx holds what Excel can', async () => {
    const office = await writeDocInfo(xlsx, 'xlsx', { ...FULL, ...OWN })
    const files = xlsxToGladsheet(office, { info: FULL })
    expect(json(files)).toMatchObject({ minor: 1, info: FULL })
    expect(core(files)).not.toMatch(/dc:title|dc:creator|cp:keywords|dc:description|dc:language/)
    expect(core(files)).toContain('<dc:subject>Takeover</dc:subject>')
    expect(readGladsheetInfo(files)).toEqual({ ...FULL, ...OWN })
    const back = gladsheetToXlsx(files)
    expect(readDocInfo(back)).toEqual({
      title: 'Order book',
      description: 'Orders of the year',
      keywords: ['north', 'south', 'orders'],
      authors: [{ name: 'Jane Doe' }, { name: 'Ann Lee' }],
      language: ['de-DE'],
      ...OWN,
    })
    expect(coreOfXlsx(back)).toContain('<cp:keywords>north, south; orders</cp:keywords>')
    // and encoded again over the file, nothing changes
    expect(xlsxToGladsheet(back, { previous: files })).toEqual(files)
  })

  it("an xlsx's core.xml metadata is lifted into info and written back", () => {
    const files = xlsxToGladsheet(xlsx)
    expect(json(files).info).toEqual({
      title: 'Secret plan',
      keywords: ['merger'],
      authors: [{ name: 'Jane Doe' }],
    })
    expect(core(files)).not.toContain('Secret plan')
    expect(coreOfXlsx(gladsheetToXlsx(files))).toMatch(
      /<cp:coreProperties[^>]*><dc:title>Secret plan<\/dc:title><dc:creator>Jane Doe<\/dc:creator><cp:keywords>merger<\/cp:keywords><dc:subject>Takeover<\/dc:subject>/,
    )
    expect(readDocInfo(gladsheetToXlsx(files))).toEqual(readDocInfo(xlsx))
  })

  it('minor 0 without info, 1 with', () => {
    // the generated order book has no core.xml
    const bare = xlsxToGladsheet(xlsxOf(orders({ rows: 2 })))
    expect(json(bare).minor).toBe(0)
    expect(json(bare).info).toBeUndefined()
    expect(json(xlsxToGladsheet(xlsx)).minor).toBe(1)
  })

  it('an old file without info reads the core.xml values and its next save writes info', () => {
    const files = xlsxToGladsheet(xlsx)
    const old = withJson(
      new Map([...files, [CORE, strToU8(coreOfXlsx(xlsx))]]),
      (j) => ((j.minor = 0), delete j.info),
    )
    expect(checkGladsheet(old).filter((i) => i.severity === 'error')).toEqual([])
    expect(readGladsheetInfo(old)).toEqual(readDocInfo(xlsx))
    expect(readDocInfo(gladsheetToXlsx(old))).toEqual(readDocInfo(xlsx))
    const saved = xlsxToGladsheet(gladsheetToXlsx(old), { previous: old })
    expect(json(saved)).toMatchObject({ minor: 1, info: json(files).info })
    expect(core(saved)).toBe(core(files))
  })

  it('a bad or unknown info field is refused with its path', () => {
    const files = xlsxToGladsheet(xlsx)
    const refused = (edit: (j: any) => void) =>
      checkGladsheet(withJson(files, edit)).find((i) => i.severity === 'error')
    expect(refused((j) => (j.info.colour = 'red'))).toMatchObject({
      code: 'field',
      path: 'workbook.json',
      message: expect.stringContaining('unknown field "info.colour"'),
    })
    expect(refused((j) => (j.info.authors = [{ name: 'A', role: 'a b' }]))?.message).toContain(
      'info.authors[0].role is not valid',
    )
    expect(refused((j) => (j.info.language = 'en'))?.message).toContain('info.language is not valid')
    expect(() => readGladsheetInfo(withJson(files, (j) => (j.info = 'x')))).toThrow(/info/)
    const newer = withJson(files, (j) => ((j.minor = 2), (j.info.colour = 'red')))
    expect(checkGladsheet(newer).filter((i) => i.severity === 'error')).toEqual([])
    expect(readGladsheetInfo(newer).title).toBe('Secret plan')
  })

  it("the previous version's or the given info keeps what Excel cannot hold", async () => {
    const office = await writeDocInfo(xlsx, 'xlsx', { ...FULL, ...OWN })
    const files = xlsxToGladsheet(office, { info: FULL })
    const edited = await writeDocInfo(gladsheetToXlsx(files), 'xlsx', {
      ...FULL,
      ...OWN,
      title: 'Orders 2027',
    })
    expect(json(xlsxToGladsheet(edited, { previous: files })).info).toEqual({
      ...FULL,
      title: 'Orders 2027',
    })
    const given = { ...FULL, license: 'MIT', authors: [{ name: 'Jane Doe' }, { name: 'Ann Lee', role: 'translator' }] }
    expect(json(xlsxToGladsheet(office, { previous: files, info: given })).info).toEqual(given)
    // without either, only what Excel holds; keywords that hold a comma stay in core.xml
    const flat = xlsxToGladsheet(office)
    expect(json(flat).info).toEqual({
      title: 'Order book',
      description: 'Orders of the year',
      authors: [{ name: 'Jane Doe' }, { name: 'Ann Lee' }],
      language: ['de-DE'],
    })
    expect(core(flat)).toContain('<cp:keywords>north, south; orders</cp:keywords>')
  })

  it('a decoded file without core.xml gets one with its relationship and content type', () => {
    const bare = xlsxToGladsheet(xlsxOf(orders({ rows: 2 })))
    const files = withJson(bare, (j) => {
      j.minor = 1
      j.info = { title: 'Hand made', authors: [{ name: 'Ann', role: 'editor' }], license: 'MIT' }
    })
    expect(checkGladsheet(files).filter((i) => i.severity === 'error')).toEqual([])
    const out = gladsheetToXlsx(files)
    expect(readDocInfo(out)).toEqual({ title: 'Hand made', authors: [{ name: 'Ann' }] })
    const entries = unzipSync(out)
    expect(strFromU8(entries['[Content_Types].xml']!)).toContain('/docProps/core.xml')
    expect(strFromU8(entries['_rels/.rels']!)).toContain('Target="docProps/core.xml"')
    // encoded again, the made part holds nothing but what info holds
    const again = xlsxToGladsheet(out, { previous: files })
    expect(json(again).info).toEqual(json(files).info)
  })
})
