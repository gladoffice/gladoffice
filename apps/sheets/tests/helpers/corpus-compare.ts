// SPDX-License-Identifier: Apache-2.0
// What a workbook round trip must keep, read back through the engine: every sheet name,
// value and formula, with one cell changed by the edit. Shared by the corpus sweep
// (tests/corpus-roundtrip.test.ts) and the round-trip harness (tools/roundtrip), which
// passes the checked checkout's own schemas.
import type { XlsxWorkerClient } from '@gladoffice/xlsx-wasm'
import type { WorkbookFile } from '../../src/shared/desktop-api'

export const MARKER = 'QZXV marker'
/** cells read per sheet; the rest of a larger sheet is not compared */
const CELL_BUDGET = 400_000
const CHUNK = 50_000

type Cells = Map<string, string>
interface Schema<T> {
  parse(value: unknown): T
}
interface RangeResult {
  cells: Array<{
    row: number
    column: number
    value: unknown
    formula?: string | undefined
    arrayRef?: string | undefined
  }>
}

export interface Snapshot {
  sheets: string[]
  cells: Map<string, Cells>
  truncated: boolean
}

export async function snapshot(
  client: XlsxWorkerClient,
  meta: WorkbookFile,
  rangeSchema: Schema<RangeResult>,
): Promise<Snapshot> {
  const cells = new Map<string, Cells>()
  let truncated = false
  for (const sheet of meta.sheets) {
    const map: Cells = new Map()
    const columns = sheet.columnCount
    const rowsPerChunk = Math.max(1, Math.floor(CHUNK / columns))
    let read = 0
    for (let start = 0; start < sheet.rowCount; start += rowsPerChunk) {
      if (read >= CELL_BUDGET) {
        truncated = true
        break
      }
      const end = Math.min(sheet.rowCount, start + rowsPerChunk) - 1
      const raw = await client.readRange({
        sessionId: meta.sessionId,
        sheetId: sheet.id,
        range: { startRow: start, endRow: end, startColumn: 0, endColumn: columns - 1 },
      })
      const range = rangeSchema.parse(raw)
      read += (end - start + 1) * columns
      for (const cell of range.cells) {
        if (cell.value === null && cell.formula === undefined) continue
        map.set(
          `${cell.row}:${cell.column}`,
          JSON.stringify([cell.value, cell.formula ?? null, cell.arrayRef ?? null]),
        )
      }
    }
    cells.set(sheet.name, map)
  }
  return { sheets: meta.sheets.map((s) => s.name), cells, truncated }
}

/** Opens a workbook as the bridge does; the metadata must pass the renderer's schema. */
export async function openMeta(
  client: XlsxWorkerClient,
  bytes: Uint8Array,
  name: string,
  fileSchema: Schema<WorkbookFile>,
) {
  const raw = await client.open<Record<string, unknown>>(bytes, name, 'en')
  return fileSchema.parse({
    ...raw,
    name,
    sha256: '0'.repeat(64),
    fileBytes: bytes.byteLength,
    readOnly: false,
    unsavedNew: false,
  })
}

/** The edit's cell: the first constant cell of a sheet's snapshot, or A1 when it has none. */
export function editCell(cells: Cells): { key: string; row: number; column: number } {
  let key = '0:0'
  for (const [k, v] of cells)
    if ((JSON.parse(v) as unknown[])[1] === null) {
      key = k
      break
    }
  const [row, column] = key.split(':').map(Number) as [number, number]
  return { key, row, column }
}

export function compareSnapshots(
  a: Snapshot,
  b: Snapshot,
  edited?: { sheet: string; key: string },
) {
  const problems: string[] = []
  if (a.sheets.join('\n') !== b.sheets.join('\n')) problems.push('sheet names changed')
  for (const [sheet, cells] of a.cells) {
    const now = b.cells.get(sheet)
    if (!now) continue
    let lost = 0
    let changed = 0
    for (const [key, value] of cells) {
      if (edited && edited.sheet === sheet && edited.key === key) continue
      const other = now.get(key)
      if (other === undefined) lost++
      else if (other !== value) changed++
    }
    let added = 0
    for (const key of now.keys())
      if (!cells.has(key) && !(edited && edited.sheet === sheet && edited.key === key)) added++
    if (lost) problems.push(`cells lost`)
    if (changed) problems.push(`cells changed`)
    if (added) problems.push(`cells appeared`)
  }
  if (edited) {
    const value = b.cells.get(edited.sheet)?.get(edited.key)
    if (value !== JSON.stringify([MARKER, null, null])) problems.push('edit missing')
  }
  return problems
}
