// SPDX-License-Identifier: Apache-2.0
// The renames of a save, before anything else of it (docs/spec/editors/spreadsheet.md).
import { setAttribute, spliceSpans } from '@gladoffice/ooxml-repair/opc'
import {
  parseSheetElements,
  renameSheetReferencesInChart,
  renameSheetReferencesInWorksheet,
  SheetEditError,
  validateSheetName,
  type SheetEditPlan,
} from '../gateway/xlsx-sheets'
import { editFormulaLocations, moveFormulaLocations } from './formula-locations'
import { moveFormula, type Move } from './move-references'
import { renamePivotSource } from './pivot-charts'
import { renameSheetInPivotCacheSource, renameSheetReferencesInDefinedNames } from './sheet-list'
import { REMOVED_SHEET } from './sheet-positions'
import {
  FORMULA_PARTS,
  mayReferenceSheet,
  partsNamedBy,
  tablesOnSheet,
  worksheetPartPaths,
  type SavePackage,
} from './save-parts'
import { editTableReferences } from './table-references'
import { editDefinedNameBodies, workbookElements } from './xlsx-workbook-xml'

/// Never a legal sheet name ('?'): a temporary name cannot meet a real one.
const RENAME_TEMPORARY = 'GladOffice?rename?'

/// Excel resolves sheet names without regard to letter case: two tabs may not share one.
export function assertDistinctSheetNames(names: readonly string[]): void {
  if (new Set(names.map((name) => name.toLowerCase())).size !== names.length) {
    throw new SheetEditError('Two sheets would end up with the same name — aborted.')
  }
}

/// Phase 1 of a save that renames sheets: the renames alone, on the file as it was opened.
/// Every old name goes to a temporary name of its own and then every temporary name to its
/// final name, so a chain (Data → Other, Other → Archive) or a swap rewrites each reference
/// once and to its own sheet. Every formula location of worksheets, tables and charts,
/// defined names (print areas included), pivot sources and the sheet list are rewritten
/// here; the rest of the save sees final names only.
export async function applySheetRenames(
  pkg: SavePackage,
  plan: SheetEditPlan,
  touchedEntries: Set<string>,
): Promise<void> {
  const workbookPath = 'xl/workbook.xml'
  const workbookXml = await pkg.readText(workbookPath)
  const fileNames = parseSheetElements(workbookXml).map((element) => element.name)
  const renameByOriginal = new Map(plan.renames.map((rename) => [rename.sheetName, rename.newName]))
  for (const rename of plan.renames) {
    if (!rename.newName.startsWith(REMOVED_SHEET)) validateSheetName(rename.newName)
    if (!fileNames.includes(rename.sheetName)) {
      throw new SheetEditError(`Sheet "${rename.sheetName}" was not found in the workbook.`)
    }
    if (plan.removals.includes(rename.sheetName)) {
      throw new SheetEditError(
        `Sheet "${rename.sheetName}" cannot be renamed and removed in one save.`,
      )
    }
  }
  assertDistinctSheetNames(fileNames.map((name) => renameByOriginal.get(name) ?? name))
  const steps: [from: string, to: string][] = []
  const back: [from: string, to: string][] = []
  for (const [index, rename] of plan.renames.entries()) {
    const temporary = `${RENAME_TEMPORARY}${index}`
    steps.push([rename.sheetName, temporary])
    back.push([temporary, rename.newName])
  }
  steps.push(...back)
  const rewrite = (xml: string, edit: (text: string, from: string, to: string) => string) => {
    const renamed = steps.reduce((text, [from, to]) => edit(text, from, to), xml)
    if (renamed.includes(RENAME_TEMPORARY) && !xml.includes(RENAME_TEMPORARY)) {
      throw new SheetEditError('A sheet rename could not be applied to every reference — aborted.')
    }
    return renamed
  }
  const update = async (
    path: string,
    edit: (text: string, from: string, to: string) => string,
  ): Promise<void> => {
    const xml = await pkg.readText(path)
    const renamed = rewrite(xml, edit)
    if (renamed === xml) return
    pkg.write(path, renamed)
    touchedEntries.add(path)
  }

  const sheetParts = await worksheetPartPaths(pkg)
  for (const path of sheetParts) {
    if (!(await pkg.canPatch(path))) {
      for (const rename of plan.renames) {
        if (await mayReferenceSheet(pkg, path, rename.sheetName)) {
          throw new SheetEditError(
            `${path} references "${rename.sheetName}" but is too large to rewrite — ` +
              'renaming this sheet cannot be saved.',
          )
        }
      }
      continue
    }
    await update(path, renameSheetReferencesInWorksheet)
  }
  for (const path of await partsNamedBy(pkg, 'chart')) {
    if (!sheetParts.has(path))
      await update(path, (xml, from, to) =>
        renamePivotSource(renameSheetReferencesInChart(xml, from, to), from, to),
      )
  }
  // a table's calculated column and totals formulas, a linked text box, a control's cells
  for (const path of await partsNamedBy(pkg, ...FORMULA_PARTS.slice(1))) {
    if (!sheetParts.has(path)) await update(path, renameSheetReferencesInWorksheet)
  }
  for (const path of await partsNamedBy(pkg, 'pivotCacheDefinition')) {
    await update(path, renameSheetInPivotCacheSource)
  }

  // the sheet list's names by attribute, then every defined name's body
  let result = spliceSpans(
    workbookXml,
    workbookElements(workbookXml, ['sheets', 'sheet']).flatMap((sheet) => {
      const newName = renameByOriginal.get(sheet.attributes.get('name') ?? '')
      if (newName === undefined) return []
      return [
        {
          start: sheet.start,
          end: sheet.contentStart,
          text: setAttribute(workbookXml.slice(sheet.start, sheet.contentStart), 'name', newName),
        },
      ]
    }),
  )
  result = rewrite(result, renameSheetReferencesInDefinedNames)
  if (result !== workbookXml) {
    pkg.write(workbookPath, result)
    touchedEntries.add(workbookPath)
  }
}

/// What still reads a deleted sheet reads #REF!, as in Excel: the formulas of `paths` and the
/// names of the workbook, whose text comes back. `sheets` is the tab order with the deleted ones,
/// `removed` their parts: their tables go with them.
export async function forgetSheets(
  pkg: SavePackage,
  removals: readonly string[],
  sheets: readonly string[],
  removed: readonly string[],
  paths: readonly string[],
  workbookXml: string,
  touchedEntries: Set<string>,
): Promise<string> {
  const moves: Move[] = removals.map((sheet, index) => ({
    kind: 'remove-sheet',
    sheet,
    sheets: sheets.filter((name) => !removals.slice(0, index).includes(name)),
  }))
  if (moves.length === 0) return workbookXml
  const tables = new Set<string>()
  for (const path of removed)
    for (const name of (await tablesOnSheet(pkg, path)).values()) tables.add(name.toLowerCase())
  const forget = (formula: string) =>
    editTableReferences(formula, (table) => (tables.has(table.toLowerCase()) ? '#REF!' : undefined))
  for (const path of paths) {
    if (!(await pkg.canPatch(path))) continue
    const xml = await pkg.readText(path)
    let edited = moves.reduce((text, move) => moveFormulaLocations(text, '', move), xml)
    if (tables.size > 0)
      edited = editFormulaLocations(edited, (text, kind) =>
        kind === 'location' ? text : forget(text),
      )
    if (edited === xml) continue
    pkg.write(path, edited)
    touchedEntries.add(path)
  }
  return editDefinedNameBodies(workbookXml, (formula, _name, localSheetId) => {
    // The sheet plan still needs a local name's self-references to point them at each copy.
    const local = localSheetId === undefined ? undefined : sheets[localSheetId]
    return forget(
      moves.reduce(
        (text, move) => (move.sheet === local ? text : moveFormula(text, '', move)),
        formula,
      ),
    )
  })
}
