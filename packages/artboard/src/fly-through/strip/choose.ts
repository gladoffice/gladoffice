// SPDX-License-Identifier: Apache-2.0
// Choosing a platformer's theme and hero (docs/spec/fly-through.md, 3.1 and 4.3): the SVGs
// the fly-through draws are copied into `fly-through.assets`, so the file opens without the library; a
// humanoid hero's frames are sampled from its rig's motions (loaded here, on use).
import type { StripHero, StripFlyThrough } from '../../types-fly-through'
import { assetMeta } from './assets'
import { sampleHeroFrames } from './hero'
import { ofStyle, stripTheme, themeAssetIds, type StripTheme } from './themes'
import { layerAssetIds, themeLayers } from '../layers/presets'

/** a library asset's SVG by id (undefined when the library has no such asset) */
export type ReadAsset = (id: string) => Promise<string | undefined>

/** the hero for an asset: a humanoid-v1 one with its frames, a pixel one as it is */
export async function heroFor(id: string, svg: string): Promise<StripHero> {
  if (assetMeta(svg).rig !== 'humanoid-v1') return { asset: id }
  const { RIGS, MOTIONS } = await import('../../rig/library')
  const frames = sampleHeroFrames(svg, RIGS['humanoid-v1']!, MOTIONS['humanoid-v1']!)
  return frames ? { asset: id, frames } : { asset: id }
}

/** the assets still drawn: the theme's, the hero's and the items' own */
function keptAssets(flyThrough: StripFlyThrough, theme: StripTheme, read: Record<string, string>) {
  const ids = new Set([
    ...themeAssetIds(theme),
    ...layerAssetIds(flyThrough.layers ?? []),
    ...(flyThrough.hero ? [flyThrough.hero.asset] : []),
    ...(flyThrough.items ?? []).flatMap((i) => (i.asset ? [i.asset] : [])),
  ])
  const all = { ...(flyThrough.assets ?? {}), ...read }
  return Object.fromEntries([...ids].filter((id) => all[id]).map((id) => [id, all[id]!]))
}

/** what choosing a theme reads from the library: the SVGs it draws and its own hero */
export interface ThemeRead {
  /** SVGs by id, those not already held */
  assets: Record<string, string>
  /** the theme's own hero, its frames sampled; absent when the library has no such asset */
  hero?: StripHero
}

/** the theme's SVGs and its own hero read from the library (those in `held` are not read again) */
export async function readTheme(
  themeId: string,
  read: ReadAsset,
  held: Readonly<Record<string, string>> = {},
): Promise<ThemeRead> {
  const theme = stripTheme(themeId)
  const assets: Record<string, string> = {}
  await Promise.all(
    [...new Set([...themeAssetIds(theme), theme.hero])].map(async (id) => {
      if (held[id]) return
      const svg = await read(id)
      if (svg) assets[id] = svg
    }),
  )
  const heroSvg = assets[theme.hero] ?? held[theme.hero]
  return { assets, ...(heroSvg ? { hero: await heroFor(theme.hero, heroSvg) } : {}) }
}

/**
 * The fly-through with the theme `themeId`: its pieces copied in, the hero kept when it is of the
 * theme's style (else the theme's own), items' pieces of another style back to the role's.
 */
export async function chooseTheme(
  flyThrough: StripFlyThrough | undefined,
  themeId: string,
  read: ReadAsset,
): Promise<StripFlyThrough> {
  return withTheme(flyThrough, themeId, await readTheme(themeId, read, flyThrough?.assets))
}

/** `chooseTheme` from what `readTheme` read: synchronous, as the ops run (fly-through.md, 6) */
export function withTheme(
  flyThrough: StripFlyThrough | undefined,
  themeId: string,
  got: ThemeRead,
): StripFlyThrough {
  const theme = stripTheme(themeId)
  const next: StripFlyThrough = {
    ...(flyThrough ?? {}),
    kind: 'strip',
    theme: theme.id,
    // the theme is a preset of the background layers (12.4): it replaces them
    layers: themeLayers(theme),
    items: (flyThrough?.items ?? []).map((item) =>
      item.asset && !ofStyle(item.asset, theme.style) ? { ...item, asset: undefined } : item,
    ),
  }
  for (const item of next.items!) if (item.asset === undefined) delete item.asset
  if (theme.scale && flyThrough?.scale === undefined) next.scale = theme.scale
  const hero = flyThrough?.hero
  if (hero === null) next.hero = null
  else if (!hero || !ofStyle(hero.asset, theme.style)) {
    if (got.hero) next.hero = got.hero
    else delete next.hero
  }
  next.assets = keptAssets(next, theme, got.assets)
  return next
}

/** the fly-through with hero `id` (one of the theme's), or none (null) */
export async function chooseHero(
  flyThrough: StripFlyThrough,
  id: string | null,
  read: ReadAsset,
): Promise<StripFlyThrough> {
  const theme = stripTheme(flyThrough.theme)
  if (id === null) {
    const next = { ...flyThrough, hero: null }
    return { ...next, assets: keptAssets(next, theme, {}) }
  }
  if (!theme.heroes.includes(id)) return flyThrough
  const svg = flyThrough.assets?.[id] ?? (await read(id))
  if (!svg) return flyThrough
  const next = { ...flyThrough, hero: await heroFor(id, svg) }
  return { ...next, assets: keptAssets(next, theme, { [id]: svg }) }
}
