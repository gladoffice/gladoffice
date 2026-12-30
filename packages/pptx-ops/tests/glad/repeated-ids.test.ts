// SPDX-License-Identifier: Apache-2.0
// Shapes of a slide that share an id (docs/spec/pptx-mapping.md, Saving onto the original).
import { expect, it } from 'vitest'
import { createBlankPptx, openPptx } from '@gladoffice/pptx-engine'
import { runTxn } from '../../src/ops'

const offset = { x: 0, y: 0, cx: 900000, cy: 900000 }

/** two rectangles with one id, as pandoc and other writers give them */
async function twins() {
  const opened = await openPptx(await createBlankPptx())
  const add = { op: 'addElement', target: { slide: 0 }, kind: 'rect', offset }
  expect(runTxn(opened, { ops: [add, add] }).applied).toBe(true)
  const shapes = opened.deck.slides[0]!.elements.filter((e) => e.type === 'shape')
  for (const { anchor } of shapes)
    anchor.originalXml = anchor.originalXml
      .replace(/(<p:cNvPr\b[^>]*?\bid=")\d+/, '$140')
      .replace(/<a:extLst>[\s\S]*?<\/a:extLst>/, '')
  return { opened, shapes }
}

it('an op on an id that several shapes have is refused, with the id of each', async () => {
  const { opened, shapes } = await twins()
  const count = opened.deck.slides[0]!.elements.length
  const target = { slide: 0, el: 'e_40' }
  for (const op of [
    { op: 'deleteElement', target },
    { op: 'flipElements', target: { slide: 0 }, els: ['e_40'], axis: 'h' },
    { op: 'addConnector', target: { slide: 0 }, from: 'e_40', to: shapes[1]!.id },
  ]) {
    const r = runTxn(opened, { ops: [op] })
    expect(r.applied, op.op).toBe(false)
    expect(r.failures![0]!.error).toContain('names 2 elements')
    for (const { id } of shapes) expect(r.failures![0]!.error).toContain(id)
  }
  expect(opened.deck.slides[0]!.elements).toHaveLength(count)
  const named = runTxn(opened, {
    ops: [{ op: 'deleteElement', target: { slide: 0, el: shapes[1]!.id } }],
  })
  expect(named.applied).toBe(true)
  const left = opened.deck.slides[0]!.elements.map((e) => e.id)
  expect(left).toContain(shapes[0]!.id)
  expect(left).not.toContain(shapes[1]!.id)
})

it('so is one that several shapes of a group have', async () => {
  const { opened, shapes } = await twins()
  const els = shapes.map((s) => s.id)
  expect(
    runTxn(opened, { ops: [{ op: 'groupElements', target: { slide: 0 }, els }] }).applied,
  ).toBe(true)
  const group = opened.deck.slides[0]!.elements.find((e) => e.type === 'group')!
  const r = runTxn(opened, {
    ops: [{ op: 'deleteElement', target: { slide: 0, el: 'e_40' }, group: group.id }],
  })
  expect(r.applied).toBe(false)
  expect(r.failures![0]!.error).toContain('names 2 elements')
})

it('a text that reads like such an id is only a text', async () => {
  const { opened, shapes } = await twins()
  const r = runTxn(opened, {
    ops: [
      {
        op: 'setText',
        target: { slide: 0, el: shapes[1]!.id },
        paragraphs: [{ runs: [{ text: 'e_40' }] }],
      },
    ],
  })
  expect(r.failures ?? []).toEqual([])
  expect(r.applied).toBe(true)
})
