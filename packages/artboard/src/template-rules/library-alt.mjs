// SPDX-License-Identifier: Apache-2.0
/**
 * The `alt` that the picture library gave a picture (docs/spec/document-accessibility.md,
 * Part G): plain JavaScript, run by Node (the template build) and by the editor.
 */
export const LIBRARY_ALT = 'com.gladoffice.library-alt'

// the mark is the text itself, so every edit of `alt`, by whatever path, makes it the user's
export const hasLibraryAlt = (el) => el.alt !== undefined && el.alt === el.extensions?.[LIBRARY_ALT]

/** Takes the library's text off `el` and gives it `alt` (`''`: decoration) instead; any other
 * text stays. */
export function setLibraryAlt(el, alt) {
  if (hasLibraryAlt(el)) delete el.alt
  ownAlt(el)
  if (alt === undefined || el.alt !== undefined) return
  el.alt = alt
  el.extensions = { ...el.extensions, [LIBRARY_ALT]: alt }
}

/** The `alt` of `el` is the user's from now on. */
export function ownAlt(el) {
  if (!el.extensions || !(LIBRARY_ALT in el.extensions)) return
  const { [LIBRARY_ALT]: _, ...kept } = el.extensions
  if (Object.keys(kept).length) el.extensions = kept
  else delete el.extensions
}
