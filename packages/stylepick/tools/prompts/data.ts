// SPDX-License-Identifier: Apache-2.0
/**
 * One style's prompt data in one language (docs/spec/stylepick.md 8.1), from the fragments, the
 * style's default options and its own colours.
 */
import { section } from '../../src/core/fragments'
import { DATA_LANGS, DATA_ONLY_LANGS, type DataLang } from '../../src/core/i18n'
import type { ColourValues } from '../../src/items/colour'
import type { FontValues, Item, LineValues, ShapeValues, IconValues } from '../../src/items/types'
import {
  statedExclusions,
  type PromptDesign,
  type PromptFont,
  type PromptFontRole,
  type PromptLayout,
  type PromptMotion,
  type StylePromptData,
} from '../../src/prompt/style-prompt'
import { faceKey } from '@gladoffice/fonts/face-rule'
import type { HostedFace, HostedFaces } from '@gladoffice/fonts/hosted'
import { ROOT, readJson } from '../lib/data'
import { loadFragments, localField, type FragmentField } from '../lib/fragments'
import { toTraditional } from '../picker/traditional'
import { styleFields } from './fields'
import { neverText } from './never'
import { GOOGLE_FONTS_FILE, PROMPT_SCRIPTS } from './google-fonts'

type Named = { id: string; name: Record<string, string>; values: unknown }
const cache = new Map<string, unknown>()
const once = <T>(key: string, make: () => T): T => {
  if (!cache.has(key)) cache.set(key, make())
  return cache.get(key) as T
}
const fragments = () => once('fragments', () => loadFragments(ROOT, DATA_LANGS))
/** a data-only language's style names, as the site shows them (`data/names/<lang>.json`) */
const localNames = (lang: string) =>
  once(`names-${lang}`, () => readJson<Record<string, string[]>>(`data/names/${lang}.json`))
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

const personalities = () =>
  once(
    'personalities',
    () =>
      new Map(
        readJson<{ personalities: { id: string; energy: number }[] }>(
          'data/motion.json',
        ).personalities.map((p) => [p.id, p.energy]),
      ),
  )
/** the motion options whose id does not start with their personality */
const PERSONALITY: Record<string, PromptMotion['personality']> = {
  editorial: 'smooth',
  cinematic: 'calm',
}
type MotionValues = Omit<PromptMotion, 'personality' | 'energy' | 'emphasis' | 'transition'> & {
  emphasis: PromptMotion['emphasis'] | null
  transition: PromptMotion['transition'] | null
}

/**
 * A style's motion for a video (8.1, Video): its default motion option, or the first of its
 * alternatives that moves when the default is `none`.
 */
export function promptMotion(ids: readonly string[]): PromptMotion {
  const id = ids.find((m) => m !== 'none')
  if (!id) throw new Error('no motion option that moves')
  const v = options('motion').get(id)!.values as MotionValues
  const personality =
    PERSONALITY[id] ??
    (['calm', 'smooth', 'spring', 'stop-motion', 'showcase'] as const).find((p) => id.startsWith(p))
  if (!personality || !v.transition) throw new Error(`motion option ${id} has no personality`)
  return {
    personality,
    energy: personalities().get(personality)!,
    entrance: v.entrance,
    duration: v.duration,
    stagger: v.stagger,
    ...(v.emphasis ? { emphasis: v.emphasis } : {}),
    transition: v.transition,
  }
}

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
  masonry: 'masonry',
  honeycomb: 'honeycomb',
}
const SCRIPT = { 'zh-Hans': 'zh', ja: 'ja', ko: 'ko' } as const
/** A cover wants the most striking of the style's layouts. */
const COVER = ['bleed', 'editorial', 'center']
/** Added in this order when a style's own options give fewer than three layouts. */
const CONTRAST = ['bleed', 'center', 'editorial', 'gallery']

/** the generic CSS family each font category falls back to (Fonts) */
const GENERIC: Record<string, PromptFont['generic']> = {
  serif: 'serif',
  sans: 'sans-serif',
  display: 'sans-serif',
  handwriting: 'cursive',
  mono: 'monospace',
}
const hosted = () =>
  once(
    'hosted',
    () =>
      readJson<{
        families: Record<string, { slug: string; category: string; weights: number[] }>
      }>('../fonts/hosted/manifest.json').families,
  )
const facesOf = (slug: string) =>
  once(`faces-${slug}`, () => readJson<HostedFaces>(`../fonts/hosted/${slug}/faces.json`).faces)

/**
 * The faces of a family that `weights` need, by `faceKey` (one zip each on the font site):
 * per weight the upright face that covers it, else the nearest upright face (italics only
 * in a family without upright faces). In the order of the family's faces.
 */
export function faceDownloads(faces: readonly HostedFace[], weights: readonly number[]): string[] {
  const upright = faces.filter((f) => !f.italic)
  const pool = upright.length ? upright : faces
  const distance = (f: HostedFace, w: number) => Math.max(f.weight[0] - w, w - f.weight[1], 0)
  const keys = new Set(
    weights.map((w) => faceKey(pool.reduce((a, b) => (distance(b, w) < distance(a, w) ? b : a)))),
  )
  return [...new Set(pool.map(faceKey))].filter((key) => keys.has(key))
}

const google = () =>
  once('google', () => readJson<Record<string, number[] | null>>(GOOGLE_FONTS_FILE))

/**
 * The fonts a prompt names, one entry per family with every role it plays and the weights
 * those roles use (body text adds 700 for emphasis where the family has it), its folder
 * on the font site and the face downloads those weights need, its generic fallback and its
 * Google Fonts weights (8.1, Fonts).
 */
function promptFonts(fonts: FontValues): PromptFont[] {
  const out = new Map<string, PromptFont>()
  const add = (role: PromptFontRole, face: { family: string; weight: number } | undefined) => {
    if (!face) return
    const info = hosted()[face.family]
    if (!info) throw new Error(`${face.family} is not a GladOffice font`)
    const g = google()[face.family]
    if (g === undefined) throw new Error(`${face.family} missing from ${GOOGLE_FONTS_FILE}`)
    const font = out.get(face.family) ?? {
      family: face.family,
      slug: info.slug,
      roles: [],
      weights: [],
      downloads: [],
      generic: GENERIC[info.category] ?? 'sans-serif',
      ...(g ? { google: g } : {}),
    }
    const weights =
      role.endsWith('body') && info.weights.includes(700) ? [face.weight, 700] : [face.weight]
    font.roles.push(role)
    font.weights = [...new Set([...font.weights, ...weights])].sort((a, b) => a - b)
    font.downloads = faceDownloads(facesOf(info.slug), font.weights)
    out.set(face.family, font)
  }
  add('heading', fonts.heading)
  add('body', fonts.body)
  add('accent', fonts.accent)
  for (const [key, script] of Object.entries(PROMPT_SCRIPTS)) {
    add(`${key}-heading` as PromptFontRole, fonts.scripts[script].heading)
    add(`${key}-body` as PromptFontRole, fonts.scripts[script].body)
  }
  return [...out.values()]
}

/** picture masks that still leave a component a rectangle */
const RECT_MASKS = ['none', 'rounded-rect', 'pill']

/**
 * A DESIGN.md's facts (8.1, DESIGN.md): the layout's density, the font weights (bold where
 * the body family has 700), the corners, border and shadow of the first shape option whose
 * mask leaves a rectangle (square without one), and the texture's name.
 */
function designFacts(
  d: Record<Item, string[]>,
  fonts: FontValues,
  density: string,
  nameOf: (o: { name: Record<string, string> }) => string,
): PromptDesign {
  // an option with radii gives the components their corners whatever its picture mask
  const shapeId = d.shapes.find((id) => {
    const v = options('shapes').get(id)!.values as ShapeValues
    return RECT_MASKS.includes(v.mask) || !!v.radii
  })
  const S: ShapeValues = shapeId
    ? (options('shapes').get(shapeId)!.values as ShapeValues)
    : { radius: 0, mask: 'none' }
  const texture = options('texture').get(d.texture[0]!)!
  // the roles whose corner the recipes would not draw anyway (8.1): square controls on a
  // square option and pill controls on a pill one need no token of their own
  const same = (r: string, n: number) =>
    (n === 0 && S.radius === 0) || (n >= 0.5 && S.mask === 'pill' && r !== 'card')
  const radii = Object.fromEntries(
    Object.entries(S.radii ?? {}).filter(([r, n]) => r !== 'image' && !same(r, n)),
  )
  return {
    density: density as PromptDesign['density'],
    weights: {
      heading: fonts.heading.weight,
      body: fonts.body.weight,
      ...(fonts.accent ? { accent: fonts.accent.weight } : {}),
      ...(hosted()[fonts.body.family]?.weights.includes(700) ? { bold: 700 } : {}),
    },
    shape: {
      radius: S.radius,
      ...(S.mask === 'pill' ? { pill: true } : {}),
      ...(S.shadow ? { shadow: S.shadow } : {}),
      ...(S.glow ? { glow: S.glow } : {}),
      ...(S.outline ? { outline: S.outline } : {}),
      ...(shapeId === 'glass' ? { glass: true } : {}),
      ...(Object.keys(radii).length ? { radii } : {}),
    },
    ...(texture.id !== 'none' ? { texture: nameOf(texture) } : {}),
  }
}

const strip = (s: string | null) => (s ?? '').replace(/^`|`$/g, '').trim()

/** every string of a value converted to Traditional Chinese, keys and ASCII kept (zh-TW) */
const traditional = <T>(value: T): T =>
  (typeof value === 'string'
    ? toTraditional(value)
    : Array.isArray(value)
      ? value.map(traditional)
      : value && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, traditional(v)]))
        : value) as T

/**
 * A style's prompt data in a data language (8.1, Style data translations): each field in
 * that language, English where its translation is missing; zh-TW is zh's, converted.
 */
export function promptData(id: string, lang: DataLang | 'zh-TW'): StylePromptData {
  if (lang === 'zh-TW') return traditional(promptData(id, 'zh'))
  const f = fragments()
  const field = (dim: string, key: string, name: FragmentField) =>
    localField(f, lang, dim, key, name)
  const style = f.get(`en/style/${id}`)
  const s = styles().get(id)
  if (!style || !s) throw new Error(`unknown style ${id}`)
  const t = s.temperament
  const strong = poles()
    .map((a) => ({ a, v: t[a.id] ?? 0 }))
    // luminance speaks through the palette; the copy voice comes from the other axes
    .filter(({ a, v }) => a.id !== 'luminance' && Math.abs(v) >= 1)
    .sort((x, y) => Math.abs(y.v) - Math.abs(x.v) || (x.a.id < y.a.id ? -1 : 1))
    .map(({ a, v }) => `${a.id}-${a.poles[v < 0 ? 0 : 1]!.en}`)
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
  const shape = pick<ShapeValues>('shapes')
  const S = shape.values
  const icon = pick<IconValues>('icons')

  const own = options('style-colours').get(`from-style:${id}`)!.values as ColourValues
  const layoutIds = [...new Set(d.layout.map((o) => ARCHETYPE[o]!))]
  for (const c of CONTRAST) if (layoutIds.length < 3 && !layoutIds.includes(c)) layoutIds.push(c)
  // the cover's layout first, then the style's order
  const top = layoutIds.slice(0, 3)
  const cover = top.find((l) => COVER.includes(l)) ?? top[0]!
  const ordered = [cover, ...top.filter((l) => l !== cover)]
  const layouts: PromptLayout[] = ordered.map((l) => ({
    id: l,
    name: field('layout', l, 'name'),
    how: field('layout', l, 'howToUse') || field('layout', l, 'summary'),
  }))
  const density = pick<{ density: string }>('layout').values.density
  const image = strip(field('style', id, 'prompt'))
  const english = strip(section(style, 'prompt'))
  const never = neverText(id, lang)

  return {
    id,
    // a data-only language names a style as the site does; its fragments hold no names
    name: (DATA_ONLY_LANGS as readonly string[]).includes(lang)
      ? (localNames(lang)[id]?.[0] ?? style.name)
      : field('style', id, 'name'),
    summary: field('style', id, 'summary'),
    look: field('style', id, 'how'),
    accent: field('style', id, 'accent'),
    avoid: field('style', id, 'avoid'),
    // the never list's sentences, for the final check (4.5; 8.1, Final check)
    ...(never ? { never } : {}),
    image,
    // a translated pattern keeps the default avoid items the English one rules out
    ...(image !== english ? { imageRules: statedExclusions(english) } : {}),
    voice: strong[0] ? field('temperament', strong[0], 'copyVoice') : '',
    // numbers, the same in every language (8.1, Prompt fields)
    ...styleFields(id),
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
      faces: promptFonts(fonts),
    },
    lines: {
      name: nameOf(line),
      px: L.width.divider,
      ...(L.strokeCompound ? { compound: L.strokeCompound } : {}),
      ...(L.strokeStyle !== 'solid' ? { dash: L.strokeStyle } : {}),
    },
    shapes: {
      name: nameOf(shape),
      corners: S.mask !== 'none' && S.mask !== 'rounded-rect' ? 'mask' : S.radius,
      shadow: !!S.shadow,
      glow: !!S.glow,
      outlined: !!S.outline,
    },
    photos: nameOf(pick('photos')),
    icons: {
      name: nameOf(icon),
      library: icon.values.library === 'lucide' ? 'Lucide' : 'Phosphor',
      weight: icon.values.weight,
    },
    density: {
      name: field('density', density, 'name'),
      summary: field('density', density, 'summary'),
    },
    layouts,
    design: designFacts(d, fonts, density, nameOf),
    motion: promptMotion(d.motion),
  }
}
