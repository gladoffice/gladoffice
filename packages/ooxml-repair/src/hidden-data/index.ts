// SPDX-License-Identifier: Apache-2.0
// Inspect and remove hidden data (docs/spec/office-hidden-data.md): the entry the editors
// load on use and the CLI calls. DOM-free.
import { assertOfficeZip } from '../office-zip'
import { respelledZip } from '../part-case-zip'
import {
  customXml,
  externalLinks,
  macros,
  pictureMetadata,
  properties,
  type Handler,
} from './common'
import { Pkg, short } from './pkg'
import {
  hiddenRowsColumns,
  hiddenSheets,
  sheetComments,
  sheetExternalLinks,
  sheetPersonalInfo,
} from './sheet'
import { hiddenSlides, notes, slideCommentsHandler } from './slides'
import { HIDDEN_DATA_CATEGORIES, type HiddenCategory, type HiddenFinding, type Kind } from './types'
import { hiddenText, personalInfo, wordComments, wordRevisions } from './word'

export {
  HIDDEN_DATA_CATEGORIES,
  HIDDEN_DATA_DEFAULTS,
  HIDDEN_DATA_DELETES_CONTENT,
  isHiddenCategory,
  itemText,
  type HiddenCategory,
  type HiddenFinding,
  type HiddenItem,
  type HiddenItemField,
  type Kind,
} from './types'
export { jpegOrientation, jpegUpright } from './jpeg'

const SHARED = {
  properties,
  'custom-xml': customXml,
  'picture-metadata': pictureMetadata,
  macros,
}

const HANDLERS: Record<Kind, Partial<Record<HiddenCategory, Handler>>> = {
  docx: {
    ...SHARED,
    'personal-info': personalInfo,
    comments: wordComments,
    revisions: wordRevisions,
    'hidden-text': hiddenText,
    'external-links': externalLinks,
  },
  xlsx: {
    ...SHARED,
    'personal-info': sheetPersonalInfo,
    comments: sheetComments,
    'hidden-sheets': hiddenSheets,
    'hidden-rows-columns': hiddenRowsColumns,
    'external-links': sheetExternalLinks,
  },
  pptx: {
    ...SHARED,
    comments: slideCommentsHandler,
    'hidden-slides': hiddenSlides,
    notes,
    'external-links': externalLinks,
  },
}

/** Inspect the parts that the CLI has already read through its file gate. */
export function inspectHiddenParts(parts: Record<string, Uint8Array>, kind: Kind): HiddenFinding[] {
  return inspect(Pkg.open(new Uint8Array(), parts), kind)
}

export async function inspectHiddenData(bytes: Uint8Array, kind: Kind): Promise<HiddenFinding[]> {
  await assertOfficeZip(bytes, kind)
  return inspect(Pkg.open(await respelledZip(bytes)), kind)
}

function inspect(pkg: Pkg, kind: Kind): HiddenFinding[] {
  const out: HiddenFinding[] = []
  for (const category of HIDDEN_DATA_CATEGORIES) {
    const found = HANDLERS[kind][category]?.inspect(pkg)
    if (found) out.push({ category, count: found.count, items: short(found.items) })
  }
  return out
}

/**
 * The package without `categories` (each removed only when found), repaired; the same
 * bytes when there was nothing to remove.
 */
export async function removeHiddenData(
  bytes: Uint8Array,
  kind: Kind,
  categories: readonly HiddenCategory[],
  checkedParts?: Record<string, Uint8Array>,
  missing: string[] = [],
  pivots: string[] = [],
): Promise<Uint8Array> {
  if (!categories.length) return bytes
  if (!checkedParts) await assertOfficeZip(bytes, kind)
  const input = checkedParts ? bytes : await respelledZip(bytes)
  const pkg = Pkg.open(input, checkedParts)
  for (const category of HIDDEN_DATA_CATEGORIES) {
    const handler = HANDLERS[kind][category]
    if (handler && categories.includes(category) && handler.inspect(pkg))
      handler.remove(pkg, missing, pivots)
  }
  const cleaned = await pkg.save(kind)
  return cleaned === input ? bytes : cleaned
}
