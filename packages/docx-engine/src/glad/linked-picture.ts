// SPDX-License-Identifier: Apache-2.0
// Linked pictures are not downloaded (docs/spec/editors.md, Docs › Linked pictures): a
// picture whose relationship is external shows this placeholder instead of its address.
// Saving keeps the link, since the paragraph's original XML is written back.

/**
 * A grey frame with a picture sign, fitting whatever box it is drawn in: no intrinsic
 * size, the sign centred and never stretched. Nothing in it loads anything.
 */
export const LINKED_PICTURE_PLACEHOLDER =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">' +
      '<rect width="100%" height="100%" fill="#f2f2f2" stroke="#bfbfbf" stroke-width="2"/>' +
      '<svg width="100%" height="100%" viewBox="-36 -36 96 96">' +
      '<rect x="1" y="4" width="22" height="16" rx="1" fill="none" stroke="#8c8c8c" stroke-width="1.5"/>' +
      '<circle cx="8" cy="9" r="2" fill="#8c8c8c"/>' +
      '<path d="M2 19l6-6 4 4 3-3 7 5z" fill="#8c8c8c"/>' +
      '</svg></svg>',
  )

/** A relationship the engine must not hand to the page: an external (or absolute web) target. */
export const isLinkedTarget = (rel: { targetMode?: string; target: string }): boolean =>
  rel.targetMode === 'External' || /^https?:\/\//i.test(rel.target)

/** Whether any part of the document links a picture from outside the package. */
export async function hasLinkedPictures(zip: {
  files: Record<string, { name: string; async(type: 'string'): Promise<string> }>
}): Promise<boolean> {
  for (const file of Object.values(zip.files)) {
    if (!/^word\/(?:.*\/)?_rels\/[^/]+\.rels$/.test(file.name)) continue
    const xml = await file.async('string')
    for (const [tag] of xml.matchAll(/<Relationship\b[^>]*>/g))
      if (
        /\/image["']/.test(tag) &&
        /TargetMode\s*=\s*["']External["']|Target\s*=\s*["']https?:\/\//i.test(tag)
      )
        return true
  }
  return false
}
