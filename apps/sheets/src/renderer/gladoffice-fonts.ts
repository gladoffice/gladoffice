// SPDX-License-Identifier: Apache-2.0
/**
 * GladOffice fonts in cells (docs/spec/fonts.md, Sheets). Canvas text never starts a font
 * download, so the faces a cell needs are loaded before it paints: when a workbook's
 * range is read, and when a font is picked. Only the files the characters need load.
 * Loaded on first use, so the font catalogue stays out of the first-open bundle.
 */
import { HOSTED, ensureFont } from '@gladoffice/fonts'
import { loadCellFontAlias } from './cell-font-fallback'

/** A family a cell draws, at its weight, with the text it draws. */
export interface CellFontUse {
  family: string
  bold: boolean
  text: string
}

/**
 * Loads the GladOffice families among `uses`, each weight once, for all their characters,
 * and the grid's alias faces of every family among them (cell-font-fallback.ts).
 */
export async function loadCellFonts(uses: Iterable<CellFontUse>): Promise<void> {
  const faces = new Map<string, { family: string; weight: number; chars: Set<string> }>()
  const aliases = new Map<string, Promise<unknown>>()
  for (const { family, bold, text } of uses) {
    if (!aliases.has(family)) aliases.set(family, loadCellFontAlias(family))
    if (!HOSTED[family]) continue
    const weight = bold ? 700 : 400
    const key = `${weight} ${family}`
    let face = faces.get(key)
    if (!face) faces.set(key, (face = { family, weight, chars: new Set() }))
    for (const char of text) face.chars.add(char)
  }
  await Promise.all([
    ...aliases.values(),
    ...[...faces.values()].map(({ family, weight, chars }) =>
      ensureFont(family, weight, chars.size ? [...chars].join('') : undefined),
    ),
  ])
}

interface RangeCell {
  value: unknown
  styleIndex?: number | undefined
  rich?: readonly { text: string; family?: string | undefined; bold: boolean }[] | undefined
}

/** The families a read range draws: each cell's style (or rich run), weight and text. */
export function rangeFontUses(
  result: { cells: readonly RangeCell[] },
  styles: readonly { fontFamily?: string | undefined; bold: boolean }[],
): CellFontUse[] {
  const uses: CellFontUse[] = []
  for (const cell of result.cells) {
    const style = styles[cell.styleIndex ?? 0]
    const family = style?.fontFamily
    if (cell.rich?.length) {
      for (const run of cell.rich) {
        const runFamily = run.family ?? family
        if (runFamily) uses.push({ family: runFamily, bold: run.bold, text: run.text })
      }
    } else if (family) {
      const text = cell.value === null || cell.value === undefined ? '' : String(cell.value)
      uses.push({ family, bold: style.bold, text })
    }
  }
  return uses
}
