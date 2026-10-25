// SPDX-License-Identifier: Apache-2.0
/**
 * Stimulus image facts the engine and the cards need (from stimuli/manifest.json): each image's
 * palette and how light its left 40% is. Shared by the site and the tests; no DOM.
 */
import { mainColour } from './profile'
import type { ImageLookup, Theme } from './session'

export interface StimulusEntry {
  /** `<style>--<theme>`. */
  id: string
  /** Palette hexes, largest area first. */
  palette: string[]
  /** Mean OKLCH lightness of the left 40% (where bleed layouts set text). */
  leftZoneL: number
}

export interface StimulusLookups {
  images: ImageLookup
  imageSwatch: (style: string) => string[] | null
  leftZone: (id: string) => number | null
  has: (id: string) => boolean
  /** Both of a style's pictures exist (the engine's `available`). */
  pictured: (style: string) => boolean
}

/** Lookups over the manifest; styles without an image fall back to their fragment swatch. */
export function stimulusLookups(
  entries: StimulusEntry[],
  swatchOf: (style: string) => string[] | null,
): StimulusLookups {
  const byId = new Map(entries.map((e) => [e.id, e]))
  const themes: Theme[] = ['still', 'scene']
  return {
    images: (style, theme) => {
      const e = byId.get(`${style}--${theme}`)
      const hex = e ? mainColour(e.palette.map((h) => ({ hex: h }))) : swatchOf(style)?.[0]
      return hex ? { mainHex: hex } : null
    },
    imageSwatch: (style) => {
      const e = themes.map((t) => byId.get(`${style}--${t}`)).find(Boolean)
      return e ? e.palette : swatchOf(style)
    },
    leftZone: (id) => byId.get(id)?.leftZoneL ?? null,
    has: (id) => byId.has(id),
    pictured: (style) => themes.every((t) => byId.has(`${style}--${t}`)),
  }
}
