// SPDX-License-Identifier: Apache-2.0
// Background layer presets (docs/spec/fly-through.md, 12.4): a few landscapes of the asset
// library's parallax sets, and every platformer theme's sky, backdrop, bands and pieces at
// their old factors. Data, and the layers each preset fills.
import type { FlyThroughBackLayer } from '../../types-fly-through'
import { PARALLAX } from '../strip/world'
import { STRIP_THEMES, type StripTheme } from '../strip/themes'
import { layerFits } from './fit'

export interface LayerPreset {
  id: string
  /** a landscape, or a platformer theme's */
  group: 'landscape' | 'platformer'
  layers: FlyThroughBackLayer[]
}

/** a platformer theme's background layers: the old sky, far, mid and front at their factors */
export function themeLayers(theme: StripTheme): FlyThroughBackLayer[] {
  const out: FlyThroughBackLayer[] = [{ colors: [...theme.sky], depth: 0 }]
  if (theme.backdrop) out.push({ asset: theme.backdrop, depth: 0, repeat: 'none', align: 'center' })
  for (const name of ['far', 'mid'] as const) {
    const band = theme[name]
    if (band)
      out.push({
        asset: band.asset,
        depth: PARALLAX[name],
        height: band.height ?? 0.3,
        ...(band.lift ? { lift: band.lift } : {}),
        ...(band.mirror ? { mirror: true } : {}),
        ...(band.opacity !== undefined ? { opacity: band.opacity } : {}),
      })
    for (const s of theme.scatter.filter((s) => s.layer === name))
      out.push({ pieces: pieceSet(s), depth: PARALLAX[name] })
  }
  for (const s of theme.scatter.filter((s) => s.layer === 'front'))
    out.push({ pieces: pieceSet(s), depth: PARALLAX.front })
  if (theme.foreground) out.push({ ...theme.foreground, mirror: true, depth: PARALLAX.front })
  return out
}

const pieceSet = (s: StripTheme['scatter'][number]) => ({
  assets: [...s.assets],
  every: s.every,
  ...(s.height ? { height: s.height } : {}),
  lift: [...s.lift] as [number, number],
})

/** a landscape of the library's `layer-back`, `-mid` and `-front` set under a sky gradient */
const landscape = (id: string, set: string, sky: [string, string]): LayerPreset => ({
  id,
  group: 'landscape',
  layers: [
    { colors: sky, depth: 0 },
    { asset: `${set}-layer-back-flat-cut`, depth: 0.2, height: 0.5, mirror: true },
    { asset: `${set}-layer-mid-flat-cut`, depth: 0.5, height: 0.45, mirror: true },
    // sunk, so at rest only its tops show along the frame's bottom
    { asset: `${set}-layer-front-flat-cut`, depth: 1.3, height: 0.3, lift: -0.2, mirror: true },
  ],
})

export const LAYER_PRESETS: LayerPreset[] = [
  landscape('snow-mountains', 'nature-mountain-trail', ['#a9c8e4', '#eef4fa']),
  landscape('meadow', 'nature-countryside', ['#8ec9ee', '#e6f4ea']),
  landscape('city', 'buildings-city-skyline-night', ['#141a3c', '#4b4f86']),
  landscape('starry-sky', 'nature-sky-night', ['#03050f', '#1a2150']),
  landscape('winter-forest', 'nature-winter-forest', ['#a3c7e6', '#eef4f9']),
  landscape('alpine-ridge', 'nature-alpine-ridge', ['#4f93d8', '#e4f0fa']),
  landscape('ski-jump', 'nature-ski-jump', ['#8cc0e8', '#edf4fa']),
  landscape('snowy-village', 'buildings-snowy-village', ['#9ccbe9', '#eef5fa']),
  landscape('swimming-pool', 'buildings-swimming-pool', ['#a9dcee', '#eaf7f5']),
  landscape('gymnasium', 'buildings-gymnasium', ['#e8edf1', '#f7f1e4']),
  landscape('beach', 'nature-beach', ['#86cdee', '#f6f0da']),
  landscape('open-water-surf', 'nature-open-water', ['#7fcff0', '#eaf6f2']),
  {
    // a static Moon backdrop: every layer stands (depth 0), so it fits every kind that takes
    // standing layers, a 3D object included (fit.ts); not a road, whose ground layers it has
    id: 'lunar',
    group: 'landscape',
    layers: [
      { colors: ['#000000', '#0a0d16'], depth: 0 },
      { asset: 'nature-lunar-stars-flat-cut', depth: 0, repeat: 'both' },
      {
        asset: 'nature-earth-crescent-flat-cut',
        depth: 0,
        repeat: 'none',
        align: 'top',
        height: 0.2,
        lift: -0.1,
      },
      { asset: 'nature-lunar-surface-layer-back-flat-cut', depth: 0, height: 0.5, mirror: true },
      { asset: 'nature-lunar-surface-layer-mid-flat-cut', depth: 0, height: 0.45, mirror: true },
      {
        asset: 'nature-lunar-surface-layer-front-flat-cut',
        depth: 0,
        height: 0.3,
        lift: -0.2,
        mirror: true,
      },
    ],
  },
  ...STRIP_THEMES.map((theme) => ({
    id: `platformer-${theme.id}`,
    group: 'platformer' as const,
    layers: themeLayers(theme),
  })),
]

/** the preset by id */
export const layerPreset = (id: string) => LAYER_PRESETS.find((p) => p.id === id)

/** the presets a kind is offered: those whose every layer fits it (12.1 and 12.5) */
export const presetsFor = (kind: string | undefined, presets = LAYER_PRESETS): LayerPreset[] =>
  presets.filter(({ layers }) => layers.every((layer) => layerFits(kind, layer)))

/** every library asset a set of layers draws */
export const layerAssetIds = (layers: readonly FlyThroughBackLayer[]) => [
  ...new Set(layers.flatMap((l) => [...(l.asset ? [l.asset] : []), ...(l.pieces?.assets ?? [])])),
]
