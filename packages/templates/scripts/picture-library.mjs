// SPDX-License-Identifier: MIT
/**
 * The picture library's shared rules (IMAGES.md, Style pictures; docs/spec/stylepick.md,
 * Picture library). Pure, no Node APIs: the import tool, the validator and the picture
 * ranking (stylepick step 6) use the same definitions.
 */

/** The themes of the style pictures and the subject each records. */
export const STYLE_PICTURE_SUBJECTS = Object.freeze({
  still: 'still-life',
  scene: 'landscape',
  person: 'person',
})

/**
 * A style picture's file name: `<style>--<theme>.webp`, with `img<N>-` in front on picture site
 * N ≥ 1 (`stylePictureFile`, @gladoffice/stylepick/picker/pictures); groups: style, theme.
 */
export const STYLE_PICTURE_NAME_RE =
  /^(?:img[1-9]\d*-)?([a-z0-9]+(?:-[a-z0-9]+)*)--(still|scene|person)\.webp$/

/** Flags a picture record may carry. */
export const PICTURE_FLAGS = Object.freeze(['crop-square-tight'])

/** Narrowest slot (width / height) a `crop-square-tight` picture may fill. */
export const SQUARE_TIGHT_MIN_ASPECT = 1.3

/**
 * Whether the picture of `record` may fill a slot of `slot.width` × `slot.height`. A
 * picture flagged `crop-square-tight` is fine at 3:2 but loses part of its subject in a
 * square or portrait crop, so it is skipped for a slot narrower than 1.3:1.
 * @param {{ flags?: readonly string[] }} record
 * @param {{ width: number, height: number }} slot
 * @returns {boolean}
 */
export function pictureFitsSlot(record, slot) {
  if (record.flags?.includes('crop-square-tight'))
    return slot.width / slot.height >= SQUARE_TIGHT_MIN_ASPECT
  return true
}
