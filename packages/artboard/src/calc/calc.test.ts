// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import type { ArtboardDocument, TextElement } from '../types'
import { createDocument, createFormControl, createPage, createText } from '../utils/factory'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import {
  CALC_DASH,
  formatNumber,
  freeInputName,
  inputNameProblem,
  inputValue,
  inputValues,
  resultText,
} from './model'
import { calcPayload, calcText, formulaProblem, syncResults } from './evaluate'
import { calcModule, loadCalc } from './load'
import { editor } from '../store/editorStore.svelte'

const input = (fieldName: string, value: string, more: object = {}) =>
  createFormControl('number', { fieldName, value, label: fieldName, ...more })
const result = (formula: string, more: Partial<TextElement['calc']> = {}) =>
  createText({ text: '', calc: { formula, decimals: 2, prefix: '', suffix: '', ...more } })

/** a deck: price and qty on slide 1, discount and a total on slide 2 */
function deck(): ArtboardDocument {
  const doc = createDocument({ width: 1280, height: 720 })
  doc.kind = 'deck'
  doc.pages[0]!.elements.push(input('price', '12.5'), input('qty', '3'))
  const second = createPage()
  second.elements.push(input('discount', '0.1'), result('price * qty * (1 - discount)'))
  doc.pages.push(second)
  return doc
}
const total = (doc: ArtboardDocument) => doc.pages[1]!.elements[1] as TextElement

describe('calculated results (docs/spec/editors/presentation.md, Interactive slides)', () => {
  it("a result shows its formula over the inputs' defaults", () => {
    const doc = syncResults(deck())
    expect(total(doc).text).toBe('33.75')
    expect(calcText(total(doc).calc!, inputValues(doc, { qty: '4' }))).toBe('45.00')
    // an unchanged document is the same object
    expect(syncResults(doc)).toBe(doc)
  })

  it('a result rounds to its decimals, groups thousands and adds its prefix and suffix', () => {
    expect(formatNumber(1234567.891, 2)).toBe('1,234,567.89')
    expect(formatNumber(999.5, 0)).toBe('1,000')
    expect(formatNumber(-0.001, 2)).toBe('0.00')
    expect(formatNumber(-1234.5, 1)).toBe('-1,234.5')
    const calc = { formula: 'x', decimals: 1, prefix: '¥', suffix: ' kg' }
    expect(resultText(calc, 1234.56)).toBe('¥1,234.6 kg')
    expect(resultText(calc, undefined)).toBe(CALC_DASH)
  })

  it('a broken formula shows a dash and names the problem', () => {
    const cases: [string, string, unknown][] = [
      ['', 'empty', undefined],
      ['price * ', 'syntax', 9],
      ['price * qtty', 'unknown-name', 'qtty'],
      ['sqrt(price)', 'unknown-function', 'sqrt'],
      ['abs(price, qty)', 'arity', 'abs'],
      ['price / (qty - 3)', 'not-finite', undefined],
    ]
    for (const [formula, code, detail] of cases) {
      const doc = deck()
      total(doc).calc!.formula = formula
      const problem = formulaProblem(doc, total(doc).calc!)
      expect([formula, problem?.code, problem?.detail]).toEqual([formula, code, detail])
      expect(total(syncResults(doc)).text).toBe(CALC_DASH)
      // a value that is not finite over the defaults may be over typed values: still live
      if (code === 'not-finite') expect(calcPayload(doc, total(doc).calc!)).not.toBeNull()
      else expect(calcPayload(doc, total(doc).calc!)).toBeNull()
    }
  })

  it("results follow an input's default in the same undo step", async () => {
    // a document opened before the evaluator loads catches up without an undo step
    expect(calcModule()).toBeUndefined()
    editor.loadDoc(deck())
    expect(total(editor.doc).text).toBe('')
    await loadCalc()
    expect(total(editor.doc).text).toBe('33.75')
    expect(editor.past).toHaveLength(0)
    expect(editor.dirty).toBe(false)
    // an input's default and the results follow in one step
    const qty = editor.doc.pages[0]!.elements[1]!
    editor.updateElements([qty.id], { value: '4' })
    expect(total(editor.doc).text).toBe('45.00')
    expect(editor.past).toHaveLength(1)
    editor.undo()
    expect(total(editor.doc).text).toBe('33.75')
    editor.redo()
    expect(total(editor.doc).text).toBe('45.00')
    // and so does a formula
    editor.setPageIndex(1)
    editor.updateElements([total(editor.doc).id], (el) => {
      if (el.type === 'text' && el.calc) el.calc.formula = 'qty * 2'
    })
    expect(total(editor.doc).text).toBe('8.00')
    expect(editor.past).toHaveLength(2)
    // a document opened once it has loaded is in step at once
    editor.loadDoc(deck())
    expect(total(editor.doc).text).toBe('33.75')
  })

  it("a typed value is clamped to the input's min and max", () => {
    const el = { min: 0, max: 10 }
    expect(inputValue(el, '12')).toBe(10)
    expect(inputValue(el, '-3')).toBe(0)
    expect(inputValue(el, '')).toBe(0)
    expect(inputValue({}, 'abc')).toBe(0)
    const doc = deck()
    ;(doc.pages[0]!.elements[1] as { max?: number }).max = 2
    expect(total(syncResults(doc)).text).toBe('22.50')
  })

  it('input names are unique in a document', () => {
    const doc = deck()
    const qty = doc.pages[0]!.elements[1]!
    expect(inputNameProblem(doc, 'price', qty.id)).toBe('taken')
    expect(inputNameProblem(doc, 'qty', qty.id)).toBeUndefined()
    expect(inputNameProblem(doc, '2nd', qty.id)).toBe('invalid')
    expect(inputNameProblem(doc, 'unit price', qty.id)).toBe('invalid')
    expect(freeInputName(doc)).toBe('input1')
    doc.pages[0]!.elements.push(input('input1', '0'))
    expect(freeInputName(doc)).toBe('input2')
    // the first of a repeated name wins
    doc.pages[1]!.elements.push(input('price', '99'))
    expect(inputValues(doc).price).toBe(12.5)
  })

  it('the export payload carries the parsed formula and the defaults of the names it uses', () => {
    const doc = deck()
    const payload = calcPayload(doc, { formula: 'round(price * 2)', decimals: 0, prefix: '$', suffix: '' })
    expect(payload).toEqual({
      f: { t: 'call', f: 'round', args: [{ t: 'bin', op: '*', a: { t: 'name', n: 'price', at: 6 }, b: { t: 'num', v: 2 } }], at: 0 },
      d: 0,
      p: '$',
      s: '',
      v: { price: 12.5 },
    })
  })

  it('number inputs and results save and reopen with their settings', () => {
    const unsynced = deck()
    Object.assign(unsynced.pages[0]!.elements[0]!, { min: 1, max: 99 })
    const doc = syncResults(unsynced)
    const back = parseGladOfficeFile(serializeDoc(doc))
    expect(back.pages[0]!.elements).toEqual(doc.pages[0]!.elements)
    expect(back.pages[1]!.elements).toEqual(doc.pages[1]!.elements)
    const raw = JSON.parse(serializeDoc(doc))
    raw.pages[0].elements[0].min = 'x'
    raw.pages[1].elements[1].calc = { formula: 'qty', decimals: 99, prefix: 3 }
    const fixed = parseGladOfficeFile(JSON.stringify(raw))
    expect((fixed.pages[0]!.elements[0] as { min?: number }).min).toBeUndefined()
    expect((fixed.pages[1]!.elements[1] as TextElement).calc).toEqual({
      formula: 'qty',
      decimals: 10,
      prefix: '',
      suffix: '',
    })
    raw.pages[1].elements[1].calc = 'qty'
    expect((parseGladOfficeFile(JSON.stringify(raw)).pages[1]!.elements[1] as TextElement).calc).toBeUndefined()
  })
})
