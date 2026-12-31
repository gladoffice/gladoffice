// SPDX-License-Identifier: Apache-2.0
/**
 * Auto-animate v2 (docs/spec/motion.md, 7): the choreographer picks a template's motion
 * from its family (its styles), its looks and its pages' content. It builds on v1
 * (`autoAnimate`, auto.ts), which finds the units, their reading order, the clicks and the
 * timelines; v2 decides the effects: the family's signature on each page's hero, the
 * document's palette, transitions, the camera, loops and video times.
 *
 * Effects are chosen by id. An id the registry (effects/index.ts, effects/transitions.ts)
 * does not have yet plays as its fallback, its PowerPoint column (9.3); so the same input
 * gives a richer plan as effects land, and the same plan on every run (choices between
 * equals hash the template's id, 7.7). Pure: plans, never edits its input.
 */
import type {
  AnimationEffect,
  CanvasElement,
  DocMotion,
  ElementAnimation,
  PageCamera,
  TextElement,
  TransitionEffect,
} from '../types'
import { autoAnimate, type AutoNote } from './auto'
import {
  familyOf,
  familySlots,
  specId,
  type EffectSpec,
  familyVoice,
  type VoicePool,
} from './families'
import { PARALLAX_MIN_RATE, parallaxRates } from './parallax-rate.mjs'
import { gridRipple } from './orders'
import { fnv1a } from './random'
import { CATEGORY_MODES, MOTION_VERSION, levelOf } from './choreo/levels'
import {
  isRegistered,
  type Kind,
  type ResolveContext,
  type Resolved,
  resolveEffect,
  rowOf,
} from './choreo/effects'
import {
  type ChoreoInput,
  effectsOfEl,
  existingMotion,
  sizeOf,
  strip,
  walkEls,
} from './choreo/existing'
import { area, type Box, findRoute, marqueeBand, place, type Placed } from './choreo/geometry'
import type {
  ChoreoOptions,
  ChoreoPlan,
  ChoreoReport,
  ContentKind,
  PagePlan,
  Palette,
} from './choreo/types'
import {
  FIGURES,
  FIRE,
  GENERIC,
  LAMP,
  MASKED,
  MASK_LIMIT,
  PATH_ONLY,
  PLAIN,
  RTL_TEXT,
  SEGMENTED,
  SHOWPIECES,
  TEXT_ONLY,
  festiveOf,
  groupFits,
  needleLike,
  pick,
  shaderColors,
  shapeSpec,
  textAxes,
  wordsIn,
} from './choreo/suits'
import {
  appLinks,
  durationOf,
  endOf,
  fit,
  isSvg,
  logoBudget,
  readingTime,
  timeLabel,
} from './choreo/timing'
import { INTRO_BUDGETS, INTRO_KINDS, deckRole, layeredScenes } from './choreo/scenes'
import { easingFor, spaced } from './choreo/apply'
export { CATEGORY_MODES, gateHash, levelOf } from './choreo/levels'
export type { MotionLevel } from './choreo/levels'
export { isRegistered, everyEffect, resolveEffect } from './choreo/effects'
export type { Registered } from './choreo/effects'
export { existingMotion } from './choreo/existing'
export type { ExistingMotion, ChoreoInput } from './choreo/existing'
export type { Palette, PagePlan, ChoreoReport, ChoreoPlan, ChoreoOptions } from './choreo/types'
export { textAxes, shaderColors, festiveOf } from './choreo/suits'
export { timeLabel, logoBudget } from './choreo/timing'
export { spaced, splitEffects, applyPlan } from './choreo/apply'

/**
 * Plan a template's motion (7.2). The plan says, per page, the effects of each element,
 * the transition, the camera and the time; `applyPlan` writes it into pages and the
 * template tool into the file's text.
 */
export function choreograph(t: ChoreoInput, opts: ChoreoOptions): ChoreoPlan {
  const registered = opts.registered ?? isRegistered
  const looks = (t.looks ?? []).map((l) => l.toLowerCase())
  const tags = (t.tags ?? []).map((x) => x.toLowerCase())
  const family = familyOf(t, opts.categoryOf)
  const slots = familySlots(family)
  const mode = CATEGORY_MODES[t.category] ?? null
  const level = opts.level ?? levelOf(t.category, t.id, looks)
  const voice = familyVoice(family)
  const existing = existingMotion(t, slots, voice)
  const report: ChoreoReport = { intended: {}, written: {}, fallbacks: {}, notes: [] }
  const never = new Set(slots.never)
  const key = (slot: string, page = '') => `${t.id}:${page}:${slot}`

  // ── the palette (7.5), with the look modifiers (7.3)
  const usable = (s: EffectSpec) => !never.has(specId(s))
  let S: EffectSpec = slots.S
  let P: EffectSpec = pick(
    slots.P.filter(usable).length ? slots.P.filter(usable) : slots.P,
    key('P'),
  )
  const T: EffectSpec = pick(
    slots.T.filter(usable).length ? slots.T.filter(usable) : slots.T,
    key('T'),
  )
  // a title signature not built yet leaves titles to the voice's title pool (7.11)
  let title: EffectSpec | undefined =
    slots.title && registered(specId(slots.title), 'element') ? slots.title : undefined
  let card: EffectSpec = slots.card ?? 'rise'
  let easing = slots.easing
  let camera = slots.camera
  // looks change the signature only of families whose signature is a generic reveal
  const generic = !!slots.lookSwap && GENERIC.has(specId(S))
  const swapS = (to: EffectSpec) => {
    if (generic && usable(to)) S = to
  }
  // shaped pictures reveal through their own shape, element by element (`shaped` below)
  if (looks.includes('central-composition') && slots.lookSwap && usable('iris')) P = 'iris'
  if (looks.includes('theatrical')) swapS('spotlight')
  if (looks.includes('dark-ground')) swapS('spotlight')
  if (looks.includes('still-life')) swapS('light-sweep')
  if (looks.includes('material-study')) swapS('carve')
  if (looks.includes('pattern-field')) swapS('pattern-grow')
  if (looks.includes('two-color')) swapS({ effect: 'plate-register', params: { plates: 2 } })
  if (looks.includes('packaging-inspired') || looks.includes('record-sleeve')) swapS('fold-unfold')
  if (looks.includes('color-block') && usable('block-slam')) card = 'block-slam'
  if (looks.includes('tactile-illustration') && !easing) easing = 'on-twos'
  if ((looks.includes('oversized-type') || looks.includes('typographic')) && !title)
    title = { effect: 'text-rise', params: { split: 'word' }, ms: 1200 }
  if (looks.includes('full-bleed') && !camera) camera = 'push-in'
  const stagger = (slots.stagger ?? 0) * (looks.includes('negative-space') ? 1.3 : 1)
  const palette: Palette = {
    S: specId(S),
    ...(title ? { title: specId(title) } : {}),
    T: specId(T),
    P: specId(P),
    X: specId(slots.X),
    ...(slots.X2 ? { X2: specId(slots.X2) } : {}),
    ...(slots.L ? { L: specId(slots.L) } : {}),
  }
  const motion: DocMotion = {
    family: family.family,
    palette: [...new Set(Object.values(palette))],
    version: MOTION_VERSION,
  }
  const plan: ChoreoPlan = {
    level,
    mode,
    family,
    palette,
    motion,
    parallax: false,
    cutouts: false,
    pictured: false,
    depthMotion: { intended: false, written: false },
    existing,
    pages: [],
    report,
  }
  if (!mode) return { ...plan, skip: 'print-first' }
  if (existing.handMade) return { ...plan, skip: 'hand-made' }
  if (level === 'none') {
    if (existing.by === 'none') return { ...plan, skip: 'not gated' }
    // outside the gate: what auto-animate wrote before comes off
    plan.pages = t.pages.map((page, index) => {
      const cleared: string[] = []
      walkEls(page.elements, (el) => {
        if (effectsOfEl(el).length) cleared.push(el.id)
      })
      return {
        index,
        content: 'content' as ContentKind,
        signature: false,
        elements: new Map(),
        cleared,
        ...(page.transition && !existing.keepTransition[index] ? { transition: null } : {}),
        ...(page.advanceAfter !== undefined && !existing.keepTime[index]
          ? { advanceAfter: null }
          : {}),
        depth: new Map(),
        fingerprint: ['', '', '', ''] as [string, string, string, string],
      }
    })
    return plan
  }

  // cut-outs: the image library's records (5.2)
  const isCutout = (el: CanvasElement) =>
    el.type === 'image' && !el.deco && !!opts.cutout?.(el.src.replace(/^asset:/, ''))
  let cutouts = false
  for (const p of t.pages) walkEls(p.elements, (el) => (cutouts ||= isCutout(el)))
  const parallax =
    level !== 'subtle' &&
    level !== 'reveal' &&
    (opts.parallax ??
      (cutouts ||
        !!slots.parallax ||
        looks.includes('landscape-illustration') ||
        looks.includes('architectural-illustration')))
  plan.parallax = parallax
  plan.cutouts = cutouts
  const X: EffectSpec = cutouts && slots.parallax ? 'parallax-push' : slots.X
  // a deck or reel in the parallax set pushes its sections through its layers (5.3)
  const X2: EffectSpec | undefined =
    parallax &&
    (mode === 'presentation' || mode === 'video') &&
    ['push', 'fade'].includes(specId(slots.X2 ?? 'fade'))
      ? 'parallax-push'
      : slots.X2
  palette.X = specId(X)
  if (X2) palette.X2 = specId(X2)
  motion.palette = [...new Set(Object.values(palette))]
  const depthMove = (intended: string, written: string | undefined) => {
    plan.depthMotion.intended = true
    if (written && (written !== 'push' || intended !== 'parallax-push'))
      plan.depthMotion.written = true
  }

  const count = (into: Record<string, number>, id: string) => {
    into[id] = (into[id] ?? 0) + 1
  }
  const uncount = (from: Record<string, number>, id: string) => {
    if (from[id]! > 1) from[id]! -= 1
    else delete from[id]
  }
  const noted = (r: Resolved | null, intended: string) => {
    count(report.intended, intended)
    if (r) count(report.written, r.effect)
    if (!r || r.effect !== intended) report.fallbacks[intended] = r?.effect ?? 'none'
    return r
  }
  const element = (spec: EffectSpec, ctx: ResolveContext = {}, ms?: number) =>
    noted(resolveEffect(spec, 'element', registered, ctx, ms), specId(spec))
  const transitionOf = (spec: EffectSpec, ms?: number) =>
    noted(resolveEffect(spec, 'transition', registered, {}, ms), specId(spec))

  const n = t.pages.length
  let previousSet = ''
  const festive = festiveOf(t)
  let accentUsed = false
  // 7.12: one emphasis and one showpiece loop a document
  let emphasisUsed = false
  let showpieceUsed = false
  const timeLabels: ([number, number] | null)[] = []
  const pageWords: number[] = []
  const previousSrc: (string | undefined)[] = []
  const scenes = layeredScenes(t, mode, level, isCutout, !!slots.parallax)

  for (let index = 0; index < n; index++) {
    const page = t.pages[index]!
    const size = sizeOf(t, page)
    const W = size.width
    const H = size.height
    // a website's page is long: its pictures are measured against a viewport
    const pageArea = mode === 'web' ? W * Math.min(H, W * 0.5625) : W * H
    const bare = strip(page)
    const notes = new Map<string, AutoNote>()
    const base =
      level === 'hover'
        ? bare
        : autoAnimate(
            bare,
            mode,
            size,
            index,
            index ? strip(t.pages[index - 1]!) : undefined,
            notes,
          )
    const placed = place(page)
    // a picture over another picture of the same box: the "after" of a compare (7.12)
    const sameBox = (a: Box, b: Box) =>
      Math.abs(a.x - b.x) <= W * 0.02 &&
      Math.abs(a.y - b.y) <= W * 0.02 &&
      Math.abs(a.w - b.w) <= W * 0.02 &&
      Math.abs(a.h - b.h) <= W * 0.02
    const afterPictures = new Set<string>()
    {
      const imgs = [...placed.values()].filter((q) => q.el.type === 'image' && !q.el.hidden)
      imgs.forEach((q, i) => {
        if (imgs.slice(0, i).some((o) => sameBox(o.box, q.box))) afterPictures.add(q.el.id)
      })
    }
    const quarter = (mode === 'web' ? W * W * 0.5625 : pageArea) * 0.25
    for (const p of placed.values())
      if (
        p.el.type === 'image' &&
        !p.el.hidden &&
        p.el.deco !== 'texture' &&
        area(p.box) >= quarter
      )
        plan.pictured = true
    const v1 = new Map<string, ElementAnimation>()
    walkEls(base.elements, (el) => {
      if (el.animation) v1.set(el.id, el.animation)
    })
    const text = [...placed.values()].map((p) => (p.el.type === 'text' ? p.el.text : '')).join(' ')
    pageWords.push(readingTime(text))
    timeLabels.push(
      [...placed.values()].reduce<[number, number] | null>(
        (found, p) => found ?? (p.el.type === 'text' ? timeLabel(p.el.text) : null),
        null,
      ),
    )

    // ── what the page is (7.4)
    const rtl = (text.match(/[\u0590-\u08ff]/g) ?? []).length > text.length / 4
    const isMeme = family.family === 'meme' && tags.some((x) => x === 'tier list')
    let memeLoop: Placed | undefined
    let content: ContentKind
    if (isMeme) content = 'meme'
    else if (mode === 'presentation' || mode === 'video') {
      content = deckRole(page, index, n) ?? 'content'
      if (content === 'content' && [...notes.values()].some((x) => x.block === 'timeline'))
        content = 'timeline'
    } else if (mode === 'web') content = 'web'
    else if (mode === 'app') content = 'app'
    else if (mode === 'logo') content = 'logo'
    else
      content =
        t.category === 'banner'
          ? 'banner'
          : t.category === 'invitation'
            ? 'invitation'
            : t.category === 'card'
              ? 'card'
              : t.category === 'announcement'
                ? 'announcement'
                : (INTRO_KINDS[t.category] ?? 'post')
    const strong = ['cover', 'section', 'closing', 'picture'].includes(content)

    // ── the hero (4.1): the largest picture of 15 % or more, else the title, else a chart
    const animated = [...v1.keys()].map((id) => placed.get(id)!).filter(Boolean)
    const pictures = animated
      .filter((p) => p.el.type === 'image' || (p.el.type === 'group' && p.el.role === 'picture'))
      .sort((a, b) => area(b.box) - area(a.box))
    const titleEl = animated.find((p) => p.el.type === 'text' && p.el.role === 'title')
    const chart = animated.find((p) => p.el.type === 'chart' || p.el.role === 'chart')
    const bigPicture =
      pictures[0] && area(pictures[0].box) >= pageArea * 0.15 ? pictures[0] : undefined
    // web: the hero band's largest picture
    const heroPicture =
      mode === 'web'
        ? pictures.find((p) => ['hero', ''].includes(p.section) && area(p.box) >= pageArea * 0.15)
        : bigPicture
    const hero =
      heroPicture ?? (mode === 'web' ? undefined : titleEl) ?? (mode === 'web' ? undefined : chart)
    // v3's page kinds (7.11): a chart page, a list page
    if ((content === 'content' || content === 'two-content') && chart && !bigPicture)
      content = 'chart'
    else if (
      (content === 'content' || content === 'agenda') &&
      [...v1.values()].some((x) => x.byParagraph)
    )
      content = 'list'
    // a ground picture gets the page camera instead of a signature (4.2)
    const groundHero =
      !!heroPicture &&
      mode !== 'web' &&
      (heroPicture.el.deco === 'ground' || area(heroPicture.box) >= pageArea * 0.85)
    // v3 (7.11): every page shows the signature; apps only on their first screen
    const signature = level === 'subtle' ? index === 0 && !!pictures[0] : true
    /** a title signature with a time of its own (the typographic looks' 1200) keeps it */
    const titleMs = (ms: number) => (typeof title === 'object' && title.ms) || ms
    // directional effects alternate sides page by page (8.1), the reading start first
    const start: 'left' | 'right' = rtl ? 'right' : 'left'
    const other: 'left' | 'right' = rtl ? 'left' : 'right'
    const side = index % 2 ? other : start

    /** text the segmenter cannot play well: right-to-left text (7.11) */
    const awkward = (txt: string) => rtl || RTL_TEXT.test(txt)
    /** a pool entry that suits the element (7.11: scripts, lengths, kinds) */
    const fits = (p: Placed | undefined) => (spec: EffectSpec) => {
      const id = specId(spec)
      if (!usable(spec)) return false
      if (!p) return true
      const el = p.el
      // 7.12: group effects on groups with their parts, a compare on an "after" picture,
      // a needle, the axes of a variable family, inscribe on what can be drawn
      const group = groupFits(id, el)
      if (group !== undefined) return group
      if (id === 'slider-reveal') return afterPictures.has(el.id)
      if (id === 'needle-sweep') return needleLike(el)
      // a film burn is a photograph's: never on a cut-out
      if (id === 'film-burn' && isCutout(el)) return false
      if (id === 'axis-morph') return !!textAxes(el) && !awkward(el.type === 'text' ? el.text : '')
      if (id === 'inscribe' && el.type !== 'text')
        return ['line', 'shape', 'group'].includes(el.type) || isSvg(el)
      if (el.type === 'text') {
        const txt = el.text.trim()
        if (awkward(txt) && SEGMENTED.has(id)) return false
        if (id === 'track-in' && txt.length > 40) return false
        if (id === 'chalk-write' && txt.length > 160) return false
        if (FIGURES.has(id) && !/\d/.test(txt)) return false
        if (id === 'stamp' && txt.length > 24) return false
        return !PATH_ONLY.has(id)
      }
      if (TEXT_ONLY.has(id) || FIGURES.has(id)) return false
      if (PATH_ONLY.has(id)) return el.type === 'line' || el.type === 'shape' || isSvg(el)
      return true
    }
    /**
     * A pool pick (7.11): the built entries that suit the element, entry
     * `(fnv1a(id:pool) + page + extra) mod n`; none built: the first entry (its fallback).
     */
    const choose = (
      pool: VoicePool,
      p?: Placed,
      extra = 0,
      also?: (spec: EffectSpec) => boolean,
    ): EffectSpec | null => {
      const list = voice[pool].filter(fits(p)).filter((x) => !also || also(x))
      if (!list.length) return null
      const kind: Kind = pool === 'transitions' || pool === 'section' ? 'transition' : 'element'
      const built = list.filter((x) => registered(specId(x), kind))
      if (!built.length) return list[0]!
      // a before-and-after leads the pictures it suits (7.12)
      const compare = built.find((x) => specId(x) === 'slider-reveal')
      if (pool === 'picture' && compare && !extra) return compare
      // a material signature leading a picture or card pool plays on every page (7.11)
      if ((pool === 'picture' || pool === 'card') && !extra && MASKED.has(specId(built[0]!)))
        return built[0]!
      return built[(fnv1a(`${t.id}:${pool}`) + index + extra) % built.length]!
    }
    // ── each element's effect (7.11): the page kind's choreography, the family's voice
    const out = new Map<string, ElementAnimation[]>()
    const comparison = content === 'comparison'
    const ctxOf = (p: Placed): ResolveContext => {
      const upright = p.box.h > p.box.w * 2
      // a comparison's sides reveal from their outer edges (7.11)
      const own = comparison ? (p.box.x + p.box.w / 2 < W / 2 ? 'left' : 'right') : side
      return { from: upright ? 'top' : own, rtl, vertical: upright }
    }
    let heroEffect = 'none'
    /** a picture cut to a shape or a round one reveals through its own shape (7.3) */
    const shaped = (el: CanvasElement) =>
      usable('iris') &&
      el.type === 'image' &&
      (!!el.mask ||
        el.radius === 'circle' ||
        (typeof el.radius === 'number' && el.radius * 2 >= Math.min(el.width, el.height) * 0.98))
    /** what each voiced element took: its pool and its duration, for the later passes */
    const voicedAs = new Map<string, { pool: VoicePool; ms: number; p: Placed }>()
    const voiced = (
      pool: VoicePool,
      p: Placed,
      ms: number,
      extra = 0,
      also?: (spec: EffectSpec) => boolean,
    ): Resolved | null => {
      const spec = choose(pool, p, extra, also)
      // nothing in the pool suits it (right-to-left text and a writing family): a wipe
      // from the reading start (7.11)
      if (!spec) return element({ effect: 'wipe' }, { from: start }, Math.min(ms, 900))
      voicedAs.set(p.el.id, { pool, ms, p })
      return element(shapeSpec(spec, p), ctxOf(p), durationOf(spec, pool, ms))
    }
    const SHORT_ROLES = new Set([
      'eyebrow',
      'label',
      'date',
      'time',
      'location',
      'attribution',
      'contact',
      'stat-label',
      'name',
      'role-title',
      'price',
      'caption',
      'heading',
    ])
    const pick1 = (p: Placed, a: ElementAnimation, note: AutoNote | undefined): Resolved | null => {
      const el = p.el
      const role = el.role ?? ''
      const v1fx = a.effect
      const large = !!note?.large
      // app screens: quiet (4.17)
      if (level === 'subtle') {
        if (p === pictures[0] && signature) return element(slots.appS ?? S, {}, 450)
        if (v1fx === 'count-up') return element('count-up', {}, 600)
        if (role === 'cta') return element('scale-in', {}, 300)
        if (note?.part === 'rail' || (el.type === 'line' && !role))
          return element('draw-on', ctxOf(p), 240)
        return element({ effect: 'rise', params: { distance: 8 } }, {}, 280)
      }
      if (mode === 'logo') {
        if (note?.part === 'mark' || (el.type !== 'text' && large))
          return isSvg(el) || el.type === 'shape' || el.type === 'line'
            ? element('draw-on', ctxOf(p), 700)
            : element(S, ctxOf(p), 900)
        // a right-to-left wordmark is neither segmented nor letter-spaced (7.11): it rises whole
        if ((role === 'brand' || role === 'title') && awkward(el.type === 'text' ? el.text : ''))
          return element('rise', {}, 700)
        if (role === 'brand' || role === 'title')
          return element(
            slots.T.some((x) => specId(x) === 'track-in') ? 'track-in' : 'text-rise',
            {},
            700,
          )
        return element('fade', {}, 400)
      }
      const opening = index === 0 || strong
      if (p === hero) {
        if (el.type === 'text') {
          const r =
            title && fits(p)(title)
              ? element(title, ctxOf(p), titleMs(opening ? 1200 : 900))
              : voiced('title', p, opening ? 1000 : 800)
          heroEffect = r?.intended ?? 'none'
          return r
        }
        if (el.type === 'chart' || role === 'chart') {
          heroEffect = 'chart-grow'
          return element('chart-grow', {}, 1400)
        }
        if (groundHero) {
          heroEffect = 'fade'
          return element('fade', {}, index === 0 ? 900 : 1200)
        }
        // a compare's "after" uncovers its "before" (7.12)
        if (fits(p)('slider-reveal') && voice.picture.some((x) => specId(x) === 'slider-reveal')) {
          heroEffect = 'slider-reveal'
          voicedAs.set(p.el.id, { pool: 'picture', ms: 2400, p })
          return element('slider-reveal', {}, 2400)
        }
        const own =
          isCutout(el) && slots.cutoutS
            ? slots.cutoutS
            : isSvg(el) && slots.svgS
              ? slots.svgS
              : (choose('hero', p) ?? S)
        // a camera-only signature (2.5D parallax) reveals as the voice's picture effect
        const camera = rowOf(specId(own), 'element')?.kind === 'camera'
        const spec =
          shaped(el) && !camera && !GENERIC.has(specId(own)) ? own : shaped(el) ? 'iris' : own
        if (camera) return voiced('picture', p, 1200)
        const row = rowOf(specId(spec), 'element')
        const ms = row?.material ? (opening ? 1800 : 1200) : Math.min(1400, row?.ms ?? 1000)
        heroEffect = specId(spec)
        voicedAs.set(p.el.id, { pool: 'hero', ms, p })
        return element(spec, ctxOf(p), typeof spec === 'string' || !spec.ms ? ms : undefined)
      }
      if (note?.part === 'rail')
        return note.flat
          ? element('route-draw', { from: start }, 1200)
          : element({ effect: 'wipe', params: { from: 'top' } }, {}, 1200)
      if (note?.part === 'node') {
        if (el.type === 'text') return voiced('label', p, 400)
        if (el.type === 'image') return element('iris', {}, 450)
        return voiced('mark', p, 450)
      }
      if (note?.part === 'label') return voiced('label', p, Math.max(400, a.duration))
      if (v1fx === 'count-up')
        return (
          voiced('figure', p, large ? 1600 : 1200, 0, (s) => FIGURES.has(specId(s))) ??
          element(slots.count ?? 'count-up', {}, large ? 1600 : a.duration)
        )
      if (el.type === 'text') {
        const words = (el as TextElement).text.trim()
        if (role === 'title' || (role === 'heading' && title))
          return title && fits(p)(title)
            ? element(title, ctxOf(p), titleMs(opening ? 1200 : 900))
            : voiced('title', p, opening ? 1000 : 800)
        if (role === 'quote') return voiced('quote', p, 1000)
        // a quotation mark on its own pops (4.9)
        if (/^[\p{P}\s]{1,3}$/u.test(words))
          return voiced('mark', p, 450, 0, (s) => !TEXT_ONLY.has(specId(s)))
        if (role === 'cta') return element({ effect: 'scale-in', easing: 'overshoot' }, {}, 500)
        if (role === 'brand' || role === 'nav') return element('fade', {}, a.duration)
        if (role === 'heading' && mode === 'web' && note?.block !== 'card')
          return voiced('title', p, 700)
        // a section page's number pops letter by letter (4.3)
        if (content === 'section' && words.length <= 4 && !role.startsWith('title'))
          return element(
            usable('text-pop') && !rtl ? { effect: 'text-pop', split: 'grapheme' } : 'scale-in',
            {},
            500,
          )
        if (
          !a.byParagraph &&
          words.length <= 60 &&
          (SHORT_ROLES.has(role) || note?.block === 'card')
        )
          return voiced('label', p, 500)
        return voiced('text', p, 700)
      }
      if (el.type === 'chart' || role === 'chart') return element('chart-grow', {}, 1200)
      if (el.type === 'table' || role === 'table') return element('fade', {}, a.duration)
      if (role === 'icon') return voiced('mark', p, 450, 0, (s) => !TEXT_ONLY.has(specId(s)))
      if (role === 'logo' || role === 'qr') return element('fade', {}, a.duration)
      // a needle sweeps to its value, long and thin as it is (7.12)
      if (needleLike(el)) {
        const needle = choose('mark', p, 0, (s) => specId(s) === 'needle-sweep')
        if (needle) {
          voicedAs.set(p.el.id, { pool: 'mark', ms: 1200, p })
          return element(needle, {}, 1200)
        }
      }
      // rules draw on (v1 wiped the long ones and faded the short)
      const thin = Math.min(p.box.w, p.box.h)
      if (
        note?.block !== 'picture' &&
        note?.part !== 'card' &&
        (el.type === 'line' ||
          (el.type === 'shape' && thin <= 12 && Math.max(p.box.w, p.box.h) >= thin * 6))
      )
        return voiced('rule', p, a.duration)
      if (
        el.type === 'image' ||
        (el.type === 'group' && role === 'picture') ||
        note?.block === 'picture'
      ) {
        if (shaped(el)) return element('iris', ctxOf(p), 1000)
        const small = area(p.box) < pageArea * 0.15
        return voiced('picture', p, small ? 800 : 1100)
      }
      if (note?.part === 'card' || note?.part === 'deco' || el.type === 'group')
        return voiced('card', p, 650)
      // small shapes: badges, dots, marks
      if (el.type === 'shape' && area(p.box) < pageArea * 0.02) return voiced('mark', p, 450)
      return voiced('card', p, 600)
    }

    // the steps in v1's order: the automatic sequence, then the clicks
    const ordered = [...v1.entries()].sort(([, a], [, b]) => a.order - b.order)
    type Step = {
      id: string
      a: ElementAnimation
      r: Resolved
      delay: number
      duration: number
      tail?: number
      /** starts with this element's step (a bar filling with its figure; on a route-draw
       * when its head reaches this element), `offset` ms later */
      sync?: string
      offset?: number
      /** a second effect on an element that already entered (an underline, a burst) */
      extra?: boolean
    }
    const auto: Step[] = []
    const clicks: Step[] = []
    for (const [id, a] of ordered) {
      const p = placed.get(id)
      // a website's footer never animates (4.16)
      if (!p || p.section === 'footer') continue
      const note = notes.get(id)
      const r = pick1(p, a, note)
      if (!r) continue
      let delay = a.delay
      if (stagger && delay && a.trigger === 'auto') delay = Math.round(Math.max(delay, stagger))
      const tail =
        a.byParagraph && p.el.type === 'text'
          ? ((p.el as TextElement).text.split('\n').filter((x) => x.trim()).length - 1) * a.duration
          : 0
      const step = { id, a, r, delay, duration: r.duration, tail }
      ;(a.trigger === 'click' ? clicks : auto).push(step)
    }
    // a tier list (4.24): row labels slam in, the items drop into their rows best first
    if (content === 'meme') {
      const rows = [...placed.values()]
        .filter((p) => p.el.type === 'group' && p.el.role === 'item')
        .sort((a, b) => a.box.y - b.box.y)
      const rowOf = (p: Placed) =>
        rows.findIndex((r) => {
          const cy = p.box.y + p.box.h / 2
          return cy >= r.box.y && cy <= r.box.y + r.box.h
        })
      const stickers = [...placed.values()]
        .filter((p) => p.el.type === 'image' && !p.el.deco && rowOf(p) >= 0)
        .sort((a, b) => rowOf(a) - rowOf(b) || a.box.x - b.box.x)
      const texts = [...placed.values()].filter(
        (p) => p.el.type === 'text' && rowOf(p) < 0 && !rows.some((r) => r.el.id === p.sectionId),
      )
      const top = texts.sort((a, b) => a.box.y - b.box.y)[0]
      const bottom = texts.at(-1)
      const timed: { p: Placed; r: Resolved | null; start: number }[] = []
      if (top) timed.push({ p: top, r: element(title ?? T, {}, 400), start: 0 })
      rows.forEach((r, i) =>
        timed.push({ p: r, r: element('block-slam', { rtl }, 600), start: 300 + 80 * i }),
      )
      stickers.forEach((p, k) =>
        timed.push({ p, r: element('tier-drop', {}, 700), start: 800 + 140 * k }),
      )
      if (bottom && bottom !== top)
        timed.push({
          p: bottom,
          r: element(title ?? T, {}, 400),
          start: Math.max(2200, 800 + 140 * stickers.length + 300),
        })
      auto.length = 0
      clicks.length = 0
      let last = 0
      for (const x of timed.filter((x) => x.r).sort((a, b) => a.start - b.start)) {
        const a: ElementAnimation = {
          effect: 'fade',
          duration: x.r!.duration,
          delay: 0,
          trigger: 'auto',
          order: 0,
        }
        auto.push({ id: x.p.el.id, a, r: x.r!, delay: x.start - last, duration: x.r!.duration })
        last = x.start
      }
      // the worst row's last item keeps wiggling: the joke
      const worst = stickers.at(-1)
      if (worst && slots.L) memeLoop = worst
    }
    // a route draws at constant speed; its nodes appear as its head passes them (4.7)
    const route =
      mode === 'presentation' || mode === 'video' || mode === 'intro'
        ? findRoute(placed, W, H)
        : null
    if (route) {
      const members = new Set(
        [
          route.route,
          route.mark,
          ...route.nodes.flatMap((x) => x.parts),
          ...[...route.labels.values()].flat(),
        ]
          .filter((x): x is Placed => !!x)
          .map((x) => x.el.id),
      )
      let at = 0
      const timed = auto.map((s) => ({ s, start: (at += s.delay) }))
      const kept = timed.filter((x) => !members.has(x.s.id))
      for (let i = clicks.length - 1; i >= 0; i--)
        if (members.has(clicks[i]!.id)) clicks.splice(i, 1)
      const titleAt = kept.find((x) => x.s.id === titleEl?.el.id)?.start ?? 0
      const begin = titleAt + 300
      const D = Math.round(Math.min(2600, Math.max(1200, (route.length / 600) * 1000)))
      const add = (
        p: Placed,
        r: Resolved | null,
        start: number,
        sync?: { id: string; offset: number },
      ): boolean => {
        if (!r) return false
        const a: ElementAnimation = {
          effect: 'fade',
          duration: r.duration,
          delay: 0,
          trigger: 'auto',
          order: 0,
        }
        kept.push({
          s: {
            id: p.el.id,
            a,
            r,
            delay: 0,
            duration: r.duration,
            ...(sync ? { sync: sync.id, offset: sync.offset } : {}),
          },
          start: Math.round(start),
        })
        return true
      }
      const drawn = add(route.route, element('route-draw', { from: start }, D), begin)
      const line = drawn ? { id: route.route.el.id, offset: 0 } : undefined
      // the nodes and the mark start when the eased head reaches them (`sync`), their labels
      // 100 after their node, however the page's budget squeezes the sequence (4.7)
      route.nodes.forEach((node, k) => {
        const when = begin + node.at * D
        const popped = node.parts.filter((part) =>
          add(
            part,
            part.el.type === 'image'
              ? element('iris', {}, 400)
              : element(usable('squash-pop') ? 'squash-pop' : card, {}, 400),
            when,
            line,
          ),
        )
        const lead = popped[0] && line ? { id: popped[0].el.id, offset: 100 } : undefined
        for (const label of route.labels.get(k) ?? [])
          add(label, element('rise', {}, 320), when + 100, lead)
      })
      if (route.mark) add(route.mark, element('draw-on', { from: 'bottom' }, 500), begin + D, line)
      kept.sort((a, b) => a.start - b.start)
      auto.length = 0
      kept.forEach((x, i) => auto.push({ ...x.s, delay: x.start - (i ? kept[i - 1]!.start : 0) }))
      if (content === 'content') content = 'timeline'
    }
    // ── v3's passes over the page (7.11)
    const lively = level === 'full' || level === 'intro'
    /** absolute starts of a step list, and the list rebuilt from starts */
    const startsOf = (steps: Step[]) => {
      let at = 0
      return steps.map((x) => (at += x.delay))
    }
    const restart = (steps: Step[], starts: number[]) => {
      const order = steps.map((x, i) => ({ x, at: starts[i]! })).sort((a, b) => a.at - b.at)
      steps.length = 0
      order.forEach((o, i) => {
        o.x.delay = Math.max(0, Math.round(o.at - (i ? order[i - 1]!.at : 0)))
        steps.push(o.x)
      })
    }
    if (lively && content !== 'meme') {
      // stats: a bar or ring in a figure's unit fills with the figure (4.5)
      for (const group of [auto, ...[clicks]]) {
        for (const fig of group.filter(
          (x) => FIGURES.has(x.r.effect) || x.r.intended === 'count-up',
        )) {
          const unit = notes.get(fig.id)?.unit
          if (unit === undefined) continue
          for (const bar of group) {
            const pb = placed.get(bar.id)
            if (!pb || bar === fig || notes.get(bar.id)?.unit !== unit) continue
            const thin = Math.min(pb.box.w, pb.box.h)
            const isBar =
              pb.el.type === 'shape' && thin <= 40 && Math.max(pb.box.w, pb.box.h) >= thin * 4
            if (!isBar) continue
            const r = element('progress-fill', {}, fig.duration)
            if (!r) continue
            bar.r = r
            bar.duration = fig.duration
            bar.a = { ...bar.a, delay: 0 }
            bar.sync = fig.id
            voicedAs.delete(bar.id)
          }
        }
      }
      // collections of four or more units ripple from the reading start (team: the centre)
      const unitSteps = new Map<number, Step[]>()
      for (const x of auto) {
        const note = notes.get(x.id)
        if (note && (note.block === 'card' || note.block === 'item' || note.block === 'stat'))
          unitSteps.set(note.unit, [...(unitSteps.get(note.unit) ?? []), x])
      }
      if (unitSteps.size >= 4 && !route) {
        const starts = startsOf(auto)
        const units = [...unitSteps.values()]
        const boxes = units.map((list) => {
          const bs = list.map((x) => placed.get(x.id)!.box)
          const x0 = Math.min(...bs.map((b) => b.x))
          const y0 = Math.min(...bs.map((b) => b.y))
          return {
            x: x0,
            y: y0,
            width: Math.max(...bs.map((b) => b.x + b.w)) - x0,
            height: Math.max(...bs.map((b) => b.y + b.h)) - y0,
          }
        })
        const offsets = gridRipple(boxes, {
          from: content === 'team' ? 'centre' : 'start',
          step: content === 'team' ? 100 : 120,
          rtl,
        })
        const first = Math.min(...units.map((list) => starts[auto.indexOf(list[0]!)]!))
        units.forEach((list, u) => {
          const lead = starts[auto.indexOf(list[0]!)]!
          const shift = first + offsets[u]! - lead
          for (const x of list) starts[auto.indexOf(x)]! += shift
        })
        restart(auto, starts)
      }
      // the closing CTA underlines itself once it has landed (4.15)
      const cta = auto.find((x) => placed.get(x.id)?.el.role === 'cta')
      if (cta && (content === 'closing' || mode === 'intro')) {
        const r = element('underline-draw', {}, 500)
        if (r) {
          const at = auto.indexOf(cta)
          auto.splice(at + 1, 0, {
            id: cta.id,
            a: { ...cta.a, delay: 0 },
            r,
            delay: Math.round(cta.duration * 0.8),
            duration: 500,
            extra: true,
          })
          const after = auto[at + 2]
          if (after) after.delay = Math.max(0, after.delay - Math.round(cta.duration * 0.8))
        }
      }
      // a celebration bursts confetti from its title (4.20)
      const titleStep = auto.find((x) => x.id === titleEl?.el.id)
      if (
        titleStep &&
        festive === 'confetti' &&
        (content === 'closing' || mode === 'intro' || index === 0)
      ) {
        const r = element('confetti', {}, 2400)
        if (r) {
          const at = auto.indexOf(titleStep)
          auto.splice(at + 1, 0, {
            id: titleStep.id,
            a: { ...titleStep.a, delay: 0 },
            r,
            delay: Math.round(titleStep.duration * 0.7),
            duration: 2400,
            extra: true,
          })
          const after = auto[at + 2]
          if (after) after.delay = Math.max(0, after.delay - Math.round(titleStep.duration * 0.7))
        }
      }
      // the emphasis (7.12): once a document, on its first page, after its target lands
      if (!emphasisUsed && index === 0) {
        const built = voice.emphasis.filter((x) => usable(x) && registered(specId(x), 'element'))
        const first = built.length ? fnv1a(`${t.id}:emphasis`) % built.length : 0
        const small = (x: Step) => {
          const q = placed.get(x.id)
          return (
            !!q && q.el.type !== 'text' && (q.el.role === 'icon' || area(q.box) <= pageArea * 0.02)
          )
        }
        for (const spec of [...built.slice(first), ...built.slice(0, first)]) {
          const quake = specId(spec) === 'quake'
          const target = quake
            ? auto.find((x) => !x.extra && x.id === titleEl?.el.id)
            : (auto.find((x) => !x.extra && placed.get(x.id)?.el.role === 'cta') ??
              auto.find((x) => !x.extra && small(x)))
          if (!target) continue
          const r = quake
            ? element({ effect: 'quake', params: { amount: 8 } }, {}, 1200)
            : element({ effect: 'ripple-ring', params: { rings: 2 } }, {}, 1400)
          if (!r) continue
          const at = auto.indexOf(target)
          const wait = Math.round(target.duration * 0.8)
          auto.splice(at + 1, 0, {
            id: target.id,
            a: { ...target.a, delay: 0 },
            r,
            delay: wait,
            duration: r.duration,
            extra: true,
          })
          const after = auto[at + 2]
          if (after) after.delay = Math.max(0, after.delay - wait)
          emphasisUsed = true
          break
        }
      }
      // the plain cap: at most 35 % rise or fade (7.11)
      const entrances = [...auto, ...clicks].filter((x) => !x.extra)
      const plain = () => entrances.filter((x) => PLAIN.has(x.r.effect))
      const rank = (x: Step) => {
        const v = voicedAs.get(x.id)
        if (!v) return -1
        const kind = v.p.el.type === 'text' ? 3 : v.pool === 'card' ? 2 : 1
        return kind * 1e7 + Math.min(9e6, area(v.p.box))
      }
      const excess = () => plain().length - Math.floor(entrances.length * 0.35)
      for (const x of plain().sort((a, b) => rank(b) - rank(a))) {
        if (excess() <= 0) break
        const v = voicedAs.get(x.id)
        if (!v) continue
        const spec = choose(v.pool, v.p, 1, (s) => !PLAIN.has(specId(s)))
        const r = spec && element(shapeSpec(spec, v.p), ctxOf(v.p), durationOf(spec, v.pool, v.ms))
        if (r && !PLAIN.has(r.effect)) {
          x.r = r
          x.duration = r.duration
        }
      }
      // neighbouring pages differ in their entrance set (7.11)
      const setOf = () =>
        ['title', 'text', 'label', 'card', 'picture', 'hero']
          .map((pool) => entrances.find((x) => voicedAs.get(x.id)?.pool === pool)?.r.effect ?? '')
          .join(' ')
      if (setOf() === previousSet && setOf().trim())
        for (const x of entrances) {
          const v = voicedAs.get(x.id)
          if (!v || (v.pool !== 'text' && v.pool !== 'card' && v.pool !== 'label')) continue
          const spec = choose(v.pool, v.p, 2, (s) => specId(s) !== x.r.intended)
          const r =
            spec && element(shapeSpec(spec, v.p), ctxOf(v.p), durationOf(spec, v.pool, v.ms))
          if (r) {
            x.r = r
            x.duration = r.duration
          }
        }
      previousSet = setOf()
    }

    // the first text after a signature hero waits for its first third (4.2)
    const heroStep = auto.find((s) => s.id === hero?.el.id)
    if (heroStep && hero?.el.type !== 'text') {
      const next = auto.indexOf(heroStep) + 1
      const after = auto[next]
      if (after && notes.get(after.id)?.large !== true)
        after.delay = Math.max(after.delay, Math.min(900, Math.round(heroStep.duration / 3)))
    }
    // ── the designs shown on screens (7.13): a poster's hero and type sequence, an
    // infographic built block by block, a collage's pieces one by one
    const sequenceIntro = (kind: 'poster' | 'infographic' | 'collage') => {
      const old = startsOf(auto)
      const at = new Map(auto.map((x, i) => [x, old[i]!]))
      const main = auto.filter((x) => !x.extra && x.sync === undefined && placed.has(x.id))
      const boxOf = (x: Step) => placed.get(x.id)!.box
      const elOf = (x: Step) => placed.get(x.id)!.el
      // reading order: rows top first (within 2 % of the page), then from the reading start
      const reading = (a: Box, b: Box) =>
        Math.abs(a.y - b.y) > H * 0.02 ? a.y - b.y : rtl ? b.x + b.w - (a.x + a.w) : a.x - b.x
      const next = new Map<Step, number>()
      const titleStep = main.find((x) => x.id === titleEl?.el.id)
      if (kind === 'poster') {
        const heroStep = main.find((x) => x.id === hero?.el.id && hero.el.type !== 'text')
        let t0 = 0
        if (heroStep) {
          next.set(heroStep, 0)
          t0 = Math.min(900, Math.round(heroStep.duration / 3))
        }
        if (titleStep) {
          next.set(titleStep, t0)
          t0 += 300
          // the title plays word by word (a segmented effect without its own split)
          const words =
            elOf(titleStep).type === 'text' ? wordsIn((elOf(titleStep) as TextElement).text) : 0
          if (SEGMENTED.has(titleStep.r.effect) && !titleStep.r.split && !rtl && words <= 14)
            titleStep.r = { ...titleStep.r, split: 'word' }
        }
        const cta = (x: Step) => (elOf(x).role === 'cta' ? 1 : 0)
        main
          .filter((x) => x !== titleStep && x !== heroStep && elOf(x).type === 'text')
          .sort((a, b) => cta(a) - cta(b) || reading(boxOf(a), boxOf(b)))
          .forEach((x, k) => next.set(x, t0 + k * 180))
      } else if (kind === 'infographic') {
        // blocks: v1's units, the title's first, then top to bottom
        const blocks = new Map<string, Step[]>()
        for (const x of main) {
          const unit = notes.get(x.id)?.unit
          const k = unit === undefined ? `el:${x.id}` : `unit:${unit}`
          blocks.set(k, [...(blocks.get(k) ?? []), x])
        }
        const boxes = new Map(
          [...blocks.values()].map((list) => {
            const bs = list.map(boxOf)
            const x0 = Math.min(...bs.map((b) => b.x))
            const y0 = Math.min(...bs.map((b) => b.y))
            const box: Box = {
              x: x0,
              y: y0,
              w: Math.max(...bs.map((b) => b.x + b.w)) - x0,
              h: Math.max(...bs.map((b) => b.y + b.h)) - y0,
            }
            return [list, box] as const
          }),
        )
        const titled = (list: Step[]) => (titleStep && list.includes(titleStep) ? 0 : 1)
        const ordered = [...blocks.values()].sort(
          (a, b) => titled(a) - titled(b) || reading(boxes.get(a)!, boxes.get(b)!),
        )
        let t0 = 0
        ordered.forEach((list, k) => {
          if (k) t0 += titled(ordered[k - 1]!) ? 150 : 300
          const base = Math.min(...list.map((x) => at.get(x)!))
          for (const x of list) next.set(x, t0 + at.get(x)! - base)
        })
      } else {
        const piece = (x: Step) =>
          elOf(x).type === 'image' || (elOf(x).type === 'group' && elOf(x).role === 'picture')
        const pieces = main.filter(piece).sort((a, b) => reading(boxOf(a), boxOf(b)))
        pieces.forEach((x, k) => next.set(x, k * 160))
        const rest = main.filter((x) => !piece(x))
        const base = Math.min(...rest.map((x) => at.get(x)!))
        const after = pieces.length ? (pieces.length - 1) * 160 + 200 : 0
        for (const x of rest) next.set(x, after + at.get(x)! - base)
      }
      // extras and synced steps move with the step they follow
      const shift = (id: string) => {
        const lead = main.find((x) => x.id === id && next.has(x))
        return lead ? next.get(lead)! - at.get(lead)! : 0
      }
      restart(
        auto,
        auto.map((x) =>
          next.has(x) ? next.get(x)! : at.get(x)! + shift(x.extra ? x.id : (x.sync ?? '')),
        ),
      )
    }
    if (
      mode === 'intro' &&
      !route &&
      (content === 'poster' || content === 'infographic' || content === 'collage')
    )
      sequenceIntro(content)
    // budgets (1.3)
    const timeline =
      content === 'timeline' || [...notes.values()].some((x) => x.block === 'timeline')
    const budget =
      mode === 'presentation' || mode === 'video'
        ? timeline
          ? 4000
          : strong && (heroStep?.duration ?? 0) >= 1800
            ? 3600
            : 3000
        : content === 'meme'
          ? 3000
          : mode === 'intro'
            ? (INTRO_BUDGETS[content] ?? 2500)
            : mode === 'logo'
              ? logoBudget(
                  auto.map((x) => x.r.intended ?? x.r.effect),
                  specId(S),
                )
              : mode === 'app'
                ? 600
                : Infinity
    // an app screen: blocks 40 ms apart (eight at most), everything within 600 ms (4.17)
    if (level === 'subtle') {
      let at = 0
      auto.forEach((s, i) => {
        s.delay = i === 0 ? 0 : i <= 8 && s.delay ? 40 : 0
        at += s.delay
        s.duration = Math.max(120, Math.min(s.duration, budget - at))
      })
    }
    const fitted = budget < Infinity ? fit(auto, budget) : auto
    // at most two generated masks at once (9.9): a third takes its pool's next entry
    // without a mask rather than becoming the engine's plain wipe (7.11)
    if (level !== 'subtle') {
      const ends: number[] = []
      let at = 0
      for (const x of fitted) {
        at += x.delay
        if (!MASKED.has(x.r.effect)) continue
        const now = ends.filter((end) => end > at)
        if (now.length < MASK_LIMIT) {
          ends.push(at + x.duration)
          continue
        }
        const v = voicedAs.get(x.id)
        const spec = v && choose(v.pool, v.p, 1, (sp) => !MASKED.has(specId(sp)))
        const r = spec && element(shapeSpec(spec, v.p), ctxOf(v.p), x.duration)
        if (r) x.r = r
      }
    }
    // a synced step starts at the latest when its lead ends (a route's head arrives)
    const sequenceEnd = (() => {
      const starts = new Map<string, number>()
      let at = 0
      let end = 0
      for (const s of fitted) {
        at += s.delay
        let start = at
        const lead = s.sync !== undefined ? fitted.find((x) => x.id === s.sync) : undefined
        if (lead && starts.has(lead.id))
          start =
            starts.get(lead.id)! +
            (lead.r.effect === 'route-draw' ? lead.duration : 0) +
            (s.offset ?? 0)
        if (!starts.has(s.id)) starts.set(s.id, start)
        end = Math.max(end, start + s.duration + (s.tail ?? 0))
      }
      return end
    })()

    let orderNo = 0
    // a synced step starts from its lead plus its own delay, but its delay is also a link of
    // the chain (timeline.ts, synced): synced steps go last, the others keep their starts
    const chained: Step[] = []
    const syncedLast: Step[] = []
    {
      let at = 0
      let prev = 0
      for (const s of fitted) {
        at += s.delay
        if (s.sync !== undefined) {
          syncedLast.push({ ...s, delay: s.offset ?? 0 })
          continue
        }
        chained.push({ ...s, delay: at - prev })
        prev = at
      }
    }
    for (const s of [...chained, ...syncedLast]) {
      const a: ElementAnimation = {
        effect: s.r.effect as AnimationEffect,
        duration: s.duration,
        delay: s.delay,
        trigger: 'auto',
        order: orderNo++,
        ...(s.a.byParagraph && !s.extra ? { byParagraph: true } : {}),
        ...(s.r.params ? { params: s.r.params } : {}),
        ...(s.r.split ? { split: s.r.split } : {}),
        ...(s.sync ? { sync: s.sync } : {}),
        ...(easingFor(s.r, easing)
          ? { easing: easingFor(s.r, easing) as ElementAnimation['easing'] }
          : {}),
      }
      out.set(s.id, [...(out.get(s.id) ?? []), a])
    }
    // clicks keep v1's groups
    const clickOrders = [...new Set(clicks.map((s) => s.a.order))].sort((a, b) => a - b)
    for (const s of clicks) {
      const a: ElementAnimation = {
        effect: s.r.effect as AnimationEffect,
        duration: s.duration,
        delay: s.a.delay,
        trigger: 'click',
        order: orderNo + clickOrders.indexOf(s.a.order),
        ...(s.a.byParagraph ? { byParagraph: true } : {}),
        ...(s.r.params ? { params: s.r.params } : {}),
        ...(s.r.split ? { split: s.r.split } : {}),
        ...(s.sync ? { sync: s.sync } : {}),
        ...(easingFor(s.r, easing)
          ? { easing: easingFor(s.r, easing) as ElementAnimation['easing'] }
          : {}),
      }
      out.set(s.id, [a])
    }
    orderNo += clickOrders.length

    // the deck's one accent: a stamp on the closing page's short label (8.1)
    if (slots.accent && !accentUsed && content === 'closing' && specId(slots.accent) === 'stamp') {
      const label = [...placed.values()]
        .filter(
          (p) =>
            p.el.type === 'text' &&
            ['label', 'eyebrow', 'brand'].includes(p.el.role ?? '') &&
            p.el.text.trim().length <= 12 &&
            out.has(p.el.id),
        )
        .sort((a, b) => a.box.y - b.box.y)[0]
      const r = label && element('stamp', {}, 400)
      if (label && r) {
        const own = out.get(label.el.id)![0]!
        out.set(label.el.id, [
          {
            ...own,
            effect: r.effect as AnimationEffect,
            duration: r.duration,
            ...(r.params ? { params: r.params } : {}),
          },
        ])
        accentUsed = true
      }
    }

    // ── loops (1.2, 7.5): by category, on the elements that carry them; three a page at
    // most, two on a design shown on screens (7.13)
    const loopCap = mode === 'intro' ? 2 : 3
    const loopPage =
      mode === 'video' ||
      (mode === 'presentation' &&
        (content === 'cover' || content === 'section' || content === 'closing')) ||
      (mode === 'web' && level === 'full') ||
      mode === 'intro'
    const loopAllowed =
      slots.L &&
      (mode === 'video' ||
        (mode === 'presentation' &&
          (content === 'cover' || content === 'section' || content === 'closing')) ||
        (mode === 'web' && level === 'full') ||
        mode === 'intro')
    if (loopAllowed) {
      const L = slots.L!
      const id = specId(L)
      const row = rowOf(id, 'element')
      const targets: Placed[] = memeLoop
        ? [memeLoop]
        : id === 'ken-burns' || id === 'deep-fry' || id === 'gate-weave'
          ? heroPicture && heroPicture.el.type === 'image'
            ? [heroPicture]
            : []
          : id === 'float'
            ? pictures
                .filter((p) => isCutout(p.el) && out.has(p.el.id))
                .slice(0, mode === 'intro' ? 1 : 3)
            : id === 'wiggle'
              ? animated.filter((p) => p.el.role === 'cta').slice(0, 1)
              : id === 'neon-hum' || id === 'glitter' || id === 'rainbow-cycle'
                ? titleEl
                  ? [titleEl]
                  : []
                : id === 'blink'
                  ? animated
                      .filter(
                        (p) =>
                          p.el.type === 'text' &&
                          ['label', 'eyebrow', 'caption', 'cta', 'stat'].includes(
                            p.el.role ?? '',
                          ) &&
                          p.el.text.trim().length <= 6,
                      )
                      .slice(0, 1)
                  : id === 'line-boil'
                    ? pictures.filter((p) => isSvg(p.el) && out.has(p.el.id)).slice(0, 1)
                    : id === 'marquee'
                      ? marqueeBand([...placed.values()], W)
                      : []
      if (!targets.length) report.notes.push(`${id}: no element carries the loop`)
      for (const p of targets.slice(0, loopCap)) {
        const r = element(L, {}, row?.ms)
        if (!r) continue
        const list = out.get(p.el.id) ?? []
        list.push({
          effect: r.effect as AnimationEffect,
          duration: r.duration,
          delay: 0,
          trigger: 'loop',
          order: orderNo++,
          ...(r.params ? { params: r.params } : {}),
        })
        out.set(p.el.id, list)
      }
    }

    // ── ambient loops (7.11): falling sprites, twinkling ornaments, a breeze in the plants
    if (loopPage && level !== 'subtle') {
      const loops = () => [...out.values()].flat().filter((x) => x.trigger === 'loop').length
      const addLoop = (p: Placed, spec: EffectSpec, ms?: number) => {
        if (loops() >= loopCap) return
        const r = element(spec, {}, ms ?? rowOf(specId(spec), 'element')?.ms)
        if (!r) return
        const list = out.get(p.el.id) ?? []
        list.push({
          effect: r.effect as AnimationEffect,
          duration: r.duration,
          delay: 0,
          trigger: 'loop',
          order: orderNo++,
          ...(r.params ? { params: r.params } : {}),
        })
        out.set(p.el.id, list)
      }
      const ambient = new Set(voice.ambient.map(specId))
      const pageBox = W * H
      if (festive && festive !== 'stars' && ambient.has('fall-loop')) {
        // the sprites fall across the ground picture or the largest backdrop
        const carrier = [...placed.values()]
          .filter(
            (p) =>
              !p.el.hidden &&
              p.el.type !== 'text' &&
              p.el.type !== 'group' &&
              area(p.box) >= pageBox * 0.6 &&
              !out.get(p.el.id)?.some((x) => x.trigger === 'loop'),
          )
          .sort((a, b) => area(b.box) - area(a.box))[0]
        if (carrier) addLoop(carrier, { effect: 'fall-loop', params: { kind: festive } })
      }
      if ((festive === 'stars' || looks.includes('dark-ground')) && ambient.has('twinkle'))
        for (const p of [...placed.values()]
          .filter(
            (p) =>
              !p.el.hidden &&
              p.el.type !== 'text' &&
              p.el.type !== 'group' &&
              !p.el.role &&
              p.section !== 'footer' &&
              area(p.box) <= pageBox * 0.02 &&
              Math.min(p.box.w, p.box.h) >= 6 &&
              Math.max(p.box.w, p.box.h) <= Math.min(p.box.w, p.box.h) * 2.5,
          )
          .slice(0, 3))
          addLoop(p, { effect: 'twinkle', params: { amount: 0.5 } })
      if (ambient.has('breeze') && opts.subject)
        for (const p of pictures.filter((q) => isCutout(q.el)).slice(0, 2)) {
          const subject = opts.subject((p.el as { src: string }).src.replace(/^asset:/, ''))
          const hanging = /flag|lantern|banner|bunting|chime/i.test(subject)
          if (hanging || /plant|flower|tree|leaf|leaves|botan|grass|bloom|branch/i.test(subject))
            addLoop(p, { effect: 'breeze', params: { pivot: hanging ? 'top' : 'bottom' } })
        }
    }

    // ── loops by subject and the showpiece (7.12)
    if (loopPage && level !== 'subtle') {
      const ambient = new Set(voice.ambient.map(specId))
      const looping = (p: Placed) => !!out.get(p.el.id)?.some((x) => x.trigger === 'loop')
      const loopCount = () => [...out.values()].flat().filter((x) => x.trigger === 'loop').length
      const loop = (p: Placed, spec: EffectSpec, ms?: number) => {
        if (loopCount() >= loopCap || looping(p)) return false
        const r = element(spec, {}, ms ?? rowOf(specId(spec), 'element')?.ms)
        if (!r) return false
        out.set(p.el.id, [
          ...(out.get(p.el.id) ?? []),
          {
            effect: r.effect as AnimationEffect,
            duration: r.duration,
            delay: 0,
            trigger: 'loop',
            order: orderNo++,
            ...(r.params ? { params: r.params } : {}),
          },
        ])
        return true
      }
      const shown = [...placed.values()].filter((p) => !p.el.hidden && p.section !== 'footer')
      const images = shown.filter((p) => p.el.type === 'image')
      const subjectOf = (p: Placed) =>
        `${p.el.name ?? ''} ${p.el.type === 'image' && opts.subject ? opts.subject(p.el.src.replace(/^asset:/, '')) : ''}`
      // fire first: a candle is both
      if (ambient.has('fire-flicker')) {
        const p = images.find((q) => !looping(q) && FIRE.test(subjectOf(q)))
        if (p) loop(p, 'fire-flicker')
      }
      if (ambient.has('lamp-flicker')) {
        const p = images.find((q) => !looping(q) && LAMP.test(subjectOf(q)))
        if (p) loop(p, 'lamp-flicker')
      }
      if (!showpieceUsed && index === 0) {
        const largest = (list: Placed[]) => list.sort((a, b) => area(b.box) - area(a.box))[0]
        const vw = W * 0.5625
        for (const id of SHOWPIECES) {
          const specs = voice.ambient.filter((x) => specId(x) === id)
          if (!specs.length || !usable(id) || !registered(id, 'element')) continue
          if (fnv1a(`${t.id}:${id}`) % (id === 'shader-bg' ? 5 : 3) !== 0) continue
          let carrier: Placed | undefined
          let spec: EffectSpec = pick(specs, key(id))
          let ms: number | undefined
          if (id === 'shader-bg') {
            carrier = largest(
              shown.filter(
                (p) =>
                  p.el.type === 'shape' &&
                  !p.el.fillImage &&
                  !looping(p) &&
                  !!shaderColors(p.el) &&
                  (mode === 'web'
                    ? p.box.w >= W * 0.95 &&
                      p.box.h >= vw * 0.5 &&
                      p.box.h <= vw * 1.5 &&
                      p.box.y < vw
                    : area(p.box) >= pageArea * 0.85),
              ),
            )
            if (carrier) {
              const own = typeof spec === 'string' ? {} : (spec.params ?? {})
              spec = {
                effect: 'shader-bg',
                params: {
                  ...own,
                  colors: shaderColors(carrier.el, t.palette),
                  intensity: 0.5,
                },
              }
            }
          } else if (id === 'infinite-zoom') {
            // infinite-zoom suits only a picture that contains itself, and no picture says
            // so: the slot pushes in on the ground picture with ken-burns instead (7.12)
            carrier = largest(
              images.filter(
                (p) => !looping(p) && (p.el.deco === 'ground' || area(p.box) >= pageArea * 0.6),
              ),
            )
            spec = 'ken-burns'
            ms = 12000
          } else if (id === 'turntable-3d') {
            carrier =
              images.find((p) => !looping(p) && isCutout(p.el)) ??
              (heroPicture &&
              heroPicture.el.type === 'image' &&
              !looping(heroPicture) &&
              area(heroPicture.box) < pageArea * 0.6
                ? heroPicture
                : undefined)
          } else {
            carrier = largest(
              shown.filter(
                (p) =>
                  (p.el.type === 'shape' || p.el.type === 'image') &&
                  !looping(p) &&
                  area(p.box) >= pageArea * 0.6,
              ),
            )
          }
          if (carrier && loop(carrier, spec, ms)) {
            showpieceUsed = true
            break
          }
        }
      }
    }

    // ── hover (6.2): websites; ids land with the website runtime
    // the cards of half the sites whose voice has it tilt instead (7.12)
    const webPieces = new Set(
      voice.web.map(specId).filter((x) => usable(x) && registered(x, 'element')),
    )
    const gated = (id: string, n: number) => fnv1a(`${t.id}:${id}`) % n === 0
    const tilt = webPieces.has('hover-tilt') && gated('hover-tilt', 2)
    if (mode === 'web') {
      for (const p of placed.values()) {
        const role = p.el.role ?? ''
        // only a large card moves on hover; others deepen their shadow (9.31)
        const large = p.el.type === 'group' && p.el.width >= 200 && p.el.height >= 200
        const hover =
          role === 'cta'
            ? 'hover-fill'
            : role === 'nav'
              ? 'hover-underline'
              : role === 'item'
                ? tilt && large
                  ? 'hover-tilt'
                  : 'hover-lift'
                : null
        if (!hover || p.section === 'footer') continue
        // a link with a nav state has its own hover device (9.30)
        if (p.el.type === 'text' && p.el.navState) continue
        const r = element(hover, {}, 160)
        if (!r) continue
        // the underline marks text runs: a nav group's links take it, not the group or its
        // brand (6.2; the catalogue allows it on text only)
        const links = (el: CanvasElement): CanvasElement[] =>
          el.type === 'text'
            ? [el]
            : el.type === 'group'
              ? el.children.flatMap((c) =>
                  ['brand', 'logo', 'nav'].includes(c.role ?? '') ? [] : links(c),
                )
              : []
        const targets = (hover === 'hover-underline' ? links(p.el) : [p.el]).filter(
          (x) => !(x.type === 'text' && x.navState),
        )
        for (const target of targets) {
          const list = out.get(target.id) ?? []
          list.push({
            effect: r.effect as AnimationEffect,
            duration: r.duration,
            delay: 0,
            trigger: 'hover',
            order: orderNo++,
            ...(hover === 'hover-lift' && !large ? { params: { distance: 0 } } : {}),
          })
          out.set(target.id, list)
        }
      }
    }

    // ── the website's scroll and hover pieces (7.12)
    const piece = (
      p: Placed,
      spec: EffectSpec,
      trigger: ElementAnimation['trigger'],
      ms: number,
    ): boolean => {
      const r = element(spec, {}, ms)
      if (!r) return false
      out.set(p.el.id, [
        ...(out.get(p.el.id) ?? []),
        {
          effect: r.effect as AnimationEffect,
          duration: r.duration,
          delay: 0,
          trigger,
          order: orderNo++,
          ...(r.params ? { params: r.params } : {}),
        },
      ])
      return true
    }
    const pinned = new Set<string>()
    if (mode === 'web' && level === 'full') {
      const first = (p: Placed) => ['hero', ''].includes(p.section) && p.box.y < W * 0.5625
      const titleFirst = titleEl && first(titleEl) ? titleEl : undefined
      // the hero's largest decoration fades as it leaves; never content (9.34)
      if (webPieces.has('scroll-fade') && gated('scroll-fade', 2)) {
        const deco = [...placed.values()]
          .filter(
            (p) =>
              !p.el.hidden &&
              first(p) &&
              // a kind: not the band's own ground, not a panel under content
              !!p.el.deco &&
              p.el.deco !== 'ground' &&
              p.el.deco !== 'card',
          )
          .sort((a, b) => area(b.box) - area(a.box))[0]
        if (deco)
          piece(
            deco,
            { effect: 'scroll-fade', params: { opacity: 0.2, over: 0.6 } },
            'scroll',
            1000,
          )
      }
      // figures read with the scroll instead of counting up (their reveal a fade)
      if (webPieces.has('scroll-value') && gated('scroll-value', 3))
        for (const [id, list] of out) {
          const counted = list.find((x) => x.trigger !== 'scroll' && FIGURES.has(x.effect))
          const p = placed.get(id)
          if (!counted || !p) continue
          counted.effect = 'fade'
          delete counted.params
          delete counted.split
          piece(p, { effect: 'scroll-value', params: { over: 'section' } }, 'scroll', 1000)
        }
      // three or more cards of a band in one column stick in turn
      if (webPieces.has('sticky-stack')) {
        const bands = new Map<string, Placed[]>()
        for (const p of placed.values())
          if (
            !p.el.hidden &&
            p.section !== 'footer' &&
            p.parent === p.sectionId &&
            p.el.id !== p.sectionId &&
            (p.el.role === 'item' || voicedAs.get(p.el.id)?.pool === 'card') &&
            p.box.w >= W * 0.5
          )
            bands.set(p.sectionId, [...(bands.get(p.sectionId) ?? []), p])
        for (const list of bands.values()) {
          if (list.length < 3) continue
          list.sort((a, b) => a.box.y - b.box.y)
          const column = list.every((b, i) => {
            const a = list[i - 1]
            if (!a) return true
            const across =
              Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x)
            return b.box.y >= a.box.y + a.box.h - 1 && across >= Math.min(a.box.w, b.box.w) * 0.5
          })
          if (column) for (const p of list) piece(p, 'sticky-stack', 'scroll', 1000)
        }
      }
      // a track wider than the page scrolls sideways
      if (webPieces.has('h-scroll')) {
        const track = [...placed.values()].find(
          (p) =>
            !p.el.hidden &&
            p.section !== 'footer' &&
            (p.el.type === 'group' || p.el.type === 'text') &&
            p.el.role !== 'section' &&
            p.box.w > W * 1.2,
        )
        if (track) piece(track, 'h-scroll', 'scroll', 1000)
      }
      // a band with pictures on one box pins and fades through them
      if (webPieces.has('pin-scrub'))
        for (const sec of placed.values()) {
          if (sec.el.type !== 'group' || sec.el.role !== 'section' || sec.section === 'footer')
            continue
          const pics = [...placed.values()].filter(
            (p) => p.sectionId === sec.el.id && p.el.type === 'image' && !p.el.hidden,
          )
          const stack = pics.filter(
            (p) =>
              afterPictures.has(p.el.id) ||
              pics.some((q) => q !== p && afterPictures.has(q.el.id) && sameBox(p.box, q.box)),
          )
          if (stack.length < 2) continue
          // a pair a family uncovers as a compare stays a compare
          if (
            stack.length === 2 &&
            stack.some((p) => out.get(p.el.id)?.some((x) => x.effect === 'slider-reveal'))
          )
            continue
          const n = stack.length - 1
          if (!piece(sec, { effect: 'pin-scrub', params: { length: n } }, 'scroll', 1000)) continue
          pinned.add(sec.el.id)
          stack.slice(1).forEach((p, k) => {
            // the scrub is its entrance
            out.set(
              p.el.id,
              (out.get(p.el.id) ?? []).filter((x) => x.trigger === 'hover'),
            )
            piece(
              p,
              { effect: 'scroll-scrub', params: { of: 'fade', from: k / n, to: (k + 1) / n } },
              'scroll',
              1000,
            )
          })
        }
      // a ticker in families whose loop is not the marquee
      if (webPieces.has('marquee') && specId(slots.L ?? '') !== 'marquee') {
        const band = marqueeBand([...placed.values()], W)[0]
        if (band && !out.get(band.el.id)?.some((x) => x.trigger === 'loop'))
          piece(band, 'marquee', 'loop', 10000)
      }
      // the first band's title swells under the pointer
      if (webPieces.has('axis-lens') && gated('axis-lens', 2) && titleFirst) {
        const axes = textAxes(titleFirst.el)
        if (axes && !awkward(titleFirst.el.type === 'text' ? titleFirst.el.text : ''))
          piece(titleFirst, { effect: 'axis-lens', params: { axes: axes.lens } }, 'hover', 160)
      }
    }
    // ── apps (7.12): presses, and how a later screen arrives
    const appArrival = (): EffectSpec => {
      const vh = Math.min(H, W * 2.17)
      const opens = [...placed.values()].some(
        (p) =>
          p.el.type === 'image' &&
          !p.el.hidden &&
          area(p.box) >= W * vh * 0.25 &&
          p.box.y <= vh * 0.1,
      )
      if (opens) return { effect: 'container-transform', ms: 360 }
      // a tab switch: the same navigation bar with another tab lit (the bar as it is drawn
      // differs); the same bar as drawn is a step deeper, along the shared axis
      const drawn = (el: CanvasElement) =>
        JSON.stringify(el, (k, v) =>
          ['id', 'name', 'animation', 'animations', 'link'].includes(k) ? undefined : v,
        )
      const navs = (list: Iterable<Placed>) =>
        [...list].filter((p) => p.el.role === 'nav' && !p.el.hidden)
      const before = navs(place(t.pages[index - 1]!).values())
      if (
        navs(placed.values()).some((b) =>
          before.some((a) => sameBox(a.box, b.box) && drawn(a.el) !== drawn(b.el)),
        )
      )
        return { effect: 'fade-through', ms: 300 }
      return { effect: 'shared-axis', ms: 300 }
    }
    // buttons, cards, rows, tabs and whatever links somewhere press, in every family (7.13)
    if (mode === 'app' && level === 'subtle') {
      for (const p of placed.values()) {
        const role = p.el.role ?? ''
        if (p.el.hidden) continue
        if (
          role === 'cta' ||
          role === 'item' ||
          (role === 'nav' && area(p.box) <= W * H * 0.05) ||
          (p.el.link && 'page' in p.el.link)
        )
          piece(p, 'tap-press', 'hover', 120)
      }
    }

    // ── depth and the camera (5), parallax (6.3, 7.6)
    const depth = new Map<string, number>()
    let pageCamera: PageCamera | null | undefined
    const bigEnough = (p: Placed) => area(p.box) >= pageArea * 0.25
    if (parallax && mode === 'web' && level === 'full') {
      const viewport = W * W * 0.5625
      const bands = new Map<string, Placed[]>()
      for (const p of placed.values())
        if (
          p.el.type === 'image' &&
          !p.el.hidden &&
          p.section !== 'footer' &&
          p.section !== 'nav' &&
          // a pinned band's pictures and the scroll pieces move by the scroll already (7.12)
          !pinned.has(p.sectionId) &&
          !out.get(p.el.id)?.some((x) => x.trigger === 'scroll') &&
          area(p.box) >= viewport * 0.15
        )
          bands.set(p.sectionId, [...(bands.get(p.sectionId) ?? []), p])
      // a parallax is clearly visible or not there (6.3): pictures too shallow, too short
      // for their band or without room in it stay still
      const cut = new Map(
        [...placed.values()].filter((p) => isCutout(p.el)).map((p) => [p.el.id, 0.4]),
      )
      const visible = new Set(
        parallaxRates(page, size, { depths: cut, probe: new Set(placed.keys()) })
          .filter((x) => x.rate >= PARALLAX_MIN_RATE)
          .map((x) => x.el.id),
      )
      for (const list of bands.values())
        for (const p of list
          .filter((p) => visible.has(p.el.id))
          .sort((a, b) => area(b.box) - area(a.box))
          .slice(0, 2)) {
          const r = element('scroll-parallax')
          depthMove('scroll-parallax', r?.effect)
          if (!r) continue
          const own = out.get(p.el.id) ?? []
          own.push({
            effect: r.effect as AnimationEffect,
            duration: 1000,
            delay: 0,
            trigger: 'scroll',
            order: orderNo++,
          })
          out.set(p.el.id, own)
          if (isCutout(p.el)) depth.set(p.el.id, 0.4)
        }
    } else if (scenes.has(index)) {
      // a layered scene: its layers part under the depth-parallax camera (7.14)
      const r = noted(resolveEffect('depth-parallax', 'camera', registered), 'depth-parallax')
      depthMove('depth-parallax', r?.effect)
      if (r) {
        pageCamera = { move: r.effect as PageCamera['move'] }
        for (const [id, d] of scenes.get(index)!) depth.set(id, d)
      }
    } else if (mode === 'presentation' || mode === 'video' || mode === 'intro') {
      const eligible =
        mode !== 'presentation' || ['cover', 'section', 'picture', 'closing'].includes(content)
      const layered = [...placed.values()].some(
        (p) => p.el.type === 'image' && (bigEnough(p) || p.el.deco === 'ground' || isCutout(p.el)),
      )
      // the parallax set's pictures, and any ground picture as a page's hero (4.2)
      // a picture page pushes in on its picture (7.11)
      const picturePage = content === 'picture' && !!bigPicture && !isCutout(bigPicture.el)
      if (eligible && ((parallax && layered) || groundHero || picturePage)) {
        const move = picturePage ? 'push-in' : (camera ?? (groundHero ? 'push-in' : 'drift'))
        const r = noted(resolveEffect(move, 'camera', registered), move)
        depthMove(move, r?.effect)
        if (r) pageCamera = { move: r.effect as PageCamera['move'] }
        for (const p of placed.values()) if (isCutout(p.el) && !p.el.deco) depth.set(p.el.id, 0.4)
      }
    }
    if (pageCamera === undefined && page.camera && existing.by !== 'none') pageCamera = null

    // ── the transition (7.5, 4.18, 5.3)
    let transition: PagePlan['transition']
    const src = pictures[0]?.el.type === 'image' ? pictures[0].el.src : undefined
    previousSrc.push(src)
    const keepOwn = existing.keepTransition[index]
    if (!keepOwn) {
      let spec: EffectSpec | null = null
      if (mode === 'presentation' || mode === 'video') {
        // the curtains open on a theatrical cover, the first page included (7.10)
        if (looks.includes('theatrical') && (content === 'cover' || content === 'closing'))
          spec = 'curtains'
        else if (index === 0) spec = { effect: 'fade', ms: 900 }
        else if (src && src === previousSrc[index - 1]) spec = { effect: 'morph', ms: 900 }
        else if (slots.cuts && mode === 'video' && index % 3 === 2) spec = null
        else if (content === 'section' || content === 'closing') spec = choose('section') ?? X2 ?? X
        // the deck walks its rotation, a step a page (7.11)
        else spec = choose('transitions') ?? X
        if (spec && specId(spec) === 'push' && parallax && cutouts) spec = 'parallax-push'
        // neighbours never repeat a transition (7.11)
        const before = plan.pages[index - 1]?.transition
        if (index > 1 && spec && before && specId(spec) === before.effect)
          spec =
            (content === 'section' || content === 'closing'
              ? choose('section', undefined, 1, (x) => specId(x) !== before.effect)
              : null) ??
            choose('transitions', undefined, 1, (x) => specId(x) !== before.effect) ??
            spec
        if (spec && specId(spec) === 'cut') spec = null
      } else if (mode === 'app' && level === 'subtle')
        spec = index === 0 ? { effect: 'fade', ms: 300 } : appArrival()
      else if (mode === 'web' && level === 'full' && slots['web-transition'] && index > 0)
        spec = slots.X
      const r = spec ? transitionOf(spec) : null
      if (spec && specId(spec) === 'parallax-push') depthMove('parallax-push', r?.effect)
      transition = r
        ? {
            effect: r.effect as TransitionEffect,
            duration: Math.min(3000, Math.max(100, r.duration)),
          }
        : page.transition
          ? null
          : undefined
    }

    plan.pages.push({
      index,
      content,
      ...(hero ? { hero: hero.el.id } : {}),
      signature,
      elements: out,
      cleared: [],
      ...(transition !== undefined ? { transition } : {}),
      ...(pageCamera !== undefined ? { camera: pageCamera } : {}),
      depth,
      fingerprint: [
        transition === undefined ? (page.transition?.effect ?? '') : (transition?.effect ?? 'cut'),
        heroEffect,
        content,
        side,
      ],
      advanceAfter: sequenceEnd,
    })
    // elements an earlier auto-animate run animated that stay still now
    walkEls(page.elements, (el) => {
      if (effectsOfEl(el).length && !out.has(el.id)) plan.pages.at(-1)!.cleared.push(el.id)
    })
  }

  // ── links between an app's screens wherever a user would tap (7.13)
  if (mode === 'app' && level === 'subtle') appLinks(t, plan)

  // ── variety (7.7): adjacent pages differ in at least two of the four
  for (let i = 1; i < plan.pages.length; i++) {
    const a = plan.pages[i - 1]!.fingerprint
    const b = plan.pages[i]!.fingerprint
    const diff = a.filter((x, k) => x !== b[k]).length
    if (diff >= 2 || mode !== 'presentation') continue
    const pg = plan.pages[i]!
    if (pg.transition && X2 && !existing.keepTransition[i]) {
      const swap = specId(X2) === pg.transition.effect ? X : X2
      const r = resolveEffect(swap, 'transition', registered)
      if (r && r.effect !== pg.transition.effect) {
        // the report and the palette count what is written: the swapped-out one no more
        const was = swap === X ? X2 : X
        uncount(report.intended, specId(was))
        uncount(report.written, pg.transition.effect)
        noted(r, specId(swap))
        pg.transition = {
          effect: r.effect as TransitionEffect,
          duration: Math.min(3000, Math.max(100, r.duration)),
        }
        pg.fingerprint[0] = r.effect
      }
    }
  }

  // the palette the document draws from: the slots its pages use (7.5)
  // v3 (7.11): the personality effects the pages use, most used first (at most eight)
  const structural = new Set([...PLAIN, 'count-up', 'draw-on', 'route-draw', 'chart-grow'])
  motion.palette = Object.entries(report.intended)
    .filter(([id]) => !structural.has(id))
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .slice(0, 8)
    .map(([id]) => id)

  // ── times (4.18): video, mobile video and stories
  for (const pg of plan.pages) {
    const end = pg.advanceAfter ?? 0
    delete pg.advanceAfter
    if (mode !== 'video' || level !== 'full') continue
    pg.advanceAfter =
      Math.round((end + Math.min(8000, Math.max(2500, pageWords[pg.index]!))) / 100) * 100
  }
  if (mode === 'video' && level === 'full') {
    // time labels win when every page has one and they follow each other
    const labelled =
      timeLabels.every((l) => l) &&
      timeLabels.every((l, i) => i === 0 || l![0] === timeLabels[i - 1]![1])
    if (timeLabels.some((l) => l) && !labelled) report.notes.push('time labels disagree: ignored')
    for (const pg of plan.pages) {
      const own = t.pages[pg.index]!.advanceAfter
      if (labelled) {
        const [a, b] = timeLabels[pg.index]!
        const incoming =
          pg.transition?.duration ??
          (pg.transition === undefined ? (t.pages[pg.index]!.transition?.duration ?? 0) : 0)
        pg.advanceAfter = Math.max(500, Math.round((b - a) * 1000 - incoming))
      } else if (existing.keepTime[pg.index] && own !== undefined) delete pg.advanceAfter
      if (t.category === 'social-story' && pg.advanceAfter)
        pg.advanceAfter = Math.min(15000, pg.advanceAfter)
    }
    // rhythm: neighbours differ by 300 ms at least (unless labelled)
    if (!labelled) {
      const times = spaced(
        plan.pages.map((pg) => pg.advanceAfter),
        plan.pages.map((pg) => pageWords[pg.index]!),
      )
      plan.pages.forEach((pg, i) => {
        if (times[i]) pg.advanceAfter = times[i]
      })
    }
    // the sequence ends within 45 % of the page's time
    for (const pg of plan.pages) {
      const time = pg.advanceAfter ?? t.pages[pg.index]!.advanceAfter
      if (!time) continue
      const autoSteps = [...pg.elements.entries()]
        .map(([id, list]) => ({ id, a: list[0]! }))
        .filter((s) => s.a.trigger === 'auto')
        .sort((x, y) => x.a.order - y.a.order)
      const steps = autoSteps.map((s) => ({ delay: s.a.delay, duration: s.a.duration }))
      const limit = Math.round(time * 0.45)
      if (endOf(steps) > limit) {
        const fitted = fit(steps, limit)
        autoSteps.forEach((s, k) => {
          s.a.delay = fitted[k]!.delay
          s.a.duration = Math.max(100, fitted[k]!.duration)
        })
      }
    }
    // the last page holds a second longer
    const last = plan.pages.at(-1)
    if (last?.advanceAfter) last.advanceAfter = Math.min(60000, last.advanceAfter + 1000)
    // a story's page is 15 s at most, whatever lengthened it (4.19)
    if (t.category === 'social-story')
      for (const pg of plan.pages)
        if (pg.advanceAfter) pg.advanceAfter = Math.min(15000, pg.advanceAfter)
  }
  return plan
}
