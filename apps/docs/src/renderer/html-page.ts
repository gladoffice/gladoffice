// SPDX-License-Identifier: Apache-2.0
// What Markdown has no place for in an opened page, put back on save (docs-format-entry.md, HTML).
import { lcs } from '@gladoffice/platform/lcs'
import { trustedHtml } from '@gladoffice/platform/trusted-types'
import type { MarkdownDiagnostic, MarkdownSource } from './markdown-files'

const BLOCK = 'h1,h2,h3,h4,h5,h6,p,li,td,th,dt,dd,pre,blockquote,div,img'
type Kept = { at: number; name: string; value: string }
type Page = { title: string; lang: string; dir: string; id: string; keys: string[]; kept: Kept[] }
type Source = MarkdownSource & { page: Page }

/** The blocks with words of their own and the pictures, in order, and the attributes to keep. */
function read(page: Document) {
  const blocks = new Map<Element, string>()
  const waiting: { el: Element; name: string; value: string }[] = []
  const kept: { block?: Element; name: string; value: string }[] = []
  // an anchor belongs to the next words in its own block, else to that block, else to the next one
  const place = (node: Node | null, next?: Element) => {
    for (const { el, name, value } of waiting.splice(0)) {
      const own = el.closest(BLOCK)
      const passed = own && blocks.has(own) && !own.contains(node)
      kept.push({ block: passed ? own : next, name, value })
    }
  }
  const walker = page.createTreeWalker(page.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node as Element
    const picture = node.nodeName === 'IMG'
    const names = picture ? 'id width height' : node.nodeName === 'A' ? 'id name' : 'id'
    for (const { name, value } of el.attributes ?? [])
      if (names.split(' ').includes(name))
        waiting.push({ el, name: name === 'name' ? 'id' : name, value })
    const words = (picture ? el.getAttribute('src') : node.nodeValue)?.replace(/\s+/g, '') ?? ''
    const block = picture ? el : words && el.parentElement!.closest(BLOCK)
    if (!block) continue
    blocks.set(block, (blocks.get(block) ?? '') + words.slice(-999))
    place(node, block)
  }
  place(null)
  return { blocks: [...blocks.keys()], keys: [...blocks.values()], kept }
}

export function readPage(page: Document, source: MarkdownSource) {
  const { title, body, documentElement } = page
  const { lang, dir } = documentElement
  const { blocks, keys: all, kept: found } = read(page)
  const kept = found.map(({ block, ...each }) => ({ at: blocks.indexOf(block!), ...each }))
  const keys = kept.length ? all : []
  ;(source as Source).page = { title, lang, dir, id: body.id, keys, kept }
}

export function writePage(html: string, from: MarkdownSource, notes: MarkdownDiagnostic[]): string {
  const { title, lang, dir, id, keys, kept } = (from as Source).page
  const page = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  page.title = title
  if (lang) page.documentElement.lang = lang
  if (dir) page.documentElement.dir = dir
  if (id) page.body.id = id
  const now = read(page)
  // the same words pair in order; between two pairs, as many blocks as before are the edited ones
  const places: number[] = []
  let [i, j] = [0, 0]
  for (const [a, b] of [...lcs(keys, now.keys), [keys.length, now.keys.length]] as const) {
    if (a - i === b - j) while (i < a) places[i++] = j++
    ;[places[a], i, j] = [b, a + 1, b + 1]
  }
  for (const { at, name, value } of kept) {
    const el = now.blocks[places[at] ?? -1]
    const anchor = Object.assign(page.createElement('a'), { id: value })
    // a size only on the same picture
    if (name !== 'id' && now.keys[places[at]!] !== keys[at]) continue
    if (el && (name !== 'id' || !el.id)) el.setAttribute(name, value)
    else if (!el) notes.push({ code: 'html-anchor-removed', path: value, severity: 'warning' })
    else if (!page.getElementById(value)) el[el.matches('img') ? 'before' : 'prepend'](anchor)
  }
  return `<!doctype html>\n${page.documentElement.outerHTML}\n`
}
