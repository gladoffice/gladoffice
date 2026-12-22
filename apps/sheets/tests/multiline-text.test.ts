// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  CellValueType,
  extractPureTextFromCell,
  type ICellData,
  WrapStrategy,
} from '@univerjs/core'
import { describe, expect, it } from 'vitest'

import { installMultilineText, wrappedLinesCell } from '../src/renderer/multiline-text'
import type { UniverRuntime } from '../src/renderer/univer-state'
import { cachedFormulaCellData } from '../src/renderer/univer-sync'

// The cell editor and the live display: cell-writes-live.test.ts.

// A `t="str"` cache whose text carries a literal line break.
const FORMULA = '="\u3000A"&A17&"B\u3002\n\u3000C"'
const CACHE = '\u3000Ax B\u3002\n\u3000C'
const WRAP = { tb: WrapStrategy.WRAP }

describe('wrappedLinesCell', () => {
  it('the cached value alone loses the break at load: Univer strips CR/LF from plain v', () => {
    const cell = cachedFormulaCellData(FORMULA, CACHE)
    expect(cell).toEqual({ f: FORMULA, v: CACHE, t: CellValueType.STRING })
    expect(extractPureTextFromCell(cell)).toBe('\u3000Ax B\u3002\u3000C')
  })

  it('a wrapped formula result gets a paragraph document with the break', () => {
    const cell = cachedFormulaCellData(FORMULA, CACHE)
    const shown = wrappedLinesCell(cell, { tb: WrapStrategy.WRAP, fs: 11 })
    expect(shown?.p?.body?.dataStream).toBe('\u3000Ax B\u3002\r\u3000C\r\n')
    expect(shown?.p?.body?.paragraphs?.map((p) => p.startIndex)).toEqual([6, 9])
    expect(shown?.p?.body?.textRuns?.[0]?.ts).toEqual({ fs: 11 })
    expect(shown?.v).toBe(CACHE)
    expect(extractPureTextFromCell(shown)).toBe('\u3000Ax B\u3002\r\u3000C')
  })

  it('CRLF results render as one break', () => {
    const shown = wrappedLinesCell(
      { f: '=A1&CHAR(13)&CHAR(10)&B1', v: 'a\r\nb', t: CellValueType.STRING },
      WRAP,
    )
    expect(shown?.p?.body?.dataStream).toBe('a\rb\r\n')
  })

  it('leaves non-wrapping, single-line and rich cells alone', () => {
    const multi = { v: 'a\nb', t: CellValueType.STRING }
    expect(wrappedLinesCell(multi, { tb: WrapStrategy.OVERFLOW })).toBe(multi)
    expect(wrappedLinesCell(multi, undefined)).toBe(multi)
    const single = { v: 'ab', t: CellValueType.STRING }
    expect(wrappedLinesCell(single, WRAP)).toBe(single)
    const rich = { ...multi, p: { id: 'd' } as ICellData['p'] }
    expect(wrappedLinesCell(rich, WRAP)).toBe(rich)
    expect(wrappedLinesCell(null, WRAP)).toBeNull()
  })
})

describe('installMultilineText', () => {
  type Handler = (cell: unknown, location: unknown, next: (cell: unknown) => unknown) => unknown

  it('composes the style from the cell in hand instead of re-entering getCell', () => {
    let handler: Handler | undefined
    const service = {
      intercept: (_point: unknown, interceptor: { handler: Handler }) => {
        handler = interceptor.handler
        return { dispose() {} }
      },
      writeCellInterceptor: { intercept: () => () => {} },
    }
    installMultilineText({
      univer: { __getInjector: () => ({ get: () => service }) },
    } as unknown as UniverRuntime)
    const location = {
      row: 3,
      col: 3,
      worksheet: {
        // Runs the CELL_CONTENT chain again: a handler calling it recurses.
        getComposedCellStyle(): never {
          throw new Error('re-entered getCell')
        },
        getComposedCellStyleByCellData: () => WRAP,
      },
    }
    const next = (cell: unknown): unknown => cell
    const error = { f: '=1/0', v: '#DIV/0!', t: CellValueType.STRING }
    expect(handler!(error, location, next)).toBe(error)
    const follower = { si: 'shared-0', v: 'a\nb', t: CellValueType.STRING }
    const shown = handler!(follower, location, next) as ICellData
    expect(shown.p?.body?.dataStream).toBe('a\rb\r\n')
    expect(shown.si).toBe('shared-0')
  })
})
