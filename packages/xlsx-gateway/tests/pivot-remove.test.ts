// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, deletePivot: the slicers of a PivotTable that goes.
import { expect, it } from 'vitest'
import { removePivots } from '../src/glad/pivot-remove'
import type { SavePackage } from '../src/glad/save-parts'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main'
const SLICER = 'http://schemas.microsoft.com/office/2007/relationships/slicer'
const TIMELINE = 'http://schemas.microsoft.com/office/2011/relationships/timelineCache'

const rels = (...entries: [id: string, type: string, target: string][]) =>
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  entries.map((e) => `<Relationship Id="${e[0]}" Type="${e[1]}" Target="${e[2]}"/>`).join('') +
  '</Relationships>'
const pivot = (name: string) => `<pivotTableDefinition xmlns="${MAIN}" name="${name}" cacheId="7"/>`
const WORKBOOK =
  `<workbook xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheets><sheet name="Data" sheetId="3" r:id="rId1"/></sheets>` +
  '<definedNames><definedName name="Slicer_Region">#N/A</definedName></definedNames>' +
  '<pivotCaches><pivotCache cacheId="7" r:id="rId2"/></pivotCaches>' +
  `<extLst><ext uri="{BBE1A952-AA13-448e-AADC-164F8A28A991}" xmlns:x14="${X14}"><x14:slicerCaches><x14:slicerCache r:id="rId3"/></x14:slicerCaches></ext></extLst></workbook>`

/** Two PivotTables of one cache, and a slicer (or timeline) on those of `filters`. */
function book(filters: string, timeline = false) {
  const cacheRels = rels(['rId1', `${OFFICE}/pivotCacheDefinition`, '../pivotCache/cache1.xml'])
  const files = new Map([
    [
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    ],
    ['_rels/.rels', rels(['rId1', `${OFFICE}/officeDocument`, 'xl/workbook.xml'])],
    ['xl/workbook.xml', WORKBOOK],
    [
      'xl/_rels/workbook.xml.rels',
      rels(
        ['rId1', `${OFFICE}/worksheet`, 'worksheets/sheet1.xml'],
        ['rId2', `${OFFICE}/pivotCacheDefinition`, 'pivotCache/cache1.xml'],
        ['rId3', timeline ? TIMELINE : `${SLICER}Cache`, 'slicerCaches/slicerCache1.xml'],
      ),
    ],
    ['xl/worksheets/sheet1.xml', `<worksheet xmlns="${MAIN}"><sheetData/></worksheet>`],
    [
      'xl/worksheets/_rels/sheet1.xml.rels',
      rels(
        ['rId3', timeline ? `${OFFICE}/drawing` : SLICER, '../slicers/slicer1.xml'],
        ['rId1', `${OFFICE}/pivotTable`, '../pivotTables/pivotTable1.xml'],
        ['rId2', `${OFFICE}/pivotTable`, '../pivotTables/pivotTable2.xml'],
      ),
    ],
    ['xl/pivotTables/pivotTable1.xml', pivot('One &amp; only')],
    ['xl/pivotTables/pivotTable2.xml', pivot('Two')],
    ['xl/pivotTables/_rels/pivotTable1.xml.rels', cacheRels],
    ['xl/pivotTables/_rels/pivotTable2.xml.rels', cacheRels],
    ['xl/pivotCache/cache1.xml', `<pivotCacheDefinition xmlns="${MAIN}"/>`],
  ])
  const root = timeline ? 'timelineCacheDefinition' : 'slicerCacheDefinition'
  const namespace = timeline ? X14.replace('2009/9', '2010/11') : X14
  files.set(
    'xl/slicerCaches/slicerCache1.xml',
    `<${root} xmlns="${namespace}" name="Slicer_Region" sourceName="Region"><pivotTables>${filters}</pivotTables>` +
      `<data><tabular pivotCacheId="7"><items count="1"><i x="0" s="1"/></items></tabular></data></${root}>`,
  )
  if (!timeline)
    files.set(
      'xl/slicers/slicer1.xml',
      `<slicers xmlns="${X14}"><slicer name="Region" cache="Slicer_Region" caption="Region" rowHeight="1"/></slicers>`,
    )
  const pkg = {
    paths: async () => [...files.keys()],
    has: async (path: string) => files.has(path),
    readText: async (path: string) => files.get(path)!,
    write: (path: string, text: string) => void files.set(path, text),
    add: (path: string, text: string) => void files.set(path, text),
    remove: (path: string) => void files.delete(path),
  } as unknown as SavePackage
  const remove = async (...names: string[]) => {
    const removals = names.map((name) => ({ sheetName: 'Data', name }))
    await removePivots(pkg, removals, new Set())
    return files.get('xl/workbook.xml')!
  }
  return { files, remove }
}

const ONE = '<pivotTable tabId="3" name="One &amp; only"/>'
const TWO = '<pivotTable tabId="3" name="Two"/>'

it('a slicer of only the deleted PivotTable goes with it', async () => {
  const { files, remove } = book(ONE)
  const workbook = await remove('One & only')
  expect([...files.keys()].filter((path) => /slicer/i.test(path))).toEqual([])
  expect(files.get('xl/_rels/workbook.xml.rels')).not.toMatch(/slicer/i)
  expect(workbook).not.toMatch(/slicer/i)
  expect(workbook).toContain('<pivotCache cacheId="7"')
  const sheet = files.get('xl/worksheets/_rels/sheet1.xml.rels')
  expect(sheet).toMatch(/^<Relationships [^>]*><Relationship [^>]*pivotTable2\.xml"\/><\/Relation/)
})

it('a slicer of two PivotTables stays with the other, and goes with the last', async () => {
  const shared = book(ONE + TWO)
  await shared.remove('One & only')
  expect(shared.files.get('xl/slicerCaches/slicerCache1.xml')).toContain(
    `<pivotTables>${TWO}</pivotTables>`,
  )
  const both = book(ONE + TWO)
  const workbook = await both.remove('One & only', 'Two')
  expect([...both.files.keys()].filter((path) => /slicer/i.test(path))).toEqual([])
  expect(workbook).not.toMatch(/slicer|pivotCache/i)
})

it('a slicer of another sheet’s PivotTable of the same name is left alone', async () => {
  const { files, remove } = book(ONE.replace('"3"', '"4"'))
  await remove('One & only')
  expect(files.has('xl/slicers/slicer1.xml')).toBe(true)
})

it('a PivotTable with a timeline is not deleted', async () => {
  await expect(book(ONE, true).remove('One & only')).rejects.toThrow(/has a timeline/)
})
