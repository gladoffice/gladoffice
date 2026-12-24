// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Which formulas of the file the engine computes, which are held, and what one that throws does to
// the others (docs/spec/editors/spreadsheet.md, Held values). The answers were worked out by hand.
import { functionMath, type BaseFunction } from '@univerjs/engine-formula'
import { strFromU8, unzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { trickyBook } from './helpers/formula-book'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

type Live = Awaited<ReturnType<typeof liveWorkbook>>
const put = async (b: Live, sheet: string, a1: string, to: number | string) => {
  const isFormula = typeof to === 'string' && to.startsWith('=')
  b.sheet(sheet)
    .getRange(a1)
    .setValue(isFormula ? { f: to } : to)
  await b.settle()
}
const values = (b: Live, at: string, sheet = 'Ledger') =>
  at.split(' ').map((a1) => b.sheet(sheet).getRange(a1).getValue())
const cellXml = (bytes: Uint8Array, a1: string, sheet = 1) =>
  new RegExp(`<c r="${a1}"[^>]*?(?:/>|>[^]*?</c>)`).exec(
    strFromU8(unzipSync(bytes)[`xl/worksheets/sheet${sheet}.xml`]!),
  )?.[0]

describe('a formula that throws', () => {
  it('stops no other: held to the value of the file, or an error without one', async () => {
    const functions = functionMath as [typeof BaseFunction, string][]
    const acosh = functions.find(([, name]) => name === 'ACOSH')![0]
    const calculate = vi.spyOn(acosh.prototype, 'calculate').mockImplementation(() => {
      throw new Error('no answer')
    })
    const b = await liveWorkbook(
      trickyBook({
        P1: { f: 'ACOSH(B2)', v: 7 },
        P2: { f: 'P1+B2', v: 407 },
        P3: { f: 'ACOSH(B2)' },
        P4: { f: 'SUM(B2:B5)', v: 1000 },
      }),
    )
    await put(b, 'Ledger', 'B2', 500)
    await put(b, 'Ledger', 'X1', '=ACOSH(B2)')
    expect(calculate).toHaveBeenCalled()
    expect(values(b, 'P1 P2 P3 P4 C2 X1')).toEqual([7, 507, '#VALUE!', 1100, 125, '#VALUE!'])
    expect(b.messages.at(-1)).toMatch(/last calculation in Excel.* \(.*Ledger!P1/)
    const saved = await b.save()
    expect(cellXml(saved, 'P1')).toBe('<c r="P1"><f>ACOSH(B2)</f><v>7</v></c>')
    // Excel may know better than an error made up here
    for (const a1 of ['P3', 'X1']) expect(cellXml(saved, a1)).toMatch(/ACOSH\(B2\)<\/f><\/c>$/)
    expect(strFromU8(unzipSync(saved)['xl/workbook.xml']!)).toContain('fullCalcOnLoad="1"')
    // it answers when the inputs are others
    calculate.mockRestore()
    await put(b, 'Ledger', 'B2', 1)
    expect(values(b, 'P1 P2 P3 X1')).toEqual([0, 1, 0, 0])
    expect(cellXml(await b.save(), 'P1')).toBe('<c r="P1"><f>ACOSH(B2)</f></c>')
  }, 60_000)

  it('is one too deep for the stack', async () => {
    const chain = Array.from({ length: 2_700 }, () => 'A2').join('+')
    const text = Array.from({ length: 2_700 }, () => 'A2').join('&amp;')
    const b = await liveWorkbook(
      trickyBook({
        P1: { f: chain, v: 7 },
        P2: { f: chain },
        P3: { f: text, v: 'c' },
        P4: { f: 'SUM(B2:B5)', v: 1000 },
        // the deepest that Excel's 8,192 characters allow
        P5: { f: `${'-'.repeat(8_000)}B2`, v: 400 },
      }),
    )
    await put(b, 'Ledger', 'B2', 500)
    await put(b, 'Ledger', 'X1', `=${'-'.repeat(8_000)}B2`)
    await put(b, 'Ledger', 'X2', `=${Array.from({ length: 2_500 }, () => 'B3').join('+')}`)
    const at = 'P1 P2 P3 P4 P5 X1 X2'
    expect(values(b, at)).toEqual([7, '#VALUE!', 'c', 1100, 400, '#VALUE!', 250_000])
  }, 60_000)
})

describe('a formula typed here', () => {
  it('that fills more cells than its own does so in the file', async () => {
    const b = await liveWorkbook(trickyBook({}, { Price: 'Ledger!$B$2:$B$5' }))
    for (const [a1, f] of [
      ['X8', '=B2:B5*2'],
      ['Y2', '=Price*2'],
      ['Z8', '=Items[Cost]'],
      ['W2', '=B2:B5*2'],
      ['W2', '=B2*2'],
      ['V3', 'here'],
      ['V2', '=B2:B5*2'],
    ] as const)
      await put(b, 'Ledger', a1, f)
    const at = 'X8 X9 X11 Y2 Y3 Z8 Z9 W2 W3 V2 V3 V4'
    const spilled = [800, 200, 400, 800, 200, 5, 4, 800, null, '#SPILL!', 'here', null]
    expect(values(b, at)).toEqual(spilled)
    const saved = await b.save()
    for (const a1 of ['X8', 'Y2', 'Z8', 'V2'])
      expect(cellXml(saved, a1), a1).toMatch(
        new RegExp(`^<c r="${a1}" cm="1"><f t="array" ref="${a1}">[^<]+</f></c>$`),
      )
    expect(cellXml(saved, 'W2')).toBe('<c r="W2"><f>B2*2</f></c>')
    const again = await liveWorkbook(saved, 'again.xlsx')
    expect(values(again, at)).toEqual(spilled)
    await put(again, 'Ledger', 'B2', 500)
    expect(values(again, 'X8 X9 Y2')).toEqual([1000, 200, 1000])
  }, 60_000)
})
