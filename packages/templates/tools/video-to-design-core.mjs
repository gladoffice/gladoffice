// SPDX-License-Identifier: MIT
/**
 * Design templates from video templates (docs/spec/template-semantics.md, Design templates from
 * video templates): each scene's layout at the moment its composition is complete, with
 * light entrances (the Design editor's presets) and without video motion, time, sound or
 * captions, as a Vertical Post (9:16), a Social Post (1:1, 4:5), a Presentation or a YouTube
 * Thumbnail (16:9, scaled to 1280 × 720). Pure: the tool (`video-to-design.mjs`) reads and writes the files.
 * Node needs `./lib/ts-imports.mjs` loaded before this module (it imports the editor's
 * TypeScript).
 */
import { animationKind } from '../../artboard/src/animation/effects.ts'
import { DECK_PAGE_ROLES } from '../../artboard/src/roles.ts'
import { sampleTimeline } from '../../artboard/src/animation/sample.ts'
import { planVideo } from '../../artboard/src/export/video/plan.ts'
import { resizeDocument } from '../../artboard/src/utils/resize.ts'
import { lastArrival } from '../../artboard/src/video/motion-check.ts'
import { filmOf } from '../../artboard/src/video/motion-film.ts'
import { categorySizeProblem } from '../scripts/validate-core.mjs'
import { entering, leaving } from '../../artboard/src/video/motion-steps.ts'

/** each video category's target: the Design category, its id prefix and size */
export const TARGETS = {
  'mobile-video': { from: 'mobile-video-', category: 'vertical-post', prefix: 'vertical-post-' },
  'social-story': { from: 'story-', category: 'vertical-post', prefix: 'vertical-post-' },
  video: {
    from: 'video-',
    category: 'youtube-thumbnail',
    prefix: 'youtube-',
    width: 1280,
    height: 720,
  },
}
/** a 16:9 video that reads as a sequence of slides: a Presentation at its own size */
const SLIDES = { from: 'video-', category: 'presentation', prefix: 'presentation-' }
/** a `video` template that is not 16:9: the Design category its size fits, at its own size */
const SOCIAL = { from: 'video-', category: 'social-post', prefix: 'social-post-' }
const BY_SIZE = {
  '1080x1920': TARGETS['mobile-video'],
  '1080x1080': SOCIAL,
  '1080x1350': SOCIAL,
}
/** whether a template is 16:9 */
const sixteenNine = (t) => t.width * 9 === t.height * 16
const DECK_ROLES = new Set(DECK_PAGE_ROLES)

/**
 * Whether a 16:9 video becomes a Presentation (template-semantics.md, Design templates from
 * video templates; owner, 2026-11-16): 2 or more good pages, whatever its content. With one
 * good page it is a YouTube Thumbnail, which is always a single page. A video of another
 * shape never does.
 */
export function presentationLike(source, pages) {
  return source.category === 'video' && sixteenNine(source) && pages.length >= 2
}

/** what only a video has, by level */
const VIDEO_TEMPLATE_KEYS = ['film', 'audio', 'captions']
const VIDEO_PAGE_KEYS = [
  'advanceAfter',
  'duration',
  'transition',
  'transitionSound',
  'camera',
  'notes',
]
const VIDEO_ELEMENT_KEYS = ['animation', 'animations', 'time', 'depth', 'camera']
/** the Design editor's entrance presets an entrance is simplified to, with their run in ms */
const PRESETS = { rise: 600, wipe: 600, 'scale-in': 500, fade: 500 }
/** ms between two entrances, and the longest a page's whole stagger may take */
const STAGGER = 80
const STAGGER_MAX = 1800
/** a left-out element at least this share of the first page makes it nearly empty */
const BIG_LOSS = 0.4
/** asset packs: parts to put on footage, not designs */
const ASSET_PACK = /lower[- ]thirds?|caption[- ]bars?|(?:transition|title|overlay)s?[- ]packs?/i

/** The Design preset an entrance effect is simplified to. */
export function presetFor(effect) {
  if (/^text-|track|type|letter|caption|decode|converge/.test(effect)) return 'rise'
  if (/scale|zoom|pop|stamp|slam|stomp|drop|flip|bounce|squash|iris|deal|cutout/.test(effect))
    return 'scale-in'
  if (
    /wipe|reveal|draw|brush|blind|unroll|fill|grow|underline|highlight|ink|paint|scribble|hatch|stitch|carve|inscribe|chalk|tape|torn|weave|route|sweep/.test(
      effect,
    )
  )
    return 'wipe'
  if (/rise|fly|slide|grid|build|stack|fold|tier|row/.test(effect)) return 'rise'
  return 'fade'
}

/** element types a static design leaves out */
const VIDEO_ELEMENT_TYPES = new Set(['model3d', 'lightfield'])

/** English tags that name the video formats */
const VIDEO_TAGS = new Set([
  'video',
  'videos',
  'mobile-video',
  'mobile video',
  'vertical video',
  'short video',
  'social-story',
  'social story',
  'story',
  'stories',
  'reel',
  'reels',
  'animated',
  'animation',
  'motion',
])
/** a trailing video word in an English name */
const NAME_VIDEO_WORD =
  /\s+(?:reel|video|clip|story|shorts?|intro|opener|teaser|trailer|prologue)$/i
/** video words in an English description and their design words */
const DESIGN_WORDS = {
  intro: 'opening',
  intros: 'openings',
  shot: 'photo',
  shots: 'photos',
  sequence: 'layout',
  sequences: 'layouts',
  frame: 'panel',
  frames: 'panels',
  scene: 'page',
  scenes: 'pages',
  video: 'design',
  videos: 'designs',
  clip: 'design',
  clips: 'designs',
  reel: 'design',
  reels: 'designs',
}
const DESIGN_WORD = new RegExp(`\\b(${Object.keys(DESIGN_WORDS).join('|')})\\b`, 'gi')
/** a description in design words, the case of each replaced word kept */
const designWording = (text) =>
  String(text).replace(DESIGN_WORD, (word) => {
    const to = DESIGN_WORDS[word.toLowerCase()]
    if (word === word.toUpperCase() && word.length > 1) return to.toUpperCase()
    return word[0] === word[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to
  })
/** motion words in English metadata, listed for the translators' pass */
const MOTION_WORDS =
  /\b(animated|animation|motion|sequence|scenes?|frames?|plays?|playing|moves?|moving|reveals?|reels?|videos?|clips?|beats?|intro|outro|loops?)\b/gi
/** a leave in a scene's last this many ms is its way out (an outro), not a burst */
const OUTRO = 1000
/** reading text below this many px is reported */
const SMALL_TEXT = 14

const round2 = (v) => Math.round(v * 100) / 100

/** The converted template's id: the target prefix and the source id without its own. */
export function newId(source, target = TARGETS[source.category]) {
  if (!target) throw new Error(`${source.id}: not a video template (${source.category})`)
  // the source's own prefix goes (a few old ids carry the category's id, or none)
  const own = [target.from, `${source.category}-`].find((p) => source.id.startsWith(p))
  return target.prefix + (own ? source.id.slice(own.length) : source.id)
}

/**
 * When the last element that leaves before the scene's last second has left (its time's end,
 * or the end of a step that takes it out); 0 when none does.
 */
function lastEarlyLeave(scene, page) {
  const before = scene.length - OUTRO
  let last = 0
  for (const { s, at } of scene.runs) {
    if (s.win || s.effect === 'time' || !leaving(s)) continue
    const end = at + s.duration
    if (end < before) last = Math.max(last, end)
  }
  for (const el of walk(page.elements)) {
    const end = el.time?.end
    if (end !== undefined && end < before) last = Math.max(last, end)
  }
  return last
}

/**
 * Each shown page's moment and what the player draws then: the scene's last arrival (the
 * motion checker's) or its last early leave, at the latest its last ms; states by element id.
 */
function sceneMoments(t) {
  const doc = /** @type {import('../../artboard/src/types.ts').ArtboardDocument} */ (
    /** @type {unknown} */ ({
      id: t.id,
      width: t.width,
      height: t.height,
      pages: t.pages,
      motion: t.motion,
      kind: 'video',
    })
  )
  // one frame a second: only the scenes' runs are read
  const film = filmOf(doc, 1)
  const plan = planVideo(doc, { pages: t.pages.map((_, i) => i), perPage: 5000 })
  const diagonal = Math.hypot(t.width, t.height)
  return film.scenes.map((scene, i) => {
    const settled = Math.max(
      lastArrival(scene, diagonal),
      lastEarlyLeave(scene, t.pages[scene.index]),
    )
    const moment = Math.round(Math.max(0, Math.min(settled, scene.length - 1)))
    const states = sampleTimeline(plan.pages[i].timeline, moment)
    /** @type {Map<string, number>} element id → when its first entrance starts */
    const starts = new Map()
    for (const { s, at } of scene.runs) if (entering(s) && !starts.has(s.id)) starts.set(s.id, at)
    /** @type {Map<string, boolean>} element id → drawn at the moment */
    const drawn = new Map()
    for (const [key, st] of states) {
      const id = key.split('#')[0]
      drawn.set(id, (drawn.get(id) ?? false) || (st.visible && !st.out))
    }
    return { index: scene.index, moment, drawn, starts }
  })
}

/** the elements drawn at the moment, without their video motion (in place on a copy) */
function staticElements(elements, drawn, dropped) {
  const out = []
  for (const el of elements) {
    if (VIDEO_ELEMENT_TYPES.has(el.type) || drawn.get(el.id) === false) {
      dropped.push(el)
      continue
    }
    const order = el.animation?.order ?? 0
    const entrance =
      el.animation &&
      (el.animation.trigger === 'auto' || el.animation.trigger === 'click') &&
      animationKind(el.animation.effect) === 'entrance'
        ? el.animation.effect
        : undefined
    for (const key of VIDEO_ELEMENT_KEYS) delete el[key]
    if (entrance) el.animation = { effect: entrance, order }
    if (el.type === 'group') el.children = staticElements(el.children, drawn, dropped)
    out.push(el)
  }
  return out
}

/**
 * Each kept entrance as a Design preset, played automatically in the order the source
 * started them (then its play order), 80 ms apart (tighter on a long page: the stagger stays within 1,800 ms).
 */
function staggerEntrances(elements, starts) {
  const moving = [...walk(elements)]
    .map((el, i) => ({ el, i }))
    .filter(({ el }) => el.animation)
    .sort(
      (a, b) =>
        (starts.get(a.el.id) ?? 0) - (starts.get(b.el.id) ?? 0) ||
        a.el.animation.order - b.el.animation.order ||
        a.i - b.i,
    )
  const step = Math.min(STAGGER, Math.floor(STAGGER_MAX / Math.max(1, moving.length - 1)))
  moving.forEach(({ el }, order) => {
    const effect = presetFor(el.animation.effect)
    el.animation = {
      effect,
      duration: PRESETS[effect],
      delay: order ? step : 0,
      trigger: 'auto',
      order,
    }
  })
}

/** every element of a page, groups' children included */
function* walk(elements) {
  for (const el of elements) {
    yield el
    if (el.type === 'group') yield* walk(el.children)
  }
}

/** geometry rounded to 1/100 px after scaling */
function roundGeometry(el) {
  for (const k of ['x', 'y', 'width', 'height', 'strokeWidth', 'radius', 'borderWidth', 'fontSize'])
    if (typeof el[k] === 'number') el[k] = round2(el[k])
  if (el.shadow)
    for (const k of ['x', 'y', 'blur'])
      if (typeof el.shadow[k] === 'number') el.shadow[k] = round2(el.shadow[k])
}

/** the English name, tags and the i18n tags, read as a static design */
function staticMeta(source, category) {
  const name = source.name.replace(NAME_VIDEO_WORD, '')
  const firstIsCategory =
    VIDEO_TAGS.has(String(source.tags[0]).toLowerCase()) || source.tags[0] === source.category
  const tags = [
    category,
    ...source.tags.filter(
      (tag) => !VIDEO_TAGS.has(tag.toLowerCase()) && tag !== source.category && tag !== category,
    ),
  ]
  const i18n = structuredClone(source.i18n ?? {})
  if (firstIsCategory)
    for (const entry of Object.values(i18n))
      if (
        Array.isArray(entry?.tags) &&
        entry.tags.length === source.tags.length &&
        entry.tags.length > 3
      )
        entry.tags = entry.tags.slice(1)
  return { name, tags: [...new Set(tags)], i18n }
}

/** motion words left in the English metadata, per field */
function motionWords(t) {
  const out = []
  for (const [field, value] of [
    ['name', t.name],
    ['description', t.description],
    ['tags', (t.tags ?? []).join(', ')],
  ]) {
    const words = [
      ...new Set([...String(value ?? '').matchAll(MOTION_WORDS)].map((m) => m[1].toLowerCase())),
    ]
    if (words.length) out.push(`${field}: ${words.join(', ')}`)
  }
  return out
}

/**
 * A video template as a Design template. `exists(id)`: whether a template has that id
 * already (never overwritten). Returns the template, the kept element ids per page (for the
 * translations) and a report, or `skip` (the reason) and the report.
 */
/**
 * @param {any} source
 * @param {{ exists?: (id: string) => boolean }} [opts]
 */
export function convertTemplate(source, { exists = () => false } = {}) {
  let target = TARGETS[source.category]
  if (!target) throw new Error(`${source.id}: not a video template (${source.category})`)
  const skipped = (skip) => ({ skip, report: { from: source.id, skip } })
  // a `video` template that is not 16:9 goes where its size fits, or is left
  if (source.category === 'video' && !sixteenNine(source)) {
    target = BY_SIZE[`${source.width}x${source.height}`]
    if (!target)
      return skipped(`a ${source.width}×${source.height} video fits no Design category yet`)
  }
  const named = [source.id, source.name, ...(source.tags ?? [])].join(' ')
  if (ASSET_PACK.test(named)) return skipped('an asset pack (lower thirds, caption bars, packs)')
  const moments = sceneMoments(source)
  const pages = []
  const reportPages = []
  const droppedPages = []
  const area = source.width * source.height
  /** @type {Set<string>} pages whose source had a transition */
  const withTransition = new Set()
  for (const { index, moment, drawn, starts } of moments) {
    const page = structuredClone(source.pages[index])
    if (page.transition) withTransition.add(page.id)
    for (const key of VIDEO_PAGE_KEYS) delete page[key]
    /** @type {any[]} */
    const dropped = []
    page.elements = staticElements(page.elements, drawn, dropped)
    reportPages.push({ id: page.id, moment, dropped: dropped.map((el) => el.id) })
    // a good page: 2 or more top-level elements (a group is one, as the validator counts
    // them) and nothing large left out
    const lost = dropped.some((el) => (el.width * el.height) / area >= BIG_LOSS)
    if (page.elements.length < 2 || lost) {
      droppedPages.push(page.id)
      continue
    }
    staggerEntrances(page.elements, starts)
    pages.push(page)
  }
  if (!pages.length) return skipped('no good page remains')
  if (presentationLike(source, pages)) {
    target = SLIDES
    pages.forEach((page, i) => {
      if (!DECK_ROLES.has(page.role))
        page.role = i === 0 ? 'title' : i === pages.length - 1 ? 'closing' : 'content'
      if (withTransition.has(page.id)) page.transition = { effect: 'fade', duration: 600 }
    })
  }
  const id = newId(source, target)
  const doc = { width: source.width, height: source.height, pages }
  const scale = target.width ? target.width / source.width : 1
  if (target.width) {
    resizeDocument(
      /** @type {import('../../artboard/src/types.ts').ArtboardDocument} */ (
        /** @type {unknown} */ (doc)
      ),
      target.width,
      target.height,
      true,
    )
    for (const page of pages) for (const el of walk(page.elements)) roundGeometry(el)
  }
  // never a template the validator refuses on size, a page's own height included (Sizes by
  // category); judged before the id, so a taken id never turns a skip into an error
  const size = categorySizeProblem({ category: target.category, ...doc })
  if (size) return skipped(size)
  if (exists(id)) throw new Error(`${id} exists: never overwritten`)
  const meta = staticMeta(source, target.category)
  /** @type {Record<string, any>} */
  const template = { id, from: source.id }
  for (const [key, value] of Object.entries(source)) {
    if (key === 'id' || VIDEO_TEMPLATE_KEYS.includes(key)) continue
    if (key === 'category') template.category = target.category
    else if (key === 'width') template.width = doc.width
    else if (key === 'height') template.height = doc.height
    else if (key === 'pages') template.pages = pages
    else if (key === 'name' || key === 'tags' || key === 'i18n') template[key] = meta[key]
    else if (key === 'description') template.description = designWording(value)
    else if (key === 'motion') {
      if (value?.family) template.motion = { family: value.family }
    } else template[key] = structuredClone(value)
  }
  const keep = new Map(pages.map((p) => [p.id, new Set([...walk(p.elements)].map((el) => el.id))]))
  const small = []
  for (const page of pages)
    for (const el of walk(page.elements))
      if (el.type === 'text' && (el.role || !el.deco) && el.fontSize < SMALL_TEXT)
        small.push({ page: page.id, id: el.id, fontSize: el.fontSize })
  return {
    template,
    keep,
    report: {
      id,
      from: source.id,
      scale,
      pages: reportPages,
      droppedPages,
      entrances: pages.map((p) => [...walk(p.elements)].filter((el) => el.animation).length),
      small,
      motionWords: motionWords(template),
    },
  }
}

/**
 * A translation file of the source for the converted template: keys of left-out elements and
 * the caption cues dropped, `sizes` scaled.
 */
export function convertTranslation(tr, { keep, scale = 1 }) {
  const kept = (key) => {
    const [page, el] = key.split('/')
    return !!keep.get(page)?.has(el)
  }
  /** @type {Record<string, unknown>} */
  const out = {}
  for (const [field, value] of Object.entries(tr)) {
    if (field === 'captions') continue
    if (field === 'source') {
      out.source = Object.fromEntries(
        Object.entries(value).filter(
          ([k]) => !k.startsWith('cue:') && (!k.includes('/') || kept(k)),
        ),
      )
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      const entries = Object.entries(value).filter(([k]) => kept(k))
      out[field] = Object.fromEntries(
        field === 'sizes' ? entries.map(([k, v]) => [k, round2(v * scale)]) : entries,
      )
    } else out[field] = value
  }
  return out
}

/** the on-canvas words: spaced words of 4+ characters (marks included), CJK as character pairs; no numbers */
const wordCache = new WeakMap()
function words(t) {
  let out = wordCache.get(t)
  if (!out) wordCache.set(t, (out = wordsOf(t)))
  return out
}
function wordsOf(t) {
  const out = new Set()
  for (const page of t.pages ?? [])
    for (const el of walk(page.elements ?? [])) {
      if (el.type !== 'text' || typeof el.text !== 'string') continue
      for (const token of el.text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
        // numbers (dates, times, prices) are no likeness
        if (!/\p{L}/u.test(token)) continue
        if (
          /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(token)
        ) {
          const chars = [...token]
          for (let i = 0; i < chars.length - 1; i++) out.add(chars[i] + chars[i + 1])
        } else if ([...token].length >= 4) out.add(token)
      }
    }
  return out
}

/** the pictures a template draws (`src` of its images) */
const pictureCache = new WeakMap()
function pictures(t) {
  let out = pictureCache.get(t)
  if (!out) pictureCache.set(t, (out = picturesOf(t)))
  return out
}
function picturesOf(t) {
  const out = new Set()
  for (const page of t.pages ?? [])
    for (const el of walk(page.elements ?? [])) if (el.type === 'image' && el.src) out.add(el.src)
  return out
}

/** How alike two templates are: the Jaccard share of their on-canvas words and the pictures they share. */
export function similarity(a, b) {
  const wa = words(a)
  const wb = words(b)
  let both = 0
  for (const w of wa) if (wb.has(w)) both++
  const union = wa.size + wb.size - both
  const pa = pictures(a)
  let shared = 0
  for (const p of pictures(b)) if (pa.has(p)) shared++
  return { text: union ? round2(both / union) : 0, pictures: shared }
}

/** the Design categories a converted template is compared with */
export const NEARBY_CATEGORIES = [
  'presentation',
  'vertical-post',
  'youtube-thumbnail',
  'social-post',
  'poster',
  'flyer',
  'announcement',
  'quote',
  'banner',
  'card',
  'invitation',
  'infographic',
  'photo-collage',
]

/**
 * The likely duplicates of a converted template among `candidates`: half its words or more,
 * or a shared picture with 0.3 or more; the closest first.
 */
export function likelyDuplicates(t, candidates) {
  const out = []
  for (const c of candidates) {
    if (c.id === t.id || c.id === t.from) continue
    const s = similarity(t, c)
    if (s.text >= 0.5 || (s.pictures > 0 && s.text >= 0.3))
      out.push({ id: c.id, category: c.category, ...s })
  }
  return out.sort((a, b) => b.text - a.text || b.pictures - a.pictures)
}
