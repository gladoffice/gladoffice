// SPDX-License-Identifier: MIT
// The texts of the library's pictures (docs/spec/document-accessibility.md, Part G).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { lexiconBucket } from '../../artboard/src/search/lexicon-shards.mjs'
import { describePictures } from '../../artboard/src/template-rules/picture-sources.mjs'
import { detectTemplateLanguage } from './detect-lang.mjs'
import { ALT_PARTS } from './picture-records.mjs'

const LIMIT = 125
/** words for the maker of a picture, which nobody sees in it */
const MADE =
  '(?:(?:wholly|entirely|completely|clearly|visibly|purely) )?(?:original|imaginary|imagined|imaginative|fictional|fictitious|invented|unbranded|unmarked|unlettered|unlabell?ed|generic|anonymous|distinct|separate|whole|complete|existing|photorealistic)'
const AFTER_ARTICLE = new RegExp(`\\b(a)n? (?:${MADE},? (?:and )?)+([\\w-]+)`, 'gi')
const ANYWHERE = new RegExp(`\\b${MADE},? (?=\\w)`, 'gi')
const MEDIUM =
  '(?:picture|photo(?:graph)?|image|illustration|drawing|painting|study|sketch|render(?:ing)?|artwork|still life|composition|depiction|view|scene|gouache|watercolou?r|woodcut|linocut|engraving|lithograph)'
// only adjectives may stand before the medium: "a hand holding a drawing of" stays
const MEDIUM_OF = new RegExp(
  `^(?:(?:an?|one|the|another) )?(?:(?:graphite|chalk pastel|ink|pen|wax|charcoal) and )?(?:(?!(?:an?|the|of|in|on|at|with|and|beside|\\w+ing) )[\\w'-]+,? ){0,5}${MEDIUM}s? (?:of|showing|depicting) `,
  'i',
)
const NEGATED = /^(?:(?:and|or|but|with|absolutely) )*(?:no|never|without|free of|nothing|avoid)\b/i
const ABSENT =
  /^(?:(?:and|or|but|with) )?(?:not|only)\b|^(?:or )?(?:text|words?|letter(?:s|ing)|writing|logos?|labels?|people|person|numbers?|numerals|digits|sign(?:s|age)|symbols?|brand(?:s|ing)?|markings?|typography|interface|watermarks?|faces?|hands|figures)(?: or .*)?$/i
const ABSENT_TAIL = /,? (?:and |but )?(?:with )?(?:no|without|free of)\b.*$/i
const LAYOUT = new RegExp(
  `\\b(?:negative space|copy space|safe area|margins?|composition|(?:quiet|calm|empty|clear|generous|open) (?:[\\w-]+ ){0,3}(?:left|right|top|bottom|area|space|field|side|half|third|ground|corner|background)|isolated|transparent|aspect|full[- ]bleed|uncropped|\\d+ ?(?:percent|%)|#[0-9a-f]{6}|landscape\\d|visible|legible|readable|arranged as|rendered|treated as|framed|cropped|viewed|seen from)\\b|^(?!.* and ).*\\b(?:${MEDIUM}|palette|style|treatment|aesthetic|brushwork|textures?|doodle|specimen|grain|print|accents?|finish|irregularities|cartoon|wash|object|overlapping|only)s?$`,
  'i',
)
const LAID =
  /(?<=\w{3,} \w{3,}.*) (?:in an? [\w-]+ composition|(?:arranged|viewed|seen|cropped|rendered|framed|isolated|treated|sit)\b.*)$/i
const JOINT =
  / (?:with|beside|under|beneath|above|behind|against|on|in|at|by|near|across|around|from|for|and|while|between|inside|towards?|over|along|through|that|which|whose|as)\b/g
const ONLY_MEDIUM = new RegExp(`^(?:an? )?(?:[\\w-]+ )?${MEDIUM}$`, 'i')

const vowel = (/** @type {string} */ word) =>
  /^(?:[aeio]|u(?!ni|s[ei]|k))(?!ne\b|uro|nce\b)|^(?:hour|honest|heir)/i.test(word)
const trim = (/** @type {string} */ text) => text.replace(/[\s;,:.]+$/, '')

/**
 * What a picture shows, from the sentence it was made by; undefined when that names no subject.
 * @param {string | undefined} sentence
 * @returns {string | undefined}
 */
export function altText(sentence) {
  if (/\bin the (?:attached|reference)\b|\balready in\b|reference image/i.test(sentence ?? ''))
    return undefined
  const said = (sentence ?? '')
    .replace(/\s+|,(?=[a-z])/gi, (gap) => (gap === ',' ? ', ' : ' '))
    .replace(/ (?:Composition|Style|Style\/medium|Medium|Light|Lighting|Palette):.*$/, '')
    .replace(/ ?\([^)]*\)| exactly(?= \w)/g, '')
    .replace(/\b(?!ASCII|HVAC)(?:NON-)?[A-Z]{4,}\b/g, (word) => word.toLowerCase())
    .replace(/^(?:an? )?(?:[\w-]+ )?(?:outdoor scene|still life(?: on a tabletop)?|scene): /i, '')
    .replace(/^the same /i, 'the ')
    .replace(AFTER_ARTICLE, (_, a, next) => `${a}${vowel(next) ? 'n' : ''} ${next}`)
    .replace(ANYWHERE, '')
    .replace(MEDIUM_OF, '')
    .trim()
  /** @type {string[]} */
  const clauses = []
  let absent = false
  for (const part of said.split(/(?<=[;,:.]) /)) {
    const bare = trim(part)
    // "no brands, prices or lettering" is one list, up to its "or" or the clause's end
    absent ||= NEGATED.test(bare)
    const skip = absent || ABSENT.test(bare)
    if (/[;:.]$| or /.test(part)) absent = false
    if (skip || ONLY_MEDIUM.test(bare) || (clauses.length && LAYOUT.test(bare) && !LAID.test(bare)))
      continue
    const shown = bare.replace(ABSENT_TAIL, '')
    clauses.push(clauses.length ? shown.replace(LAID, '') : shown)
  }
  let text = clauses[0] ?? ''
  if (text.length > LIMIT) {
    const ends = [...text.matchAll(JOINT)].map((m) => m.index).filter((at) => at <= LIMIT)
    text = text.slice(0, ends.at(-1) ?? 0)
  } else
    for (const clause of clauses.slice(1)) {
      if (`${text}, ${clause}`.length > LIMIT) break
      text += `, ${clause}`
    }
  text = text.replace(/^(?:and|with|or) /i, '')
  return text.length > 4 ? text[0].toUpperCase() + text.slice(1) : undefined
}

const fileOf = (/** @type {string} */ name, /** @type {string} */ lang) =>
  `alt.${lang}.${lexiconBucket(name, ALT_PARTS)}.json`

/**
 * The picture index's text files, from `tables` (file name → text), English also from the
 * records, Traditional Chinese from Simplified by `toTw`. An empty English text says that the
 * picture is decoration, in every language that has a table.
 * @param {Record<string, { subjectSentence?: string }>} pictures
 * @param {Record<string, Record<string, string>>} [tables]
 * @param {(text: string) => string} [toTw]
 */
export function altFiles(pictures, tables = {}, toTw) {
  /** @type {[string, string, string | undefined][]} */
  const texts = Object.entries(pictures).map(([name, p]) => [
    'en',
    name,
    altText(p.subjectSentence),
  ])
  const decoration = Object.entries(tables.en ?? {}).filter(([, text]) => text === '')
  for (const [lang, table] of Object.entries(tables)) {
    const own = Object.entries(table)
    for (const [name, text] of own.length ? [...own, ...decoration] : []) {
      texts.push([lang, name, text])
      if (lang === 'zh') texts.push(['zh-TW', name, toTw?.(text)])
    }
  }
  /** @type {Record<string, Record<string, string>>} */
  const files = {}
  for (const [lang, name, text] of texts)
    if (text !== undefined) (files[fileOf(name, lang)] ??= {})[name] = text
  return { langs: [...new Set(Object.keys(files).map((file) => file.split('.')[1]))], files }
}

/**
 * Reads the texts of the picture index in `dir`, each file once; no text without the index.
 * @param {string} dir
 */
export function altReader(dir) {
  const json = (/** @type {string} */ file) => JSON.parse(readFileSync(join(dir, file), 'utf8'))
  /** @type {string[]} */
  const langs = (existsSync(join(dir, 'index.json')) && json('index.json').altLangs) || []
  /** @type {Map<string, Record<string, string>>} */
  const files = new Map()
  const read = (/** @type {string} */ name, /** @type {string} */ lang) => {
    const file = fileOf(name, lang)
    if (!files.has(file))
      files.set(file, langs.includes(lang) && existsSync(join(dir, file)) ? json(file) : {})
    return files.get(file)?.[name]
  }
  return Object.assign(read, { langs })
}

/**
 * Gives the pictures of `template` their texts in its own language.
 * @param {{ lang?: string, pages: { elements: unknown[] }[] }} template
 * @param {ReturnType<typeof altReader>} read
 * @param {Parameters<typeof detectTemplateLanguage>[1]} [families]
 */
export function describeTemplate(template, read, families = {}) {
  /** @type {string | undefined} */
  let lang
  describePictures(template, (name) => {
    lang ??= detectTemplateLanguage(template, families).replace('und', 'en')
    return read(name, lang)
  })
}
