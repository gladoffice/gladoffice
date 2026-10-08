// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { ImageElement } from '../types'

/** cover-fit geometry for the crop model */
export function cropGeometry(el: ImageElement) {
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
