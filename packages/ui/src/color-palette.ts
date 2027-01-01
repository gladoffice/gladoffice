// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice. Moved from color-picker.tsx so React-free code (the Svelte
// controls, packages/docs-core) can import the palette (@gladoffice/ui/color-palette).
/** One named palette entry; `name` is the English color name (tooltip fallback). */
export interface ColorSwatch {
  name: string
  hex: string
}

/** Office theme colors (top row of the Word-style picker). */
export const THEME_COLORS: readonly ColorSwatch[] = [
  { name: 'White', hex: 'FFFFFF' },
  { name: 'Black', hex: '000000' },
  { name: 'Light Gray', hex: 'E7E6E6' },
  { name: 'Blue Gray', hex: '0E2841' },
  { name: 'Blue', hex: '156082' },
  { name: 'Orange', hex: 'E97132' },
  { name: 'Green', hex: '196B24' },
  { name: 'Sky Blue', hex: '0F9ED5' },
  { name: 'Purple', hex: 'A02B93' },
  { name: 'Light Green', hex: '4EA72E' },
]

/** 5 tint/shade rows under the theme colors, one column per theme color. */
export const THEME_COLOR_SHADES: readonly (readonly string[])[] = [
  [
    'F2F2F2',
    '7F7F7F',
    'D0CECE',
    'DDEBF7',
    'DDEBF7',
    'FCE4D6',
    'E2F0D9',
    'DDEBF7',
    'E4DFEC',
    'E2F0D9',
  ],
  [
    'D9D9D9',
    '595959',
    'AEAAAA',
    'BDD7EE',
    '9DC3E6',
    'F8CBAD',
    'C6E0B4',
    '9DC3E6',
    'D9E1F2',
    'C6E0B4',
  ],
  [
    'BFBFBF',
    '3F3F3F',
    '757171',
    '8EA9DB',
    '5B9BD5',
    'F4B084',
    'A9D18E',
    '5B9BD5',
    'B4C6E7',
    'A9D18E',
  ],
  [
    'A6A6A6',
    '262626',
    '3A3838',
    '4472C4',
    '2E75B6',
    'C65911',
    '70AD47',
    '00B0F0',
    '8064A2',
    '70AD47',
  ],
  [
    '808080',
    '0D0D0D',
    '171616',
    '203864',
    '1F4E78',
    '843C0C',
    '375623',
    '0070C0',
    '5B315E',
    '385723',
  ],
]

/** Word standard colors (bottom row). */
export const STANDARD_COLORS: readonly ColorSwatch[] = [
  { name: 'Dark Red', hex: 'C00000' },
  { name: 'Red', hex: 'FF0000' },
  { name: 'Orange', hex: 'FFC000' },
  { name: 'Yellow', hex: 'FFFF00' },
  { name: 'Light Green', hex: '92D050' },
  { name: 'Green', hex: '00B050' },
  { name: 'Light Blue', hex: '00B0F0' },
  { name: 'Blue', hex: '0070C0' },
  { name: 'Dark Blue', hex: '002060' },
  { name: 'Purple', hex: '7030A0' },
]

/** A swatch value as the pickers compare and emit it: `#RRGGBB` in upper case. */
export const normalizeSwatchHex = (hex: string): string => `#${hex.replace(/^#/, '').toUpperCase()}`

/**
 * The roving focus of the Word-style palette grid (the Svelte and React pickers): where a
 * key moves from row `r`, column `c`, given each row's length, or null for any other key.
 * Arrows wrap across rows and around the grid; the column stays inside a shorter row.
 * Right to left the columns are mirrored, the order of the rows is not.
 */
export function swatchGridMove(
  key: string,
  r: number,
  c: number,
  rowLengths: readonly number[],
  rtl = false,
): [number, number] | null {
  const rows = rowLengths.length
  const len = (i: number): number => rowLengths[i] ?? 0
  let nr = r
  let nc = c
  const mirrored: Record<string, string> = { ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' }
  switch ((rtl && mirrored[key]) || key) {
    case 'ArrowRight':
      nc += 1
      if (nc >= len(r)) {
        nr = (r + 1) % rows
        nc = 0
      }
      break
    case 'ArrowLeft':
      nc -= 1
      if (nc < 0) {
        nr = (r + rows - 1) % rows
        nc = len(nr) - 1
      }
      break
    case 'ArrowDown':
      nr = (r + 1) % rows
      break
    case 'ArrowUp':
      nr = (r + rows - 1) % rows
      break
    case 'Home':
      nc = 0
      break
    case 'End':
      nc = len(r) - 1
      break
    default:
      return null
  }
  return [nr, Math.min(nc, len(nr) - 1)]
}
