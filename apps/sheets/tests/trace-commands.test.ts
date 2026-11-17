// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Formulas › Trace Precedents / Trace Dependents (Ctrl+[ and Ctrl+], global-shortcuts.ts)
// through the real dispatcher on a real workbook. The arrows and boxes are float DOM
// layers of Univer's drawing UI, which this headless workbook does not have: the test
// records the ranges they are anchored to instead (the drawing itself is Univer's).
import { FWorksheet } from '@univerjs/sheets/facade'
import { afterEach, describe, expect, it } from 'vitest'
import { handleRibbonCommand } from '../src/renderer/ribbon-actions'
import { parityWorkbook } from './parity-workbook'

const books: { dispose(): void }[] = []
const original = (FWorksheet.prototype as unknown as Record<string, unknown>).addFloatDomToRange
afterEach(() => {
  for (const book of books.splice(0)) book.dispose()
  ;(FWorksheet.prototype as unknown as Record<string, unknown>).addFloatDomToRange = original
})

/** A1 = 1, B1 = A1*2, C1 = A1+B1, with the float layers recorded. */
async function boot() {
  const b = parityWorkbook({ 0: { 0: { v: 1 }, 1: { f: '=A1*2' }, 2: { f: '=A1+B1' } } }, true)
  books.push(b)
  const layers: { range: string; key: string; disposed: boolean }[] = []
  ;(FWorksheet.prototype as unknown as Record<string, unknown>).addFloatDomToRange = function (
    this: FWorksheet,
    range: { getA1Notation(): string },
    _layer: unknown,
    _domLayer: unknown,
    key: string,
  ) {
    const entry = { range: range.getA1Notation(), key, disposed: false }
    layers.push(entry)
    return { id: key, dispose: () => void (entry.disposed = true) }
  }
  Object.assign(b.univerAPI, { registerComponent: () => ({ dispose() {} }) })
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0))
  return { b, layers }
}

describe('Trace Precedents and Trace Dependents', () => {
  it('trace-precedents boxes each referenced cell and draws an arrow from it to the formula', async () => {
    const { b, layers } = await boot()
    b.select('C1')
    handleRibbonCommand(b.ribbon, 'trace-precedents')
    const boxes = layers.filter((layer) => layer.key.includes('-box-')).map((l) => l.range)
    const arrows = layers.filter((layer) => layer.key.includes('-arrow-')).map((l) => l.range)
    expect(boxes.sort()).toEqual(['A1', 'B1'])
    expect(arrows.sort()).toEqual(['A1:C1', 'B1:C1'])
    expect(b.messages.at(-1)).toMatch(/2/)
  })

  it('trace-dependents draws an arrow to every formula that reads the cell', async () => {
    const { b, layers } = await boot()
    b.select('A1')
    handleRibbonCommand(b.ribbon, 'trace-dependents')
    expect(layers.map((layer) => layer.range).sort()).toEqual(['A1:B1', 'A1:C1'])
    expect(layers.every((layer) => layer.key.includes('-arrow-'))).toBe(true)
  })

  it('a cell without a formula has no precedents, and Remove Arrows clears the traced layers', async () => {
    const { b, layers } = await boot()
    b.select('A1')
    handleRibbonCommand(b.ribbon, 'trace-precedents')
    expect(layers).toEqual([])
    b.select('C1')
    handleRibbonCommand(b.ribbon, 'trace-precedents')
    expect(layers.length).toBeGreaterThan(0)
    handleRibbonCommand(b.ribbon, 'remove-arrows')
    expect(layers.every((layer) => layer.disposed)).toBe(true)
  })
})
