// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'
import { canonicalFunctionName, extractFunctionNames } from '../src/formula-functions'

describe('extractFunctionNames', () => {
  it('lists every called function, canonical and deduplicated', () => {
    expect(extractFunctionNames('IFERROR(FOOBARFN(A1),0)')).toEqual(['IFERROR', 'FOOBARFN'])
    expect(extractFunctionNames('IF(ISERROR(X(A1)),"",X(A1))')).toEqual(['IF', 'ISERROR', 'X'])
    expect(extractFunctionNames('=sum(a1:a2)+Sum(B1)')).toEqual(['SUM'])
  })

  it('strips Excel storage markers before lookup', () => {
    expect(extractFunctionNames('_xlfn.CONCAT(A1,_xlfn._xlws.FILTER(B:B,C:C))')).toEqual([
      'CONCAT',
      'FILTER',
    ])
    expect(canonicalFunctionName('_xlfn._xlws.sort')).toBe('SORT')
    expect(canonicalFunctionName('__xludf.DUMMYFUNCTION')).toBe('__XLUDF.DUMMYFUNCTION')
  })

  it('ignores names inside string literals and quoted sheet names', () => {
    expect(extractFunctionNames('CONCAT("SUM(",A1,")")')).toEqual(['CONCAT'])
    expect(extractFunctionNames('CONCAT("say ""FOO(""",A1)')).toEqual(['CONCAT'])
    expect(extractFunctionNames("SUM('Data (2024)'!A1:A3)")).toEqual(['SUM'])
    expect(extractFunctionNames("SUM('It''s (raw)'!A1)")).toEqual(['SUM'])
  })

  it('does not mistake references and names for calls', () => {
    expect(extractFunctionNames('Sheet1!A1+LOG10(A1)')).toEqual(['LOG10'])
    expect(extractFunctionNames('$A$1*Rate+TaxTable')).toEqual([])
    expect(extractFunctionNames('SUM(Table1[[#Headers],[Total (net)]])')).toEqual(['SUM'])
    expect(extractFunctionNames("[1]Sheet1!A1+'[2]Other'!B2")).toEqual([])
    expect(extractFunctionNames('1E5+2.5E-3*SUM(A1)')).toEqual(['SUM'])
    expect(extractFunctionNames('IF(B18>0,B18*الافتراضات!$B$30,0)')).toEqual(['IF'])
  })

  it('accepts blanks between the name and its parenthesis', () => {
    expect(extractFunctionNames('SUM (A1) + FOO\t(B1)')).toEqual(['SUM', 'FOO'])
  })
})
