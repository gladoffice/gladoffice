// SPDX-License-Identifier: Apache-2.0
/** bun tools/items/build-colour.ts — data/items/colour.json from the 408 byeskills palettes. */
import {
  rolesFromPalette,
  vividColour,
  type ColourValues,
  type PaletteColours,
} from '../../src/items/colour'
import { COLOUR_ROLES } from '../../src/items/types'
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
// grey in every role, for a style whose never list rules out every hue (docs/spec/stylepick.md
// 4.5); given role by role, as rolesFromPalette tints what a palette leaves open
const greys = [
  {
    id: 'neutral-silver',
    name: { en: 'Silver grey' },
    light: ['#D9D9D9', '#C7C7C7', '#141414', '#4F4F4F', '#2B2B2B', '#5C5C5C', '#7D7D7D', '#A8A8A8'],
    dark: ['#3D3D3D', '#4B4B4B', '#F2F2F2', '#B8B8B8', '#D9D9D9', '#A8A8A8', '#8C8C8C', '#636363'],
  },
  {
    id: 'neutral-graphite',
    name: { en: 'Graphite' },
    light: ['#F4F4F4', '#E0E0E0', '#242424', '#666666', '#4A4A4A', '#7A7A7A', '#2E2E2E', '#C4C4C4'],
    dark: ['#2B2B2B', '#383838', '#E6E6E6', '#999999', '#BDBDBD', '#8F8F8F', '#E0E0E0', '#505050'],
  },
  {
    id: 'neutral-stone',
    name: { en: 'Stone grey' },
    light: ['#EEECE8', '#DDDAD4', '#26241F', '#69665F', '#55524B', '#857F77', '#3A3833', '#C3BFB7'],
    dark: ['#2E2C28', '#3B3935', '#E9E6E0', '#9F9B93', '#CFCBC2', '#A29D94', '#7C7870', '#54514B'],
  },
]
const roles = (hexes: string[]) =>
  Object.fromEntries(COLOUR_ROLES.map((role, i) => [role, hexes[i]!])) as ColourValues['light']
const neutral = greys.map(({ id, name, light, dark }) => ({
  id,
  name,
  suits: { temperament: { intensity: -2 } },
  values: { light: roles(light), dark: roles(dark) },
}))
writeItem('colour', [...options, ...vivid, ...neutral], ROOT)
// every style's own palette, the default colour of that style (docs/spec/stylepick.md 4.3)
const styleIds = readJson<{ id: string }[]>('data/styles.json').map((s) => s.id)
const own = coloursFromStyles(styleIds, ROOT)
writeFileSync(join(ROOT, 'data/items/style-colours.json'), JSON.stringify(own, null, 1) + '\n')
console.log(`wrote ${options.length} colour options and ${own.length} style palettes`)
