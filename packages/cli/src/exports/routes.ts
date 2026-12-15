// SPDX-License-Identifier: Apache-2.0
// Every area's headless export routes (exports/types.ts), merged for `convert` and `export`.
import { AUDIO_EXPORTS } from './audio-routes'
import { DATA_EXPORTS } from './data-routes'
import { DESIGN_EXPORTS } from './design-routes'
import { IMAGE_EXPORTS } from './image-routes'
import { MUSIC_EXPORTS } from './music-routes'
import { OFFICE_EXPORTS } from './office-routes'
import { PDF_EXPORTS } from './pdf-routes'
import { SVG_EXPORTS } from './svg-routes'
import type { ExportArea } from './types'
import { VIDEO_EXPORTS } from './video-routes'

export const EXPORT_AREAS: readonly ExportArea[] = [
  OFFICE_EXPORTS,
  DESIGN_EXPORTS,
  SVG_EXPORTS,
  IMAGE_EXPORTS,
  AUDIO_EXPORTS,
  VIDEO_EXPORTS,
  MUSIC_EXPORTS,
  PDF_EXPORTS,
  DATA_EXPORTS,
]

/** the area that exports `.from` to `to`, if any */
export function exportArea(from: string, to: string): ExportArea | undefined {
  return EXPORT_AREAS.find((area) => area.routes[from]?.includes(to))
}
