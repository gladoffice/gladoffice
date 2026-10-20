// SPDX-License-Identifier: Apache-2.0
/** bun tools/items/build-colour.ts — data/items/colour.json from the 408 byeskills palettes. */
import { rolesFromPalette, vividColour, type PaletteColours } from '../../src/items/colour'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { coloursFromStyles } from '../lib/colour'
import { ROOT, readJson } from '../lib/data'
import { writeItem } from '../lib/items'

interface Source {
  id: string
  name: Record<string, string>
  colors: PaletteColours
  mode: 'light' | 'dark'
  tone: string
  scheme: string
}

// What each tone and scheme suggests about temperament (−2…2 per axis), summed and clamped.
const TONE: Record<string, Record<string, number>> = {
  vivid: { intensity: 1, boldness: 1 },
  earth: { nature: -2, era: -1 },
  light: { luminance: 2 },
  deep: { luminance: -1, maturity: -1 },
  muted: { intensity: -1 },
  pastel: { sweetness: -2, luminance: 1, maturity: 1 },
  dusk: { luminance: -1, era: -1 },
  neon: { nature: 2, intensity: 2, era: 1 },
}
const SCHEME: Record<string, Record<string, number>> = {
  monochromatic: { intensity: -1 },
  analogous: { intensity: -1 },
  'neutral-accent': { intensity: -1 },
  bw: { intensity: -1 },
  complementary: { intensity: 1 },
  'split-complementary': { intensity: 1 },
  triadic: { intensity: 1 },
  tetradic: { intensity: 1 },
  drenched: { boldness: 2 },
}

function temperament(p: Source): Record<string, number> {
  const t: Record<string, number> = {}
  for (const part of [TONE[p.tone] ?? {}, SCHEME[p.scheme] ?? {}])
    for (const [axis, v] of Object.entries(part)) t[axis] = (t[axis] ?? 0) + v
  if (p.mode === 'dark') t.luminance = -2
  for (const axis of Object.keys(t)) t[axis] = Math.max(-2, Math.min(2, t[axis]!))
  return t
}

const palettes = readJson<{ palettes: Source[] }>('data/palettes.json').palettes
const options = palettes.map((p) => ({
  id: p.id,
  name: p.name,
  suits: { temperament: temperament(p) },
  values: rolesFromPalette(p.colors, p.scheme),
}))
// full-colour grounds: twelve hues, each bright and deep (Tom, 2026-10-20)
const HUES: [number, string][] = [
  [25, 'red'],
  [55, 'orange'],
  [80, 'amber'],
  [105, 'yellow'],
  [130, 'lime'],
  [150, 'green'],
  [180, 'teal'],
  [215, 'cyan'],
  [255, 'blue'],
  [285, 'indigo'],
  [315, 'violet'],
  [350, 'pink'],
]
const vivid = HUES.flatMap(([hue, name]) =>
  (['bright', 'deep'] as const).map((kind) => ({
    id: `vivid-${kind}-${name}`,
    name: { en: `${kind === 'bright' ? 'Vivid' : 'Deep'} ${name}` },
    suits: {
      temperament:
        kind === 'bright'
          ? { intensity: 2, boldness: 2, maturity: 1 }
          : { intensity: 1, boldness: 2, luminance: -1 },
    },
    values: vividColour(hue, kind),
  })),
)
writeItem('colour', [...options, ...vivid], ROOT)
// every style's own palette, the default colour of that style (docs/spec/stylepick.md 4.3)
const styleIds = readJson<{ id: string }[]>('data/styles.json').map((s) => s.id)
const own = coloursFromStyles(styleIds, ROOT)
writeFileSync(join(ROOT, 'data/items/style-colours.json'), JSON.stringify(own, null, 1) + '\n')
console.log(`wrote ${options.length} colour options and ${own.length} style palettes`)
