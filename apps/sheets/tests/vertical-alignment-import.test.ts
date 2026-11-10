// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { VerticalAlign, WrapStrategy } from '@univerjs/core'
import { describe, expect, it } from 'vitest'

import {
  HT_DISTRIBUTED,
  HT_DISTRIBUTED_LAST,
  VT_DISTRIBUTED,
} from '../src/renderer/distributed-align'
import { toUniverStyle } from '../src/renderer/univer-sync'
import type { WorkbookCellStyle } from '../src/shared/desktop-api'

const base: WorkbookCellStyle = {
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  wrapText: false,
  diagonalUp: false,
  diagonalDown: false,
}

describe('toUniverStyle verticalAlignment', () => {
  it('maps the three native values', () => {
    expect(toUniverStyle({ ...base, verticalAlignment: 'top' }).vt).toBe(VerticalAlign.TOP)
    expect(toUniverStyle({ ...base, verticalAlignment: 'center' }).vt).toBe(VerticalAlign.MIDDLE)
    expect(toUniverStyle({ ...base, verticalAlignment: 'bottom' }).vt).toBe(VerticalAlign.BOTTOM)
  })

  it('centres justify like Excel does for a single line', () => {
    expect(toUniverStyle({ ...base, verticalAlignment: 'justify' }).vt).toBe(VerticalAlign.MIDDLE)
  })

  it('keeps vertical distributed for the distributed drawing, which wraps', () => {
    const style = toUniverStyle({ ...base, verticalAlignment: 'distributed' })
    expect(style.vt).toBe(VT_DISTRIBUTED)
    expect(style.tb).toBe(WrapStrategy.WRAP)
  })

  it('maps horizontal distributed and justifyLastLine', () => {
    const plain = toUniverStyle({ ...base, horizontalAlignment: 'distributed', indent: 2 })
    expect(plain.ht).toBe(HT_DISTRIBUTED)
    expect(plain.tb).toBe(WrapStrategy.WRAP)
    expect(plain.pd?.l).toBe(16)
    const last = toUniverStyle({
      ...base,
      horizontalAlignment: 'distributed',
      justifyLastLine: true,
    })
    expect(last.ht).toBe(HT_DISTRIBUTED_LAST)
  })

  it('leaves vt unset when the xf has no vertical alignment', () => {
    expect(toUniverStyle(base)).not.toHaveProperty('vt')
    expect(toUniverStyle({ ...base, verticalAlignment: 'bogus' })).not.toHaveProperty('vt')
  })
})
