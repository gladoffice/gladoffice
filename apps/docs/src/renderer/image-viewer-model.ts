// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract viewer sizing and props for the Docs Svelte viewer.
import type { Lang } from '@gladoffice/i18n'
// This pure dictionary avoids importing the shared React UI barrel.
export { IMAGE_VIEWER_TITLES } from '../../../../packages/ui/src/strings-image-viewer'
export interface ImageViewerLabels {
  zoomIn: string
  zoomOut: string
  actualSize: string
  fitToWindow: string
  save: string
  close: string
}
export interface ImageViewerProps {
  src: string
  alt?: string
  labels: ImageViewerLabels
  onClose(): void
  onSave?(): void
  lang?: Lang
  documentKey?: unknown
  returnFocus?: HTMLElement | null
}
export interface ImageDimensions {
  w: number
  h: number
}
export const IMAGE_ZOOM_STEP = 1.25
export function validImageSize(size: ImageDimensions | null): size is ImageDimensions {
  return !!size && Number.isFinite(size.w) && Number.isFinite(size.h) && size.w > 0 && size.h > 0
}
export function fitImageScale(size: ImageDimensions | null, width: number, height: number) {
  if (!validImageSize(size)) return 1
  return Math.min(1, Math.max(1, width - 96) / size.w, Math.max(1, height - 152) / size.h)
}
export function clampImageScale(value: number) {
  return Math.min(16, Math.max(0.05, value))
}
