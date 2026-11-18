// SPDX-License-Identifier: Apache-2.0
// What `slides apply` answers about a batch (docs/spec/agent-editors.md, MCP coverage › Op
// batches): the ids it creates, and every rejected op at once.
import { describe, expect, it } from 'vitest'
import { INCH, applyOk, businessDeck, readDeck } from './slides-ops-helpers'

const T = 60_000
const box = { x: INCH, y: INCH, cx: 2 * INCH, cy: INCH }

describe('slides apply batches', () => {
  it(
    'created ids are the durable ids slides read shows, and later batches target them',
    async () => {
      const { file } = businessDeck()
      const detail = await applyOk(file, [
        {
          op: 'addChart',
          target: { slide: 4 },
          kind: 'bar',
          categories: ['Q1', 'Q2'],
          series: [{ name: 'Installs', values: [40, 85] }],
          offset: box,
        },
        { op: 'addElement', target: { slide: 4 }, kind: 'rect', offset: box },
        { op: 'addConnector', target: { slide: 2 }, from: 'e_3', to: 'e_4' },
        { op: 'addTable', target: { slide: 4 }, rows: 2, cols: 2, offset: box },
      ])
      const created = detail.records.map((r: { created: string[] }) => r.created[0])
      const deck = await readDeck(file)
      const ids = (slide: number) => deck.pages[slide].elements.map((e: { id: string }) => e.id)
      for (const id of created) expect(id).toMatch(/^e_[0-9a-f]+$/)
      expect(ids(4)).toEqual(expect.arrayContaining([created[0], created[1], created[3]]))
      expect(ids(2)).toContain(created[2])
      await applyOk(file, [
        { op: 'setFill', target: { slide: 4, el: created[1] }, fill: '#1A73E8' },
        {
          op: 'setChart',
          target: { slide: 4, el: created[0] },
          patch: { title: 'Installs per quarter' },
        },
      ])
    },
    T,
  )
})
