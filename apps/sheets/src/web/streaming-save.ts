// SPDX-License-Identifier: Apache-2.0
import type { EntrySource, MutationPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import { canonicalPart } from '@gladoffice/xlsx-gateway/glad/canonical-xml'
import { sheetParts } from '@gladoffice/xlsx-gateway/glad/formula-results'
import { placeSheetChild } from '@gladoffice/xlsx-gateway/glad/sheet-children'
import type { PartPatch, SheetRows } from '@gladoffice/xlsx-wasm'

export interface StreamingEntrySource extends EntrySource {
  /**
   * Reads the rows a save edits on each large worksheet. `values` holds, by sheet, the
   * cells (0-based) whose values the save writes: one inside an array formula's range on a
   * large worksheet refuses (spreadsheet.md, Large worksheets).
   */
  prepareRows?(
    rows: ReadonlyMap<string, readonly number[]>,
    values?: ReadonlyMap<string, readonly { row: number; column: number }[]>,
  ): Promise<void>
  finishPlan?(plan: MutationPlan): BrowserMutationPlan
}
export interface BrowserMutationPlan extends MutationPlan {
  patches?: PartPatch[]
}

/** Each worksheet's entry by sheet name, through the save's one relationship reader. */
export const worksheetPaths = (source: EntrySource): Promise<Map<string, string>> =>
  sheetParts(source)

/**
 * The rows a large worksheet's save reads, as one document through the canonical reader
 * (NonCanonicalPart naming `part`; spreadsheet.md, Canonical parts, or no save).
 */
export function projectedXml(parts: SheetRows, part: string): string {
  let xml = canonicalPart(
    parts.prefix.xml + parts.rows.map((row) => row.xml).join('') + parts.suffix.xml,
    part,
  )
  // The normal planner can infer an absent dimension from a full worksheet.
  // A projection must carry the extent of the skipped rows as well.
  if (!/<dimension\b/.test(xml)) {
    xml = placeSheetChild(xml, 'dimension', `<dimension ref="${parts.dimension}"/>`)
  }
  return xml
}

/** Only the planner's small projection crosses back to Rust; skipped ranges never
 * become JavaScript strings. The source offsets are uncompressed UTF-8 bytes. */
export function finishStreamingPlan(
  plan: MutationPlan,
  projections: ReadonlyMap<string, SheetRows>,
): BrowserMutationPlan {
  const replaced = new Map(plan.replaced)
  const patches: PartPatch[] = []
  const encoder = new TextEncoder()
  for (const [name, parts] of projections) {
    const edited = replaced.get(name)
    if (edited === undefined) continue
    const open = /<sheetData\b[^>]*>/.exec(edited)
    const close = edited.lastIndexOf('</sheetData>')
    if (!open || close < open.index) throw new Error(`Cannot stream the edited worksheet ${name}.`)
    const bodyStart = open.index + open[0].length
    const prefix = edited.slice(0, bodyStart)
    const outputRows = new Map<number, string>()
    for (const match of edited
      .slice(bodyStart, close)
      .matchAll(/<row\b[^>]*(?:\/>|>[\s\S]*?<\/row>)/g)) {
      const row = Number(/\br="([0-9]+)"/.exec(match[0])?.[1])
      if (!row || outputRows.has(row)) throw new Error(`Cannot locate an edited row in ${name}.`)
      outputRows.set(row, match[0])
    }
    const edits = [
      { start: parts.prefix.start, end: parts.prefix.end, bytes: encoder.encode(prefix) },
    ]
    for (const row of parts.rows) {
      const xml = outputRows.get(row.row) ?? ''
      outputRows.delete(row.row)
      if (xml === row.xml) continue
      edits.push({ start: row.start, end: row.end, bytes: encoder.encode(xml) })
    }
    if (outputRows.size) throw new Error(`An edited row in ${name} was not selected for streaming.`)
    edits.push({
      start: parts.suffix.start,
      end: parts.suffix.end,
      bytes: encoder.encode(edited.slice(close)),
    })
    patches.push({ name, patches: edits })
    replaced.delete(name)
  }
  return { ...plan, replaced, patches }
}
