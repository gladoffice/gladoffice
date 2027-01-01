// SPDX-License-Identifier: MIT
// docs/spec/template-semantics.md, Translations, Storage: the words of tables and charts.
import { describe, expect, it } from 'vitest'
import {
  applyTranslation,
  needsFont,
  translationElements,
  zhTwFromTemplate,
  zhTwFromZh,
} from '../scripts/translations-core.mjs'
import { readFamilies } from '../scripts/build-translations.mjs'
import { currentSource, staleItems } from '../scripts/translation-sources.mjs'
import { makeJob, translationFromJob } from '../tools/translations.mjs'

const families = readFamilies() as Record<
  string,
  { category: string; subsets: string[]; weights: number[] }
>

interface Cell {
  text: string
  paragraphs?: { align?: string; runs: Record<string, unknown>[] }[]
}
const cell = (text: string, run?: object, props?: object): Cell => ({
  text,
  ...(run || props ? { paragraphs: [{ ...props, runs: [{ text, ...run }] }] } : {}),
})
const row = (...cells: Cell[]) => ({ height: 29, cells })
const costs = () => [
  row(cell('Item', { fontWeight: 600, color: '#ffffff' }), cell('Cost', {}, { align: 'right' })),
  row(cell('Flour'), cell('24,000')),
  row(cell('Closed'), cell('Closed')),
]
const fixture = (rows = costs(), lang = 'en') => {
  const table = {
    id: 'costs',
    type: 'table',
    columns: [200, 100],
    rows,
    padding: 6,
    fontFamily: 'Work Sans',
    fontSize: 13,
    fontWeight: 400,
    lineHeight: 1.3,
    letterSpacing: 0,
  }
  const chart = {
    id: 'chart',
    type: 'chart',
    width: 330,
    height: 200,
    chart: {
      type: 'column',
      categories: ['Year 1', '2027'],
      series: [{ name: 'Sales', values: [1, 2] }],
      legend: 'bottom',
      axisTitles: { value: 'Thousand dollars' },
      fontFamily: 'Work Sans',
      fontSize: 12,
    },
  }
  return {
    id: 'doc-fixture',
    name: 'Plan',
    category: 'document',
    lang,
    i18n: { fr: { name: 'Plan' }, zh: { name: '计划' } },
    pages: [
      { id: 'p1', elements: [{ id: 'g', type: 'group', children: [table] }, chart] as unknown[] },
    ],
  }
}
type Fixture = ReturnType<typeof fixture>

const keyOf = (t: Fixture, text: string) =>
  translationElements(t).find(({ el }) => 'text' in el && el.text === text)!.key
const rowsOf = (t: Fixture) =>
  (t.pages[0]!.elements[0] as { children: { rows: { cells: Cell[] }[] }[] }).children[0]!.rows
const chartOf = (t: Fixture) =>
  (t.pages[0]!.elements[1] as { chart: Record<string, unknown> }).chart
const translated = (t: Fixture, words: Record<string, string>, lang: string) => {
  const job = makeJob(t, 'en', lang)!
  for (const item of job.items) item.translation = words[item.text] ?? item.text
  const { problems, translation } = translationFromJob(job, t, families)
  expect(problems).toEqual([])
  return translation!
}
const zhWords = {
  Item: '项目',
  Cost: '费用',
  Flour: '面粉',
  Closed: '休息',
  'Year 1': '第一年',
  Sales: '销售额',
  'Thousand dollars': '千美元',
}

describe('the words of tables and charts', () => {
  it("a table's cells and a chart's words are job items, numbers are not", () => {
    const items = makeJob(fixture(), 'en', 'fr')!.items
    expect(items.map(({ role, text }) => [role, text])).toEqual([
      ['cell', 'Item'],
      ['cell', 'Cost'],
      ['cell', 'Flour'],
      ['cell', 'Closed'],
      ['chart', 'Year 1'],
      ['chart', 'Sales'],
      ['chart', 'Thousand dollars'],
    ])
    expect(items[0]).toMatchObject({ boxWidth: 188, boxHeight: 17, fontSize: 13, lines: 1 })
    expect(items[0]!.key).toMatch(/^p1\/costs#[0-9a-f]{8}$/)
    expect(items[4]).toMatchObject({ boxWidth: 165, lines: 1 })
  })

  it("a cell's key stays when other cells change or rows move", () => {
    const moved = fixture([
      row(cell('New'), cell('12')),
      row(cell('80'), cell('Flour')),
      row(cell('Item'), cell('Price')),
    ])
    for (const word of ['Flour', 'Item']) expect(keyOf(moved, word)).toBe(keyOf(fixture(), word))
  })

  it('a template opens with its cells and chart words translated, each cell in its own look', () => {
    const t = fixture()
    const words = { Item: 'Poste\nprévu', Cost: 'Coût', Closed: 'Fermé', Sales: 'Ventes' }
    const out = applyTranslation(t, translated(t, words, 'fr'), 'fr', families)
    const look = { fontWeight: 600, color: '#ffffff' }
    expect(rowsOf(out)[0]!.cells).toEqual([
      {
        text: 'Poste\nprévu',
        paragraphs: [
          { runs: [{ ...look, text: 'Poste' }] },
          { runs: [{ ...look, text: 'prévu' }] },
        ],
      },
      { text: 'Coût', paragraphs: [{ align: 'right', runs: [{ text: 'Coût' }] }] },
    ])
    expect(rowsOf(out)[1]!.cells).toEqual([{ text: 'Flour' }, { text: '24,000' }])
    expect(rowsOf(out)[2]!.cells.map((c) => c.text)).toEqual(['Fermé', 'Fermé'])
    expect(chartOf(out)).toMatchObject({
      categories: ['Year 1', '2027'],
      series: [{ name: 'Ventes', values: [1, 2] }],
      fontFamily: 'Work Sans',
    })
    expect(t).toEqual(fixture())
  })

  it('a cell of several looks keeps what all its runs share', () => {
    const color = '#111111'
    const runs = [
      { text: 'Flour', color, fontWeight: 700 },
      { text: ', fine', color },
    ]
    const t = fixture([row({ text: 'Flour, fine', paragraphs: [{ runs }] }, cell('1'))])
    const texts = { [keyOf(t, 'Flour, fine')]: 'Farine fine' }
    expect(rowsOf(applyTranslation(t, { texts }, 'fr'))[0]!.cells[0]!.paragraphs).toEqual([
      { runs: [{ color, text: 'Farine fine' }] },
    ])
  })

  it('translated cells and chart words take a font that draws them', () => {
    const t = fixture()
    const zh = translated(t, zhWords, 'zh')
    for (const [key, value] of Object.entries(zh.texts))
      expect(needsFont(zh.fonts![key]!, value, 'zh', families), key).toBe(false)
    const out = applyTranslation(t, zh, 'zh', families)
    const run = { fontFamily: 'Noto Sans SC', fontWeight: 400, text: '面粉' }
    expect(rowsOf(out)[1]!.cells).toEqual([
      { text: '面粉', paragraphs: [{ runs: [run] }] },
      { text: '24,000' },
    ])
    expect(chartOf(out).fontFamily).toBe('Noto Sans SC')
  })

  it('a changed cell is stale until its job is applied', () => {
    const t = fixture()
    const fr = translated(t, { Flour: 'Farine', Cost: 'Coût' }, 'fr')
    expect(fr.source).toEqual(currentSource(t, fr))
    expect(staleItems(t, fr)).toEqual([])
    rowsOf(t)[1]!.cells[0]!.text = 'Rye flour'
    const key = keyOf(t, 'Rye flour')
    expect(staleItems(t, fr)).toEqual([{ key, reason: 'new' }])
    expect(rowsOf(applyTranslation(t, fr, 'fr'))[1]!.cells[0]!.text).toBe('Rye flour')
    const job = {
      id: t.id,
      sourceLang: 'en',
      targetLang: 'fr',
      mode: 'stale',
      items: [{ key, text: 'Rye flour', translation: 'Farine de seigle' }],
    }
    const { translation } = translationFromJob(job, t, families, fr)
    expect(staleItems(t, translation!)).toEqual([])
    expect(translation!.texts).toEqual({ [keyOf(t, 'Cost')]: 'Coût', [key]: 'Farine de seigle' })
  })

  it('zh-TW converts the cells and chart words', () => {
    const toTw = (s: string) => s.replace('费', '費').replace('销售额', '銷售額')
    const t = fixture()
    const tw = zhTwFromZh(t, translated(t, zhWords, 'zh'), toTw, families)
    const out = applyTranslation(t, tw, 'zh-TW', families)
    expect(rowsOf(out)[0]!.cells[1]).toMatchObject({
      text: '費用',
      paragraphs: [{ align: 'right', runs: [{ fontFamily: 'Noto Sans TC' }] }],
    })
    expect(chartOf(out)).toMatchObject({ series: [{ name: '銷售額' }], fontFamily: 'Noto Sans TC' })
    // a template written in Chinese: a cell the converter leaves as it is still takes the font
    const own = fixture([row(cell('费用'), cell('面粉'))], 'zh')
    const opened = applyTranslation(own, zhTwFromTemplate(own, toTw, families)!, 'zh-TW')
    expect(rowsOf(opened)[0]!.cells).toMatchObject([
      { text: '費用', paragraphs: [{ runs: [{ fontFamily: 'Noto Sans TC' }] }] },
      { text: '面粉', paragraphs: [{ runs: [{ fontFamily: 'Noto Sans TC' }] }] },
    ])
  })

  it('a translation without cell keys leaves the table as written, an unknown key is ignored', () => {
    const t = fixture()
    const out = applyTranslation(t, { texts: { 'p1/costs#00000000': 'Rien' } }, 'fr')
    expect(out.pages).toEqual(t.pages)
  })
})
