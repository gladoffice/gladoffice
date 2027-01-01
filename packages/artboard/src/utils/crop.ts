// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { ImageElement } from '../types'

/** a usable stretch crop: fractions in [-1, 1) that leave some of the image */
export function validStretch(s: unknown): s is NonNullable<ImageElement['stretch']> {
  if (typeof s !== 'object' || s === null) return false
  const v = s as Record<string, unknown>
  const ok = (k: string) =>
    typeof v[k] === 'number' && Number.isFinite(v[k]) && Math.abs(v[k] as number) < 1
  return (
    ['l', 't', 'r', 'b'].every(ok) &&
    1 - (v.l as number) - (v.r as number) > 0.01 &&
    1 - (v.t as number) - (v.b as number) > 0.01
  )
}

/**
 * Where the image lies in the box (px): cover-fit from the crop model, or PowerPoint's
 * stretch crop when the picture has one (schema 3).
 */
export function cropGeometry(el: ImageElement) {
  if (el.stretch && validStretch(el.stretch)) {
    const { l, t, r, b } = el.stretch
    const imgW = el.width / (1 - l - r)
    const imgH = el.height / (1 - t - b)
    return { imgW, imgH, left: 0 - l * imgW, top: 0 - t * imgH }
  }
  const aspect = el.naturalAspect || el.width / el.height || 1
  const boxAspect = el.width / el.height
  let imgW: number
  let imgH: number
  if (aspect > boxAspect) {
    imgH = el.height * el.cropScale
    imgW = imgH * aspect
  } else {
    imgW = el.width * el.cropScale
    imgH = imgW / aspect
  }
  const left = -(imgW - el.width) * el.cropX
  const top = -(imgH - el.height) * el.cropY
  return { imgW, imgH, left, top }
}

/**
 * Where the image lies when it is then mirrored about its own centre, as a CSS transform
 * does: a flip mirrors what the box shows, never which part of the image it shows
 * (docs/spec/editors/design-slides-more.md).
 */
export function flippedCropGeometry(el: ImageElement) {
  const crop = cropGeometry(el)
  if (el.flipH) crop.left = el.width - crop.imgW - crop.left
  if (el.flipV) crop.top = el.height - crop.imgH - crop.top
  return crop
}

/** the mark of a picture the user's AI provider made (docs/format/glad.md, Extensions) */
export const GENERATED_MARK = 'com.gladoffice.generated'

/** Gives `el` another picture, its crop centred: a library `picture` counts as chosen by hand,
 * else it is the user's own; `asset`: the SVG sample; `alt`: what the library says it shows. */
export type NewPicture = [
  src: string,
  aspect: number,
  picture?: string,
  asset?: string,
  alt?: string,
]
export function takePicture(
  el: ImageElement,
  ...[src, aspect, picture, asset, alt]: NewPicture
): void {
  dropLibraryAlt(el)
  if (alt) el.alt ??= alt
  el.generated = el.slot = el.assetPack = undefined
  el.src = src
  el.assetId = asset
  if (picture) {
    el.picture = picture
    if (!el.custom?.includes('picture')) el.custom = [...(el.custom ?? []), 'picture']
  } else {
    delete el.picture
    delete el.pictureOrigin
  }
  el.naturalAspect = aspect
  el.cropX = el.cropY = 0.5
  el.cropScale = 1
  delete el.stretch
  dropGeneratedMark(el)
}

/**
 * A library picture's text goes with it; one written by hand (custom.ts) and decoration stay
 * (docs/spec/document-accessibility.md, Part G).
 */
export function dropLibraryAlt(el: ImageElement): void {
  if (el.picture && el.alt && !el.custom?.includes('alt')) delete el.alt
}

/** Another picture in place of a generated one is not the AI's. */
export function dropGeneratedMark(el: ImageElement): void {
  if (el.extensions && GENERATED_MARK in el.extensions) {
    const { [GENERATED_MARK]: _, ...kept } = el.extensions
    if (Object.keys(kept).length) el.extensions = kept
    else delete el.extensions
  }
}
