// SPDX-License-Identifier: Apache-2.0
// Which pivot caches read a sheet or a table of this workbook.
import {
  attributeIn,
  OFFICE_RELATIONSHIPS_NAMESPACES,
  setAttribute,
  spliceSpans,
  SPREADSHEETML_NAMESPACES,
  xmlElements,
  type XmlElementSpan,
} from '@gladoffice/ooxml-repair/opc'
import { StructuralShiftError, type StructuralOp } from '../gateway/xlsx-structure'
import { sourceArea, takesSource } from './pivot-fields'
import { pivotSourceAfter } from './sheet-positions'

/// A pivot cache's sources in this workbook, read by namespace and path (any prefix; a
/// comment or extension data names none): its worksheetSource and each consolidation
/// rangeSet. One with an r:id lives in another workbook, so local sheets never meet it.
const localPivotSources = (cacheXml: string): XmlElementSpan[] => [
  ...localSources(cacheXml, 'worksheetSource'),
  ...localSources(cacheXml, 'consolidation', 'rangeSets', 'rangeSet'),
]

const localSources = (cacheXml: string, ...path: string[]): XmlElementSpan[] =>
  xmlElements(cacheXml, SPREADSHEETML_NAMESPACES, [
    'pivotCacheDefinition',
    'cacheSource',
    ...path,
  ]).filter((element) => attributeIn(element, OFFICE_RELATIONSHIPS_NAMESPACES, 'id') === undefined)

/** The one source of a cache that reads cells or a table of this workbook, no consolidation. */
export const sheetSource = (cacheXml: string): XmlElementSpan | undefined =>
  localSources(cacheXml, 'worksheetSource')[0]

/// The local sources that name the sheet (worksheetSource@sheet, rangeSet@sheet). Sheet
/// names compare case-insensitively, matching Excel.
export function sourcesOnSheet(cacheXml: string, sheetName: string): XmlElementSpan[] {
  const target = sheetName.toLowerCase()
  return localPivotSources(cacheXml).filter(
    (source) => source.attributes.get('sheet')?.toLowerCase() === target,
  )
}

/** Whether `ops` delete the header row of a source, all rows of its data or all its columns. */
function losesSource(ref: string, ops: readonly StructuralOp[]): boolean {
  let area = ref
  for (const op of ops) {
    if (op.kind === 'remove-rows' || op.kind === 'remove-cols') {
      const axis = op.kind === 'remove-rows' ? 'row' : 'column'
      if (takesSource(sourceArea(area), axis, op.index, op.count)) return true
    }
    area = pivotSourceAfter(area, [op])
  }
  return false
}

/** The areas those sources name, after `ops` on the sheet; a name or a table is no area. */
export function moveSourceAreas(
  cacheXml: string,
  sheetName: string,
  ops: readonly StructuralOp[],
): string {
  return spliceSpans(
    cacheXml,
    sourcesOnSheet(cacheXml, sheetName).flatMap(({ start, contentStart: end, attributes }) => {
      const ref = attributes.get('ref')
      if (ref && losesSource(ref, ops))
        throw new StructuralShiftError(
          `A pivot table reads its source data from "${sheetName}" — its header row, ` +
            'a row and a column of data must stay.',
        )
      const moved = ref && pivotSourceAfter(ref, ops)
      if (!moved || moved === ref) return []
      return [{ start, end, text: setAttribute(cacheXml.slice(start, end), 'ref', moved) }]
    }),
  )
}

/// True when a pivotCacheDefinition part reads from one of the tables (worksheetSource@name;
/// table names compare case-insensitively, matching Excel).
export function pivotCacheReadsFromTable(
  cacheXml: string,
  tableNames: ReadonlySet<string>,
): boolean {
  return localPivotSources(cacheXml).some((source) => {
    const name = source.attributes.get('name')
    return name !== undefined && tableNames.has(name.toLowerCase())
  })
}
