// SPDX-License-Identifier: Apache-2.0
/** The hex dump's rows and the window of them on screen (docs/spec/conversions.md, Unknown files). */

export const ROW_BYTES = 16
/** each row's height in CSS pixels; the dump's font size fits it */
export const ROW_HEIGHT = 20
/**
 * The tallest scroll area the dump makes, under every browser's own limit for an
 * element's height; a longer file scrolls through it proportionally.
 */
export const MAX_SCROLL_HEIGHT = 8_000_000
/** rows rendered above and below the visible ones */
const OVERSCAN = 4

/** the file's bytes, or those bytes with the edits over them */
export interface Bytes {
  readonly length: number
  subarray(start: number, end: number): Uint8Array
}

interface Row {
  offset: string
  hex: string
  ascii: string
}

const HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0'))

/** the row starting at row `index`: offset, 16 bytes in hex (a gap after 8), and ASCII with `.` for the rest */
export function row(bytes: Bytes, index: number): Row {
  const start = index * ROW_BYTES
  const slice = bytes.subarray(start, start + ROW_BYTES)
  let hex = ''
  let ascii = ''
  for (let column = 0; column < ROW_BYTES; column++) {
    if (column) hex += column === 8 ? '  ' : ' '
    const byte = slice[column]
    hex += byte === undefined ? '  ' : HEX[byte]
    if (byte !== undefined) ascii += byte >= 0x20 && byte < 0x7f ? String.fromCharCode(byte) : '.'
  }
  const digits = bytes.length > 0xffffffff ? 12 : 8
  return { offset: start.toString(16).padStart(digits, '0'), hex, ascii }
}

/** where a column's first digit stands in a row's hex, in characters */
export const digitAt = (column: number) => column * 3 + (column < 8 ? 0 : 1)

/** the column under a character of a row's hex; a gap belongs to the byte before it */
export const columnAt = (character: number) =>
  Math.min(ROW_BYTES - 1, Math.max(0, Math.floor((character < 24 ? character : character - 1) / 3)))

export const rowCount = (size: number) => Math.ceil(size / ROW_BYTES)

/** the scroll area's height for `rows` rows */
export const scrollHeight = (rows: number) => Math.min(rows * ROW_HEIGHT, MAX_SCROLL_HEIGHT)

/**
 * The rows to render for a scroll position: the first one, how many, and where the block
 * sits in the scroll area. When the file is taller than the scroll area, scrolling moves
 * through it proportionally.
 */
export function visibleRows(
  scrollTop: number,
  viewport: number,
  rows: number,
): { first: number; count: number; top: number } {
  const height = scrollHeight(rows)
  const room = Math.max(0, height - viewport)
  const content = Math.max(0, rows * ROW_HEIGHT - viewport)
  const ratio = room > 0 ? content / room : 1
  const position = Math.min(Math.max(0, scrollTop), room) * ratio
  const exact = Math.floor(position / ROW_HEIGHT)
  const first = Math.max(0, exact - OVERSCAN)
  const last = Math.min(rows, exact + Math.ceil(viewport / ROW_HEIGHT) + 1 + OVERSCAN)
  // the block follows the scroll position: its first visible row lines up with the top
  const top = Math.min(Math.max(0, scrollTop), room) - (position - first * ROW_HEIGHT)
  return { first, count: Math.max(0, last - first), top }
}

/** how far one row moves the scroll area, given the proportional scrolling above */
export function rowStep(rows: number, viewport: number): number {
  const room = Math.max(0, scrollHeight(rows) - viewport)
  const content = Math.max(0, rows * ROW_HEIGHT - viewport)
  return content > 0 && room > 0 ? (ROW_HEIGHT * room) / content : ROW_HEIGHT
}
