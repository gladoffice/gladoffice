// SPDX-License-Identifier: MIT
// Types for picture-library.mjs (plain JavaScript, run by Node and bundled by the shell).

export const STYLE_PICTURE_SUBJECTS: Readonly<{
  still: 'still-life'
  scene: 'landscape'
  person: 'person'
}>
export const STYLE_PICTURE_NAME_RE: RegExp
export const PICTURE_FLAGS: readonly ['crop-square-tight']
export const SQUARE_TIGHT_MIN_ASPECT: number
export function pictureFitsSlot(
  record: { flags?: readonly string[] },
  slot: { width: number; height: number },
): boolean
