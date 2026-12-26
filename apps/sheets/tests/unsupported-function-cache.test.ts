// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { BaseFunction, IFunctionService } from '@univerjs/engine-formula'
import { describe, expect, it } from 'vitest'

import {
  engineResultKeepsCache,
  formulaCellKeepsCache,
  engineLacksFormula,
  hasUsableCachedValue,
  recalcResultKeepsCache,
} from '../src/renderer/univer-sync'
import { useEngineParser } from './helpers/engine-parser'

describe('engineLacksFormula', () => {
  const engine = useEngineParser()
  const lacked = (...formulas: string[]) =>
    formulas.filter((formula) => engineLacksFormula(formula))
  const expectLacked = (...formulas: string[]) => expect(lacked(...formulas)).toEqual(formulas)

  it('knows a function the engine does not have, also inside an error guard', () => {
    expectLacked(
      'FOOBARFN(A1)',
      'IFERROR(FOOBARFN(A1),0)',
      'IF(ISERROR(FOOBARFN(A1)),"n/a",FOOBARFN(A1))',
      'IFNA(FOOBARFN(A1),"")',
      'IFS(ISERROR(FOOBARFN(A1)),0,TRUE(),FOOBARFN(A1))',
      'CHOOSE(1,FOOBARFN(A1),0)',
      'IFERROR(_xlfn.FOOBARFN(A1),0)',
    )
  })

  it('passes what the engine computes: functions, cells of any sheet, LET', () => {
    expect(
      lacked(
        'CONCAT(A1,FILTER(B:B,C:C))',
        'CONCAT("FOOBARFN(",A1,")")',
        'IF(A1="FOOBARFN(x)",1,0)',
        'IFERROR(SUM(A1:A2),0)',
        'IF(ISERROR(INDEX(A:A,MATCH(B1,C:C,0))),"",1)',
        'sum(A1:A5)',
        'Sheet1!A1+LOG10(A1)',
        "SUM('Data (2024)'!A1:A3,$B:$B,3:$4)",
        'LET(x,A1,y,x+1,x*y)',
        '-A1%&"[x]"&SUM({1,2;3,4})',
        'IF(#REF!>1,#N/A,TRUE)',
        'ROW()',
      ),
    ).toEqual([])
  })

  it('knows what the engine reads as something else', () => {
    expectLacked(
      // another workbook, an array by its first cell, an intersection, a union
      '[1]Sheet1!A1*2',
      'SUM(G1#)',
      '@A1:A9',
      '1+(B2,C4)',
      // what it can compute wrongly, or a constant's first value in a cell
      'LAMBDA(a,b,a+b)(A1,2)',
      'SUM(INDIRECT("Items[Cost]"))',
      'SUM(INDIRECT("A1:A9")*2)',
      '-A1&{1,2;3,4}',
      'TREND(A1:A9)',
      // no cells of any sheet, a range it does not put together
      'XFE1',
      'A1048577',
      'A1:B',
      'SUM(Jan:Mar!B2)',
      'SUM(B2:INDEX(B2:B5,2))',
      'SUM(INDEX(Rates!B:B,2):B4)',
      '1+',
    )
  })

  it('keeps the file value of what depends on the place or the writer', () => {
    expectLacked(
      'IFERROR(__xludf.DUMMYFUNCTION("""X"""),46235.0)',
      'NUMBERSTRING(B2,1)',
      'WEBSERVICE(A1)',
    )
  })

  it('has nothing to keep without a cached value, so the engine gets the formula', () => {
    for (const formula of [
      'IFERROR(FOOBARFN(A1),0)',
      'FOOBARFN(A1)',
      'IFERROR(__xludf.DUMMYFUNCTION("X"),0)',
      'DOLLAR(A1)',
      'A1*NoRate',
    ]) {
      expect(formulaCellKeepsCache({ formula, value: undefined })).toBe(false)
      expect(formulaCellKeepsCache({ formula, value: 1 })).toBe(true)
    }
  })

  it('answers anew when a name or a function comes', () => {
    expectLacked('A1*TaxRate', 'LATEFN(A1)')
    engine.name('TaxRate', 'Rates!$B$2')
    expect(lacked('A1*TaxRate')).toEqual([])
    const functions = engine.get(IFunctionService)
    functions.registerExecutors(new BaseFunction('LATEFN'))
    expect(lacked('LATEFN(A1)')).toEqual([])
    functions.unregisterExecutors('LATEFN')
    expectLacked('LATEFN(A1)')
  })

  it('keeps every value until the engine has its own functions, and asks again then', () => {
    const functions = engine.get(IFunctionService)
    const builtin = ['SUM', 'IFERROR'].map((name) => functions.getExecutor(name)!)
    const cell = { formula: 'IFERROR(SUM(A1:A2),0)', value: 3 }
    expect(formulaCellKeepsCache(cell)).toBe(false)
    functions.unregisterExecutors('SUM', 'IFERROR')
    expect(formulaCellKeepsCache(cell)).toBe(true)
    // with nothing to keep it goes to the engine, which calculates once it has them
    expect(formulaCellKeepsCache({ formula: cell.formula })).toBe(false)
    functions.registerExecutors(...builtin)
    expect(formulaCellKeepsCache(cell)).toBe(false)
    expectLacked('IFERROR(FOOBARFN(A1),0)')
  })

  it('takes a name for what its definition is', () => {
    engine.name('Rate', 'Rates!$B$2')
    engine.name('Total', "SUM('My data'!$A$1:$A$9)*Rate")
    engine.name('Loop', 'Loop+1')
    // read from the cell that uses the name, which the engine does not
    engine.name('Above', 'Sheet1!A1')
    engine.name('Here', 'CELL("filename",!$A$1)')
    engine.name('Elsewhere', '[1]Sheet1!$A$1')
    engine.name('Costs', 'Items[Cost]')
    engine.name('Missing', 'FOOBARFN($A$1)')
    expect(lacked('A1*Rate', 'SUM(RATE, 1)', 'Total - 1')).toEqual([])
    expectLacked(
      ...['Loop', 'Above', 'Here', 'Elsewhere', 'Costs', 'Missing', 'Unknown'].map(
        (name) => `1+${name}`,
      ),
    )
    expect(lacked('LET(unknown,1,unknown+1)', 'LET(above,1,above+1)')).toEqual([])
  })
})

it('engineLacksFormula passes every function until there is an engine, and forgets that', () => {
  expect(engineLacksFormula('IFERROR(BARFOOFN(A1),0)')).toBe(false)
  expect(engineLacksFormula('WEBSERVICE(A1)')).toBe(true)
})

describe('hasUsableCachedValue', () => {
  it("accepts numbers, text, booleans and Excel's errors, rejects blanks", () => {
    expect(hasUsableCachedValue(42)).toBe(true)
    expect(hasUsableCachedValue(0)).toBe(true)
    expect(hasUsableCachedValue('hello')).toBe(true)
    expect(hasUsableCachedValue('')).toBe(true)
    expect(hasUsableCachedValue(false)).toBe(true)
    expect(hasUsableCachedValue(null)).toBe(false)
    expect(hasUsableCachedValue(undefined)).toBe(false)
    expect(hasUsableCachedValue('#N/A')).toBe(true)
  })

  it('rejects what a writer without the function left behind', () => {
    expect(hasUsableCachedValue('#NAME?')).toBe(false)
    expect(hasUsableCachedValue('#ERROR!')).toBe(false)
  })
})

describe('engineResultKeepsCache', () => {
  it('keeps the cache for engine failures rather than Excel error values', () => {
    expect(engineResultKeepsCache('#NAME?', 'FOO(A1)')).toBe(true)
    // external-workbook references never parse; the cascade must stop here
    expect(engineResultKeepsCache('#ERROR!', '[1]Sheet1!A1*2')).toBe(true)
    expect(engineResultKeepsCache('#ERROR!', undefined)).toBe(true)
    expect(engineResultKeepsCache('#DIV/0!', 'A1/0')).toBe(false)
    expect(engineResultKeepsCache('#N/A', 'VLOOKUP(A1,B:C,2,0)')).toBe(false)
  })

  it('keeps the cache for locale-minted results', () => {
    expect(engineResultKeepsCache('$1.00', 'DOLLAR(A1)')).toBe(true)
    expect(engineResultKeepsCache('42', 'SUM(A1:A3)')).toBe(false)
    expect(engineResultKeepsCache('42', undefined)).toBe(false)
  })
})

describe('recalcResultKeepsCache', () => {
  const aggregate = 'IFERROR(INDEX(A:R,AGGREGATE(15,6,ROW(B2:B40)/(B2:B40=$A$3),1),2),"")'

  it('keeps a usable cache over a blank or error result before any edit', () => {
    expect(recalcResultKeepsCache('', aggregate, 700, false)).toBe(true)
    expect(recalcResultKeepsCache('#DIV/0!', 'D5/B5', 3.43, false)).toBe(true)
    expect(recalcResultKeepsCache('#N/A', 'VLOOKUP(A1,B:C,2,0)', 'found', false)).toBe(true)
    expect(recalcResultKeepsCache('#DIV/0!', 'D5/B5', '', false)).toBe(true)
  })

  it('keeps cached date-function results in 1904 workbooks', () => {
    expect(recalcResultKeepsCache('46329', 'DATE(2026,11,3)', 44867, true, true)).toBe(true)
    expect(recalcResultKeepsCache('46329', 'DATE(2026,11,3)', 44867, true)).toBe(false)
    expect(recalcResultKeepsCache('2', 'A1+1', 1, true, true)).toBe(false)
  })

  it('overlays when the cache has nothing better', () => {
    expect(recalcResultKeepsCache('', aggregate, undefined, false)).toBe(false)
    expect(recalcResultKeepsCache('', aggregate, null, false)).toBe(false)
    expect(recalcResultKeepsCache('#DIV/0!', 'D5/B5', '#NAME?', false)).toBe(false)
    expect(recalcResultKeepsCache('42', 'SUM(A1:A3)', 7, false)).toBe(false)
  })

  it('lets edited workbooks show blank and error results', () => {
    expect(recalcResultKeepsCache('', aggregate, 700, true)).toBe(false)
    expect(recalcResultKeepsCache('#DIV/0!', 'D5/B5', 3.43, true)).toBe(false)
    // Engine failures still keep the cache regardless of edits.
    expect(recalcResultKeepsCache('#NAME?', 'FOO(A1)', 1, true)).toBe(true)
    expect(recalcResultKeepsCache('#ERROR!', undefined, 1, true)).toBe(true)
  })
})

describe('outside-source functions', () => {
  // Pivot3.xlsx, Sheet1!D4 (#N/A without the OLAP connection); Connection.xlsx; the WEBSERVICE
  // and RTD files of the corpus
  const cube = '=CUBEVALUE("xlextdat9 Adventure Works DW Adventure Works",$A4,D$1)'

  it('an outside-source formula keeps the file value, an error value included', () => {
    expect(formulaCellKeepsCache({ formula: cube, value: '#N/A' })).toBe(true)
    expect(formulaCellKeepsCache({ formula: cube, value: 351 })).toBe(true)
    expect(formulaCellKeepsCache({ formula: '=WEBSERVICE(A1)', value: '<xml/>' })).toBe(true)
    expect(formulaCellKeepsCache({ formula: '=RTD("prog.id",,"x")*2', value: 4 })).toBe(true)
    expect(
      formulaCellKeepsCache({ formula: '=IFERROR(_xlfn.CUBEMEMBER("c","m"),0)', value: 0 }),
    ).toBe(true)
    // nothing in the file: the engine answers Excel's error for the missing source
    expect(formulaCellKeepsCache({ formula: cube, value: null })).toBe(false)
    // a text that only names the function is no call
    expect(formulaCellKeepsCache({ formula: '="CUBEVALUE"&A1', value: '#N/A' })).toBe(false)
  })

  it('an edit elsewhere never replaces an outside-source value', () => {
    expect(recalcResultKeepsCache('#N/A', cube, 351, true)).toBe(true)
    expect(recalcResultKeepsCache('#VALUE!', '=WEBSERVICE(A1)', '<xml/>', true)).toBe(true)
    expect(recalcResultKeepsCache('#N/A', cube, '#N/A', true)).toBe(true)
    expect(recalcResultKeepsCache('#N/A', cube, null, true)).toBe(false)
  })
})
