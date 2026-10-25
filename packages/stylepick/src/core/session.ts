// SPDX-License-Identifier: Apache-2.0
/**
 * The taste-test engine (design SPEC sections 4 and 9). A session stores only the seed, the
 * opening answers and the user's picks; candidates, scores and the profile are recomputed
 * from them, so the same seed plus the same clicks always gives the same rounds and profile.
 */
import { hexToOklch, normHue } from './color'
import { DATA, styleById, type CuratedPalette, type Style, type Vector } from './data'
import { createRng, type Rng } from './prng'
import {
  confidence,
  cosine,
  distance,
  dot,
  styleSimilarity,
  vec,
  weightedMean,
  ZERO,
} from './temperament'
import type { PromptLang } from './i18n'

export type RoundId = '1' | '2' | '3' | '3b' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | '10b'
export type Dimension =
  | 'style'
  | 'scheme'
  | 'tone'
  | 'ink'
  | 'paper'
  | 'curated'
  | 'hue'
  | 'voice'
  | 'layout'
  | 'shape'
  | 'motion'
  | 'signature'
export type Theme = 'still' | 'scene'
export type Like = 'style' | 'color' | 'mood'
export type Format = 'web' | 'app' | 'slide' | 'poster' | 'doc'

export interface Opening {
  format: Format
  content: string
  lang: PromptLang
  industry: string | null
  stack: string | null
}

export interface Pick {
  round: RoundId | 'gallery'
  primary: string | null
  secondary: string | null
  /** "No preference" for this dimension. */
  skipped?: boolean
  /** "None of these, show others": the pick refers to the second set. */
  swapped?: boolean
  /** The other set is showing but nothing is chosen yet (the round stays open). */
  pending?: boolean
  likes?: Like[]
  /** Round 8 only: the density shown on the chosen card. */
  density?: 'sparse' | 'medium' | 'dense'
}

export interface Session {
  version: 1
  seed: number
  opening: Opening
  picks: Pick[]
}

export interface Candidate {
  value: string
  surprise?: boolean
  /** Stimulus image to show (style and theme), when the card shows an illustration. */
  image?: { style: string; theme: Theme } | null
  /** True for catalogue styles without an image (round 3 text cards). */
}

export interface Round {
  id: RoundId
  dimension: Dimension
  theme: Theme | null
  candidates: Candidate[]
  /** Values of every other dimension, fixed at the current inference (control variables). */
  fixed: Fixed
  canSwap: boolean
  canSkip: boolean
}

export interface Fixed {
  style: string | null
  scheme: string
  tone: string | null
  hue: string | null
  neutral: string | null
  ink: string | null
  paper: string | null
  curated: string | null
  voice: string
  layout: string
  density: string
  shape: string | null
  motion: string | null
}

/** What the engine needs to know about stimulus images (from stimuli/manifest.json). */
export interface ImageInfo {
  /** Most saturated colour of the image, for colour-derived candidates. */
  mainHex: string
}
export type ImageLookup = (style: string, theme: Theme) => ImageInfo | null

const THEME: Record<RoundId, Theme | null> = {
  '1': 'scene',
  '2': 'still',
  '3': 'scene',
  '3b': 'still',
  '4': 'scene',
  '5': 'still',
  '6': 'scene',
  '7': 'still',
  '8': 'scene',
  '9': null,
  '10': 'still',
  '10b': null,
}
const ROUND_DIMENSION: Partial<Record<RoundId, Dimension>> = {
  '1': 'style',
  '2': 'style',
  '3': 'style',
  '3b': 'style',
  '4': 'scheme',
  '7': 'voice',
  '8': 'layout',
  '9': 'shape',
  '10': 'motion',
  '10b': 'signature',
}
/** Families shown only as text cards (no stimulus images). */
const DEFAULT_FIXED = {
  scheme: 'from-image',
  voice: 'humanist',
  layout: 'bleed',
  density: 'medium',
} as const

function hashSeed(seed: number, salt: string): number {
  let h = seed >>> 0
  for (const ch of salt) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0
  return h
}

// --- scores ----------------------------------------------------------------------------

export class Scores {
  readonly byDim = new Map<Dimension, Map<string, number>>()
  readonly shown = new Map<Dimension, Set<string>>()
  readonly temper: { v: Vector; w: number }[] = []
  readonly skipped = new Set<Dimension>()
  stylePicks: string[] = []

  add(dim: Dimension, value: string, delta: number) {
    const m = this.byDim.get(dim) ?? new Map<string, number>()
    m.set(value, (m.get(value) ?? 0) + delta)
    this.byDim.set(dim, m)
  }
  see(dim: Dimension, value: string) {
    const s = this.shown.get(dim) ?? new Set<string>()
    s.add(value)
    this.shown.set(dim, s)
  }
  get(dim: Dimension, value: string) {
    return this.byDim.get(dim)?.get(value) ?? 0
  }
  /** Ranked values of a dimension that have been shown, best first; ties keep input order. */
  ranked(dim: Dimension): { value: string; score: number }[] {
    const shown = [...(this.shown.get(dim) ?? [])]
    return shown
      .map((value) => ({ value, score: this.get(dim, value) }))
      .sort((a, b) => b.score - a.score)
  }
  top(dim: Dimension): string | null {
    if (this.skipped.has(dim)) return null
    const r = this.ranked(dim)
    return r.length && r[0]!.score > 0 ? r[0]!.value : null
  }
  confidence(dim: Dimension) {
    return confidence(this.ranked(dim).map((r) => r.score))
  }
  profileVector(): Vector {
    return weightedMean(this.temper)
  }
}

/** Score a style pick, with spill-over to similar styles (SPEC 9). */
function scoreStyle(s: Scores, id: string, delta: number) {
  const style = styleById.get(id)
  s.add('style', id, delta)
  if (!style || delta <= 0) return
  for (const other of DATA.styles) {
    if (other.id === id) continue
    const sim = styleSimilarity(style, other)
    if (sim > 0) s.add('style', other.id, delta * sim * 0.5)
  }
}

// --- helpers for candidates ----------------------------------------------------------------

function farthestPoint(pool: Style[], n: number, rng: Rng): Style[] {
  const out: Style[] = [rng.pick(pool)]
  while (out.length < n) {
    const families = new Set(out.map((x) => x.family))
    const left = pool.filter((x) => !out.includes(x))
    const fresh = left.filter((x) => !families.has(x.family))
    const from = fresh.length ? fresh : left
    if (!from.length) break
    let best = from[0]!
    let bestD = -1
    for (const cand of from) {
      const d = Math.min(...out.map((o) => distance(o.temperament, cand.temperament)))
      if (d > bestD + 1e-9) {
        best = cand
        bestD = d
      }
    }
    out.push(best)
  }
  return out
}

/** Top n with families as varied as possible, then a surprise from the bottom quarter. */
function variedTop<T extends { family: string }>(ranked: T[], n: number): T[] {
  const out: T[] = []
  const families = new Set<string>()
  for (const x of ranked)
    if (out.length < n && !families.has(x.family)) {
      out.push(x)
      families.add(x.family)
    }
  for (const x of ranked) if (out.length < n && !out.includes(x)) out.push(x)
  return out
}

function surpriseFrom<T>(ranked: T[], exclude: T[], rng: Rng): T | null {
  const rest = ranked.filter((x) => !exclude.includes(x))
  if (!rest.length) return null
  const q = rest.slice(Math.floor(rest.length * 0.75))
  return rng.pick(q.length ? q : rest)
}

const hueNearest = (h: number) =>
  [...DATA.color.hues].sort(
    (a, b) =>
      Math.min(Math.abs(a.h - h), 360 - Math.abs(a.h - h)) -
      Math.min(Math.abs(b.h - h), 360 - Math.abs(b.h - h)),
  )

/** Temperament proxy for a curated palette (mode, tone energy and category), used to rank palettes. */
export function paletteVector(p: CuratedPalette): Vector {
  const tone = DATA.color.tones.find((t) => t.id === p.tone)
  const cat: Record<string, Partial<Vector>> = {
    nature: { nature: -2 },
    light: { luminance: 1 },
    era: { era: -2 },
    art: { intensity: 1 },
    material: { nature: -1 },
    food: { sweetness: -1 },
    mood: {},
    playful: { maturity: 2, sweetness: -1 },
    dark: { luminance: -2, sweetness: 1 },
    future: { era: 2, nature: 1 },
    limited: { intensity: -1 },
    chinese: { era: -1 },
    'east-asia': { era: -1 },
    world: {},
  }
  return vec({
    luminance: p.mode === 'light' ? 1 : -1,
    intensity: tone ? (tone.energy - 5) / 2.5 : 0,
    ...cat[p.category],
  })
}

export function voiceCompat(style: Style | undefined, t: Vector): Record<string, number> {
  const voices = DATA.compat.voices
  if (!style) return Object.fromEntries(voices.map((v) => [v, 1]))
  const base = { ...(DATA.compat.families[style.family] ?? {}) }
  const add = (k: string, d: number) => (base[k] = (base[k] ?? 0) + d)
  if (t.maturity >= 1) {
    add('rounded', 1)
    add('hand', 1)
    add('didone', -1)
  }
  if (t.luminance <= -1) {
    add('didone', 1)
    add('condensed', 1)
    add('rounded', -1)
  }
  if (t.era >= 1) {
    add('geometric', 1)
    add('pixel', 1)
    add('oldstyle', -1)
  }
  if (t.era <= -1) {
    add('retro', 1)
    add('oldstyle', 1)
  }
  if (t.nature <= -1) {
    add('humanist', 1)
    add('hand', 1)
  }
  if (t.sweetness >= 1) {
    add('condensed', 1)
    add('didone', 1)
  }
  const out = Object.fromEntries(voices.map((v) => [v, Math.min(2, Math.max(0, base[v] ?? 0))]))
  const over = DATA.compat.overrides[style.id]
  if (over) for (const [v, s] of Object.entries(over)) out[v] = s
  return out
}

// --- the engine ------------------------------------------------------------------------------

export interface PlayedRound {
  round: Round
  pick: Pick | null
  /** The set shown after "show others", when used. */
  swapCandidates?: Candidate[]
}

export interface Played {
  rounds: PlayedRound[]
  next: Round | null
  /** The other set of the open round, when "show others" was pressed. */
  nextSwap?: Candidate[]
  scores: Scores
  gallery: boolean
}

export function newSession(seed: number, opening: Opening): Session {
  return { version: 1, seed, opening, picks: [] }
}

/**
 * `available` says whether a stimulus style's images exist yet (the site passes the manifest);
 * styles without them are treated like catalogue styles (text cards). Default: all of them.
 */
export function play(
  session: Session,
  images: ImageLookup = () => null,
  available: (style: string) => boolean = () => true,
): Played {
  const pictured = (x: Style | undefined) => !!x?.stimulus && available(x.id)
  const stimulusStyles = () => DATA.styles.filter(pictured)
  const s = new Scores()
  const rounds: PlayedRound[] = []
  const picks = [...session.picks]
  const gallery = picks[0]?.round === 'gallery'
  const seenStyles = new Set<string>()

  const leadingStyle = (): Style | undefined => {
    const id = s.top('style')
    return id ? styleById.get(id) : undefined
  }
  /** Stimulus image for rounds 4+: the leading style's, or the closest picked image (SPEC 4). */
  const imageFor = (theme: Theme): { style: string; theme: Theme } | null => {
    const lead = leadingStyle()
    if (!lead) return null
    if (pictured(lead)) return { style: lead.id, theme }
    const picked = s.stylePicks.map((id) => styleById.get(id)!).filter((x) => pictured(x))
    if (!picked.length) return null
    const best = [...picked].sort(
      (a, b) =>
        distance(a.temperament, lead.temperament) - distance(b.temperament, lead.temperament),
    )[0]!
    return { style: best.id, theme }
  }
  const mainHue = (): number => {
    const img = imageFor('scene')
    const info = img ? (images(img.style, 'scene') ?? images(img.style, 'still')) : null
    return info ? hexToOklch(info.mainHex)[2] : 250
  }
  const fixed = (id?: RoundId): Fixed => {
    const scheme = s.top('scheme') ?? DEFAULT_FIXED.scheme
    const r8 = [...picks].reverse().find((p) => p.round === '8')
    return {
      style: s.top('style'),
      scheme,
      tone: s.top('tone'),
      hue: s.top('hue'),
      neutral: s.top('hue') ? (s.ranked('hue')[0]?.value.split('/')[1] ?? null) : null,
      ink: s.top('ink'),
      paper: s.top('paper'),
      curated: s.top('curated'),
      voice: s.top('voice') ?? DEFAULT_FIXED.voice,
      // Rounds 1–3 fix the bleed layout (SPEC 4); from round 4 the cards need to show the
      // page's own colours and type, so an unasked layout is shown as a split.
      layout:
        s.top('layout') ??
        (id && ['1', '2', '3', '3b'].includes(id) ? DEFAULT_FIXED.layout : 'split'),
      density: r8?.density ?? DEFAULT_FIXED.density,
      shape: s.top('shape'),
      motion: s.top('motion'),
    }
  }
  const take = (id: RoundId): Pick | null => {
    const i = picks.findIndex((p) => p.round === id)
    return i === -1 ? null : picks.splice(i, 1)[0]!
  }

  /** Record one round: show candidates, apply the pick (or stop at the first unanswered round). */
  const run = (
    round: Round,
    swapSet: (() => Candidate[]) | null,
    apply: (p: Pick, shown: Candidate[]) => void,
  ): boolean => {
    const pick = take(round.id)
    if (!pick) {
      rounds.push({ round, pick: null })
      return false
    }
    const dim = round.dimension
    let shown = round.candidates
    let swapCandidates: Candidate[] | undefined
    for (const c of shown) s.see(dim, c.value)
    if (pick.swapped && swapSet) {
      for (const c of shown) s.add(dim, c.value, -1)
      swapCandidates = swapSet()
      shown = swapCandidates
      for (const c of shown) s.see(dim, c.value)
    }
    if (pick.pending) {
      rounds.push({ round, pick: null, ...(swapCandidates ? { swapCandidates } : {}) })
      return false
    }
    rounds.push({ round, pick, ...(swapCandidates ? { swapCandidates } : {}) })
    if (pick.skipped) {
      s.skipped.add(dim)
      return true
    }
    apply(pick, shown)
    return true
  }
  const basicApply = (dim: Dimension) => (p: Pick, shown: Candidate[]) => {
    for (const c of shown)
      if (c.value !== p.primary && c.value !== p.secondary) s.add(dim, c.value, -0.5)
    if (p.primary) s.add(dim, p.primary, 3)
    if (p.secondary) s.add(dim, p.secondary, 1.5)
  }
  const rngFor = (id: string) => createRng(hashSeed(session.seed, id))

  // --- rounds 1–3b: style --------------------------------------------------------------------
  const styleApply = (p: Pick, shown: Candidate[]) => {
    for (const c of shown)
      if (c.value !== p.primary && c.value !== p.secondary) s.add('style', c.value, -0.5)
    const mood = p.likes?.includes('mood') ? 1.5 : 1
    if (p.primary) {
      scoreStyle(s, p.primary, 3 + (p.likes?.includes('style') ? 2 : 0))
      s.stylePicks.push(p.primary)
      s.temper.push({ v: styleById.get(p.primary)?.temperament ?? ZERO, w: 1 * mood })
    }
    if (p.secondary) {
      scoreStyle(s, p.secondary, 1.5)
      s.stylePicks.push(p.secondary)
      s.temper.push({ v: styleById.get(p.secondary)?.temperament ?? ZERO, w: 0.5 * mood })
    }
    if (p.likes?.includes('color') && p.primary) {
      s.add('scheme', 'from-image', 1)
      const info = images(p.primary, 'scene') ?? images(p.primary, 'still')
      if (info) {
        const [L, , h] = hexToOklch(info.mainHex)
        const tone = [...DATA.color.tones].sort(
          (a, b) => Math.abs((a.L[0] + a.L[1]) / 2 - L) - Math.abs((b.L[0] + b.L[1]) / 2 - L),
        )[0]!
        s.add('tone', tone.id, 1)
        s.add('hue', `${hueNearest(h)[0]!.id}/tinted`, 1)
      }
    }
  }

  const styleCard = (st: Style, theme: Theme, surprise = false): Candidate => ({
    value: st.id,
    ...(surprise ? { surprise } : {}),
    image: pictured(st) ? { style: st.id, theme } : null,
  })
  const mkRound = (
    id: RoundId,
    dimension: Dimension,
    candidates: Candidate[],
    extra: Partial<Round> = {},
  ): Round => ({
    id,
    dimension,
    theme: THEME[id],
    candidates,
    fixed: fixed(id),
    canSwap: true,
    canSkip: true,
    ...extra,
  })

  if (gallery) {
    const p = picks.shift()!
    for (const id of [p.primary, p.secondary].filter((x): x is string => Boolean(x))) {
      s.see('style', id)
      seenStyles.add(id)
    }
    styleApply(p, [])
  } else {
    // Round 1: farthest-point sampling over stimulus styles, families distinct.
    const r1rng = rngFor('1')
    const r1 = farthestPoint(stimulusStyles(), 9, r1rng)
    const r1swap = () =>
      farthestPoint(
        stimulusStyles().filter((x) => !r1.includes(x)),
        9,
        rngFor('1-swap'),
      )
    r1.forEach((x) => seenStyles.add(x.id))
    if (
      !run(
        mkRound(
          '1',
          'style',
          r1.map((x) => styleCard(x, 'scene')),
          { canSkip: false },
        ),
        () => r1swap().map((x) => styleCard(x, 'scene')),
        styleApply,
      )
    )
      return done()

    // Round 2: stimulus styles by similarity to the profile, families varied, plus a surprise.
    const r2 = () => {
      const t = s.profileVector()
      const pool = stimulusStyles().filter((x) => !seenStyles.has(x.id))
      const ranked = [...pool].sort((a, b) => cosine(b.temperament, t) - cosine(a.temperament, t))
      const top = variedTop(ranked, 8)
      const surprise = surpriseFrom(ranked, top, rngFor('2'))
      return [
        ...top.map((x) => styleCard(x, 'still')),
        ...(surprise ? [styleCard(surprise, 'still', true)] : []),
      ]
    }
    const r2c = r2()
    r2c.forEach((c) => seenStyles.add(c.value))
    if (!run(mkRound('2', 'style', r2c), () => r2(), styleApply)) return done()

    // Rounds 3 and 3b: the whole catalogue, score + similarity (+0.15 general), text cards allowed.
    const r3 = (id: '3' | '3b') => {
      const t = s.profileVector()
      const rank = (x: Style) =>
        s.get('style', x.id) + cosine(x.temperament, t) + (x.breadth === 'general' ? 0.15 : 0)
      const ranked = DATA.styles
        .filter((x) => !seenStyles.has(x.id))
        .sort((a, b) => rank(b) - rank(a))
      let top = ranked.slice(0, 5)
      const industry = session.opening.industry
        ? styleById.get(session.opening.industry)
        : undefined
      if (industry && !top.includes(industry) && !seenStyles.has(industry.id))
        top = [...top.slice(0, 4), industry]
      const withImages = top.filter((x) => pictured(x)).length
      if (withImages < 2) {
        const extra = ranked.filter((x) => pictured(x) && !top.includes(x)).slice(0, 2 - withImages)
        const keep = top.filter((x) => pictured(x) || x === industry)
        const textOnly = top.filter((x) => !pictured(x) && x !== industry)
        top = [...keep, ...textOnly.slice(0, 5 - keep.length - extra.length), ...extra]
      }
      const surprise = surpriseFrom(ranked, top, rngFor(id))
      const theme = THEME[id]!
      return [
        ...top.map((x) => styleCard(x, theme)),
        ...(surprise ? [styleCard(surprise, theme, true)] : []),
      ]
    }
    const r3c = r3('3')
    r3c.forEach((c) => seenStyles.add(c.value))
    if (!run(mkRound('3', 'style', r3c), () => r3('3'), styleApply)) return done()
    if (!s.confidence('style').certain) {
      const r3b = r3('3b')
      r3b.forEach((c) => seenStyles.add(c.value))
      if (!run(mkRound('3b', 'style', r3b), () => r3('3b'), styleApply)) return done()
    }
  }

  // --- round 4: colour scheme ----------------------------------------------------------------
  const r4 = (exclude: string[]) => {
    const t = s.profileVector()
    const sources = DATA.color.schemes.filter((x) => x.always).map((x) => x.id)
    const others = DATA.color.schemes.filter((x) => !x.always && !exclude.includes(x.id))
    const ranked = [...others].sort((a, b) => dot(b.affinity ?? {}, t) - dot(a.affinity ?? {}, t))
    const top = ranked.slice(0, 5)
    const surprise = surpriseFrom(ranked, top, rngFor('4'))
    const img = imageFor('scene')
    const list = exclude.length ? ranked.map((x) => x.id) : [...sources, ...top.map((x) => x.id)]
    return [
      ...list.map((v) => ({ value: v, image: img })),
      ...(!exclude.length && surprise ? [{ value: surprise.id, surprise: true, image: img }] : []),
    ]
  }
  const r4c = r4([])
  if (!run(mkRound('4', 'scheme', r4c), () => r4(r4c.map((c) => c.value)), basicApply('scheme')))
    return done()

  const schemeId = s.top('scheme') ?? DEFAULT_FIXED.scheme
  const scheme = DATA.color.schemes.find((x) => x.id === schemeId)!

  // --- rounds 5 and 6: tone/hue, paper and ink, or curated palettes ----------------------------
  const t = () => s.profileVector()
  const stillImg = () => imageFor('still')
  const sceneImg = () => imageFor('scene')
  if (scheme.kind === 'full') {
    const tones = DATA.color.tones.map((x) => ({ value: x.id, image: stillImg() }))
    if (!run({ ...mkRound('5', 'tone', tones), canSwap: false }, null, basicApply('tone')))
      return done()
    const r6 = () => {
      const h = mainHue()
      const near = hueNearest(h).slice(0, 3)
      const comp = hueNearest(normHue(h + 180))[0]!
      const neutrals = DATA.color.neutrals.map((n) => n.id)
      const used = [...near, comp]
      const rest = DATA.color.hues.filter((x) => !used.includes(x))
      const surprise = rngFor('6').pick(rest)
      const cands: Candidate[] = used.map((hue, i) => ({
        value: `${hue.id}/${neutrals[i % neutrals.length]}`,
        image: sceneImg(),
      }))
      cands.push({
        value: `${near[0]!.id}/${neutrals[(neutrals.length - 1) % neutrals.length]}`,
        image: sceneImg(),
      })
      cands.push({ value: `${surprise.id}/${neutrals[1]}`, surprise: true, image: sceneImg() })
      return cands
    }
    if (!run(mkRound('6', 'hue', r6()), null, basicApply('hue'))) return done()
  } else if (scheme.kind === 'limited') {
    const papers = DATA.color.substrates.map((x) => x.id)
    const h = mainHue()
    const hueDist = (hex: string) => {
      const d = Math.abs(hexToOklch(hex)[2] - h)
      return Math.min(d, 360 - d)
    }
    let cands: Candidate[]
    if (schemeId === 'bw') cands = papers.map((p) => ({ value: `none@${p}`, image: stillImg() }))
    else if (schemeId === 'tri-ink')
      cands = DATA.color.inkTrios.map((x, i) => ({
        value: `${x.id}@${papers[i % 3]}`,
        image: stillImg(),
      }))
    else {
      const list =
        schemeId === 'mono-ink'
          ? DATA.color.inks.map((x) => ({ id: x.id, hex: x.hex }))
          : DATA.color.inkPairs.map((x) => ({ id: x.id, hex: x.inks[0]! }))
      const byHue = [...list].sort((a, b) => hueDist(a.hex) - hueDist(b.hex))
      const near = byHue.slice(0, 3)
      const far = byHue.slice(-2)
      const surprise = rngFor('5').pick(byHue.filter((x) => !near.includes(x) && !far.includes(x)))
      cands = [...near, ...far, surprise].map((x, i) => ({
        value: `${x.id}@${papers[i % 3]}`,
        image: stillImg(),
        ...(x === surprise ? { surprise: true } : {}),
      }))
    }
    const apply = (p: Pick, shown: Candidate[]) => {
      for (const c of shown)
        if (c.value !== p.primary && c.value !== p.secondary) s.add('ink', c.value, -0.5)
      for (const [v, w] of [
        [p.primary, 3],
        [p.secondary, 1.5],
      ] as const) {
        if (!v) continue
        const [ink, paper] = v.split('@') as [string, string]
        s.add('ink', v, w)
        s.add('paper', paper, w)
        s.see('paper', paper)
        void ink
      }
    }
    if (!run({ ...mkRound('5', 'ink', cands), canSwap: false }, null, apply)) return done()
  } else if (schemeId === 'curated') {
    const pals = DATA.palettes.palettes
    const ranked = [...pals].sort(
      (a, b) => distance(paletteVector(a), t()) - distance(paletteVector(b), t()),
    )
    const nine: CuratedPalette[] = []
    const cats = new Set<string>()
    for (const p of ranked)
      if (nine.length < 9 && !cats.has(p.category)) {
        nine.push(p)
        cats.add(p.category)
      }
    if (
      !run(
        mkRound(
          '5',
          'curated',
          nine.map((p) => ({ value: p.id, image: stillImg() })),
        ),
        () =>
          ranked
            .filter((p) => !nine.includes(p))
            .slice(0, 9)
            .map((p) => ({ value: p.id, image: stillImg() })),
        basicApply('curated'),
      )
    )
      return done()
    const chosen = pals.find((p) => p.id === s.top('curated'))
    if (chosen) {
      const near = pals
        .filter((p) => p.id !== chosen.id)
        .sort((a, b) => {
          const score = (p: CuratedPalette) =>
            (p.category === chosen.category ? 0 : 1) +
            (p.tone === chosen.tone ? 0 : 0.5) +
            Math.min(
              Math.abs(p.primaryHue - chosen.primaryHue),
              360 - Math.abs(p.primaryHue - chosen.primaryHue),
            ) /
              180
          return score(a) - score(b)
        })
        .slice(0, 6)
      if (
        !run(
          {
            ...mkRound(
              '6',
              'curated',
              near.map((p) => ({ value: p.id, image: sceneImg() })),
            ),
            canSwap: false,
          },
          null,
          basicApply('curated'),
        )
      )
        return done()
    }
  }

  // --- round 7: type voice (4 compatible + 2 low) ----------------------------------------------
  const compat = voiceCompat(leadingStyle(), t())
  const voices = [...DATA.compat.voices].sort((a, b) => (compat[b] ?? 0) - (compat[a] ?? 0))
  const r7 = [...voices.slice(0, 4), ...voices.slice(-2)].map((v, i) => ({
    value: v,
    image: stillImg(),
    ...(i >= 4 ? { surprise: true } : {}),
  }))
  if (
    !run(
      mkRound('7', 'voice', r7),
      () =>
        voices
          .filter((v) => !r7.some((c) => c.value === v))
          .map((v) => ({ value: v, image: stillImg() })),
      basicApply('voice'),
    )
  )
    return done()

  // --- round 8: layout (all six; density chosen on the card) -----------------------------------
  const r8 = DATA.layouts.layouts.map((l) => ({ value: l.id, image: sceneImg() }))
  if (!run({ ...mkRound('8', 'layout', r8), canSwap: false }, null, basicApply('layout')))
    return done()

  // --- round 9: shape (4 by affinity, 1 low, 1 surprise) ----------------------------------------
  const shapes = [...DATA.shapes].sort((a, b) => dot(b.affinity, t()) - dot(a.affinity, t()))
  const top4 = shapes.slice(0, 4)
  const low = shapes.at(-1)!
  const surpriseShape = rngFor('9').pick(shapes.filter((x) => !top4.includes(x) && x !== low))
  const r9 = [...top4, low, surpriseShape].map((x, i) => ({
    value: x.id,
    ...(i >= 4 ? { surprise: true } : {}),
  }))
  if (
    !run(
      mkRound('9', 'shape', r9),
      () => shapes.filter((x) => !r9.some((c) => c.value === x.id)).map((x) => ({ value: x.id })),
      basicApply('shape'),
    )
  )
    return done()

  // --- round 10 and 10b: motion, signature technique --------------------------------------------
  const r10 = DATA.motion.personalities.map((m) => ({ value: m.id, image: stillImg() }))
  if (!run({ ...mkRound('10', 'motion', r10), canSwap: false }, null, basicApply('motion')))
    return done()
  if (s.top('motion') === 'showcase') {
    const r10b = DATA.motion.signatureTechniques.map((x) => ({ value: x.id }))
    if (
      !run({ ...mkRound('10b', 'signature', r10b), canSwap: false }, null, basicApply('signature'))
    )
      return done()
  }
  return done()

  function done(): Played {
    const last = rounds.at(-1)
    const next = last && !last.pick ? last.round : null
    return {
      rounds: next ? rounds.slice(0, -1) : rounds,
      next,
      ...(next && last?.swapCandidates ? { nextSwap: last.swapCandidates } : {}),
      scores: s,
      gallery,
    }
  }
}

export { ROUND_DIMENSION }
