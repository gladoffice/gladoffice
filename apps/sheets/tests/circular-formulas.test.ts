// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, Circular formulas
import { IFormulaDependencyGenerator } from '@univerjs/engine-formula'
import { afterEach, expect, it, vi } from 'vitest'
import { formatBook } from './helpers/format-grid'
import { closeWorkbooks, liveWorkbook } from './helpers/live-workbook'

afterEach(closeWorkbooks)

const opened = async () => {
  const live = await liveWorkbook(await formatBook({ A1: 1 }, ''))
  const type = async (entries: Record<string, string>) => {
    for (const [a1, text] of Object.entries(entries))
      live.sheet('Sheet1').getRange(a1).setValue(text)
    await live.settle(300)
  }
  const values = (...cells: string[]) =>
    cells.map((a1) => live.sheet('Sheet1').getRange(a1).getCellData()?.v)
  return { live, type, values }
}

it('a circular formula is 0 and what reads it is calculated from 0, whatever is edited, undone or redone', async () => {
  const { live, type, values } = await opened()
  const all = () => values('K1', 'L1', 'M1', 'M2', 'N1')
  const circular = [0, 1, 0, 0, '0x']
  await type({ K2: '5', L1: '=K1+1', K1: '=SUM(K1:K5)' })
  await type({ M1: '=M2+1' })
  await type({ M2: '=M1+1', N1: '=M2&"x"' })
  expect(all()).toEqual(circular)
  await type({ K3: '7' })
  await type({ K4: '=#REF!+1' })
  expect(all()).toEqual(circular)
  for (const step of ['undo', 'undo', 'undo', 'redo', 'redo', 'redo'] as const) {
    await live.runtime.univerAPI[step]()
    await live.settle(300)
  }
  expect(all()).toEqual(circular)
  await type({ K1: '3', M2: '4' })
  expect(all()).toEqual([3, 4, 5, 4, '4x'])
})

it('a formula that only seems circular has its result', async () => {
  const { type, values } = await opened()
  await type({
    // the switch that turns off a circular model
    A1: '1',
    B1: '=IF(A1=1,0,D1)',
    C1: '=B1+10',
    D1: '=C1*2',
    B3: '=ROWS(B1:B5)',
    B4: '=COUNTA(B4:B9)',
    B5: '=COUNT(B5:B9)',
    B6: '=IFERROR(B6,7)',
    B7: '=SUM(INDIRECT("B7:B8"))',
    // the unknown value hidden by IFERROR
    E1: '=IFERROR(E1,0)+1',
    F1: '=IFERROR(F2,0)+5',
    F2: '=IF(TRUE,10,F1)',
    // several cells
    G1: '=IF(TRUE,SEQUENCE(2),G1)',
  })
  expect(values('B1', 'C1', 'D1', 'B3', 'B4', 'B5', 'B6', 'B7')).toEqual([0, 10, 20, 5, 0, 0, 0, 0])
  expect(values('E1', 'F1', 'F2', 'G1', 'G2')).toEqual([0, 15, 10, 1, 2])
  await type({ A1: '0' })
  expect(values('B1', 'C1', 'D1')).toEqual([0, 0, 0])
})

it('a sheet without a circle is never searched for one', async () => {
  const { live, type, values } = await opened()
  const generator = live.runtime.univer
    .__getInjector()
    .get(IFormulaDependencyGenerator) as unknown as {
    _checkIsCycleDependency(runList: unknown[]): boolean
    _dependencyManagerService: { searchDependency(at: unknown): Set<number> }
  }
  const search = vi.spyOn(generator._dependencyManagerService, 'searchDependency')
  const check = generator._checkIsCycleDependency
  const searched: number[] = []
  generator._checkIsCycleDependency = function (runList) {
    const before = search.mock.calls.length
    const answer = check.call(this, runList)
    if (runList.length > 0) searched.push(search.mock.calls.length - before)
    return answer
  }
  await type({ A1: '1', A2: '=A1+1', A3: '=A2+A1', B1: '=SUM(A$1:A3)', B2: '=B1+A3' })
  await type({ A1: '2' })
  expect(values('A3', 'B1', 'B2')).toEqual([5, 10, 15])
  expect(searched.length).toBeGreaterThan(1)
  expect(searched.every((times) => times === 0)).toBe(true)
  await type({ A2: '=B2' })
  expect(searched.at(-1)).toBeGreaterThan(0)
  // and none is looked for again once it is gone
  await type({ A2: '3' })
  expect(values('A3', 'B2')).toEqual([5, 15])
  expect(searched.at(-1)).toBe(0)
})

it('a workbook that Excel iterates is calculated as before', async () => {
  const { live, type, values } = await opened()
  live.state().file.iterate = true
  await type({ K2: '5' })
  await type({ K1: '=SUM(K1:K5)' })
  expect(values('K1')).toEqual([5])
})
