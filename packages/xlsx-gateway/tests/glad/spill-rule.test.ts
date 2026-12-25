// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { fillsUnmarked } from '../../src/glad/spill-rule'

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
    // marked already
    '=UNIQUE(B2:B5)',
    '=SORT(A1:A3)*B1:B3',
  ])
    expect(fillsUnmarked(single), single).toBe(false)
})
