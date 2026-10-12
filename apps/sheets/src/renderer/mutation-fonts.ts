// SPDX-License-Identifier: Apache-2.0
/**
 * Loads the GladOffice fonts a cell gets from an edit (docs/spec/fonts.md, Sheets). Paste,
 * AI edits, the format painter and their undo and redo all end in
 * `SetRangeValuesMutation`, whose cells carry a style (inline, or an id into the
 * workbook's styles) and rich text runs. When one names a family, the cell as it now
 * stands gives the family, weight and text to load; `font-load-redraw.ts` redraws once
 * the files arrive. `gladoffice-fonts.ts` and the font catalogue load only then.
 */
import {
  ICommandService,
  IUniverInstanceService,
  ObjectMatrix,
  type ICellData,
  type IObjectMatrixPrimitiveType,
  type IStyleData,
  type Nullable,
  type Workbook,
} from '@univerjs/core'
import { SetRangeValuesMutation, type ISetRangeValuesMutationParams } from '@univerjs/sheets'
import type { CellFontUse } from './gladoffice-fonts'
import type { UniverRuntime } from './univer-state'

type StyleOf = (s: ICellData['s']) => Nullable<IStyleData>

/** The family a CSS font list draws first, unquoted: `"Lobster Two", cursive`. */
const firstFamily = (ff: Nullable<string>): string | undefined =>
  ff
    ?.split(',', 1)[0]!
    .trim()
    .replace(/^["']|["']$/g, '') || undefined

function namesFamily(cell: ICellData, styleOf: StyleOf): boolean {
  return !!styleOf(cell.s)?.ff || !!cell.p?.body?.textRuns?.some((run) => run.ts?.ff)
}

/** The family, weight and text of a cell and of each of its rich runs. */
function cellFontUses(cell: ICellData, styleOf: StyleOf, uses: CellFontUse[]): void {
  const style = styleOf(cell.s)
  const family = firstFamily(style?.ff)
  const bold = style?.bl === 1
  const body = cell.p?.body
  if (body?.textRuns?.length) {
    for (const run of body.textRuns) {
      const runFamily = firstFamily(run.ts?.ff) ?? family
      const text = body.dataStream.slice(run.st, run.ed)
      if (runFamily) uses.push({ family: runFamily, bold: (run.ts?.bl ?? style?.bl) === 1, text })
    }
  } else if (family) {
    const text = cell.v ?? body?.dataStream.replace(/\r\n$/, '') ?? ''
    uses.push({ family, bold, text: String(text) })
  }
}

/**
 * The fonts a `SetRangeValuesMutation` brings in: for each cell it gives a family,
 * the cell as it now stands (`current`), since a style-only change carries no text.
 */
export function mutationFontUses(
  cellValue: IObjectMatrixPrimitiveType<Nullable<ICellData>>,
  current: (row: number, col: number) => Nullable<ICellData>,
  styleOf: StyleOf,
): CellFontUse[] {
  const uses: CellFontUse[] = []
  new ObjectMatrix(cellValue).forValue((row, col, cell) => {
    if (cell && namesFamily(cell, styleOf)) cellFontUses(current(row, col) ?? cell, styleOf, uses)
  })
  return uses
}

/** Loads the fonts each executed `SetRangeValuesMutation` brings in. Returns the disposer. */
export function installMutationFontLoads(runtime: UniverRuntime): () => void {
  const injector = runtime.univer.__getInjector()
  const units = injector.get(IUniverInstanceService)
  const listener = injector.get(ICommandService).onCommandExecuted((command) => {
    if (command.id !== SetRangeValuesMutation.id) return
    const { unitId, subUnitId, cellValue } = command.params as ISetRangeValuesMutationParams
    const workbook = units.getUnit<Workbook>(unitId)
    const sheet = workbook?.getSheetBySheetId(subUnitId)
    if (!cellValue || !workbook || !sheet) return
    const styles = workbook.getStyles()
    const uses = mutationFontUses(
      cellValue,
      (row, col) => sheet.getCellRaw(row, col),
      (s) => (typeof s === 'string' ? styles.get(s) : s),
    )
    if (!uses.length) return
    import('./gladoffice-fonts')
      .then(({ loadCellFonts }) => loadCellFonts(uses))
      .catch(() => {
        // offline: the cells draw in the fallback face and redraw if the font arrives
      })
  })
  return () => listener.dispose()
}
