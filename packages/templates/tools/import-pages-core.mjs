// SPDX-License-Identifier: MIT
/**
 * Importing a delivery that adds pages to existing website templates (the article and
 * archive pages of Dot's SP1 package; template-semantics.md, Curated article and list
 * pages; IMPORT.md, Page deliveries). A delivered template is the template as Dot was sent
 * it (the base) plus two pages. Only the two pages are taken over: the stored template
 * may have changed since (labels, alt text), so its pages stay as they are, and the
 * header and footer bands of the new pages become the stored home page's bands again.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isFooterCredit } from '../scripts/footer-credit-core.mjs'
import { hasLanguage, translationElements } from '../scripts/translations-core.mjs'
import { jsonSpans } from './images/shape-pictures-core.mjs'

/** The page roles a delivery adds, in order. */
const NEW_ROLES = ['article', 'archive']

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const copy = (value) => JSON.parse(JSON.stringify(value))

/**
 * What differs between a delivered template and its base beyond the two new pages (empty
 * when nothing): another field (the palette too), a changed or removed page, other than two
 * pages added with the roles `article` and `archive`, or a page id used twice.
 */
export function baseProblems(base, delivered) {
  const problems = []
  for (const key of new Set([...Object.keys(base), ...Object.keys(delivered)]))
    if (key !== 'pages' && !same(base[key], delivered[key])) problems.push(`field ${key} differs`)
  const n = base.pages.length
  if (delivered.pages.length !== n + 2)
    return [...problems, `${delivered.pages.length} pages, expected ${n + 2}`]
  if (!same(base.pages, delivered.pages.slice(0, n))) problems.push('an original page differs')
  const added = delivered.pages.slice(n)
  if (
    !same(
      added.map((p) => p.role),
      NEW_ROLES,
    )
  )
    problems.push(`new page roles ${added.map((p) => p.role)}, expected ${NEW_ROLES}`)
  if (new Set(delivered.pages.map((p) => p.id)).size !== delivered.pages.length)
    problems.push('a page id is used twice')
  return problems
}

/** An element as a page copies it: no labels, no active nav link; `y` too when `top` (a band's place on its page). */
function chromeKey(el, top = true) {
  const out = copy(el)
  if (top) delete out.y
  const visit = (e) => {
    delete e.role
    delete e.section
    delete e.alt
    if (e.navState) delete e.navState.active
    e.children?.forEach(visit)
  }
  visit(out)
  return out
}

/** The element of that id anywhere on the template's home page, and whether it is a top-level band. */
function inHome(template, id) {
  const find = (els) => {
    for (const el of els) {
      if (el.id === id) return el
      const found = el.children && find(el.children)
      if (found) return found
    }
  }
  const home = template.pages[0].elements
  return { el: find(home), top: home.some((el) => el.id === id) }
}

const withoutActive = (band) => {
  const visit = (el) => {
    if (el.navState) delete el.navState.active
    el.children?.forEach(visit)
  }
  visit(band)
  return band
}

/**
 * The new pages with their header and footer bands (the top-level bands of kind `nav` and
 * `footer`) taken from the stored home page: each delivered band must be the base home
 * page's band of its id (as the pages' gate demands), whatever the stored template was
 * relabelled to since. No link is active; the band stays where the new page puts it.
 * A band that is nested on the home page (the nav inside the first hero, the footer inside a
 * band) may be lifted out: its own box and layout are the delivered band's, its content the
 * home page's, and it may have a ground (shapes) of its own added.
 * @returns {{ pages: any[], problems: string[] }}
 */
export function pagesWithStoredChrome(base, stored, delivered) {
  const problems = []
  if (
    !same(
      base.pages.map((p) => p.id),
      stored.pages.map((p) => p.id),
    )
  )
    problems.push('the stored template has other pages than the base')
  const pages = delivered.pages.slice(base.pages.length).map(copy)
  for (const page of pages)
    page.elements.forEach((el, at) => {
      if (el.section !== 'nav' && el.section !== 'footer') return
      const [was, now] = [inHome(base, el.id), inHome(stored, el.id)]
      const wrong = (why = "is not the home page's") =>
        problems.push(`${page.id}: its ${el.section} band ${el.id} ${why}`)
      if (!was.el || !now.el) return wrong()
      if (was.top) {
        if (!same(chromeKey(was.el), chromeKey(el))) return wrong()
        const band = withoutActive(copy(now.el))
        band.y = el.y
        page.elements[at] = band
        return
      }
      // lifted out of a band of the home page: the home page's children, then only shapes of its own
      const [wasKids, nowKids] = [
        was.el.children ?? [],
        new Map((now.el.children ?? []).map((k) => [k.id, k])),
      ]
      const kids = el.children ?? []
      const own = kids.filter((k) => !wasKids.some((w) => w.id === k.id))
      if (own.some((k) => k.type !== 'shape')) return wrong('adds more than a ground')
      const kept = kids.filter((k) => wasKids.some((w) => w.id === k.id))
      if (
        !same(
          kept.map((k) => chromeKey(k, false)),
          wasKids.map((k) => chromeKey(k, false)),
        )
      )
        return wrong("does not hold the home page's content")
      page.elements[at] = {
        ...el,
        children: kids.map((k) => (nowKids.has(k.id) ? withoutActive(copy(nowKids.get(k.id))) : k)),
      }
    })
  return { pages, problems }
}

/** The stored template text with `pages` added after its last page; every other byte stays. */
export function appendPages(storedText, pages) {
  const entry = jsonSpans(storedText).entries.find((e) => e.key === 'pages')
  if (!entry) throw new Error('no pages')
  const last = entry.node.items.at(-1)
  const indent = /[ \t]*$/.exec(storedText.slice(0, last.start))?.[0] ?? ''
  const multiline = storedText.slice(0, last.start).endsWith('\n' + indent)
  const sep = multiline ? `,\n${indent}` : ', '
  const text = pages
    .map((page) =>
      multiline
        ? JSON.stringify(page, null, 2).replace(/\n/g, `\n${indent}`)
        : JSON.stringify(page),
    )
    .join(sep)
  return storedText.slice(0, last.end) + sep + text + storedText.slice(last.end)
}

/**
 * The translation job of one language: the delivered texts and picture alternatives
 * (`<page>/<element>#alt`) as items of a stale job (the stored translation is merged,
 * template-semantics.md, Source hashes and stale translations). What the new page has from
 * the home page (the header and footer) is translated as the home page's is: `stored` is the
 * language's stored translation. `missing` lists the new texts with language and the new
 * alt texts the delivery left out, `unknown` the keys it has for no text or picture of the
 * new pages.
 * @param {{ id: string, name: string, pages: { id: string, elements: unknown[] }[] }} template
 *   the template with the new pages
 * @param {string} lang
 * @param {{ texts?: Record<string, string>, alt?: Record<string, string> }} overlay one delivered file
 * @param {{ texts?: Record<string, string>, source?: Record<string, string> } | null} [stored]
 */
export function translationJob(template, lang, overlay, stored = null) {
  const newPages = new Set(template.pages.slice(-2).map((p) => p.id))
  const entries = new Map(translationElements(template).map((entry) => [entry.key, entry]))
  const delivered = {
    ...overlay.texts,
    ...Object.fromEntries(
      Object.entries(overlay.alt ?? {}).map(([key, alt]) => [`${key}#alt`, alt]),
    ),
  }
  const home = template.pages[0].id
  const valueOf = (entry) => entry?.el[entry.field]
  const items = Object.entries(delivered).map(([key, translation]) => {
    const text = valueOf(entries.get(key)) ?? ''
    const homeKey = `${home}${key.slice(key.indexOf('/'))}`
    // the home page's text or alt of that element, when it is the same and translated (a
    // translation kept as it is has only its source hash)
    const fromHome =
      valueOf(entries.get(homeKey)) === text &&
      (stored?.texts?.[homeKey] !== undefined || stored?.source?.[homeKey] !== undefined)
    return { key, text, translation: fromHome ? (stored?.texts?.[homeKey] ?? text) : translation }
  })
  const missing = [...entries]
    .filter(
      ([key, { el, field, page }]) =>
        newPages.has(page.id) &&
        (field === 'alt' || (hasLanguage(el.text) && !isFooterCredit(el))) &&
        !(key in delivered),
    )
    .map(([key]) => key)
  const unknown = Object.keys(delivered).filter(
    (key) => !newPages.has(entries.get(key)?.page.id ?? ''),
  )
  return { job: { id: template.id, targetLang: lang, mode: 'stale', items }, missing, unknown }
}

/**
 * A stored translation with the delivery's post fields, `{ "<page id>": { author, category,
 * tags, excerpt } }`, kept before `source` (which stays last).
 */
export function withPost(translation, overlay) {
  if (!overlay.post) return translation
  const out = {}
  for (const [key, value] of Object.entries(translation)) {
    if (key === 'source') out.post = overlay.post
    out[key] = value
  }
  return out
}

/** The files of a delivery's `SHA256SUMS` that are missing or differ (`parent` holds `delivery/`). */
export function checksumProblems(parent) {
  const list = join(parent, 'delivery', 'SHA256SUMS')
  if (!existsSync(list)) return ['no delivery/SHA256SUMS']
  const problems = []
  for (const line of readFileSync(list, 'utf8').split('\n').filter(Boolean)) {
    const [sum, ...rest] = line.split(/\s+/)
    const file = rest.join(' ').replace(/^\*/, '')
    // listed from the folder holding delivery/ (SP1, SP1b: `delivery/templates/…`) or from the
    // delivery folder itself (SP1b extra: `templates/…`)
    const path = [join(parent, file), join(parent, 'delivery', file)].find((p) => existsSync(p))
    if (!path) problems.push(`${file}: missing`)
    else if (createHash('sha256').update(readFileSync(path)).digest('hex') !== sum)
      problems.push(`${file}: checksum differs`)
  }
  return problems
}
