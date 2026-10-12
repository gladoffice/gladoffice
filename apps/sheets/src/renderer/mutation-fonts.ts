// SPDX-License-Identifier: Apache-2.0
/**
 * Loads the GladOffice fonts a cell gets from an edit (docs/spec/fonts.md, Sheets). Paste,
 * AI edits, the format painter and their undo and redo all end in
 * `SetRangeValuesMutation`, whose cells carry a style (inline, or an id into the
 * workbook's styles) and rich text runs. When one sets a family or a weight, the cell
 * as it now stands (its composed style: cell, row, column, workbook default) gives the
 * family, weight and text to load; `font-load-redraw.ts` redraws once the files
 * arrive. `gladoffice-fonts.ts` and the font catalogue load only when a family applies.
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
/** A cell as it now stands, with its composed style. */
type Current = { cell: Nullable<ICellData>; style: Nullable<IStyleData> }

/** The family a CSS font list draws first, unquoted: `"Lobster Two", cursive`. */
const firstFamily = (ff: Nullable<string>): string | undefined =>
  ff
    ?.split(',', 1)[0]!
    .trim()
    .replace(/^["']|["']$/g, '') || undefined

/** Does the change set a family or a weight, on the cell or on one of its rich runs? */
function setsFont(cell: ICellData, styleOf: StyleOf): boolean {
  const style = styleOf(cell.s)
  return (
    !!style?.ff ||
    style?.bl != null ||
    !!cell.p?.body?.textRuns?.some((run) => run.ts?.ff || run.ts?.bl != null)
  )
}

/** The family, weight and text of a cell and of each of its rich runs. */
function cellFontUses(cell: ICellData, style: Nullable<IStyleData>, uses: CellFontUse[]): void {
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
 * The fonts a `SetRangeValuesMutation` brings in: for each cell it sets a family or a
 * weight on, the cell as it now stands (`current`), since a style-only change carries
 * no text and a weight-only change no family.
 */
export function mutationFontUses(
  cellValue: IObjectMatrixPrimitiveType<Nullable<ICellData>>,
  current: (row: number, col: number) => Current | undefined,
  styleOf: StyleOf,
): CellFontUse[] {
  const uses: CellFontUse[] = []
  new ObjectMatrix(cellValue).forValue((row, col, cell) => {
    if (!cell || !setsFont(cell, styleOf)) return
    const now = current(row, col)
    if (now) cellFontUses(now.cell ?? cell, now.style, uses)
    else cellFontUses(cell, styleOf(cell.s), uses)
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
      (row, col) => ({
        cell: sheet.getCellRaw(row, col),
        style: sheet.getComposedCellStyle(row, col),
      }),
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
