// SPDX-License-Identifier: Apache-2.0
// The fly-through's names in the UI (docs/spec/fly-through.md, 4.1): message keys of the artboard
// dictionary.
import type { FlyThroughKind } from '../types-fly-through'
import type { MessageKey } from '../i18n/en'

export const FLY_THROUGH_KIND_NAMES: Record<FlyThroughKind, MessageKey> = {
  strip: 'Platformer|fly-through kind',
  model: '3D object|fly-through kind',
  road: 'Depth road|fly-through kind',
  space: '3D space|fly-through kind',
  canvas: '2D canvas|fly-through kind',
  fixed: 'Fixed camera|fly-through kind',
}

/** the Fly-through toggle's name, and the website note that its sections are the stops */
export const FLY_THROUGH_NAME: MessageKey = 'Fly-through|fly-through'
export const SITE_STOPS_NOTE: MessageKey = 'Sections are the stops|website fly-through'
