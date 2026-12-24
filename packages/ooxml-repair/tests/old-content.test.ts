// SPDX-License-Identifier: Apache-2.0
// What a package still tells of its content as last saved goes with a changed save
// (docs/spec/office-hidden-data.md, Every changed save).
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { inspectHiddenData, itemText, removeHiddenData } from '../src/hidden-data/index'
import { writeDocInfo } from '../src/doc-info-write'
import { dropOldContentFrom } from '../src/old-content'
import type { Kind } from '../src/package'
import { withOldContent } from './old-content-fixture'
import { hiddenDocx, hiddenPptx, hiddenXlsx } from './hidden-fixtures'

const FILES: [Kind, () => Uint8Array][] = [
  ['docx', hiddenDocx],
  ['xlsx', hiddenXlsx],
  ['pptx', hiddenPptx],
]
const PATH = 'C:\\Users\\jane.doe\\Clients\\Smith v Jones\\'
const STRICT = 'http://purl.oclc.org/ooxml/officeDocument/relationships/'
/** the parts that hold `needle` */
const holding = (parts: Iterable<[string, Uint8Array]>, needle: string) =>
  [...parts].filter(([, b]) => strFromU8(b, true).includes(needle)).map(([name]) => name)
const entries = (bytes: Uint8Array) => Object.entries(unzipSync(bytes))

describe('old content', () => {
  it.each(FILES)('the thumbnail, the title lists and the links go (%s)', async (kind, make) => {
    const parts = new Map(entries(withOldContent(make())))
    const kept = new Map(parts)
    await dropOldContentFrom(parts, kind)
    for (const old of ['OLD-THUMBNAIL', 'thumbnail', 'TitlesOfParts', 'HeadingPairs', 'OLD-LINK'])
      expect(holding(parts, old), old).toEqual([])
    expect(strFromU8(parts.get('docProps/app.xml')!)).toContain('<Company>Acme Corp</Company>')
    const changed = [...kept.keys()].filter((name) => parts.get(name) !== kept.get(name))
    expect(changed.sort()).toEqual(
      [
        '_rels/.rels',
        'docProps/app.xml',
        'docProps/thumbnail.jpeg',
        ...(kind === 'xlsx' ? ['xl/workbook.xml'] : []),
      ].sort(),
    )
  })

  it("a workbook's folder path goes with its empty wrapper, other alternate content stays", async () => {
    const parts = new Map(entries(withOldContent(hiddenXlsx())))
    const other =
      '<mc:AlternateContent><mc:Choice Requires="x15"><x15:other/></mc:Choice></mc:AlternateContent>'
    const book = strFromU8(parts.get('xl/workbook.xml')!)
    parts.set('xl/workbook.xml', strToU8(book.replace('</workbook>', `${other}</workbook>`)))
    await dropOldContentFrom(parts, 'xlsx')
    const out = strFromU8(parts.get('xl/workbook.xml')!)
    expect(out).not.toContain('absPath')
    expect(out.match(/<mc:AlternateContent/g)).toHaveLength(1)
    expect(out).toContain(other)
  })

  it.each(FILES)('a strict package loses them too (%s)', async (kind, make) => {
    const parts = new Map(entries(withOldContent(make())))
    const rels = strFromU8(parts.get('_rels/.rels')!)
    const strict = rels
      .replaceAll('http://schemas.openxmlformats.org/officeDocument/2006/relationships/', STRICT)
      .replace('extended-properties', 'extendedProperties')
    parts.set('_rels/.rels', strToU8(strict))
    const source = zipSync(Object.fromEntries(parts))
    await dropOldContentFrom(parts, kind)
    expect(holding(parts, 'OLD-')).toEqual([])
    const properties = (await inspectHiddenData(source, kind)).find(
      (f) => f.category === 'properties',
    )
    expect(properties?.items.map(itemText)).toContain('company: Acme Corp')
    const out = await removeHiddenData(source, kind, ['properties'])
    expect(holding(entries(out), 'OLD-')).toEqual([])
  })

  it('a package without any of it keeps every part', async () => {
    const parts = new Map(entries(withOldContent(hiddenPptx())))
    await dropOldContentFrom(parts, 'pptx')
    const kept = new Map(parts)
    await dropOldContentFrom(parts, 'pptx')
    for (const [name, bytes] of kept) expect(parts.get(name), name).toBe(bytes)
  })

  it.each(FILES)(
    'any removal and an Info change drop the title lists too (%s)',
    async (kind, make) => {
      const source = withOldContent(make())
      for (const out of [
        await removeHiddenData(source, kind, ['picture-metadata']),
        await writeDocInfo(source, kind, { title: 'Open plan' }),
      ])
        for (const old of ['OLD-THUMBNAIL', 'TitlesOfParts', 'OLD-LINK'])
          expect(holding(entries(out), old), old).toEqual([])
    },
  )
})

describe("Excel's folder path", () => {
  it('is personal information that inspect names and clean removes', async () => {
    const source = withOldContent(hiddenXlsx())
    const found = (await inspectHiddenData(source, 'xlsx')).find(
      (f) => f.category === 'personal-info',
    )
    expect(found?.count).toBe(1)
    expect(found?.items.map(itemText)).toEqual([PATH])
    const out = await removeHiddenData(source, 'xlsx', ['personal-info'])
    expect(holding(entries(out), 'jane.doe')).toEqual([])
    expect((await inspectHiddenData(out, 'xlsx')).map((f) => f.category)).not.toContain(
      'personal-info',
    )
  })

  it('goes when only the Info changes, as on every changed save', async () => {
    const out = await writeDocInfo(withOldContent(hiddenXlsx()), 'xlsx', { title: 'Open plan' })
    expect(holding(entries(out), 'jane.doe')).toEqual([])
  })

  it('stays when another category is removed', async () => {
    const out = await removeHiddenData(withOldContent(hiddenXlsx()), 'xlsx', ['comments'])
    expect(holding(entries(out), 'jane.doe')).toEqual(['xl/workbook.xml'])
  })
})
