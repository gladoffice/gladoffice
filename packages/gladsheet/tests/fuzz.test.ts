// SPDX-License-Identifier: Apache-2.0
// Random formulas through the near-relative encoder: decoding gives the A1 text back, or the
// writer keeps the A1 text (`gs-abs`); and through the cell line of a .gst.
import { describe, expect, it } from 'vitest'
import { encodeFormula, fromRelative } from '../src/formula'
import { cellText, parseCellText } from '../src/gst'

function rng(seed: number) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

type Piece = (r: () => number, row: number) => string
const near = (r: () => number, row: number, span: number) =>
  Math.max(1, row + Math.floor(r() * (2 * span + 1)) - span)
const PIECES: Piece[] = [
  (r, row) => `${'ABCDEFZ'[Math.floor(r() * 7)]}${near(r, row, 10)}`,
  (r, row) => `$B$${near(r, row, 2)}`,
  (_, row) => `C$${Math.max(1, row - 1)}+$C${row}`,
  (r, row) => `SUM(D${near(r, row, 12)}:D${row + Math.floor(r() * 12)})`,
  (_, row) => `${Math.max(1, row - 1)}:${row + 1}`,
  () => 'Orders!E5',
  () => "'Q1 data'!$A$1:B9",
  () => '"E5 @-1 A1"',
  () => 'Table1[[#This Row],[Amount]]',
  () => 'Table1[@Qty]',
  () => 'LOG10(2)',
  () => 'A:B',
  () => '_xlfn.XLOOKUP(1,A:A,B:B)',
  () => 'TRUE',
  () => '#REF!',
  () => 'Name1',
  () => 'a5',
  () => '@',
  () => 'E@',
  () => '1E5',
  () => 'Sheet1:Sheet3!A1',
]
const OPS = ['+', '*', ',', ' & ', '-']

describe('fuzz', () => {
  it('the relative encoder gives the formula back or keeps its A1 text', () => {
    const r = rng(42)
    let relative = 0
    for (let i = 0; i < 4000; i++) {
      const row = 1 + Math.floor(r() * 40)
      const n = 1 + Math.floor(r() * 5)
      const op = OPS[Math.floor(r() * OPS.length)]!
      const f = Array.from({ length: n }, () =>
        PIECES[Math.floor(r() * PIECES.length)]!(r, row),
      ).join(op)
      const e = encodeFormula(f, row)
      if (e.abs) expect(e.text).toBe(f)
      else {
        expect(fromRelative(e.text, row), `${f} @${row}`).toBe(f)
        if (e.text !== f) relative++
      }
      const cell = parseCellText(
        cellText({ col: 4, attrs: {}, fattrs: {}, kind: 'f', val: e.text }),
      )
      expect(cell?.val, f).toBe(e.text)
    }
    expect(relative).toBeGreaterThan(1000)
  })
})
