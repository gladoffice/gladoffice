#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Packs the template text translations into per-language shards, generating zh-TW with
 * OpenCC on the way (docs/spec/template-semantics.md, Translations):
 *   translations/<en|fr|zh>/<id>.json  →  generated/translations/<lang>/<xx>.json
 * Run before the web build and the dev servers (`translationsPlugin`), or on its own:
 *   node scripts/build-translations.mjs
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describePictures } from '../../artboard/src/template-rules/picture-sources.mjs'
import { detectTemplateLanguage, templateText } from './detect-lang.mjs'
import { altReader } from './picture-alts.mjs'
import {
  READER_LANGS,
  TRANSLATED_LANGS,
  drawProblems,
  isSimplifiedChinese,
  isTraditionalChinese,
  shardOf,
  translationElements,
  zhTwFromTemplate,
  zhTwFromZh,
} from './translations-core.mjs'

const here = dirname(fileURLToPath(import.meta.url))
export const TEMPLATES_ROOT = resolve(here, '..')

/** The fonts manifest's families (category and script subsets of every hosted family). */
let fontFamilies
export function readFamilies() {
  const path = join(TEMPLATES_ROOT, '..', 'fonts', 'hosted', 'manifest.json')
  return (fontFamilies ??= JSON.parse(readFileSync(path, 'utf8')).families)
}

export function readTemplate(id, root = TEMPLATES_ROOT) {
  return JSON.parse(readFileSync(join(root, 'templates', `${id}.json`), 'utf8'))
}

export const translationPath = (lang, id, root = TEMPLATES_ROOT) =>
  join(root, 'translations', lang, `${id}.json`)

/** A stored translation (en, fr or zh; zh-TW holds only its own `sizes`), or null. */
export function readTranslation(lang, id, root = TEMPLATES_ROOT) {
  const path = translationPath(lang, id, root)
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
}

/** What is wrong in a template's stored translations, in every reader language. */
export function storedProblems(template, families = readFamilies(), root = TEMPLATES_ROOT) {
  return READER_LANGS.flatMap((lang) => {
    const tr = readTranslation(lang, template.id, root)
    if (!tr) return []
    return drawProblems(template, tr, lang, families).map((p) => `${template.id} (${lang}): ${p}`)
  })
}

/** Ids with a reader translation, including generated zh-TW, sorted. */
export async function translatedIds(lang, root = TEMPLATES_ROOT) {
  if (lang === 'zh-TW') {
    const ids = []
    for (const file of readdirSync(join(root, 'templates')).filter((f) => f.endsWith('.json'))) {
      const id = file.slice(0, -'.json'.length)
      if (
        existsSync(translationPath('zh', id, root)) ||
        (await isSimplifiedTemplate(readTemplate(id, root)))
      )
        ids.push(id)
    }
    return ids.sort()
  }
  const dir = join(root, 'translations', lang)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .sort()
}

let converters = null
/**
 * Converters, loaded once: `toTw` makes the generated text with the interface's own
 * converter (tools/zh-tw.mjs: OpenCC s2twp and its Taiwan overrides), and two
 * character-level OpenCC ones.
 */
export async function chineseConverters() {
  if (!converters) {
    const OpenCC = await import('opencc-js')
    const { toTraditional } = await import('../../../tools/zh-tw.mjs')
    converters = {
      toTw: (text) => toTraditional(text, 'packages/templates/translations/zh'),
      cnToTw: OpenCC.Converter({ from: 'cn', to: 'tw' }),
      twToCn: OpenCC.Converter({ from: 'tw', to: 'cn' }),
    }
  }
  return converters
}

/** Whether a template's own text is Simplified Chinese. */
export async function isSimplifiedTemplate(template) {
  if (detectTemplateLanguage(template, readFamilies()) !== 'zh') return false
  const { cnToTw, twToCn } = await chineseConverters()
  return isSimplifiedChinese(templateText(template), cnToTw, twToCn)
}

const HAN = /\p{Script=Han}/u

/**
 * Why a template breaks the rule that Chinese is written in Simplified Chinese
 * (template-semantics.md, Translations): a Chinese template's text is Simplified and set
 * in families with Simplified glyphs, and every template's `i18n.zh` is Simplified.
 * Empty when it keeps it. `tools/zh-simplify.mjs` converts a template that does not.
 */
export async function chineseScriptProblems(template, families = readFamilies()) {
  const { cnToTw, twToCn } = await chineseConverters()
  const problems = []
  if (detectTemplateLanguage(template, families) === 'zh') {
    if (!isSimplifiedChinese(templateText(template), cnToTw, twToCn))
      problems.push(
        'text is Traditional Chinese: write it in Simplified Chinese (tools/zh-simplify.mjs)',
      )
    for (const { key, el, field } of translationElements(template))
      if (
        field === 'text' &&
        HAN.test(el.text) &&
        !families[el.fontFamily]?.subsets.includes('chinese-simplified')
      )
        problems.push(`${key}: ${el.fontFamily} has no Simplified Chinese glyphs`)
  }
  const zh = template.i18n?.zh
  const zhText = [zh?.name, zh?.description, ...(zh?.tags ?? [])].filter(Boolean).join('\n')
  if (isTraditionalChinese(zhText, cnToTw, twToCn)) problems.push('i18n.zh is Traditional Chinese')
  return problems
}

/** The languages a template has a translation in (the catalogue's `tr`). */
export async function translationLangs(template, root = TEMPLATES_ROOT) {
  const langs = TRANSLATED_LANGS.filter((lang) =>
    existsSync(translationPath(lang, template.id, root)),
  )
  if (langs.includes('zh') || (await isSimplifiedTemplate(template))) langs.push('zh-TW')
  return langs
}

/**
 * A template's translation for a reader's language, or null. zh-TW is generated, with
 * zh-TW's own sizes (`translations/zh-TW/<id>.json`, `{ sizes }`) where they are
 * smaller than the zh ones.
 */
export async function readerTranslation(
  template,
  lang,
  root = TEMPLATES_ROOT,
  families = readFamilies(),
) {
  if (lang !== 'zh-TW') return readTranslation(lang, template.id, root)
  const { toTw } = await chineseConverters()
  const zh = readTranslation('zh', template.id, root)
  const tw = zh
    ? zhTwFromZh(template, zh, toTw, families)
    : (await isSimplifiedTemplate(template))
      ? zhTwFromTemplate(template, toTw, families)
      : null
  const own = tw && readTranslation('zh-TW', template.id, root)?.sizes
  // never larger than a zh size set later (`check --lang zh --fix-sizes`)
  if (own && Object.keys(own).length) {
    const sizes = { ...tw.sizes }
    for (const [key, size] of Object.entries(own)) sizes[key] = Math.min(size, sizes[key] ?? size)
    tw.sizes = sizes
  }
  return tw
}

/** Every translation of one reader language, by template id. */
async function collect(lang, root, families, alts, pictures) {
  const out = new Map()
  for (const id of await translatedIds(lang, root)) {
    const tr =
      lang === 'zh-TW'
        ? await readerTranslation(readTemplate(id, root), lang, root, families)
        : readTranslation(lang, id, root)
    // the source hashes are for translators, not readers (template-semantics.md, Translations)
    if (tr) {
      delete tr.source
      if (alts.langs.includes(lang)) {
        // every template once, not once a language: there are thousands
        if (!pictures.has(id))
          pictures.set(
            id,
            describePictures(readTemplate(id, root), () => undefined),
          )
        for (const { key, name } of pictures.get(id)) {
          const alt = alts(name, lang)
          if (alt !== undefined) (tr.texts ??= {})[key] = alt
        }
      }
      out.set(id, tr)
    }
  }
  return out
}

/** Write `content` unless the file already holds it (watchers see only real changes). */
function writeIfChanged(path, content) {
  if (existsSync(path) && readFileSync(path, 'utf8') === content) return false
  writeFileSync(path, content)
  return true
}

/**
 * Packs every reader language's translations into shards under `out`; stale shards are
 * removed. Returns how many translations each language has.
 */
export async function buildTranslations({
  root = TEMPLATES_ROOT,
  out = join(root, 'generated', 'translations'),
} = {}) {
  const families = readFamilies()
  const alts = altReader(join(root, 'src', 'library'))
  const pictures = new Map()
  const counts = {}
  for (const lang of READER_LANGS) {
    const all = await collect(lang, root, families, alts, pictures)
    counts[lang] = all.size
    const shards = new Map()
    for (const [id, tr] of all) {
      const shard = shardOf(id)
      if (!shards.has(shard)) shards.set(shard, {})
      shards.get(shard)[id] = tr
    }
    const dir = join(out, lang)
    mkdirSync(dir, { recursive: true })
    for (const [shard, content] of shards)
      writeIfChanged(join(dir, `${shard}.json`), JSON.stringify(content))
    for (const name of readdirSync(dir))
      if (!shards.has(name.replace(/\.json$/, ''))) rmSync(join(dir, name))
  }
  return counts
}

/**
 * Vite plugin: builds the shards before a build or a dev server starts, and again when
 * a translation changes while the dev server runs.
 */
export function translationsPlugin() {
  const sources = join(TEMPLATES_ROOT, 'translations')
  let pending = null
  const rebuild = () => {
    pending ??= buildTranslations().finally(() => (pending = null))
    return pending
  }
  return {
    name: 'gladoffice-template-translations',
    async buildStart() {
      await rebuild()
    },
    configureServer(server) {
      server.watcher.add(sources)
      server.watcher.on('all', (_event, path) => {
        if (resolve(path).startsWith(sources)) void rebuild()
      })
    },
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const counts = await buildTranslations()
  console.log(
    `✓ translations: ${Object.entries(counts)
      .map(([lang, n]) => `${lang} ${n}`)
      .join(', ')}`,
  )
}
