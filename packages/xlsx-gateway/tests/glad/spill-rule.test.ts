// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { fillsUnmarked, sureExtent } from '../../src/glad/spill-rule'

it('a formula that fills more cells without a spilling function is told, one value never', () => {
  for (const filling of [
    '=B2:B5*2',
    'B2:B5',
    "'My: sheet'!$B$2:$B$5+1",
    '=ROUND(B2:B5*1.2,2)',
    '=IF(A1:A3>0,"yes","no")',
    '={1,2,3}*A1',
    '=TRANSPOSE(A1:C1)',
    '=(B2:B5)&" kg"',
    '=B2:B5 * 2',
    '=A1:A10*2',
    "='My sheet'!A1:A10*2",
    '=A1:A3&" and more"',
  ])
    expect(fillsUnmarked(filling), filling).toBe(true)
  for (const single of [
    '=B2*2',
    '=SUM(B2:B5)*2',
    '=SUMPRODUCT((A1:A3>0)*B1:B3)',
    '=VLOOKUP(A1,D1:E9,2,FALSE)',
    '=INDEX(A1:A9,MATCH(B1,C1:C9,0))',
    '=IF(COUNTIF(A1:A9,B1)>0,SUM(C1:C9),0)',
    '=IFERROR(VLOOKUP(A1,D:E,2,0),"a:b")',
    '="12:30"&A1',
    "='a:b'!A1",
    '=@B2:B5*2',
    '=@UPPER(A1:A3)',
    '=Items[@[Unit: a]]*2',
    '=Price*2',
    // a range of one cell, and the cell two ranges share
    '=A1:A1*2',
    '=Data!$B$2:B2+1',
    '=A1:C1 B1:B9',
    "=2*('My sheet'!A1:C1 'My sheet'!B1:B9)",
    // marked already
    '=UNIQUE(B2:B5)',
    '=SORT(A1:A3)*B1:B3',
  ])
    expect(fillsUnmarked(single), single).toBe(false)
})

it('the size of a result is told only when the text leaves no doubt', () => {
  for (const [formula, rows, columns] of [
    ['=B2:B5*2', 4, 1],
    ["='My: sheet'!$B$2:$B$5+Rates!A1", 4, 1],
    ['=(A1:C1&" kg (B1:B9)")', 1, 3],
    ['=A1:A3*B1:D1>-1.5%', 3, 3],
  ] as const)
    expect(sureExtent(formula), formula).toEqual({ rows, columns })
  for (const formula of [
    '=B2*2',
    '=SUM(A1:A3)*{1,2}',
    '=IF(A1:A3>0,A1:A3,0)',
    '=TRANSPOSE(A1:C1)',
    '=A1:C1 B1:B9',
    '=A:A*2',
    '=A1:A3*Price',
    '=A1:Total*2',
    '=@A1:A3*2',
    '=A1:A3*Items[Cost]',
    '=A1:A1*2',
  ])
    expect(sureExtent(formula), formula).toBeNull()
})
