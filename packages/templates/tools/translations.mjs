#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Template text translations (docs/spec/template-semantics.md, Translations;
 * AUTHORING.md, Translating):
 *
 *   node tools/translations.mjs extract <ids…|--batch k/N> --lang en|fr|zh|es|ja|ko --out <dir> [--all]
 *   node tools/translations.mjs apply <dir>
 *   node tools/translations.mjs check <ids…|--batch k/N> --lang en|fr|zh|es|ja|ko|zh-TW
 *        [--fix-sizes] [--shots <dir>] [--scale 0.5] [--report <file>]
 *   node tools/translations.mjs status [--lang en|fr|zh|es|ja|ko]
 *   node tools/translations.mjs stale [ids…] [--lang en|fr|zh|es|ja|ko] [--json]
 *   node tools/translations.mjs baseline [ids…] [--lang en|fr|zh|es|ja|ko]
 *
 * `extract --stale` writes jobs of the stale items only (`"mode": "stale"`), which `apply`
 * merges into the stored file. Every translation records the source it was made from
 * (`source`, scripts/translation-sources.mjs); `stale` lists the items whose source
 * changed since, `baseline` records the current source in files that have none. The same
 * holds for the metadata in a template's own `i18n` (items `i18n.name`, `i18n.description`,
 * `i18n.tags`, written into the template; `--lang` may then name any language it holds).
 *
 * `--batch k/N` takes every N-th template of the sorted ids from the k-th on (k = 1…N),
 * so N translators can take one batch each. `check` runs one browser for all its ids;
 * run at most two at once.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cjkSpacing, jaQuotes, zhQuotes } from '../../../tools/cjk-typography.mjs'
import { detectTemplateLanguage } from '../scripts/detect-lang.mjs'
import {
  TEMPLATES_ROOT,
  readFamilies,
  readTemplate,
  readTranslation,
  readerTranslation,
  translatedIds,
  translationPath,
} from '../scripts/build-translations.mjs'
import {
  LATIN_LANGS,
  MIN_SCALE,
  READER_LANGS,
  SHRINK_STEPS,
  TRANSLATED_LANGS,
  applyTranslation,
  captionCues,
  CUE_PREFIX,
  fontsFor,
  canTurn,
  hasLanguage,
  isStackedVertical,
  placeholders,
  scaledSize,
  textElements,
} from '../scripts/translations-core.mjs'
import {
  I18N_PREFIX,
  META_KEYS,
  currentI18nSource,
  currentSource,
  i18nLangs,
  metaSource,
  pending as isPending,
  sourceHash,
  staleCounts,
  staleI18nItems,
  staleItems,
  staleTranslations,
} from '../scripts/translation-sources.mjs'
import { setI18nMembers } from './delivery/jobs-core.mjs'

const USAGE = `usage:
  translations.mjs extract <ids…|--batch k/N> --lang en|fr|zh|es|ja|ko --out <dir> [--all | --stale]
  translations.mjs apply <dir>
  translations.mjs check <ids…|--batch k/N> --lang en|fr|zh|es|ja|ko|zh-TW [--fix-sizes] [--shots <dir>] [--scale 0.5] [--report <file>]
  translations.mjs status [--lang en|fr|zh|es|ja|ko]
  translations.mjs stale [ids…] [--lang en|fr|zh|es|ja|ko] [--json]
  translations.mjs baseline [ids…] [--lang en|fr|zh|es|ja|ko]`

function fail(message) {
  console.error(message)
  process.exit(2)
}

/** `argv` as { command, ids, flags }. */
export function parseArgs(argv) {
  const [command, ...rest] = argv
  const flags = {}
  const args = []
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (['--all', '--fix-sizes', '--stale', '--json'].includes(arg)) flags[arg.slice(2)] = true
    else if (arg.startsWith('--')) flags[arg.slice(2)] = rest[++i]
    else args.push(arg)
  }
  // a template may be named by its id or its file
  const ids = args.map((arg) => /** @type {string} */ (arg.split('/').pop()).replace(/\.json$/, ''))
  return { command, args, ids, flags }
}

/** Every template id, sorted (the order batches are cut from). */
export function allIds(root = TEMPLATES_ROOT) {
  return readdirSync(join(root, 'templates'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .sort()
}

/** The k-th of N batches (k = 1…N): every N-th id from the k-th on. */
export function batchOf(ids, spec) {
  const m = /^(\d+)\/(\d+)$/.exec(String(spec))
  if (!m || +m[1] < 1 || +m[1] > +m[2]) throw new Error(`--batch takes k/N with 1 ≤ k ≤ N: ${spec}`)
  const [k, n] = [+m[1], +m[2]]
  return [...ids].sort().filter((_, i) => i % n === k - 1)
}

/** The language a translation is "into" when deciding whether a template is in it. */
const base = (lang) => (lang === 'zh-TW' ? 'zh' : lang)

/**
 * The average advance of one character in em: full-width Chinese and Japanese, Korean
 * a little less (syllables are full-width, the spaces between words are not), Latin
 * (wider in capitals).
 */
export function advanceOf(lang, uppercase = false) {
  const b = base(lang)
  if (b === 'zh' || b === 'ja') return 1
  if (b === 'ko') return 0.9
  return uppercase ? 0.68 : 0.55
}

/** One text to translate, with what a translator needs to keep it in its box. */
export function jobItem(key, el, targetLang) {
  const lineHeight = el.lineHeight || 1.2
  const lines = Math.max(
    String(el.text).split('\n').length,
    Math.round(el.height / (el.fontSize * lineHeight)),
    1,
  )
  const advance = advanceOf(targetLang, el.textTransform === 'uppercase')
  const perLine = el.width / (el.fontSize * advance * (1 + (el.letterSpacing || 0)))
  const item = { key, text: el.text }
  if (el.role) item.role = el.role
  return Object.assign(item, {
    boxWidth: Math.round(el.width),
    boxHeight: Math.round(el.height),
    fontSize: Math.round(el.fontSize * 10) / 10,
    lines: el.wrap === false ? String(el.text).split('\n').length : lines,
    maxChars: Math.max(1, Math.floor(perLine * (el.wrap === false ? 1 : lines))),
  })
}

/** The job item that holds the template's name; text keys always hold a `/`. */
export const NAME_KEY = 'name'

/**
 * The job item for a caption cue: no box, it wraps at the frame (template-semantics.md,
 * Translations, Storage).
 */
const cueItem = (key, cue) => ({
  key,
  role: 'caption',
  text: cue.text,
  lines: String(cue.text).split('\n').length,
})

/** Whether a job item is a caption cue (`cue:<cue id>`). */
const isCueItem = (item) => item.key.startsWith(CUE_PREFIX)

/** The job item for the template's name. */
function nameItem(template, targetLang) {
  return {
    key: NAME_KEY,
    text: template.name,
    lines: 1,
    maxChars: Math.max(
      8,
      Math.round((template.name.length * advanceOf('en') * 1.3) / advanceOf(targetLang)),
    ),
  }
}

/** The pending metadata of a template's `i18n` that a translation job fills. */
const PENDING_JOB_KEYS = ['name', 'description']

/** Whether a job item is metadata of the template's own `i18n` (`i18n.name` …). */
const isI18nItem = (item) => item.key.startsWith(I18N_PREFIX)

/**
 * The job of the stale items of a stored translation (template-semantics.md, Source
 * hashes and stale translations) and of the template's `i18n.<targetLang>`, or null when
 * none is stale: `"mode": "stale"`, each item with `stale` and, where there is one,
 * `previous` (its translation now). A `description` item is a sentence, a `tags` item one
 * tag per line. `translation` is null where there is no file (only `i18n` items then).
 */
/**
 * @typedef {import('../scripts/translations-core.mjs').TemplateTranslation} TemplateTranslation
 * @typedef {{ key: string, text: string, stale?: string, previous?: string, [field: string]: unknown }} JobItem
 */

function makeStaleJob(template, translation, sourceLang, targetLang) {
  const byKey = new Map(textElements(template).map(({ key, el }) => [key, el]))
  const cues = new Map(captionCues(template).map(({ key, cue }) => [key, cue]))
  /** @type {JobItem[]} */
  const items = []
  for (const { key, reason } of translation ? staleItems(template, translation) : []) {
    /** @type {JobItem} */
    let item
    if (key === NAME_KEY) item = nameItem(template, targetLang)
    else if (META_KEYS.includes(key)) item = { key, text: metaSource(template, key) }
    else if (cues.has(key)) item = cueItem(key, cues.get(key))
    else item = jobItem(key, byKey.get(key), targetLang)
    item.stale = reason
    const previous = byKey.has(key)
      ? translation.texts?.[key]
      : cues.has(key)
        ? translation.captions?.[/** @type {{ id: string }} */ (cues.get(key)).id]
        : translation[key]
    if (previous !== undefined)
      item.previous = Array.isArray(previous) ? previous.join('\n') : previous
    items.push(item)
  }
  for (const { key, reason } of staleI18nItems(template, targetLang)) {
    const meta = key.slice(I18N_PREFIX.length)
    /** @type {JobItem} */
    const item =
      meta === NAME_KEY
        ? { ...nameItem(template, targetLang), key }
        : { key, text: metaSource(template, meta) }
    item.stale = reason
    const previous = template.i18n[targetLang][meta]
    item.previous = Array.isArray(previous) ? previous.join('\n') : previous
    items.push(item)
  }
  if (!items.length) return null
  return {
    id: template.id,
    sourceLang,
    targetLang,
    name: template.name,
    category: template.category,
    mode: 'stale',
    items,
  }
}

/** The job for one template and language, or null when it has nothing to translate. */
export function makeJob(template, sourceLang, targetLang) {
  /** @type {JobItem[]} */
  const items = textElements(template)
    .filter(({ el }) => hasLanguage(el.text))
    .map(({ key, el }) => jobItem(key, el, targetLang))
  // a video template's caption cues with language, after the texts
  for (const { key, cue } of captionCues(template))
    if (hasLanguage(cue.text)) items.push(cueItem(key, cue))
  if (!items.length) return null
  // the template's name (the gallery's and the document's), where it has none in `lang`
  if (targetLang !== 'en' && !template.i18n?.[targetLang]?.name)
    items.push(nameItem(template, targetLang))
  // a name or description of the target's `i18n` still pending (`EN: `) is translated into it
  // (template-semantics.md, Pending catalogue metadata); pending tags are the tags-i18n job's
  for (const meta of PENDING_JOB_KEYS)
    if (isPending(template.i18n?.[targetLang]?.[meta]))
      items.push(
        meta === NAME_KEY
          ? { ...nameItem(template, targetLang), key: I18N_PREFIX + meta }
          : { key: I18N_PREFIX + meta, text: metaSource(template, meta) },
      )
  return {
    id: template.id,
    sourceLang,
    targetLang,
    name: template.name,
    category: template.category,
    items,
  }
}

export function extract({ ids, lang, out, all = false, stale = false, root = TEMPLATES_ROOT }) {
  // stale metadata of a template's `i18n` may be in any language it holds
  if (!TRANSLATED_LANGS.includes(lang) && !(stale && /^[a-z]{2,3}$/.test(String(lang))))
    throw new Error(`--lang takes ${TRANSLATED_LANGS.join(', ')} (with --stale any i18n language)`)
  if (!out) throw new Error('--out <dir> is required')
  mkdirSync(out, { recursive: true })
  const families = readFamilies()
  const written = []
  for (const id of ids) {
    const template = readTemplate(id, root)
    const sourceLang = detectTemplateLanguage(template, families)
    // in its own language a template has no translation, but its `i18n` metadata may be stale
    const own = base(sourceLang) === lang
    if (own && !stale) continue
    const stored = stale && !own ? readTranslation(lang, id, root) : null
    if (!all && !stale && existsSync(translationPath(lang, id, root))) continue
    const job = stale
      ? makeStaleJob(template, stored, sourceLang, lang)
      : makeJob(template, sourceLang, lang)
    if (!job) continue
    writeFileSync(join(out, `${id}.${lang}.json`), JSON.stringify(job, null, 1) + '\n')
    written.push(job)
  }
  return written
}

const HAN = /\p{Script=Han}/u
const KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const HANGUL = /\p{Script=Hangul}/u
const KANA_HANGUL = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu
const LATIN = /\p{Script=Latin}/u
const GREEK_ONLY = /^[\p{Script=Greek}\P{L}]+$/u

/** The script a translation into Chinese, Japanese or Korean is written in, and its name. */
const OWN_SCRIPT = {
  zh: { re: HAN, name: 'Chinese' },
  ja: { re: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u, name: 'Japanese' },
  ko: { re: HANGUL, name: 'Korean' },
}

const letters = (text) => text.toLowerCase().replace(/[^\p{L}]/gu, '')
const count = (text, re) => text.match(re)?.length ?? 0

/**
 * The text to store for a zh, ja or ko item: a name, address or handle kept in its own
 * letters keeps its original punctuation and spacing too (no Chinese commas or dropped
 * spaces inside Latin text); anything else is the translation as written.
 */
export function keptOriginal(item, lang) {
  const t = item.translation
  if (!OWN_SCRIPT[lang] || typeof t !== 'string' || OWN_SCRIPT[lang].re.test(t)) return t
  const own = letters(t)
  return own && own === letters(item.text) ? item.text : t
}

/** What is wrong with one translated item (empty when nothing). */
export function itemProblems(item, lang) {
  const out = []
  if (typeof item.translation !== 'string' || !item.translation.trim())
    return [`${item.key}: no translation`]
  const t = keptOriginal(item, lang)
  if (placeholders(t).join() !== placeholders(item.text).join())
    out.push(`${item.key}: placeholders differ from the source`)
  const checked = !item.confirmed
  // a longer text left untranslated (a name or a short brand line may stay as it is)
  const own = OWN_SCRIPT[lang]
  const long = item.text.trim().split(/\s+/).length > 3 || count(item.text, CJK_CHAR) > 6
  if (own && checked && !own.re.test(t) && hasLanguage(item.text) && long && t !== item.text)
    out.push(`${item.key}: no ${own.name} in the ${lang} translation`)
  // a handle, domain or e-mail address kept as it is
  const identifier = t === item.text && !/\s/.test(t) && /[.@]/.test(t)
  if (identifier) return out
  const latinTarget = LATIN_LANGS.includes(lang)
  if (latinTarget && checked && (KANA_HANGUL.test(t) || (HAN.test(t) && !HAN.test(item.text))))
    out.push(`${item.key}: CJK characters in the ${lang} translation`)
  if (lang === 'zh' && checked && KANA_HANGUL.test(t))
    out.push(`${item.key}: Japanese kana or Korean hangul in the zh translation`)
  if (lang === 'ja' && checked && HANGUL.test(t))
    out.push(`${item.key}: Korean hangul in the ja translation`)
  if (
    lang === 'ja' &&
    checked &&
    t === item.text &&
    !KANA.test(t) &&
    count(t, /\p{Script=Han}/gu) > 8
  )
    out.push(`${item.key}: Chinese text kept as it is in the ja translation`)
  if (lang === 'ko' && checked && (KANA.test(t) || HAN.test(t)))
    out.push(`${item.key}: Japanese kana or Chinese characters in the ko translation`)
  if (
    lang === 'es' &&
    checked &&
    (count(t, /\?/g) > count(t, /¿/g) || count(t, /!/g) > count(t, /¡/g))
  )
    out.push(`${item.key}: a question or exclamation without its opening ¿ or ¡`)
  // a short Greek word or symbol (a classics class, an axis named λ) may stay
  const greek = GREEK_ONLY.test(t) && t.trim().split(/\s+/).length <= 3
  if (latinTarget && checked && !LATIN.test(t) && /\p{L}/u.test(t) && !greek)
    out.push(`${item.key}: no Latin letters in the ${lang} translation`)
  return out
}

/** Curly double quotes “ ” and ‘ ’ instead of corner or straight ones, in Korean text. */
export function koQuotes(text) {
  if (!HANGUL.test(text)) return text
  return text
    .replace(/「/g, '“')
    .replace(/」/g, '”')
    .replace(/『/g, '‘')
    .replace(/』/g, '’')
    .replace(/"([^"\n]*)"/g, '“$1”')
}

/**
 * A translation as it is stored (docs/spec/template-semantics.md, Translations,
 * Typography): Chinese and Japanese with no space between CJK and Latin or digits,
 * Chinese quotes “” ‘’, Japanese 「」『』, Korean “” ‘’, Spanish « ».
 */
export function polish(text, lang) {
  if (lang === 'zh') return zhQuotes(cjkSpacing(text))
  if (lang === 'ja') return cjkSpacing(jaQuotes(text))
  if (lang === 'ko') return koQuotes(text)
  if (lang === 'es') return text.replace(/"([^"\n]*)"/g, '«$1»')
  return text
}

/** The stored value of a metadata item's translation: tags one per line. */
const metaValue = (key, text) =>
  key === 'tags'
    ? text
        .split('\n')
        .map((tag) => tag.trim())
        .filter(Boolean)
    : text

/**
 * A translation file from a job; keeps catalogue metadata and unchanged text sizes, and
 * records the hash of each item's source (`source`, last). A `stale` job is merged into
 * `previous` (mergeStale).
 */
export function translationFromJob(
  job,
  template,
  families,
  previous = /** @type {TemplateTranslation | null} */ (null),
) {
  const keys = new Set(textElements(template).map(({ key }) => key))
  const cueIds = new Set(captionCues(template).map(({ cue }) => cue.id))
  const problems = []
  /** @type {Record<string, string>} */
  const texts = {}
  /** @type {Record<string, string>} */
  const captions = {}
  /** @type {Record<string, unknown>} */
  const meta = {}
  /** @type {Record<string, string>} */
  const source = {}
  // metadata of the template's own `i18n`: written into the template (apply)
  const i18n = { meta: {}, source: {} }
  const fileItems = job.items.filter((item) => !isI18nItem(item))
  for (const item of job.items.filter(isI18nItem)) {
    const key = item.key.slice(I18N_PREFIX.length)
    const asked =
      job.mode === 'stale'
        ? META_KEYS.includes(key)
        : PENDING_JOB_KEYS.includes(key) && isPending(template.i18n?.[job.targetLang]?.[key])
    if (!asked || !template.i18n?.[job.targetLang])
      problems.push(`${item.key}: no such metadata in i18n.${job.targetLang} of ${job.id}`)
    problems.push(...itemProblems(item, job.targetLang))
    if (typeof item.translation === 'string')
      i18n.meta[key] = metaValue(key, polish(item.translation, job.targetLang))
    i18n.source[key] = sourceHash(item.text)
  }
  if (!fileItems.length) return { problems, translation: null, i18n }
  if (job.mode === 'stale' && !previous)
    return { problems: [`a stale job needs the stored translation of ${job.id}`] }
  for (const item of fileItems) {
    if (META_KEYS.includes(item.key)) {
      problems.push(...itemProblems(item, job.targetLang))
      if (typeof item.translation === 'string')
        meta[item.key] = metaValue(item.key, polish(item.translation, job.targetLang))
      source[item.key] = sourceHash(item.text)
      continue
    }
    if (isCueItem(item)) {
      const id = item.key.slice(CUE_PREFIX.length)
      if (!cueIds.has(id)) problems.push(`${item.key}: no such caption cue in ${job.id}`)
      problems.push(...itemProblems(item, job.targetLang))
      source[item.key] = sourceHash(item.text)
      const kept = typeof item.translation === 'string' ? keptOriginal(item, job.targetLang) : null
      if (kept !== null && kept !== item.text) captions[id] = polish(kept, job.targetLang)
      continue
    }
    if (!keys.has(item.key)) problems.push(`${item.key}: no such text in ${job.id}`)
    problems.push(...itemProblems(item, job.targetLang))
    source[item.key] = sourceHash(item.text)
    // a text kept as it is stays the source's, its quotes and spacing included
    const kept = typeof item.translation === 'string' ? keptOriginal(item, job.targetLang) : null
    if (kept !== null && kept !== item.text) texts[item.key] = polish(kept, job.targetLang)
  }
  if (problems.length) return { problems }
  if (job.mode === 'stale')
    return {
      problems,
      translation: mergeStale(job, template, families, previous, texts, meta, source, captions),
      i18n,
    }
  // every text kept as it is: `texts` stays empty, which records that it needs none
  const fonts = fontsFor(template, texts, job.targetLang, families)
  /** @type {TemplateTranslation & Record<string, unknown>} */
  const translation = { texts }
  if (Object.keys(captions).length) translation.captions = captions
  for (const key of META_KEYS) if (previous?.[key] !== undefined) translation[key] = previous[key]
  if (Object.keys(fonts).length) translation.fonts = fonts
  Object.assign(translation, meta)
  /** @type {Record<string, number>} */
  const sizes = {}
  for (const [key, size] of Object.entries(previous?.sizes ?? {}))
    if (/** @type {TemplateTranslation} */ (previous).texts?.[key] === texts[key]) sizes[key] = size
  if (Object.keys(sizes).length) translation.sizes = sizes
  const turns = (previous?.turns ?? []).filter(
    (key) => /** @type {TemplateTranslation} */ (previous).texts?.[key] === texts[key],
  )
  if (turns.length) translation.turns = turns
  // the metadata kept from the stored file keeps the hash it was translated from
  for (const key of META_KEYS)
    if (!(key in source) && translation[key] !== undefined && previous?.source?.[key])
      source[key] = /** @type {Record<string, string>} */ (previous.source)[key]
  translation.source = source
  return { problems, translation, i18n }
}

/**
 * A stale job merged into the stored translation: its texts replace or join the stored
 * ones (a text kept as it is leaves `texts`), fonts are chosen again for them only (a
 * stored font that still draws the text stays), their sizes and turns go, and their hashes are
 * recorded; every other text, font, size and the metadata stay. Caption cues merge as texts
 * do. Keys of elements and cues that are gone are dropped. Texts, cues, fonts and hashes
 * follow the template's order.
 */
function mergeStale(job, template, families, previous, jobTexts, meta, jobSource, jobCaptions) {
  const order = textElements(template).map(({ key }) => key)
  const touched = new Set(job.items.map((item) => item.key))
  // caption cues: the job's replace or join the stored ones, in the template's order
  const cueKeys = captionCues(template).map(({ key }) => key)
  const captions = {}
  for (const key of cueKeys) {
    const id = key.slice(CUE_PREFIX.length)
    if (touched.has(key)) {
      if (id in jobCaptions) captions[id] = jobCaptions[id]
    } else if (typeof previous.captions?.[id] === 'string') captions[id] = previous.captions[id]
  }
  const inOrder = (map) =>
    Object.fromEntries(order.filter((key) => key in map).map((key) => [key, map[key]]))
  const texts = {}
  for (const key of order)
    if (touched.has(key)) {
      if (key in jobTexts) texts[key] = jobTexts[key]
    } else if (typeof previous.texts?.[key] === 'string') texts[key] = previous.texts[key]
  const base = previous.fonts ?? {}
  const fonts = {}
  for (const key of order) if (!touched.has(key) && base[key]) fonts[key] = base[key]
  Object.assign(fonts, fontsFor(template, jobTexts, job.targetLang, families, base))
  const sizes = {}
  for (const [key, size] of Object.entries(previous.sizes ?? {}))
    if (order.includes(key) && previous.texts?.[key] === texts[key]) sizes[key] = size
  const source = { ...previous.source, ...jobSource }
  const out = {}
  for (const key of Object.keys(previous)) {
    if (key === 'texts') {
      out.texts = texts
      if (!('captions' in previous) && Object.keys(captions).length) out.captions = captions
      if (!('fonts' in previous) && Object.keys(fonts).length) out.fonts = inOrder(fonts)
    } else if (key === 'captions') {
      if (Object.keys(captions).length) out.captions = captions
    } else if (key === 'fonts') {
      if (Object.keys(fonts).length) out.fonts = inOrder(fonts)
    } else if (key === 'sizes') {
      if (Object.keys(sizes).length) out.sizes = sizes
    } else if (key === 'turns') {
      const turns = previous.turns.filter((k) => !touched.has(k) && order.includes(k))
      if (turns.length) out.turns = turns
    } else if (key !== 'source') out[key] = key in meta ? meta[key] : previous[key]
  }
  for (const key of META_KEYS) if (key in meta && !(key in out)) out[key] = meta[key]
  out.source = {
    ...inOrder(source),
    ...Object.fromEntries(cueKeys.filter((key) => key in source).map((key) => [key, source[key]])),
    ...Object.fromEntries(
      META_KEYS.filter((key) => key in source).map((key) => [key, source[key]]),
    ),
  }
  return out
}

export function writeTranslation(lang, id, translation, root = TEMPLATES_ROOT) {
  const path = translationPath(lang, id, root)
  mkdirSync(resolve(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify(translation, null, 2) + '\n')
}

/**
 * The template's `i18n.<lang>` metadata set to `meta` and its hashes to `source` (merged
 * into the entry's own), changing no other byte of the template file.
 */
function writeI18n(root, id, lang, meta, source) {
  const path = join(root, 'templates', `${id}.json`)
  const text = readFileSync(path, 'utf8')
  const entry = JSON.parse(text).i18n[lang]
  const out = setI18nMembers(text, { [lang]: { ...meta, source: { ...entry.source, ...source } } })
  if (out !== text) writeFileSync(path, out)
}

/**
 * Records the source as it is now (`source`) in every stored translation of `ids` (default
 * all) in `langs` that has none, and in every `i18n` entry of those templates that has
 * none (`entries` counts them; `langs` default: every language); a file or an entry with
 * hashes keeps them. The 2026-10-31 baseline.
 * @param {{ root?: string, ids?: string[] | null, langs?: string[] | null }} [options]
 */
export function baseline({ root = TEMPLATES_ROOT, ids = null, langs = null } = {}) {
  let written = 0
  let kept = 0
  let entries = 0
  for (const id of ids ?? allIds(root)) {
    const path = join(root, 'templates', `${id}.json`)
    if (!existsSync(path)) continue
    const text = readFileSync(path, 'utf8')
    const template = JSON.parse(text)
    /** @type {Record<string, Record<string, unknown>>} */
    const sources = {}
    for (const lang of i18nLangs(template)) {
      if (langs && !langs.includes(lang)) continue
      if (template.i18n[lang].source) continue
      const source = currentI18nSource(template, lang)
      if (Object.keys(source).length) sources[lang] = { source }
    }
    if (!Object.keys(sources).length) continue
    writeFileSync(path, setI18nMembers(text, sources))
    entries += Object.keys(sources).length
  }
  for (const lang of langs ?? TRANSLATED_LANGS) {
    const dir = join(root, 'translations', lang)
    if (!existsSync(dir)) continue
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      const id = file.slice(0, -'.json'.length)
      if (ids && !ids.includes(id)) continue
      if (!existsSync(join(root, 'templates', file))) continue
      const translation = /** @type {TemplateTranslation} */ (readTranslation(lang, id, root))
      if (translation.source) {
        kept++
        continue
      }
      translation.source = currentSource(readTemplate(id, root), translation)
      writeTranslation(lang, id, translation, root)
      written++
    }
  }
  return { written, kept, entries }
}

/** zh-TW's own sizes: those of `sizes` that differ from the inherited zh ones. */
export function ownSizes(sizes, inherited = {}) {
  return Object.fromEntries(Object.entries(sizes).filter(([key, size]) => size !== inherited[key]))
}

/**
 * Keeps zh-TW's own sizes only for texts whose zh text did not change (`previous` and
 * `current` are the zh translation before and after); the file goes when none is left.
 */
function pruneZhTwSizes(id, previous, current, root) {
  const path = translationPath('zh-TW', id, root)
  if (!existsSync(path)) return
  const sizes = {}
  for (const [key, size] of Object.entries(JSON.parse(readFileSync(path, 'utf8')).sizes ?? {}))
    if (previous?.texts?.[key] === current.texts[key]) sizes[key] = size
  if (Object.keys(sizes).length) writeTranslation('zh-TW', id, { sizes }, root)
  else rmSync(path)
}

export function apply({ dir, root = TEMPLATES_ROOT }) {
  const families = readFamilies()
  const results = []
  for (const name of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    let job
    try {
      job = JSON.parse(readFileSync(join(dir, name), 'utf8'))
    } catch (err) {
      results.push({ file: name, problems: [`not JSON: ${/** @type {Error} */ (err).message}`] })
      continue
    }
    // a language outside the translated ones: only stale metadata of a template's `i18n`
    const known =
      TRANSLATED_LANGS.includes(job?.targetLang) ||
      (job?.mode === 'stale' && Array.isArray(job.items) && job.items.every(isI18nItem))
    if (!job?.id || !known || !Array.isArray(job.items)) {
      results.push({ file: name, problems: ['not a translation job'] })
      continue
    }
    if (!existsSync(join(root, 'templates', `${job.id}.json`))) {
      results.push({ file: name, problems: [`no template ${job.id}`] })
      continue
    }
    const template = readTemplate(job.id, root)
    const previous = readTranslation(job.targetLang, job.id, root)
    const { problems, translation, i18n } = translationFromJob(job, template, families, previous)
    if (!problems.length && translation) {
      writeTranslation(job.targetLang, job.id, translation, root)
      if (job.targetLang === 'zh') pruneZhTwSizes(job.id, previous, translation, root)
    }
    const i18nWritten = !problems.length && !!i18n && Object.keys(i18n.source).length > 0
    if (i18nWritten) writeI18n(root, job.id, job.targetLang, i18n.meta, i18n.source)
    results.push({
      file: name,
      id: job.id,
      lang: job.targetLang,
      problems,
      written: (!!translation || i18nWritten) && !problems.length,
    })
  }
  return results
}

// ── check: render translated pages and measure every translated text ─────────────

/** Measures the text elements `ids` of the rendered page (run in the page). */
function measureInPage(ids) {
  const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
  const canvas = document.createElement('canvas')
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'))
  const out = {}
  for (const node of document.querySelectorAll('[data-el-type="text"]')) {
    const id = /** @type {HTMLElement} */ (node).dataset.elId
    if (!ids.includes(id)) continue
    const inner = node.firstElementChild
    if (!inner) continue
    const cs = getComputedStyle(inner)
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing
    // a word breaks only at spaces; CJK between any two characters (only an HTML element has innerText)
    const words = /** @type {string} */ (
      /** @type {HTMLElement} */ (inner).innerText ?? inner.textContent
    )
      .split(/\s+/)
      .flatMap((w) => (CJK.test(w) ? [...w] : [w]))
      .filter(Boolean)
    const padding = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)
    const widest = Math.max(0, ...words.map((w) => ctx.measureText(w).width))
    // Latin words the browser set on more than one line (one client rect per line)
    const broken = []
    const walker = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT)
    for (let n = walker.nextNode(); n; n = walker.nextNode())
      for (const match of /** @type {Text} */ (n).data.matchAll(/[^\s\-‐]{2,}/g)) {
        if (CJK.test(match[0])) continue
        const range = document.createRange()
        range.setStart(n, match.index)
        range.setEnd(n, match.index + match[0].length)
        const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5)
        if (rects.length > 1) broken.push(match[0])
      }
    out[id] = {
      boxW: node.clientWidth - padding,
      boxH: node.clientHeight,
      contentH: inner.scrollHeight,
      widest: Math.round(widest * 10) / 10,
      broken,
      nowrap: cs.whiteSpace === 'pre',
      lineW: cs.whiteSpace === 'pre' ? inner.scrollWidth : 0,
    }
  }
  return out
}

/**
 * Where the rendered page puts ink (run in the page): each shown text's line boxes, a
 * sixth of their height off the top and the bottom (a glyph rarely fills its line box),
 * the box of each shown shape, line, chart and table, 4 px wider all round (a stroke is
 * drawn across the edge), and the opaque parts of each shown picture; `{ id: { text, rects: [[left, top, right, bottom]…] } }`.
 */
function inkInPage() {
  // a picture's opaque parts (alpha 50% or more), in runs of cells of a 96-column grid,
  // within the element's box and turned with it (null when its pixels cannot be read)
  const opaqueRects = (node, img) => {
    const turn = node.style.transform
    node.style.transform = 'none'
    const box = node.getBoundingClientRect()
    const ir = img.getBoundingClientRect()
    node.style.transform = turn
    const deg = Number(/rotate\((-?[\d.]+)deg\)/.exec(turn)?.[1] ?? 0)
    const cos = Math.cos((deg * Math.PI) / 180)
    const sin = Math.sin((deg * Math.PI) / 180)
    const cx = (box.left + box.right) / 2
    const cy = (box.top + box.bottom) / 2
    const turned = (l, t, r, b) => {
      const xs = []
      const ys = []
      for (const [x, y] of [
        [l, t],
        [r, t],
        [l, b],
        [r, b],
      ]) {
        xs.push(cx + (x - cx) * cos - (y - cy) * sin)
        ys.push(cy + (x - cx) * sin + (y - cy) * cos)
      }
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    }
    const cols = 96
    const rows = Math.max(1, Math.round((cols * ir.height) / ir.width))
    const canvas = document.createElement('canvas')
    canvas.width = cols
    canvas.height = rows
    const ctx = /** @type {CanvasRenderingContext2D} */ (
      canvas.getContext('2d', { willReadFrequently: true })
    )
    let alpha
    try {
      ctx.drawImage(img, 0, 0, cols, rows)
      alpha = ctx.getImageData(0, 0, cols, rows).data
    } catch {
      return null
    }
    const opaque = (x, y) => alpha[(y * cols + x) * 4 + 3] >= 128
    const cw = ir.width / cols
    const ch = ir.height / rows
    const out = []
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        if (!opaque(x, y)) continue
        let end = x
        while (end + 1 < cols && opaque(end + 1, y)) end++
        const l = Math.max(box.left, ir.left + x * cw)
        const t = Math.max(box.top, ir.top + y * ch)
        const r = Math.min(box.right, ir.left + (end + 1) * cw)
        const b = Math.min(box.bottom, ir.top + (y + 1) * ch)
        if (r > l && b > t) out.push(deg ? turned(l, t, r, b) : [l, t, r, b])
        x = end
      }
    return out
  }
  const out = {}
  const types = ['text', 'image', 'shape', 'line', 'chart', 'table']
  for (const node of document.querySelectorAll(types.map((t) => `[data-el-type="${t}"]`).join())) {
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    const text = /** @type {HTMLElement} */ (node).dataset.elType === 'text'
    let rects
    if (text) {
      // the text nodes' own boxes (a range over the element would add its blocks' boxes)
      rects = []
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const range = document.createRange()
        range.selectNodeContents(n)
        for (const r of range.getClientRects())
          if (r.width > 0.5 && r.height > 0.5)
            rects.push([r.left, r.top + r.height / 6, r.right, r.bottom - r.height / 6])
      }
    } else {
      // 4 px round the box: a stroke is drawn across its edge
      const r = node.getBoundingClientRect()
      rects =
        r.width > 0.5 && r.height > 0.5 ? [[r.left - 4, r.top - 4, r.right + 4, r.bottom + 4]] : []
      const img = /** @type {HTMLImageElement | null} */ (
        /** @type {HTMLElement} */ (node).dataset.elType === 'image' && node.querySelector('img')
      )
      if (rects.length && img?.complete && img.naturalWidth) rects = opaqueRects(node, img) ?? rects
    }
    if (rects.length) out[/** @type {HTMLElement} */ (node).dataset.elId] = { text, rects }
  }
  return out
}

async function renderAndMeasure(
  page,
  template,
  index,
  elementIds,
  ink = /** @type {Record<string, unknown> | null} */ (null),
) {
  const { viewportOf } = await import('./lib/browser.mjs')
  await page.setViewportSize(viewportOf(template, index))
  await page.evaluate(([tpl, idx]) => window.__renderPage(tpl, idx), [template, index])
  if (ink) Object.assign(ink, await page.evaluate(inkInPage))
  return page.evaluate(measureInPage, elementIds)
}

/**
 * The area a text's line boxes `as` share with rectangles `bs`, line by line; an overlap
 * less than a quarter of the line deep is a near miss and does not count.
 */
const shared = (as, bs) => {
  let area = 0
  for (const [l, t, r, b] of as) {
    let line = 0
    let top = Infinity
    let bottom = -Infinity
    for (const [l2, t2, r2, b2] of bs) {
      const w = Math.min(r, r2) - Math.max(l, l2)
      const h = Math.min(b, b2) - Math.max(t, t2)
      if (w <= 0 || h <= 0) continue
      line += w * h
      top = Math.min(top, Math.max(t, t2))
      bottom = Math.max(bottom, Math.min(b, b2))
    }
    // rectangles of the other may overlap each other: never more than the line itself
    if (bottom - top >= (b - t) / 4) area += Math.min(line, (r - l) * (b - t))
  }
  return area
}
const areaOf = (rects) => rects.reduce((n, [l, t, r, b]) => n + (r - l) * (b - t), 0)
const bounds = (rects) =>
  rects.reduce(
    (a, r) => [
      Math.min(a[0], r[0]),
      Math.min(a[1], r[1]),
      Math.max(a[2], r[2]),
      Math.max(a[3], r[3]),
    ],
    [Infinity, Infinity, -Infinity, -Infinity],
  )

/** The least share of a text's ink newly on another element that counts as a collision. */
const MIN_COLLISION = 0.01

/**
 * Collisions a translation brings (template-semantics.md, Translations, Collisions): for
 * each of the `ids` (translated texts), the other elements its ink runs into in the
 * translated render (`ink`) beyond what it shared with them in the source's (`sourceInk`,
 * inkInPage): more than 1% of its ink area more, on the other element both where it is
 * and where it was (a text is not blamed for a neighbour that moved into it). A text set
 * on another element by design (half its ink or more on it in the source) never counts,
 * and a text counts only where its ink reaches past the source's (2 px slack). Returns
 * `{ id: [{ id, more }…] }` for the colliding texts only (`more`: the share of the text's
 * ink area newly on the other element).
 */
export function newCollisions(ink, sourceInk, ids) {
  const out = {}
  for (const id of ids) {
    const mine = ink[id]
    const was = sourceInk[id]
    if (!mine || !was) continue
    const [l, t, r, b] = bounds(mine.rects)
    const [l0, t0, r0, b0] = bounds(was.rects)
    if (l >= l0 - 2 && t >= t0 - 2 && r <= r0 + 2 && b <= b0 + 2) continue
    const area = areaOf(mine.rects)
    const area0 = areaOf(was.rects)
    const hit = []
    for (const other of Object.keys(ink)) {
      if (other === id) continue
      if (!sourceInk[other]) continue
      const then = sourceInk[other].rects
      const before = shared(was.rects, then)
      if (before >= 0.5 * area0) continue
      // where the other is now and where it was: a text is not blamed for one that moved
      // into it
      const now = Math.min(shared(mine.rects, ink[other].rects), shared(mine.rects, then))
      const more = (now - before) / area
      // a small text under a big one: a tenth of the small one's ink covered counts too
      const covered = ink[other].text ? (now - before) / areaOf(ink[other].rects) : 0
      if (more > MIN_COLLISION || covered > 0.1) hit.push({ id: other, more })
    }
    if (hit.length) out[id] = hit
  }
  return out
}

/** Why a measured text overflows (null when it fits); `original` is the source's measure. */
export function overflowOf(m, original, fontSize) {
  if (!m) return null
  if (m.nowrap && m.lineW > m.boxW + 1)
    return `line ${Math.round(m.lineW)}px wider than box ${Math.round(m.boxW)}px`
  if (m.widest > m.boxW + 1)
    return `word ${Math.round(m.widest)}px wider than box ${Math.round(m.boxW)}px`
  const slack = Math.max(2, fontSize * 0.15)
  const room = Math.max(m.boxH, original?.contentH ?? 0)
  if (m.contentH > room + slack)
    return `text ${Math.round(m.contentH)}px taller than ${original && original.contentH > m.boxH ? 'the original text' : 'its box'} ${Math.round(room)}px`
  return null
}

/**
 * The next size down from `current` for text sized `own`: the first shrink step whose
 * half-point size is smaller (rounding can keep a small size where it was), none
 * below 70%.
 */
export function smallerSize(own, current) {
  return SHRINK_STEPS.filter((s) => s >= MIN_SCALE)
    .map((s) => scaledSize(own, s))
    .find((size) => size < current)
}

/** Every key a translation changes: its text, family or size. */
const changedKeys = (translation) => [
  ...new Set(['texts', 'fonts', 'sizes'].flatMap((field) => Object.keys(translation[field] ?? {}))),
]

/** The auto-layout done-check's flow checks, run on the actual exported document. */
function measureFlowInPage(viewportWidth) {
  const out = []
  const sw = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth)
  if (sw > viewportWidth + 1)
    out.push({ id: null, problem: `horizontal overflow ${sw} > ${viewportWidth}` })
  const texts = [...document.querySelectorAll('[data-el-type="text"]')]
  for (const el of texts) {
    if (!el.checkVisibility({ opacityProperty: false, visibilityProperty: true })) continue
    const range = document.createRange()
    range.selectNodeContents(el)
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5)
    if (!rects.length) continue
    const ink = rects.reduce(
      (a, r) => [
        Math.min(a[0], r.left),
        Math.min(a[1], r.top),
        Math.max(a[2], r.right),
        Math.max(a[3], r.bottom),
      ],
      [Infinity, Infinity, -Infinity, -Infinity],
    )
    // A fixed instrument may carry a scrolling tape beyond the viewport. Its parked
    // offscreen labels are intentional; visible labels still receive every fit check.
    if (ink[3] < 0 || ink[1] > innerHeight) {
      let fixed = false
      for (
        let n = /** @type {Element | null} */ (el);
        n && n !== document.body;
        n = n.parentElement
      )
        if (getComputedStyle(n).position === 'fixed') fixed = true
      if (fixed) continue
    }
    // CTA bars and accordions copy text without ids; retain the source key in reports.
    const id =
      el.getAttribute('data-el-id') ??
      texts
        .find(
          (n) =>
            n.hasAttribute('data-el-id') &&
            n.getAttribute('data-name') === el.getAttribute('data-name') &&
            n.textContent === el.textContent,
        )
        ?.getAttribute('data-el-id')
    if (ink[2] > viewportWidth + 2 || ink[0] < -2) {
      let scroller = false
      for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
        const ox = getComputedStyle(n).overflowX
        if (ox === 'auto' || ox === 'scroll') scroller = true
      }
      if (!scroller) out.push({ id, problem: 'text past the viewport' })
    }
    for (
      let n = /** @type {Element | null} */ (el);
      n && n !== document.body;
      n = n.parentElement
    ) {
      const cs = getComputedStyle(n)
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
      if (cs.overflowX === 'auto' || cs.overflowX === 'scroll') break
      const r = n.getBoundingClientRect()
      const clipped =
        (cs.overflowY !== 'visible' && (ink[1] < r.top - 3 || ink[3] > r.bottom + 3)) ||
        (cs.overflowX !== 'visible' && (ink[0] < r.left - 3 || ink[2] > r.right + 3))
      if (clipped && r.width > 0 && r.height > 0) {
        const by = n === el ? '' : ` by ${n.getAttribute('data-el-id') ?? n.tagName.toLowerCase()}`
        out.push({ id, problem: `text clipped${by}` })
        break
      }
    }
  }
  return out
}

const FLOW_WIDTHS = [
  { width: 1280, height: 900 },
  { width: 768, height: 1024 },
  { width: 390, height: 844 },
]

async function flowProblems(exported, url, pageId, shots) {
  const out = new Map()
  for (const viewport of FLOW_WIDTHS) {
    await exported.setViewportSize(viewport)
    await exported.goto(url, { waitUntil: 'load' })
    await exported.evaluate(() => document.fonts.ready)
    // Match the auto-layout done-check: let entrance motion settle before measuring ink.
    await exported.waitForTimeout(400)
    for (const { id, problem } of await exported.evaluate(measureFlowInPage, viewport.width)) {
      const key = id ? `${pageId}/${id}` : pageId
      const detail = `${problem} at ${viewport.width}px`
      out.set(key, out.has(key) ? `${out.get(key)}; ${detail}` : detail)
    }
    if (shots) await exported.screenshot({ path: `${shots}.${viewport.width}.png`, fullPage: true })
  }
  return out
}

/** Check flow exports at three widths, and absolute pages against their source boxes. */
export async function checkTemplate(
  page,
  template,
  translation,
  lang,
  { fixSizes, shots, inline, exported },
) {
  const sizes = { ...(translation.sizes ?? {}) }
  const turns = new Set(translation.turns ?? [])
  const byKey = new Map(textElements(template).map((t) => [t.key, t]))
  const shown = () => ({ ...translation, sizes, turns: [...turns] })
  const remaining = []
  const fixed = []
  let exportedPages = null
  const clearExports = async () => {
    if (exportedPages)
      await page.evaluate((urls) => urls.forEach((url) => URL.revokeObjectURL(url)), exportedPages)
    exportedPages = null
  }
  for (let index = 0; index < template.pages.length; index++) {
    const pageId = template.pages[index].id
    const keys = changedKeys(translation).filter((k) => byKey.get(k)?.page.id === pageId)
    const flow =
      !!template.pages[index].autoLayout &&
      (template.category === 'website' || template.category === 'mobile-app')
    if (!keys.length && !flow) continue
    const elementIds = keys.map(
      (k) => /** @type {ReturnType<typeof textElements>[number]} */ (byKey.get(k)).el.id,
    )
    const keyOf = new Map(
      keys.map((k) => [
        /** @type {ReturnType<typeof textElements>[number]} */ (byKey.get(k)).el.id,
        k,
      ]),
    )
    let original = null
    // a turned box is measured top-aligned: centred text overflowing on both sides would
    // count only the half below the box
    const measurable = () => {
      const translated = applyTranslation(template, shown(), lang)
      for (const { key, el } of textElements(translated))
        if (turns.has(key)) delete el.verticalAlign
      return translated
    }
    // where the source and the translation put ink, for the collision check
    /** @type {Record<string, unknown>} */
    let ink = {}
    let sourceInk = null
    const render = async () => {
      ink = {}
      return renderAndMeasure(page, inline(measurable()), index, elementIds, ink)
    }
    const flowRender = async (capture = false) => {
      if (!exportedPages) {
        const translated = inline(applyTranslation(template, shown(), lang))
        translated.kind = template.category === 'mobile-app' ? 'app' : 'site'
        exportedPages = await page.evaluate(async (t) => {
          const { pages } = await window.__exportHtml(t)
          return pages.map((html) => URL.createObjectURL(new Blob([html], { type: 'text/html' })))
        }, translated)
      }
      return flowProblems(
        exported,
        exportedPages[index],
        pageId,
        capture && shots ? join(shots, `${template.id}.${lang}.p${index + 1}`) : null,
      )
    }
    let measured = flow ? null : await render()
    const problems = async () => {
      if (flow) return flowRender()
      const out = new Map()
      for (const [id, m] of Object.entries(measured)) {
        const key = /** @type {string} */ (keyOf.get(id))
        const size =
          sizes[key] ??
          /** @type {ReturnType<typeof textElements>[number]} */ (byKey.get(key)).el.fontSize
        let problem = overflowOf(m, null, size)
        // a stacked vertical column sets a Latin word letter by letter (Stacked vertical boxes)
        if (
          !problem?.startsWith('word') &&
          m.broken?.length &&
          LATIN_LANGS.includes(lang) &&
          isStackedVertical(
            /** @type {ReturnType<typeof textElements>[number]} */ (byKey.get(key)).el,
          )
        )
          problem = `word ${JSON.stringify(m.broken[0])} broken across lines`
        // a turned box's lines spread across the column, centred, up to twice its width
        if (problem?.startsWith('text') && turns.has(key))
          problem =
            m.contentH > 2 * m.boxH + Math.max(2, size * 0.15)
              ? `text ${Math.round(m.contentH)}px thicker than twice its column ${Math.round(m.boxH)}px`
              : null
        // an auto-height box may already have grown in the source: compare with it
        else if (problem && problem.startsWith('text')) {
          original ??= await renderAndMeasure(page, inline(template), index, elementIds)
          problem = overflowOf(m, original[id], size)
        }
        if (problem) out.set(key, problem)
      }
      if (!sourceInk) {
        sourceInk = {}
        await renderAndMeasure(page, inline(template), index, [], sourceInk)
        // not counted: a drawn path, whose box is mostly empty (a text near the line is
        // not on it), and a background, a picture or shape over half the page
        const { height = template.height, elements } = template.pages[index]
        const half = (template.width * height) / 2
        const skip = (els) => {
          for (const el of els) {
            if (el.type === 'shape' && el.path) delete sourceInk[el.id]
            if (el.type !== 'text' && el.width * el.height >= half) delete sourceInk[el.id]
            if (el.type === 'group') skip(el.children)
          }
        }
        skip(elements)
      }
      for (const [id, others] of Object.entries(
        newCollisions(
          ink,
          sourceInk,
          // a turned box runs across its column by design
          elementIds.filter((id) => !turns.has(keyOf.get(id))),
        ),
      )) {
        const key = keyOf.get(id)
        if (!out.has(key))
          out.set(
            key,
            `runs into ${others.map((o) => `${o.id} (${Math.round(o.more * 100)}% of its ink)`).join(', ')}`,
          )
      }
      return out
    }
    let over = await problems()
    while (fixSizes && over.size) {
      let stepped = false
      for (const [key, problem] of over) {
        if (!byKey.has(key)) continue
        // a Latin word wider than a stacked vertical column: the line runs along it
        // (template-semantics.md, Stacked vertical boxes in Latin languages)
        const text = translation.texts?.[key] ?? ''
        if (
          problem.startsWith('word') &&
          !turns.has(key) &&
          canTurn(
            /** @type {ReturnType<typeof textElements>[number]} */ (byKey.get(key)).el,
            text,
            lang,
          )
        ) {
          turns.add(key)
          stepped = true
          continue
        }
        const own = /** @type {ReturnType<typeof textElements>[number]} */ (byKey.get(key)).el
          .fontSize
        const next = smallerSize(own, sizes[key] ?? own)
        if (next === undefined) continue
        sizes[key] = next
        await clearExports()
        stepped = true
      }
      if (!stepped) break
      if (!flow) measured = await render()
      over = await problems()
    }
    // a collision that 70% does not clear is not the size's to fix: the text keeps its size
    for (const [key, problem] of over)
      if (problem.startsWith('runs into') && sizes[key] !== translation.sizes?.[key]) {
        if (translation.sizes?.[key] === undefined) delete sizes[key]
        else sizes[key] = translation.sizes[key]
      }
    for (const [key, problem] of over)
      remaining.push({
        key,
        problem,
        text: translation.texts[key] ?? byKey.get(key)?.el.text ?? '',
      })
    if (shots && flow) await flowRender(true)
    else if (shots) {
      await renderAndMeasure(page, inline(applyTranslation(template, shown(), lang)), index, [])
      await page.locator('#artboard-page').screenshot({
        path: join(shots, `${template.id}.${lang}.p${index + 1}.png`),
        scale: 'device',
      })
    }
  }
  for (const [key, size] of Object.entries(sizes))
    if (size !== translation.sizes?.[key]) fixed.push({ key, size })
  for (const key of turns) if (!translation.turns?.includes(key)) fixed.push({ key, turned: true })
  const out = { ...translation }
  if (Object.keys(sizes).length) out.sizes = sizes
  if (turns.size) out.turns = [...byKey.keys()].filter((key) => turns.has(key))
  // the source hashes stay last in the file
  if (out.source) {
    const { source } = out
    delete out.source
    out.source = source
  }
  await clearExports()
  return { translation: out, remaining, fixed }
}

export async function check({
  ids,
  lang,
  fixSizes = false,
  shots = null,
  scale = 1,
  root = TEMPLATES_ROOT,
}) {
  if (!READER_LANGS.includes(lang)) throw new Error(`--lang takes ${READER_LANGS.join(', ')}`)
  const { inlineAssetsForRender, withRenderPage } = await import('./lib/browser.mjs')
  const families = readFamilies()
  const results = []
  if (shots) mkdirSync(shots, { recursive: true })
  // pictures are drawn: a cut-out's transparent margin is no collision (inkInPage)
  const inline = inlineAssetsForRender
  await withRenderPage(
    async (firstPage) => {
      const context = await firstPage
        .context()
        .browser()
        .newContext({ reducedMotion: 'reduce', deviceScaleFactor: scale })
      const page = await context.newPage()
      await page.goto(firstPage.url())
      await page.waitForFunction(() => typeof window.__renderPage === 'function')
      const exported = await context.newPage()
      try {
        for (const id of ids) {
          const template = readTemplate(id, root)
          const translation = await readerTranslation(template, lang, root, families)
          if (!translation) continue
          const started = Date.now()
          const result = await checkTemplate(page, template, translation, lang, {
            fixSizes,
            shots,
            inline,
            exported,
          })
          if (fixSizes && result.fixed.length)
            writeTranslation(
              lang,
              id,
              // zh-TW is generated: only its own sizes are stored
              lang === 'zh-TW'
                ? {
                    sizes: ownSizes(
                      result.translation.sizes,
                      readTranslation('zh', id, root)?.sizes,
                    ),
                  }
                : result.translation,
              root,
            )
          results.push({
            id,
            lang,
            texts: changedKeys(translation).length,
            ...result,
            translation: undefined,
          })
          const tag = result.remaining.length ? `⚠ ${result.remaining.length} overflow` : '✓'
          const turned = result.fixed.filter((f) => f.turned).length
          const sized = result.fixed.length - turned
          const fix =
            (sized ? `, ${sized} size(s) set` : '') + (turned ? `, ${turned} box(es) turned` : '')
          const seconds = ((Date.now() - started) / 1000).toFixed(1)
          console.log(
            `${tag}  ${id} (${lang}, ${changedKeys(translation).length} texts${fix}, ${seconds} s)`,
          )
          for (const r of result.remaining)
            console.log(`     ${r.key}: ${r.problem} — ${JSON.stringify(r.text).slice(0, 80)}`)
        }
      } finally {
        await context.close()
      }
    },
    { deviceScaleFactor: scale },
  )
  return results
}

async function main() {
  const { command, args, ids, flags } = parseArgs(process.argv.slice(2))
  const root = TEMPLATES_ROOT
  const select = (pool) => {
    if (flags.batch) return batchOf(ids.length ? ids : pool, flags.batch)
    if (!ids.length) fail(`${command}: name template ids or --batch k/N\n${USAGE}`)
    return ids
  }
  if (command === 'extract') {
    if (flags.all && flags.stale) fail('extract: --all or --stale, not both')
    const jobs = extract({
      ids: flags.stale && !ids.length && !flags.batch ? allIds(root) : select(allIds(root)),
      lang: flags.lang,
      out: flags.out,
      all: flags.all,
      stale: flags.stale,
    })
    const items = jobs.reduce((n, j) => n + j.items.length, 0)
    const chars = jobs.reduce((n, j) => n + j.items.reduce((m, i) => m + i.text.length, 0), 0)
    console.log(`✓ ${jobs.length} job(s), ${items} text(s), ${chars} characters → ${flags.out}`)
  } else if (command === 'apply') {
    if (!args[0]) fail(USAGE)
    const results = apply({ dir: resolve(args[0]) })
    let bad = 0
    for (const r of results) {
      if (r.problems.length) {
        bad++
        console.log(`✗ ${r.file}\n${r.problems.map((p) => `     ${p}`).join('\n')}`)
      } else
        console.log(
          `${r.written ? '✓' : '·'} ${r.file}${r.written ? '' : ' (nothing to translate)'}`,
        )
    }
    console.log(`${results.length - bad} applied, ${bad} with problems`)
    if (bad) process.exitCode = 1
  } else if (command === 'check') {
    const lang = flags.lang
    const results = await check({
      ids: select(await translatedIds(lang, root)),
      lang,
      fixSizes: !!flags['fix-sizes'],
      shots: flags.shots && resolve(flags.shots),
      scale: Number(flags.scale ?? (flags.shots ? 0.5 : 1)),
    })
    if (flags.report) writeFileSync(flags.report, JSON.stringify(results, null, 2))
    const over = results.reduce((n, r) => n + r.remaining.length, 0)
    const turned = results.reduce((n, r) => n + r.fixed.filter((f) => f.turned).length, 0)
    const fixed = results.reduce((n, r) => n + r.fixed.length, 0) - turned
    console.log(
      `${results.length} template(s): ${fixed} size(s) set, ${turned} box(es) turned, ${over} text(s) still overflow`,
    )
    if (over) process.exitCode = 1
  } else if (command === 'status') {
    const families = readFamilies()
    const ids = allIds(root)
    const templates = ids.map((id) => readTemplate(id, root))
    for (const lang of flags.lang ? [flags.lang] : TRANSLATED_LANGS) {
      const done = new Set(await translatedIds(lang, root))
      const needed = templates.filter(
        (t) => base(detectTemplateLanguage(t, families)) !== lang && makeJob(t, '', lang),
      )
      const missing = needed.filter((t) => !done.has(t.id)).length
      console.log(`${lang}: ${done.size} translated, ${missing} to translate (of ${needed.length})`)
    }
  } else if (command === 'stale') {
    const langs = flags.lang ? [flags.lang] : null
    const items = staleTranslations({ root, ids: ids.length ? ids : null, langs })
    if (flags.json) console.log(JSON.stringify(items, null, 1))
    else {
      for (const { id, lang, key, reason } of items)
        console.log(`${lang}  ${id}  ${key}  ${reason}`)
      const counts = staleCounts(items, langs ?? TRANSLATED_LANGS)
      console.log(
        `${items.length} stale item(s): ${Object.entries(counts)
          .map(([lang, n]) => `${lang} ${n}`)
          .join(', ')}`,
      )
    }
  } else if (command === 'baseline') {
    const { written, kept, entries } = baseline({
      root,
      ids: ids.length ? ids : null,
      langs: flags.lang ? [flags.lang] : null,
    })
    console.log(
      `${written} translation(s) given their source hashes, ${kept} had them; ${entries} i18n entr(ies) given theirs`,
    )
  } else fail(USAGE)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
