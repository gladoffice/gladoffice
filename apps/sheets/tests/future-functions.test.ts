// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { describe, expect, it } from 'vitest'

import {
  spillsDynamicArray,
  withFutureFunctionMarkers,
} from '@gladoffice/xlsx-gateway/gateway/future-functions'
import { dynamicArrayMetadata } from '@gladoffice/xlsx-gateway/glad/dynamic-array-metadata'

describe('withFutureFunctionMarkers', () => {
  it('prefixes future functions for storage', () => {
    expect(withFutureFunctionMarkers('MINIFS(C7:C10,C7:C10,">0")')).toBe(
      '_xlfn.MINIFS(C7:C10,C7:C10,">0")',
    )
    expect(withFutureFunctionMarkers('IFS(A1>0,STDEV.P(B:B),TRUE,0)')).toBe(
      '_xlfn.IFS(A1>0,_xlfn.STDEV.P(B:B),TRUE,0)',
    )
  })

  it('marks worksheet-scope dynamic-array functions with _xlws', () => {
    expect(withFutureFunctionMarkers('SORT(FILTER(A:A,B:B>0))')).toBe(
      '_xlfn._xlws.SORT(_xlfn._xlws.FILTER(A:A,B:B>0))',
    )
  })

  it('canonicalizes lowercase and mixed-case calls', () => {
    expect(withFutureFunctionMarkers('minifs(A:A,A:A,">0")')).toBe('_xlfn.MINIFS(A:A,A:A,">0")')
    expect(withFutureFunctionMarkers('XLookup(1,A:A,B:B)')).toBe('_xlfn.XLOOKUP(1,A:A,B:B)')
    expect(withFutureFunctionMarkers('sum(A1:A3)')).toBe('sum(A1:A3)')
  })

  it('prefixes the Microsoft 365 regex and aggregation functions', () => {
    expect(
      withFutureFunctionMarkers('IF(REGEXTEST(A1,"^[0-9]+$"),REGEXREPLACE(A1,"0","o"),"")'),
    ).toBe('IF(_xlfn.REGEXTEST(A1,"^[0-9]+$"),_xlfn.REGEXREPLACE(A1,"0","o"),"")')
    expect(withFutureFunctionMarkers('PERCENTOF(B2:B3,B2:B9)')).toBe('_xlfn.PERCENTOF(B2:B3,B2:B9)')
    expect(spillsDynamicArray('REGEXEXTRACT(A1,"[0-9]+",1)')).toBe(true)
  })

  it('restores the implicit-intersection and spill storage forms', () => {
    expect(withFutureFunctionMarkers('SINGLE(A:A)+SUM(ANCHORARRAY(C3))')).toBe(
      '_xlfn.SINGLE(A:A)+SUM(_xlfn.ANCHORARRAY(C3))',
    )
  })

  it('leaves classic functions, strings, and existing markers alone', () => {
    expect(withFutureFunctionMarkers('SUM(A1:A3)+IF(B1,1,0)')).toBe('SUM(A1:A3)+IF(B1,1,0)')
    expect(withFutureFunctionMarkers('CONCATENATE("MINIFS(",A1,")")')).toBe(
      'CONCATENATE("MINIFS(",A1,")")',
    )
    expect(withFutureFunctionMarkers('_xlfn.MINIFS(A:A,A:A,">0")')).toBe(
      '_xlfn.MINIFS(A:A,A:A,">0")',
    )
  })

  // docs/spec/editors/spreadsheet.md, Formula functions the headless engine adds
  it('marks REGEXTEST and keeps HYPERLINK, FORECAST and SUMPRODUCT classic', () => {
    expect(withFutureFunctionMarkers('REGEXTEST(A1,"^b")')).toBe('_xlfn.REGEXTEST(A1,"^b")')
    expect(withFutureFunctionMarkers('REGEXREPLACE(A1,"a","b")&REGEXEXTRACT(A1,"a")')).toBe(
      '_xlfn.REGEXREPLACE(A1,"a","b")&_xlfn.REGEXEXTRACT(A1,"a")',
    )
    expect(
      withFutureFunctionMarkers('HYPERLINK("https://x")&FORECAST(1,B1:B3,A1:A3)+SUMPRODUCT(A1:A3)'),
    ).toBe('HYPERLINK("https://x")&FORECAST(1,B1:B3,A1:A3)+SUMPRODUCT(A1:A3)')
    expect(withFutureFunctionMarkers('FORECAST.LINEAR(1,B1:B3,A1:A3)')).toBe(
      '_xlfn.FORECAST.LINEAR(1,B1:B3,A1:A3)',
    )
  })
})

describe('spillsDynamicArray', () => {
  it('recognises spill functions at any depth, in any case, with or without markers', () => {
    expect(spillsDynamicArray('FILTER(A:A,B:B>0)')).toBe(true)
    expect(spillsDynamicArray('IFERROR(sort(unique(A1:A9)),"")')).toBe(true)
    expect(spillsDynamicArray('_xlfn._xlws.FILTER(A:A,B:B)')).toBe(true)
    expect(spillsDynamicArray('SUM(FILTER(A:A,B:B>0))')).toBe(true)
  })

  it('leaves scalar formulas and string literals alone', () => {
    expect(spillsDynamicArray('SUM(A1:A3)+XLOOKUP(1,A:A,B:B)')).toBe(false)
    expect(spillsDynamicArray('CONCAT("FILTER(",A1,")")')).toBe(false)
  })

  // docs/spec/editors/spreadsheet.md, Formula functions the headless engine adds
  it('marks a REGEXTEST over a range or an array as a dynamic array', () => {
    expect(spillsDynamicArray('REGEXTEST(A1:A2,"^a")')).toBe(true)
    expect(spillsDynamicArray('_xlfn.REGEXTEST(A1,{"^a";"^b"})')).toBe(true)
    expect(spillsDynamicArray('REGEXTEST(A1,"^a{2}:")')).toBe(false)
    expect(spillsDynamicArray('REGEXTEST(A1,"^a")')).toBe(false)
  })

  it('marks a regular expression over a spill reference, and REGEXEXTRACT returning several matches or groups', () => {
    expect(spillsDynamicArray('REGEXTEST(A1#,"a")')).toBe(true)
    expect(spillsDynamicArray('_xlfn.REGEXTEST(_xlfn.ANCHORARRAY(A1),"a")')).toBe(true)
    expect(spillsDynamicArray('REGEXEXTRACT("a b","[a-z]",1)')).toBe(true)
    expect(spillsDynamicArray('REGEXEXTRACT("a b","[a-z]",B1)')).toBe(true)
    expect(spillsDynamicArray('REGEXEXTRACT("a b","[a-z]",0)')).toBe(false)
    // 2: the capture groups of the first match, one per column
    expect(spillsDynamicArray('REGEXEXTRACT("a b","([a-z]) ([a-z])",2)')).toBe(true)
    expect(spillsDynamicArray('REGEXEXTRACT("a b","[a-z]")')).toBe(false)
    expect(spillsDynamicArray('REGEXTEST(A1,"#")')).toBe(false)
    expect(spillsDynamicArray('REGEXTEST(IFERROR(A1,#N/A),"a")')).toBe(false)
  })

  it('marks a regular expression over a name, which a LET or the workbook may bind to a range', () => {
    expect(spillsDynamicArray('LET(r,A1:A3,REGEXTEST(r,"a"))')).toBe(true)
    expect(spillsDynamicArray('_xlfn.LET(_xlpm.r,A1:A3,_xlfn.REGEXTEST(_xlpm.r,"a"))')).toBe(true)
    expect(spillsDynamicArray('REGEXTEST(MyRange,"a")')).toBe(true)
    expect(spillsDynamicArray('REGEXTEST(\'My Sheet\'!B2,"a",TRUE)')).toBe(false)
    expect(spillsDynamicArray('REGEXTEST($A$1,"a",1E+0)')).toBe(false)
  })

  it('reads a regular expression over a call by what the call returns', () => {
    // a function that may return a reference or an array: spills
    expect(spillsDynamicArray('REGEXTEST(OFFSET(A1,0,0,2,1),"a")')).toBe(true)
    expect(spillsDynamicArray('REGEXTEST(INDIRECT("A1:A2"),"a")')).toBe(true)
    expect(spillsDynamicArray('REGEXTEST(_xlfn.SEQUENCE(2),"1")')).toBe(true)
    expect(spillsDynamicArray('REGEXTEST(MYUDF(A1),"a")')).toBe(true)
    expect(spillsDynamicArray('REGEXTEST(UPPER(A1:A2),"A")')).toBe(true)
    expect(spillsDynamicArray('REGEXTEST(IF(B1,A1:A2,""),"a")')).toBe(true)
    expect(spillsDynamicArray('REGEXTEST(IF(B1,A1,""),"a")')).toBe(false)
    // a function that always returns one value: does not
    expect(spillsDynamicArray('REGEXTEST(SUM(A1:A2),"^3$")')).toBe(false)
    expect(spillsDynamicArray('REGEXTEST(TEXTJOIN(",",TRUE,A1:A9),"a")')).toBe(false)
    expect(spillsDynamicArray('REGEXTEST(UPPER(A1),"A")')).toBe(false)
    expect(spillsDynamicArray('REGEXTEST(A1&COUNTA(B:B),"a")')).toBe(false)
  })

  it('reads TEXTJOIN as an array when its ignore_empty is one', () => {
    // ignore_empty takes one value, so an array there lifts the whole call
    expect(spillsDynamicArray('REGEXTEST(TEXTJOIN(",",{TRUE;FALSE},"a","","b"),",,")')).toBe(true)
    // the delimiter may be a list Excel cycles through: still one value
    expect(spillsDynamicArray('REGEXTEST(TEXTJOIN(A1:B1,TRUE,"a","b","c"),"/")')).toBe(false)
    expect(spillsDynamicArray('REGEXTEST(TEXTJOIN({",","/"},TRUE,"a","b","c"),"/")')).toBe(false)
    // its texts may be ranges: still one value
    expect(spillsDynamicArray('REGEXTEST(TEXTJOIN(",",TRUE,A1:A9,{1,2}),"a")')).toBe(false)
  })
})

// the planner's spill anchor record comes from the one metadata reader (Codex review 14)
describe('dynamicArrayMetadata', () => {
  const part = (types: string[], records: number[]) =>
    `<metadata xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:xda="http://schemas.microsoft.com/office/spreadsheetml/2017/dynamicarray"><metadataTypes count="${types.length}">${types
      .map((n) => `<metadataType name="${n}" minSupportedVersion="120000"/>`)
      .join(
        '',
      )}</metadataTypes><futureMetadata name="XLDAPR" count="1"><bk><extLst><ext uri="{bdbb8cdc-fa1e-496e-a857-3c3f30c029c3}"><xda:dynamicArrayProperties fDynamic="1" fCollapsed="0"/></ext></extLst></bk></futureMetadata><cellMetadata count="${records.length}">${records
      .map((t) => `<bk><rc t="${t}" v="0"/></bk>`)
      .join('')}</cellMetadata></metadata>`
  const first = (xml: string) => dynamicArrayMetadata(xml, 'xl/metadata.xml').first

  it('finds the record that points at XLDAPR wherever the type sits', () => {
    expect(first(part(['XLDAPR'], [1]))).toBe(1)
    expect(first(part(['XLRICHVALUE', 'XLDAPR'], [1, 2]))).toBe(2)
    expect(first(part(['XLRICHVALUE', 'XLDAPR'], [2]))).toBe(1)
  })

  it('has none when XLDAPR is absent or has no cell record', () => {
    expect(first(part(['XLRICHVALUE'], [1]))).toBeNull()
    expect(first(part(['XLRICHVALUE', 'XLDAPR'], [1]))).toBeNull()
  })
})
