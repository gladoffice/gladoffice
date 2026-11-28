// SPDX-License-Identifier: Apache-2.0
// The built-in bodies' maps on our own origin (docs/spec/fly-through.md, 9.5): NASA and USGS
// public domain pictures, resized to WebP (ASSET-MODIFICATIONS.md). The editor reads them from
// here; an export copies the ones its bodies use into `assets/` and gives the runtime their
// addresses (`FlyThroughFrame.assets`). Venus, Saturn, Uranus and Neptune are painted
// (`./procedural`) and the Sun is a shader: they have no file.
import earth from './earth-2k.webp?url'
import earthLight from './earth-1k.webp?url'
import earthNight from './earth-night-2k.webp?url'
import jupiter from './jupiter-2k.webp?url'
import mars from './mars-2k.webp?url'
import mercury from './mercury-2k.webp?url'
import moon from './moon-2k.webp?url'
import type { BodyMaps } from '../scenery'

export const BODY_MAPS: BodyMaps = {
  earth,
  'earth-light': earthLight,
  'earth-night': earthNight,
  moon,
  mercury,
  mars,
  jupiter,
}

/** the maps each body draws with */
export const MAPS_OF: Readonly<Record<string, readonly string[]>> = {
  earth: ['earth', 'earth-light', 'earth-night'],
  moon: ['moon'],
  mercury: ['mercury'],
  mars: ['mars'],
  jupiter: ['jupiter'],
}
