#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
/**
 * What search engines read of the built sites (docs/spec/architecture.md, Site metadata › Head
 * audit): titles, descriptions, canonical and `hreflang` addresses, sharing data, JSON-LD,
 * sitemaps and internal links of every page of the folders given.
 *
 *   node tools/site-head-audit.mjs dist dist-help dist-docs dist-styles
 *
 * The build tests of the sites call the same functions. A link into a site whose folder is not
 * given is not followed. Prints each check's count and first findings; exit code 1 with any.
 */
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { textWidth } from '../apps/styles-site/src/lib/meta-description.ts'
import { decode } from '../apps/styles-site/src/lib/toc.ts'
import { readSiteWorkers, servedPath, workerFor } from '../apps/web/config/site-workers.ts'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SITE = 'https://gladoffice.com'

/**
 * Shortest and longest, an East Asian character counted as two. A results page shows about 60
 * of a title and 170 of a description (SHOWN_WIDTH): a longer title loses its end, mostly the
 * brand, and a longer description is one long sentence. These limits find what is broken.
 */
const TITLE_WIDTH = [5, 120]
const DESCRIPTION_WIDTH = [30, 280]

/** the script a language's text has letters of */
const SCRIPTS = {
  zh: /\p{Script=Han}/u,
  'zh-TW': /\p{Script=Han}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
  ko: /\p{Script=Hangul}/u,
  ru: /\p{Script=Cyrillic}/u,
  ar: /\p{Script=Arabic}/u,
  he: /\p{Script=Hebrew}/u,
  hi: /\p{Script=Devanagari}/u,
  th: /\p{Script=Thai}/u,
}

/** `zh-Hant` of `zh-TW`, `zh_TW` and `zh-Hant`: the language and script a code stands for */
const written = (code) => {
  const { language, script } = new Intl.Locale(code.replace('_', '-')).maximize()
  return `${language}-${script}`
}

const attributes = (tag) =>
  Object.fromEntries([...tag.matchAll(/\s([a-z:-]+)="([^"]*)"/g)].map((m) => [m[1], decode(m[2])]))

/** the attributes of every `name` element */
const tags = (html, name) =>
  [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))].map(([tag]) => attributes(tag))

/** What the audit reads of a page: `path` as it is served, `html` its text. */
export function readPage(path, html) {
  const end = html.indexOf('</head>')
  const head = html.slice(0, end).replace(/<style\b[\s\S]*?<\/style>/g, '')
  const body = html.slice(end).replace(/<(script|style|template)\b[\s\S]*?<\/\1>/g, '')
  /** @type {Record<string, string[]>} */
  const meta = {}
  for (const { property, name, content } of tags(head, 'meta'))
    if (property ?? name) (meta[property ?? name] ??= []).push(content ?? '')
  const links = tags(head, 'link')
  const lang = /^\/([a-z]{2}(?:-[A-Z]{2})?)(?:\/|$)/.exec(path)?.[1] ?? 'en'
  return {
    path,
    lang,
    htmlLang: /<html\b[^>]*\slang="([^"]*)"/.exec(head)?.[1] ?? '',
    titles: [...head.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => decode(m[1])),
    meta,
    canonicals: links.filter((l) => l.rel === 'canonical').map((l) => l.href),
    alternates: links
      .filter((l) => l.rel === 'alternate' && l.hreflang)
      .map((l) => [l.hreflang, l.href]),
    noindex: (meta.robots ?? []).some((v) => v.includes('noindex')),
    jsonLd: [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(
      (m) => m[1],
    ),
    h1: body.match(/<h1\b/g)?.length ?? 0,
    text: decode(body.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' '),
    // `data-web-href` is where a link leads once the page's script has run on the web
    hrefs: [...new Set(tags(body, 'a').flatMap((a) => a['data-web-href'] ?? a.href ?? []))],
  }
}

/**
 * A page after its own check, without its text: a language's style pages alone are over a
 * thousand, and a match of a page's HTML keeps the whole HTML in memory.
 * @param {(text: string) => string} copy one copy of a text for every page that has it
 */
function checkedPage(page, siteUrl, copy) {
  const { text: _text, jsonLd: _jsonLd, ...rest } = page
  return {
    ...rest,
    path: copy(page.path),
    lang: copy(page.lang),
    htmlLang: copy(page.htmlLang),
    titles: page.titles.map(copy),
    meta: { description: page.meta.description?.map(copy) },
    canonicals: page.canonicals.map(copy),
    alternates: page.alternates.map((pair) => pair.map(copy)),
    hrefs: page.hrefs.map(copy),
    own: pageErrors(page, siteUrl).map((error) => error.map(copy)),
  }
}

/** every object of a JSON-LD value */
function* nodes(value) {
  if (Array.isArray(value)) for (const v of value) yield* nodes(v)
  else if (value && typeof value === 'object') {
    yield value
    for (const v of Object.values(value)) yield* nodes(v)
  }
}

/** without white space: a tag between two words and one inside a word read alike */
const plain = (text) => text.replace(/\s+/g, '')

/** What is wrong with one page by itself, as `[check, what]`. */
export function pageErrors(page, siteUrl = SITE) {
  const errors = []
  const fail = (check, what) => errors.push([check, what])
  if (page.noindex) {
    if (page.canonicals.length || page.alternates.length)
      fail('noindex', 'a page kept out of search engines names a canonical or hreflang address')
    return errors
  }
  const section = /^(?:\/[a-z]{2}(?:-[A-Z]{2})?)?\/(styles|help|docs)(?:\/|$)/.exec(page.path)?.[1]
  // Help alone shows English under another language's bar: such a page is the English page's
  const english = siteUrl + page.path.replace(`/${page.lang}/`, '/')
  const fallback = section === 'help' && page.lang !== 'en' && page.canonicals[0] === english
  const url = fallback ? english : siteUrl + page.path
  const [lang] = page.alternates.find(([code, href]) => href === url && code !== 'x-default') ?? [
    fallback ? 'en' : page.lang,
  ]
  if (page.canonicals.length !== 1 || page.canonicals[0] !== url)
    fail('canonical', `names ${page.canonicals.join(' and ') || 'none'}`)
  // Home alone has one address for every language
  if (!page.alternates.length !== (fallback || page.path === '/'))
    fail('hreflang', `${page.alternates.length} alternates`)

  const [description = ''] = page.meta.description ?? []
  for (const [name, values, [min, max]] of [
    ['title', page.titles, TITLE_WIDTH],
    ['description', page.meta.description ?? [], DESCRIPTION_WIDTH],
  ]) {
    if (values.length !== 1 || !values[0].trim()) fail(name, `${values.length} of them, or empty`)
    else {
      const width = textWidth(values[0])
      if (width < min || width > max) fail(`${name} length`, `${width}: ${values[0]}`)
      if (/\{\w+\}|undefined|<\/?[a-z]/.test(values[0])) fail(name, `raw: ${values[0]}`)
    }
  }
  if (page.titles.join().split('GladOffice').length > 2) fail('title', `twice: ${page.titles}`)
  const script = !fallback && SCRIPTS[page.lang]
  if (script && !script.test(description)) fail('language', `description: ${description}`)

  const one = (key, value) => {
    const values = page.meta[key] ?? []
    if (values.length !== 1 || (value === undefined ? !values[0] : values[0] !== value))
      fail('sharing data', `${key} is ${JSON.stringify(values)}`)
  }
  for (const key of ['og:type', 'og:image:alt', 'og:title']) one(key)
  const locale = page.meta['og:locale']?.join() ?? ''
  if (!/^[a-z]{2}_[A-Z]{2}$/.test(locale) || written(locale) !== written(lang))
    fail('sharing data', `og:locale is ${locale} on a page in ${lang}`)
  one('og:site_name', 'GladOffice')
  one('og:url', url)
  one('og:description', description)
  one('twitter:card', 'summary_large_image')
  one('og:image:width', '1200')
  one('og:image:height', '630')
  // a style page has its own picture (build.test.ts opens it), every other page the site's
  one('og:image', section === 'styles' ? undefined : `${siteUrl}/og-image.png`)
  // a card without its own title, description or picture takes the Open Graph one
  for (const key of ['title', 'description', 'image'])
    if (page.meta[`twitter:${key}`]) one(`twitter:${key}`, page.meta[`og:${key}`]?.[0])
  if (page.h1 !== 1) fail('one h1', `${page.h1} of them`)
  const text = plain(page.text)
  // About, Privacy, Licences and the connector page have none
  let described = !section && page.path !== '/'
  for (const block of page.jsonLd) {
    let data
    try {
      data = JSON.parse(block)
    } catch (error) {
      fail('JSON-LD', String(error))
      continue
    }
    if (data['@context'] !== 'https://schema.org') fail('JSON-LD', 'no schema.org context')
    for (const node of nodes(data)) {
      for (const key of ['aggregateRating', 'review', 'reviewCount', 'ratingValue'])
        if (key in node) fail('JSON-LD', `claims ${key}`)
      if ('price' in node && node.price !== '0') fail('JSON-LD', `price ${node.price}`)
      for (const key of ['headline', 'name'])
        if (typeof node[key] === 'string' && !node[key].trim()) fail('JSON-LD', `empty ${key}`)
      if (node['@type'] === 'Question')
        for (const said of [node.name, node.acceptedAnswer?.text])
          if (!text.includes(plain(said ?? '\0'))) fail('JSON-LD', `not on the page: ${said}`)
      // what has a language is the page itself; Home lists every language of the app
      if (!node.inLanguage) continue
      described = true
      if (node.url !== url || [node.inLanguage].flat()[0] !== lang)
        fail('JSON-LD', `describes ${node.url} in ${node.inLanguage}`)
    }
  }
  if (!described) fail('JSON-LD', 'does not describe this page')
  return errors
}

/**
 * What is wrong between the pages of one or more sites: `paths` every address the sites answer,
 * `sitemaps` the addresses each sitemap lists, `follow(path)` why a link to an address is
 * wrong, if it is.
 * @param {{ pages: any[], sitemaps: Record<string, string[]>,
 *   follow: (path: string) => string | undefined, siteUrl?: string }} site
 * @returns {string[][]}
 */
export function siteErrors({ pages, sitemaps, follow, siteUrl = SITE }) {
  const errors = []
  const fail = (page, check, what) => errors.push([check, page.path ?? page, what])
  for (const page of pages)
    for (const [check, what] of page.own ?? pageErrors(page, siteUrl)) fail(page, check, what)

  const own = pages.filter((p) => !p.noindex && p.canonicals[0] === siteUrl + p.path)
  const byUrl = new Map(own.map((p) => [siteUrl + p.path, p]))
  for (const [check, valueOf] of Object.entries({
    'title unique': (p) => p.titles[0],
    'description unique': (p) => p.meta.description?.[0],
  })) {
    const seen = new Map()
    for (const page of own) {
      const key = `${page.lang} ${valueOf(page)}`
      if (seen.has(key)) fail(page, check, `the same as ${seen.get(key)}: ${valueOf(page)}`)
      else seen.set(key, page.path)
    }
  }
  for (const page of own) {
    if (!page.alternates.length) continue
    const set = JSON.stringify([...page.alternates].sort())
    const byCode = new Map(page.alternates)
    if (byCode.size !== page.alternates.length) fail(page, 'hreflang', 'a language twice')
    if (byCode.get('x-default') !== byCode.get('en'))
      fail(page, 'hreflang', 'x-default is not the English page')
    if (
      !page.alternates.some(
        // the HTML may add a region: `en-US` for `en`
        ([code, href]) =>
          href === siteUrl + page.path && `${page.htmlLang}-`.startsWith(`${code}-`),
      )
    )
      fail(page, 'hreflang', `does not list itself as ${page.htmlLang}, the language of its HTML`)
    for (const [code, href] of page.alternates) {
      const other = byUrl.get(href)
      if (!other) fail(page, 'hreflang', `${code} is no indexed page: ${href}`)
      else if (JSON.stringify([...other.alternates].sort()) !== set)
        fail(page, 'hreflang', `${code} does not answer with the same list`)
    }
    const en = byUrl.get(byCode.get('en'))
    if (page.lang !== 'en' && en && en.meta.description?.[0] === page.meta.description?.[0])
      fail(page, 'language', `the English description: ${page.meta.description?.[0]}`)
  }

  const listed = new Map()
  for (const [file, locs] of Object.entries(sitemaps))
    for (const loc of locs) {
      if (listed.has(loc)) fail(loc, 'sitemap', `in ${file} and ${listed.get(loc)}`)
      listed.set(loc, file)
      if (!byUrl.has(loc)) fail(loc, 'sitemap', `${file} lists what is no indexed page`)
    }
  for (const [url, page] of byUrl) if (!listed.has(url)) fail(page, 'sitemap', 'in none')

  const wrong = new Map()
  for (const page of pages) {
    // the not-found page answers at any depth: its links are root-absolute
    const base = siteUrl + page.path
    for (const href of page.hrefs) {
      if (/^(?:mailto|javascript|data|tel):/.test(href)) continue
      const target = new URL(href, base)
      if (target.origin !== siteUrl) continue
      if (!wrong.has(target.pathname)) wrong.set(target.pathname, follow(target.pathname))
      const why = wrong.get(target.pathname)
      if (why) fail(page, 'internal links', `${href}: ${why}`)
    }
  }
  return errors
}

/** the static host's exact and `:name`/`*` rules as `[pattern, target]` */
const redirectRules = (text) =>
  text
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter(([from, to]) => from?.startsWith('/') && to)
    .map(([from, to]) => [
      new RegExp(
        `^${from
          .replace(/[.+?^$()|[\]\\{}]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/:[a-z]+/g, '[^/]+')}$`,
      ),
      to,
    ])

/**
 * Reads the built folders (`{ app, styles, help, docs }`, any of them) and audits them
 * together. `pages` counts what was read.
 */
export function auditFolders(folders, siteUrl = SITE) {
  const workers = readSiteWorkers(ROOT)
  const pages = []
  /** @type {Record<string, string[]>} */
  const sitemaps = {}
  const served = {}
  const rules = {}
  const copies = new Map()
  const copy = (text) => {
    if (!copies.has(text)) {
      const own = Buffer.from(text).toString()
      copies.set(own, own)
    }
    return copies.get(text)
  }
  for (const [site, dir] of Object.entries(folders)) {
    served[site] = new Set()
    const file = join(dir, '_redirects')
    rules[site] = existsSync(file) ? redirectRules(readFileSync(file, 'utf8')) : []
    const walk = (folder) => {
      for (const name of readdirSync(folder)) {
        const path = join(folder, name)
        const stat = lstatSync(path)
        if (stat.isSymbolicLink()) continue
        if (stat.isDirectory()) {
          walk(path)
          continue
        }
        const from = relative(dir, path).replaceAll('\\', '/')
        const address = servedPath(from)
        if (!address) continue
        served[site].add(address)
        if (/^sitemap-.*\.xml$/.test(from))
          sitemaps[from] = [...readFileSync(path, 'utf8').matchAll(/<loc>([^<]*)<\/loc>/g)].map(
            (m) => decode(m[1]),
          )
        // the converter's and the style previews' own pages stand in frames and are no pages of
        // the site; a not-found page has no address
        if (
          name.endsWith('.html') &&
          name !== '404.html' &&
          !/^(?:convert|styles\/(?:preview|t))\//.test(from)
        )
          pages.push(checkedPage(readPage(address, readFileSync(path, 'utf8')), siteUrl, copy))
      }
    }
    walk(dir)
  }
  const follow = (pathname) => {
    const site = workerFor(pathname, workers)?.site
    if (!site || !served[site]) return undefined
    const path = decodeURI(pathname)
    const rule = rules[site].find(([pattern]) => pattern.test(path))
    if (rule) return `redirects to ${rule[1]}`
    if (served[site].has(path)) return undefined
    const other = path.endsWith('/') ? path.slice(0, -1) : `${path}/`
    if (served[site].has(other) || served[site].has(path.replace(/(?:index)?\.html$/, '')))
      return 'redirects to the address as it is served'
    return 'not found'
  }
  return { pages, errors: siteErrors({ pages, sitemaps, follow, siteUrl }) }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const names = { dist: 'app', 'dist-styles': 'styles', 'dist-help': 'help', 'dist-docs': 'docs' }
  const folders = Object.fromEntries(
    process.argv.slice(2).map((dir) => [names[basename(resolve(dir))], resolve(dir)]),
  )
  const { pages, errors } = auditFolders(folders)
  console.log(`${pages.length} pages, ${pages.filter((p) => p.noindex).length} of them noindex`)
  for (const check of new Set(errors.map((e) => e[0]))) {
    const list = errors.filter((e) => e[0] === check)
    console.log(
      `\n${check}: ${list.length} findings on ${new Set(list.map((e) => e[1])).size} pages`,
    )
    for (const [, path, what] of list.slice(0, Number(process.env.SHOW ?? 12)))
      console.log(`  ${path}: ${what}`)
  }
  process.exitCode = errors.length ? 1 : 0
}
