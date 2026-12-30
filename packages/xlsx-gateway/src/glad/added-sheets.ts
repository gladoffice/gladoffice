// SPDX-License-Identifier: Apache-2.0
// The sheets a save adds (docs/spec/editors/spreadsheet.md).
import type { MutablePackage } from '../gateway/xlsx-drawing-add'
import {
  addWorksheetRelationship,
  buildWorksheetPartXml,
  maxSheetIdInWorkbook,
  nextFreeRelationshipIds,
  type SheetAllocation,
} from '../gateway/xlsx-sheets'
import { newSheetPaths } from './save-parts'

/// Free part names, sheet ids and relationship ids for the sheets, each with its empty part, as
/// every lookup of a sheet refuses a relationship without one. The relationships are written now,
/// so that later allocators (styles.xml, metadata.xml) see the ids as taken.
export async function allocateSheets(
  pkg: MutablePackage,
  names: readonly string[],
  touchedEntries: Set<string>,
): Promise<SheetAllocation[]> {
  if (names.length === 0) return []
  const workbookXml = await pkg.readText('xl/workbook.xml')
  const relationshipsPath = 'xl/_rels/workbook.xml.rels'
  let relationships = await pkg.readText(relationshipsPath)
  const paths = newSheetPaths(await pkg.paths(), names.length)
  const firstId = maxSheetIdInWorkbook(workbookXml) + 1
  const ids = nextFreeRelationshipIds(relationships, names.length)
  const allocations = names.map((name, index) => ({
    name,
    path: paths[index]!,
    sheetId: firstId + index,
    relationshipId: ids[index]!,
  }))
  for (const { path, relationshipId } of allocations) {
    pkg.add(path, buildWorksheetPartXml())
    relationships = addWorksheetRelationship(
      relationships,
      relationshipId,
      path.slice('xl/'.length),
    )
  }
  pkg.write(relationshipsPath, relationships)
  touchedEntries.add(relationshipsPath)
  return allocations
}
