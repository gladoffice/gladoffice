// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// A picture's filters, recolour and zoom, and its Living Photo (docs/spec/living-photo.md,
// 2); types.ts re-exports them.
import type { LivingPhoto } from '@gladoffice/living-photo'

export type { LivingPhoto }

export interface ImageFilters {
  brightness: number // 100 = neutral
  contrast: number // 100
  saturate: number // 100
  blur: number // px, 0
  grayscale: number // 0..100
  sepia: number // 0..100
  hueRotate: number // deg, 0
}

export const NEUTRAL_FILTERS: ImageFilters = {
  brightness: 100,
  contrast: 100,
  saturate: 100,
  blur: 0,
  grayscale: 0,
  sepia: 0,
  hueRotate: 0,
}

/** PowerPoint picture colour effects; colours are resolved #RRGGBB or #RRGGBBAA. */
export type ImageRecolor =
  | { kind: 'grayscale' }
  | { kind: 'duotone'; colors: [string, string] }
  | { kind: 'biLevel'; threshold: number }
  | { kind: 'clrChange'; from: string; to: string; useA: boolean }

/** PowerPoint's Slide Zoom and Section Zoom (`section`: the section's id) */
export interface ImageZoom {
  kind: 'slide' | 'section'
  section?: string
  /** Return to Zoom: back to the zoom's slide after the target */
  return?: boolean
}

/** a picture that loops (docs/spec/living-photo.md, 2); kept unchanged with the switch off */
export interface LivingImage {
  living?: LivingPhoto
}

/** pixel art (docs/spec/editors/design-styles.md, Pixel-art pictures) */
export interface PixelArt {
  /** draw this picture with nearest-neighbour pixels at any size; absent: smooth */
  pixelated?: boolean
}

/** how a picture element is drawn beyond its crop and filters */
export interface PictureLook extends LivingImage, PixelArt {}
