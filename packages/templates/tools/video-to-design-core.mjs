// SPDX-License-Identifier: MIT
/**
 * Static designs from video templates (docs/spec/template-semantics.md, Static designs from
 * video templates): each scene at the moment its composition is complete, without motion,
 * time, sound or captions, as a Vertical Post (9:16) or a YouTube Thumbnail (16:9, scaled
 * to 1280 × 720). Pure: the tool (`video-to-design.mjs`) reads and writes the files.
 * Node needs `./lib/ts-imports.mjs` loaded before this module (it imports the editor's
 * TypeScript).
 */
import { sampleTimeline } from '../../artboard/src/animation/sample.ts'
import { planVideo } from '../../artboard/src/export/video/plan.ts'
import { resizeDocument } from '../../artboard/src/utils/resize.ts'
import { lastArrival } from '../../artboard/src/video/motion-check.ts'
import { filmOf } from '../../artboard/src/video/motion-film.ts'
import { leaving } from '../../artboard/src/video/motion-steps.ts'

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

/** what only a video has, by level */
const VIDEO_TEMPLATE_KEYS = ['motion', 'film', 'audio', 'captions']
const VIDEO_PAGE_KEYS = [
  'advanceAfter',
  'duration',
  'transition',
  'transitionSound',
  'camera',
  'notes',
]
const VIDEO_ELEMENT_KEYS = ['animation', 'animations', 'time', 'depth', 'camera']
/** element types a static design leaves out */
const VIDEO_ELEMENT_TYPES = new Set(['model3d'])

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
const NAME_VIDEO_WORD = /\s+(?:reel|video|clip|story|shorts?)$/i
/** motion words in English metadata, listed for the translators' pass */
const MOTION_WORDS =
  /\b(animated|animation|motion|sequence|scenes?|frames?|plays?|playing|moves?|moving|reveals?|reels?|videos?|clips?|beats?|intro|outro|loops?)\b/gi
/** a leave in a scene's last this many ms is its way out (an outro), not a burst */
const OUTRO = 1000
/** reading text below this many px is reported */
const SMALL_TEXT = 14

const round2 = (v) => Math.round(v * 100) / 100

/** The converted template's id: the target prefix and the source id without its own. */
export function newId(source) {
  const target = TARGETS[source.category]
  if (!target) throw new Error(`${source.id}: not a video template (${source.category})`)
  const rest = source.id.startsWith(target.from) ? source.id.slice(target.from.length) : source.id
  return target.prefix + rest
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
    /** @type {Map<string, boolean>} element id → drawn at the moment */
    const drawn = new Map()
    for (const [key, st] of states) {
      const id = key.split('#')[0]
      drawn.set(id, (drawn.get(id) ?? false) || (st.visible && !st.out))
    }
    return { index: scene.index, moment, drawn }
  })
}

/** the elements drawn at the moment, without their motion (in place on a copy) */
function staticElements(elements, drawn, dropped) {
  const out = []
  for (const el of elements) {
    if (VIDEO_ELEMENT_TYPES.has(el.type) || drawn.get(el.id) === false) {
      dropped.push(el.id)
      continue
    }
    for (const key of VIDEO_ELEMENT_KEYS) delete el[key]
    if (el.type === 'group') el.children = staticElements(el.children, drawn, dropped)
    out.push(el)
  }
  return out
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
 * A video template as a static Design template. `exists(id)`: whether a template has that
 * id already (never overwritten). Returns the template, the kept element ids per page (for
 * the translations) and a report.
 */
/**
 * @param {any} source
 * @param {{ exists?: (id: string) => boolean }} [opts]
 */
export function convertTemplate(source, { exists = () => false } = {}) {
  const target = TARGETS[source.category]
  if (!target) throw new Error(`${source.id}: not a video template (${source.category})`)
  const id = newId(source)
  if (exists(id)) throw new Error(`${id} exists: never overwritten`)
  const moments = sceneMoments(source)
  const pages = []
  const reportPages = []
  for (const { index, moment, drawn } of moments) {
    const page = structuredClone(source.pages[index])
    for (const key of VIDEO_PAGE_KEYS) delete page[key]
    const dropped = []
    page.elements = staticElements(page.elements, drawn, dropped)
    pages.push(page)
    reportPages.push({ id: page.id, moment, dropped })
  }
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
    else template[key] = structuredClone(value)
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
function words(t) {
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
function pictures(t) {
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
