// SPDX-License-Identifier: Apache-2.0
// docs/spec/sheets-agent.md, deletePivot: the slicers and charts of a PivotTable that goes.
import { expect, it } from 'vitest'
import { planCellEditsToXlsx, type EntrySource } from '../src/gateway/xlsx-gateway'
import { hasTimeline } from '../src/glad/pivot-remove'

const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const CHARTS = 'http://schemas.openxmlformats.org/drawingml/2006/chart'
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
const DRAWING =
  '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing">' +
  '<xdr:twoCellAnchor><sle:slicer xmlns:sle="http://schemas.microsoft.com/office/drawing/2010/slicer" name="R&amp;D"/></xdr:twoCellAnchor>' +
  `<xdr:twoCellAnchor><c:chart xmlns:c="${CHARTS}" xmlns:r="${OFFICE}" r:id="rId1"/></xdr:twoCellAnchor></xdr:wsDr>`
const cached = (ref: string, kind: string, points: string) =>
  `<c:${kind}Ref><c:f>${ref}</c:f><c:${kind}Cache>${points}</c:${kind}Cache></c:${kind}Ref>`
const point = (text: string) => `<c:ptCount val="1"/><c:pt idx="0"><c:v>${text}</c:v></c:pt>`
const at = (index: number, text: string) => `<c:pt idx="${index}"><c:v>${text}</c:v></c:pt>`
// the outer level names a group at its first point only
const LEVELS =
  `<c:ptCount val="3"/><c:lvl>${at(0, 'Ann')}${at(1, 'Bob')}${at(2, 'Ann')}</c:lvl>` +
  `<c:lvl>${at(0, 'East')}${at(2, 'R&amp;D')}</c:lvl>`
const CHART =
  `<c:chartSpace xmlns:c="${CHARTS}"><c:pivotSource><c:name>[]Data!One &amp; only</c:name><c:fmtId val="0"/></c:pivotSource>` +
  '<c:chart><c:plotArea><c:barChart><c:ser><c:idx val="0"/><c:order val="0"/>' +
  `<c:tx>${cached('Data!$B$1', 'str', point('Sales'))}</c:tx>` +
  `<c:cat>${cached('Data!$A$2:$B$2', 'multiLvlStr', LEVELS)}</c:cat>` +
  `<c:val>${cached('Data!$C$2', 'num', `<c:formatCode>0.0</c:formatCode>${point('5')}`)}</c:val>` +
  '</c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>'
const CHART_PATH = 'xl/charts/chart1.xml'
const DRAWING_PATH = 'xl/drawings/drawing1.xml'

/** Two PivotTables of one cache, a slicer (or timeline) on those of `filters`, and a PivotChart. */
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
    [
      'xl/worksheets/sheet1.xml',
      `<worksheet xmlns="${MAIN}" xmlns:r="${OFFICE}"><sheetData/><drawing r:id="rId4"/></worksheet>`,
    ],
    [
      'xl/worksheets/_rels/sheet1.xml.rels',
      rels(
        ['rId3', timeline ? `${OFFICE}/image` : SLICER, '../slicers/slicer1.xml'],
        ['rId4', `${OFFICE}/drawing`, '../drawings/drawing1.xml'],
        ['rId1', `${OFFICE}/pivotTable`, '../pivotTables/pivotTable1.xml'],
        ['rId2', `${OFFICE}/pivotTable`, '../pivotTables/pivotTable2.xml'],
      ),
    ],
    [DRAWING_PATH, DRAWING],
    [
      'xl/drawings/_rels/drawing1.xml.rels',
      rels(['rId1', `${OFFICE}/chart`, '../charts/chart1.xml']),
    ],
    [CHART_PATH, CHART],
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
      `<slicers xmlns="${X14}"><slicer name="R&amp;D" cache="Slicer_Region" caption="Region" rowHeight="1"/></slicers>`,
    )
  const source: EntrySource = {
    paths: async () => [...files.keys()],
    has: async (path) => files.has(path),
    readText: async (path) => files.get(path)!,
  }
  const remove = async (...numbers: number[]) => {
    const parts = numbers.map((number) => `xl/pivotTables/pivotTable${number}.xml`)
    // the last of its parameters
    const args = [source, [], ...Array.from({ length: 31 }), parts]
    const plan = await planCellEditsToXlsx(...(args as Parameters<typeof planCellEditsToXlsx>))
    for (const path of plan.removedEntries) files.delete(path)
    for (const [path, text] of [...plan.replaced, ...plan.added]) files.set(path, text)
    return files.get('xl/workbook.xml')!
  }
  return { files, source, remove }
}

const ONE = '<pivotTable tabId="3" name="One &amp; only"/>'
const TWO = '<pivotTable tabId="3" name="Two"/>'

it('a slicer of only the deleted PivotTable goes with it, and its frame in the drawing', async () => {
  const { files, remove } = book(ONE)
  const workbook = await remove(1)
  expect([...files.keys()].filter((path) => /slicer/i.test(path))).toEqual([])
  expect(files.get('xl/_rels/workbook.xml.rels')).not.toMatch(/slicer/i)
  expect(workbook).not.toMatch(/slicer/i)
  expect(workbook).toContain('<pivotCache cacheId="7"')
  const sheet = files.get('xl/worksheets/_rels/sheet1.xml.rels')
  expect(sheet).not.toMatch(/slicer|pivotTable1/)
  expect(sheet).toContain('pivotTable2.xml')
  expect(files.get(DRAWING_PATH)).not.toContain('slicer')
  expect(files.get(DRAWING_PATH)).toContain('<c:chart')
})

it('a slicer of two PivotTables stays with the other, and goes with the last', async () => {
  const shared = book(ONE + TWO)
  await shared.remove(1)
  expect(shared.files.get('xl/slicerCaches/slicerCache1.xml')).toContain(
    `<pivotTables>${TWO}</pivotTables>`,
  )
  const both = book(ONE + TWO)
  const workbook = await both.remove(1, 2)
  expect([...both.files.keys()].filter((path) => /slicer|pivot/i.test(path))).toEqual([])
  expect(workbook).not.toMatch(/slicer|pivotCache/i)
})

it('a slicer of another sheet’s PivotTable of the same name is left alone', async () => {
  const { files, remove } = book(ONE.replace('"3"', '"4"'))
  await remove(1)
  expect(files.has('xl/slicers/slicer1.xml')).toBe(true)
})

it('a PivotTable with a timeline is not deleted, also where the timeline filters another', async () => {
  const { source, remove } = book(ONE + TWO, true)
  expect(await hasTimeline(source, 'xl/pivotTables/pivotTable1.xml')).toBe(true)
  await expect(remove(1)).rejects.toThrow(/has a timeline/)
  const other = book(TWO, true)
  expect(await hasTimeline(other.source, 'xl/pivotTables/pivotTable1.xml')).toBe(false)
  await other.remove(1)
  expect(other.files.has('xl/pivotTables/pivotTable1.xml')).toBe(false)
})

it('the series of its chart keep their last values and every level of their labels', async () => {
  const { files, remove } = book(ONE)
  await remove(2)
  expect(files.get(CHART_PATH)).toBe(CHART)
  await remove(1)
  expect(files.get(CHART_PATH)).toBe(
    `<c:chartSpace xmlns:c="${CHARTS}"><c:chart><c:plotArea><c:barChart><c:ser><c:idx val="0"/><c:order val="0"/>` +
      '<c:tx><c:v>Sales</c:v></c:tx>' +
      `<c:cat><c:strLit><c:ptCount val="3"/>${at(0, 'East - Ann')}${at(1, 'East - Bob')}${at(2, 'R&amp;D - Ann')}</c:strLit></c:cat>` +
      `<c:val><c:numLit><c:formatCode>0.0</c:formatCode>${point('5')}</c:numLit></c:val>` +
      '</c:ser></c:barChart></c:plotArea></c:chart></c:chartSpace>',
  )
})
