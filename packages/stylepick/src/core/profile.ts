// SPDX-License-Identifier: Apache-2.0
/**
 * The profile (design SPEC section 10): the single format for share links, imports and
 * downloads. Built from a played session; the profile page edits it; the compiler reads only it.
 */
import { hexToOklch } from './color'
import { AXES, DATA, styleById, type Vector } from './data'
import { decodeShare, encodeShare, PROFILE_PREFIX } from './share'
import { isPromptLang, type PromptLang } from './i18n'
import type { Format, Played, Session } from './session'
import { dials, roundVector } from './temperament'

export interface Profile {
  version: 1
  seed: number
  format: Format
  stack: string | null
  content: string
  lang: PromptLang
  industry: string | null
  style: { primary: string | null; secondary: string | null; p1: number }
  temperament: Vector
  color: {
    scheme: { primary: string | null; p1: number }
    tone: string | null
    hue: number | null
    neutral: string | null
    palette: string | null
    substrate: string | null
    inks: string[]
    finish: string[]
    mode: 'light' | 'dark'
    colorblindSafe: boolean
  }
  typeVoice: { primary: string | null; secondary: string | null; p1: number }
  layout: { primary: string | null; density: 'sparse' | 'medium' | 'dense' }
  shape: { primary: string | null }
  motion: { primary: string | null; signatureTechnique: string | null; free: boolean }
  dials: { variance: number; density: number; energy: number }
  /** Dimensions the user answered "no preference" for; the compiler marks them free. */
  free: string[]
  picks: string[]
  note: string
}

/** Inputs the profile needs from fragments: a style's default finishes. */
export type FinishLookup = (styleId: string) => string[] | null

const second = (ranked: { value: string; score: number }[]) =>
  ranked[1] && ranked[1].score > 0 ? ranked[1].value : null

export function buildProfile(
  session: Session,
  played: Played,
  finishOf: FinishLookup = () => null,
): Profile {
  const s = played.scores
  const t = roundVector(s.profileVector())
  const style = s.top('style')
  const schemeId = s.top('scheme') ?? 'from-image'
  const scheme = DATA.color.schemes.find((x) => x.id === schemeId)

  const colour = colourFromIds(
    {
      scheme: schemeId,
      tone: s.top('tone'),
      hue: s.top('hue'),
      ink: s.top('ink'),
      curated: s.top('curated'),
    },
    t,
  )
  const { toneId, hue, neutralId, substrate, inks, palette } = colour

  const motion = s.top('motion')
  const layout = s.top('layout')
  const r8 = [...session.picks].reverse().find((p) => p.round === '8')
  const density = r8?.density ?? 'medium'
  const voice = s.top('voice')

  const tone = toneId ? DATA.color.tones.find((x) => x.id === toneId) : undefined
  const mode = colour.mode

  const layoutVariance = layout
    ? (DATA.layouts.layouts.find((l) => l.id === layout)?.variance ?? null)
    : null
  const densityDial = DATA.layouts.density.find((d) => d.id === density)?.dial ?? null
  const voiceEnergy = voice
    ? (DATA.voices.voices.find((v) => v.id === voice)?.energy ?? null)
    : null
  const motionEnergy = motion
    ? (DATA.motion.personalities.find((m) => m.id === motion)?.energy ?? null)
    : null
  const toneEnergy = tone?.energy ?? (scheme?.kind === 'limited' ? 5 : null)

  const picks: string[] = []
  for (const r of played.rounds) {
    if (!r.pick) continue
    const theme = r.round.theme
    for (const v of [r.pick.primary, r.pick.secondary]) {
      if (!v) continue
      // The picture the user actually saw (none for text cards).
      const shown = [...r.round.candidates, ...(r.swapCandidates ?? [])].find((c) => c.value === v)
      const withImage = r.round.dimension === 'style' && shown?.image && theme
      picks.push(`r${r.round.id}:${withImage ? `${v}--${theme}` : v}`)
    }
  }

  return {
    version: 1,
    seed: session.seed,
    format: session.opening.format,
    stack: session.opening.stack,
    content: session.opening.content,
    lang: session.opening.lang,
    industry: session.opening.industry,
    style: { primary: style, secondary: second(s.ranked('style')), p1: s.confidence('style').p1 },
    temperament: t,
    color: {
      scheme: { primary: s.skipped.has('scheme') ? null : schemeId, p1: s.confidence('scheme').p1 },
      tone: toneId,
      hue,
      neutral: neutralId,
      palette,
      substrate,
      inks,
      finish: (style && finishOf(style)) || ['matte'],
      mode,
      colorblindSafe: false,
    },
    typeVoice: {
      primary: voice,
      secondary: second(s.ranked('voice')),
      p1: s.confidence('voice').p1,
    },
    layout: { primary: layout, density },
    shape: { primary: s.top('shape') },
    motion: {
      primary: motion,
      signatureTechnique: s.top('signature'),
      free: s.skipped.has('motion'),
    },
    dials: dials({
      t,
      layoutVariance,
      densityDial,
      denseLayout: layout === 'dense',
      toneEnergy,
      voiceEnergy,
      motionEnergy,
    }),
    free: [...s.skipped].sort(),
    picks,
    note: '',
  }
}

/** The ids the engine tracks for colour (Fixed, or the scores' leaders). */
export interface ColourIds {
  scheme: string
  tone: string | null
  /** `<hue id>/<neutral id>`. */
  hue: string | null
  /** `<ink, pair or trio id>@<paper id>`, or `none@<paper>` for black and white. */
  ink: string | null
  curated: string | null
}

/** Map colour ids to the profile's colour fields and default mode (SPEC 6, 6.7, 10). */
export function colourFromIds(ids: ColourIds, t: Vector) {
  const scheme = DATA.color.schemes.find((x) => x.id === ids.scheme)
  const toneId = scheme?.kind === 'full' ? ids.tone : null
  const hueChoice = scheme?.kind === 'full' ? ids.hue : null
  const [hueId, neutralId] = hueChoice ? (hueChoice.split('/') as [string, string]) : [null, null]
  const hue = hueId ? (DATA.color.hues.find((h) => h.id === hueId)?.h ?? null) : null
  let substrate: string | null = null
  let inks: string[] = []
  if (scheme?.kind === 'limited') {
    const [inkId, paperId] = ids.ink
      ? (ids.ink.split('@') as [string, string])
      : ['none', 'neutral-white']
    substrate = paperId
    if (ids.scheme === 'mono-ink')
      inks = DATA.color.inks.filter((i) => i.id === inkId).map((i) => i.hex)
    if (ids.scheme === 'duo-ink') inks = DATA.color.inkPairs.find((p) => p.id === inkId)?.inks ?? []
    if (ids.scheme === 'tri-ink') inks = DATA.color.inkTrios.find((p) => p.id === inkId)?.inks ?? []
  }
  const palette = ids.scheme === 'curated' ? ids.curated : null
  // Default mode (SPEC 6.7): dark when luminance ≤ −1, or drenched with a dark main colour.
  const curated = palette ? DATA.palettes.palettes.find((p) => p.id === palette) : undefined
  const tone = toneId ? DATA.color.tones.find((x) => x.id === toneId) : undefined
  const drenchedDark = ids.scheme === 'drenched' && tone && (tone.L[0] + tone.L[1]) / 2 < 0.4
  const mode: 'light' | 'dark' =
    t.luminance <= -1 || drenchedDark || curated?.mode === 'dark' || substrate === 'black-paper'
      ? 'dark'
      : 'light'
  return { toneId, hue, neutralId, substrate, inks, palette, mode }
}

/** Structural check of an imported or decoded profile; returns problems in plain words. */
export function checkProfile(p: unknown): string[] {
  const errs: string[] = []
  if (!p || typeof p !== 'object') return ['not an object']
  const o = p as Record<string, unknown>
  if (o.version !== 1)
    return [`unsupported profile version ${String(o.version)}; this site reads version 1`]
  if (typeof o.seed !== 'number') errs.push('seed must be a number')
  if (!['web', 'app', 'slide', 'poster', 'doc'].includes(o.format as string))
    errs.push('unknown format')
  if (!isPromptLang(o.lang)) errs.push('unknown language')
  const t = o.temperament as Record<string, unknown> | undefined
  if (
    !t ||
    AXES.some((a) => typeof t[a] !== 'number' || (t[a] as number) < -2 || (t[a] as number) > 2)
  ) {
    errs.push('temperament needs 8 axes within -2..2')
  }
  const style = o.style as { primary?: unknown } | undefined
  if (style?.primary && !styleById.has(style.primary as string))
    errs.push(`unknown style ${String(style.primary)}`)
  const color = o.color as { inks?: unknown; hue?: unknown } | undefined
  if (!color) errs.push('missing color')
  else {
    if (
      !Array.isArray(color.inks) ||
      color.inks.some((x) => typeof x !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(x))
    ) {
      errs.push('color.inks must be #RRGGBB values')
    }
    if (color.hue !== null && (typeof color.hue !== 'number' || color.hue < 0 || color.hue > 360))
      errs.push('color.hue must be 0–360')
  }
  if (typeof o.note !== 'string') errs.push('note must be text')
  return errs
}

export const encodeProfile = (p: Profile) => encodeShare(PROFILE_PREFIX, p)

export async function decodeProfile(code: string): Promise<Profile> {
  const value = await decodeShare<Profile>(PROFILE_PREFIX, code)
  const errs = checkProfile(value)
  if (errs.length) throw new Error(`this share link is not a valid profile: ${errs.join('; ')}`)
  return value
}

/** Main colour of an image palette entry list: the most saturated one. */
export function mainColour(palette: { hex: string }[]): string | null {
  return [...palette].sort((a, b) => hexToOklch(b.hex)[1] - hexToOklch(a.hex)[1])[0]?.hex ?? null
}
