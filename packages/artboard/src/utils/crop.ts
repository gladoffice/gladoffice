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
