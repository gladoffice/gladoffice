// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share existing document ink settings with the Svelte Draw tab.
/** per-pen settings the Draw tab remembers (Word keeps pen/highlighter separate) */
export interface InkPenSettings {
  /** hex without '#' */
  color: string
  width: number
}

export const INK_COLORS = [
  '000000',
  'C00000',
  'FF0000',
  'FFC000',
  'FFFF00',
  '92D050',
  '00B050',
  '00B0F0',
  '0070C0',
  '7030A0',
]

export const PEN_WIDTHS = [1, 2, 3.5, 5]
export const HIGHLIGHTER_WIDTHS = [6, 10, 16]
