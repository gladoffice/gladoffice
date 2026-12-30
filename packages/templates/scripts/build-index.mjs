#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
/**
 * Regenerates the summary, shelf and category files from templates/*.json, then
 * the image library's records and browser index (build-library.mjs).
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  artworkKinds,
  detectTemplateLanguage,
  imageCount,
  pageKinds,
  photoCount,
  templateText,
} from './detect-lang.mjs'
import { flyThroughLooks } from '../../artboard/src/fly-through/looks.ts'
import { buildLexicon } from './build-lexicon.mjs'
import { writeCatalog } from './catalog-files.mjs'
import { readFamilies, translationLangs } from './build-translations.mjs'
import { readLooks, readMotions, readStyles, writeLookLabels } from './style-names.mjs'
import { readOccasions, writeOccasionCalendar } from './occasion-names.mjs'
import { readUses, writeUseLabels } from './use-names.mjs'
import { CATALOGUE_NAME_LANGS } from './translations-core.mjs'
import { toTraditional } from '../../../tools/zh-tw.mjs'
import { buildLibrary, writeLibraryIndex } from './build-library.mjs'
import { writeLibraryUsage } from '../../../tools/library-usage.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const templatesDir = join(here, '..', 'templates')
const families = readFamilies()
const manifest = JSON.parse(
  readFileSync(join(here, '..', 'assets', 'manifest.json'), 'utf8'),
).assets

// English names of styles, looks and occasions, searched with the weight of tags (`s` below)
const styleNames = new Map(
  [...readStyles(), ...readLooks(), ...readOccasions()].map((s) => [s.id, s.en]),
)
// the motions' names, searched likewise; apart, as a motion may have a style's id
const motionNames = new Map(readMotions().map((m) => [m.id, m.en]))
// English names of the use cases, searched with the weight of tags (`u` below)
const useNames = new Map(readUses().map((u) => [u.id, u.en]))

const CJK = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/
const EXCERPT_MAX = 200

/** On-canvas text for search: whitespace collapsed, repeated words dropped, ≤200 chars on a word boundary */
function excerpt(text) {
  const seen = new Set()
  let out = ''
  for (const word of text.replace(/\s+/g, ' ').trim().split(' ')) {
    const key = word.toLowerCase()
    if (!word || seen.has(key)) continue
    seen.add(key)
    const sep = out ? 1 : 0
    if (out.length + sep + word.length > EXCERPT_MAX) {
      // CJK has no word boundaries: cut mid-run rather than dropping the run
      const room = EXCERPT_MAX - out.length - sep
      if (CJK.test(word) && room > 0) out += (sep ? ' ' : '') + word.slice(0, room)
      break
    }
    out += (sep ? ' ' : '') + word
  }
  return out
}

// descriptions only feed the search index (previews read the full template), so store them
// as a bag of words: no stopwords, no repeats, nothing already in the name/tags/excerpt
const STOPWORDS = new Set(
  'a an the and or of for to in on with by at from as is are this that its it into over under du de la le les des et un une en au aux pour par sur avec dans qui que se sa son ses ce cette'.split(
    ' ',
  ),
)
const PUNCT = /[,.;:!?()“”"«»’']/g
const words = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(PUNCT, ' ')
    .split(/\s+/)
    .filter(Boolean)
function descriptionBag(descriptions, known) {
  const seen = new Set()
  const out = []
  for (const w of descriptions.join(' ').replace(PUNCT, ' ').split(/\s+/)) {
    const k = w.toLowerCase()
    // CJK descriptions translate the English one and index as unigrams+bigrams, doubling
    // the build time of the search engine; names, i18n tags and the lexicon cover them
    if (!w || CJK.test(w) || seen.has(k) || STOPWORDS.has(k) || known.has(k)) continue
    seen.add(k)
    out.push(w)
  }
  return out.length ? [out.join(' ')] : []
}

// palette colour families, same rules as the gallery's colour filter (TemplatesPage)
function rgb(hex) {
  const h = String(hex).replace('#', '')
  if (!/^[0-9a-f]{3}([0-9a-f]{3})?([0-9a-f]{2})?$/i.test(h)) return null
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h.slice(0, 6)
  return [0, 2, 4].map((k) => parseInt(full.slice(k, k + 2), 16) / 255)
}
function colorFamily(hex) {
  const c = rgb(hex)
  if (!c) return null
  const [r, g, b] = c
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const chroma = max - min
  const lum = 0.299 * r + 0.587 * g + 0.114 * b
  if (lum < 0.16 && chroma < 0.2) return 'black'
  if (lum > 0.9 && chroma < 0.12) return 'white'
  if (chroma < 0.2) return null
  let h =
    max === r ? ((g - b) / chroma) % 6 : max === g ? (b - r) / chroma + 2 : (r - g) / chroma + 4
  h = (h * 60 + 360) % 360
  if (h >= 345 || h < 15) return 'red'
  if (h < 42) return 'orange'
  if (h < 68) return 'yellow'
  if (h < 165) return 'green'
  if (h < 200) return 'teal'
  if (h < 250) return 'blue'
  if (h < 290) return 'purple'
  return 'pink'
}

const englishNames = new Intl.DisplayNames(['en'], { type: 'language' })

/**
 * Derived English keywords: orientation, pages, artwork, colour families, design language and
 * the telling page kinds (template-semantics.md, Page roles › Search)
 */
function facets(t, meta) {
  const out = []
  const r = t.width / t.height
  out.push(r > 1.05 ? 'landscape' : r < 0.95 ? 'portrait' : 'square')
  if (meta.pageCount > 1) out.push('multi-page')
  // by the kind of artwork, never by its presence: a photograph is not an illustration
  const kinds = artworkKinds(t, (name) => manifest[name]?.kind)
  if (meta.images > 0) out.push('with images')
  if (kinds.has('illustration')) out.push('illustrated')
  if (kinds.has('photo')) out.push('photo')
  if (meta.photos > 0) out.push('photo frames')
  if (!meta.images && !meta.photos) out.push('no photos')
  for (const c of t.palette ?? []) {
    const f = colorFamily(c)
    if (f && !out.includes(f)) out.push(f)
  }
  for (const kind of pageKinds(t)) if (!out.includes(kind)) out.push(kind)
  if (meta.lang && meta.lang !== 'und') {
    try {
      out.push(/** @type {string} */ (englishNames.of(meta.lang)).toLowerCase())
      const native = new Intl.DisplayNames([meta.lang], { type: 'language' }).of(meta.lang)
      if (native && !out.includes(native.toLowerCase())) out.push(native.toLowerCase())
    } catch {
      // unknown code: skip the language facet
    }
  }
  return out
}

const translationsDir = join(here, '..', 'translations')
/** The name a stored translation gives the template in `lang`, or undefined */
function translatedName(lang, id) {
  try {
    return JSON.parse(readFileSync(join(translationsDir, lang, `${id}.json`), 'utf8')).name
  } catch {
    return undefined
  }
}

const metas = []
const templates = []
const search = {}
// names outside the metadata (CATALOGUE_NAME_LANGS); zh-TW is generated from zh
const names = Object.fromEntries(CATALOGUE_NAME_LANGS.map((lang) => [lang, {}]))
// newest first by `created`, ties by file name (template-semantics.md, Creation time); the
// time itself stays out of the metadata
const sources = readdirSync(templatesDir)
  .filter((f) => f.endsWith('.json'))
  .map((fname) => ({ fname, t: JSON.parse(readFileSync(join(templatesDir, fname), 'utf8')) }))
  .sort((a, b) =>
    a.t.created !== b.t.created ? (a.t.created < b.t.created ? 1 : -1) : a.fname < b.fname ? -1 : 1,
  )
for (const { t } of sources) {
  templates.push(t)
  const text = templateText(t)
  const meta = {
    id: t.id,
    name: t.name,
    category: t.category,
    tags: t.tags,
    width: t.width,
    height: t.height,
    palette: t.palette,
    author: t.author,
    // Category metadata keeps names; descriptions and i18n tags go in its search file.
    i18n: Object.fromEntries(
      Object.entries(t.i18n ?? {}).map(([loc, e]) => [loc, { name: e.name }]),
    ),
    // derived: the language the design is written in, and what the user must supply
    lang: detectTemplateLanguage(t, families),
    pageCount: t.pages.length,
    // long, scrolling web pages (taller than the first screen)
    scroll: t.pages.some((p) => (p.height ?? t.height) > t.height),
    photos: photoCount(t),
    images: imageCount(t),
  }
  // style and look ids for the gallery's Style and Looks filters; their names are searched
  if (t.styles?.length) meta.styles = t.styles
  // and one look per kind of its fly-through, derived from its data (docs/spec/shell.md, Looks)
  const looks = [...(t.looks ?? []), ...flyThroughLooks(t)]
  if (looks.length) meta.looks = looks
  // how an animated template moves, for the Motion filter (template-semantics.md, Motions)
  if (t.motions?.length) meta.motions = t.motions
  // the days it is made for (template-semantics.md, Occasions)
  if (t.occasions?.length) meta.occasions = t.occasions
  // the library's order (template-semantics.md, Importance and the library's order)
  if (t.importance !== undefined) meta.importance = t.importance
  // what it is made for, for the gallery's Use filter (template-semantics.md, Uses)
  if (t.uses?.length) meta.uses = t.uses
  // the languages it has a text translation in (template-semantics.md, Translations)
  const tr = await translationLangs(t)
  if (tr.length) meta.tr = tr
  for (const lang of CATALOGUE_NAME_LANGS) {
    const name =
      lang === 'zh-TW'
        ? t.i18n?.zh?.name && toTraditional(t.i18n.zh.name, 'packages/templates/translations/zh')
        : translatedName(lang, t.id)
    if (name) names[lang][t.id] = name
  }
  metas.push(meta)
  const allI18nTags = [...new Set(Object.values(t.i18n ?? {}).flatMap((e) => e.tags ?? []))]
  // a translated tag equal to the template's own tag adds nothing: search puts both in one
  // field (docs/spec/quality.md, Budgets)
  const ownTags = new Set(t.tags.map((tag) => tag.toLowerCase()))
  const i18nTags = allI18nTags.filter((tag) => !ownTags.has(tag.toLowerCase()))
  const x = excerpt(text)
  const known = new Set([
    ...words(t.name),
    ...t.tags.flatMap(words),
    ...allI18nTags.flatMap(words),
    ...words(x),
    ...Object.values(t.i18n ?? {}).flatMap((e) => words(e.name)),
  ])
  const descriptions = [t.description, ...Object.values(t.i18n ?? {}).map((e) => e.description)]
  search[t.id] = {
    d: descriptionBag(descriptions.filter(Boolean), known),
    t: i18nTags,
    x,
    f: facets(t, meta),
  }
  // a use case's name weighs like a tag (template-semantics.md, Uses)
  const uses = (t.uses ?? []).map((id) => useNames.get(id)).filter(Boolean)
  if (uses.length) search[t.id].u = uses
  const styles = [
    ...[...(t.styles ?? []), ...(t.looks ?? []), ...(t.occasions ?? [])].map((id) =>
      styleNames.get(id),
    ),
    ...(t.motions ?? []).map((id) => motionNames.get(id)),
  ].filter(Boolean)
  if (styles.length) search[t.id].s = styles
}

// the image library's records and its browser index (IMAGES.md §12), first: the lexicon
// files keep the concepts its keywords name
await buildLibrary({ templates, log: (line) => console.log(`✓ ${line}`) })
console.log(`✓ picture index: ${writeLibraryIndex(undefined, templates).length} files`)
// the SVG assets' and the sounds' browse order counts (docs/spec/libraries.md, 8)
const used = writeLibraryUsage(templates, join(here, '..', '..', '..'))
console.log(`✓ library usage: ${used.svg} SVG assets, ${used.sounds} sounds in templates`)
writeCatalog(join(here, '..'), metas, search, buildLexicon(), names)
writeLookLabels(join(here, '..'))
writeUseLabels(join(here, '..'))
writeOccasionCalendar(join(here, '..'))
console.log(`✓ indexed ${metas.length} templates`)
// the counts Home names (docs/spec/shell.md, Home › Templates and Library count buttons):
// every style of the vocabulary the style picker offers and every picture of the image library
writeFileSync(
  join(here, '..', 'src', 'counts.json'),
  `${JSON.stringify(
    {
      styles: readStyles().length,
      pictures: Object.keys(
        JSON.parse(readFileSync(join(here, '..', 'assets', 'library.json'), 'utf8')).pictures,
      ).length,
    },
    null,
    2,
  )}\n`,
)
