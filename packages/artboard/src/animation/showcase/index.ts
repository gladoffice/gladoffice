// SPDX-License-Identifier: Apache-2.0
// The motion showcase (docs/spec/motion.md, 9.15): documents that show every registered
// effect, camera move and transition, labelled, built from the registry when they are
// asked for, so a new effect is in them as soon as it is registered. Slides carry every
// element effect but hover and scroll, a slide per camera move and per transition; the
// website carries hover, scroll and the marquee; the app its screen transitions and the
// press; the video, vertical video and design show effects as their categories use them.
import type {
  AnimationEffect,
  ArtboardDocument,
  CanvasElement,
  ElementAnimation,
  Page,
  PageCamera,
  TransitionEffect,
} from '../../types'
import { EFFECTS } from '../effects/index'
import { TRANSITIONS } from '../effects/transitions'
import { fnv1a } from '../random'
import { SHADER_PRESETS } from '../shader-presets'
import type { MotionKind } from '../registry'
import { bundledNames, type ShowcaseNames } from './names'
import {
  INK,
  MUTED,
  buildSample,
  centred,
  colourAt,
  picture,
  sampleOf,
  shape,
  showcaseParams,
  text,
  groupOf,
  type Box,
} from './samples'

export { namesFrom, NO_NAMES, type ShowcaseNames } from './names'

/** the showcase documents, in the order they open */
export const SHOWCASE_KEYS = [
  'slides',
  'website',
  'app',
  'video',
  'vertical-video',
  'design',
] as const
export type ShowcaseKey = (typeof SHOWCASE_KEYS)[number]

export interface ShowcaseDoc {
  key: ShowcaseKey
  doc: ArtboardDocument
}

/** the ids the showcase must show: what the registry has */
export interface ShowcaseIds {
  /** element effects */
  effects: string[]
  /** page camera moves */
  camera: string[]
  /** page transitions, with `random` and `morph`, which the show plays on its own */
  transitions: string[]
}

/** every registered element effect, camera move and transition */
export function registryIds(): ShowcaseIds {
  const effects: string[] = []
  const camera: string[] = []
  for (const e of Object.values(EFFECTS)) {
    // a camera-kind id the transitions play (parallax-push) is a transition
    if (e.kind === 'camera') {
      if (!(e.id in TRANSITIONS)) camera.push(e.id)
    } else if (e.kind !== 'transition') effects.push(e.id)
  }
  return { effects, camera, transitions: [...Object.keys(TRANSITIONS), 'random', 'morph'] }
}

/** the effects, camera moves and transitions a document shows */
export function idsIn(doc: ArtboardDocument): ShowcaseIds {
  const effects = new Set<string>()
  const camera = new Set<string>()
  const transitions = new Set<string>()
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      for (const a of [el.animation, ...(el.animations ?? [])]) if (a) effects.add(a.effect)
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const p of doc.pages) {
    visit(p.elements)
    if (p.camera) camera.add(p.camera.move)
    if (p.transition) transitions.add(p.transition.effect)
  }
  return { effects: [...effects], camera: [...camera], transitions: [...transitions] }
}

/** the showcase documents (the catalogue's names when this build has one, else ids) */
export function motionShowcase(names: ShowcaseNames = bundledNames()): ShowcaseDoc[] {
  return [
    { key: 'slides', doc: slidesDoc(names) },
    { key: 'website', doc: websiteDoc(names) },
    { key: 'app', doc: appDoc(names) },
    { key: 'video', doc: videoDoc(1920, 1080, 'Video') },
    { key: 'vertical-video', doc: videoDoc(1080, 1920, 'Vertical video') },
    { key: 'design', doc: designDoc() },
  ]
}

/**
 * A showcase document as a `.glad` file: its name, its text and an id that changes with
 * the text, so a build with new effects opens a new tab instead of showing the old one.
 */
export function showcaseFile(doc: ArtboardDocument): { id: string; name: string; text: string } {
  const text = JSON.stringify({ ...doc, schema: 3 })
  return { id: `${doc.id}-${fnv1a(text).toString(36)}`, name: `${doc.name}.glad`, text }
}

// ── shared pieces

/** when the documents were made: fixed, so the same registry gives the same files */
const MADE = Date.UTC(2026, 9, 22)
/** ms between one cell's effect ending and the next one's start */
const GAP = 350
/** the first effect waits for the slide's transition */
const LEAD = 600

const has = (id: string) => id in EFFECTS
const hasTransition = (id: string) => id in TRANSITIONS || id === 'morph' || id === 'random'
/** the first of `ids` that is registered */
const pick = (...ids: string[]) => ids.find(has) ?? 'fade'
const pickTransition = (...ids: string[]): TransitionEffect =>
  (ids.find(hasTransition) ?? 'fade') as TransitionEffect

function document(
  key: ShowcaseKey,
  name: string,
  width: number,
  height: number,
  kind: ArtboardDocument['kind'],
  pages: Page[],
): ArtboardDocument {
  return {
    schema: 3,
    id: `motion-showcase-${key}`,
    name: `Motion showcase · ${name}`,
    width,
    height,
    pages,
    kind,
    motion: { seed: 'motion-showcase' },
    createdAt: MADE,
    updatedAt: MADE,
  }
}

const page = (id: string, background: Page['background'], elements: CanvasElement[]): Page => ({
  id,
  background,
  elements,
})

/** an effect's label: its id, and its name when the catalogue has one */
function label(names: ShowcaseNames, id: string): { id: string; name?: string } {
  const name = names.label(id)
  return name && name !== id ? { id, name } : { id }
}

/**
 * Effects played one after another: each starts `GAP` ms after the one before has ended
 * (delays count from the previous step's start). Loops run on their own trigger.
 */
class Sequence {
  private order = 0
  private previous = -1
  private lead: number
  constructor(lead = LEAD) {
    this.lead = lead
  }

  /** the effect `id` on `el`, as its trigger plays it */
  play(el: CanvasElement, id: string, extra: Partial<ElementAnimation> = {}): CanvasElement {
    const effect = EFFECTS[id]
    const duration = extra.duration ?? effect?.duration ?? 600
    const trigger = extra.trigger ?? triggerOf(effect?.kind)
    let delay = 0
    if (trigger === 'auto') {
      delay = this.previous < 0 ? this.lead : this.previous + GAP
      this.previous = Math.max(duration, 1)
    }
    const params = showcaseParams(id, effect?.params)
    const a: ElementAnimation = {
      effect: id as AnimationEffect,
      duration,
      delay,
      trigger,
      order: this.order++,
      ...(params ? { params } : {}),
      ...extra,
    }
    if (el.animation) el.animations = [...(el.animations ?? []), a]
    else el.animation = a
    return el
  }

  /** a new run on the same page (a website section): its first effect waits `lead` ms; orders go on */
  restart(lead = 0): void {
    this.previous = -1
    this.lead = lead
  }
}

const triggerOf = (kind: MotionKind | undefined): ElementAnimation['trigger'] =>
  kind === 'loop' ? 'loop' : kind === 'hover' ? 'hover' : kind === 'scroll' ? 'scroll' : 'auto'

/** an element effect's group: the catalogue's, else its registry kind */
const KIND_GROUPS: Readonly<Record<string, string>> = {
  entrance: 'Entrance',
  emphasis: 'Emphasis',
  exit: 'Exit',
  loop: 'Loops',
  path: 'Motion path',
  media: 'Media',
}
const KIND_ORDER = [
  'entrance',
  'entrance-text',
  'entrance-picture',
  'entrance-data',
  'entrance-group',
  'emphasis',
  'exit',
  'loop',
  'path',
  'media',
]

/** without a catalogue: the registry kind, entrances split by what they are shown on */
function fallbackGroup(id: string, kind: MotionKind): { id: string; label: string } {
  if (kind !== 'entrance') return { id: kind, label: KIND_GROUPS[kind] ?? kind }
  const sample = sampleOf(id)
  if (['text', 'number', 'board', 'comments', 'bubble'].includes(sample))
    return { id: 'entrance-text', label: 'Entrance: text and numbers' }
  if (sample === 'picture' || sample === 'glass')
    return { id: 'entrance-picture', label: 'Entrance: pictures and materials' }
  if (['chart', 'race', 'bar', 'gauge'].includes(sample))
    return { id: 'entrance-data', label: 'Entrance: data' }
  if (sample === 'group') return { id: 'entrance-group', label: 'Entrance: groups' }
  return { id: 'entrance', label: 'Entrance' }
}

/** the slides' element effects in groups, in the catalogue's order (else by kind) */
function groups(
  names: ShowcaseNames,
  ids: string[],
): { id: string; label: string; ids: string[] }[] {
  const out = new Map<string, { id: string; label: string; ids: string[] }>()
  for (const id of ids) {
    const kind = EFFECTS[id]!.kind
    const g = names.group(id) ?? fallbackGroup(id, kind)
    const entry = out.get(g.id) ?? { ...g, ids: [] }
    entry.ids.push(id)
    out.set(g.id, entry)
  }
  const order = [...names.order, ...KIND_ORDER]
  const rank = (g: string) => (order.includes(g) ? order.indexOf(g) : order.length)
  return [...out.values()].sort((a, b) => rank(a.id) - rank(b.id))
}

/** effects the website shows rather than the slides: hover, scroll and the marquee band */
const WEB_ONLY = new Set(['marquee'])

/** the effects the slides show: everything but the website's */
const onSlides = (id: string) => {
  const kind = EFFECTS[id]!.kind
  return kind !== 'hover' && kind !== 'scroll' && !WEB_ONLY.has(id)
}

/** a cell of a slide: an effect, with a caption and parameters of its own (a shader's preset) */
interface Cell {
  id: string
  caption?: string
  params?: ElementAnimation['params']
}

// ── slides

const SLIDE_W = 1920
const SLIDE_H = 1080
const COLS = 4
const ROWS = 3
const PER_SLIDE = COLS * ROWS

function slidesDoc(names: ShowcaseNames): ArtboardDocument {
  const ids = registryIds()
  const sets = groups(names, ids.effects.filter(onSlides))
  // each group in slides of at most twelve cells
  const effectSlides: { title: string; cells: Cell[]; group: string }[] = []
  for (const g of sets) {
    const parts = Math.ceil(g.ids.length / PER_SLIDE)
    for (let i = 0; i < parts; i++)
      effectSlides.push({
        group: g.label,
        title: parts > 1 ? `${g.label} (${i + 1}/${parts})` : g.label,
        cells: g.ids.slice(i * PER_SLIDE, (i + 1) * PER_SLIDE).map((id) => ({ id })),
      })
  }
  // every shader background preset, one cell each
  const shader = has('shader-bg')
  if (shader)
    effectSlides.push({
      group: 'Shader backgrounds',
      title: `Shader backgrounds: ${SHADER_PRESETS.length} presets`,
      cells: SHADER_PRESETS.map((preset) => ({
        id: 'shader-bg',
        caption: `shader-bg · ${preset}`,
        params: { preset },
      })),
    })
  // slide numbers: title, contents, effects, camera, transitions
  const firstEffect = 3
  const firstCamera = firstEffect + effectSlides.length
  const firstTransition = firstCamera + ids.camera.length
  const contents: string[] = []
  let at = firstEffect
  for (const g of sets) {
    const n = effectSlides.filter((s) => s.group === g.label).length
    contents.push(`${g.label}: ${range(at, at + n - 1)} · ${g.ids.length}`)
    at += n
  }
  if (shader)
    contents.push(`Shader backgrounds: ${range(at, at)} · ${SHADER_PRESETS.length} presets`)
  if (ids.camera.length)
    contents.push(`Camera: ${range(firstCamera, firstTransition - 1)} · ${ids.camera.length}`)
  contents.push(
    `Transitions: ${range(firstTransition, firstTransition + ids.transitions.length - 1)} · ${ids.transitions.length}`,
  )
  const hoverScroll = ids.effects.length - ids.effects.filter(onSlides).length
  if (hoverScroll)
    contents.push(`Hover, scroll and marquee: ${hoverScroll}, in the website showcase`)
  if (ids.transitions.some((id) => APP_TRANSITIONS.includes(id)))
    contents.push('App transitions and press: also in the app showcase')

  const pages: Page[] = [
    titleSlide(ids, hoverScroll),
    contentsSlide(contents),
    ...effectSlides.map((s, i) => effectSlide(names, s.title, s.cells, i)),
    ...ids.camera.map((id, i) => cameraSlide(names, id, i)),
    ...ids.transitions.map((id, i) => transitionSlide(names, id, i, ids.transitions.length)),
  ]
  return document('slides', 'Slides', SLIDE_W, SLIDE_H, 'deck', pages)
}

const range = (a: number, b: number) => (a === b ? `slide ${a}` : `slides ${a}–${b}`)

function titleSlide(ids: ShowcaseIds, hoverScroll: number): Page {
  const seq = new Sequence(200)
  const els = [
    seq.play(
      text('title', { x: 160, y: 300, width: 1600, height: 130 }, 'Motion showcase', {
        fontSize: 104,
      }),
      pick('text-rise', 'rise', 'fade'),
    ),
    seq.play(
      text(
        'counts',
        { x: 160, y: 470, width: 1600, height: 60 },
        `${ids.effects.length} effects · ${ids.camera.length} camera moves · ${ids.transitions.length} transitions, from the registry of this build`,
        { fontSize: 34, fontWeight: 400, color: MUTED },
      ),
      pick('rise', 'fade'),
    ),
    seq.play(
      text(
        'how',
        { x: 160, y: 620, width: 1600, height: 200 },
        'Each slide plays its effects one after another, left to right, top to bottom.\nLoops run until the slide changes. Click for the next slide.' +
          (hoverScroll ? '\nHover and scroll effects are in the website showcase.' : ''),
        { fontSize: 28, fontWeight: 400, color: MUTED, lineHeight: 1.5 },
      ),
      pick('rise', 'fade'),
    ),
  ]
  return page('title', '#ffffff', els)
}

function contentsSlide(lines: string[]): Page {
  const half = Math.ceil(lines.length / 2)
  const columns = lines.length > 10 ? [lines.slice(0, half), lines.slice(half)] : [lines]
  const els: CanvasElement[] = [
    text('title', { x: 120, y: 80, width: 1680, height: 80 }, 'Contents', {
      fontSize: 64,
      align: 'left',
    }),
    ...columns.map((col, i) =>
      text(
        `list-${i}`,
        { x: 120 + i * 860, y: 220, width: 820, height: 60 * col.length },
        col.join('\n'),
        { fontSize: 30, fontWeight: 400, align: 'left', lineHeight: 1.6 },
      ),
    ),
  ]
  return page('contents', '#ffffff', els)
}

/** one slide of a group: a grid of labelled cells, each effect in turn */
function effectSlide(names: ShowcaseNames, title: string, cells: Cell[], n: number): Page {
  const seq = new Sequence()
  const els: CanvasElement[] = [
    text('title', { x: 80, y: 40, width: 1760, height: 70 }, title, {
      fontSize: 52,
      align: 'left',
    }),
    text(
      'hint',
      { x: 80, y: 116, width: 1760, height: 36 },
      'In turn, left to right, top to bottom. Loops start after the last entrance and keep going.',
      { fontSize: 22, fontWeight: 400, align: 'left', color: MUTED },
    ),
  ]
  const top = 180
  const gapX = 32
  const gapY = 24
  const width = Math.floor((SLIDE_W - 160 - gapX * (COLS - 1)) / COLS)
  const height = Math.floor((SLIDE_H - top - 40 - gapY * (ROWS - 1)) / ROWS)
  cells.forEach((c, i) => {
    const cell = {
      x: 80 + (i % COLS) * (width + gapX),
      y: top + Math.floor(i / COLS) * (height + gapY),
      width,
      height,
    }
    els.push(
      ...cellOf(names, c.id, `c${i + 1}`, i + 1, cell, n * PER_SLIDE + i, seq, {
        ...(c.params ? { params: c.params } : {}),
        ...(c.caption ? { caption: c.caption } : {}),
      }),
    )
  })
  return page(`fx-${n + 1}`, '#ffffff', els)
}

/** a labelled cell: its card, its number, id and name, and its sample playing the effect */
function cellOf(
  names: ShowcaseNames,
  id: string,
  key: string,
  index: number,
  cell: Box,
  n: number,
  seq: Sequence,
  { caption, ...over }: Partial<ElementAnimation> & { caption?: string } = {},
): CanvasElement[] {
  const l = label(names, id)
  const card = shape(`${key}-card`, cell, { fill: '#f3f4f8' })
  const title = text(
    `${key}-label`,
    { x: cell.x + 16, y: cell.y + 10, width: cell.width - 32, height: 30 },
    `${index}. ${caption ?? l.id}`,
    { fontSize: 24, align: 'left', fontFamily: 'Roboto Mono' },
  )
  const sub = l.name
    ? [
        text(
          `${key}-name`,
          { x: cell.x + 16, y: cell.y + 42, width: cell.width - 32, height: 26 },
          l.name,
          {
            fontSize: 19,
            fontWeight: 400,
            align: 'left',
            color: MUTED,
          },
        ),
      ]
    : []
  const area = { x: cell.x + 16, y: cell.y + 76, width: cell.width - 32, height: cell.height - 90 }
  const sample = buildSample(sampleOf(id, names.preview(id)), id, `${key}-fx`, area, n)
  seq.play(sample.target, id, { ...(sample.path ? { path: sample.path } : {}), ...over })
  return [card, title, ...sub, ...sample.helpers, sample.target, ...(sample.above ?? [])]
}

/** a camera move on a layered page: a far picture, a near one and text that stays */
function cameraSlide(names: ShowcaseNames, id: string, n: number): Page {
  const l = label(names, id)
  const ground = {
    ...picture('ground', { x: 0, y: 0, width: SLIDE_W, height: SLIDE_H }, n, 0),
    depth: -0.6,
  }
  const near = {
    ...picture('near', { x: 1080, y: 380, width: 600, height: 400 }, n + 1, 16),
    depth: 0.5,
  }
  const card = shape(
    'panel',
    { x: 80, y: 80, width: 900, height: 230 },
    { fill: 'rgba(255,255,255,0.88)' },
  )
  const els: CanvasElement[] = [
    ground,
    near,
    card,
    text('title', { x: 120, y: 110, width: 840, height: 80 }, `Camera: ${l.id}`, {
      fontSize: 60,
      align: 'left',
      fontFamily: 'Roboto Mono',
    }),
    text(
      'name',
      { x: 120, y: 200, width: 840, height: 80 },
      `${l.name ? `${l.name}. ` : ''}The far picture, the near one and this text move by their depth.`,
      { fontSize: 26, fontWeight: 400, align: 'left', color: MUTED },
    ),
  ]
  const camera: PageCamera = { move: id as PageCamera['move'] }
  return { ...page(`camera-${id}`, '#203a5c', els), camera }
}

const TRANSITION_GROUNDS = ['#1f3a68', '#7a2e4d', '#1e5b4a', '#6a4a12']

/** a page that transitions in: its id large, a picture so textures show, and a shared orb for Morph */
function transitionSlide(names: ShowcaseNames, id: string, n: number, count: number): Page {
  const l = label(names, id)
  const effect = TRANSITIONS[id]
  // the orb moves between slides, which Morph shows (it matches by name)
  const orbAt = [
    { x: 1500, y: 140, width: 220, height: 220 },
    { x: 1240, y: 720, width: 300, height: 300 },
    { x: 1600, y: 600, width: 160, height: 160 },
  ][n % 3]!
  const els: CanvasElement[] = [
    picture('picture', { x: 1060, y: 220, width: 660, height: 440 }, n, 20),
    { ...shape('orb', orbAt, { shapeId: 'circle', fill: '#ffd84a' }), name: '!!orb' },
    text('kicker', { x: 120, y: 240, width: 860, height: 50 }, `Transition ${n + 1} of ${count}`, {
      fontSize: 30,
      fontWeight: 400,
      align: 'left',
      color: 'rgba(255,255,255,0.75)',
    }),
    text('title', { x: 120, y: 320, width: 900, height: 150 }, l.id, {
      fontSize: 96,
      align: 'left',
      color: '#ffffff',
      fontFamily: 'Roboto Mono',
    }),
    ...(l.name
      ? [
          text('name', { x: 120, y: 500, width: 860, height: 60 }, l.name, {
            fontSize: 44,
            fontWeight: 400,
            align: 'left',
            color: '#ffffff',
          }),
        ]
      : []),
  ]
  return {
    ...page(`transition-${id}`, TRANSITION_GROUNDS[n % TRANSITION_GROUNDS.length]!, els),
    transition: { effect: id as TransitionEffect, duration: effect?.duration ?? 1000 },
  }
}

// ── website

const SITE_W = 1440

function websiteDoc(names: ShowcaseNames): ArtboardDocument {
  const ids = registryIds()
  const els: CanvasElement[] = []
  // one play order for the page; each section starts its own run
  const seq = new Sequence(200)
  let y = 0
  let s = 0
  const heading = (key: string, top: number, title: string, note: string, colour = INK) => [
    text(`${key}-title`, { x: 120, y: top + 70, width: 1200, height: 64 }, title, {
      fontSize: 48,
      align: 'left',
      color: colour,
    }),
    text(`${key}-note`, { x: 120, y: top + 140, width: 1200, height: 34 }, note, {
      fontSize: 22,
      fontWeight: 400,
      align: 'left',
      color: colour === INK ? MUTED : colour,
    }),
  ]
  /** a band of the page (a `section`), with its heading; returns its top */
  const section = (
    kind: CanvasElement['section'],
    height: number,
    title: string,
    note: string,
    fill: string = s % 2 ? '#f3f4f8' : '#ffffff',
    colour = INK,
  ): number => {
    const top = y
    const band = shape(
      `section-${s}`,
      { x: 0, y: top, width: SITE_W, height },
      { shapeId: 'rect', fill },
    )
    els.push(
      { ...band, role: 'section', section: kind },
      ...heading(`section-${s}`, top, title, note, colour),
    )
    s += 1
    y += height
    return top
  }
  /** a grid of labelled cells, four a row */
  const cells = (list: string[], top: number, prefix: string, rowHeight: number) => {
    seq.restart()
    list.forEach((id, i) => {
      const cell = {
        x: 120 + (i % 4) * 306,
        y: top + 220 + Math.floor(i / 4) * rowHeight,
        width: 282,
        height: rowHeight - 30,
      }
      els.push(...cellOf(names, id, `${prefix}-${i + 1}`, i + 1, cell, i, seq))
    })
  }

  // hero: the title reveals and fades as it leaves, the pictures parallax
  {
    const band = shape(
      'hero',
      { x: 0, y: 0, width: SITE_W, height: 900 },
      { shapeId: 'rect', fill: '#203a5c' },
    )
    els.push(
      { ...band, role: 'section', section: 'hero' },
      parallax(seq, picture('hero-ground', { x: 0, y: 0, width: SITE_W, height: 900 }, 0, 0), -0.6),
      parallax(seq, picture('hero-near', { x: 820, y: 360, width: 480, height: 320 }, 1, 16), 0.5),
    )
    const title = seq.play(
      text('hero-title', { x: 120, y: 260, width: 680, height: 220 }, 'Motion showcase\nwebsite', {
        fontSize: 76,
        align: 'left',
        color: '#ffffff',
      }),
      pick('text-rise', 'rise', 'fade'),
    )
    if (has('scroll-fade')) seq.play(title, 'scroll-fade')
    els.push(
      title,
      seq.play(
        text(
          'hero-note',
          { x: 120, y: 520, width: 640, height: 120 },
          'Scroll down: entrances reveal as they come into view, sections pin, stack and slide, cards answer the pointer.',
          { fontSize: 26, fontWeight: 400, align: 'left', color: '#ffffff', lineHeight: 1.45 },
        ),
        pick('rise', 'fade'),
      ),
    )
    y = 900
    s = 1
  }

  // scroll reveal: the auto entrances of a website play when they scroll into view
  {
    const reveal = [
      'rise',
      'fade',
      'scale-in',
      'fly-up',
      'card-flip',
      'iris',
      'text-rise',
      'drop',
    ].filter(has)
    const top = section(
      'features',
      260 + Math.ceil(reveal.length / 4) * 300,
      'Scroll reveal',
      'Each card plays its entrance once, when it scrolls into view.',
    )
    cells(reveal, top, 'reveal', 300)
  }

  // count up on scroll
  if (has('count-up')) {
    const top = section(
      'features',
      520,
      'Count up on scroll',
      'The figures count up when they come into view.',
    )
    seq.restart()
    ;['1,200', '86%', '42'].forEach((figure, i) => {
      const box = { x: 120 + i * 410, y: top + 240, width: 380, height: 110 }
      els.push(
        seq.play(
          text(`count-${i + 1}`, box, figure, { fontSize: 88, color: colourAt(i) }),
          'count-up',
        ),
        text(
          `count-${i + 1}-label`,
          { ...box, y: box.y + 130, height: 34 },
          ['visitors', 'happy', 'countries'][i]!,
          {
            fontSize: 24,
            fontWeight: 400,
            color: MUTED,
          },
        ),
      )
    })
  }

  // hover: one card per hover effect, labelled
  const hover = ids.effects.filter((id) => EFFECTS[id]!.kind === 'hover')
  if (hover.length) {
    const top = section(
      'features',
      260 + Math.ceil(hover.length / 4) * 330,
      'Hover and press',
      'Point at a card, press it, or Tab to it: each plays its effect.',
    )
    cells(hover, top, 'hover', 330)
  }

  // scroll effects: a section each, built for what the effect does
  for (const [i, id] of ids.effects.filter((e) => EFFECTS[e]!.kind === 'scroll').entries()) {
    const l = label(names, id)
    const title = `Scroll: ${l.id}`
    const note = (what: string) => `${l.name ? `${l.name}. ` : ''}${what}`
    const key = `scroll-${i}`
    const scroll = (el: CanvasElement, extra: Partial<ElementAnimation> = {}) =>
      seq.play(el, id, { trigger: 'scroll', ...extra })
    seq.restart()
    switch (id) {
      case 'scroll-scrub': {
        const top = section(
          'gallery',
          1000,
          title,
          note('Each picture plays its entrance with the scroll, and back.'),
        )
        ;['rise', 'zoom', 'wipe'].forEach((of, k) => {
          const box = { x: 120 + k * 410, y: top + 260, width: 380, height: 520 }
          els.push(
            scroll(picture(`${key}-${k}`, box, k), {
              params: { of, from: round2(0.1 + k * 0.1), to: round2(0.45 + k * 0.1) },
            }),
            text(`${key}-${k}-of`, { ...box, y: box.y + 540, height: 34 }, `of: ${of}`, {
              fontSize: 24,
              fontFamily: 'Roboto Mono',
            }),
          )
        })
        break
      }
      case 'pin-scrub': {
        // the section is a group that pins; its pictures cross-fade in thirds of the pin
        const top = y
        const kids: CanvasElement[] = [
          shape(
            `${key}-ground`,
            { x: 0, y: 0, width: SITE_W, height: 900 },
            { shapeId: 'rect', fill: '#1d2433' },
          ),
          ...heading(
            key,
            0,
            title,
            note('The section holds for two screens while its pictures play in turn.'),
            '#ffffff',
          ),
        ]
        for (let k = 0; k < 3; k++) {
          const part = picture(`${key}-${k}`, { x: 120, y: 230, width: 900, height: 600 }, k, 16)
          kids.push(
            seq.play(part, pick('scroll-scrub', 'fade'), {
              trigger: 'scroll',
              params: { of: 'fade', from: round2(k / 3), to: round2((k + 1) / 3) },
            }),
          )
        }
        const stage = groupOf(key, { x: 0, y: top, width: SITE_W, height: 900 }, kids)
        els.push(
          scroll({ ...stage, role: 'section', section: 'gallery' }, { params: { length: 2 } }),
        )
        s += 1
        y += 900
        break
      }
      case 'sticky-stack': {
        const top = section(
          'features',
          2700,
          title,
          note('Each card sticks below the one before; the covered card shrinks.'),
        )
        for (let k = 0; k < 4; k++) {
          const box = { x: 220, y: top + 240 + k * 600, width: 1000, height: 520 }
          const card = groupOf(`${key}-${k}`, box, [
            shape(
              `${key}-${k}-card`,
              { x: 0, y: 0, width: box.width, height: box.height },
              { fill: colourAt(k) },
            ),
            text(`${key}-${k}-text`, { x: 60, y: 60, width: 700, height: 80 }, `Card ${k + 1}`, {
              fontSize: 64,
              align: 'left',
              color: '#ffffff',
            }),
          ])
          els.push(scroll(card))
        }
        break
      }
      case 'h-scroll': {
        const top = section(
          'gallery',
          900,
          title,
          note('The section holds while the row of pictures slides past.'),
        )
        const w = 520
        const kids = Array.from({ length: 6 }, (_, k) =>
          picture(`${key}-${k}`, { x: k * (w + 40), y: 0, width: w, height: 520 }, k, 16),
        )
        els.push(
          scroll(
            groupOf(
              `${key}-track`,
              { x: 120, y: top + 240, width: 6 * w + 5 * 40, height: 520 },
              kids,
            ),
          ),
        )
        break
      }
      case 'fixed-backdrop': {
        const top = section(
          'features',
          1900,
          title,
          note('The picture stays on the screen while this section scrolls by.'),
        )
        els.push(
          scroll(
            picture(`${key}-backdrop`, { x: 120, y: top + 240, width: 560, height: 560 }, 2, 16),
            { params: { span: 'section' } },
          ),
        )
        for (let k = 0; k < 4; k++)
          els.push(
            text(
              `${key}-${k}`,
              { x: 760, y: top + 260 + k * 400, width: 560, height: 160 },
              `Paragraph ${k + 1}: the words scroll past the picture, which stays put.`,
              {
                fontSize: 32,
                fontWeight: 400,
                align: 'left',
                lineHeight: 1.4,
              },
            ),
          )
        break
      }
      case 'scroll-theme': {
        // two sections without fills of their own: the page takes each one's colour
        for (const [k, colour] of ['#fde2c8', '#d6ecff'].entries()) {
          const top = y
          const band = shape(
            `${key}-${k}`,
            { x: 0, y: top, width: SITE_W, height: 800 },
            { shapeId: 'rect', fill: 'rgba(0,0,0,0)' },
          )
          els.push(
            scroll(
              { ...band, role: 'section', section: 'features' },
              { params: { color: colour } },
            ),
            ...heading(
              `${key}-${k}`,
              top,
              k ? `${title} (2)` : title,
              note("The page takes this section's colour when it reaches the middle."),
            ),
          )
          s += 1
          y += 800
        }
        break
      }
      case 'scroll-fade': {
        const top = section(
          'hero',
          900,
          title,
          note('The title and picture fade, shrink and rise as the section leaves the top.'),
        )
        els.push(
          scroll(
            text(
              `${key}-big`,
              { x: 120, y: top + 240, width: 1200, height: 140 },
              'Going, going…',
              { fontSize: 112, align: 'left' },
            ),
          ),
          scroll(
            picture(`${key}-picture`, { x: 120, y: top + 420, width: 760, height: 420 }, 1, 16),
          ),
        )
        break
      }
      case 'scroll-value': {
        const top = section(
          'features',
          900,
          title,
          note('The year and the clock follow the scroll through this section.'),
        )
        els.push(
          scroll(
            text(`${key}-year`, { x: 120, y: top + 280, width: 560, height: 160 }, '2026', {
              fontSize: 140,
              color: colourAt(0),
            }),
            { params: { from: 1900 } },
          ),
          scroll(
            text(`${key}-time`, { x: 760, y: top + 280, width: 560, height: 160 }, '23:59', {
              fontSize: 140,
              color: colourAt(1),
            }),
            { params: { from: '05:07' } },
          ),
        )
        break
      }
      default: {
        // pictures at depths and a label, scrubbed while the section passes
        const top = section(
          'gallery',
          900,
          title,
          note('Moves with the scroll position while this section passes.'),
        )
        const play = (el: CanvasElement, depth: number) => scroll({ ...el, depth } as CanvasElement)
        els.push(
          play(
            picture(`${key}-far`, { x: 120, y: top + 230, width: 760, height: 560 }, i, 16),
            -0.6,
          ),
          play(
            picture(`${key}-near`, { x: 760, y: top + 380, width: 520, height: 360 }, i + 1, 16),
            0.5,
          ),
          play(
            text(`${key}-text`, { x: 120, y: top + 800, width: 600, height: 50 }, l.id, {
              fontSize: 36,
              align: 'left',
              fontFamily: 'Roboto Mono',
            }),
            0,
          ),
        )
      }
    }
  }

  // loops: continuous motion gets the pause toggle; the marquee runs across the page
  {
    const loops = ['float', 'heartbeat', 'rotate-loop'].filter(has)
    const marquee = has('marquee')
    if (loops.length || marquee) {
      const top = section(
        'cta',
        700,
        'Loops',
        'Continuous motion: the pause button at the bottom right stops it.',
      )
      cells(loops, top, 'loop', 310)
      if (marquee) {
        els.push(
          shape(
            'marquee-band',
            { x: 0, y: top + 560, width: SITE_W, height: 110 },
            { shapeId: 'rect', fill: INK },
          ),
          seq.play(
            text(
              'marquee',
              { x: 0, y: top + 570, width: SITE_W, height: 90 },
              'MARQUEE · MOTION SHOWCASE · MARQUEE · MOTION SHOWCASE ·',
              {
                fontSize: 60,
                color: '#ffd84a',
                align: 'left',
              },
            ),
            'marquee',
          ),
        )
      }
    }
  }

  section('footer', 240, 'End of the website showcase', 'Esc leaves Present.', '#1d2433', '#ffffff')

  const home: Page = { ...page('home', '#ffffff', els), name: 'Home', height: y }
  return document('website', 'Website', SITE_W, 900, 'site', [home])
}

const round2 = (v: number) => Math.round(v * 100) / 100

/** an element that moves by its depth as its section scrolls past */
function parallax(seq: Sequence, el: CanvasElement, depth: number): CanvasElement {
  const out = { ...el, depth } as CanvasElement
  if (!has('scroll-parallax')) return out
  return seq.play(out, 'scroll-parallax', { trigger: 'scroll' })
}

// ── app: screens linked by pressable buttons, each arriving with an app transition

/** the transitions an app's screens arrive with (docs/spec/motion.md, 9.12) */
const APP_TRANSITIONS = ['shared-axis', 'container-transform', 'fade-through', 'film-burn']

function appDoc(names: ShowcaseNames): ArtboardDocument {
  const W = 390
  const H = 844
  const arrivals: { id: string; params?: Record<string, string> }[] = []
  for (const id of APP_TRANSITIONS.filter(hasTransition))
    if (id === 'shared-axis')
      for (const axis of ['x', 'y', 'z']) arrivals.push({ id, params: { axis } })
    else arrivals.push({ id })
  const screenIds = ['start', ...arrivals.map((a, i) => `screen-${i + 1}`)]
  const press = has('tap-press') ? 'tap-press' : undefined
  /** a pressable button that opens another screen */
  const button = (key: string, y: number, caption: string, to: string, fill: string) => {
    const box = { x: 40, y, width: W - 80, height: 64 }
    const inside = { x: 0, y: 0, width: box.width, height: box.height }
    const b: CanvasElement = {
      ...groupOf(key, box, [
        shape(`${key}-pill`, inside, { shapeId: 'pill', fill }),
        text(`${key}-text`, { ...inside, y: 14, height: 36 }, caption, {
          fontSize: 24,
          color: '#ffffff',
        }),
      ]),
      link: { page: to },
    }
    return b
  }
  const pages: Page[] = screenIds.map((id, i) => {
    const seq = new Sequence(200)
    const arrival = i ? arrivals[i - 1]! : undefined
    const l = arrival ? label(names, arrival.id) : undefined
    const heading = arrival
      ? `${arrival.id}${arrival.params ? ` (${arrival.params.axis})` : ''}`
      : 'App showcase'
    const els: CanvasElement[] = [
      seq.play(
        text('title', { x: 32, y: 120, width: W - 64, height: 100 }, heading, {
          fontSize: arrival ? 34 : 40,
          align: 'left',
          fontFamily: arrival ? 'Roboto Mono' : 'Inter',
        }),
        pick('rise', 'fade'),
      ),
      text(
        'note',
        { x: 32, y: 240, width: W - 64, height: 140 },
        arrival
          ? `${l?.name ? `${l.name}. ` : ''}This screen arrived with it. Back plays its back form.`
          : 'Press Next: each screen arrives with an app transition. The buttons press in.',
        { fontSize: 20, fontWeight: 400, align: 'left', color: MUTED, lineHeight: 1.45 },
      ),
      picture('picture', { x: 32, y: 400, width: W - 64, height: 200 }, i, 16),
    ]
    const next = screenIds[i + 1]
    const nextButton = button(
      'next',
      640,
      next ? 'Next' : 'Start again',
      next ?? 'start',
      colourAt(i),
    )
    els.push(press ? seq.play(nextButton, press) : nextButton)
    if (i) {
      const back = button('back', 724, 'Back', screenIds[i - 1]!, INK)
      els.push(press ? seq.play(back, press) : back)
    }
    const p: Page = {
      ...page(id, i % 2 ? '#f3f4f8' : '#ffffff', els),
      name: arrival ? heading : 'Start',
    }
    if (arrival)
      p.transition = {
        effect: arrival.id as TransitionEffect,
        duration: TRANSITIONS[arrival.id]?.duration ?? 360,
        ...(arrival.params ? { params: arrival.params } : {}),
      }
    return p
  })
  return document('app', 'App', W, H, 'app', pages)
}

// ── video and vertical video

/** pages that advance by themselves, with entrances, loops, camera moves and transitions */
function videoDoc(W: number, H: number, name: string): ArtboardDocument {
  const tall = H > W
  const unit = Math.min(W, H) / 1080
  const u = (v: number) => Math.round(v * unit)
  const pages: Page[] = []
  /** a timed page: it stays for its sequence plus 2.5 s */
  const timed = (
    id: string,
    background: string,
    build: (seq: Sequence) => CanvasElement[],
    transition: TransitionEffect,
    camera?: PageCamera['move'],
  ) => {
    const seq = new Sequence(500)
    const elements = build(seq)
    const end = autoEnd(elements)
    const p: Page = {
      ...page(id, background, elements),
      advanceAfter: end + 2500,
      transition: { effect: transition, duration: TRANSITIONS[transition]?.duration ?? 800 },
    }
    if (camera && Object.values(EFFECTS).some((e) => e.kind === 'camera' && e.id === camera))
      p.camera = { move: camera as PageCamera['move'] }
    pages.push(p)
  }
  const heading = (key: string, s: string, y: number, colour = '#ffffff') =>
    text(key, { x: u(80), y, width: W - u(160), height: u(110) }, s, {
      fontSize: u(84),
      color: colour,
      align: tall ? 'center' : 'left',
    })

  timed(
    'open',
    '#203a5c',
    (seq) => [
      seq.play(
        picture('ground', { x: 0, y: 0, width: W, height: H }, 0, 0),
        pick('ken-burns', 'fade'),
      ),
      shape(
        'shade',
        { x: 0, y: Math.round(H * 0.55), width: W, height: Math.round(H * 0.45) },
        {
          shapeId: 'rect',
          fill: 'rgba(15,23,42,0.55)',
        },
      ),
      seq.play(
        heading('title', 'Motion showcase', Math.round(H * 0.62)),
        pick('text-rise', 'rise'),
      ),
      seq.play(
        text(
          'sub',
          { x: u(80), y: Math.round(H * 0.62) + u(130), width: W - u(160), height: u(60) },
          `${name}: each page advances by itself`,
          {
            fontSize: u(36),
            fontWeight: 400,
            color: '#ffffff',
            align: tall ? 'center' : 'left',
          },
        ),
        pick('text-blur', 'rise'),
      ),
    ],
    pickTransition('fade'),
    'push-in',
  )

  timed(
    'entrances',
    '#f3f4f8',
    (seq) => {
      const size = tall ? { width: u(760), height: u(500) } : { width: u(520), height: u(360) }
      const at = (i: number): Box =>
        tall
          ? { x: Math.round((W - size.width) / 2), y: u(330) + i * u(540), ...size }
          : { x: u(80) + i * u(580), y: u(330), ...size }
      return [
        seq.play(heading('title', 'Pictures arrive', u(120), INK), pick('text-pop', 'rise')),
        seq.play(picture('a', at(0), 0), pick('drop', 'fly-down')),
        seq.play(picture('b', at(1), 1), pick('card-flip', 'zoom')),
        seq.play(picture('c', at(2), 2), pick('iris', 'wipe')),
      ]
    },
    pickTransition('parallax-push', 'push'),
    'drift',
  )

  timed(
    'data',
    '#ffffff',
    (seq) => {
      const chartBox = tall
        ? { x: u(80), y: u(360), width: W - u(160), height: u(760) }
        : { x: u(80), y: u(300), width: u(1100), height: u(660) }
      const chart = buildSampleChart(chartBox)
      const figureBox = tall
        ? { x: u(80), y: u(1240), width: W - u(160), height: u(160) }
        : { x: u(1260), y: u(380), width: u(560), height: u(160) }
      const barBox = tall
        ? { x: u(140), y: u(1500), width: W - u(280), height: u(40) }
        : { x: u(1260), y: u(640), width: u(560), height: u(40) }
      return [
        seq.play(heading('title', 'Numbers grow', u(120), INK), pick('rise')),
        seq.play(chart, pick('chart-grow', 'wipe')),
        seq.play(
          text('figure', figureBox, '12,480', { fontSize: u(120), color: colourAt(0) }),
          pick('count-up', 'fade'),
        ),
        shape('track', barBox, { shapeId: 'pill', fill: '#e3e6ee' }),
        seq.play(
          shape(
            'bar',
            { ...barBox, width: Math.round(barBox.width * 0.72) },
            { shapeId: 'pill', fill: colourAt(1) },
          ),
          pick('progress-fill', 'wipe'),
        ),
      ]
    },
    pickTransition('zoom-through', 'zoom'),
  )

  timed(
    'loops',
    '#203a5c',
    (seq) => {
      const sticker = tall
        ? { x: u(340), y: u(1200), width: u(400), height: u(400) }
        : { x: u(1320), y: u(420), width: u(380), height: u(380) }
      return [
        picture('ground', { x: 0, y: 0, width: W, height: H }, 1, 0),
        seq.play(
          shape(
            'snow',
            { x: 0, y: 0, width: W, height: H },
            { shapeId: 'rect', fill: 'rgba(0,0,0,0)' },
          ),
          pick('fall-loop', 'fade'),
        ),
        seq.play(heading('title', 'Loops keep going', u(120)), pick('rise')),
        seq.play(
          shape('sticker', sticker, { shapeId: 'heart', fill: '#e2557b' }),
          pick('heartbeat', 'pulse'),
        ),
        seq.play(
          shape(
            'star',
            { x: u(120), y: tall ? u(400) : u(360), width: u(160), height: u(160) },
            { shapeId: 'star-4', fill: '#ffd84a' },
          ),
          pick('twinkle', 'pulse'),
        ),
        seq.play(
          shape(
            'cloud',
            { x: tall ? u(560) : u(700), y: tall ? u(520) : u(420), width: u(300), height: u(180) },
            { shapeId: 'cloud', fill: '#ffffff' },
          ),
          pick('float', 'fade'),
        ),
      ]
    },
    pickTransition('page-curl', 'wipe'),
    'depth-parallax',
  )

  timed(
    'finale',
    '#1d2433',
    (seq) => {
      const burst = centred({ x: 0, y: 0, width: W, height: H }, u(420), u(420))
      return [
        seq.play(
          shape('burst', burst, { shapeId: 'burst-12', fill: '#ffd84a' }),
          pick('squash-pop', 'zoom'),
        ),
        seq.play(
          text(
            'wrap',
            { x: u(80), y: burst.y + burst.height + u(60), width: W - u(160), height: u(110) },
            "That's a wrap",
            {
              fontSize: u(84),
              color: '#ffffff',
            },
          ),
          pick('caption-slam', 'zoom'),
        ),
        seq.play(
          shape('confetti', burst, { shapeId: 'circle', fill: 'rgba(0,0,0,0)' }),
          pick('confetti', 'pulse'),
        ),
      ]
    },
    pickTransition('whip-pan', 'push'),
    'pull-out',
  )

  const key = tall ? 'vertical-video' : 'video'
  return document(key, name, W, H, 'design', pages)
}

function buildSampleChart(box: Box): CanvasElement {
  return buildSample('chart', 'chart-grow', 'chart', box, 0).target
}

/** when a page's automatic sequence ends: each auto step's delay counts from the one before's start */
function autoEnd(els: CanvasElement[]): number {
  const steps = els
    .flatMap((el) => [el.animation, ...(el.animations ?? [])])
    .filter((a): a is ElementAnimation => !!a && a.trigger === 'auto')
    .sort((a, b) => a.order - b.order)
  let start = 0
  let end = 0
  for (const a of steps) {
    start += a.delay
    end = Math.max(end, start + a.duration)
  }
  return end
}

// ── design: a post and a poster that animate when presented or exported

function designDoc(): ArtboardDocument {
  const W = 1080
  const H = 1350
  const post = new Sequence(300)
  const sticker = { x: 700, y: 120, width: 280, height: 280 }
  const postEls: CanvasElement[] = [
    post.play(
      picture('ground', { x: 0, y: 0, width: W, height: H }, 2, 0),
      pick('ken-burns', 'fade'),
    ),
    shape(
      'band',
      { x: 0, y: 860, width: W, height: 490 },
      { shapeId: 'rect', fill: 'rgba(29,36,51,0.82)' },
    ),
    post.play(
      text('title', { x: 80, y: 920, width: 920, height: 200 }, 'Summer\nopen studio', {
        fontSize: 92,
        align: 'left',
        color: '#ffffff',
      }),
      pick('text-rise', 'rise'),
    ),
    post.play(
      text('when', { x: 80, y: 1150, width: 920, height: 60 }, 'Saturday · 10 am to 6 pm', {
        fontSize: 40,
        fontWeight: 400,
        align: 'left',
        color: '#ffffff',
      }),
      pick('highlighter', 'rise'),
    ),
    post.play(
      shape('sticker', sticker, { shapeId: 'burst-12', fill: '#ffd84a' }),
      pick('squash-pop', 'zoom'),
    ),
    post.play(
      text('sticker-text', centred(sticker, 220, 80), 'NEW', { fontSize: 64, color: INK }),
      pick('stamp', 'zoom'),
    ),
    post.play(
      shape('burst', sticker, { shapeId: 'circle', fill: 'rgba(0,0,0,0)' }),
      pick('confetti', 'pulse'),
    ),
  ]
  const poster = new Sequence(300)
  const posterEls: CanvasElement[] = [
    // a generated background behind it all, when this build has shaders
    ...(has('shader-bg')
      ? [
          poster.play(
            shape(
              'ground',
              { x: 0, y: 0, width: W, height: H },
              { shapeId: 'rect', fill: '#2d1b4e' },
            ),
            'shader-bg',
            { params: { preset: 'sunset-bands' } },
          ),
        ]
      : []),
    poster.play(
      shape('slab', { x: 0, y: 100, width: W, height: 300 }, { shapeId: 'rect', fill: '#e2557b' }),
      pick('block-slam', 'fly-left'),
    ),
    poster.play(
      text('headline', { x: 80, y: 160, width: 920, height: 190 }, 'PRINT\nFAIR', {
        fontSize: 96,
        align: 'left',
        color: '#ffffff',
      }),
      pick('plate-register', 'rise'),
    ),
    poster.play(
      picture('art', { x: 80, y: 480, width: 920, height: 600 }, 1, 8),
      pick('ink-roll', 'wipe'),
    ),
    poster.play(
      text('date', { x: 80, y: 1140, width: 920, height: 60 }, 'June 14–15 · Hall 3', {
        fontSize: 44,
        align: 'left',
      }),
      pick('underline-draw', 'rise'),
    ),
    poster.play(
      shape(
        'star',
        { x: 880, y: 1150, width: 120, height: 120 },
        { shapeId: 'star-4', fill: '#ffd84a' },
      ),
      pick('twinkle', 'pulse'),
    ),
  ]
  return document('design', 'Design', W, H, 'design', [
    { ...page('post', '#1d2433', postEls), name: 'Social post' },
    { ...page('poster', '#fdf6e3', posterEls), name: 'Poster' },
  ])
}
