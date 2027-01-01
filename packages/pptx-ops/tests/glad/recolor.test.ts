// SPDX-License-Identifier: Apache-2.0
// recolorDeck (docs/spec/agent-editors.md, Recolour a deck).
import { createBlankPptx, openPptx, savePptx, type OpenedPptx } from '@gladoffice/pptx-engine'
import { contrastRatio } from '@gladoffice/platform/contrast'
import { beforeEach, expect, describe, it } from 'vitest'
import { runTxn, type Op } from '../../src/ops'

const PALETTE = ['#0b1f3a', '#1a73e8', '#fbbc04', '#f5f7fa']
const box = (x: number) => ({ x, y: 914400, cx: 2743200, cy: 914400 })
const target = { slide: 0 }

let opened: OpenedPptx
const run = (...ops: Op[]) => runTxn(opened, { ops, isolation: 'atomic' })
const reopen = async () => (opened = await openPptx(await savePptx(opened)))
const part = (path: string) => opened.archive.readText(path)!
const srgb = (xml: string) =>
  [...xml.matchAll(/srgbClr val="([0-9A-F]{6})"/gi)].map((m) => `#${m[1]!.toLowerCase()}`)

beforeEach(async () => {
  opened = await openPptx(await createBlankPptx())
})

describe('recolorDeck', () => {
  it('moves the theme and the colours of its own, in the saved file', async () => {
    run(
      { op: 'addElement', target, kind: 'rect', offset: box(0), fill: '#C0392B' },
      { op: 'addElement', target, kind: 'rect', offset: box(3000000), fill: '#FFFFFF' },
    )
    const done = run({ op: 'recolorDeck', palette: PALETTE })
    expect(done.failures).toBeUndefined()
    expect(done.records![0]!.after).toMatchObject({ texts: 0 })
    await reopen()
    const slide = part(opened.deck.slides[0]!.path)
    expect(slide).not.toMatch(/C0392B/i)
    expect(srgb(slide).every((c) => PALETTE.includes(c))).toBe(true)
    const scheme = /<a:clrScheme[\s\S]*?<\/a:clrScheme>/.exec(part('ppt/theme/theme1.xml'))![0]
    expect(srgb(scheme)).toHaveLength(12)
    expect(srgb(scheme)[0]).toBe('#0b1f3a')
    expect(srgb(scheme)[1]).toBe('#f5f7fa')
    // dk1 lt1 dk2 lt2, then the accents, no two alike
    expect(new Set(srgb(scheme).slice(4, 10)).size).toBe(6)
  })

  it('"accents" leaves blacks, whites and greys', async () => {
    run(
      { op: 'addElement', target, kind: 'rect', offset: box(0), fill: '#C0392B' },
      { op: 'addElement', target, kind: 'rect', offset: box(3000000), fill: '#7F7F7F' },
    )
    run({ op: 'recolorDeck', palette: PALETTE, mode: 'accents' })
    await reopen()
    const slide = part(opened.deck.slides[0]!.path)
    expect(slide).toMatch(/7F7F7F/i)
    expect(slide).not.toMatch(/C0392B/i)
  })

  it('keeps the series of a chart apart', async () => {
    run({
      op: 'addChart',
      target,
      offset: { x: 0, y: 0, cx: 4572000, cy: 4572000 },
      kind: 'line',
      categories: ['A', 'B'],
      series: [
        { name: 'S', values: [1, 2] },
        { name: 'T', values: [2, 3] },
        { name: 'U', values: [3, 3] },
      ],
      colors: ['#C0392B', '#C03A2C', '#C13A2C'],
    })
    run({ op: 'recolorDeck', palette: ['#0b1f3a', '#f5f7fa'] })
    const path = [...opened.archive.entries.keys()].find((p) => /charts\/chart\d+\.xml$/.test(p))!
    const fills = part(path)
      .match(/<c:ser>[\s\S]*?<\/c:ser>/g)!
      .map((ser) => srgb(ser)[0])
    expect(new Set(fills).size).toBe(3)
  })

  it('a text that would be hard to read takes the colour that reads best', async () => {
    run({
      op: 'addElement',
      target,
      kind: 'rect',
      offset: box(0),
      fill: '#1F77B4',
      paragraphs: [{ runs: [{ text: 'Read me', color: '#1F77B4' }] }],
    })
    const el = () => {
      const last = opened.deck.slides[0]!.elements.at(-1)!
      return last.type === 'shape' || last.type === 'text' ? last : undefined
    }
    const done = run({ op: 'recolorDeck', palette: PALETTE })
    expect(done.records![0]!.after).toMatchObject({ texts: 1 })
    await reopen()
    const { fill, text } = el()!
    const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as never
    const ground = fill?.type === 'solid' ? fill.color : ''
    expect(contrastRatio(rgb(text!.paragraphs[0]!.runs[0]!.color!), rgb(ground))).toBeGreaterThan(3)
  })

  it('refuses a palette it cannot read', () => {
    for (const palette of [undefined, ['#112233'], ['red', '#112233']])
      expect(run({ op: 'recolorDeck', palette }).applied).toBe(false)
  })
})
