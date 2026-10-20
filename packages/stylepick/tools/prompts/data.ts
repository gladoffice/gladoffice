// SPDX-License-Identifier: Apache-2.0
/**
 * One style's prompt data in one language (docs/spec/stylepick.md 10), from the fragments, the
 * style's default options and its own colours.
 */
import { section } from '../../src/core/fragments'
import type { PromptLang } from '../../src/core/i18n'
import type { ColourValues } from '../../src/items/colour'
import type { FontValues, Item, LineValues, ShapeValues, IconValues } from '../../src/items/types'
import type { PromptLayout, StylePromptData } from '../../src/prompt/style-prompt'
import { ROOT, readJson } from '../lib/data'
import { loadFragments } from '../lib/fragments'

type Named = { id: string; name: Record<string, string>; values: unknown }
const cache = new Map<string, unknown>()
const once = <T>(key: string, make: () => T): T => {
  if (!cache.has(key)) cache.set(key, make())
  return cache.get(key) as T
}
const fragments = () => once('fragments', () => loadFragments(ROOT))
const options = (item: Item | 'style-colours') =>
  once(
    `items-${item}`,
    () => new Map(readJson<Named[]>(`data/items/${item}.json`).map((o) => [o.id, o])),
  )
const styles = () =>
  once(
    'styles',
    () =>
      new Map(
        readJson<{ id: string; temperament: Record<string, number> }[]>('data/styles.json').map(
          (s) => [s.id, s],
        ),
      ),
  )
const defaults = () =>
  once('defaults', () => readJson<Record<string, Record<Item, string[]>>>('data/defaults.json'))
const poles = () =>
  once(
    'poles',
    () =>
      readJson<{ axes: { id: string; poles: { value: number; en: string }[] }[] }>(
        'data/temperament.json',
      ).axes,
  )

/** The layout archetype (ai/prompts/<lang>/layout) each layout option leans to. */
const ARCHETYPE: Record<string, string> = {
  'airy-centred': 'center',
  'airy-left': 'split',
  balanced: 'split',
  'editorial-grid': 'editorial',
  magazine: 'editorial',
  'dense-info': 'dense',
  gallery: 'gallery',
  'picture-led': 'bleed',
  'type-led': 'editorial',
  asymmetric: 'editorial',
  'strict-grid': 'gallery',
  'free-collage': 'gallery',
}
const SCRIPT = { 'zh-Hans': 'zh', ja: 'ja', ko: 'ko' } as const
/** A cover wants the most striking of the style's layouts. */
const COVER = ['bleed', 'editorial', 'center']
/** Added in this order when a style's own options give fewer than three layouts. */
const CONTRAST = ['bleed', 'center', 'editorial', 'gallery']

const strip = (s: string | null) => (s ?? '').replace(/^`|`$/g, '').trim()

export function promptData(id: string, lang: PromptLang): StylePromptData {
  const f = fragments()
  const get = (dim: string, key: string) =>
    f.get(`${lang}/${dim}/${key}`) ?? f.get(`en/${dim}/${key}`)
  const style = get('style', id)
  const s = styles().get(id)
  if (!style || !s) throw new Error(`unknown style ${id}`)
  const t = s.temperament
  const strong = poles()
    .map((a) => ({ a, v: t[a.id] ?? 0 }))
    // luminance speaks through the palette; the copy voice comes from the other axes
    .filter(({ a, v }) => a.id !== 'luminance' && Math.abs(v) >= 1)
    .sort((x, y) => Math.abs(y.v) - Math.abs(x.v) || (x.a.id < y.a.id ? -1 : 1))
    .map(({ a, v }) => get('temperament', `${a.id}-${a.poles[v < 0 ? 0 : 1]!.en}`))
  const d = defaults()[id]!
  const pick = <V>(item: Item) =>
    options(item).get(d[item][0]!) as { name: Record<string, string>; values: V }
  const nameOf = (o: { name: Record<string, string> }) => o.name[lang] ?? o.name.en!

  const fonts = pick<FontValues>('fonts').values
  const face = (x: { family: string; weight: number }) => `${x.family} ${x.weight}`
  const cjk = (['zh-Hans', 'ja', 'ko'] as const)
    .map(
      (sc) =>
        `${SCRIPT[sc]} ${fonts.scripts[sc].heading.family} / ${fonts.scripts[sc].body.family}`,
    )
    .join('; ')

  const line = pick<LineValues>('lines')
  const L = line.values
  const lineBits = [
    L.strokeCompound &&
      { dbl: 'double', thickThin: 'thick-thin', thinThick: 'thin-thick', tri: 'triple' }[
        L.strokeCompound
      ],
    L.strokeStyle !== 'solid' && L.strokeStyle,
    L.strokeKind && `drawn as ${L.strokeKind}`,
    `${L.width.divider} px rules`,
  ].filter(Boolean)
  const shape = pick<ShapeValues>('shapes')
  const S = shape.values
  const shapeBits = [
    S.mask !== 'none' && S.mask !== 'rounded-rect'
      ? `${S.mask} picture masks`
      : S.radius === 0
        ? 'square corners'
        : `corners rounded ${Math.round(S.radius * 100)} % of the short side`,
    S.shadow && 'soft shadow',
    S.glow && 'glow',
    S.outline && 'outlined cards',
  ].filter(Boolean)
  const icon = pick<IconValues>('icons')

  const own = options('style-colours').get(`from-style:${id}`)!.values as ColourValues
  const layoutIds = [...new Set(d.layout.map((o) => ARCHETYPE[o]!))]
  for (const c of CONTRAST) if (layoutIds.length < 3 && !layoutIds.includes(c)) layoutIds.push(c)
  // the cover's layout first, then the style's order
  const top = layoutIds.slice(0, 3)
  const cover = top.find((l) => COVER.includes(l)) ?? top[0]!
  const ordered = [cover, ...top.filter((l) => l !== cover)]
  const layouts: PromptLayout[] = ordered.map((l) => {
    const frag = get('layout', l)!
    return { id: l, name: frag.name, how: section(frag, 'howToUse') ?? frag.summary }
  })
  const density = get('density', pick<{ density: string }>('layout').values.density)!

  return {
    id,
    name: style.name,
    summary: style.summary,
    look: section(style, 'how') ?? '',
    accent: section(style, 'accent') ?? '',
    avoid: section(style, 'avoid') ?? '',
    image: strip(section(style, 'prompt')),
    voice: (strong[0] && section(strong[0], 'copyVoice')) ?? '',
    lead: (t.luminance ?? 0) <= -1 ? 'dark' : 'light',
    only: Math.abs(t.luminance ?? 0) === 2,
    palette: {
      light: Object.fromEntries(Object.entries(own.light).map(([k, v]) => [k, v.toUpperCase()])),
      dark: Object.fromEntries(Object.entries(own.dark).map(([k, v]) => [k, v.toUpperCase()])),
    },
    fonts: {
      heading: face(fonts.heading),
      body: face(fonts.body),
      ...(fonts.accent ? { accent: face(fonts.accent) } : {}),
      cjk,
    },
    lines: `${nameOf(line)} (${lineBits.join(', ')})`,
    shapes: `${nameOf(shape)} (${shapeBits.join(', ')})`,
    photos: nameOf(pick('photos')),
    icons: `${nameOf(icon)} (${icon.values.library === 'lucide' ? 'Lucide' : 'Phosphor'}, ${icon.values.weight})`,
    density: `${density.name}. ${density.summary}`,
    layouts,
  }
}
