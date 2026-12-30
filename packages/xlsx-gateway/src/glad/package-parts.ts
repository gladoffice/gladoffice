// SPDX-License-Identifier: Apache-2.0
// What src/gateway/xlsx-drawing-add.ts hands to ours: the relationships and content types of the
// parts a save adds, read as XML and written by span.
import {
  addDefault,
  addOverride,
  addRelationship,
  readDefaultExtensions,
  readOverrides,
  readRelationships,
} from '@gladoffice/ooxml-repair/opc'
import {
  escapeXmlAttribute,
  VisualAddError,
  type MutablePackage,
} from '../gateway/xlsx-drawing-add'
import { ensureRelationshipNamespace } from '../gateway/xlsx-namespace'
import { nextFreeRelationshipId } from '../gateway/xlsx-sheets'
import { placeElement } from './sheet-children'

export async function insertWorksheetDrawingElement(
  pkg: MutablePackage,
  worksheetPath: string,
  relId: string,
  touchedEntries: Set<string>,
): Promise<void> {
  let xml = await pkg.readText(worksheetPath)
  if (/<drawing[\s/>]/.test(xml)) {
    throw new VisualAddError(`${worksheetPath} already has a drawing element but no drawing rel.`)
  }
  xml = ensureRelationshipNamespace(xml, worksheetPath)
  const element = `<drawing r:id="${escapeXmlAttribute(relId)}"/>`
  pkg.write(worksheetPath, placeElement(xml, element))
  touchedEntries.add(worksheetPath)
}

export function matchRelationship(
  relsXml: string,
  type: string,
): { id: string; target: string } | null {
  // read as XML: either quote, any prefix, end tags, decoded values
  for (const { id, target, type: relType } of readRelationships(relsXml)) {
    if (relType === type && id && target) return { id, target }
  }
  return null
}

/// Adds a relationship (creating the rels part when missing); returns its id.
export async function appendRelationship(
  pkg: MutablePackage,
  relsPath: string,
  type: string,
  target: string,
  targetMode?: 'External',
): Promise<string> {
  const exists = await pkg.has(relsPath)
  const xml = exists ? await pkg.readText(relsPath) : undefined
  const id = nextFreeRelationshipId(xml ?? '')
  let patched: string
  try {
    // inside the root, with its prefix (@gladoffice/ooxml-repair/opc)
    patched = addRelationship(xml, { id, type, target, external: targetMode === 'External' })
  } catch {
    throw new VisualAddError(`${relsPath} is not a relationships part.`)
  }
  if (exists) pkg.write(relsPath, patched)
  else pkg.add(relsPath, patched)
  return id
}

/// Media extensions register as package-wide Defaults rather than per-part Overrides.
export async function registerContentTypeDefault(
  pkg: MutablePackage,
  extension: string,
  contentType: string,
  touchedEntries: Set<string>,
): Promise<void> {
  const path = '[Content_Types].xml'
  const xml = await pkg.readText(path)
  if (readDefaultExtensions(xml).has(extension.toLowerCase())) return
  try {
    pkg.write(path, addDefault(xml, extension, contentType))
  } catch {
    throw new VisualAddError('[Content_Types].xml is malformed.')
  }
  touchedEntries.add(path)
}

export async function registerContentTypeOverride(
  pkg: MutablePackage,
  partPath: string,
  contentType: string,
  touchedEntries: Set<string>,
): Promise<void> {
  const path = '[Content_Types].xml'
  const xml = await pkg.readText(path)
  const wanted = partPath.toLowerCase()
  if (readOverrides(xml).some((override) => override.partName.toLowerCase() === wanted)) return
  try {
    pkg.write(path, addOverride(xml, partPath, contentType))
  } catch {
    throw new VisualAddError('[Content_Types].xml is malformed.')
  }
  touchedEntries.add(path)
}
