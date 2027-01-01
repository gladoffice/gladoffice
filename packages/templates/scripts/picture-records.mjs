// SPDX-License-Identifier: MIT
/**
 * The image library's records (IMAGES.md, Image library records; docs/spec/stylepick.md,
 * Image library): what the templates say about each picture, the record format of
 * `assets/library.json`, its check, and the browser index built from it. Pure, no Node
 * APIs: the builder (`build-library.mjs`), the validator and the tests share it.
 */
import { foldDiacritics, lexiconBucket } from '../../artboard/src/search/lexicon-shards.mjs'
import {
  PICTURE_MEDIUMS,
  PICTURE_TYPES,
  mediumType,
  ofPictureType,
} from '@gladoffice/platform/picture-mediums.mjs'
import { COLOUR_NAMES } from '@gladoffice/platform/picture-colours.mjs'
import { TEXT_SIDES, subjectSentence } from './picture-measure.mjs'
import { assetName, forEachPictureSource } from './picture-sources.mjs'
import { STYLE_PICTURE_NAME_RE } from './picture-library.mjs'

/** `assets/library.json`'s format. */
export const LIBRARY_VERSION = 1

/** Why a picture is not in the library (`reason`). */
export const LIBRARY_REASONS = Object.freeze([
  'role',
  'decoration',
  'kind',
  'listed',
  'unused',
  'pixel',
])

/** A pixel picture's `origin` (IMAGES.md §11c): browsed and searched, never suggested. */
export const PIXEL_ORIGIN = 'pixel'

/** Manifest kinds that are never library pictures: they are made for one design. */
export const NON_LIBRARY_KINDS = Object.freeze(['texture', 'pattern', 'graphic'])

/** Roles of pictures that are never library pictures. */
export const NON_LIBRARY_ROLES = Object.freeze(['logo', 'icon', 'qr', 'chart', 'video'])

/** The browser index's format (`library/index.json`). */
export const INDEX_VERSION = 3

/** The gzip budget of one keyword shard (IMAGES.md §12): half the index file budget, so a search reads little. */
export const KEYWORD_SHARD_GZIP = 24 * 1024

/** How many files the pictures' texts of one language are in (document-accessibility.md, Part G). */
export const ALT_PARTS = 48

/** Bits of a browser index row's flags. */
export const INDEX_FLAGS = Object.freeze({
  cropSquareTight: 1,
  cutout: 2,
  thumb: 4,
  notSuggested: 8,
  typical: 16,
  // the picture's form, from the manifest's kind (IMAGES.md §12, Type filter); a graphic has none
  photo: 32,
  illustration: 64,
  texture: 128,
  // drawn nearest-neighbour at any size: the record's `pixelated` (IMAGES.md §11c)
  pixelated: 256,
})

/** The form bits of a manifest kind (a texture or a pattern is the form `texture`). */
const FORM_FLAGS = Object.freeze({
  photo: INDEX_FLAGS.photo,
  illustration: INDEX_FLAGS.illustration,
  texture: INDEX_FLAGS.texture,
  pattern: INDEX_FLAGS.texture,
})

/**
 * The form bits of a manifest kind; 0 for a graphic or none.
 * @param {string | undefined} kind
 * @returns {number}
 */
const formFlag = (kind) => /** @type {Record<string, number>} */ (FORM_FLAGS)[kind ?? ''] ?? 0

/** What a picture is (`kind`), in the browser index's order. */
export const PICTURE_KINDS = Object.freeze([
  'picture',
  'texture',
  'pattern',
  'graphic',
  'decoration',
  'logo',
])

/**
 * The colour names a palette maps to (`colours`), in the browser index's order: the
 * libraries' shared list (the SVG asset library's index keeps the same bits).
 */
export { COLOUR_NAMES }

/**
 * How a picture is rendered (`medium`, IMAGES.md §12), in the browser index's order, and the Type
 * filter derived from its form and medium.
 */
export { PICTURE_MEDIUMS, PICTURE_TYPES, mediumType, ofPictureType }

/**
 * The medium a style implies, where stylepick's style data says it plainly (IMAGES.md §12,
 * `medium`): by the style's `category`, else by its id.
 */
const STYLE_MEDIUMS = Object.freeze({
  categories: {
    'painting/oil-acrylic-tempera': 'oil-or-acrylic',
    'drawing/line-drawing': 'ink-or-line-art',
    'drawing/tonal-drawing': 'pencil-or-charcoal',
    'printmaking/relief-print': 'woodcut-or-linocut',
    'printmaking/japanese-woodblock': 'woodcut-or-linocut',
    'printmaking/screen-stencil': 'risograph-or-screenprint',
    'crafts-folk/paper-craft': 'paper-cut-or-collage',
  },
  styles: {
    watercolor: 'watercolour',
    'gouache-flat': 'gouache-or-painted',
    'ink-blot': 'ink-or-line-art',
    'ink-wash': 'ink-or-line-art',
    pixel: 'pixel-art',
    'pixel-8bit': 'pixel-art',
    'flat-vector': 'flat-vector',
    isometric: 'flat-vector',
    monoline: 'flat-vector',
    'grain-vector': 'flat-vector',
    'soft-3d': '3d-render',
    voxel: '3d-render',
    lowpoly: '3d-render',
    'cel-3d': '3d-render',
    'photoreal-cgi': '3d-render',
    'cad-render': '3d-render',
    'early-raytrace': '3d-render',
    'liquid-chrome': '3d-render',
  },
})

/**
 * The medium words a prompt may name (IMAGES.md §12, `medium`): the first one in the prompt
 * gives the picture's medium.
 * @type {readonly (readonly [string, RegExp])[]}
 */
const PROMPT_MEDIUMS = Object.freeze([
  ['watercolour', /\bwater-?colou?rs?\b/gi],
  ['gouache-or-painted', /\bgouache\b/gi],
  [
    'oil-or-acrylic',
    /\b(?:oil|acrylic)[- ]?paint(?:ing|ed|s)?\b|\boils? on (?:canvas|linen|panel)\b/gi,
  ],
  [
    'ink-or-line-art',
    /\b(?:pen[- ]and[- ]ink|ink[- ]wash|ink (?:drawing|illustration|sketch)|line[- ]art|line drawing)s?\b/gi,
  ],
  [
    'pencil-or-charcoal',
    /\b(?:pencil|graphite|charcoal) (?:drawing|sketch|illustration|study)s?\b/gi,
  ],
  [
    'woodcut-or-linocut',
    /\b(?:woodcut|linocut|lino[- ]cut|wood ?block print|block[- ]print|wood engraving)s?\b/gi,
  ],
  [
    'risograph-or-screenprint',
    /\b(?:risograph|riso[- ]print|screen ?print|silk ?screen)(?:s|ed|ing)?\b/gi,
  ],
  ['flat-vector', /\bflat vector\b|\bvector (?:illustration|art|graphic)s?\b/gi],
  ['paper-cut-or-collage', /\b(?:paper[- ]?cut|cut[- ]paper|collage|papercraft|paper craft)s?\b/gi],
  ['pixel-art', /\bpixel[- ]art\b/gi],
  ['3d-render', /\b3d (?:render|rendering|illustration)s?\b|\bcgi\b/gi],
])

/**
 * what a prompt rules out ("no 3D render", "No words, symbols, gradients or 3D rendering"), to
 * the end of its sentence: a list of exclusions runs over commas
 */
const RULED_OUT = /\b(?:no|not|never|avoid(?:ing)?|without)\b[^.;:!?\n]*/gi

/** a prompt's `Avoid:` sections, to the end of their line */
const AVOID_SECTION = /\b(?:style )?avoid:[^\n]*/gi

/** a prompt's `Medium:` section (also `Subject and medium:`), to the end of its line */
const MEDIUM_SECTION = /\bmedium:([^\n]*)/i

/**
 * The part of a prompt that says how the picture is made: without its `Avoid:` sections, then
 * its `Medium:` section where it has one, else all of it; either way without what it rules out.
 */
function mediumText(prompt = '') {
  const kept = prompt.replace(AVOID_SECTION, ' ')
  return (MEDIUM_SECTION.exec(kept)?.[1] ?? kept).replace(RULED_OUT, ' ')
}

/**
 * The medium the rules give an illustration (IMAGES.md §12, `medium`; a photo, texture, pattern
 * or graphic gets none: its kind says what it is): an `.svg` file is `flat-vector`; a style
 * sample takes its style's (`styleMediums`, style id → medium) when it has one; else the medium
 * word the prompt names first. Only the prompt's `Medium:` section counts where it has one, and
 * never its `Avoid:` sections or what it rules out ("no 3D render"). Undefined when none
 * applies.
 * @param {string} name
 * @param {{ kind?: string, prompt?: string, origin?: string }} asset
 * @param {Record<string, string>} [styleMediums]
 * @returns {string | undefined}
 */
export function ruleMedium(name, asset, styleMediums = {}) {
  if (asset.kind !== 'illustration') return undefined
  if (name.toLowerCase().endsWith('.svg')) return 'flat-vector'
  const style = STYLE_PICTURE_NAME_RE.exec(name)?.[1]
  if (style && styleMediums[style]) return styleMediums[style]
  const prompt = mediumText(asset.prompt)
  let found
  let at = Infinity
  for (const [medium, words] of PROMPT_MEDIUMS)
    for (const match of prompt.matchAll(words))
      if (match.index < at) {
        at = match.index
        found = medium
      }
  return found
}

/**
 * Each style's medium (style id → medium) from stylepick's style data (`data/styles.json`)
 * by `STYLE_MEDIUMS`; styles it does not name have none.
 * @param {Iterable<{ id: string, category?: string }>} styles
 */
export function styleMediumsOf(styles) {
  /** @type {Record<string, string>} */
  const out = {}
  for (const { id, category } of styles) {
    const medium =
      /** @type {Record<string, string>} */ (STYLE_MEDIUMS.styles)[id] ??
      /** @type {Record<string, string>} */ (STYLE_MEDIUMS.categories)[category ?? '']
    if (medium) out[id] = medium
  }
  return out
}

/** The shards of the pictures that are not suggested: `extra-1`, `extra-2`… */
export const EXTRA_SHARD = 'extra'

/** The shard of pictures without a catalogue style. */
export const OTHER_SHARD = 'other'

const HEX = /^#[0-9A-F]{6}$/

/**
 * How the templates use each `asset:` picture (images, page backgrounds and fills): its roles (`''` for none), decoration
 * kinds, the templates' `styles` (the picker's styles only: a template's `looks` never
 * reach the library; template-semantics.md, Styles and looks) and the number of templates.
 * @param {Iterable<{ id: string, styles?: string[], pages: { elements: any[] }[] }>} templates
 * @returns {Map<string, { roles: Set<string>, decos: Set<string>, styles: Set<string>, templates: Set<string> }>}
 */
export function pictureUses(templates) {
  const uses = new Map()
  for (const template of templates)
    forEachPictureSource(template, ({ field, holder, element }) => {
      const name = assetName(holder.src)
      if (name === undefined) return
      let use = uses.get(name)
      if (!use)
        uses.set(
          name,
          (use = { roles: new Set(), decos: new Set(), styles: new Set(), templates: new Set() }),
        )
      // a background or fill is no element's picture: it has no role
      use.roles.add(field === 'image' ? (element?.role ?? '') : '')
      if (element?.deco) use.decos.add(element.deco)
      for (const style of template.styles ?? []) use.styles.add(style)
      use.templates.add(template.id)
    })
  return uses
}

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * The fields of a picture's record that come from the manifest and the templates, not
 * from its pixels: `styles`, `subjectSentence`, `subject`, `flags`, `thumb`, and
 * `library: false` with a `reason` for a picture the library leaves out.
 * @param {string} name
 * @param {Record<string, any>} asset its manifest record
 * @param {ReturnType<typeof pictureUses> extends Map<string, infer U> ? U | undefined : never} use
 * @param {{ listed?: Record<string, string>, subjects?: Record<string, string>, subjectOf?: (sentence: string | undefined, name: string) => string | undefined, concepts?: Parameters<typeof keywordsOf>[1], mediums?: Record<string, string>, styleMediums?: Record<string, string> }} [sources]
 */
export function derivedFields(name, asset, use, sources = {}) {
  const own = asset.origin === 'stylepick'
  // a typical picture (IMAGES.md §11a): made for no template, always in the library
  const typical = asset.origin === 'typical'
  // a pixel picture (IMAGES.md §11c): its name and tags like a typical picture's, never suggested
  const pixel = asset.origin === PIXEL_ORIGIN
  const described = typical || pixel
  const styles = own ? [...(asset.styles ?? [])] : [...(use?.styles ?? [])].sort(byCodePoint)
  const sentence =
    subjectSentence(asset.prompt) ??
    (described ? asset.description?.trim().replace(/\.$/, '') || undefined : undefined)
  // the subject the picture is labelled with (stylepick's data/picture-subjects.json), else
  // a typical picture's main subject, else one its sentence or description names
  // (keywords), else a style picture's own
  const subject =
    sources.subjects?.[name] ??
    (typical ? asset.subjects?.[0] : undefined) ??
    sources.subjectOf?.(sentence ?? asset.description, name) ??
    (own ? asset.subject : undefined)
  const out = { styles }
  if (sentence) out.subjectSentence = sentence
  if (subject) out.subject = subject
  if (asset.flags?.length) out.flags = [...asset.flags]
  if (asset.thumb) out.thumb = true
  if (asset.pixelated === true) out.pixelated = true
  const reason = pixel
    ? PIXEL_ORIGIN
    : !own && !typical
      ? exclusion(name, asset, use, sources.listed)
      : undefined
  if (reason) {
    out.library = false
    out.reason = reason
  }
  out.kind = kindOf(asset, reason)
  out.orientation = orientationOf(asset.width / asset.height)
  // a typical picture adds the concepts of its tags and, for English searches until the
  // lexicon has them, the tags themselves (IMAGES.md §11a)
  const tags = described ? (asset.tags ?? []) : []
  const concepts = sources.concepts
  const keywords = concepts
    ? [...new Set([...[sentence, ...tags].flatMap((text) => keywordsOf(text, concepts)), ...tags])]
    : []
  if (keywords.length) out.keywords = keywords
  // how it is made: the manifest's, else a reviewed label, else the rules (IMAGES.md §12)
  // a cut-out (IMAGES.md §13) is made as its original: the original's reviewed label too
  const medium =
    asset.medium ??
    sources.mediums?.[name] ??
    (typeof asset.derivedFrom === 'string' ? sources.mediums?.[asset.derivedFrom] : undefined) ??
    ruleMedium(name, asset, sources.styleMediums)
  if (medium) out.medium = medium
  return out
}

/**
 * What a picture is (IMAGES.md §12, Every picture is in the library): by why the library
 * does not suggest it, else by its manifest kind; a picture of a subject otherwise.
 */
function kindOf(asset, reason) {
  if (reason === 'decoration' || reason === 'listed') return 'decoration'
  if (reason === 'role') return 'logo'
  return NON_LIBRARY_KINDS.includes(asset.kind) ? asset.kind : 'picture'
}

/**
 * `landscape` above 1.1, `portrait` below 0.9, else `square`, by the aspect to two decimals
 * (as the browser index keeps it, so a row gives the record's orientation)
 */
export function orientationOf(aspect) {
  const hundredths = Math.round(aspect * 100)
  return hundredths > 110 ? 'landscape' : hundredths < 90 ? 'portrait' : 'square'
}

/**
 * The colour names of a palette (IMAGES.md §12): each colour by its hue and lightness, most
 * area first, each name once.
 * @param {string[]} palette `#RRGGBB` colours
 */
export function colourNames(palette) {
  const out = []
  for (const hex of palette) {
    const name = colourName(hex)
    if (name && !out.includes(name)) out.push(name)
  }
  return out
}

/** one `#RRGGBB` colour's name */
export function colourName(hex) {
  if (!HEX.test(hex)) return undefined
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const chroma = max - min
  const light = (max + min) / 2
  // greys: little colour, named by lightness
  if (chroma < 0.12 || (chroma < 0.2 && (light < 0.2 || light > 0.85)))
    return light < 0.2 ? 'black' : light > 0.85 ? 'white' : 'grey'
  if (light < 0.1) return 'black'
  let hue =
    max === r ? ((g - b) / chroma) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
  hue = (hue * 60 + 360) % 360
  const saturation = chroma / (1 - Math.abs(2 * light - 1))
  // dark or dull reds, oranges and yellows are browns
  if (hue >= 10 && hue < 50 && (light < 0.4 || (saturation < 0.45 && light < 0.7))) return 'brown'
  if (hue >= 345 || hue < 15) return light > 0.75 ? 'pink' : 'red'
  if (hue < 40) return 'orange'
  if (hue < 68) return 'yellow'
  if (hue < 165) return 'green'
  if (hue < 195) return 'teal'
  if (hue < 250) return 'blue'
  if (hue < 290) return 'purple'
  return 'pink'
}

/**
 * The template search lexicon's English concepts (`lexicon/concepts.json`) as the keyword
 * matcher takes them: the set and its longest concept in words.
 * @param {Iterable<string>} list
 */
export function conceptSet(list) {
  const set = new Set([...list].map((c) => c.toLowerCase()))
  let longest = 1
  for (const c of set) longest = Math.max(longest, c.split(' ').length)
  return { set, longest }
}

/** a plural's singular forms to try: cups → cup, boxes → box, berries → berry */
const singulars = (word) =>
  word.length < 4 || !word.endsWith('s') || word.endsWith('ss')
    ? []
    : [
        ...(word.endsWith('ies') ? [`${word.slice(0, -3)}y`] : []),
        ...(word.endsWith('es') ? [word.slice(0, -2)] : []),
        word.slice(0, -1),
      ]

/**
 * The keywords of a subject sentence (IMAGES.md §12): its words and phrases that are
 * concepts of the lexicon, the longest phrase first at each word, a plural as its singular
 * when only that is a concept, each once, in the sentence's order.
 * @param {string | undefined} sentence
 * @param {{ set: Set<string>, longest: number }} concepts
 */
export function keywordsOf(sentence, concepts) {
  if (!sentence) return []
  const words = sentence.toLowerCase().match(/[\p{L}\p{N}]+(?:[-'][\p{L}\p{N}]+)*/gu) ?? []
  const out = []
  const add = (keyword) => out.includes(keyword) || out.push(keyword)
  for (let i = 0; i < words.length;) {
    let taken = 0
    for (let n = Math.min(concepts.longest, words.length - i); n >= 2 && !taken; n--) {
      const phrase = words.slice(i, i + n).join(' ')
      if (concepts.set.has(phrase)) {
        add(phrase)
        taken = n
      }
    }
    if (!taken) {
      const word = words[i]
      const found = [word, ...singulars(word)].find((w) => concepts.set.has(w))
      if (found) add(found)
      taken = 1
    }
    i += taken
  }
  return out
}

/** why a template picture is not in the library, or undefined */
function exclusion(name, asset, use, listed) {
  if (listed?.[name]) return 'listed'
  if (NON_LIBRARY_KINDS.includes(asset.kind)) return 'kind'
  if (!use) return 'unused'
  if ([...use.roles].some((role) => NON_LIBRARY_ROLES.includes(role))) return 'role'
  if (use.decos.size) return 'decoration'
  if (!use.roles.has('picture')) return 'role'
  return undefined
}

/**
 * One record of `assets/library.json`: the picture's hash and bytes, what was measured
 * (`aspect`, `palette`, `textSide`, `cutout`) and the derived fields, keys in a fixed order.
 */
export function libraryRecord({ sha256, bytes, width, height }, measured, derived) {
  const record = {
    sha256,
    bytes,
    aspect: Math.round((width / height) * 1000) / 1000,
    palette: measured.palette,
    textSide: measured.textSide,
  }
  if (measured.cutout) record.cutout = true
  return { ...record, ...derived, ...measuredFields(measured) }
}

/** The fields derived from the measurements: `colours` and `copySpace`. */
export function measuredFields({ palette, textSide }) {
  return { colours: colourNames(palette), ...(textSide !== 'none' ? { copySpace: true } : {}) }
}

/** The measured part of a record, to carry over when the picture has not changed. */
export const measuredOf = (record) => ({
  palette: record.palette,
  textSide: record.textSide,
  cutout: !!record.cutout,
})

/**
 * `assets/library.json` as text: one record per line, pictures in code-point order, so
 * a delivery adds lines and a changed picture changes one.
 * @param {{ measure: number, pictures: Record<string, object> }} library
 */
export function serializeLibrary({ measure, pictures }) {
  const names = Object.keys(pictures).sort(byCodePoint)
  const lines = names.map(
    (name, i) =>
      `    ${JSON.stringify(name)}: ${JSON.stringify(pictures[name])}${i < names.length - 1 ? ',' : ''}`,
  )
  return `{\n  "version": ${LIBRARY_VERSION},\n  "measure": ${measure},\n  "pictures": {\n${lines.join('\n')}\n  }\n}\n`
}

/**
 * `assets/library-exclude.json` as text: one picture per line, in code-point order.
 * @param {Record<string, string>} listed name → why
 */
export function serializeExclusions(listed) {
  const names = Object.keys(listed).sort(byCodePoint)
  return `{\n${names.map((n) => `  ${JSON.stringify(n)}: ${JSON.stringify(listed[n])}`).join(',\n')}\n}\n`
}

/** Whether a picture is in the library. */
export const inLibrary = (record) => record.library !== false

/**
 * Whether a template picture (`asset:<name>`) is a cut-out by the library's flags: the 2.5D
 * photo's depths come from it (docs/spec/motion.md, 9.7; artboard `cutoutDepths`).
 * @param {{ pictures: Record<string, { cutout?: boolean }> }} library
 */
export const libraryCutout = (library) => (src) =>
  typeof src === 'string' &&
  src.startsWith('asset:') &&
  library.pictures[src.slice('asset:'.length)]?.cutout === true

/**
 * Problems of `assets/library.json` against the manifest and the templates: a picture
 * without a record, a record without a picture, a record whose picture changed (bytes or
 * size) or whose derived fields are out of date, and malformed measurements.
 * @param {Record<string, any>} manifest the manifest's `assets`
 * @param {{ version: number, measure: number, pictures: Record<string, any> }} library
 * @param {ReturnType<typeof pictureUses>} uses
 * @param {{ measure: number, listed?: Record<string, string>, subjects?: Record<string, string>, subjectOf?: (sentence: string | undefined, name: string) => string | undefined, mediums?: Record<string, string>, styleMediums?: Record<string, string> }} options
 */
export function checkLibrary(manifest, library, uses, options) {
  const errors = []
  const run = 'run node scripts/build-library.mjs'
  if (library.version !== LIBRARY_VERSION)
    return [`assets/library.json: version must be ${LIBRARY_VERSION}`]
  if (library.measure !== options.measure)
    return [
      `assets/library.json: measured with method ${library.measure}, now ${options.measure}: ${run}`,
    ]
  const pictures = library.pictures ?? {}
  for (const name of Object.keys(manifest))
    if (!pictures[name]) errors.push(`picture "${name}" has no library record: ${run}`)
  // the reviewed medium labels (assets/picture-mediums.json) name pictures and known mediums
  for (const [name, medium] of Object.entries(options.mediums ?? {})) {
    if (!manifest[name]) errors.push(`assets/picture-mediums.json: no such picture "${name}"`)
    if (!(/** @type {readonly string[]} */ (PICTURE_MEDIUMS).includes(medium)))
      errors.push(`assets/picture-mediums.json: "${name}" has unknown medium "${medium}"`)
  }
  for (const [name, record] of Object.entries(pictures)) {
    const asset = manifest[name]
    const at = (message) => errors.push(`library record "${name}": ${message}`)
    if (!asset) {
      at(`no such picture in assets/manifest.json: ${run}`)
      continue
    }
    if (record.bytes !== asset.bytes) at(`the picture changed (bytes): ${run}`)
    if (!/^[0-9a-f]{64}$/.test(record.sha256 ?? '')) at('sha256 required')
    const aspect = Math.round((asset.width / asset.height) * 1000) / 1000
    if (record.aspect !== aspect) at(`aspect ${record.aspect} ≠ ${aspect} from its size: ${run}`)
    if (!Array.isArray(record.palette) || !record.palette.every((c) => HEX.test(c)))
      at('palette must be a list of #RRGGBB colours')
    if (!TEXT_SIDES.includes(record.textSide)) at(`textSide must be one of ${TEXT_SIDES.join('|')}`)
    if (record.cutout !== undefined && record.cutout !== true) at('cutout is true or absent')
    if (record.reason !== undefined && !LIBRARY_REASONS.includes(record.reason))
      at(`reason must be one of ${LIBRARY_REASONS.join('|')}`)
    const derived = derivedFields(name, asset, uses.get(name), options)
    for (const key of [
      'styles',
      'subjectSentence',
      'subject',
      'flags',
      'thumb',
      'pixelated',
      'library',
      'reason',
      'kind',
      'orientation',
      'keywords',
      'medium',
    ])
      if (JSON.stringify(record[key]) !== JSON.stringify(derived[key]))
        at(`${key} is out of date with the templates and the manifest: ${run}`)
    if (record.medium !== undefined && !PICTURE_MEDIUMS.includes(record.medium))
      at(`medium must be one of ${PICTURE_MEDIUMS.join('|')}`)
    // the manifest's own medium, when present, is one of the ids ("" or null is no medium)
    if (Object.hasOwn(asset, 'medium') && !PICTURE_MEDIUMS.includes(asset.medium))
      at(`the manifest's medium must be one of ${PICTURE_MEDIUMS.join('|')}`)
    const fromMeasure = measuredFields(record)
    for (const key of ['colours', 'copySpace'])
      if (JSON.stringify(record[key]) !== JSON.stringify(fromMeasure[key]))
        at(`${key} is out of date with the measurements: ${run}`)
  }
  return errors
}

/**
 * The browser picture index (IMAGES.md, Image library records › Browser index): every
 * picture. `index.json` lists the catalogue styles in order with the shard of each, the
 * shards (`shards`, the style groups and `other`) with the files of each (`parts`), the
 * shards of the pictures that are not suggested (`extra`), the text sides, the subjects with
 * their similar subjects (`similar`, positions in `subjects`), the kinds and the colour names;
 * the keywords are a token index in `keywords-<n>.json` (`keywordShards`; only a search reads
 * them). Each shard file is a list of rows
 * `[name, styles, aspect × 100, textSide, flags, subject, kind, colours, keywords, uses, day, medium]`
 * (styles, text side, subject (-1 for none) and kind as positions in the index's lists,
 * keywords as positions in the keyword list (every keyword once, in code-point order), flags as `INDEX_FLAGS` bits, colours as bits in the order of `colours`; for the
 * browse order (docs/spec/libraries.md, 8) how many templates use the picture (`uses`, by
 * name) and its import day as a position in `days`, the manifest's `createdAt` dates newest
 * first, -1 for none; `typical` from the manifest's `origin` and the form bits from its `kind`; the medium as a position in
 * `mediums`, -1 for none). A suggested
 * picture is in the shard of each group its styles are in, one without a catalogue style in
 * `other`; the pictures that are not suggested are only in `extra-1`, `extra-2`…, in name
 * order. Beside each shard file, `<file>.text.json` lists its rows' subject sentences ('' for
 * none). With `size` (gzip bytes of a text) and `budget`, a shard whose file or sentence
 * file is over the budget is split in name order: `<group>.json`, `<group>-2.json`…
 * @param {Record<string, any>} pictures `assets/library.json`'s pictures
 * @param {{ id: string, group: string }[]} styles the catalogue styles (`styles/styles.json`, byeskills ones)
 * @param {(subject: string) => string[]} [similarSubjects]
 * @param {{ size?: (text: string) => number, budget?: number, keywordBudget?: number, uses?: Map<string, number>, manifest?: Record<string, { createdAt?: string, origin?: string, kind?: string }> }} [options]
 * @returns {Record<string, unknown>} file name → content
 */
export function libraryIndex(pictures, styles, similarSubjects, options = {}) {
  const assets = options.manifest ?? {}
  const days = [
    ...new Set(Object.keys(pictures).flatMap((name) => assets[name]?.createdAt ?? [])),
  ].sort((a, b) => byCodePoint(b, a))
  const dayAt = new Map(days.map((day, i) => [day, i]))
  const ids = styles.map((s) => s.id)
  const position = new Map(ids.map((id, i) => [id, i]))
  const shards = [...new Set(styles.map((s) => s.group))].sort(byCodePoint)
  shards.push(OTHER_SHARD)
  const shardOf = new Map(styles.map((s) => [s.id, shards.indexOf(s.group)]))
  const records = Object.values(pictures)
  const subjects = [...new Set(records.flatMap((r) => (r.subject ? [r.subject] : [])))].sort(
    byCodePoint,
  )
  const keywords = [...new Set(records.flatMap((r) => r.keywords ?? []))].sort(byCodePoint)
  const keywordAt = new Map(keywords.map((k, i) => [k, i]))
  /** @type {{ row: unknown[], text: string }[][]} */
  const rows = shards.map(() => [])
  /** @type {{ row: unknown[], text: string }[]} */
  const extra = []
  for (const name of Object.keys(pictures).sort(byCodePoint)) {
    const record = pictures[name]
    const own = record.styles.filter((id) => position.has(id))
    const suggested = inLibrary(record)
    const flags =
      (record.flags?.includes('crop-square-tight') ? INDEX_FLAGS.cropSquareTight : 0) |
      (record.cutout ? INDEX_FLAGS.cutout : 0) |
      (record.thumb ? INDEX_FLAGS.thumb : 0) |
      (suggested ? 0 : INDEX_FLAGS.notSuggested) |
      (assets[name]?.origin === 'typical' ? INDEX_FLAGS.typical : 0) |
      formFlag(assets[name]?.kind) |
      (record.pixelated ? INDEX_FLAGS.pixelated : 0)
    const colours = (record.colours ?? colourNames(record.palette)).reduce(
      (bits, colour) => bits | (1 << COLOUR_NAMES.indexOf(colour)),
      0,
    )
    const row = [
      name,
      own.map((id) => position.get(id)),
      Math.round(record.aspect * 100),
      TEXT_SIDES.indexOf(record.textSide),
      flags,
      record.subject ? subjects.indexOf(record.subject) : -1,
      PICTURE_KINDS.indexOf(record.kind ?? 'picture'),
      colours,
      (record.keywords ?? []).map((k) => keywordAt.get(k)),
      options.uses?.get(name) ?? 0,
      dayAt.get(assets[name]?.createdAt ?? '') ?? -1,
      record.medium ? PICTURE_MEDIUMS.indexOf(record.medium) : -1,
    ]
    const entry = { row, text: record.subjectSentence ?? '' }
    if (!suggested) {
      extra.push(entry)
      continue
    }
    const homes = own.length ? [...new Set(own.map((id) => shardOf.get(id)))] : [shards.length - 1]
    for (const shard of homes) rows[shard].push(entry)
  }
  /** @type {Record<string, unknown>} */
  const files = {}
  const write = (stem, list) => {
    files[`${stem}.json`] = list.map((e) => e.row)
    files[`${stem}.text.json`] = list.map((e) => e.text)
  }
  const parts = shards.map((shard, i) =>
    splitRows(rows[i], options).map((list, n) => {
      const stem = n ? `${shard}-${n + 1}` : shard
      write(stem, list)
      return stem
    }),
  )
  const extras = (extra.length ? splitRows(extra, options) : []).map((list, n) => {
    const stem = `${EXTRA_SHARD}-${n + 1}`
    write(stem, list)
    return stem
  })
  const keywordFiles = keywordShards(keywords, options)
  return {
    'index.json': {
      version: INDEX_VERSION,
      sides: TEXT_SIDES,
      styles: ids,
      shard: ids.map((id) => shardOf.get(id)),
      shards,
      parts,
      extra: extras,
      subjects,
      similar: subjects.map((subject) =>
        (similarSubjects?.(subject) ?? [])
          .map((id) => subjects.indexOf(id))
          .filter((at) => at >= 0),
      ),
      kinds: PICTURE_KINDS,
      colours: COLOUR_NAMES,
      mediums: PICTURE_MEDIUMS,
      days,
      keywordShards: keywordFiles.length,
    },
    // the keywords the rows name by position: a token index in hashed shards, read by a search
    ...Object.fromEntries(keywordFiles.map((shard, n) => [`keywords-${n}.json`, shard])),
    ...files,
  }
}

/**
 * The keyword token index (IMAGES.md §12, Browser index): every keyword folded and each word
 * of a multi-word one, mapped to the positions in `keywords` of the keywords it stands for (one
 * number, or rising positions each after the first as its distance from the one before), in
 * as few shards by `lexiconBucket` as keep each within `keywordBudget` gzip (one without `size`),
 * measured as the file is written, with its closing newline.
 * @param {string[]} keywords
 * @param {{ size?: (text: string) => number, keywordBudget?: number }} options
 * @returns {Record<string, number | number[]>[]}
 */
function keywordShards(keywords, { size, keywordBudget = KEYWORD_SHARD_GZIP }) {
  /** @type {Map<string, number[]>} */
  const tokens = new Map()
  keywords.forEach((keyword, id) => {
    const folded = foldDiacritics(keyword.toLowerCase())
    for (const token of new Set([folded, ...folded.split(' ')])) {
      const ids = tokens.get(token)
      if (ids) ids.push(id)
      else tokens.set(token, [id])
    }
  })
  const sorted = [...tokens].sort(([a], [b]) => byCodePoint(a, b))
  for (let count = 1; ; count++) {
    /** @type {Record<string, number | number[]>[]} */
    const shards = Array.from({ length: count }, () => ({}))
    for (const [token, ids] of sorted)
      shards[lexiconBucket(token, count)][token] =
        ids.length === 1 ? ids[0] : ids.map((id, i) => (i ? id - ids[i - 1] : id))
    if (!size || shards.every((shard) => size(`${JSON.stringify(shard)}\n`) <= keywordBudget))
      return shards
  }
}

/**
 * A shard's entries in as few parts of equal length (in order) as keep each part's rows and
 * sentences within the budget; one part without `size`.
 */
/**
 * @param {{ row: unknown[], text: string }[]} entries
 * @param {{ size?: (text: string) => number, budget?: number }} options
 */
function splitRows(entries, { size, budget = Infinity }) {
  for (let count = 1; ; count++) {
    const length = Math.ceil(entries.length / count)
    const parts = Array.from({ length: count }, (_, i) =>
      entries.slice(i * length, (i + 1) * length),
    )
    const fits = (list) =>
      /** @type {(text: string) => number} */ (size)(JSON.stringify(list.map((e) => e.row))) <=
        budget &&
      /** @type {(text: string) => number} */ (size)(JSON.stringify(list.map((e) => e.text))) <=
        budget
    if (!size || length <= 1 || parts.every(fits)) return parts
  }
}

/**
 * The names the library browser shows (image-editor.md, Image library), one file per
 * interface language, `names.<lang>.json`: the subject groups (id → name) and, in the
 * index's order, the subjects' and the styles' names. Existing names only, English where a
 * language has none.
 * @param {{ subjects: string[], styles: string[] }} head `index.json`
 * @param {{ groups: { id: string, name: Record<string, string>, subjects: { id: string, name: Record<string, string> }[] }[] }} subjectData stylepick's `data/subjects.json`
 * @param {Record<string, Record<string, string>>} styleNames language → style id → name
 * @param {readonly string[]} langs
 * @param {(lang: string, name: string) => string | undefined} [generated] a name of a language the data does not hold (zh-TW from zh)
 * @returns {Record<string, unknown>} file name → content
 */
export function libraryNames(head, subjectData, styleNames, langs, generated) {
  const subjectNames = new Map(
    subjectData.groups.flatMap((g) => g.subjects.map((s) => [s.id, s.name])),
  )
  /** @type {Record<string, unknown>} */
  const files = {}
  for (const lang of langs) {
    const name = (names, fallback) =>
      names?.[lang] ?? (generated && generated(lang, names?.zh ?? '')) ?? names?.en ?? fallback
    files[`names.${lang}.json`] = {
      groups: Object.fromEntries(subjectData.groups.map((g) => [g.id, name(g.name, g.id)])),
      subjects: head.subjects.map((id) => name(subjectNames.get(id), id)),
      styles: head.styles.map((id) =>
        name(
          Object.fromEntries(
            Object.entries(styleNames).flatMap(([l, table]) => (table[id] ? [[l, table[id]]] : [])),
          ),
          id,
        ),
      ),
    }
  }
  return files
}
