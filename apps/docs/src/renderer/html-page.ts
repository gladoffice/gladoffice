// SPDX-License-Identifier: Apache-2.0
// What Markdown has no place for in an opened page, put back on save (docs-format-entry.md, HTML).
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { MarkdownDiagnostic, MarkdownSource } from './markdown-files'

const TEXT = 'h1,h2,h3,h4,h5,h6,p,li,td,th,dt,dd'
/** An attribute of the `nth` paragraph with the text `key`, or picture with the address `key`. */
type Kept = { key: string; nth: number; name: string; value: string }
type Source = MarkdownSource & { page: { title: string; lang: string; dir: string; kept: Kept[] } }

function placesOf(body: HTMLElement): Map<string, Element[]> {
  const places = new Map<string, Element[]>()
  for (const el of body.querySelectorAll(`${TEXT},img`)) {
    // a list item or cell with paragraphs of its own: Markdown's HTML gives each one some
    if (el.querySelector(TEXT)) continue
    const key = el.getAttribute('src') ?? el.textContent!.replace(/\s+/g, ' ').trim()
    const same = places.get(key)
    if (same) same.push(el)
    else if (key) places.set(key, [el])
  }
  return places
}

export function readPage({ title, documentElement, body }: Document, source: MarkdownSource) {
  const places = new Map<Element | null, { key: string; nth: number }>()
  for (const [key, all] of placesOf(body)) all.forEach((el, nth) => places.set(el, { key, nth }))
  const kept: Kept[] = []
  // the anchor of a section, or one between paragraphs, waits for the next paragraph
  let waiting = 0
  for (const el of body.querySelectorAll('*')) {
    const names = el.matches('img') ? 'id width height' : el.matches('a') ? 'id name' : 'id'
    for (const { name, value } of el.attributes)
      if (names.split(' ').includes(name))
        kept.push({ key: '', nth: 0, name: name === 'name' ? 'id' : name, value })
    const place = waiting < kept.length && places.get(el.closest(`${TEXT},img`))
    while (place && waiting < kept.length) Object.assign(kept[waiting++]!, place)
  }
  ;(source as Source).page = { title, lang: documentElement.lang, dir: documentElement.dir, kept }
}

export function writePage(html: string, from: MarkdownSource, notes: MarkdownDiagnostic[]): string {
  const { title, lang, dir, kept } = (from as Source).page
  const page = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  page.title = title
  if (lang) page.documentElement.lang = lang
  if (dir) page.documentElement.dir = dir
  const places = placesOf(page.body)
  for (const { key, nth, name, value } of kept) {
    const el = places.get(key)?.[nth]
    if (el?.id && name === 'id') el.prepend(Object.assign(page.createElement('a'), { id: value }))
    else if (el) el.setAttribute(name, value)
    else if (name === 'id')
      notes.push({ code: 'html-anchor-removed', path: value, severity: 'warning' })
  }
  return `<!doctype html>\n${page.documentElement.outerHTML}\n`
}
