// SPDX-License-Identifier: MIT
/**
 * Self-host the fonts the templates use (run once, and again after templates add a family).
 *
 *   node tools/fonts/fetch.mjs            download into packages/fonts/hosted/
 *   node tools/fonts/fetch.mjs --plan     only fetch the CSS: list families, faces and files
 *   node tools/fonts/fetch.mjs --whole    refresh only whole families in the manifest
 *   node tools/fonts/fetch.mjs --family "Ma Shan Zheng"  refresh one family (repeatable)
 *
 * For every family used by a template (plus the editor's own defaults) it asks Google
 * Fonts for the CSS a current Chrome gets (woff2 files split by unicode-range), keeps
 *   - latin, latin-ext, cyrillic, greek and vietnamese,
 *   - any other named subset the templates' text in that family needs (arabic, thai, …),
 *   - every slice of static and variable CJK families, including kana and Hangul.
 * The dedicated font site has room for all slices; never request legacy whole-file CSS.
 * It downloads each file once (content-addressed), fetches the family's license from the
 * google/fonts repository and writes
 *   hosted/manifest.json          family → slug, category, weights, license, file count
 *   hosted/<slug>/faces.json      the @font-face list: style, weight, unicode-range, file, sha256
 *   hosted/<slug>/<sha>.woff2     the files
 *   hosted/<slug>/<license file>
 * Variable families are requested as a weight range (one file per subset for every weight);
 * static families get the weights templates use, plus 400 and 700 when the family has them
 * (static CJK families: the most used regular and bold weight). Selected refreshes keep
 * the existing hosted weights. Other weights render with the nearest hosted one.
 * Italics, the width axis and a few other axes are hosted by rule (docs/spec/fonts.md,
 * Italics and variable axes): italics of families whose template text is italic and of
 * KEPT_ITALICS, `wdth` of every family that has it (not the Noto script families),
 * and the axes AXIS_FAMILIES names. Other families get the upright face, which the
 * browser slants, and Google's defaults for their other axes.
 *
 *   node tools/fonts/fetch.mjs --catalog  refresh catalog.json's axes (`a`) and italic
 *                                          weights (`iw`) from Google's family metadata
 *
 * This is the only place that talks to Google; the app loads fonts from our own domain.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { writeFileUnshared } from '../../../../tools/packs/unshared.mjs'
import { newFontSlug } from '@gladoffice/fonts/sites'

const here = dirname(fileURLToPath(import.meta.url))
const TEMPLATES = join(here, '..', '..', 'templates')
const OUT = join(here, '..', '..', '..', 'fonts', 'hosted')
const CACHE = join(here, '..', '..', '.cache', 'fonts')
/** Google Fonts family metadata: category, weights, popularity, subsets (tool input only) */
const CATALOG = JSON.parse(readFileSync(join(here, 'catalog.json'), 'utf8'))

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const BASE_SUBSETS = new Set(['latin', 'latin-ext', 'cyrillic', 'greek', 'vietnamese'])
/** families the editor inserts by itself (new text, the text panel's font pairings) */
const EDITOR_FAMILIES = {
  Inter: [400, 700],
  Lora: [400, 700],
  'Playfair Display': [700],
  'Bebas Neue': [400],
  'Space Grotesk': [700],
  'Work Sans': [400],
  'Abril Fatface': [400],
  Lato: [400, 700],
  'DM Serif Display': [400],
  Sora: [400],
  Caveat: [700],
  Montserrat: [400],
  'Open Sans': [400],
}
/**
 * Hand-drawn and playful families offered to template authors before any template uses
 * them (AUTHORING.md, Hand-drawn type). They keep every script Google serves for them, as
 * no template text says yet which ones are needed.
 */
export const AUTHORING_FAMILIES = {
  'Amatic SC': [400, 700],
  'Cherry Bomb One': [400],
  'Comic Neue': [400, 700],
  'Coming Soon': [400],
  'Delicious Handrawn': [400],
  Dongle: [400, 700],
  'Fuzzy Bubbles': [400, 700],
  'Gamja Flower': [400],
  'Gloria Hallelujah': [400],
  'Hi Melody': [400],
  'Indie Flower': [400],
  Itim: [400],
  Mali: [400, 700],
  Mansalva: [400],
  Pangolin: [400],
  'Poor Story': [400],
  'Reenie Beanie': [400],
  'Rock Salt': [400],
  Schoolbell: [400],
  'Shantell Sans': [400, 700],
  'Short Stack': [400],
  Sniglet: [400, 800],
  Sriracha: [400],
  Yomogi: [400],
  'Zen Kurenaido': [400],
}
/**
 * Families the style library pairs (packages/stylepick, data/items/fonts.json) before any
 * template uses them: BIZ UDGothic is terminal-session's fixed-width Japanese face.
 */
export const STYLE_FAMILIES = {
  'BIZ UDGothic': [400, 700],
}
/**
 * Families offered in the picker though no template uses them yet (docs/spec/fonts.md, Ten
 * families for the picker). They keep every script Google serves for them but `LEFT_OUT`.
 */
export const PICKER_FAMILIES = {
  'Google Sans': [400, 700],
  'Google Sans Flex': [400, 700],
  'Google Sans Code': [400, 700],
  'TikTok Sans': [400, 700],
  'Geist Pixel': [400],
  Redaction: [400, 700],
  Firjar: [400, 700],
}
/**
 * Subsets not hosted although Google serves them: their files have marks but no letters of the
 * script, so the picker would offer the family for text it cannot draw. Of Google Sans's Arabic
 * only the italic is such a file; without the subset Arabic text takes its script's fallback
 * font, upright and italic.
 */
export const LEFT_OUT = {
  'Google Sans': ['arabic', 'canadian-aboriginal'],
  'Google Sans Flex': ['canadian-aboriginal', 'cherokee', 'nushu', 'syriac', 'tifinagh'],
  'Google Sans Code': ['adlam', 'canadian-aboriginal', 'cherokee', 'old-permic', 'syriac'],
}
/** Fixed-width families Google files as sans; the picker's Mono filter and fallbacks need mono. */
const MONO_FAMILIES = new Set(['BIZ UDGothic'])
/**
 * Families hosted with their italics even where no template text is italic yet (since the
 * 2026-10-22 refresh, docs/spec/fonts.md), so a refresh keeps those faces.
 */
export const KEPT_ITALICS = [
  'Alegreya',
  'Alegreya SC',
  'Alegreya Sans',
  'Archivo',
  'B612',
  'Besley',
  'Bevan',
  'Bodoni Moda',
  'Cardo',
  'Cormorant',
  'Cormorant Garamond',
  'Courier Prime',
  'EB Garamond',
  'Fraunces',
  'Google Sans',
  'Google Sans Code',
  'IBM Plex Mono',
  'Josefin Sans',
  'Jost',
  'Karla',
  'Newsreader',
  'Old Standard TT',
  'Redaction',
  'Sorts Mill Goudy',
  'Spectral',
]
/** Axes other than wght and wdth hosted for a family. */
export const AXIS_FAMILIES = {
  Fraunces: ['opsz', 'SOFT', 'WONK'],
  'Bodoni Moda': ['opsz'],
  Newsreader: ['opsz'],
  Playfair: ['opsz'],
  'Big Shoulders': ['opsz'],
  'Google Sans Flex': ['ROND'],
  'Geist Pixel': ['ELSH'],
}
/** The width axis is hosted for every family that has one, except the Noto script families. */
const hostsWidth = (family) => !family.startsWith('Noto ')

/** families we do not host: the system's emoji font renders emoji better and costs nothing */
const SKIP = new Set(['Noto Color Emoji'])

const byName = new Map(CATALOG.map((f) => [f.f, f]))
export const slugOf = (family) => family.toLowerCase().replace(/[^a-z0-9]+/g, '')
const isCjk = (info) =>
  info.s.some((s) => s.startsWith('chinese') || s === 'japanese' || s === 'korean')

// ───────────────────────────── what the templates use

function usage() {
  const fams = new Map() // family → { weights: Map, chars: Set, italic?, allSubsets? }
  const add = (family, weight, text = '', italic = false) => {
    let u = fams.get(family)
    if (!u) fams.set(family, (u = { weights: new Map(), chars: new Set() }))
    u.weights.set(weight, (u.weights.get(weight) ?? 0) + 1)
    for (const ch of text) u.chars.add(ch.codePointAt(0))
    if (italic) u.italic = true
  }
  const visit = (els) => {
    for (const el of els) {
      if (el.type === 'text') {
        add(el.fontFamily, el.fontWeight ?? 400, el.text, !!el.italic)
        for (const p of el.paragraphs ?? [])
          for (const r of p.runs ?? [])
            if (r.fontFamily || r.italic)
              add(
                r.fontFamily ?? el.fontFamily,
                r.fontWeight ?? el.fontWeight ?? 400,
                r.text,
                r.italic ?? !!el.italic,
              )
      }
      if (el.type === 'group') visit(el.children)
    }
  }
  for (const file of readdirSync(TEMPLATES)) {
    if (!file.endsWith('.json')) continue
    const t = JSON.parse(readFileSync(join(TEMPLATES, file), 'utf8'))
    for (const p of t.pages) visit(p.elements)
  }
  for (const [family, weights] of Object.entries({ ...EDITOR_FAMILIES, ...STYLE_FAMILIES }))
    for (const w of weights) add(family, w)
  for (const [family, weights] of Object.entries({ ...AUTHORING_FAMILIES, ...PICKER_FAMILIES })) {
    for (const w of weights) add(family, w)
    fams.get(family).allSubsets = true
  }
  for (const family of KEPT_ITALICS) if (fams.has(family)) fams.get(family).italic = true
  return fams
}

// ───────────────────────────── network

/** fetch with a few retries: thousands of small requests meet the odd timeout */
async function get(url, init = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetch(url, { ...init, headers: { 'user-agent': UA, ...init.headers } })
    } catch (err) {
      if (attempt >= 4) throw err
      await new Promise((r) => setTimeout(r, 500 * attempt))
    }
  }
}

// ───────────────────────────── Google Fonts CSS

async function css(query) {
  const res = await get(`https://fonts.googleapis.com/css2?${query}&display=swap`, {
    headers: { 'user-agent': UA },
  })
  return res.ok ? res.text() : null
}

function parseFaces(text) {
  const faces = []
  // named subsets carry a comment; CJK slices (numbered, no comment) do not
  const re = /(?:\/\*\s*([^*]+?)\s*\*\/\s*)?@font-face\s*{([^}]*)}/g
  for (const [, comment, body] of text.matchAll(re)) {
    const subset = comment ?? '[slice]'
    const prop = (name) => new RegExp(`${name}:\\s*([^;]+);`).exec(body)?.[1].trim()
    faces.push({
      subset,
      style: prop('font-style'),
      weight: prop('font-weight'),
      stretch: prop('font-stretch'),
      url: /url\(([^)]+)\)/.exec(body)?.[1],
      unicodeRange: prop('unicode-range'),
    })
  }
  return faces
}

/** code points covered by a unicode-range value */
function inRange(range, cp) {
  for (const part of range.split(',')) {
    const [a, b] = part.trim().replace(/^U\+/i, '').split('-')
    if (a.includes('?')) {
      const lo = parseInt(a.replace(/\?/g, '0'), 16)
      const hi = parseInt(a.replace(/\?/g, 'F'), 16)
      if (cp >= lo && cp <= hi) return true
      continue
    }
    const lo = parseInt(a, 16)
    const hi = b ? parseInt(b, 16) : lo
    if (cp >= lo && cp <= hi) return true
  }
  return false
}

const fam = (family) => family.replace(/ /g, '+')

/** Google's order of axis tags in a css2 request: lower-case tags, then upper-case ones. */
const axisOrder = ([a], [b]) => {
  const lower = (t) => (t === t.toLowerCase() ? 0 : 1)
  return lower(a) - lower(b) || (a < b ? -1 : a > b ? 1 : 0)
}

/**
 * A css2 request for ranged axes (`[tag, min, max]`), with an italic tuple when `italic`
 * gives the italic weight range: `family=Fraunces:ital,opsz,wght,SOFT@0,9..144,100..900,0..100;1,…`.
 */
export function axisQuery(family, axes, italic) {
  const value = (lo, hi) => (lo === hi ? `${lo}` : `${lo}..${hi}`)
  if (!italic) {
    const sorted = [...axes].sort(axisOrder)
    return `family=${fam(family)}:${sorted.map(([t]) => t).join(',')}@${sorted.map(([, lo, hi]) => value(lo, hi)).join(',')}`
  }
  const sorted = [...axes, ['ital', 0, 0]].sort(axisOrder)
  const tuple = (ital) =>
    sorted
      .map(([t, lo, hi]) =>
        t === 'ital' ? ital : t === 'wght' && ital ? value(...italic) : value(lo, hi),
      )
      .join(',')
  return `family=${fam(family)}:${sorted.map(([t]) => t).join(',')}@${tuple(0)};${tuple(1)}`
}

/** The axes to host for a family besides wght: `[tag, min, max]` from the catalog's `a`. */
export function hostedAxes(family, info) {
  const axes = Object.entries(info.a ?? {})
  const extra = new Set(AXIS_FAMILIES[family] ?? [])
  if (hostsWidth(family)) extra.add('wdth')
  return axes.filter(([tag]) => extra.has(tag)).map(([tag, [lo, hi]]) => [tag, lo, hi])
}

/**
 * Faces for a family: a range of every hosted axis first (variable fonts), discrete
 * weights otherwise; with `italic`, the italic faces too (Google's italic weights, `iw`).
 */
export async function familyFaces(family, info, used, cjk, hostedWeights, italic = false) {
  const all = info.w
  const min = Math.min(...all)
  const max = Math.max(...all)
  const axes = hostedAxes(family, info)
  const iw = italic ? (info.iw ?? []) : []
  if (min < max || axes.length) {
    const ranged = [...(min < max ? [['wght', min, max]] : []), ...axes]
    const italics = iw.length ? [Math.min(...iw), Math.max(...iw)] : null
    const text = await css(axisQuery(family, ranged, italics))
    const faces = text ? parseFaces(text) : []
    // a static family's weights are no axis: Google refuses the range, or drops its tuple
    const ok = faces.some((f) => upright(f.style) && (min === max || f.weight?.includes(' ')))
    if (ok) return { variable: true, faces, weights: all }
  }
  // used: weight → number of text elements
  let want = new Set(used.keys())
  if (!cjk) for (const w of [400, 700]) if (all.includes(w)) want.add(w)
  // Keep the existing choice of regular and bold CJK weights for new families.
  if (cjk) {
    const ranked = [...used].filter(([w]) => all.includes(w)).sort((a, b) => b[1] - a[1])
    const regular = ranked.find(([w]) => w <= 500)?.[0]
    const bold = ranked.find(([w]) => w >= 600)?.[0]
    want = new Set([regular, bold].filter((w) => w !== undefined))
  }
  if (hostedWeights) want = new Set(hostedWeights)
  const weights = [...want].filter((w) => all.includes(w)).sort((a, b) => a - b)
  if (!weights.length) weights.push(all.includes(400) ? 400 : all[0])
  // the italic weights: those of the upright ones Google has, else its nearest to 400
  let italics = weights.filter((w) => iw.includes(w))
  if (iw.length && !italics.length)
    italics = [[...iw].sort((a, b) => Math.abs(a - 400) - Math.abs(b - 400))[0]]
  const text = await css(
    italics.length
      ? `family=${fam(family)}:ital,wght@${[...weights.map((w) => `0,${w}`), ...italics.map((w) => `1,${w}`)].join(';')}`
      : weights.length === 1 && weights[0] === 400
        ? `family=${fam(family)}`
        : `family=${fam(family)}:wght@${weights.join(';')}`,
  )
  if (!text) throw new Error(`Google Fonts has no CSS for ${family} ${weights}`)
  return { variable: false, faces: parseFaces(text), weights }
}

/** Does a face from Google's CSS draw upright text? An oblique range (a slnt axis) does. */
export function upright(style) {
  return style === 'normal' || !!style?.startsWith('oblique')
}

/** A face's percent range of `font-stretch: 62% 125%`, or undefined for one width. */
export function stretchRange(value) {
  const [lo, hi] = (value ?? '').split(/\s+/).map((v) => parseFloat(v))
  return Number.isFinite(lo) && Number.isFinite(hi) && lo < hi ? [lo, hi] : undefined
}

/** The faces.json entries and manifest fields of a fetched family (`byUrl`: url → file). */
export function faceList(faces, byUrl) {
  const ranges = []
  const out = new Map()
  for (const f of faces) {
    const got = byUrl.get(f.url)
    let r = f.unicodeRange ? ranges.indexOf(f.unicodeRange) : -1
    if (f.unicodeRange && r < 0) r = ranges.push(f.unicodeRange) - 1
    const [lo, hi = lo] = f.weight.split(' ').map(Number)
    const prev = out.get(got.file)
    if (prev) {
      prev.weight = [Math.min(prev.weight[0], lo), Math.max(prev.weight[1], hi)]
      continue
    }
    const stretch = stretchRange(f.stretch)
    out.set(got.file, {
      weight: [lo, hi],
      ...(f.style === 'italic' ? { italic: true } : {}),
      ...(stretch ? { stretch } : {}),
      file: got.file,
      sha256: got.sha256,
      ...(r < 0 ? {} : { r }),
    })
  }
  return { ranges, faces: [...out.values()] }
}

/** Google's axes (other than wght) and italic weights per family, for catalog.json. */
export function catalogAxes(catalog, metadata) {
  const byFamily = new Map(metadata.familyMetadataList.map((f) => [f.family, f]))
  return catalog.map((entry) => {
    const meta = byFamily.get(entry.f)
    const { a: _a, iw: _iw, ...rest } = entry
    if (!meta) return rest
    const axes = Object.fromEntries(
      (meta.axes ?? [])
        .filter((x) => x.tag !== 'wght')
        .map((x) => [x.tag, [x.min, x.max, x.defaultValue]]),
    )
    const iw = Object.keys(meta.fonts)
      .filter((k) => k.endsWith('i'))
      .map((k) => Number(k.slice(0, -1)))
      .sort((a, b) => a - b)
    return {
      ...rest,
      ...(Object.keys(axes).length ? { a: axes } : {}),
      ...(iw.length ? { iw } : {}),
    }
  })
}

// ───────────────────────────── licenses

const LICENSES = [
  ['OFL.txt', 'OFL-1.1'],
  ['LICENSE.txt', 'Apache-2.0'],
  ['UFL.txt', 'UFL-1.0'],
]

/** The license file Google ships with the family (from its download listing). */
async function license(family) {
  const res = await get(
    `https://fonts.google.com/download/list?family=${encodeURIComponent(family)}`,
  )
  if (!res.ok) throw new Error(`no download listing for ${family}`)
  const listing = JSON.parse((await res.text()).replace(/^\)\]\}'\s*/, ''))
  for (const [file, id] of LICENSES) {
    const entry = listing.manifest.files.find((f) => f.filename === file)
    if (!entry) continue
    let text = entry.contents
    // the OFL asks for the copyright notice, which the listing leaves out for some families
    if (id === 'OFL-1.1' && !/^copyright/im.test(text.split('PREAMBLE')[0])) {
      const source = `https://raw.githubusercontent.com/google/fonts/main/ofl/${slugOf(family)}/OFL.txt`
      const own = await get(source)
      if (!own.ok) throw new Error(`no copyright line in the license of ${family}`)
      text = await own.text()
    }
    return { id, file, text: text.replace(/\r\n/g, '\n') }
  }
  throw new Error(`no license file for ${family}`)
}

/** Download once into the cache (re-runs only fetch what changed). */
async function download(url) {
  const cached = join(CACHE, `${createHash('sha256').update(url).digest('hex').slice(0, 24)}.woff2`)
  if (existsSync(cached)) return readFileSync(cached)
  const res = await get(url)
  if (!res.ok) throw new Error(`${res.status} ${url}`)
  const buf = Buffer.from(await res.arrayBuffer())
  writeFileSync(cached, buf)
  return buf
}

// ───────────────────────────── main

/** A full Google refresh retains families built by the local slicing tool. */
export function refreshManifest(manifest, selected) {
  return selected
    ? manifest
    : {
        ...manifest,
        families: Object.fromEntries(Object.entries(manifest.families).filter(([, f]) => f.source)),
      }
}

async function pool(items, size, fn) {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (queue.length) await fn(queue.shift())
    }),
  )
}

async function main() {
  const { values: options } = parseArgs({
    options: {
      plan: { type: 'boolean' },
      sizes: { type: 'boolean' },
      whole: { type: 'boolean' },
      family: { type: 'string', multiple: true },
      catalog: { type: 'boolean' },
    },
  })
  if (options.catalog) {
    const res = await get('https://fonts.google.com/metadata/fonts')
    const text = await res.text()
    const metadata = JSON.parse(text.slice(text.indexOf('{')))
    const next = catalogAxes(CATALOG, metadata)
    writeFileSync(join(here, 'catalog.json'), JSON.stringify(next))
    console.log(`catalog: ${next.filter((f) => f.a).length} families with axes besides wght`)
    return
  }
  const selected = options.whole || options.family?.length
  const manifest = refreshManifest(
    JSON.parse(readFileSync(join(OUT, 'manifest.json'), 'utf8')),
    selected,
  )
  const families = new Set(options.family ?? [])
  if (options.whole)
    for (const [family, info] of Object.entries(manifest.families))
      if (info.whole) families.add(family)
  const fams = usage()
  for (const family of families) {
    if (fams.has(family)) continue
    const hosted = manifest.families[family]
    if (!hosted) throw new Error(`Unknown hosted family: ${family}`)
    fams.set(family, {
      weights: new Map(hosted.weights.map((w) => [w, 1])),
      chars: new Set(),
      italic: hosted.italic || KEPT_ITALICS.includes(family) || undefined,
    })
  }
  if (selected) for (const family of fams.keys()) if (!families.has(family)) fams.delete(family)
  const plan = []
  const missing = []
  await pool(
    [...fams].sort(([a], [b]) => a.localeCompare(b)),
    8,
    async ([family, u]) => {
      const info = byName.get(family)
      if (SKIP.has(family)) return
      if (manifest.families[family]?.source) return
      if (!info) return void missing.push(family)
      const cjk = isCjk(info)
      const { variable, faces, weights } = await familyFaces(
        family,
        info,
        u.weights,
        cjk,
        manifest.families[family]?.weights,
        !!u.italic,
      )
      const kept = faces.filter((f) => {
        if (!upright(f.style) && !(f.style === 'italic' && u.italic)) return false
        if (LEFT_OUT[family]?.includes(f.subset)) return false
        if (!f.unicodeRange) return true // a whole face
        if (cjk) return true // retain the complete upstream CJK family
        if (f.subset.startsWith('[')) return false
        if (BASE_SUBSETS.has(f.subset) || u.allSubsets) return true
        // a selected refresh keeps the scripts a family already hosts
        if (selected && manifest.families[family]?.subsets.includes(f.subset)) return true
        return [...u.chars].some((cp) => inRange(f.unicodeRange, cp))
      })
      plan.push({
        family,
        info,
        variable,
        weights,
        faces: kept,
        cjk,
        axes: hostedAxes(family, info),
      })
    },
  )
  plan.sort((a, b) => a.family.localeCompare(b.family))
  if (missing.length) console.warn(`not in the catalog (skipped): ${missing.join(', ')}`)

  const urls = new Set(plan.flatMap((p) => p.faces.map((f) => f.url)))
  console.log(
    `${plan.length} families, ${plan.filter((p) => p.variable).length} variable, ` +
      `${plan.filter((p) => p.cjk).length} CJK, ${plan.reduce((n, p) => n + p.faces.length, 0)} faces, ${urls.size} files`,
  )
  if (options.plan) {
    const size = new Map()
    if (options.sizes)
      await pool([...urls], 24, async (url) => {
        const res = await get(url, { method: 'HEAD' })
        size.set(url, Number(res.headers.get('content-length') ?? 0))
      })
    let total = 0
    for (const p of plan) {
      const files = [...new Set(p.faces.map((f) => f.url))]
      const bytes = files.reduce((n, u) => n + (size.get(u) ?? 0), 0)
      total += bytes
      console.log(
        `${p.family}\t${p.variable ? 'var' : p.weights.join(',')}\t${files.length} files\t${(bytes / 1048576).toFixed(2)} MiB\t${p.cjk ? 'cjk' : ''}`,
      )
    }
    if (options.sizes) console.log(`total ${(total / 1048576).toFixed(1)} MiB`)
    return
  }

  if (!selected) {
    const local = new Set(Object.values(manifest.families).map((f) => f.slug))
    for (const dir of readdirSync(OUT, { withFileTypes: true }))
      if (dir.isDirectory() && !local.has(dir.name))
        rmSync(join(OUT, dir.name), { recursive: true })
  }
  mkdirSync(OUT, { recursive: true })
  mkdirSync(CACHE, { recursive: true })
  let bytes = 0
  let files = 0
  for (const p of plan) {
    // a family keeps its folder; a new one goes on the open font site (newFontSlug)
    const slug = manifest.families[p.family]?.slug ?? newFontSlug(slugOf(p.family))
    const dir = join(OUT, slug)
    mkdirSync(dir, { recursive: true })
    const lic = await license(p.family)
    const byUrl = new Map()
    await pool([...new Set(p.faces.map((f) => f.url))], 8, async (url) => {
      const buf = await download(url)
      const sha256 = createHash('sha256').update(buf).digest('hex')
      const file = `${sha256.slice(0, 16)}.woff2`
      writeFileUnshared(join(dir, file), buf)
      byUrl.set(url, { file, sha256, size: buf.length })
    })
    // one entry per file: the weights a variable file covers merge into one range
    const list = faceList(p.faces, byUrl)
    writeFileUnshared(join(dir, lic.file), lic.text)
    writeFileUnshared(join(dir, 'faces.json'), `${JSON.stringify(list)}\n`)
    const size = [...byUrl.values()].reduce((n, x) => n + x.size, 0)
    bytes += size
    files += byUrl.size
    // scripts a family covers: the named subsets kept, and the CJK scripts of CJK families
    const whole = p.faces.some((f) => !f.unicodeRange)
    const named = p.faces.map((f) => f.subset).filter((x) => !x.startsWith('['))
    const cjkScripts = p.cjk ? p.info.s.filter((x) => /^(chinese|japanese|korean)/.test(x)) : []
    manifest.families[p.family] = {
      slug,
      category: MONO_FAMILIES.has(p.family) ? 'mono' : p.info.c,
      popularity: p.info.p,
      weights: p.variable ? p.info.w : p.weights,
      // a whole file covers every script of the family
      subsets: whole ? [...p.info.s].sort() : [...new Set([...named, ...cjkScripts])].sort(),
      // one whole file per weight, no unicode-range: megabytes on first use
      whole: whole || undefined,
      // the hosted axes besides wght, and whether italic faces are hosted (fonts.md)
      axes: p.axes.length
        ? Object.fromEntries(p.axes.map(([tag, lo, hi]) => [tag, [lo, hi]]))
        : undefined,
      italic: list.faces.some((f) => f.italic) || undefined,
      license: lic.id,
      licenseFile: lic.file,
      files: byUrl.size,
      bytes: size,
    }
    const keptFiles = new Set([...byUrl.values()].map((f) => f.file))
    for (const file of readdirSync(dir))
      if (file.endsWith('.woff2') && !keptFiles.has(file)) rmSync(join(dir, file))
    writeManifest(manifest)
    console.log(
      `${p.family}: ${byUrl.size} files, ${(size / 1024).toFixed(0)} KiB${whole ? ' (whole: no upstream slices)' : ''}`,
    )
  }
  console.log(`total ${files} font files, ${(bytes / 1024 / 1024).toFixed(1)} MiB in ${OUT}`)
}

function writeManifest(manifest) {
  // one family per line: compact, and a re-run diffs by family
  const lines = Object.entries(manifest.families)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([family, m]) => `${JSON.stringify(family)}:${JSON.stringify(m)}`)
  writeFileUnshared(
    join(OUT, 'manifest.json'),
    `{"version":${manifest.version},"families":{\n${lines.join(',\n')}\n}}\n`,
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!existsSync(TEMPLATES)) throw new Error(`no templates at ${TEMPLATES}`)
  await main()
}
