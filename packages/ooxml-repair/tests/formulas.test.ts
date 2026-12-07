// SPDX-License-Identifier: Apache-2.0
// Formulas in Excel's file form (docs/spec/architecture.md, Office compatibility on save).
import { describe, expect, it } from 'vitest'
import { fileFormula } from '../src/formulas'

describe('fileFormula', () => {
  it('a spill reference is stored as ANCHORARRAY', () => {
    expect(fileFormula('ROWS(F2#)')).toBe('ROWS(_xlfn.ANCHORARRAY(F2))')
    expect(fileFormula('SUM($F$2#)*2')).toBe('SUM(_xlfn.ANCHORARRAY($F$2))*2')
    expect(fileFormula('COUNT(Sheet1!F2#)')).toBe('COUNT(_xlfn.ANCHORARRAY(Sheet1!F2))')
    expect(fileFormula("COUNT('My sheet'!F2#)")).toBe("COUNT(_xlfn.ANCHORARRAY('My sheet'!F2))")
    expect(fileFormula('INDEX(Spill#,1)')).toBe('INDEX(_xlfn.ANCHORARRAY(Spill),1)')
  })

  it('the @ operator is stored as SINGLE', () => {
    expect(fileFormula('SUM(@A1:A9)')).toBe('SUM(_xlfn.SINGLE(A1:A9))')
    expect(fileFormula('@INDEX(A:A,2)+1')).toBe('_xlfn.SINGLE(INDEX(A:A,2))+1')
    expect(fileFormula("@'My sheet'!$A$1:$A$9")).toBe("_xlfn.SINGLE('My sheet'!$A$1:$A$9)")
    expect(fileFormula('@Tbl[Qty]')).toBe('_xlfn.SINGLE(Tbl[Qty])')
    expect(fileFormula('@(A1:A3*2)')).toBe('_xlfn.SINGLE(A1:A3*2)')
    expect(fileFormula('@F2#')).toBe('_xlfn.SINGLE(_xlfn.ANCHORARRAY(F2))')
  })

  it('LET and LAMBDA parameters are stored with _xlpm', () => {
    expect(fileFormula('LET(avg,AVERAGE(C2:C11),ROUND(avg,1))')).toBe(
      '_xlfn.LET(_xlpm.avg,AVERAGE(C2:C11),ROUND(_xlpm.avg,1))',
    )
    expect(fileFormula('_xlfn.LET(x,1,y,x+1,x*y)')).toBe(
      '_xlfn.LET(_xlpm.x,1,_xlpm.y,_xlpm.x+1,_xlpm.x*_xlpm.y)',
    )
    expect(fileFormula('_xlfn.MAP(A1:A3,LAMBDA(v,v*2))')).toBe(
      '_xlfn.MAP(A1:A3,_xlfn.LAMBDA(_xlpm.v,_xlpm.v*2))',
    )
    // a variable holding a lambda is called by its name
    expect(fileFormula('LET(f,LAMBDA(n,n+1),f(2))')).toBe(
      '_xlfn.LET(_xlpm.f,_xlfn.LAMBDA(_xlpm.n,_xlpm.n+1),_xlpm.f(2))',
    )
    // names outside the call, on a sheet, or in quotes are not the parameter
    expect(fileFormula('x+LET(x,1,x+Sheet1!x+"x")')).toBe(
      'x+_xlfn.LET(_xlpm.x,1,_xlpm.x+Sheet1!x+"x")',
    )
  })

  it("a LET name's own value still reads the outer name", () => {
    // `rate` in the first value is the workbook's name; the LET name starts after it
    expect(fileFormula('LET(rate,rate+1,rate)')).toBe('_xlfn.LET(_xlpm.rate,rate+1,_xlpm.rate)')
    expect(fileFormula('LET(x,1,y,x+y,y)')).toBe('_xlfn.LET(_xlpm.x,1,_xlpm.y,_xlpm.x+y,_xlpm.y)')
  })

  it('a column range spelt like a LET name stays a column range', () => {
    expect(fileFormula('LET(x,2,SUM(X:X)+x)')).toBe('_xlfn.LET(_xlpm.x,2,SUM(X:X)+_xlpm.x)')
    expect(fileFormula('LET(a,1,SUM(a:$C)+a)')).toBe('_xlfn.LET(_xlpm.a,1,SUM(a:$C)+_xlpm.a)')
    expect(fileFormula('LET(x,A1,SUM(x:B2))')).toBe('_xlfn.LET(_xlpm.x,A1,SUM(_xlpm.x:B2))')
    // spaces around the colon: still a column range
    expect(fileFormula('LET(x,2,SUM(X : X)+x)')).toBe('_xlfn.LET(_xlpm.x,2,SUM(X : X)+_xlpm.x)')
  })

  it('letters past the last column (XFD) are LET names, not a column range', () => {
    expect(fileFormula('LET(zzz,A1,zzy,A2,SUM(zzz:zzy))')).toBe(
      '_xlfn.LET(_xlpm.zzz,A1,_xlpm.zzy,A2,SUM(_xlpm.zzz:_xlpm.zzy))',
    )
    expect(fileFormula('LET(xfd,1,SUM(XFD:XFD)+xfd)')).toBe(
      '_xlfn.LET(_xlpm.xfd,1,SUM(XFD:XFD)+_xlpm.xfd)',
    )
  })

  it('strings, errors and structured references are left alone', () => {
    for (const formula of [
      '"F2#"&"@A1"&"LET(x,1,x)"',
      '#REF!*2',
      'IF(ISNA(A1),#N/A,A1)',
      'SUM(Tbl[#Totals],Tbl[[#This Row],[Qty]])',
      '[@Qty]*[@[Unit Price]]',
      'SalesTbl[@Amount]',
      "'Data#1'!A1+'@x'!B2",
      'SUM(A1:A3)',
    ])
      expect(fileFormula(formula)).toBe(formula)
  })

  it('a formula in file form is unchanged', () => {
    for (const formula of [
      'ROWS(_xlfn.ANCHORARRAY(F2))',
      '_xlfn.LET(_xlpm.avg,AVERAGE(C2:C11),ROUND(_xlpm.avg,1))',
      'SUM(_xlfn.SINGLE(A1:A9))',
      '_xlfn._xlws.SORT(A2:C11,3,-1)',
    ])
      expect(fileFormula(formula)).toBe(formula)
  })
})
