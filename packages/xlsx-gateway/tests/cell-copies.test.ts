// SPDX-License-Identifier: Apache-2.0
// What other parts say of a cell is written again from the cell (docs/spec/editors/spreadsheet.md,
// Copies of cells): one test for each row of its table.
import { describe, expect, it } from 'vitest'
import { createBufferEntrySource } from '../src/gateway/xlsx-gateway'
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

const CHART = 'xl/charts/chart1.xml'
const SHEET = 'xl/worksheets/sheet1.xml'
const TABLE = 'xl/tables/table1.xml'
const partOf = async (bytes: Buffer, part: string) => (await partsOf(bytes)).get(part)!
const after = async (bytes: Buffer, save: Save, part: string) =>
  partOf(await saved(bytes, save), part)
const rows = (kind: 'insert-rows' | 'remove-rows', index: number, count: number): Save => ({
  ops: [{ sheetName: 'Main', ops: [{ kind, index, count }] }],
})

/** Each cache of the chart: its reference, its count and its points. */
const cachesOf = (xml: string): Record<string, [number, ...string[]]> =>
  Object.fromEntries(
    [
      ...xml.matchAll(/<c:f>([^<]*)<\/c:f><c:(?:str|num)Cache>([\s\S]*?)<\/c:(?:str|num)Cache>/g),
    ].map(([, ref, cache]) => [
      ref,
      [
        Number(/ptCount val="(\d+)"/.exec(cache!)![1]),
        ...[...cache!.matchAll(/idx="(\d+)"><c:v>([^<]*)/g)].map(([, at, v]) => `${at} ${v}`),
      ],
    ]),
  )

const texts = (...list: string[]) =>
  `<c:strCache><c:ptCount val="${list.length}"/>${list.map((v, at) => `<c:pt idx="${at}"><c:v>${v}</c:v></c:pt>`).join('')}</c:strCache>`
const numbers = (...list: number[]) => texts(...list.map(String)).replaceAll('strCache', 'numCache')

/** The marked file with its chart's caches filled, categories and values at `cat` and `val`. */
const charted = (cat = 'Main!$A$2:$A$4', val = 'Main!$B$2:$B$4', bytes = MARKED) =>
  changed(bytes, (parts) => {
    const xml = parts
      .get(CHART)!
      .replace(
        /<c:f>Main!\$A[\s\S]*?<\/c:strCache>/,
        () => `<c:f>${cat}</c:f>${texts('TKcellplainKT', 'TKcelloverKT', 'TKcellreplKT')}`,
      )
      .replace(/<c:f>Main!\$B[\s\S]*?<\/c:numCache>/, () => `<c:f>${val}</c:f>${numbers(3, 4, 5)}`)
    parts.set(CHART, xml)
  })

describe('chart caches', () => {
  it('points of changed cells are written, every other point stays', async () => {
    const edits = [clear(1), cell('Main', 2, 0, 'a <b>'), cell('Main', 1, 1, 70 as never)]
    expect(cachesOf(await after(await charted(), { edits }, CHART))).toMatchObject({
      'Main!$A$2:$A$4': [3, '1 a &lt;b&gt;', '2 TKcellreplKT'],
      'Main!$B$2:$B$4': [3, '0 70', '1 4', '2 5'],
    })
  })

  it('text among numbers counts as 0, a number among texts waits for its format', async () => {
    const edits = [cell('Main', 1, 1, 'text'), cell('Main', 1, 0, 45000 as never)]
    expect(cachesOf(await after(await charted(), { edits }, CHART))).toMatchObject({
      'Main!$A$2:$A$4': [3, '1 TKcelloverKT', '2 TKcellreplKT'],
      'Main!$B$2:$B$4': [3, '0 0', '1 4', '2 5'],
    })
  })

  it('rows removed inside, over and above a range, and inserted into it', async () => {
    const bytes = await charted()
    expect(cachesOf(await after(bytes, rows('remove-rows', 2, 1), CHART))).toMatchObject({
      'Main!$A$2:$A$3': [2, '0 TKcellplainKT', '1 TKcellreplKT'],
      'Main!$B$2:$B$3': [2, '0 3', '1 5'],
    })
    expect(cachesOf(await after(bytes, rows('insert-rows', 2, 1), CHART))).toMatchObject({
      'Main!$A$2:$A$5': [4, '0 TKcellplainKT', '2 TKcelloverKT', '3 TKcellreplKT'],
    })
    expect(cachesOf(await after(bytes, rows('remove-rows', 0, 1), CHART))).toMatchObject({
      'Main!$A$1:$A$3': [3, '0 TKcellplainKT', '1 TKcelloverKT', '2 TKcellreplKT'],
    })
    const none = await after(bytes, rows('remove-rows', 1, 3), CHART)
    expect(none).toContain('#REF!')
    expect(none).not.toContain('TKcell')
  })

  it.each(['[1]Data!$A$2:$A$4', 'Main!#REF!', '[1]!Names', 'Main!Grown'])(
    'a chart on %s keeps its caches when an equal text goes',
    async (ref) => {
      const grown = await withText(
        await charted(ref, ref),
        'xl/workbook.xml',
        '<definedNames>',
        '<definedNames><definedName name="Grown">OFFSET(Main!$A$2,0,0,3)</definedName>',
      )
      const chart = await partOf(grown, CHART)
      expect(await after(grown, { edits: [clear(1), clear(2)] }, CHART)).toBe(chart)
    },
  )

  it.each([
    ['Main!Labels', [3, '0 3', '2 5']],
    ['[0]!Labels', [3, '0 3', '2 5']],
    ['Main!Local', [3, '0 3', '2 5']],
    ['(Main!$B$2,Main!$B$3:$B$4)', [3, '0 3', '2 5']],
    ["'Main'!$B$2:$B$4", [3, '0 3', '2 5']],
  ] as const)('the copy of a cell behind %s goes with it', async (ref, left) => {
    const bytes = await withText(
      await charted(undefined, ref),
      'xl/workbook.xml',
      '<definedNames>',
      '<definedNames><definedName name="Labels">Main!$B$2:$B$4</definedName><definedName name="Local" localSheetId="0">Main!$B$2:$B$4</definedName>',
    )
    const caches = cachesOf(await after(bytes, { edits: [clear(2, 1)] }, CHART))
    expect(caches[ref]).toEqual(left)
  })

  it('a whole column grows with a new cell and loses a cleared one', async () => {
    const edits = [clear(1, 4), cell('Main', 7, 4, 'new')]
    const bytes = await withText(
      await charted(),
      CHART,
      /<c:f>Main!\$A[\s\S]*?<\/c:strCache>/,
      `<c:f>Main!$E:$E</c:f><c:strCache><c:ptCount val="5"/><c:pt idx="4"><c:v>TKcellcolKT</c:v></c:pt></c:strCache>`,
    )
    expect(cachesOf(await after(bytes, { edits }, CHART))['Main!$E:$E']).toEqual([
      8,
      '4 TKcellcolKT',
      '7 new',
    ])
  })

  it('a formula’s result stays until its cell changes', async () => {
    const formula = await withText(
      await charted(),
      SHEET,
      '<c r="B3"><v>4<',
      '<c r="B3"><f>1+3</f><v>4<',
    )
    const caches = async (save: Save) =>
      cachesOf(await after(formula, save, CHART))['Main!$B$2:$B$4']
    expect(await caches({ edits: [clear(1, 1)] })).toEqual([3, '1 4', '2 5'])
    expect(await caches({ edits: [clear(2, 1)] })).toEqual([3, '0 3', '2 5'])
  })

  it('labels from cells, label fields, hidden series and multi-level names', async () => {
    const labels = `<c:extLst><c:ext xmlns:c15="x"><c15:datalabelsRange><c15:f>Main!$A$2:$A$3</c15:f><c15:dlblRangeCache><c:ptCount val="2"/><c:pt idx="0"><c:v>TKcellplainKT</c:v></c:pt><c:pt idx="1"><c:v>TKcelloverKT</c:v></c:pt></c15:dlblRangeCache></c15:datalabelsRange><a:fld id="{1}" type="CELLREF"><a:rPr/><a:t>TKcellplainKT</a:t></a:fld><c15:dlblFTEntry><c15:txfldGUID>{1}</c15:txfldGUID><c15:f>Main!$A$2</c15:f><c15:dlblFieldTableCache><c:ptCount val="1"/><c:pt idx="0"><c:v>TKcellplainKT</c:v></c:pt></c15:dlblFieldTableCache></c15:dlblFTEntry><c15:tx><c:strRef><c:extLst><c:ext uri="u"><c15:formulaRef><c15:sqref>Main!$A$2</c15:sqref></c15:formulaRef></c:ext></c:extLst>${texts('TKcellplainKT')}</c:strRef></c15:tx><c:multiLvlStrRef><c:f>Main!$A$2:$B$3</c:f><c:multiLvlStrCache><c:ptCount val="2"/><c:lvl><c:pt idx="0"><c:v>TKcellplainKT</c:v></c:pt></c:lvl></c:multiLvlStrCache></c:multiLvlStrRef></c:ext></c:extLst>`
    const bytes = await withText(await charted(), CHART, '</c:ser>', `${labels}</c:ser>`)
    const xml = await after(bytes, { edits: [clear(1)] }, CHART)
    expect(xml).not.toContain('TKcellplainKT')
    expect(xml).toContain('[CELLREF]')
    expect(xml.match(/TKcelloverKT/g)).toHaveLength(2)
    expect(xml).not.toContain('multiLvlStrCache')
  })

  it('the newer charts: data, title and the places of a map', async () => {
    const bytes = await changed(await charted(), (parts) => {
      parts.set(
        'xl/charts/chartEx1.xml',
        '<cx:chartSpace xmlns:cx="x"><cx:chartData><cx:data id="0"><cx:strDim type="cat"><cx:f>Main!$A$2:$A$4</cx:f><cx:nf>Main!$A$1</cx:nf><cx:lvl ptCount="3"><cx:pt idx="0">TKcellplainKT</cx:pt></cx:lvl></cx:strDim></cx:data></cx:chartData><cx:title><cx:tx><cx:txData><cx:f>Main!$A$2</cx:f><cx:v>TKcellplainKT</cx:v></cx:txData></cx:tx></cx:title><cx:geography><cx:geoCache provider="p"><cx:binary>TKcellplainKT</cx:binary></cx:geoCache></cx:geography></cx:chartSpace>',
      )
      const rels = 'xl/drawings/_rels/drawing1.xml.rels'
      const rel =
        '<Relationship Id="rId90" Type="http://schemas.microsoft.com/office/2014/relationships/chartEx" Target="../charts/chartEx1.xml"/>'
      parts.set(rels, parts.get(rels)!.replace('</Relationships>', `${rel}</Relationships>`))
    })
    const xml = await after(bytes, { edits: [cell('Main', 1, 0, 'new')] }, 'xl/charts/chartEx1.xml')
    expect(xml).not.toContain('TKcellplainKT')
    expect(xml).toContain('<cx:f>Main!$A$2</cx:f><cx:v>new</cx:v>')
    expect(xml).toContain('<cx:geography></cx:geography>')
  })

  it('a deleted group of two charts, with a cell cleared in the same save', async () => {
    const xml = await partOf(MARKED, DRAWING)
    const anchors = xml.match(/<xdr:twoCellAnchor>[\s\S]*?<\/xdr:twoCellAnchor>/g)!
    const group = anchors.find((anchor) => anchor.includes('name="Group 30"'))!
    const frame = /<xdr:graphicFrame[\s\S]*<\/xdr:graphicFrame>/.exec(group)![0]
    const second = frame.replace(/r:id="[^"]*"/, 'r:id="rId99"').replace(/ id="\d+"/, ' id="77"')
    const two = await changed(MARKED, (parts) => {
      parts.set(
        DRAWING,
        xml.replace(frame, () => frame + second),
      )
      const rels = 'xl/drawings/_rels/drawing1.xml.rels'
      const rel =
        '<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart9.xml"/>'
      parts.set(rels, parts.get(rels)!.replace('</Relationships>', `${rel}</Relationships>`))
      parts.set('xl/charts/chart9.xml', parts.get(CHART)!.replace('TKcharttitleKT', 'TKsecondKT'))
    })
    const visuals = [
      { drawingPath: DRAWING, drawingIndex: anchors.indexOf(group), remove: true as const },
    ]
    expect(await words(await saved(two, { visuals, edits: [clear(1)] }))).not.toContain(
      'TKsecondKT',
    )
  })
})

describe('charts stay true to their cells', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'seed %i: after any edits, the points are the cells of the range',
    async (seed) => {
      const next = random(seed)
      const pick = (n: number) => Math.floor(next() * n)
      // every cell of the ranges is written once, so every point is there
      const all = Array.from({ length: 16 }, (_, n) =>
        cell('Main', 1 + (n >> 1), n % 2, (n % 2 ? 900 + n : `first${n}`) as never),
      )
      const start = await charted('Main!$A$2:$A$9', 'Main!$B$2:$B$9')
      let bytes = await saved(start, { edits: all })
      for (let step = 0; step < 6; step += 1) {
        const value = [null, `t${seed}${step}`, pick(900)][pick(3)] as never
        const save = [
          { edits: [cell('Main', pick(11), pick(2), value)] },
          rows('insert-rows', pick(9), 1 + pick(2)),
          rows('remove-rows', pick(9), 1),
        ][pick(3)]!
        bytes = await saved(bytes, save)
        const parts = await partsOf(bytes)
        const strings = parts.get('xl/sharedStrings.xml')!.match(/<si>[\s\S]*?<\/si>/g)!
        const at = (ref: string) => {
          const found = new RegExp(`<c r="${ref}"([^>]*)>([\\s\\S]*?)</c>`).exec(parts.get(SHEET)!)
          if (found === null) return undefined
          const text = found[1]!.includes('t="s"')
            ? strings[Number(/<v>(\d+)/.exec(found[2]!)![1])]!.replace(/<rPh[\s\S]*?<\/rPh>/g, '')
            : found[2]!
          return text.replace(/<f>[^<]*<\/f>|<[^>]*>/g, '')
        }
        for (const [ref, [count, ...points]] of Object.entries(cachesOf(parts.get(CHART)!))) {
          const [, column, first] = /\$([AB])\$(\d+)(?::|$)/.exec(ref) ?? []
          if (column === undefined) continue
          const wanted = Array.from({ length: count }, (_, n) => {
            const text = at(`${column}${Number(first) + n}`)
            const number = /^\d+$/.test(String(text))
            if (text === undefined || (column === 'A' && number)) return ''
            return `${n} ${column === 'B' && !number ? 0 : text}`
          })
          expect(points, `${ref}, step ${step}`).toEqual(wanted.filter(Boolean))
        }
      }
    },
  )
})

describe('texts and attributes', () => {
  const box = (ref: string) =>
    `<xdr:twoCellAnchor><xdr:sp macro="" textlink="${ref}"><xdr:nvSpPr><xdr:cNvPr id="90" name="TextBox 90"/><xdr:cNvSpPr txBox="1"/></xdr:nvSpPr><xdr:txBody><a:bodyPr/><a:p><a:fld id="{1}" type="TxLink"><a:rPr/><a:t>TKcellplainKT</a:t></a:fld><a:r><a:t> more</a:t></a:r></a:p></xdr:txBody></xdr:sp><xdr:clientData/></xdr:twoCellAnchor>`

  it.each(['Main!$A$2', '$A$2'])('a text box linked to %s says what the cell says', async (ref) => {
    const bytes = await withText(MARKED, DRAWING, '</xdr:wsDr>', `${box(ref)}</xdr:wsDr>`)
    const texts = async (save: Save) =>
      (await after(bytes, save, DRAWING))
        .match(/name="TextBox 90"[\s\S]*?<\/xdr:sp>/)![0]
        .match(/(?<=<a:t>)[^<]*/g)
    expect(await texts({ edits: [clear(20)] })).toEqual(['TKcellplainKT', ' more'])
    expect(await texts({ edits: [clear(1)] })).toEqual(['', ''])
    expect(await texts({ edits: [cell('Main', 1, 0, 'a & b')] })).toEqual(['a &amp; b', ''])
    expect(await texts(rows('remove-rows', 1, 1))).not.toContain('TKcellplainKT')
  })

  it('a text with $&, $1 and $$ is copied as it is written', async () => {
    const drawn = await withText(MARKED, DRAWING, '</xdr:wsDr>', `${box('$A$2')}</xdr:wsDr>`)
    const bytes = await withText(drawn, SHEET, 'tooltip=', 'display="TKcellplainKT" tooltip=')
    const price = "$& $1 $$5 $` $' $<ref>"
    const parts = await partsOf(await saved(bytes, { edits: [cell('Main', 1, 0, price)] }))
    const written = "$&amp; $1 $$5 $` $' $&lt;ref&gt;"
    expect(parts.get(CHART)).toContain(`<c:pt idx="0"><c:v>${written}</c:v></c:pt>`)
    expect(parts.get(DRAWING)).toContain(`<a:t>${written}</a:t>`)
    const display = / display="([^"]*)"/.exec(parts.get(SHEET)!)![1]!
    expect(display.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')).toBe(price)
  })

  it('a form control’s text, a link’s display and a totals label', async () => {
    const bytes = await changed(MARKED, (parts) => {
      const edit = (part: string, from: string, to: string) =>
        parts.set(
          part,
          parts.get(part)!.replace(from, () => to),
        )
      edit(
        'xl/drawings/vmlDrawing1.vml',
        '</xml>',
        '<v:shape id="c"><v:textbox><div><font>TKcellplainKT</font></div></v:textbox><x:ClientData ObjectType="Label"><x:FmlaTxbx>$A$2</x:FmlaTxbx></x:ClientData></v:shape></xml>',
      )
      edit(SHEET, 'tooltip=', 'display="TKcellplainKT" tooltip=')
      edit(TABLE, 'totalsRowShown="0"', 'totalsRowCount="1"')
      edit(TABLE, 'name="TKtablehdrKT"', 'name="TKtablehdrKT" totalsRowLabel="TKtotalKT"')
      edit(
        SHEET.replace('1.xml', '2.xml'),
        '<c r="A3" t="s"><v>9</v></c>',
        '<c r="A3" t="inlineStr"><is><t>TKtotalKT</t></is></c>',
      )
    })
    const edits = [clear(1), cell('Side', 2, 0, 'Sum "x"')]
    const parts = await partsOf(await saved(bytes, { edits }))
    expect(parts.get('xl/drawings/vmlDrawing1.vml')).toContain('<div><font></font></div>')
    expect(parts.get(SHEET)).toMatch(/<hyperlink ref="A2" r:id="rId6" tooltip=/)
    expect(parts.get(TABLE)).toContain('totalsRowLabel="Sum &quot;x&quot;"')
    const hidden = await withText(bytes, TABLE, ' totalsRowCount="1"', '')
    expect(await after(hidden, { edits }, TABLE)).toContain('TKtotalKT')
  })

  it('a footer that writes “R&G” does not keep the header’s picture', async () => {
    const bytes = await withText(
      MARKED,
      SHEET,
      '</oddHeader>',
      '</oddHeader><oddFooter>&amp;L&amp;"Arial,Bold"R&amp;&amp;G</oddFooter>',
    )
    const pages = [{ sheetName: 'Main', header: null }]
    expect(await words(await saved(bytes, { pages }))).not.toContain('TKheaderpicKT')
    const footer = await withText(bytes, SHEET, 'R&amp;&amp;G', '&amp;&amp;&amp;G')
    expect(await words(await saved(footer, { pages }))).toContain('TKheaderpicKT')
  })
})

/** A source that, like the browser's, refuses one part as too large to read whole. */
async function refusing(bytes: Buffer, part: string) {
  const source = await createBufferEntrySource(bytes)
  return {
    paths: () => source.paths(),
    has: (path: string) => source.has(path),
    containsText: async () => false,
    canPatch: async (path: string) => path !== part,
    readText: async (path: string) => {
      if (path === part) throw new Error(`${path} is too large to edit as a whole.`)
      return source.readText(path)
    },
  }
}

describe('parts too large to read', () => {
  it('a pivot table whose records are too large still refreshes, and loses them', async () => {
    const records = 'xl/pivotCache/pivotCacheRecords1.xml'
    const refreshed = ['xl/pivotCache/pivotCacheDefinition1.xml']
    const plan = await planOf(PIVOT, { refreshed }, await refusing(PIVOT, records))
    expect(String(plan.replaced.get(records))).toMatch(/<pivotCacheRecords [^>]*count="0"\/>$/)
  })

  it.each(['xl/sharedStrings.xml', 'xl/worksheets/sheet3.xml', CHART, DRAWING])(
    '%s refuses no save',
    async (part) => {
      const plan = await planOf(MARKED, { edits: [clear(1)] }, await refusing(MARKED, part))
      expect(plan.replaced.has(SHEET)).toBe(true)
    },
  )
})
