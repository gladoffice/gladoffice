// SPDX-License-Identifier: Apache-2.0
// Which pivot caches read a sheet or a table of this workbook.
import {
  attributeIn,
  OFFICE_RELATIONSHIPS_NAMESPACES,
  SPREADSHEETML_NAMESPACES,
  xmlElements,
  type XmlElementSpan,
} from '@gladoffice/ooxml-repair/opc'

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
