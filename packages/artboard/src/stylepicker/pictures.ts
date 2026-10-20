// SPDX-License-Identifier: Apache-2.0
// Style pictures are named `<style>--still|scene|person` (packages/templates/IMAGES.md,
// Style pictures).

export type PictureKind = 'still' | 'scene' | 'person'

/** the kind of a style picture, from its name */
export function pictureKind(name: string): PictureKind | undefined {
  const kind = /--(still|scene|person)$/.exec(name)?.[1]
  return kind as PictureKind | undefined
}

/** a "Not sure?" round names pictures, or styles: a style shows its still life */
export const roundPicture = (value: string) => (pictureKind(value) ? value : `${value}--still`)
