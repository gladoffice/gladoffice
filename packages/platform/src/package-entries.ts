// SPDX-License-Identifier: Apache-2.0
/**
 * The entries each package's reader reads (docs/spec/gladdoc.md, Ownership), in one copy:
 * what a folder save may remove when the previous manifest lists it, and what the gladdoc,
 * gladsheet and `.glad` checkers do not warn `unknown-entry` about. No imports but the media
 * types, so a checker loads nothing more with it.
 */
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE } from './zip-head'

/** A `.glad` medium: `media/<16 hex>.<ext>`, read only when the document names it. */
export const GLAD_MEDIA = /^media\/[0-9a-f]{16}\.[a-z0-9]{1,10}$/

/** Each package's fixed entries by its media type; `.gladdoc` parts and `.glad` media apart. */
export const PACKAGE_ENTRY: Readonly<Record<string, RegExp>> = {
  [GLADDOC_MIMETYPE]:
    /^(?:mimetype|document\.json|rels\.txt|raw\/[0-9a-f]{16}\.xml)$|^(?:parts|media)\//,
  [GLADSHEET_MIMETYPE]:
    /^(?:mimetype|workbook\.json|names\.txt|media\.txt|sheets\/[a-km-z2-9]{6}\.gst|styles\/[0-9a-f]{6,64}\.txt|cache\/[a-km-z2-9]{6}\.tsv)$|^(?:marks|parts|media)\//,
  [GLAD_MIMETYPE]: /^(?:mimetype|kind|document\.json|pages\/[^/]+\.json)$/,
}

/**
 * The entries a package's manifest makes its own: the fixed ones, a `.gladdoc`'s parts (each
 * its `file`, the `.gdt` files of its `dir`, the `.xml` files of its `entities`) and a
 * `.glad`'s media. Nothing for another media type.
 */
export function ownedBy(mimetype: string, manifest: object): (path: string) => boolean {
  const own = PACKAGE_ENTRY[mimetype]
  if (!own) return () => false
  const listed = mimetype === GLADDOC_MIMETYPE ? (manifest as { parts?: unknown }).parts : []
  const parts = (Array.isArray(listed) ? listed : []).filter(
    (part): part is { file?: unknown; dir?: unknown; entities?: unknown } =>
      typeof part === 'object' && part !== null,
  )
  const below = (folder: unknown, path: string, ext: string) =>
    typeof folder === 'string' && path.startsWith(`${folder}/`) && path.endsWith(ext)
  const media = mimetype === GLAD_MIMETYPE
  return (path) =>
    own.test(path) ||
    (media && GLAD_MEDIA.test(path)) ||
    parts.some(
      (part) =>
        part.file === path || below(part.dir, path, '.gdt') || below(part.entities, path, '.xml'),
    )
}
