// SPDX-License-Identifier: Apache-2.0
// The stage's names in the UI (docs/spec/slides-stage.md, 4.1): message keys of the artboard
// dictionary.
import type { StageKind } from '../types-stage'
import type { MessageKey } from '../i18n/en'

export const STAGE_KIND_NAMES: Record<StageKind, MessageKey> = {
  strip: 'Platformer|stage kind',
  model: '3D object|stage kind',
  road: 'Depth road|stage kind',
  space: '3D space|stage kind',
  canvas: '2D canvas|stage kind',
  fixed: 'Fixed camera|stage kind',
}

/** the Stage toggle's name, and the website note that its sections are the stops */
export const STAGE_NAME: MessageKey = 'Stage|continuous stage'
export const SITE_STOPS_NOTE: MessageKey = 'Sections are the stops|website stage'
