// SPDX-License-Identifier: Apache-2.0
import type { EntrySource, MutationPlan } from '@gladoffice/xlsx-gateway/gateway/xlsx-core'
import { normalizeOoxmlPartPrefix } from '@gladoffice/xlsx-gateway/gateway/xlsx-namespace'
import {
  parseRelationships,
  parseSheetElements,
} from '@gladoffice/xlsx-gateway/gateway/xlsx-sheets'
import { resolveRelTarget } from '@gladoffice/xlsx-gateway/gateway/xlsx-drawing-add'
import type { PartPatch, SheetRows } from '@gladoffice/xlsx-wasm'

export interface StreamingEntrySource extends EntrySource {
  prepareRows?(rows: ReadonlyMap<string, readonly number[]>): Promise<void>
  finishPlan?(plan: MutationPlan): BrowserMutationPlan
}
export interface BrowserMutationPlan extends MutationPlan {
  patches?: PartPatch[]
}

/** Resolve through the same OOXML relationship parser as the regular planner. */
export async function worksheetPaths(source: EntrySource): Promise<Map<string, string>> {
  const sheets = parseSheetElements(await source.readText('xl/workbook.xml'))
  const rels = parseRelationships(await source.readText('xl/_rels/workbook.xml.rels'))
  return new Map(
    sheets.map((sheet) => {
      const rel = rels.find((rel) => rel.id === sheet.relationshipId)
      if (!rel) throw new Error(`Worksheet ${sheet.name} is missing its relationship.`)
      return [sheet.name, resolveRelTarget('xl/workbook.xml', rel.target)]
    }),
  )
}

export function projectedXml(parts: SheetRows): string {
  let xml = normalizeOoxmlPartPrefix(
    parts.prefix.xml + parts.rows.map((row) => row.xml).join('') + parts.suffix.xml,
  )
  // The normal planner can infer an absent dimension from a full worksheet.
  // A projection must carry the extent of the skipped rows as well.
  if (!/<dimension\b/.test(xml)) {
    xml = xml.replace(/(<worksheet\b[^>]*>)/, `$1<dimension ref="${parts.dimension}"/>`)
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
    let prefix = edited.slice(0, bodyStart)
    // Untouched source rows keep their namespace prefix. The ordinary planner
    // normalizes the projected rows, so retain the original binding at the root.
    const binding =
      /\bxmlns:([\w]+)="http:\/\/schemas.openxmlformats.org\/spreadsheetml\/2006\/main"/.exec(
        parts.prefix.xml,
      )
    if (binding && !prefix.includes(binding[0]))
      prefix = prefix.replace('<worksheet', `<worksheet ${binding[0]}`)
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
