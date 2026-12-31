// SPDX-License-Identifier: Apache-2.0
// What src/gateway/xlsx-pivot-add.ts hands to ours: the source sheet's part, the workbook's list of
// pivot caches, and the pivots' own number formats.
import { elementMarkup, readRelationships } from '@gladoffice/ooxml-repair/opc'
import { resolveRelTarget, type MutablePackage } from '../gateway/xlsx-drawing-add'
import { ensureRelationshipNamespace } from '../gateway/xlsx-namespace'
import { builtinNumFmtId, PivotAddError, type PivotValueSpec } from '../gateway/xlsx-pivot-add'
import { parseSheetElements } from '../gateway/xlsx-sheets'
import { StylesheetEditor } from '../gateway/xlsx-styles'
import { partsNamedBy, partsOfSheet, type WorkbookReader } from './save-parts'
import { PartNames } from './xlsx-part-names'
import { appendToWorkbookChild, workbookElements } from './xlsx-workbook-xml'

const STYLES_PATH = 'xl/styles.xml'

/// Resolve the worksheet path for a source sheet name. Attribute order and
/// entity encoding vary by producer, so the sheet is found by decoded name
/// rather than by pattern-matching serialized XML.
export async function resolveSourcePath(pkg: MutablePackage, sheetName: string): Promise<string> {
  const workbookXml = await pkg.readText('xl/workbook.xml')
  const relationshipId = parseSheetElements(workbookXml).find(
    (element) => element.name === sheetName,
  )?.relationshipId
  if (relationshipId === undefined)
    throw new PivotAddError(`Source sheet "${sheetName}" not found in workbook.xml.`)

  const relXml = await pkg.readText('xl/_rels/workbook.xml.rels')
  // read as XML: attributes in any order (openpyxl puts Target before Id), either quote
  const relTarget = readRelationships(relXml).find((rel) => rel.id === relationshipId)?.target
  if (!relTarget) throw new PivotAddError(`Relationship ${relationshipId} not found.`)
  // resolved once by the OPC rule to the stored entry (never with `xl/` stripped)
  return (
    new PartNames(await pkg.paths()).target('xl/workbook.xml', relTarget) ??
    resolveRelTarget('xl/workbook.xml', relTarget)
  )
}

/// The first PivotTable part whose relationships name the cache, wherever both are stored.
export async function pivotOnCache(pkg: WorkbookReader, cachePath: string): Promise<string | null> {
  for (const path of await partsNamedBy(pkg, 'pivotTable'))
    if ((await partsOfSheet(pkg, path, 'pivotCacheDefinition')).has(cachePath)) return path
  return null
}

export function maxCacheId(workbookXml: string): number {
  let max = 0
  for (const { attributes } of workbookElements(workbookXml, ['pivotCaches', 'pivotCache'])) {
    const id = attributes.get('cacheId')
    if (id !== undefined && /^\d+$/.test(id)) max = Math.max(max, Number(id))
  }
  return max
}

/// Adds a <pivotCache> entry; workbook.xml schema order puts pivotCaches
/// after calcPr, before extLst.
export function addWorkbookPivotCache(workbookXml: string, cacheId: number, relId: string): string {
  workbookXml = ensureRelationshipNamespace(workbookXml, 'xl/workbook.xml')
  // inside workbook/pivotCaches with its prefix, the list made in schema order if missing
  const added = appendToWorkbookChild(workbookXml, 'pivotCaches', (prefix) =>
    elementMarkup(prefix, 'pivotCache', [
      ['cacheId', String(cacheId)],
      ['r:id', relId],
    ]),
  )
  if (added === undefined) throw new PivotAddError('xl/workbook.xml is malformed.')
  return added
}

/// The pivots' custom number formats, interned in styles.xml beside the value cells' own
/// (sheets-agent.md, Pivot number format). Without a stylesheet such a format falls back to
/// General.
export async function pivotNumberFormats(
  pkg: MutablePackage,
  layouts: readonly {
    readonly values: readonly PivotValueSpec[]
    readonly fieldFormats?: readonly (string | null)[] | undefined
  }[],
): Promise<{ customNumFmtId?: (pattern: string) => number; save(touched: Set<string>): void }> {
  const custom = layouts.some(({ values, fieldFormats = [] }) =>
    [...values.map(({ numFmt }) => numFmt), ...fieldFormats].some(
      (format) => format && builtinNumFmtId(format) === undefined,
    ),
  )
  if (!custom || !(await pkg.has(STYLES_PATH))) return { save: () => {} }
  const styles = new StylesheetEditor(await pkg.readText(STYLES_PATH))
  return {
    customNumFmtId: (pattern) => styles.internNumberFormat(pattern),
    save: (touched) => {
      if (!styles.changed) return
      pkg.write(STYLES_PATH, styles.serialize())
      touched.add(STYLES_PATH)
    },
  }
}
