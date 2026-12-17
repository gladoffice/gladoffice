// SPDX-License-Identifier: Apache-2.0
// What a clean merge can leave pointing at nothing, seen without marks (docs/spec/gladsheet.md,
// Merges and the check): a formula, name or chart series naming a sheet the other branch
// renamed or removed, and a relationship whose target the merge dropped.
import { ownerOfRels, parseRels, resolveTarget, shortOf, type Rel } from '@gladoffice/gladformat'
import { colLetters, quoteSheet } from './a1'
import type { GladsheetIssue } from './errors'
import { sheetsNamed } from './formula'
import { chartFormulas } from './marks'
import { isRow, rowsOf, type Workbook } from './model'
import { sheetPartNames } from './write-xlsx'

const MAX_CELLS = 50

export function missingSheets(wb: Workbook): GladsheetIssue[] {
  const have = new Set(wb.sheets.map((s) => s.name.toLowerCase()))
  // missing sheet name -> the entry that first names it, and every place that does
  const found = new Map<string, { path: string; cells: Set<string>; count: number }>()
  const note = (text: string, place: string, path: string) => {
    if (!text.includes('!')) return
    for (const n of new Set(sheetsNamed(text)))
      if (!have.has(n.toLowerCase())) {
        const f = found.get(n) ?? { path, cells: new Set(), count: 0 }
        if (f.cells.size < MAX_CELLS) f.cells.add(place)
        f.count++
        found.set(n, f)
      }
  }
  for (const sh of wb.sheets)
    if (sh.raw === undefined)
      for (const r of rowsOf(sh))
        if (isRow(r))
          for (const c of r.cells)
            if (c.kind === 'f')
              note(
                c.val!,
                `${quoteSheet(sh.name)}!${colLetters(c.col)}${r.num}`,
                `sheets/${sh.id}.gst`,
              )
  for (const n of wb.names) note(n.ref, n.name, 'names.txt')
  for (const [part, f] of chartFormulas(wb)) note(f, part, 'parts/' + part)
  return [...found].map(([name, { path, cells, count }]) => ({
    code: 'missing-sheet',
    severity: 'review',
    path,
    message:
      `${count} reference(s) to sheet "${name}", which the workbook does not have (renamed or ` +
      `removed on another branch?): ${[...cells].slice(0, 8).join(', ')}`,
    cells: [...cells],
  }))
}

export function danglingRels(wb: Workbook): GladsheetIssue[] {
  const sheetParts = sheetPartNames(wb)
  const exists = new Set([...wb.parts.keys(), ...wb.binary.keys(), ...sheetParts])
  // a part a sheet points to -> that sheet, to name it for a part's own relationships
  const holder = new Map<string, string>()
  wb.sheets.forEach((sh, i) => {
    for (const r of sh.rels)
      if (!r.external) holder.set(resolveTarget(sheetParts[i]!, r.target), sh.name)
  })
  const issues: GladsheetIssue[] = []
  const test = (owner: string, rels: Rel[], path: string, sheet: string | undefined) => {
    for (const r of rels) {
      // Excel writes a shape's link into the workbook as `Target="#Sheet2!A1"` without
      // TargetMode, and some writers leave a URL without it: neither is a part
      if (r.external || /^#|^[a-z][a-z0-9+.-]*:/i.test(r.target)) continue
      const target = resolveTarget(owner, r.target.replace(/#.*/, ''))
      if (!target || exists.has(target)) continue
      issues.push({
        code: 'dangling-ref',
        severity: 'review',
        path,
        // the notice names cells, else the sheet: a workbook-level part names its target
        ...(sheet !== undefined ? { sheet } : { cells: [target] }),
        message: `${owner} refers to ${target} (${shortOf(r.type)}), which the workbook does not have (a merge may have dropped it): restore it or remove what uses it`,
      })
    }
  }
  wb.sheets.forEach((sh, i) => test(sheetParts[i]!, sh.rels, `sheets/${sh.id}.gst`, sh.name))
  for (const [p, xml] of wb.parts) {
    if (!/(^|\/)_rels\/[^/]*\.rels$/.test(p)) continue
    let rels: Rel[]
    try {
      rels = parseRels(xml, p, (m) => {
        throw new Error(m)
      })
    } catch {
      continue
    }
    const owner = ownerOfRels(p)
    test(owner, rels, 'parts/' + p, holder.get(owner))
  }
  return issues
}
