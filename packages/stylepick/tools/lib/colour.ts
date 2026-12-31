// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { colourFromDefinition, colourFromSwatch, type ColourValues } from '../../src/items/colour'
import type { ItemOption } from '../../src/items/types'
import { readJson } from './data'

interface Picture {
  id: string
  style: string
  theme: string
  status: string
  palette: { hex: string; area: number }[]
}

/**
 * Each style's palette hexes from its accepted still and scene pictures, in manifest order.
 * Person pictures (theme `person`) came later; style colours stay with still and scene.
 */
export function styleSwatches(root: string): Map<string, string[]> {
  const swatches = new Map<string, string[]>()
  for (const p of readJson<Picture[]>('stimuli/manifest.json', root))
    if (p.status === 'accepted' && (p.theme === 'still' || p.theme === 'scene'))
      swatches.set(p.style, [...(swatches.get(p.style) ?? []), ...p.palette.map((c) => c.hex)])
  return swatches
}

/** A style's authored swatch: the `swatch` of its English style fragment, or null. */
export function definitionSwatch(styleId: string, root: string): string[] | null {
  const file = join(root, 'ai/prompts/en/style', `${styleId}.md`)
  if (!existsSync(file)) return null
  const m = /^swatch:\s*\[(.*)\]/m.exec(readFileSync(file, 'utf8'))
  const hexes = m?.[1]?.match(/#[0-9A-Fa-f]{6}/g)
  return hexes?.length ? hexes : null
}

/**
 * The `from-style:<id>` colour options: from the style definition's swatch (its defining colours),
 * else from its accepted still and scene pictures. A dark-led style (luminance ≤ −1) keeps its
 * darkest colour as its dark ground.
 */
export function coloursFromStyles(styleIds: string[], root: string): ItemOption<ColourValues>[] {
  const swatches = styleSwatches(root)
  const styles = existsSync(join(root, 'data/styles.json'))
    ? readJson<{ id: string; temperament: { luminance: number } }[]>('data/styles.json', root)
    : []
  const luminance = new Map(styles.map((s) => [s.id, s.temperament.luminance]))
  return styleIds.map((id) => {
    const defined = definitionSwatch(id, root)
    const option = defined
      ? colourFromDefinition(id, defined, { darkLed: (luminance.get(id) ?? 0) <= -1 })
      : colourFromSwatch(id, [...new Set(swatches.get(id) ?? [])])
    const tuned = HAND_TUNED[id]
    if (tuned)
      option.values = {
        light: { ...option.values.light, ...tuned.light },
        dark: { ...option.values.dark, ...tuned.dark },
      }
    return option
  })
}

/**
 * Roles tuned by hand over the generated palette (docs/spec/stylepick.md 4.2, Colour), kept here
 * so a rerun of `build-colour.ts` keeps them.
 */
const HAND_TUNED: Record<
  string,
  { light?: Partial<ColourValues['light']>; dark?: Partial<ColourValues['dark']> }
> = {
  // a black ground, white as the main colour for inverted blocks with black labels, two greys
  'monochrome-ui': {
    dark: {
      ground: '#0A0A0A',
      surface: '#1C1C1C',
      text: '#F5F5F5',
      muted: '#9E9E9E',
      primary: '#FFFFFF',
      accent: '#BDBDBD',
      accent2: '#7A7A7A',
      line: '#3A3A3A',
    },
  },
  // a dark warm grey ground, low-contrast pale grey text, a mid grey main colour for white labels
  'e-ink': {
    dark: {
      ground: '#2C2C2A',
      surface: '#383835',
      text: '#C8C7C2',
      muted: '#8E8D89',
      primary: '#767674',
      accent: '#A9A8A3',
      accent2: '#5C5C59',
      line: '#444441',
    },
  },
  // white cards on the light grey canvas
  'soft-utility-ui': { light: { surface: '#FFFFFF' } },
  // pale tinted light grounds instead of the swatch's saturated screen green or amber
  ascii: { light: { ground: '#EFFAF0', surface: '#DFF1E0', muted: '#5E6E5F', line: '#C1D9C2' } },
  wireframe: {
    light: { ground: '#EFFBF1', surface: '#DDF1E1', muted: '#5D6E60', line: '#BFD9C4' },
  },
  'rave-flyer': {
    light: { ground: '#F0FAEF', surface: '#E1F1DE', muted: '#606E5D', line: '#C3D8C0' },
  },
  'led-matrix': {
    light: { ground: '#FDF6EA', surface: '#F6EAD5', muted: '#726756', line: '#DFCFB4' },
  },
  'cassette-futurism': {
    light: { ground: '#F0FAEF', surface: '#E1F1DE', muted: '#606E5D', line: '#C3D8C0' },
  },
  'net-art': {
    light: { ground: '#F0FAEF', surface: '#E0F1DE', muted: '#5F6E5E', line: '#C3D8C0' },
  },
  // a deeper coral and lime on the pale page, where the swatch's own lime is all but invisible
  'inflatable-3d': { light: { accent: '#E8401F', accent2: '#648A00' } },
  // sepia leads, the night tint supports it
  'silent-film': { light: { primary: '#8F5F26', accent: '#5F8296', accent2: '#C08F4F' } },
  // a dark ground of the style's own wool, blue pencil, steel or ink instead of the primary's deep red
  'embroidered-frieze': {
    // the gold wool deep enough for a chart on linen
    light: { accent: '#93691C' },
    dark: {
      ground: '#1A2C36',
      surface: '#263A45',
      text: '#EFE6D2',
      muted: '#A3AFB2',
      line: '#3B4F59',
    },
  },
  'pencil-test': {
    dark: {
      ground: '#21344A',
      surface: '#2F435A',
      text: '#F1EDE2',
      muted: '#93A1B0',
      line: '#42566D',
    },
  },
  knolling: {
    // brass and steel strong enough for a chart on their pages
    light: { accent: '#946C28' },
    dark: {
      accent2: '#5F93A8',
      ground: '#1F3540',
      surface: '#2D4450',
      text: '#EFECE6',
      muted: '#8FA1A9',
      line: '#405762',
    },
  },
  gyotaku: {
    dark: {
      ground: '#1C2B31',
      surface: '#28383E',
      text: '#F0EADD',
      muted: '#A3AFB2',
      line: '#3D4D53',
    },
  },
}

export const colourFromStyle = (styleId: string, root: string) =>
  coloursFromStyles([styleId], root)[0]!
