// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { createDocument, createShape, createText } from '../utils/factory'
import { applyDesignOps } from './design-ops'
import { outlineContext } from './outline-ops'

it('textToOutlines replaces the text, and refuses one changed in the same batch', async () => {
  const doc = createDocument({ name: 'Outlines', width: 800, height: 600 })
  doc.pages[0]!.elements = [createText({ id: 't', text: 'Hill' }), createShape({ id: 's' })]
  const make = async () => createShape({ id: 't', path: 'M0 0L100 100Z' })
  const run = async (ops: unknown[]) =>
    applyDesignOps(doc, ops, await outlineContext(ops, doc, make))

  const done = await run([{ op: 'textToOutlines', id: 't' }])
  if ('failure' in done) throw new Error(done.failure.error)
  expect(done.doc.pages[0]!.elements.map((el) => [el.id, el.type])).toEqual([
    ['t', 'shape'],
    ['s', 'shape'],
  ])

  const refused = async (ops: unknown[]) => {
    const out = await run(ops)
    return 'failure' in out ? out.failure.error : ''
  }
  expect(
    await refused([
      { op: 'updateElement', id: 't', set: { text: 'Dale' } },
      { op: 'textToOutlines', id: 't' },
    ]),
  ).toContain('earlier in this batch')
  expect(await refused([{ op: 'textToOutlines', id: 's' }])).toContain('not a text')
})
