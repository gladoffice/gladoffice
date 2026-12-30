// SPDX-License-Identifier: Apache-2.0
// What a save made unreachable leaves the file, and nothing else does (docs/spec/editors/
// spreadsheet.md, Deleted content). `fixtures/deleted-content.xlsx` has a `TK…KT` word in each
// thing a person can delete, in the shape Excel 365 writes.
import { changedRows } from '../src/glad/cell-copies'
import { describe, expect, it } from 'vitest'
import {
  cell,
  changed,
  clear,
  DRAWING,
  MARKED,
  partsOf,
  PIVOT,
  planOf,
  random,
  saved,
  withText,
  words,
  type Save,
} from './deleted-content-kit'

const strings = async (bytes: Buffer) =>
  (await partsOf(bytes)).get('xl/sharedStrings.xml')!.match(/<si>[\s\S]*?<\/si>/g)!

describe('shared strings', () => {
  it('a cleared or replaced cell leaves an empty item, and every other index stays', async () => {
    const before = await strings(MARKED)
    const after = await strings(
      await saved(MARKED, { edits: [clear(1), cell('Main', 2, 0, 'new')] }),
    )
    expect(after).toHaveLength(before.length)
    expect(after.flatMap((item, at) => (item === before[at] ? [] : [at]))).toEqual([2, 3])
    expect(after[2]).toBe('<si><t/></si>')
  })

  it('rich text and its reading aid go with their cell', async () => {
    const left = await words(await saved(MARKED, { edits: [clear(4)] }))
    expect(left).not.toContain('TKcellrichKT')
    expect(left).not.toContain('TKphoneticKT')
  })

  it('a string another cell or sheet names stays', async () => {
    const shared = await withText(
      MARKED,
      'xl/worksheets/sheet2.xml',
      '<row r="3">',
      '<row r="3"><c r="D3" t="s"><f>Main!A2</f><v>2</v></c>',
    )
    const plan = await planOf(shared, { edits: [clear(1)] })
    expect(plan.replaced.has('xl/sharedStrings.xml')).toBe(false)
  })

  it('a string no cell named before the save stays, and an edit that frees none rewrites none', async () => {
    const unused = await withText(
      MARKED,
      'xl/sharedStrings.xml',
      '</sst>',
      '<si><t>TKunusedKT</t></si></sst>',
    )
    expect(await words(await saved(unused, { edits: [clear(1)] }))).toContain('TKunusedKT')
    const plan = await planOf(unused, { edits: [cell('Main', 20, 0, 'new')] })
    expect(plan.replaced.has('xl/sharedStrings.xml')).toBe(false)
  })

  it('a sheet whose cells hold comments keeps every string', async () => {
    const odd = await withText(
      MARKED,
      'xl/worksheets/sheet2.xml',
      '<row r="3">',
      '<row r="3"><c r="D3" t="s"><!-- x --><v>2</v></c>',
    )
    const plan = await planOf(odd, { edits: [clear(1)] })
    expect(plan.replaced.has('xl/sharedStrings.xml')).toBe(false)
  })
})

describe('a large sheet', () => {
  const row = (r: number, text = r) => `<row r="${r}"><c r="A${r}" t="s"><v>${text}</v></c></row>`
  const sheet = (rows: readonly string[], tail = '') =>
    `<worksheet><dimension ref="A1"/><sheetData>${rows.join('')}</sheetData>${tail}</worksheet>`
  const rows = Array.from({ length: 9000 }, (_, n) => row(n + 1))

  it('is searched only between its first and last changed row', () => {
    const none = changedRows(sheet(rows), sheet(rows, '<pageMargins/>'))
    expect(none[0]).toBe(none[1])
    expect(none[0]!.length).toBeLessThan(200)
    for (const at of [0, 1, 4321, 8998, 8999]) {
      const edited = rows.map((one, n) => (n === at ? row(at + 1, 99_999) : one))
      const [was, now] = changedRows(sheet(rows), sheet(edited))
      expect(was).toContain(rows[at]!.replace('</row>', ''))
      expect(now).toContain('<v>99999</v>')
      expect(was!.length).toBeLessThan(300)
    }
  })

  it.each([1, 2, 3, 4, 5, 6])('no change is outside the rows searched (seed %i)', (seed) => {
    const next = random(seed)
    const pick = (n: number) => Math.floor(next() * n)
    const now = [...rows]
    for (let n = pick(4); n >= 0; n -= 1) now.splice(pick(now.length), pick(3), row(50_000 + n))
    const cells = (xml: string) => xml.match(/<c [\s\S]*?<\/c>/g) ?? []
    const [was, is] = changedRows(sheet(rows), sheet(now)).map((xml) => new Set(cells(xml)))
    const [old, fresh] = [rows, now].map((list) => new Set(list.flatMap(cells)))
    for (const one of old!) if (!fresh!.has(one)) expect(was).toContain(one)
    for (const one of fresh!) if (!old!.has(one)) expect(is).toContain(one)
    expect([...was!].filter((one) => !old!.has(one))).toEqual([])
  })
})

describe('parts and relationships', () => {
  it('a part nothing named before the save stays, as do relationships no element names', async () => {
    const loose = await changed(MARKED, (parts) => parts.set('xl/media/loose.png', 'TKlooseKT'))
    const remove = { drawingPath: DRAWING, drawingIndex: 4, remove: true as const }
    const after = await partsOf(await saved(loose, { visuals: [remove] }))
    expect([...after.keys()]).toContain('xl/media/loose.png')
    expect([...after.keys()]).not.toContain('xl/media/image11.png')
    const rels = after.get('xl/worksheets/_rels/sheet1.xml.rels')
    expect(rels).toBe((await partsOf(loose)).get('xl/worksheets/_rels/sheet1.xml.rels'))
  })

  it('a picture two shapes show stays until the last of them goes', async () => {
    const twice = await withText(
      MARKED,
      'xl/drawings/_rels/drawing1.xml.rels',
      'media/image1.png',
      'media/image11.png',
    )
    const remove = (drawingIndex: number) => ({
      drawingPath: DRAWING,
      drawingIndex,
      remove: true as const,
    })
    const one = await saved(twice, { visuals: [remove(4)] })
    expect(await words(one)).toContain('TKfillpicKT')
    expect(await words(await saved(one, { visuals: [remove(0)] }))).not.toContain('TKfillpicKT')
  })

  it('a save that changed nothing plans nothing', async () => {
    const { replaced, removedEntries } = await planOf(MARKED, {})
    expect([replaced.size, removedEntries.length]).toEqual([0, 0])
  })

  it('a page setup that keeps the header keeps its picture', async () => {
    const pages = [{ sheetName: 'Main', orientation: 'landscape' as const }]
    expect(await words(await saved(MARKED, { pages }))).toEqual(await words(MARKED))
  })
})

describe('pivot tables', () => {
  it('a refreshed pivot table drops its old records', async () => {
    const cache = 'xl/pivotCache/pivotCacheDefinition1.xml'
    const parts = await partsOf(await saved(PIVOT, { refreshed: [cache] }))
    const records = parts.get('xl/pivotCache/pivotCacheRecords1.xml')!
    expect(records).toMatch(/<pivotCacheRecords\b[^>]*\/>$/)
    expect(records.match(/\scount="[^"]*"/g)).toEqual([' count="0"'])
    expect(parts.get(cache)).toMatch(/recordCount="0"/)
  })
})

/** Every deletion of the test, by the words it takes away; none moves another's cells. */
const DELETIONS: Record<string, (bytes: Buffer) => Save | Promise<Save>> = {
  TKcelloverKT: () => ({ edits: [clear(2)] }),
  TKcellreplKT: () => ({ edits: [clear(3)] }),
  'TKcellrichKT TKphoneticKT': () => ({ edits: [clear(4)] }),
  TKcellcolKT: () => ({ edits: [clear(4, 4)] }),
  TKinlineKT: () => ({ edits: [clear(6)] }),
  TKseriesnameKT: () => ({ edits: [clear(0, 2)] }),
  'TKcellhiddenKT TKcellrowKT': () => ({
    ops: [{ sheetName: 'Main', ops: [{ kind: 'remove-rows', index: 8, count: 2 }] }],
  }),
  'TKheaderpicKT TKheadertitleKT': () => ({ pages: [{ sheetName: 'Main', header: null }] }),
  'TKnoteKT TKnotepicKT TKthreadKT TKreplyKT TKthreadkeepKT': () => ({
    notes: [{ sheetName: 'Main', notes: [] }],
  }),
  'TKpictureKT TKpicaltKT': (bytes) => removal(bytes, 'Picture 2'),
  TKfillpicKT: (bytes) => removal(bytes, 'Filled'),
  'TKlinkedpicKT TKpiclinkKT': (bytes) => removal(bytes, 'Picture 14'),
  'TKgrouponeKT TKgrouptwoKT': (bytes) => removal(bytes, 'Group 20'),
  'TKgroupchartKT TKgroupchartpicKT': (bytes) => removal(bytes, 'Group 30'),
  TKshapetextKT: (bytes) => removal(bytes, 'Shape 5'),
  'TKsheetcellKT TKsheetnameKT TKsheetlinkKT TKprinterKT TKsheetpictureKT TKsheetthreadKT': () => ({
    sheets: { renames: [], additions: [], removals: ['TKsheetnameKT'], order: ['Main', 'Side'] },
  }),
}

async function removal(bytes: Buffer, name: string): Promise<Save> {
  const xml = (await partsOf(bytes)).get(DRAWING)!
  const anchors = xml.match(/<xdr:twoCellAnchor>[\s\S]*?<\/xdr:twoCellAnchor>/g)!
  const drawingIndex = anchors.findIndex((anchor) => anchor.includes(`name="${name}"`))
  return { visuals: [{ drawingPath: DRAWING, drawingIndex, remove: true }] }
}

/** The targets of the package's relationships that no part answers to. */
async function dangling(bytes: Buffer): Promise<string[]> {
  const parts = await partsOf(bytes)
  const missing: string[] = []
  for (const [path, xml] of parts) {
    if (!path.endsWith('.rels')) continue
    const folder = path.replace(/_rels\/[^/]*$/, '')
    for (const [rel, target] of xml.matchAll(/<Relationship\b[^>]*\bTarget="([^"]*)"[^>]*>/g)) {
      if (rel.includes('TargetMode="External"')) continue
      const part = new URL(target!, `file:///${folder}`).pathname.slice(1)
      if (!parts.has(part)) missing.push(`${path}: ${target}`)
    }
  }
  return missing
}

describe('deletions in any order', () => {
  it.each([1, 2, 3, 4, 5, 6])(
    'seed %i: each save takes its own words and no others',
    async (seed) => {
      const next = random(seed)
      const order = Object.keys(DELETIONS)
        .map((key) => [next(), key] as const)
        .sort(([a], [b]) => a - b)
        .map(([, key]) => key)
      let bytes: Buffer = MARKED
      for (const key of order) {
        const before = await words(bytes)
        bytes = await saved(bytes, await DELETIONS[key]!(bytes))
        const after = await words(bytes)
        const taken = [...before].filter((word) => !after.has(word))
        expect(taken, `${key} in ${order.join(', ')}`).toEqual(
          expect.arrayContaining(key.split(' ')),
        )
        // what else may go: a person no thread names, and a deleted sheet's other content
        const also = /TKperson|TKnoteauthor|TKsheet|TKlocalname/
        expect(taken.filter((word) => !key.includes(word) && !also.test(word))).toEqual([])
        expect(await dangling(bytes)).toEqual([])
      }
    },
  )
})
