// SPDX-License-Identifier: Apache-2.0
// The text variants of the overflow walk (docs/testing/overflow.md, Variants). The app under test
// is the dev server, where every dictionary is a file of its own: the test answers the request for
// one language's file with the chosen whole translations, so the product holds nothing of this.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { Browser, BrowserContext, Page } from '@playwright/test'

export const root = resolve(__dirname, '../..')
export const variants = ['widest', 'word', 'hi', 'th', 'ar'] as const
export type Variant = (typeof variants)[number]
/**
 * The language whose files carry each variant. Univer has French and German packs of its own, so
 * its panels, which no dictionary of ours holds, show a long language too.
 */
export const carrier: Record<Variant, string> = {
  widest: 'fr',
  word: 'de',
  hi: 'hi',
  th: 'th',
  ar: 'ar',
}

type Texts = Record<string, string>
type ByLang = Record<string, Texts>
export interface Dictionaries {
  folders: Record<string, ByLang>
  inline: Record<string, { table: string; langs: ByLang }>
}
/** per dictionary, the chosen whole translations of the two mixed variants */
export type Chosen = Record<string, Record<'widest' | 'word', Texts>>

export interface Prepared {
  dictionaries: Dictionaries
  chosen: Chosen
  /** the fonts the measuring browser had; the choice depends on them */
  fonts: string
}

const languagesOf = (d: Dictionaries): [string, ByLang][] => [
  ...Object.entries(d.folders),
  ...Object.entries(d.inline).map(([file, { langs }]): [string, ByLang] => [file, langs]),
]

const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)[},]/g)]
    .map((match) => match[1])
    .sort()
    .join()

/**
 * Runs in the page: the widest translation and the one with the widest unbreakable word, for
 * every key, in pixels at 100 px of the Noto Sans family. A tie goes to the first language.
 */
function choose(keys: [lang: string, text: string][][]): [widest: string, word: string][] {
  const context = document.createElement('canvas').getContext('2d')!
  context.font =
    "100px 'Noto Sans', 'Noto Sans CJK SC', 'Noto Sans Thai', 'Noto Sans Devanagari', 'Noto Sans Arabic', 'Noto Sans Hebrew'"
  const thai = new Intl.Segmenter('th', { granularity: 'word' })
  const known = new Map<string, number>()
  const width = (text: string) => {
    let value = known.get(text)
    if (value === undefined) known.set(text, (value = context.measureText(text).width))
    return value
  }
  // a value stands for its placeholder: two digits; a plural shows its `other` form
  const shown = (text: string) =>
    text
      .replace(/\{\w+, plural,.*?other \{([^{}]*)\}\s*\}/g, '$1')
      .replace(/\{\w+\}/g, '00')
      .replace(/#/g, '00')
  const words = (text: string) =>
    text
      .split(/[\s\u00ad\u200b/–—-]+/)
      .flatMap((word) =>
        /[\u0e00-\u0e7f]/.test(word) ? [...thai.segment(word)].map((part) => part.segment) : word,
      )
      // Chinese and Japanese break after any character; Korean words stay whole
      .flatMap((word) => word.split(/(?<=[\u3040-\u30ff\u3400-\u9fff\uff00-\uffef])/))
  return keys.map((translations) => {
    let widest = ['', -1] as [string, number]
    let word = ['', -1] as [string, number]
    for (const [lang, raw] of translations) {
      const text = shown(raw)
      const all = width(text)
      const longest = Math.max(0, ...words(text).map(width))
      if (all > widest[1] + 0.01) widest = [lang, all]
      if (longest > word[1] + 0.01) word = [lang, longest]
    }
    return [widest[0], word[0]]
  })
}

/** Reads the dictionaries and chooses the mixed variants; kept in `cache` per content and fonts. */
export async function prepare(browser: Browser, cache: string): Promise<Prepared> {
  const json = execFileSync('bun', [join(root, 'e2e/web/overflow-dump.ts')], {
    maxBuffer: 256 * 1024 * 1024,
    encoding: 'utf8',
  })
  const fonts = execFileSync('fc-match', ['Noto Sans', 'family', 'fontversion'], {
    encoding: 'utf8',
  }).trim()
  if (!/Noto Sans/.test(fonts)) throw new Error(`Noto Sans is not installed (${fonts})`)
  const hash = createHash('sha256').update(json).update(fonts).update(choose.toString())
  const file = join(cache, `variants-${hash.digest('hex').slice(0, 16)}.json`)
  const dictionaries = JSON.parse(json) as Dictionaries
  if (existsSync(file))
    return { dictionaries, fonts, chosen: JSON.parse(readFileSync(file, 'utf8')) as Chosen }
  const jobs: { dictionary: string; key: string; translations: [string, string][] }[] = []
  for (const [dictionary, langs] of languagesOf(dictionaries))
    for (const [key, english] of Object.entries(langs.en!))
      jobs.push({
        dictionary,
        key,
        translations: Object.keys(langs)
          .sort()
          .filter((lang) => langs[lang]![key] !== undefined)
          .filter((lang) => placeholders(langs[lang]![key]!) === placeholders(english))
          .map((lang) => [lang, langs[lang]![key]!]),
      })
  const page = await browser.newPage()
  const picks = await page.evaluate(
    choose,
    jobs.map((job) => job.translations),
  )
  await page.close()
  const chosen: Chosen = {}
  for (const [i, { dictionary, key, translations }] of jobs.entries()) {
    const own = (chosen[dictionary] ??= { widest: {}, word: {} })
    const text = (lang: string) => translations.find(([code]) => code === lang)?.[1]
    // a key without any translation keeps the carrier's own text
    const [widest, word] = picks[i]!
    if (text(widest) !== undefined) own.widest[key] = text(widest)!
    if (text(word) !== undefined) own.word[key] = text(word)!
  }
  mkdirSync(cache, { recursive: true })
  writeFileSync(file, JSON.stringify(chosen))
  return { dictionaries, chosen, fonts }
}

/** the texts of `variant` in one dictionary */
export function textsOf(prepared: Prepared, dictionary: string, variant: Variant): Texts {
  const { folders, inline } = prepared.dictionaries
  const langs = folders[dictionary] ?? inline[dictionary]!.langs
  const own = langs[carrier[variant]] ?? {}
  return variant === 'widest' || variant === 'word'
    ? { ...own, ...prepared.chosen[dictionary]![variant] }
    : own
}
export const dictionaryNames = (prepared: Prepared) =>
  languagesOf(prepared.dictionaries).map(([name]) => name)

/** a flat table with its nested ones again */
function nested(texts: Texts): unknown {
  if ('' in texts) return texts['']
  const out: Record<string, unknown> = {}
  for (const [path, text] of Object.entries(texts)) {
    const keys = path.split('\u0001')
    let at = out
    for (const key of keys.slice(0, -1)) at = (at[key] ??= {}) as Record<string, unknown>
    at[keys.at(-1)!] = text
  }
  return out
}

/** the repository path of a dev server address, or null */
function sourceOf(url: string): string | null {
  const path = decodeURIComponent(new URL(url).pathname)
  if (path.startsWith(`/@fs${root}/`)) return path.slice(root.length + 5)
  return path.startsWith('/src/') ? `apps/web${path}` : null
}

/** Answers the carrier languages' dictionaries with the mixed variants, in every frame. */
export async function serveVariants(context: BrowserContext, prepared: Prepared): Promise<void> {
  const mixed = { [carrier.widest]: 'widest', [carrier.word]: 'word' } as Record<string, Variant>
  await context.route(/\.ts(\?|$)/, async (route) => {
    const source = sourceOf(route.request().url())
    if (!source) return route.fallback()
    const table = prepared.dictionaries.inline[source]
    if (table) {
      const response = await route.fetch({ maxRetries: 3 })
      const patch = Object.entries(mixed).map(
        ([lang, variant]) =>
          `${table.table}[${JSON.stringify(lang)}] = ${JSON.stringify(nested(textsOf(prepared, source, variant)))}`,
      )
      return route.fulfill({ response, body: `${await response.text()}\n${patch.join('\n')}\n` })
    }
    const [, folder, lang] = /^(.*)\/([a-zA-Z-]+)\.ts$/.exec(source) ?? []
    const variant = mixed[lang ?? '']
    if (!variant || !prepared.dictionaries.folders[folder!]) return route.fallback()
    const body = JSON.stringify(nested(textsOf(prepared, folder!, variant)))
    return route.fulfill({
      contentType: 'text/javascript',
      body: `const table = ${body}\nexport { table as default, table as ${lang} }\n`,
    })
  })
}

/**
 * Switches the interface as the language menu does, without a click that would close what is
 * open: the dev server gives the test the module instance the app runs. Editors follow a moment
 * later; the caller waits for the texts to settle.
 */
export async function showLanguage(page: Page, lang: string): Promise<void> {
  await page.evaluate(async (lang) => {
    const module = '/src/lib/language-switch.ts'
    const { changeLanguage } = (await import(/* @vite-ignore */ module)) as {
      changeLanguage: (lang: string) => Promise<void>
    }
    await changeLanguage(lang)
  }, lang)
}
