// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'

import {
  inverseRegularizedBeta as inverse,
  regularizedBeta as beta,
} from '../src/renderer/formula-beta-precision'
import { installFormulaExcelFixes } from '../src/renderer/formula-excel-fixes'
import { computeWorkbook } from './helpers/univer-formulas'

async function results(
  cells: Record<string, unknown>,
  addresses: readonly string[],
  patched = true,
): Promise<unknown[]> {
  const book = await computeWorkbook({ Sheet1: { cells } }, (runtime) =>
    patched ? [installFormulaExcelFixes(runtime)] : [],
  )
  try {
    return addresses.map((address) => book.value('Sheet1', address))
  } finally {
    book.dispose()
  }
}

it('beta-based distributions match Excel to 12 decimals (functions-excel-2010.xlsx)', async () => {
  const cases = [
    [3, '=BETA.DIST(F2,F5,F5,1,G5,G7)', 0.42284813280246891, 0.42284813280246902],
    [4, '=BETA.DIST(F2,F5,F5,0,G5,G7)', 0.066888842192061565, 0.066888842192061607],
    [17, '=CONFIDENCE.T(F5,G8,G2)', 1.5223611251194489, 1.52236112511945],
    [26, '=F.DIST.RT(F4,G4,G7)', 0.21167432749937592, 0.21167432749937601],
    [28, '=F.INV.RT(F5,G4,G7)', 2.652899259689121, 2.6528992596891201],
    [65, '=T.DIST(F2,G7,1)', 0.95378684423416238, 0.95378684423416304],
    [68, '=T.INV(F5,G4)', -1.2498497882652577, -1.2498497882652599],
    [69, '=T.INV.2T(F5,G7)', 1.7355217310679223, 1.7355217310679201],
  ] as const
  const cells: Record<string, unknown> = {
    F2: 2,
    F4: 2,
    F5: '=2/15',
    G2: 44,
    G4: 5,
    G5: 1,
    G7: 6,
    G8: 6.6,
  }
  for (const [row, formula, , typed] of cases) {
    cells[`B${row}`] = formula
    cells[`C${row}`] = typed
    cells[`D${row}`] = `=ROUND(B${row},12)=ROUND(C${row},12)`
  }
  const additionalCases = [
    ['=BETA.DIST(0.25,0.5,0.5,TRUE,,1)', 1 / 3],
    ['=BETADIST(0.25,0.5,0.5)', 1 / 3],
    ['=BETA.INV(0.25,1,1,,4)', 1],
    ['=BETAINV(0.25,1,1,3,7)', 4],
    ['=F.DIST(3,2.5,2.5,TRUE)', 0.75],
    ['=F.INV(0.75,2,2)', 3],
    ['=FDIST(1E12,2,4)', (2 / (2 + 1e12)) ** 2],
    ['=FINV(1E-12,2,4)', 1_999_998],
    ['=T.DIST.RT(1,1)', 0.25],
    ['=T.DIST.2T(1,1)', 0.5],
    ['=TDIST(1,1,2)', 0.5],
    ['=TINV(0.5,1)', 1],
    ['=SUM(BETA.DIST({0.25,0.25},0.5,0.5,TRUE))', 2 / 3],
  ] as const
  additionalCases.forEach(([formula], index) => (cells[`J${index + 1}`] = formula))
  const addresses = cases.flatMap(([row]) => [`B${row}`, `D${row}`])
  const values = await results(cells, [
    ...addresses,
    ...additionalCases.map((_, index) => `J${index + 1}`),
  ])
  for (const [index, [row, , cached]] of cases.entries()) {
    expect.soft(typeof values[2 * index], `B${row}`).toBe('number')
    expect
      .soft(Math.abs(Number(values[2 * index]) / cached - 1), `B${row}`)
      .toBeLessThanOrEqual(1e-13)
    expect.soft(values[2 * index + 1], `D${row}`).toBe(true)
  }
  for (const [index, [formula, expected]] of additionalCases.entries()) {
    expect
      .soft(Math.abs(Number(values[addresses.length + index]) / expected - 1), formula)
      .toBeLessThan(1e-13)
  }
}, 30_000)

it('regularizedBeta and its inverse are accurate in the tails', () => {
  expect(beta(0.5, 500, 500)).toBe(0.5)
  const xs = [1e-6, 0.01, 0.3, 0.9, 0.999999]
  for (const x of xs) {
    expect(beta(x, 1, 1)).toBe(x)
    expect(Math.abs(beta(x, 2.5, 1) / x ** 2.5 - 1)).toBeLessThan(5e-15)
    expect(Math.abs(beta(x, 1, 2.5) / -Math.expm1(2.5 * Math.log1p(-x)) - 1)).toBeLessThan(5e-15)
    for (const [a, b] of [
      [0.2, 0.4],
      [0.5, 0.5],
      [2, 3],
    ] as const) {
      // Use the lower tail when the CDF rounds close to 1.
      const p = beta(x, a, b)
      const actual = p > 0.9999 ? 1 - inverse(beta(1 - x, b, a), b, a) : inverse(p, a, b)
      expect(Math.abs(actual - x), `${x}, ${a}, ${b}`).toBeLessThan(1e-14)
    }
  }
  for (const x of [0.3, 0.48, 0.5, 0.52, 0.7]) {
    // For these shapes the CDFs farther from the mean round to 0 or 1.
    const actual =
      x > 0.5 ? 1 - inverse(beta(1 - x, 500, 490), 500, 490) : inverse(beta(x, 490, 500), 490, 500)
    expect(Math.abs(actual - x), `${x}, 490, 500`).toBeLessThan(1e-14)
  }
  expect(inverse(1e-100, 2, 1) / 1e-50).toBeCloseTo(1, 14)
  expect(beta(1e-50, 0.5, 0.5) / (2e-25 / Math.PI)).toBeCloseTo(1, 14)
})

it("error results stay Univer's", async () => {
  const cells = {
    A1: '=BETA.DIST(2,2,3,TRUE)',
    A2: '=T.INV(0,5)',
    A3: '=F.DIST("text",5,6,TRUE)',
    A4: '=CONFIDENCE.T(0.05,1,1)',
    A5: '=TDIST(-1,5,2)',
  }
  const addresses = Object.keys(cells)
  const original = await results(cells, addresses, false)
  expect(original).toEqual(['#NUM!', '#NUM!', '#VALUE!', '#DIV/0!', '#NUM!'])
  expect(await results(cells, addresses)).toEqual(original)
}, 30_000)
