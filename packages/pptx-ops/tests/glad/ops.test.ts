// SPDX-License-Identifier: Apache-2.0
import {
  addChart,
  addElement,
  createBlankPptx,
  groupElements,
  type GroupElement,
  openPptx,
  type OpenedPptx,
  setSlideNotes,
} from '@gladoffice/pptx-engine'
import { beforeEach, describe, expect, it } from 'vitest'
import { type Op, runTxn } from '../../src/ops'

let opened: OpenedPptx
beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
})
const target = { slide: 0 }
const offset = { x: 0, y: 0, cx: 4572000, cy: 4572000 }
const chart = {
  op: 'addChart',
  target,
  offset,
  categories: ['A', 'B'],
  series: [{ name: 'S', values: [1, 2] }],
}
const run = (...ops: Op[]) => runTxn(opened, { ops })
const drawn = () => {
  const el = opened.deck.slides[0]!.elements.at(-1)!
  return el.type === 'chart' ? el.chart : undefined
}

describe('our additions to the ops', () => {
  it('a bar chart lies on its side, a column chart stands up', () => {
    run({ ...chart, kind: 'bar' })
    expect(drawn()).toMatchObject({ kind: 'bar', barDir: 'bar' })
    run({ ...chart, kind: 'column' })
    expect(drawn()).toMatchObject({ kind: 'bar', barDir: 'col' })
  })

  it('addChart sets the legend, labels and text; a wrong field is refused', () => {
    const op = { ...chart, kind: 'line', legend: 'right', dataLabels: true, fontSize: 16 }
    expect(run(op).records![0]!.op).toEqual(op)
    expect(drawn()).toMatchObject({ kind: 'line', legendPos: 'r', dataLabels: true })
    expect(run({ ...op, fontSize: 200 }).failures![0]!.error).toMatch(/6 to 72/)
    expect(
      run({ op: 'setChart', target: { slide: 0, el: 'x' }, patch: { colors: [] } }).applied,
    ).toBe(false)
  })

  it('setChart takes a chart in a group, and warns when its workbook could not be kept', async () => {
    const deck = await openPptx(await createBlankPptx())
    const chart = addChart(deck, 0, {
      kind: 'bar',
      categories: ['A'],
      series: [{ name: 'S', values: [1] }],
      offset,
    })!.elementId
    const edit = (patch: object, more: object = {}, el = chart) =>
      runTxn(deck, { ops: [{ op: 'setChart', target: { slide: 0, el }, patch, ...more }] })
    const book = [...deck.archive.entries.keys()].find((p) => p.startsWith('ppt/embeddings/'))!
    const data = { categories: ['B'], series: [{ name: 'S', values: [2] }] }
    expect(edit(data).records![0]!.warning).toBeUndefined()
    deck.archive.entries.set(book, new Uint8Array([1, 2, 3]))
    expect(edit({ title: 'T' }).records![0]!.warning).toBeUndefined()
    expect(edit({ categories: ['C'] }).records![0]!.warning).toMatch(/replaced by a new workbook/)

    addElement(deck.deck.slides[0]!, { kind: 'rect', offset })
    const els = deck.deck.slides[0]!.elements.map((e) => e.id)
    runTxn(deck, { ops: [{ op: 'groupElements', target: { slide: 0 }, els }] })
    const group = deck.deck.slides[0]!.elements.find((e) => e.type === 'group') as GroupElement
    const member = group.children.find((e) => e.type === 'chart')!.id
    const r = edit({ categories: ['D'] }, { group: group.id }, member)
    expect(r.failures ?? []).toEqual([])
    expect(r.records![0]!.warning).toBeUndefined()
  })

  it('setChart sets the text of a chart in a group, and a later edit keeps it', async () => {
    const deck = await openPptx(await createBlankPptx())
    for (const _ of [1, 2])
      addChart(deck, 0, {
        kind: 'bar',
        categories: ['A'],
        series: [{ name: 'S', values: [1] }],
        offset,
      })
    const ids = deck.deck.slides[0]!.elements.filter((e) => e.type === 'chart').map((e) => e.id)
    const group = groupElements(deck, 0, ids)!.groupId
    const edit = (patch: object) => {
      const el = (deck.deck.slides[0]!.elements.at(-1) as GroupElement).children[0]!.id
      const op = { op: 'setChart', target: { slide: 0, el }, group, patch }
      expect(runTxn(deck, { ops: [op] }).applied).toBe(true)
      return [...deck.archive.entries]
        .filter(([path]) => /charts\/chart\d+\.xml$/.test(path))
        .map(([path]) => deck.archive.readText(path)!)
        .filter((xml) => xml.includes('sz="2000"') && xml.includes('val="112233"')).length
    }
    expect(edit({ fontSize: 20, color: '#112233' })).toBe(1)
    expect(edit({ title: 'T' })).toBe(1)
  })

  it('says that a waterfall and its like take no chart text', () => {
    const waterfall = { ...chart, kind: 'waterfall' }
    expect(run({ ...waterfall, fontSize: 16 }).failures![0]!.error).toMatch(/"fontSize".*waterfall/)
    expect(run(waterfall).applied).toBe(true)
    const el = opened.deck.slides[0]!.elements.at(-1)!.id
    const edit = (patch: object) => run({ op: 'setChart', target: { slide: 0, el }, patch })
    expect(edit({ color: '#112233', fontFamily: 'Arial' }).failures![0]!.error).toMatch(
      /"color", "fontFamily".*waterfall/,
    )
    expect(edit({ title: 'T' }).applied).toBe(true)
  })

  it('refuses a venn of more than four groups instead of dropping the rest', () => {
    const venn = (items: string[]) =>
      runTxn(opened, {
        dryRun: true,
        ops: [{ op: 'addSmartArt', target, offset, layout: 'venn', items }],
      }).failures ?? []
    expect(venn(['A', 'B', 'C', 'D'])).toEqual([])
    expect(venn(['A', 'B', 'C', 'D', 'E'])[0]!.error).toMatch(/venn.*2-4/)
  })

  it("a transition's duration becomes PowerPoint's speed", () => {
    run({ op: 'setTransition', target, kind: 'fade', duration: 700 })
    expect(opened.deck.slides[0]!.bodySuffix).toMatch(/<p:transition[^>]*\sspd="med"/)
  })

  it('findReplace says where the text is still read', () => {
    setSlideNotes(opened, 0, 'the old name')
    const only = { op: 'findReplace', find: 'old name', replace: 'new' }
    expect(run(only).failures![0]!.error).toMatch(/only where findReplace does not reach.*notes/)
    run({ ...chart, kind: 'bar', title: 'old name' })
    run({
      op: 'addElement',
      kind: 'rect',
      target,
      offset,
      paragraphs: [{ runs: [{ text: 'old name' }] }],
    })
    const { records, failures } = run(only)
    expect(failures ?? []).toEqual([])
    expect(records![0]!.remaining).toHaveLength(2)
  })

  it('the same header and footer settings again are refused', () => {
    const op = { op: 'applyHeaderFooter', settings: { footer: 'Draft', slideNum: true } }
    expect(run(op).applied).toBe(true)
    expect(run(op).failures![0]!.error).toMatch(/nothing changed/)
  })
})
