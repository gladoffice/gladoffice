// SPDX-License-Identifier: Apache-2.0
// The built-in bodies' maps on our own origin (docs/spec/slides-stage.md, 9.5): NASA and USGS
// public domain pictures, resized to WebP (ASSET-MODIFICATIONS.md). The editor reads them from
// here; an export copies the ones its bodies use into `assets/` and gives the runtime their
// addresses (`StageFrame.assets`).
import earth from './earth-2k.webp?url'
import earthLight from './earth-1k.webp?url'
import earthNight from './earth-night-2k.webp?url'
import moon from './moon-2k.webp?url'
import type { BodyMaps } from '../scenery'

export const BODY_MAPS: BodyMaps = {
  earth,
  'earth-light': earthLight,
  'earth-night': earthNight,
  moon,
}

/** the maps each body draws with */
export const MAPS_OF: Readonly<Record<string, readonly string[]>> = {
  earth: ['earth', 'earth-light', 'earth-night'],
  moon: ['moon'],
}
