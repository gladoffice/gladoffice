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
import type { StructuralOp } from '../gateway/xlsx-structure'
import { moveRange } from './move-references'
import { moveOf } from './sheet-positions'

/// A pivot cache's sources in this workbook, read by namespace and path (any prefix; a
/// comment or extension data names none): its worksheetSource and each consolidation
/// rangeSet. One with an r:id lives in another workbook, so local sheets never meet it.
function localPivotSources(cacheXml: string): XmlElementSpan[] {
  const source = ['pivotCacheDefinition', 'cacheSource']
  return [
    ...xmlElements(cacheXml, SPREADSHEETML_NAMESPACES, [...source, 'worksheetSource']),
    ...xmlElements(cacheXml, SPREADSHEETML_NAMESPACES, [
      ...source,
      'consolidation',
      'rangeSets',
      'rangeSet',
    ]),
  ].filter((element) => attributeIn(element, OFFICE_RELATIONSHIPS_NAMESPACES, 'id') === undefined)
}

/// The local sources that name the sheet (worksheetSource@sheet, rangeSet@sheet). Sheet
/// names compare case-insensitively, matching Excel.
export function sourcesOnSheet(cacheXml: string, sheetName: string): XmlElementSpan[] {
  const target = sheetName.toLowerCase()
  return localPivotSources(cacheXml).filter(
    (source) => source.attributes.get('sheet')?.toLowerCase() === target,
  )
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
      const moved = ops.reduce((area, op) => {
        const move = moveOf(op, '')
        return (area && move && moveRange(area, '', move)) || area
      }, ref)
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
