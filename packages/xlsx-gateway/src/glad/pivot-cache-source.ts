// SPDX-License-Identifier: Apache-2.0
// What a pivot cache reads in this workbook. Apart from pivot-sources.ts, so that the reader of a
// definition does not load the save's code.
import {
  attributeIn,
  OFFICE_RELATIONSHIPS_NAMESPACES,
  SPREADSHEETML_NAMESPACES,
  xmlElements,
  type XmlElementSpan,
} from '@gladoffice/ooxml-repair/opc'

/// The elements at a path below cacheSource, read by namespace (any prefix; a comment or
/// extension data names none). One with an r:id lives in another workbook, so local sheets
/// never meet it.
const localSources = (cacheXml: string, ...path: string[]): XmlElementSpan[] =>
  xmlElements(cacheXml, SPREADSHEETML_NAMESPACES, [
    'pivotCacheDefinition',
    'cacheSource',
    ...path,
  ]).filter((element) => attributeIn(element, OFFICE_RELATIONSHIPS_NAMESPACES, 'id') === undefined)

/** The one source that is cells or a table of this workbook, no consolidation. */
export const sheetSource = (cacheXml: string): XmlElementSpan | undefined =>
  localSources(cacheXml, 'worksheetSource')[0]

/** That source and each consolidation rangeSet. */
export const localPivotSources = (cacheXml: string): XmlElementSpan[] => [
  ...localSources(cacheXml, 'worksheetSource'),
  ...localSources(cacheXml, 'consolidation', 'rangeSets', 'rangeSet'),
]
