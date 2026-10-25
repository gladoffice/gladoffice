// SPDX-License-Identifier: Apache-2.0
/**
 * Quiz cards (design SPEC section 5): everything a card shows, as data. A card is the round's
 * fixed values (every other dimension at the current inference) with one dimension replaced by
 * the candidate, so cards in a round can only differ on that dimension (SPEC 4, 15). The UI
 * turns a Spec into CSS variables and a page skeleton; no DOM here.
 */
import { colorChoiceOf, MOTION_CSS, SHAPE_CSS } from './compile'
import { hexToOklch, normHue } from './color'
import { DATA, type Vector } from './data'
import type { Fragment, FragmentLookup } from './fragments'
import { derivePalette } from './palette'
import { colourFromIds, type Profile } from './profile'
import type { Candidate, Dimension, Fixed, Round, Theme } from './session'
import type { StimulusLookups } from './stimuli'
import type { Lang } from './i18n'

export interface SpecimenContext {
  lang: Lang
  temperament: Vector
  swatchOf: (style: string) => string[] | null
  finishOf: (style: string) => string[] | null
  stimuli: StimulusLookups
}

export type ImageTreatment =
  | { kind: 'none' }
  | { kind: 'gray' }
  /** Gradient map from paper to ink (SPEC 6.5); `to` lists the inks, darkest role first. */
  | { kind: 'map'; from: string; to: string }

export interface Spec {
  /** CSS custom properties, `--bd-*`. */
  vars: Record<string, string>
  /** The style the card stands for (text cards show its name instead of an image). */
  style: string | null
  voice: string
  layout: string
  density: 'sparse' | 'medium' | 'dense'
  shape: string
  motion: string
  finish: string
  mode: 'light' | 'dark'
  /** Stimulus image id (`<style>--<theme>`), or null for cards without an illustration. */
  image: string | null
  /** Without an image, the style's own swatch fills the picture area (no text, no fake image). */
  swatch: string[] | null
  treatment: ImageTreatment
  /** Number of list items the density shows. */
  listItems: number
}

/** Values used before a dimension has been asked (rounds 1–8 show no shape or motion yet). */
const NEUTRAL = { shape: 'sharp', motion: 'calm' } as const
const SERIF_VOICES = ['oldstyle', 'didone', 'slab']
const SCRIPT_VOICES = ['hand', 'brush']

/** The fixed values with the round's dimension set to one candidate. */
export function candidateState(
  round: Pick<Round, 'dimension' | 'fixed'>,
  value: string | null,
  options: { density?: Spec['density'] } = {},
): Fixed {
  const f = { ...round.fixed }
  if (value === null) return f
  switch (round.dimension) {
    case 'style':
      f.style = value
      break
    case 'scheme':
      f.scheme = value
      f.tone = f.hue = f.neutral = f.ink = f.paper = f.curated = null
      break
    case 'tone':
      f.tone = value
      break
    case 'hue':
      f.hue = value
      f.neutral = value.split('/')[1] ?? null
      break
    case 'ink':
    case 'paper':
      f.ink = value
      f.paper = value.split('@')[1] ?? null
      break
    case 'curated':
      f.curated = value
      break
    case 'voice':
      f.voice = value
      break
    case 'layout':
      f.layout = value
      if (options.density) f.density = options.density
      break
    case 'shape':
      f.shape = value
      break
    case 'motion':
      f.motion = value
      break
    case 'signature':
      break
  }
  return f
}

/** A limited scheme shown before its inks are chosen: the inks nearest the image's main hue. */
function defaultInk(scheme: string, mainHex: string | null): string | null {
  const h = mainHex ? hexToOklch(mainHex)[2] : 250
  const dist = (hex: string) => {
    const d = Math.abs(hexToOklch(hex)[2] - h)
    return Math.min(d, 360 - d)
  }
  const nearest = <T>(list: T[], hex: (x: T) => string) =>
    [...list].sort((a, b) => dist(hex(a)) - dist(hex(b)))[0]
  if (scheme === 'bw') return 'none@neutral-white'
  if (scheme === 'mono-ink') return `${nearest(DATA.color.inks, (x) => x.hex)!.id}@neutral-white`
  if (scheme === 'duo-ink')
    return `${nearest(DATA.color.inkPairs, (x) => x.inks[0]!)!.id}@neutral-white`
  if (scheme === 'tri-ink') return `${DATA.color.inkTrios[0]!.id}@neutral-white`
  return null
}

/** Everything one card shows. `image` is the candidate's stimulus image (style and theme). */
export function specimen(
  state: Fixed,
  image: { style: string; theme: Theme } | null,
  ctx: SpecimenContext,
): Spec {
  const imageId = image ? `${image.style}--${image.theme}` : null
  const mainHex = image ? (ctx.stimuli.images(image.style, image.theme)?.mainHex ?? null) : null
  const scheme = DATA.color.schemes.find((s) => s.id === state.scheme)!
  const ink = state.ink ?? (scheme.kind === 'limited' ? defaultInk(scheme.id, mainHex) : null)
  const colour = colourFromIds(
    { scheme: state.scheme, tone: state.tone, hue: state.hue, ink, curated: state.curated },
    ctx.temperament,
  )
  // A full scheme before its tone and hue are asked takes the image's own main hue.
  const hue = colour.hue ?? (scheme.kind === 'full' && mainHex ? hexToOklch(mainHex)[2] : null)
  const profile = {
    lang: ctx.lang,
    style: { primary: state.style, secondary: null, p1: 1 },
    color: {
      scheme: { primary: state.scheme, p1: 1 },
      tone: colour.toneId,
      hue: hue === null ? null : normHue(Math.round(hue)),
      neutral: colour.neutralId,
      palette: colour.palette,
      substrate: colour.substrate,
      inks: colour.inks,
      finish: [],
      mode: colour.mode,
      colorblindSafe: false,
    },
  } as unknown as Profile
  const fragments: FragmentLookup = (_lang, dim, id) =>
    dim === 'style' ? ({ swatch: ctx.swatchOf(id) ?? undefined } as Fragment) : null
  const palette = derivePalette(colorChoiceOf(profile, fragments, ctx.stimuli.imageSwatch))
  const roles = palette[colour.mode]

  return dress(state, imageId, roles, colour.mode, colour.inks, colour.substrate, ctx)
}

/** Everything but the palette: fonts, spacing, shape, motion, image treatment. */
function dress(
  state: Pick<Fixed, 'style' | 'scheme' | 'voice' | 'layout' | 'density' | 'shape' | 'motion'>,
  imageId: string | null,
  roles: Record<'ground' | 'panel' | 'ink' | 'ink2' | 'accent' | 'accent2', string>,
  mode: 'light' | 'dark',
  inks: string[],
  substrate: string | null,
  ctx: SpecimenContext,
  finish?: string,
): Spec {
  const scheme = DATA.color.schemes.find((s) => s.id === state.scheme)
  const voice = state.voice
  const energy = DATA.voices.voices.find((v) => v.id === voice)?.energy ?? 5
  const scale = 1.2 + ((energy - 1) / 9) * 0.3
  const generic = SERIF_VOICES.includes(voice)
    ? 'serif'
    : SCRIPT_VOICES.includes(voice)
      ? 'cursive'
      : 'sans-serif'
  const density = (state.density as Spec['density']) ?? 'medium'
  const dens = DATA.layouts.density.find((d) => d.id === density)!
  const shape = state.shape ?? NEUTRAL.shape
  const sh = SHAPE_CSS[shape] ?? SHAPE_CSS[NEUTRAL.shape]!
  const motion = state.motion ?? NEUTRAL.motion
  const mo = MOTION_CSS[motion] ?? MOTION_CSS[NEUTRAL.motion]!

  let treatment: ImageTreatment = { kind: 'none' }
  if (state.scheme === 'bw') treatment = { kind: 'gray' }
  else if (scheme?.kind === 'limited' && inks.length) {
    const paper = DATA.color.substrates.find((s) => s.id === substrate)?.hex ?? roles.ground
    const darkest = [...inks].sort((a, b) => hexToOklch(a)[0] - hexToOklch(b)[0])[0]!
    treatment = { kind: 'map', from: paper, to: darkest }
  }

  // Bleed layouts set text over the image's left 40%: a ground-coloured scrim (0.35–0.7) when
  // that zone's lightness is far from the ground's (SPEC 6.9).
  const zone = imageId ? ctx.stimuli.leftZone(imageId) : null
  const groundL = hexToOklch(roles.ground)[0]
  const scrim = zone === null ? 0.5 : Math.min(0.7, Math.max(0.35, Math.abs(zone - groundL) * 1.2))

  const vars: Record<string, string> = {
    '--bd-ground': roles.ground,
    '--bd-panel': roles.panel,
    '--bd-ink': roles.ink,
    '--bd-ink-2': roles.ink2,
    '--bd-accent': roles.accent,
    '--bd-accent-2': roles.accent2,
    '--bd-scrim': scrim.toFixed(2),
    '--bd-font-display': `'byeskills voice ${voice} display', ${generic}`,
    '--bd-font-body': `'byeskills voice ${voice} body', ${generic === 'serif' && voice !== 'slab' ? 'serif' : 'sans-serif'}`,
    '--bd-scale': scale.toFixed(3),
    '--bd-space': String(dens.spacing),
    '--bd-title-ratio': String(dens.titleBodyRatio),
    '--bd-radius': sh.radius === '0' ? '0px' : sh.radius,
    '--bd-radius-control': sh.control === '0' ? '0px' : sh.control,
    '--bd-border': sh.border.startsWith('none') ? 'none' : sh.border,
    '--bd-shadow': sh.shadow,
    '--bd-surface': sh.surface,
    '--bd-motion-duration': mo.duration,
    '--bd-motion-easing': mo.easing,
  }
  const style = state.style
  return {
    vars,
    style,
    voice,
    layout: state.layout,
    density,
    shape,
    motion,
    finish: finish ?? ((style && ctx.finishOf(style)?.[0]) || 'matte'),
    mode,
    image: imageId,
    swatch: imageId || !style ? null : ctx.swatchOf(style),
    treatment,
    listItems: dens.listItems,
  }
}

/** The card for a finished profile (the profile page's preview): its own colours, exactly. */
export function profileSpec(profile: Profile, imageId: string | null, ctx: SpecimenContext): Spec {
  const fragments: FragmentLookup = (_lang, dim, id) =>
    dim === 'style' ? ({ swatch: ctx.swatchOf(id) ?? undefined } as Fragment) : null
  const palette = derivePalette(colorChoiceOf(profile, fragments, ctx.stimuli.imageSwatch))
  const mode = profile.color.mode
  return dress(
    {
      style: profile.style.primary,
      scheme: profile.color.scheme.primary ?? 'from-image',
      voice: profile.typeVoice.primary ?? 'humanist',
      layout: profile.layout.primary ?? 'split',
      density: profile.layout.density,
      shape: profile.shape.primary,
      motion: profile.motion.primary,
    },
    imageId,
    palette[mode],
    mode,
    profile.color.inks,
    profile.color.substrate,
    ctx,
    profile.color.finish.find((f) => f !== 'matte') ?? 'matte',
  )
}

/** The card for one candidate of a round. */
export function candidateSpec(
  round: Round,
  candidate: Candidate,
  ctx: SpecimenContext,
  options: { density?: Spec['density'] } = {},
): Spec {
  return specimen(candidateState(round, candidate.value, options), candidate.image ?? null, ctx)
}

/** A spec as flat key/value pairs, for comparing cards. */
export function flatSpec(spec: Spec): Record<string, string> {
  const { vars, treatment, ...rest } = spec
  return {
    ...vars,
    ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, String(v)])),
    treatment: JSON.stringify(treatment),
  }
}

const COLOUR_KEYS = [
  '--bd-ground',
  '--bd-panel',
  '--bd-ink',
  '--bd-ink-2',
  '--bd-accent',
  '--bd-accent-2',
  '--bd-scrim',
  'mode',
  'treatment',
]
/** What may differ between the cards of a round of each dimension (SPEC 15, control variables). */
export const VARIES_WITH: Record<Dimension, string[]> = {
  // Rounds 1–3 take colours from each card's own image (from-image).
  style: [...COLOUR_KEYS, 'style', 'image', 'swatch', 'finish'],
  scheme: COLOUR_KEYS,
  tone: COLOUR_KEYS,
  hue: COLOUR_KEYS,
  ink: COLOUR_KEYS,
  paper: COLOUR_KEYS,
  curated: COLOUR_KEYS,
  voice: ['voice', '--bd-font-display', '--bd-font-body', '--bd-scale'],
  layout: ['layout', 'density', 'listItems', '--bd-space', '--bd-title-ratio'],
  shape: [
    'shape',
    '--bd-radius',
    '--bd-radius-control',
    '--bd-border',
    '--bd-shadow',
    '--bd-surface',
  ],
  motion: ['motion', '--bd-motion-duration', '--bd-motion-easing'],
  signature: [],
}
