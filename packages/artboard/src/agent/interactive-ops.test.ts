// SPDX-License-Identifier: Apache-2.0
// The interactive element ops (docs/spec/ai.md, Interactive elements).
import { describe, expect, it } from 'vitest'
import type { Reply } from '@gladoffice/platform'
import { readGuide } from '@gladoffice/platform/op-catalog'
import { serializeDoc } from '../export/gladoffice-file'
import { editor } from '../store/editorStore.svelte'
import type { ArtboardDocument, CanvasElement, FormControlElement, TextElement } from '../types'
import { createDocument } from '../utils/factory'
import { applyDesignOps, describeDesign } from './design-ops'
import { createArtboardAgentSurface } from './surface'
import { artboardGuideTopics } from './tools'

function deck(): ArtboardDocument {
  const doc = createDocument({ name: 'Calculator', width: 1920, height: 1080 })
  doc.kind = 'deck'
  return doc
}

const CALCULATOR = [
  { op: 'addNumberInput', page: 0, name: 'price', label: 'Price', value: 20, id: 'in1' },
  { op: 'addNumberInput', page: 0, name: 'qty', value: 3, min: 1, max: 99, id: 'in2' },
  {
    op: 'addResult',
    page: 0,
    formula: 'price * qty',
    prefix: '$',
    fontSize: 64,
    color: '#123456',
    id: 'total',
  },
]

function run(doc: ArtboardDocument, ops: unknown[]): ArtboardDocument {
  const out = applyDesignOps(doc, ops)
  if ('failure' in out) throw new Error(out.failure.error)
  return out.doc
}

function failure(doc: ArtboardDocument, ops: unknown[]): string {
  const out = applyDesignOps(doc, ops)
  if (!('failure' in out)) throw new Error('the batch was applied')
  return out.failure.error
}

const byId = (doc: ArtboardDocument, id: string): CanvasElement =>
  doc.pages.flatMap((p) => p.elements).find((el) => el.id === id)!

describe('interactive element ops', () => {
  it('addNumberInput and addResult add the two elements', () => {
    const doc = run(deck(), [...CALCULATOR, { op: 'addNumberInput', page: 0 }])
    const price = byId(doc, 'in1') as FormControlElement
    expect(price).toMatchObject({ type: 'form', control: 'number', fieldName: 'price' })
    expect(price).toMatchObject({ label: 'Price', value: '20', fontSize: 24 })
    expect(byId(doc, 'in2')).toMatchObject({ fieldName: 'qty', min: 1, max: 99 })
    const total = byId(doc, 'total') as TextElement
    expect(total.calc).toEqual({ formula: 'price * qty', decimals: 2, prefix: '$', suffix: '' })
    // the stored text is the value over the defaults, so the CLI writes a correct file
    expect(total.text).toBe('$60.00')
    expect(total).toMatchObject({ fontSize: 64, color: '#123456' })
    // a name defaults to the first free one
    const unnamed = doc.pages[0]!.elements.at(-1) as FormControlElement
    expect(unnamed.fieldName).toBe('input1')
    // design read shows the name, value and bounds, the formula and the current text
    const read = describeDesign(doc).pages[0]!.elements
    expect(read.find((e) => e.id === 'in2')!.input).toMatchObject({
      name: 'qty',
      value: '3',
      min: 1,
      max: 99,
    })
    expect(read.find((e) => e.id === 'total')).toMatchObject({
      text: '$60.00',
      calc: { formula: 'price * qty' },
    })
    // a broken formula, a bad or taken name are refused
    expect(failure(doc, [{ op: 'addResult', page: 0, formula: 'price * quantity' }])).toMatch(
      /unknown name "quantity".*price, qty/,
    )
    expect(failure(doc, [{ op: 'addNumberInput', page: 0, name: 'qty' }])).toMatch(/taken/)
    expect(failure(doc, [{ op: 'addNumberInput', page: 0, name: '2x' }])).toMatch(/not a name/)
    expect(failure(doc, [{ op: 'addResult', page: 0, formula: 'price', text: 'typed' }])).toMatch(
      /formula's value/,
    )
  })

  it('setInteractive edits both and refuses a broken formula or a taken name', () => {
    let doc = run(deck(), CALCULATOR)
    doc = run(doc, [
      { op: 'setInteractive', id: 'in2', set: { value: 4, step: 2, max: null, label: 'Qty' } },
      { op: 'setInteractive', id: 'total', set: { formula: 'round(price * qty * 1.1)' } },
      { op: 'setInteractive', id: 'total', set: { decimals: 0, suffix: ' incl. tax' } },
    ])
    const qty = byId(doc, 'in2') as FormControlElement
    expect(qty).toMatchObject({ value: '4', step: 2, label: 'Qty' })
    expect(qty.max).toBeUndefined()
    expect(byId(doc, 'total')).toMatchObject({ text: '$88 incl. tax' })
    // changing an input's value updates the stored result text in the same batch
    doc = run(doc, [{ op: 'setInteractive', id: 'in1', set: { value: 10 } }])
    expect((byId(doc, 'total') as TextElement).text).toBe('$44 incl. tax')
    // updateElement styles a result as a text box but cannot overwrite its text
    doc = run(doc, [{ op: 'updateElement', id: 'total', set: { fontSize: 80, text: 'x' } }])
    expect(byId(doc, 'total')).toMatchObject({ fontSize: 80, text: '$44 incl. tax' })
    expect(
      failure(doc, [{ op: 'updateElement', id: 'total', set: { calc: { formula: '1' } } }]),
    ).toMatch(/setInteractive/)
    // refused
    expect(
      failure(doc, [{ op: 'setInteractive', id: 'total', set: { formula: 'price *' } }]),
    ).toMatch(/formula "price \*": .*the number inputs: price, qty/)
    expect(failure(doc, [{ op: 'setInteractive', id: 'in2', set: { name: 'price' } }])).toMatch(
      /"price" is taken/,
    )
    expect(failure(doc, [{ op: 'setInteractive', id: 'in2', set: { formula: 'qty' } }])).toMatch(
      /number input takes no formula/,
    )
    expect(failure(doc, [{ op: 'setInteractive', id: 'in2', set: { min: 10, max: 5 } }])).toMatch(
      /min/,
    )
  })

  it('an interactive batch is one undo step', async () => {
    editor.loadDoc(deck())
    const agent = createArtboardAgentSurface()
    const value = <T>(reply: Reply<T>): T => {
      if (!reply.ok) throw new Error(`${reply.code}: ${reply.message}`)
      return reply.value
    }
    const before = serializeDoc(editor.doc)
    await agent.inspect({})
    value(await agent.beginRun({ runId: 'r', attachmentIds: [] }))
    const result = value(
      await agent.execute({
        runId: 'r',
        call: { id: 'c1', name: 'design_apply', input: { ops: CALCULATOR } },
      }),
    )
    value(await agent.endRun({ runId: 'r' }))
    expect(result.isError, result.output).toBeFalsy()
    expect((byId(editor.documentNow, 'total') as TextElement).text).toBe('$60.00')
    editor.undo()
    expect(serializeDoc(editor.doc)).toBe(before)
  })

  it('the elements guide documents number inputs and results', () => {
    const text = readGuide(artboardGuideTopics(), { topic: 'elements' }).output
    for (const op of ['addNumberInput', 'addResult', 'setInteractive'])
      expect(text).toContain(`${op}:`)
    expect(text).toMatch(/price \* qty/)
    for (const word of ['round', 'min', 'max', 'sum', 'abs', 'if(', 'per document', 'Present'])
      expect(text).toContain(word)
    expect(text).toMatch(/HTML export/)
  })
})
