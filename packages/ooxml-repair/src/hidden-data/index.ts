// SPDX-License-Identifier: Apache-2.0
// Inspect and remove hidden data (docs/spec/office-hidden-data.md): the entry the editors
// load on use and the CLI calls. DOM-free.
import { checkedOfficeZip } from '../zip'
import {
  customXml,
  externalLinks,
  macros,
  pictureMetadata,
  properties,
  type Handler,
} from './common'
import { Pkg, short } from './pkg'
import { hiddenRowsColumns, hiddenSheets, sheetComments, sheetExternalLinks } from './sheet'
import { hiddenSlides, notes, slideCommentsHandler } from './slides'
import { HIDDEN_DATA_CATEGORIES, type HiddenCategory, type HiddenFinding, type Kind } from './types'
import { hiddenText, personalInfo, wordComments, wordRevisions } from './word'

export {
  HIDDEN_DATA_CATEGORIES,
  HIDDEN_DATA_DEFAULTS,
  HIDDEN_DATA_DELETES_CONTENT,
  isHiddenCategory,
  type HiddenCategory,
  type HiddenFinding,
  type Kind,
} from './types'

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

/** The categories a package holds, in list order; none for bytes that are not a package. */
export async function inspectHiddenData(bytes: Uint8Array, kind: Kind): Promise<HiddenFinding[]> {
  if (!(await checkedOfficeZip(bytes, kind))) return []
  const pkg = Pkg.open(bytes)
  if (!pkg) return []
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
): Promise<Uint8Array> {
  if (!categories.length || !(await checkedOfficeZip(bytes, kind))) return bytes
  const pkg = Pkg.open(bytes)
  if (!pkg) return bytes
  for (const category of HIDDEN_DATA_CATEGORIES) {
    const handler = HANDLERS[kind][category]
    if (handler && categories.includes(category) && handler.inspect(pkg)) handler.remove(pkg)
  }
  return pkg.save(kind)
}
