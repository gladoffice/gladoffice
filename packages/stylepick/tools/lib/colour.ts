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
}

export const colourFromStyle = (styleId: string, root: string) =>
  coloursFromStyles([styleId], root)[0]!
