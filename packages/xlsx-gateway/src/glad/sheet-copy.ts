// SPDX-License-Identifier: Apache-2.0
// What a copied sheet takes along (docs/spec/editors/spreadsheet.md, duplicated sheets). Why a
// sheet cannot be copied is said here only: to the editor before the copy, by the save otherwise.
import { readRelationships, relType } from '@gladoffice/ooxml-repair/opc'
import { relsPathFor } from '../gateway/xlsx-drawing-add'
import { renameSheetInFormula } from '../gateway/xlsx-structure'
import { editFormulaLocations } from './formula-locations'
import { workbookParts } from './workbook-parts'
import { PartNames } from './xlsx-part-names'

type Parts = Parameters<typeof workbookParts>[0]

/// Kinds the copy gets its own of, shares with its source, or leaves out
const COPIED = new Set(
  'comments vmlDrawing threadedComment drawing table hyperlink image printerSettings'.split(' '),
)

/** Why the sheet stored at `sheetPath` cannot be copied; undefined when it can. */
export async function sheetCopyProblem(
  parts: Pick<Parts, 'readText'>,
  names: PartNames,
  sheetPath: string,
  sheetName: string,
): Promise<string | undefined> {
  const relsPath = names.find(relsPathFor(sheetPath))
  if (relsPath === undefined) return undefined
  for (const { type, target, external } of readRelationships(await parts.readText(relsPath))) {
    if (external) continue
    const kind = relType(type)
    if (!COPIED.has(kind))
      return (
        `Sheet "${sheetName}" carries PivotTables, slicers, form controls, or embedded ` +
        'objects — duplicating it is not supported yet.'
      )
    const part = names.target(sheetPath, target)
    if (kind === 'table' && part !== undefined && names.find(relsPathFor(part)) !== undefined)
      return (
        `Sheet "${sheetName}" carries a table loaded from a query — ` +
        'duplicating it is not supported yet.'
      )
  }
  return undefined
}

/** The worksheets that cannot be copied: sheet name → why. */
export async function sheetCopyProblems(parts: Parts): Promise<Map<string, string>> {
  const { sheets, kinds } = await workbookParts(parts, { read: true })
  const names = new PartNames(await parts.paths())
  const problems = new Map<string, string>()
  for (const [name, path] of sheets) {
    if (kinds.get(name) !== 'worksheet') continue
    const problem = await sheetCopyProblem(parts, names, path, name)
    if (problem !== undefined) problems.set(name, problem)
  }
  return problems
}

/** The copy's sparklines draw its own cells; its cells' formulas keep the sheet they name. */
export function sparklinesOfCopy(worksheetXml: string, source: string, copy: string): string {
  return worksheetXml.replace(/<((?:[\w.-]+:)?sparklineGroups)\b[\s\S]*?<\/\1>/g, (groups) =>
    editFormulaLocations(groups, (text) => renameSheetInFormula(text, source, copy), {
      fragment: true,
    }),
  )
}
