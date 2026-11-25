// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, describe, expect, it } from 'vitest'

import { installSupportedFunctionProbe } from '../src/renderer/function-registry-probe'
import {
  engineResultKeepsCache,
  formulaCellKeepsCache,
  formulaKeepsCache,
  hasUsableCachedValue,
  recalcResultKeepsCache,
  setSupportedFunctionProbe,
} from '../src/renderer/univer-sync'
import type { UniverRuntime } from '../src/renderer/univer-state'

// A stand-in for the live Univer registry: the functions the engine ships.
const ENGINE_FUNCTIONS = new Set([
  'SUM',
  'IF',
  'IFERROR',
  'ISERROR',
  'IFNA',
  'IFS',
  'CHOOSE',
  'LOG10',
  'CONCAT',
  'FILTER',
  'INDEX',
  'MATCH',
  'TRUE',
])

afterEach(() => {
  setSupportedFunctionProbe(null)
})

describe('formulaKeepsCache with the engine registry probe', () => {
  const install = (): void => {
    setSupportedFunctionProbe({ ready: () => true, supports: (name) => ENGINE_FUNCTIONS.has(name) })
  }

  it('keeps the cache for a bare unsupported call', () => {
    install()
    expect(formulaKeepsCache('FOOBARFN(A1)')).toBe(true)
  })

  it('keeps the cache when the unsupported call is wrapped in an error guard', () => {
    install()
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)')).toBe(true)
    expect(formulaKeepsCache('IF(ISERROR(FOOBARFN(A1)),"n/a",FOOBARFN(A1))')).toBe(true)
    expect(formulaKeepsCache('IFNA(FOOBARFN(A1),"")')).toBe(true)
    expect(formulaKeepsCache('IFS(ISERROR(FOOBARFN(A1)),0,TRUE(),FOOBARFN(A1))')).toBe(true)
    expect(formulaKeepsCache('CHOOSE(1,FOOBARFN(A1),0)')).toBe(true)
  })

  it('looks the function up by its plain name behind the _xlfn. marker', () => {
    install()
    expect(formulaKeepsCache('IFERROR(_xlfn.FOOBARFN(A1),0)')).toBe(true)
    expect(formulaKeepsCache('_xlfn.CONCAT(A1,_xlfn._xlws.FILTER(B:B,C:C))')).toBe(false)
  })

  it('does not count function names inside string literals', () => {
    install()
    expect(formulaKeepsCache('CONCAT("FOOBARFN(",A1,")")')).toBe(false)
    expect(formulaKeepsCache('IF(A1="FOOBARFN(x)",1,0)')).toBe(false)
  })

  it('recalculates formulas built only of supported functions', () => {
    install()
    expect(formulaKeepsCache('IFERROR(SUM(A1:A2),0)')).toBe(false)
    expect(formulaKeepsCache('IF(ISERROR(INDEX(A:A,MATCH(B1,C:C,0))),"",1)')).toBe(false)
    expect(formulaKeepsCache('sum(A1:A5)')).toBe(false)
  })

  it('treats sheet and cell references as references, not calls', () => {
    install()
    expect(formulaKeepsCache('Sheet1!A1+LOG10(A1)')).toBe(false)
    expect(formulaKeepsCache("SUM('Data (2024)'!A1:A3)")).toBe(false)
  })

  it('has nothing to keep without a cached value, so the engine gets the formula', () => {
    install()
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)', false)).toBe(false)
    expect(formulaKeepsCache('FOOBARFN(A1)', false)).toBe(false)
    // The pre-existing classes keep the cell cache-only regardless.
    expect(formulaKeepsCache('IFERROR(__xludf.DUMMYFUNCTION("X"),0)', false)).toBe(true)
    expect(formulaKeepsCache('DOLLAR(A1)', false)).toBe(true)
    expect(formulaKeepsCache('A1*TaxRate', false)).toBe(true)
  })

  it('assumes every function is supported until a probe is installed', () => {
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)')).toBe(false)
  })

  it('drops memoised verdicts when the probe changes', () => {
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)')).toBe(false)
    install()
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)')).toBe(true)
    setSupportedFunctionProbe({ ready: () => true, supports: () => true })
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)')).toBe(false)
  })

  it('keeps the pre-existing keep-cache classes', () => {
    install()
    expect(formulaKeepsCache('IFERROR(__xludf.DUMMYFUNCTION("""X"""),46235.0)')).toBe(true)
    expect(formulaKeepsCache('NUMBERSTRING(B2,1)')).toBe(true)
    expect(formulaKeepsCache('SUM(Revenue)')).toBe(true)
    expect(formulaKeepsCache('[1]Sheet1!A1*2')).toBe(true)
  })
})

describe('installSupportedFunctionProbe', () => {
  // A stand-in IFunctionService over a mutable executor set.
  const runtimeOver = (executors: Set<string>): UniverRuntime => {
    const functionService = {
      hasExecutor: (name: string) => executors.has(name),
      getExecutors: () => new Map([...executors].map((name) => [name, {}])),
    }
    return {
      univer: { __getInjector: () => ({ get: () => functionService }) },
    } as unknown as UniverRuntime
  }

  it('answers from the live registry', () => {
    const disposable = installSupportedFunctionProbe(
      runtimeOver(new Set(['SUM', 'IFERROR', 'CELL'])),
    )
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)')).toBe(true)
    expect(formulaKeepsCache('IFERROR(SUM(A1:A2),0)')).toBe(false)
    expect(formulaKeepsCache('CELL("filename",A1)')).toBe(false)
    disposable.dispose()
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)')).toBe(false)
  })

  it('assumes support until the builtin batch lands, without memoising', () => {
    // Before the engine plugin's onReady only the app's own executors exist:
    // a non-empty registry that still knows nothing about SUM or IFERROR.
    const executors = new Set(['CELL', 'RATE', 'MINIFS'])
    const disposable = installSupportedFunctionProbe(runtimeOver(executors))
    expect(formulaKeepsCache('IFERROR(SUM(A1:A2),0)')).toBe(false)
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)')).toBe(false)
    for (const name of ['SUM', 'IFERROR', 'IF']) executors.add(name)
    // The same formulas, asked again once the batch has landed: a verdict
    // memoised in the blind window would still say "recompute".
    expect(formulaKeepsCache('IFERROR(FOOBARFN(A1),0)')).toBe(true)
    expect(formulaKeepsCache('IFERROR(SUM(A1:A2),0)')).toBe(false)
    disposable.dispose()
  })
})

describe('hasUsableCachedValue', () => {
  it('accepts numbers, text and booleans, rejects blanks and error literals', () => {
    expect(hasUsableCachedValue(42)).toBe(true)
    expect(hasUsableCachedValue(0)).toBe(true)
    expect(hasUsableCachedValue('hello')).toBe(true)
    expect(hasUsableCachedValue('')).toBe(true)
    expect(hasUsableCachedValue(false)).toBe(true)
    expect(hasUsableCachedValue(null)).toBe(false)
    expect(hasUsableCachedValue(undefined)).toBe(false)
    expect(hasUsableCachedValue('#NAME?')).toBe(false)
    expect(hasUsableCachedValue('#N/A')).toBe(false)
  })

  it("rejects IronCalc's #ERROR! left behind by an earlier save", () => {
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
    expect(recalcResultKeepsCache('#DIV/0!', 'D5/B5', '#N/A', false)).toBe(false)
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
