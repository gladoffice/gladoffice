// SPDX-License-Identifier: MIT
/**
 * Template text translations (docs/spec/template-semantics.md, Translations): applying
 * a translation, its shard, which texts carry language, and the font table. Plain
 * JavaScript without Node APIs: the loader in src/index.ts, the build script and
 * tools/translations.mjs share it, so the tool checks exactly what the app shows.
 */

import { hasLibraryAlt } from '../../artboard/src/template-rules/library-alt.mjs'
import { describePictures } from '../../artboard/src/template-rules/picture-sources.mjs'
import { detectTemplateLanguage } from './detect-lang.mjs'
import { idHash } from './shards.mjs'
import {
  FONT_MAP,
  LATIN_LANGS,
  mapFont,
  needsFont,
} from '../../artboard/src/template-rules/translation-fonts.mjs'

export { FONT_MAP, LATIN_LANGS, mapFont, needsFont }

/** Languages translators write; zh-TW is generated from zh. */
export const TRANSLATED_LANGS = ['en', 'fr', 'zh', 'es', 'ja', 'ko']
/** Languages a reader can get a translation in. */
export const READER_LANGS = ['en', 'fr', 'zh', 'zh-TW', 'es', 'ja', 'ko']
/**
 * Reader languages whose template names live in their own small catalogue files,
 * `catalog/<category>.<lang>.json` (English is the name itself; French and Chinese are
 * in the metadata's `i18n`).
 */
export const CATALOGUE_NAME_LANGS = ['zh-TW', 'es', 'ja', 'ko']

/** How many shards each language's translations are packed into. */
export const SHARDS = 256

/** The translation shard of a template id: two hex digits of its 32-bit FNV-1a hash. */
export function shardOf(id) {
  return (idHash(id) % SHARDS).toString(16).padStart(2, '0')
}

/** A cell in another text: each line takes the look its paragraph's runs share. */
function setCell(table, cell, text, family, weights) {
  const old = cell.paragraphs ?? []
  cell.text = text
  cell.paragraphs = text.split('\n').map((line, i) => {
    const { runs = [], ...props } = old[Math.min(i, old.length - 1)] ?? {}
    const run = Object.fromEntries(
      Object.entries(runs[0] ?? {}).filter(([k, v]) => runs.every((r) => r[k] === v)),
    )
    if (family) run.fontFamily = family
    if (family && weights?.length)
      run.fontWeight = drawnWeight(run.fontWeight ?? table.fontWeight ?? 400, weights)
    return { ...props, runs: [{ ...run, text: line }] }
  })
}

/** A table's cells: each as a text box (its words, font and room) and how to set it. */
function tableWords(table) {
  const room = (sizes, at, span = 1) =>
    sizes.slice(at, at + span).reduce((sum, size) => sum + size, -2 * table.padding)
  const heights = table.rows.map((row) => row.height)
  return table.rows.flatMap((row, r) =>
    row.cells.map((cell, c) => {
      const run = cell.paragraphs?.[0]?.runs?.[0]
      const el = {
        role: 'cell',
        text: cell.merged ? '' : cell.text,
        fontFamily: run?.fontFamily ?? table.fontFamily,
        fontSize: run?.fontSize ?? table.fontSize,
        lineHeight: table.lineHeight,
        letterSpacing: table.letterSpacing,
        width: room(table.columns, c, cell.colSpan),
        height: room(heights, r, cell.rowSpan),
      }
      return { el, set: (...to) => setCell(table, cell, ...to) }
    }),
  )
}

/** A chart's words (categories, series names, titles), as tableWords; one font for all. */
function chartWords({ chart, width }) {
  const fontSize = chart.fontSize ?? 20
  const slots = [
    ...chart.categories.map((_, i) => [chart.categories, i, width / chart.categories.length]),
    ...chart.series.map((series) => [series, 'name', width]),
    [chart, 'title', width],
    ...['category', 'value'].map((axis) => [chart.axisTitles ?? {}, axis, width]),
  ]
  return slots.map(([owner, name, room]) => ({
    el: {
      role: 'chart',
      text: owner[name] ?? '',
      fontFamily: chart.fontFamily,
      fontSize,
      width: room,
      height: fontSize * 1.2,
    },
    set: (text, family) => {
      owner[name] = text
      if (family) chart.fontFamily = family
    },
  }))
}

/**
 * Text boxes, non-empty picture alternatives and the words of tables and charts, keyed by
 * page and element, groups included. A word's key ends in the hash of its text, so it holds
 * when rows or columns move, and equal words of one table or chart are one entry; its `el`
 * describes it, `sets` write it.
 */
export function translationElements(template, all = true) {
  const out = []
  for (const page of template.pages) {
    const visit = (els) => {
      for (const el of els) {
        if (el.type === 'text') out.push({ key: `${page.id}/${el.id}`, el, page, field: 'text' })
        else if (all && el.type === 'image' && typeof el.alt === 'string' && el.alt.trim())
          out.push({ key: `${page.id}/${el.id}#alt`, el, page, field: 'alt' })
        else if (all && (el.type === 'table' || el.type === 'chart')) {
          const entries = new Map()
          for (const word of el.type === 'table' ? tableWords(el) : chartWords(el)) {
            if (!hasLanguage(word.el.text)) continue
            const key = `${page.id}/${el.id}#${idHash(word.el.text).toString(16).padStart(8, '0')}`
            if (!entries.has(key))
              entries.set(key, { key, el: word.el, page, field: 'text', sets: [] })
            entries.get(key).sets.push(word.set)
          }
          out.push(...entries.values())
        } else if (el.type === 'group') visit(el.children)
      }
    }
    visit(page.elements)
  }
  return out
}

/** Text boxes for typography and fit checks. */
export function textElements(template) {
  return translationElements(template, false)
}

/** The key prefix of a caption cue in jobs and source hashes (`cue:<cue id>`). */
export const CUE_PREFIX = 'cue:'

/**
 * A video template's caption cues (template-semantics.md, Sound and captions), each with
 * its job and source key `cue:<cue id>`, in the template's order.
 */
export function captionCues(template) {
  const cues = Array.isArray(template.captions?.cues) ? template.captions.cues : []
  return cues
    .filter((cue) => cue && typeof cue.id === 'string' && typeof cue.text === 'string')
    .map((cue) => ({ key: CUE_PREFIX + cue.id, cue }))
}

/** A translation's `captions` that name no cue of the template (Translations, Storage). */
export function captionProblems(template, translation) {
  const ids = new Set(captionCues(template).map(({ cue }) => cue.id))
  return Object.keys(translation.captions ?? {})
    .filter((id) => !ids.has(id))
    .map((id) => `captions: no cue "${id}" in the template`)
}

/**
 * What a film made again leaves behind in its translations: a text whose font cannot draw it,
 * a size of a text that is gone, a size under 70 % (Translations, Storage).
 */
export function drawProblems(template, translation, lang, families) {
  const els = new Map(
    translationElements(template).flatMap(({ key, el, field }) =>
      field === 'text' ? [[key, el]] : [],
    ),
  )
  const fonts = Object.entries(translation.texts ?? {}).flatMap(([key, text]) => {
    if (!els.has(key)) return []
    const family = translation.fonts?.[key] ?? els.get(key).fontFamily
    if (!needsFont(family, text, lang, families)) return []
    return [
      family
        ? `${key}: ${family} cannot draw the translation`
        : `${key}: no font given that draws the translation`,
    ]
  })
  const sizes = Object.entries(translation.sizes ?? {}).flatMap(([key, size]) => {
    const own = els.get(key)?.fontSize
    if (own === undefined) return [`${key}: a size for a text the template does not have`]
    return size < own * MIN_SCALE - 0.01 ? [`${key}: size ${size} is under 70% of ${own}`] : []
  })
  return [...fonts, ...sizes]
}

/**
 * A stacked vertical box (template-semantics.md, Stacked vertical boxes in Latin
 * languages): two lines or more, each a single character or blank (a gap), one at least
 * Chinese, Japanese or Korean, in a box taller than wide.
 */
export function isStackedVertical(el) {
  const lines = String(el.text)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  return (
    lines.length >= 2 &&
    el.height > el.width &&
    lines.every((line) => [...line].length === 1) &&
    lines.some((line) => CJK.test(line))
  )
}

/**
 * Whether a translation into `lang` may turn the box (check --fix-sizes decides): Latin
 * text, with no CJK character, in a stacked vertical box.
 */
export function canTurn(el, text, lang) {
  return LATIN_LANGS.includes(lang) && isStackedVertical(el) && !CJK.test(text)
}

/**
 * The box turned a quarter about its centre: width and height swapped, rotation + 90°;
 * its height fixed and its lines centred on the column.
 */
export function turnQuarter(el) {
  const cx = el.x + el.width / 2
  const cy = el.y + el.height / 2
  ;[el.width, el.height] = [el.height, el.width]
  el.x = cx - el.width / 2
  el.y = cy - el.height / 2
  el.rotation = ((el.rotation ?? 0) + 90) % 360
  el.autoHeight = false
  el.verticalAlign = 'middle'
}

/** the linked runs of a text element, in order: `{ text, href }` */
function runLinks(el) {
  return (el.paragraphs ?? []).flatMap((p) =>
    (p.runs ?? []).filter((r) => r.href && r.text).map((r) => ({ text: r.text, href: r.href })),
  )
}

/**
 * Paragraphs for a translated `text` in which each link's text, where the translation
 * carries it unchanged (an address or a number), is a run with that link; undefined when
 * no link's text appears (template-semantics.md, Contact details are links).
 */
function linkedParagraphs(text, links) {
  const spans = []
  let from = 0
  for (const link of links) {
    let at = text.indexOf(link.text, from)
    if (at < 0) at = text.indexOf(link.text)
    if (at < 0 || spans.some(([a, b]) => at < b && at + link.text.length > a)) continue
    spans.push([at, at + link.text.length, link.href])
    from = at + link.text.length
  }
  if (!spans.length) return undefined
  spans.sort((a, b) => a[0] - b[0])
  let offset = 0
  return text.split('\n').map((line) => {
    const start = offset
    const end = start + line.length
    offset = end + 1
    const runs = []
    let at = start
    for (const [a, b, href] of spans) {
      if (a < start || b > end) continue
      if (a > at) runs.push({ text: text.slice(at, a) })
      runs.push({ text: text.slice(a, b), href })
      at = b
    }
    if (at < end || !runs.length) runs.push({ text: text.slice(at, end) })
    return { runs }
  })
}

/**
 * The weight a family with `weights` draws for `weight`: the nearest one it has, the heavier
 * of two as near above 500, as a browser does. Between two weights 100 apart it is kept: a
 * variable family lists every hundred and draws what lies between.
 */
export function drawnWeight(weight, weights) {
  const below = Math.max(...weights.filter((w) => w <= weight))
  const above = Math.min(...weights.filter((w) => w >= weight))
  if (above - below <= 100) return weight
  const down = weight - below
  const up = above - weight
  return up < down || (up === down && weight > 500) ? above : below
}

/** The text in the translation's `family`, at weights it has: a browser thickens a face too light. */
function setFamily(el, family, weights) {
  el.fontFamily = family
  if (!weights?.length) return
  const runs = (el.paragraphs ?? []).flatMap((p) => p.runs ?? [])
  for (const run of runs)
    if (run.fontWeight && !run.fontFamily) run.fontWeight = drawnWeight(run.fontWeight, weights)
  el.fontWeight = drawnWeight(el.fontWeight ?? 400, weights)
}

/**
 * A copy of `template` in the translation's language: texts (a paragraph setting such
 * as right-to-left goes with the text it described, a run's link with its own words where
 * the translation keeps them; a stacked vertical box the translation `turns` turns a
 * quarter), then fonts, at the weights the hosted `families` have, then sizes; named with the
 * template's name in that language.
 */
export function applyTranslation(template, translation, lang, families = {}) {
  const copy = JSON.parse(JSON.stringify(template))
  const { texts = {}, fonts = {}, sizes = {} } = translation
  const turns = new Set(translation.turns ?? [])
  for (const { key, el, field, sets } of translationElements(copy)) {
    const text = texts[key]
    if (sets) {
      const words = typeof text === 'string' ? text : el.text
      if (words !== el.text || fonts[key])
        for (const set of sets) set(words, fonts[key], families[fonts[key]]?.weights)
      continue
    }
    if (field === 'alt') {
      if (typeof text === 'string' && !hasLibraryAlt(el)) el.alt = text
      continue
    }
    if (typeof text === 'string') {
      if (turns.has(key) && isStackedVertical(el)) turnQuarter(el)
      const links = runLinks(el)
      el.text = text
      delete el.paragraphs
      const paragraphs = linkedParagraphs(el.text, links)
      if (paragraphs) el.paragraphs = paragraphs
    }
    if (typeof fonts[key] === 'string') setFamily(el, fonts[key], families[fonts[key]]?.weights)
    if (typeof sizes[key] === 'number') el.fontSize = sizes[key]
  }
  // the library's texts are those of this language or none, whatever the source has
  describePictures(copy, (_name, key) => texts[key])
  // a post's words by page id (its day is a date, not text); a field the translation lacks
  // stays as written
  for (const page of copy.pages) {
    const fields = translation.post?.[page.id]
    if (!page.post || !fields) continue
    for (const k of ['author', 'category', 'excerpt'])
      if (typeof fields[k] === 'string') page.post[k] = fields[k]
    if (Array.isArray(fields.tags)) page.post.tags = fields.tags
  }
  // caption cues by id; a cue the translation lacks stays in English
  const captions = translation.captions ?? {}
  for (const { cue } of captionCues(copy))
    if (typeof captions[cue.id] === 'string') cue.text = captions[cue.id]
  const name = translation.name ?? (lang === 'en' ? undefined : template.i18n?.[lang]?.name)
  if (name) copy.name = name
  if (lang) copy.lang = lang
  // the name, description and tags in that language, for the template page
  // (template-semantics.md, Languages of a template)
  const meta = Object.fromEntries(
    ['name', 'description', 'tags'].flatMap((k) => (translation[k] ? [[k, translation[k]]] : [])),
  )
  if (lang && lang !== 'en' && Object.keys(meta).length)
    copy.i18n = { ...copy.i18n, [lang]: { ...copy.i18n?.[lang], ...meta } }
  return copy
}

/**
 * The languages a template can be shown in (template-semantics.md, Languages of a
 * template): its own language first, unless undetermined, then its translations in the
 * order of READER_LANGS.
 */
export function templateLanguages(meta) {
  const own = meta.lang && meta.lang !== 'und' ? [meta.lang] : []
  const tr = READER_LANGS.filter((lang) => meta.tr?.includes(lang) && !own.includes(lang))
  return [...own, ...tr]
}

const PLACEHOLDER = /\{\{[^}]*\}\}/g
/** The `{{placeholders}}` of a text, sorted. */
export function placeholders(text) {
  return (String(text).match(PLACEHOLDER) ?? []).sort()
}

const HAN = /\p{Script=Han}/u
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const NOT_LANGUAGE =
  /\{\{[^}]*\}\}|\S+@\S+\.\S+|https?:\/\/\S+|www\.\S+|\b[\w-]+\.(?:com|org|net|io|co|app|dev|me|fr|cn|uk|de)\b(?:\/\S*)?|@\w+/giu

/**
 * Whether a text carries language a reader reads: not only numbers, symbols, addresses,
 * handles or a monogram (one or two capital letters, such as "AJ" or "K & M").
 */
export function hasLanguage(text) {
  const rest = String(text).replace(NOT_LANGUAGE, ' ')
  if (CJK.test(rest)) return true
  const letters = rest.match(/\p{L}/gu) ?? []
  if (letters.length === 0) return false
  if (letters.length <= 2 && !/\p{Ll}/u.test(rest)) return false
  return true
}

/** PowerPoint's shrink steps (artboard src/text/autofit.ts), down to the 70% floor. */
export const SHRINK_STEPS = [0.925, 0.85, 0.775, 0.7]
export const MIN_SCALE = 0.7
/** A size `scale` times `size`, on half points, never below `scale` of it. */
export const scaledSize = (size, scale) => Math.ceil(size * scale * 2) / 2

/**
 * `fonts` for translated `texts`: a family wherever the element's own (or `base`, an
 * earlier translation's) family cannot draw its translation.
 */
export function fontsFor(template, texts, lang, families, base = {}) {
  const fonts = {}
  for (const { key, el, field } of translationElements(template)) {
    if (field !== 'text' || typeof texts[key] !== 'string') continue
    const family = base[key] ?? el.fontFamily
    if (needsFont(family, texts[key], lang, families)) fonts[key] = mapFont(family, lang, families)
    else if (base[key]) fonts[key] = base[key]
  }
  return fonts
}

/** How many characters `convert` changes in `text`. */
function changed(text, convert) {
  const out = [...convert(text)]
  return [...text].filter((ch, i) => ch !== out[i]).length
}

/**
 * Whether Chinese `text` is Simplified: converting it to Traditional changes more
 * characters than converting it to Simplified (character converters, no phrases).
 */
export function isSimplifiedChinese(text, toTraditional, toSimplified) {
  return changed(text, toTraditional) > changed(text, toSimplified)
}

/** Whether Chinese `text` is Traditional: the reverse test (a text with no Chinese is neither). */
export function isTraditionalChinese(text, toTraditional, toSimplified) {
  return changed(text, toSimplified) > changed(text, toTraditional)
}

/** The generated translation's name, description and tags, from `i18n.zh` */
function zhTwMeta(template, toTw) {
  const zh = template.i18n?.zh ?? {}
  const out = {}
  if (zh.name) out.name = toTw(zh.name)
  if (zh.description) out.description = toTw(zh.description)
  if (Array.isArray(zh.tags) && zh.tags.length) out.tags = zh.tags.map((tag) => toTw(tag))
  return out
}

/** A zh-TW translation from a zh one: texts converted, sizes kept, fonts for Traditional. */
export function zhTwFromZh(template, zh, toTw, families) {
  const texts = Object.fromEntries(Object.entries(zh.texts).map(([k, v]) => [k, toTw(v)]))
  const out = { texts }
  if (zh.captions && Object.keys(zh.captions).length)
    out.captions = Object.fromEntries(Object.entries(zh.captions).map(([k, v]) => [k, toTw(v)]))
  const fonts = fontsFor(template, texts, 'zh-TW', families, zh.fonts ?? {})
  if (Object.keys(fonts).length) out.fonts = fonts
  if (zh.sizes && Object.keys(zh.sizes).length) out.sizes = zh.sizes
  if (zh.post)
    out.post = Object.fromEntries(
      Object.entries(zh.post).map(([page, { tags, ...words }]) => [
        page,
        {
          ...Object.fromEntries(Object.entries(words).map(([k, v]) => [k, toTw(v)])),
          ...(tags ? { tags: tags.map((tag) => toTw(tag)) } : {}),
        },
      ]),
    )
  return { ...out, ...zhTwMeta(template, toTw) }
}

/**
 * A zh-TW translation of a template written in Simplified Chinese, or null: texts
 * OpenCC changes, and a Traditional family for every text with Chinese characters, so a
 * page does not mix Simplified and Traditional glyph styles.
 */
export function zhTwFromTemplate(template, toTw, families) {
  if (detectTemplateLanguage(template, families) !== 'zh') return null
  const texts = {}
  const fonts = {}
  for (const { key, el, field } of translationElements(template)) {
    const converted = toTw(el[field])
    if (converted !== el[field]) texts[key] = converted
    if (
      field === 'text' &&
      HAN.test(converted) &&
      needsFont(el.fontFamily, converted, 'zh-TW', families)
    )
      fonts[key] = mapFont(el.fontFamily, 'zh-TW', families)
  }
  const captions = {}
  for (const { cue } of captionCues(template)) {
    const converted = toTw(cue.text)
    if (converted !== cue.text) captions[cue.id] = converted
  }
  if (!Object.keys(texts).length && !Object.keys(captions).length) return null
  const out = { texts }
  if (Object.keys(captions).length) out.captions = captions
  if (Object.keys(fonts).length) out.fonts = fonts
  return { ...out, ...zhTwMeta(template, toTw) }
}
