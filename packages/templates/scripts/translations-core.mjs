// SPDX-License-Identifier: MIT
/**
 * Template text translations (docs/spec/template-semantics.md, Translations): applying
 * a translation, its shard, which texts carry language, and the font table. Plain
 * JavaScript without Node APIs: the loader in src/index.ts, the build script and
 * tools/translations.mjs share it, so the tool checks exactly what the app shows.
 */

import { coversText } from '../../fonts/src/scripts.mjs'
import { detectTemplateLanguage } from './detect-lang.mjs'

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

/** The shard of a template id: two hex digits of its 32-bit FNV-1a hash. */
export function shardOf(id) {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return (hash % SHARDS).toString(16).padStart(2, '0')
}

/** Every text element of a template with its key `<page id>/<element id>`, groups included. */
export function textElements(template) {
  const out = []
  for (const page of template.pages) {
    const visit = (els) => {
      for (const el of els) {
        if (el.type === 'text') out.push({ key: `${page.id}/${el.id}`, el, page })
        else if (el.type === 'group') visit(el.children)
      }
    }
    visit(page.elements)
  }
  return out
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
 * A copy of `template` in the translation's language: texts (a paragraph setting such
 * as right-to-left goes with the text it described, a run's link with its own words where
 * the translation keeps them; a stacked vertical box the translation `turns` turns a
 * quarter), then fonts, then sizes; named with the template's name in that language.
 */
export function applyTranslation(template, translation, lang) {
  const copy = JSON.parse(JSON.stringify(template))
  const { texts = {}, fonts = {}, sizes = {} } = translation
  const turns = new Set(translation.turns ?? [])
  for (const { key, el } of textElements(copy)) {
    if (typeof texts[key] === 'string') {
      if (turns.has(key) && isStackedVertical(el)) turnQuarter(el)
      const links = runLinks(el)
      el.text = texts[key]
      delete el.paragraphs
      const paragraphs = linkedParagraphs(el.text, links)
      if (paragraphs) el.paragraphs = paragraphs
    }
    if (typeof fonts[key] === 'string') el.fontFamily = fonts[key]
    if (typeof sizes[key] === 'number') el.fontSize = sizes[key]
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
 * Families for translated text (the spec's table): by the family's category in the
 * fonts manifest, with named exceptions. `en`, `fr` and `es` share the Latin table.
 */
export const FONT_MAP = {
  zh: {
    needs: 'chinese-simplified',
    byCategory: {
      sans: 'Noto Sans SC',
      serif: 'Noto Serif SC',
      display: 'ZCOOL QingKe HuangYou',
      handwriting: 'Ma Shan Zheng',
      mono: 'Noto Sans SC',
    },
    byFamily: {
      // heavy single-weight faces: a heavy Chinese face, not a regular-weight sans
      Anton: 'ZCOOL QingKe HuangYou',
      'Archivo Black': 'ZCOOL QingKe HuangYou',
      'Bebas Neue': 'ZCOOL QingKe HuangYou',
      'Black Han Sans': 'ZCOOL QingKe HuangYou',
      'Do Hyeon': 'ZCOOL QingKe HuangYou',
      'Russo One': 'ZCOOL QingKe HuangYou',
      // rounded, playful faces
      Jua: 'ZCOOL KuaiLe',
      'Mochiy Pop One': 'ZCOOL KuaiLe',
      'Hachi Maru Pop': 'ZCOOL KuaiLe',
      Huninn: 'ZCOOL KuaiLe',
      // light or geometric display faces read best as the sans
      Comfortaa: 'Noto Sans SC',
      'Funnel Display': 'Noto Sans SC',
      MuseoModerno: 'Noto Sans SC',
      Gabarito: 'Noto Sans SC',
      'Baloo 2': 'Noto Sans SC',
      Grandstander: 'Noto Sans SC',
      Tektur: 'Noto Sans SC',
      Oxanium: 'Noto Sans SC',
      'Poiret One': 'Noto Sans SC',
      'Nixie One': 'Noto Sans SC',
      'Big Shoulders': 'Noto Sans SC',
      // display faces with serifs
      'Yeseva One': 'Noto Serif SC',
      'Cinzel Decorative': 'Noto Serif SC',
      Limelight: 'Noto Serif SC',
      'Abril Fatface': 'Noto Serif SC',
      Forum: 'Noto Serif SC',
      Chonburi: 'Noto Serif SC',
      // Traditional families' Simplified siblings, or a hosted face of the same design
      'Noto Sans TC': 'Noto Sans SC',
      'Noto Serif TC': 'Noto Serif SC',
      'WDXL Lubrifont TC': 'WDXL Lubrifont SC',
      'LXGW WenKai TC': 'GladOffice WenKai GB',
      Iansui: 'GladOffice WenKai GB',
      'Chiron GoRound TC': 'Resource Han Rounded CN',
    },
  },
  'zh-TW': {
    needs: 'chinese-traditional',
    byCategory: {
      sans: 'Noto Sans TC',
      serif: 'Noto Serif TC',
      display: 'Noto Sans TC',
      handwriting: 'LXGW WenKai TC',
      mono: 'Noto Sans TC',
    },
    byFamily: {
      'Noto Sans SC': 'Noto Sans TC',
      'Noto Serif SC': 'Noto Serif TC',
      'Ma Shan Zheng': 'LXGW WenKai TC',
      'Long Cang': 'Iansui',
      'Zhi Mang Xing': 'Iansui',
      'Liu Jian Mao Cao': 'Iansui',
      'ZCOOL KuaiLe': 'Huninn',
      'ZCOOL XiaoWei': 'Noto Serif TC',
      // the same condensed design and advances (Marker Gothic is a third wider)
      'ZCOOL QingKe HuangYou': 'WDXL Lubrifont TC',
      'WDXL Lubrifont SC': 'WDXL Lubrifont TC',
    },
  },
  ja: {
    needs: 'japanese',
    byCategory: {
      sans: 'Noto Sans JP',
      serif: 'Noto Serif JP',
      display: 'Dela Gothic One',
      handwriting: 'Klee One',
      mono: 'Noto Sans JP',
    },
    byFamily: {
      // heavy single-weight faces: a heavy Japanese face
      Anton: 'Dela Gothic One',
      'Archivo Black': 'Dela Gothic One',
      'Bebas Neue': 'Dela Gothic One',
      'Black Han Sans': 'Dela Gothic One',
      'Do Hyeon': 'Dela Gothic One',
      'Russo One': 'Dela Gothic One',
      'ZCOOL QingKe HuangYou': 'Dela Gothic One',
      'WDXL Lubrifont SC': 'Dela Gothic One',
      'WDXL Lubrifont TC': 'Dela Gothic One',
      // rounded faces
      Jua: 'Zen Maru Gothic',
      Huninn: 'Zen Maru Gothic',
      'ZCOOL KuaiLe': 'Zen Maru Gothic',
      'Chiron GoRound TC': 'Zen Maru Gothic',
      'Gowun Dodum': 'Zen Maru Gothic',
      Comfortaa: 'Zen Maru Gothic',
      Fredoka: 'Zen Maru Gothic',
      Nunito: 'Zen Maru Gothic',
      'Baloo 2': 'Zen Maru Gothic',
      Grandstander: 'Zen Maru Gothic',
      // light or geometric display faces read best as the sans
      'Funnel Display': 'Noto Sans JP',
      MuseoModerno: 'Noto Sans JP',
      Gabarito: 'Noto Sans JP',
      Tektur: 'Noto Sans JP',
      Oxanium: 'Noto Sans JP',
      'Poiret One': 'Noto Sans JP',
      'Nixie One': 'Noto Sans JP',
      'Big Shoulders': 'Noto Sans JP',
      // display faces with serifs
      'Yeseva One': 'Noto Serif JP',
      'Cinzel Decorative': 'Noto Serif JP',
      Limelight: 'Noto Serif JP',
      'Abril Fatface': 'Noto Serif JP',
      Forum: 'Noto Serif JP',
      Chonburi: 'Noto Serif JP',
      'ZCOOL XiaoWei': 'Noto Serif JP',
      // brush faces
      'Ma Shan Zheng': 'Yuji Syuku',
      'Zhi Mang Xing': 'Yuji Syuku',
      'Long Cang': 'Yuji Syuku',
      'Liu Jian Mao Cao': 'Yuji Syuku',
      'Nanum Brush Script': 'Yuji Syuku',
      // pixel faces
      'Jersey 25': 'DotGothic16',
      'Pixelify Sans': 'DotGothic16',
      'Press Start 2P': 'DotGothic16',
      VT323: 'DotGothic16',
      // other CJK languages' siblings
      'Noto Sans SC': 'Noto Sans JP',
      'Noto Sans TC': 'Noto Sans JP',
      'Noto Sans KR': 'Noto Sans JP',
      'Noto Serif SC': 'Noto Serif JP',
      'Noto Serif TC': 'Noto Serif JP',
      'Noto Serif KR': 'Noto Serif JP',
      'IBM Plex Sans KR': 'IBM Plex Sans JP',
      'Nanum Gothic Coding': 'Noto Sans JP',
      // LXGW WenKai is drawn from Klee One
      'LXGW WenKai TC': 'Klee One',
      Iansui: 'Klee One',
    },
  },
  ko: {
    needs: 'korean',
    byCategory: {
      sans: 'Noto Sans KR',
      serif: 'Noto Serif KR',
      display: 'Black Han Sans',
      handwriting: 'Nanum Pen Script',
      mono: 'Nanum Gothic Coding',
    },
    byFamily: {
      // heavy single-weight faces: a heavy Korean face, condensed ones a condensed one
      'Archivo Black': 'Black Han Sans',
      'Russo One': 'Black Han Sans',
      'Dela Gothic One': 'Black Han Sans',
      Anton: 'Do Hyeon',
      'Bebas Neue': 'Do Hyeon',
      'ZCOOL QingKe HuangYou': 'Do Hyeon',
      'WDXL Lubrifont SC': 'Do Hyeon',
      'WDXL Lubrifont TC': 'Do Hyeon',
      // rounded faces: playful ones Jua, quiet ones Gowun Dodum
      'Mochiy Pop One': 'Jua',
      'Hachi Maru Pop': 'Jua',
      'ZCOOL KuaiLe': 'Jua',
      Fredoka: 'Jua',
      'Baloo 2': 'Jua',
      Grandstander: 'Jua',
      Huninn: 'Gowun Dodum',
      'Chiron GoRound TC': 'Gowun Dodum',
      'Zen Maru Gothic': 'Gowun Dodum',
      'M PLUS Rounded 1c': 'Gowun Dodum',
      'Kosugi Maru': 'Gowun Dodum',
      Comfortaa: 'Gowun Dodum',
      Nunito: 'Gowun Dodum',
      // light or geometric display faces read best as the sans
      'Funnel Display': 'Noto Sans KR',
      MuseoModerno: 'Noto Sans KR',
      Gabarito: 'Noto Sans KR',
      Tektur: 'Noto Sans KR',
      Oxanium: 'Noto Sans KR',
      'Poiret One': 'Noto Sans KR',
      'Nixie One': 'Noto Sans KR',
      'Big Shoulders': 'Noto Sans KR',
      // display faces with serifs
      'Yeseva One': 'Noto Serif KR',
      'Cinzel Decorative': 'Noto Serif KR',
      Limelight: 'Noto Serif KR',
      'Abril Fatface': 'Noto Serif KR',
      Forum: 'Noto Serif KR',
      Chonburi: 'Noto Serif KR',
      'ZCOOL XiaoWei': 'Noto Serif KR',
      // brush faces
      'Ma Shan Zheng': 'Nanum Brush Script',
      'Zhi Mang Xing': 'Nanum Brush Script',
      'Long Cang': 'Nanum Brush Script',
      'Liu Jian Mao Cao': 'Nanum Brush Script',
      'Caveat Brush': 'Nanum Brush Script',
      'Yuji Syuku': 'Nanum Brush Script',
      // other CJK languages' siblings
      'Noto Sans SC': 'Noto Sans KR',
      'Noto Sans TC': 'Noto Sans KR',
      'Noto Sans JP': 'Noto Sans KR',
      'Noto Serif SC': 'Noto Serif KR',
      'Noto Serif TC': 'Noto Serif KR',
      'Noto Serif JP': 'Noto Serif KR',
      'IBM Plex Sans JP': 'IBM Plex Sans KR',
    },
  },
  latin: {
    needs: 'latin',
    byCategory: {
      sans: 'Source Sans 3',
      serif: 'Source Serif 4',
      display: 'Archivo Black',
      handwriting: 'Caveat',
      mono: 'IBM Plex Mono',
    },
    byFamily: {
      'IBM Plex Sans JP': 'IBM Plex Sans',
      'IBM Plex Sans KR': 'IBM Plex Sans',
      'Black Han Sans': 'Archivo Black',
      'ZCOOL QingKe HuangYou': 'Oswald',
      'Do Hyeon': 'Oswald',
      'Zen Maru Gothic': 'Nunito',
      'M PLUS Rounded 1c': 'Nunito',
      'Kosugi Maru': 'Nunito',
      Jua: 'Nunito',
      Huninn: 'Nunito',
      'Chiron GoRound TC': 'Nunito',
      'Mochiy Pop One': 'Nunito',
      'ZCOOL KuaiLe': 'Nunito',
      'Gowun Dodum': 'Nunito',
      'Ma Shan Zheng': 'Caveat Brush',
      'Nanum Brush Script': 'Caveat Brush',
    },
  },
}

/** Languages written in Latin letters; they share the Latin table. */
export const LATIN_LANGS = ['en', 'fr', 'es']
const tableFor = (lang) => FONT_MAP[LATIN_LANGS.includes(lang) ? 'latin' : lang]
const CJK_TAGS = [
  'chinese-simplified',
  'chinese-traditional',
  'chinese-hongkong',
  'japanese',
  'korean',
]
// letters beyond Google Fonts' `latin` subset (which has œ, Œ and ı)
const LATIN_EXT = /[Ā-İĲ-őŔ-ɏḀ-ỿ]/u

/**
 * Whether `family` cannot draw `text` in `lang`: it lacks the language's script
 * (Simplified or Traditional Chinese, Japanese, Korean, Latin with Latin Extended where
 * needed), or, for English, French and Spanish, it is a family made for Chinese, Japanese or Korean (unless the
 * translation keeps CJK characters, such as a brand name). Other scripts kept from the
 * source draw in the script fallbacks (docs/spec/fonts.md, Script fallback). zh-TW text
 * without Chinese characters needs only a family that draws it. `families` is the fonts
 * manifest's `families`.
 */
export function needsFont(family, text, lang, families) {
  const meta = families[family]
  if (!meta) return true
  const subsets = new Set(meta.subsets)
  // zh-TW text without Chinese characters (a name in Latin letters) has nothing
  // Traditional to draw: the zh family, whose fit zh checked, stays if it draws it
  if (lang === 'zh-TW' && !HAN.test(text)) return !coversText(subsets, text)
  const table = tableFor(lang)
  if (!subsets.has(table.needs)) return true
  if (table === FONT_MAP.latin) {
    // a CJK family keeps text that still holds CJK characters (a brand kept as it is)
    if (CJK_TAGS.some((tag) => subsets.has(tag)) && !CJK.test(text)) return true
    if (LATIN_EXT.test(text) && !subsets.has('latin-ext')) return true
  }
  return false
}

/** The family that replaces `family` for text in `lang`. */
export function mapFont(family, lang, families) {
  const table = tableFor(lang)
  return (
    table.byFamily[family] ?? table.byCategory[families[family]?.category] ?? table.byCategory.sans
  )
}

/**
 * `fonts` for translated `texts`: a family wherever the element's own (or `base`, an
 * earlier translation's) family cannot draw its translation.
 */
export function fontsFor(template, texts, lang, families, base = {}) {
  const fonts = {}
  for (const { key, el } of textElements(template)) {
    if (typeof texts[key] !== 'string') continue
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
  for (const { key, el } of textElements(template)) {
    const converted = toTw(el.text)
    if (converted !== el.text) texts[key] = converted
    if (HAN.test(converted) && needsFont(el.fontFamily, converted, 'zh-TW', families))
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
