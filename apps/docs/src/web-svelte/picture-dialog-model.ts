// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract crop geometry and share framework-free Svelte dialog props.
import type { Lang } from '@gladoffice/i18n'

export const PREVIEW_MAX = 520
export const DEFAULT_TOLERANCE = 30
const MIN_CROP_PX = 16
export interface PictureDialogProps {
  dataUrl: string
  lang: Lang
  onApply(dataUrl: string): void | Promise<void>
  onCancel(): void
  canEdit?: boolean
  documentKey?: unknown
  canApply?: () => boolean
  returnFocus?: HTMLElement | null
}
export interface CropRect {
  l: number
  t: number
  r: number
  b: number
}
export type CropHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'move'
export const CROP_HANDLES: CropHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
export function fitCropPreview(
  naturalWidth: number,
  naturalHeight: number,
  maxWidth = PREVIEW_MAX,
  maxHeight = PREVIEW_MAX,
): { w: number; h: number } {
  const scale = Math.min(1, maxWidth / naturalWidth, maxHeight / naturalHeight)
  return {
    w: Math.max(1, Math.round(naturalWidth * scale)),
    h: Math.max(1, Math.round(naturalHeight * scale)),
  }
}
/** Deltas are preview pixels; the result always remains within the original image. */
export function moveCrop(
  start: CropRect,
  handle: CropHandle,
  dx: number,
  dy: number,
  view: { w: number; h: number },
): CropRect {
  dx /= view.w
  dy /= view.h
  let { l, t, r, b } = start
  const w = r - l
  const h = b - t
  const minW = Math.min(w, MIN_CROP_PX / view.w)
  const minH = Math.min(h, MIN_CROP_PX / view.h)
  if (handle === 'move') {
    l = Math.min(Math.max(0, start.l + dx), 1 - w)
    t = Math.min(Math.max(0, start.t + dy), 1 - h)
    r = l + w
    b = t + h
  } else {
    if (handle.includes('w')) l = Math.min(Math.max(0, start.l + dx), start.r - minW)
    if (handle.includes('e')) r = Math.max(Math.min(1, start.r + dx), start.l + minW)
    if (handle.includes('n')) t = Math.min(Math.max(0, start.t + dy), start.b - minH)
    if (handle.includes('s')) b = Math.max(Math.min(1, start.b + dy), start.t + minH)
  }
  return { l, t, r, b }
}
