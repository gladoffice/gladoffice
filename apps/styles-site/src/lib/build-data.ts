// SPDX-License-Identifier: Apache-2.0
/**
 * Everything the style site shows, gathered from the repository's data (docs/spec/styles-site.md)
 * into one JSON file the pages read: the style catalogue with its names, taxonomy, pictures and
 * design, and the template catalogue. Run by `scripts/data.ts` under Bun before `astro build`.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { browse } from '@gladoffice/stylepick/picker/browse'
import { packBrowse } from '@gladoffice/stylepick/picker/pack'
import { stylePicturesByStyle } from '@gladoffice/stylepick/picker/pictures'
import { briefBucket } from '@gladoffice/stylepick/picker/brief'
import type { DataLang } from '@gladoffice/stylepick/core/i18n'
import {
  PROMPT_DATA_LANGS,
  promptDataLang,
  stylePrompt,
  type StylePromptData,
} from '@gladoffice/stylepick/prompt'
import { browseData } from '@gladoffice/stylepick/tools/picker/data'
import { promptData } from '@gladoffice/stylepick/tools/prompts/data'
import { TEMPLATE_CATEGORIES } from '@gladoffice/templates/categories'
import { occasionDates, type OccasionData } from '@gladoffice/templates/calendars/occasion-dates'
import { decodeSummary, type Columns } from '@gladoffice/templates/summary-core'
import { toTraditional } from '../../../../tools/zh-tw.mjs'
import { SITE_ROOT, STYLEPICK, TEMPLATES, REPO, readCatalog, readStyles } from './paths.mjs'
import { previewLangs } from './preview.mjs'
import { pickHeroes } from './select.mjs'
import { readable } from './readable'
import { scaledFallback } from './scaled-fallback'
import { movableDates } from './today.mjs'
import { todayTheme, type TemplateJson, type ThemeOverride, type TodayTheme } from './today-theme'
import {
  PICKER_KEYS,
  SITE_LANGS,
  type Design,
  type SiteData,
  type SiteLang,
  type Style,
} from './types'
import { packTemperament, type BrowseDefs } from './browse'
import { isLoud, variantOf } from './variant'

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T
const readIf = <T>(path: string): T | undefined =>
  existsSync(path) ? readJson<T>(path) : undefined

/** `zh-TW` from a source's `zh` when it has none of its own */
function inLang(source: Partial<Record<string, string>> | undefined, lang: SiteLang) {
  const own = source?.[lang]
  if (own !== undefined) return own
  return lang === 'zh-TW' && source?.zh !== undefined ? toTraditional(source.zh) : undefined
}
const perLang = (pick: (lang: SiteLang) => string) =>
  Object.fromEntries(SITE_LANGS.map((l) => [l, pick(l)])) as Record<SiteLang, string>

interface Named {
  id: string
  name: Record<string, string>
}
const nameIn = (n: Named | undefined, lang: SiteLang) =>
  n ? (inLang(n.name, lang) ?? n.name.en ?? n.id) : ''

const face = (s: string) => {
  const match = /^(.*)\s(\d{3})$/.exec(s)
  return match ? { family: match[1]!, weight: Number(match[2]) } : { family: s, weight: 400 }
}

function designOf(id: string): Design {
  const d = promptData(id, 'en')
  return {
    light: readable(d.palette.light),
    dark: readable(d.palette.dark),
    lead: d.lead,
    display: face(d.fonts.heading),
    body: face(d.fonts.body),
    radius: d.shapes.corners === 'mask' ? 24 : Math.round(d.shapes.corners * 400),
    outlined: d.shapes.outlined,
    shadow: d.shapes.shadow,
    line: {
      px: d.lines.px,
      ...(d.lines.dash ? { dash: d.lines.dash } : {}),
      ...(d.lines.compound ? { compound: d.lines.compound } : {}),
    },
  }
}

// --- fonts ---------------------------------------------------------------------------------

interface HostedFamily {
  slug: string
  category: string
}
interface Faces {
  ranges: string[]
  faces: { weight: [number, number]; file: string; r?: number; italic?: boolean }[]
}
const FONTS_ROOT = join(REPO, 'packages', 'fonts', 'hosted')
const GENERIC: Record<string, string> = {
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, monospace',
}

/** the family's face made from a device font (scaled-fallback.ts) */
const scaledName = (family: string) => `${family} scaled fallback`

/** `@font-face` rules for the weights styles use, with `{FONTS}` where the font site goes. */
async function fontFaces(
  family: string,
  { slug, category }: HostedFamily,
  weights: Set<number>,
): Promise<string> {
  const list = readJson<Faces>(join(FONTS_ROOT, slug, 'faces.json'))
  const normal = list.faces.filter((f) => !f.italic)
  // the nearest weight the family has, for each weight a style asks for
  const near = (w: number) =>
    [...normal].sort((a, b) => Math.abs(a.weight[0] - w) - Math.abs(b.weight[0] - w))[0]!.weight
  const keep = new Set([...weights].map((w) => near(w).join('-')))
  const kept = normal.filter((f) => keep.has(f.weight.join('-')))
  const fallback = await scaledFallback(
    scaledName(family),
    category,
    kept.map((f) => ({
      weight: f.weight,
      ranges: f.r === undefined ? 'U+0000-052F' : list.ranges[f.r]!,
      read: () => readFileSync(join(FONTS_ROOT, slug, f.file)),
    })),
    [...new Set([...weights].map((w) => Math.min(Math.max(w, near(w)[0]), near(w)[1])))],
  )
  return kept
    .map((f) => {
      const [lo, hi] = f.weight
      const range = f.r === undefined ? '' : `unicode-range:${list.ranges[f.r]};`
      return `@font-face{font-family:${JSON.stringify(family)};font-style:normal;font-weight:${lo === hi ? lo : `${lo} ${hi}`};font-display:swap;src:url("{FONTS}${slug}/${f.file}") format("woff2");${range}}`
    })
    .concat(fallback)
    .join('\n')
}

// --- everything ----------------------------------------------------------------------------

export async function buildSiteData(): Promise<SiteData> {
  const taxonomy = readJson<{
    categories: (Named & { children: Named[] })[]
    eras: Named[]
    uses: Named[]
  }>(join(STYLEPICK, 'data', 'taxonomy.json'))
  const subcategory = new Map<string, Named>(
    taxonomy.categories.flatMap((c) =>
      c.children.map((k): [string, Named] => [`${c.id}/${k.id}`, k]),
    ),
  )
  const eras = new Map(taxonomy.eras.map((e) => [e.id, e]))
  const uses = new Map(taxonomy.uses.map((u) => [u.id, u]))

  // templates
  const catalog = readCatalog() as unknown as {
    id: string
    category: string
    name: string
    styles: string[]
    width: number
    height: number
    i18n?: Record<string, { name?: string }>
    lang?: string
    tr?: string[]
  }[]
  const translated = (name: string | undefined) =>
    name && !name.startsWith('EN: ') ? name : undefined
  const nameFiles = new Map<string, Record<string, string>>()
  const namesOf = (category: string, lang: string) => {
    const key = `${category}.${lang}`
    let names = nameFiles.get(key)
    if (!names) {
      names = readIf<Record<string, string>>(join(TEMPLATES, 'src', 'catalog', `${key}.json`)) ?? {}
      nameFiles.set(key, names)
    }
    return names
  }
  // the catalogue's order: src/index.json lists the templates newest first, in columns
  const summary = readIf<Columns>(join(TEMPLATES, 'src', 'index.json'))
  const catalogueAt = new Map((summary ? decodeSummary(summary) : []).map((t, i) => [t.id, i]))
  const templates: SiteData['templates'] = {}
  for (const t of catalog) {
    const names: Partial<Record<SiteLang, string>> = {}
    for (const lang of SITE_LANGS) {
      if (lang === 'en') continue
      const name =
        translated(namesOf(t.category, lang)[t.id]) ??
        translated(t.i18n?.[lang]?.name) ??
        (lang === 'zh-TW'
          ? translated(t.i18n?.zh?.name) && toTraditional(t.i18n!.zh!.name!)
          : undefined)
      if (name && name !== t.name) names[lang] = name
    }
    templates[t.id] = {
      id: t.id,
      category: t.category,
      name: t.name,
      names,
      width: t.width,
      height: t.height,
      ...(t.lang ? { lang: t.lang } : {}),
      at: catalogueAt.get(t.id) ?? catalogueAt.size,
    }
  }

  // template category labels, as the app's gallery names them
  const categoryLabels = {} as SiteData['categoryLabels']
  for (const lang of SITE_LANGS) {
    const dictionary =
      lang === 'en'
        ? {}
        : ((
            await import(join(REPO, 'packages', 'artboard', 'src', 'i18n', 'locales', `${lang}.ts`))
          ).default as Record<string, string>)
    categoryLabels[lang] = Object.fromEntries(
      // a label with a context after `|` shows the part before it in English (i18n.md)
      TEMPLATE_CATEGORIES.map((c) => [c.id, dictionary[c.label] ?? c.label.split('|')[0]!]),
    )
  }

  // the picker's filter options and labels in each language (Browsing the styles)
  const pickerData = Object.fromEntries(SITE_LANGS.map((l) => [l, browseData(l)])) as Record<
    SiteLang,
    ReturnType<typeof browseData>
  >
  const regionGroups = pickerData.en.facets.regions
  const browseDefs = {} as Record<SiteLang, BrowseDefs>
  const pickerLabels = {} as SiteData['pickerLabels']
  for (const lang of SITE_LANGS) {
    const d = pickerData[lang]
    const choice = (c: { id: string; name: string }) => ({ id: c.id, name: c.name })
    browseDefs[lang] = {
      families: d.tree.map((f) => ({
        ...choice(f),
        children: (f.children ?? []).map(choice),
      })),
      era: d.facets.era.map(choice),
      regions: d.facets.regions.map(choice),
      uses: d.facets.uses.map(choice),
      axes: d.facets.axes.map((a) => ({ id: a.id, low: a.low, high: a.high })),
    }
    const dictionary =
      lang === 'en'
        ? {}
        : ((
            await import(join(REPO, 'packages', 'artboard', 'src', 'i18n', 'locales', `${lang}.ts`))
          ).default as Record<string, string>)
    pickerLabels[lang] = Object.fromEntries(
      PICKER_KEYS.map((k) => [k, dictionary[k] ?? k]),
    ) as Record<(typeof PICKER_KEYS)[number], string>
  }
  // similar styles, as the picker finds them (the temperaments are the same in every language)
  const picker = browse(packBrowse(pickerData.en))

  // styles
  const records = new Map(
    readJson<
      {
        id: string
        category: string
        era?: string[]
        uses?: string[]
        temperament: Record<string, number>
        complexity?: number
        regions?: string[]
        tags?: string[]
      }[]
    >(join(STYLEPICK, 'data', 'styles.json')).map((s) => [s.id, s]),
  )
  const labels: Partial<Record<SiteLang, Record<string, string[]>>> = {}
  for (const lang of SITE_LANGS)
    if (lang !== 'en' && lang !== 'zh-TW')
      labels[lang] = readIf(join(TEMPLATES, 'styles', 'i18n', `${lang}.json`)) ?? {}
  const englishLabels =
    readIf<Record<string, string[]>>(join(TEMPLATES, 'styles', 'i18n', 'en.json')) ?? {}
  // stylepick's keywords of the styles and the tags in each language (English plain lists;
  // the others the aligned `tr` then the local `extra`; zh-TW from zh)
  type Words = Record<string, string[] | { tr?: string[]; extra?: string[] }>
  const keywordFiles: Partial<Record<SiteLang, { styles?: Words; tags?: Words }>> = {}
  for (const lang of SITE_LANGS)
    if (lang !== 'zh-TW')
      keywordFiles[lang] = readIf(join(STYLEPICK, 'data', 'keywords', `${lang}.json`)) ?? {}
  const wordsOf = (kind: 'styles' | 'tags', id: string, lang: SiteLang): string[] => {
    if (lang === 'zh-TW') return wordsOf(kind, id, 'zh').map((w) => toTraditional(w))
    const entry = keywordFiles[lang]?.[kind]?.[id]
    return !entry
      ? []
      : Array.isArray(entry)
        ? entry
        : [...(entry.tr ?? []), ...(entry.extra ?? [])]
  }
  // the tags: one pole of a mood axis each, named by its English pole (`maturity-childlike`)
  const tags: SiteData['tags'] = {}
  for (const a of pickerData.en.facets.axes)
    for (const [pole, en] of [
      [-1, a.low],
      [1, a.high],
    ] as const) {
      const id = `${a.id}-${en}`
      const words = Object.fromEntries(SITE_LANGS.map((l) => [l, wordsOf('tags', id, l)]))
      tags[id] = { id, axis: a.id, pole, words: words as Record<SiteLang, string[]> }
    }
  const descriptions: Partial<Record<SiteLang, Record<string, string>>> = {}
  for (const lang of SITE_LANGS)
    if (lang !== 'zh-TW') {
      const data = readIf<Record<string, string>>(
        join(STYLEPICK, 'data', 'descriptions', `${lang}.json`),
      )
      if (data) descriptions[lang] = data
    }
  // each style's showcase pictures, named for their picture site (architecture.md, Pictures site)
  const picturesOf = stylePicturesByStyle(
    readJson<Parameters<typeof stylePicturesByStyle>[0]>(
      join(STYLEPICK, 'stimuli', 'manifest.json'),
    ),
  ) as Map<string, Style['pictures']>
  const byStyle = new Map<string, string[]>()
  for (const t of catalog)
    for (const s of t.styles ?? []) {
      let list = byStyle.get(s)
      if (!list) byStyle.set(s, (list = []))
      list.push(t.id)
    }
  const catalogById = new Map(catalog.map((t) => [t.id, t]))
  const vocabulary = readStyles()
  const heroes = pickHeroes(
    vocabulary.map((s) => s.id),
    catalog,
  )

  const styles: Style[] = vocabulary
    .map((v) => {
      const r = records.get(v.id)
      const names = {} as Record<SiteLang, string>
      const aliases = {} as Record<SiteLang, string[]>
      const keywords = {} as Record<SiteLang, string[]>
      for (const lang of SITE_LANGS) {
        const list =
          lang === 'en'
            ? [v.en, ...(englishLabels[v.id]?.slice(1) ?? [])]
            : lang === 'zh-TW'
              ? (labels.zh?.[v.id] ?? [v.zh]).map((s) => toTraditional(s))
              : (labels[lang]?.[v.id] ?? [])
        const name = list[0] ?? v.en
        names[lang] = name
        // each word once: the name, then the aliases, then the keywords
        const seen = new Set([name.toLowerCase()])
        const fresh = (t: string) => {
          const key = t.trim().toLowerCase()
          if (!key || seen.has(key)) return false
          seen.add(key)
          return true
        }
        aliases[lang] = list.slice(1).filter(fresh)
        keywords[lang] = wordsOf('styles', v.id, lang).filter(fresh)
      }
      const description: Partial<Record<SiteLang, string>> = {}
      for (const lang of SITE_LANGS) {
        const zh = descriptions.zh?.[v.id]
        const text = lang === 'zh-TW' ? zh && toTraditional(zh) : descriptions[lang]?.[v.id]
        if (text) description[lang] = text
      }
      const category = r?.category ?? 'art-movements/unknown'
      const family = category.split('/')[0]!
      const temperament = r?.temperament ?? {}
      const picked = heroes.get(v.id)
      const hero =
        picked?.kind === 'site'
          ? { ...picked, langs: previewLangs(catalogById.get(picked.id)!) }
          : picked
      return {
        id: v.id,
        family,
        category,
        subcategory: perLang((l) => nameIn(subcategory.get(category), l)),
        names,
        aliases,
        keywords,
        tags: (r?.tags ?? []).filter((t) => t in tags),
        description,
        eras: perLangList(r?.era ?? [], (id, l) => nameIn(eras.get(id), l) || id),
        uses: perLangList(r?.uses ?? [], (id, l) => nameIn(uses.get(id), l) || id),
        pictures: picturesOf.get(v.id) ?? [],
        templates: byStyle.get(v.id) ?? [],
        ...(hero ? { hero } : {}),
        facets: {
          era: r?.era ?? [],
          regions: regionGroups
            .filter((g) => g.codes?.some((c) => r?.regions?.includes(c)))
            .map((g) => g.id),
          uses: r?.uses ?? [],
          complexity: r?.complexity ?? 3,
          temperament: packTemperament(temperament),
        },
        similar: [] as string[],
        design: designOf(v.id),
        variant: variantOf(family, temperament),
        loud: isLoud(temperament, r?.complexity),
      } satisfies Style
    })
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const onSite = new Set(styles.map((s) => s.id))
  for (const s of styles)
    s.similar = picker
      .similar(s.id, 24)
      .filter((id) => onSite.has(id))
      .slice(0, 8)

  // fonts: each hosted family in the weights styles use it in
  const hosted = readJson<{ families: Record<string, HostedFamily> }>(
    join(FONTS_ROOT, 'manifest.json'),
  ).families
  const weights = new Map<string, Set<number>>()
  for (const s of styles)
    for (const f of [s.design.display, s.design.body, { ...s.design.body, weight: 700 }]) {
      if (!hosted[f.family]) continue
      let set = weights.get(f.family)
      if (!set) weights.set(f.family, (set = new Set()))
      set.add(f.weight)
    }
  // today's themes, and their faces from the font site (Today's style)
  const today = buildTodayData((family) => !!hosted[family])
  for (const theme of today.themes)
    for (const f of [theme.display, theme.body, { ...theme.body, weight: 700 }]) {
      if (!hosted[f.family]) continue
      let set = weights.get(f.family)
      if (!set) weights.set(f.family, (set = new Set()))
      set.add(f.weight)
    }
  const fonts: SiteData['fonts'] = {}
  for (const [family, set] of weights) {
    const info = hosted[family]!
    fonts[family] = {
      slug: info.slug,
      stack: `${JSON.stringify(family)}, ${JSON.stringify(scaledName(family))}, ${GENERIC[info.category] ?? 'system-ui, sans-serif'}`,
      css: await fontFaces(family, info, set),
    }
  }

  return {
    tags,
    browse: browseDefs,
    pickerLabels,
    families: taxonomy.categories
      .filter((c) => styles.some((s) => s.family === c.id))
      .map((c) => ({ id: c.id, name: perLang((l) => nameIn(c, l)) })),
    styles,
    templates,
    categoryLabels,
    fonts,
    today,
  }
}

// --- today's style -------------------------------------------------------------------------

interface OccasionRow {
  id: string
  date?: string
  dates?: Record<string, string[]>
  en: string
  zh: string
}

/** a design for a template whose first style the prompt data does not know */
const NEUTRAL_DESIGN: Design = {
  light: {},
  dark: {},
  lead: 'light',
  display: { family: 'Inter', weight: 700 },
  body: { family: 'Inter', weight: 400 },
  radius: 8,
  outlined: false,
  shadow: false,
  line: { px: 1 },
}

/**
 * Every occasion's theme from its primary website (styles-site.md, Today's style): the
 * occasions with their names in each site language, template and theme (deduplicated), and
 * the movable dates (`movableDates`, the adapter a per-year dataset replaces).
 */
function buildTodayData(hosted: (family: string) => boolean): SiteData['today'] {
  const dir = join(TEMPLATES, 'occasions')
  const rows = readJson<OccasionRow[]>(join(dir, 'occasions.json'))
  const primaries = readJson<Record<string, string>>(join(dir, 'primaries.json'))
  const overrides =
    readIf<Record<string, ThemeOverride>>(join(SITE_ROOT, 'today-overrides.json')) ?? {}
  const names = new Map<string, Record<string, string[]>>()
  for (const lang of SITE_LANGS)
    if (!['en', 'zh', 'zh-TW'].includes(lang))
      names.set(lang, readIf(join(dir, 'i18n', `${lang}.json`)) ?? {})
  const themes: TodayTheme[] = []
  const themeKeys = new Map<string, number>()
  const occasions: SiteData['today']['occasions'] = []
  for (const row of rows) {
    const fix = overrides[row.id] ?? {}
    const id = fix.template ?? primaries[row.id]
    const file = id && join(TEMPLATES, 'templates', `${id}.json`)
    if (!file || !existsSync(file)) continue
    const template = readJson<TemplateJson>(file)
    let design = NEUTRAL_DESIGN
    try {
      if (template.styles?.[0]) design = designOf(template.styles[0])
    } catch {
      // not in the prompt data: the neutral design fills in
    }
    let theme: TodayTheme
    try {
      theme = todayTheme(template, design, hosted, fix)
    } catch {
      continue
    }
    const key = JSON.stringify(theme)
    let index = themeKeys.get(key)
    if (index === undefined) {
      themeKeys.set(key, (index = themes.length))
      themes.push(theme)
    }
    occasions.push({
      id: row.id,
      template: id,
      theme: index,
      ...(template.styles?.[0] ? { style: template.styles[0] } : {}),
      ...(row.date ? { date: row.date } : {}),
      names: perLang((lang) =>
        lang === 'en'
          ? row.en
          : lang === 'zh'
            ? row.zh
            : lang === 'zh-TW'
              ? toTraditional(row.zh)
              : (names.get(lang)?.[row.id]?.[0] ?? row.en),
      ),
    })
  }
  return {
    themes,
    occasions,
    movable: movableDates(rows, datasetDates(dir)),
    tables: calendarTables(dir),
  }
}

/** the Chinese lunisolar, Umm al-Qura and solar-term tables, without their notes, for the
 * calendar's day card (The calendar) */
function calendarTables(dir: string): SiteData['today']['tables'] {
  const read = <T>(file: string) => {
    const {
      format: _format,
      source: _source,
      ...table
    } = readJson<T & Record<string, unknown>>(join(dir, 'calendars', file))
    return table as T
  }
  type Tables = SiteData['today']['tables']
  return {
    cn: read<Tables['cn']>('chinese-lunar-1901-2100.json'),
    hj: read<Tables['hj']>('hijri-umalqura-1356-1500.json'),
    st: read<Tables['st']>('solar-terms-1901-2100.json'),
  }
}

/**
 * The movable dates of 1901-2100 (`occasions/calendars/occasion-dates-1901-2100.json`), as
 * `{ id: { year: ["MM-DD", …] } }`; the occasions it lacks keep occasions.json's dates.
 */
function datasetDates(dir: string): Record<string, Record<string, string[]>> {
  const data = readJson<OccasionData>(join(dir, 'calendars', 'occasion-dates-1901-2100.json'))
  const out: Record<string, Record<string, string[]>> = {}
  for (const id of Object.keys(data.occasions)) {
    const years: Record<string, string[]> = {}
    for (let y = data.from; y <= data.to; y++) {
      const list = occasionDates(data, id, y)
      if (list.length) years[y] = list
    }
    out[id] = years
  }
  return out
}

function perLangList(ids: string[], name: (id: string, lang: SiteLang) => string) {
  return Object.fromEntries(SITE_LANGS.map((l) => [l, ids.map((id) => name(id, l))])) as Record<
    SiteLang,
    string[]
  >
}

/**
 * Each style's prompt in each language, as the picker's Copy prompt makes it (Style page,
 * Prompt): `stylePrompt` over `promptData` in the page's language (English for each field not
 * yet translated), with the Fonts section linking the GladOffice fonts.
 */
export async function buildPrompts(
  ids: readonly string[],
): Promise<Record<SiteLang, Record<string, string>>> {
  const out = {} as Record<SiteLang, Record<string, string>>
  for (const lang of SITE_LANGS) {
    const data = promptDataLang(lang) as DataLang | 'zh-TW'
    out[lang] = Object.fromEntries(
      await Promise.all(
        ids.map(async (id) => [
          id,
          // the Fonts section as the box's default; `promptOf` puts in the font site
          await stylePrompt({ [id]: promptData(id, data) }, id, {
            lang,
            purpose: 'user',
            fonts: { source: 'gladoffice', base: '{FONTS}' },
          }),
        ]),
      ),
    )
  }
  return out
}

/** the address of a style's prompt data in a data language, under the site (Style page, Prompt) */
const promptBucket = (lang: string, id: string) =>
  `${lang}/${String(briefBucket(id)).padStart(2, '0')}`

/**
 * Every style's prompt data in every site language, in the stylepick brief buckets
 * (`<lang>/<NN>` → `{ [styleId]: StylePromptData }`), from which the page's prompt island
 * composes the prompt for another language or kind (Style page, Prompt).
 */
export function buildPromptBuckets(
  ids: readonly string[],
): Record<string, Record<string, StylePromptData>> {
  const out: Record<string, Record<string, StylePromptData>> = {}
  for (const lang of PROMPT_DATA_LANGS as readonly (DataLang | 'zh-TW')[])
    for (const id of ids) (out[promptBucket(lang, id)] ??= {})[id] = promptData(id, lang)
  return out
}
