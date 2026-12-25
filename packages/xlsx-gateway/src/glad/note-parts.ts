// SPDX-License-Identifier: Apache-2.0
// What src/gateway/xlsx-notes.ts hands to ours: the relationships and content types of a
// sheet's notes, read as XML and written by span.
import {
  addDefault,
  addOverride,
  officeRelationshipKind,
  readDefaultExtensions,
  readOverrides,
  readRelationships,
  withoutSpans,
} from '@gladoffice/ooxml-repair/opc'
import { ensureRelationshipNamespace } from '../gateway/xlsx-namespace'
import { COMMENTS_CONTENT_TYPE, type MutableNotePackage } from '../gateway/xlsx-notes'
import { placeElement } from './sheet-children'
import { removePartOverrides } from './xlsx-part-names'

const CONTENT_TYPES_PATH = '[Content_Types].xml'

/// A type of Office's in either namespace, transitional or strict.
function relationshipOf(relsXml: string, type: string) {
  const kind = officeRelationshipKind(type) ?? type
  return readRelationships(relsXml).find(
    (rel) => (officeRelationshipKind(rel.type) ?? rel.type) === kind,
  )
}

export function relTarget(relsXml: string, type: string): string | null {
  return relationshipOf(relsXml, type)?.target ?? null
}

export function ensureContentTypeOverride(contentTypes: string, partName: string): string {
  const wanted = partName.toLowerCase()
  if (readOverrides(contentTypes).some((override) => override.partName.toLowerCase() === wanted))
    return contentTypes
  return addOverride(contentTypes, partName, COMMENTS_CONTENT_TYPE)
}

export function ensureVmlDefault(contentTypes: string): string {
  if (readDefaultExtensions(contentTypes).has('vml')) return contentTypes
  return addDefault(contentTypes, 'vml', 'application/vnd.openxmlformats-officedocument.vmlDrawing')
}

/// The first relationship of `type`, removed by its span.
export function removeRel(relsXml: string, type: string): string {
  const found = relationshipOf(relsXml, type)
  return found ? withoutSpans(relsXml, [found]) : relsXml
}

export async function removeContentTypeOverride(
  pkg: MutableNotePackage,
  partPath: string,
  touchedEntries: Set<string>,
): Promise<void> {
  const contentTypes = await pkg.readText(CONTENT_TYPES_PATH)
  const stripped = removePartOverrides(contentTypes, [partPath], [partPath])
  if (stripped !== contentTypes) {
    pkg.write(CONTENT_TYPES_PATH, stripped)
    touchedEntries.add(CONTENT_TYPES_PATH)
  }
}

/// CT_Worksheet order: legacyDrawing follows drawing and precedes these.

export function ensureLegacyDrawingElement(worksheetXml: string, rid: string): string {
  if (/<legacyDrawing\b/.test(worksheetXml)) return worksheetXml
  worksheetXml = ensureRelationshipNamespace(worksheetXml)
  const element = `<legacyDrawing r:id="${rid}"/>`
  return placeElement(worksheetXml, element)
}
