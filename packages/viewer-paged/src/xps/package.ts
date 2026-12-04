// SPDX-License-Identifier: Apache-2.0
/**
 * The XPS package without a DOM (docs/spec/viewers.md, Fixed-page documents; the CLI's
 * `paged_read` uses it as `@gladoffice/viewer-paged/xps-read`): the OPC parts with their
 * interleaved pieces joined, the page list from FixedDocumentSequence → FixedDocument →
 * FixedPage, each page's size and text, and obfuscated fonts restored. Both the Microsoft
 * XPS (2006) and OpenXPS (ECMA-388) namespaces are read, by local name.
 */
import { unzipCapped } from '@gladoffice/platform/unzip-capped'
import { decodeText, descendants, elements, parseXml, type XmlNode } from './xml'

export interface XpsPage {
  /** the FixedPage part's name, without a leading slash, in the package's own case */
  part: string
  /** CSS px (1/96 inch) */
  width: number
  height: number
}

export interface XpsPackage {
  pages: XpsPage[]
  /** a part's bytes by its name (case-insensitive, with or without a leading slash) */
  part(name: string): Uint8Array | undefined
}

/** why a package cannot be read */
export class XpsError extends Error {
  constructor(readonly reason: 'notXps' | 'protected') {
    super(reason === 'protected' ? 'The XPS document is protected' : 'Not an XPS document')
    this.name = 'XpsError'
  }
}

const FIXED_REPRESENTATION = /\/fixedrepresentation$/i
const PIECE = /^(.*)\/\[(\d+)\](\.last)?\.piece$/i

/** the zip's entries as parts, interleaved `[n].piece` entries joined in order */
function partsOf(bytes: Uint8Array): Map<string, { name: string; bytes: Uint8Array }> {
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipCapped(bytes)
  } catch {
    throw new XpsError('notXps')
  }
  const parts = new Map<string, { name: string; bytes: Uint8Array }>()
  const pieces = new Map<string, { name: string; list: [number, Uint8Array][] }>()
  for (const [name, data] of Object.entries(entries)) {
    if (name.endsWith('/')) continue
    const piece = PIECE.exec(name)
    if (piece) {
      const key = piece[1]!.toLowerCase()
      const entry = pieces.get(key) ?? { name: piece[1]!, list: [] }
      entry.list.push([Number(piece[2]), data])
      pieces.set(key, entry)
    } else parts.set(name.toLowerCase(), { name, bytes: data })
  }
  for (const [key, { name, list }] of pieces) {
    list.sort((a, b) => a[0] - b[0])
    const joined = new Uint8Array(list.reduce((sum, [, d]) => sum + d.length, 0))
    let at = 0
    for (const [, d] of list) {
      joined.set(d, at)
      at += d.length
    }
    parts.set(key, { name, bytes: joined })
  }
  return parts
}

/** `uri` as a part name, relative to the part `base`; null for anything outside the package */
export function resolvePart(base: string, uri: string): string | null {
  const clean = uri.trim()
  if (!clean || /^[a-z][a-z0-9+.-]*:/i.test(clean) || clean.startsWith('//')) return null
  let path = clean.split('#')[0]!.split('?')[0]!
  try {
    path = decodeURIComponent(path)
  } catch {
    // a name with a stray % stays as written
  }
  const segments = path.startsWith('/') ? [] : base.split('/').slice(0, -1)
  for (const segment of path.split('/')) {
    if (segment === '..') segments.pop()
    else if (segment && segment !== '.') segments.push(segment)
  }
  return segments.join('/')
}

const num = (value: string | undefined) => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** the FixedPage root's own Width and Height */
function pageRootSize(xml: string): { width?: number; height?: number } {
  const tag = /<(?:[\w.-]+:)?FixedPage\b[^>]*>/.exec(xml)?.[0] ?? ''
  const attr = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]
  return { width: num(attr('Width')), height: num(attr('Height')) }
}

/** the package in `bytes`: its pages in order */
export function readXps(bytes: Uint8Array): XpsPackage {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new XpsError('protected')
  const parts = partsOf(bytes)
  const part = (name: string) => parts.get(name.replace(/^\//, '').toLowerCase())?.bytes
  const xml = (name: string) => {
    const data = part(name)
    return data && parseXml(decodeText(data))
  }

  const rels = xml('_rels/.rels')
  let sequence: string | null = null
  for (const rel of rels ? descendants(rels, 'Relationship') : [])
    if (FIXED_REPRESENTATION.test(rel.attrs.Type ?? '') && rel.attrs.Target)
      sequence = resolvePart('', rel.attrs.Target)
  sequence ??= [...parts.values()].find((p) => /\.fdseq$/i.test(p.name))?.name ?? null
  const sequenceXml = sequence ? xml(sequence) : undefined
  if (!sequence || !sequenceXml) throw new XpsError('notXps')

  const pages: XpsPage[] = []
  for (const ref of descendants(sequenceXml, 'DocumentReference')) {
    const docName = resolvePart(sequence, ref.attrs.Source ?? '')
    const doc = docName && xml(docName)
    if (!docName || !doc) continue
    for (const content of descendants(doc, 'PageContent')) {
      const pageName = resolvePart(docName, content.attrs.Source ?? '')
      const data = pageName && part(pageName)
      if (!pageName || !data) continue
      const root = pageRootSize(decodeText(data))
      pages.push({
        part: parts.get(pageName.toLowerCase())!.name,
        width: root.width ?? num(content.attrs.Width) ?? 816,
        height: root.height ?? num(content.attrs.Height) ?? 1056,
      })
    }
  }
  if (!pages.length) throw new XpsError('notXps')
  return { pages, part }
}

/** the page's markup as a tree */
export function pageTree(pkg: XpsPackage, index: number): XmlNode {
  const page = pkg.pages[index]
  const data = page && pkg.part(page.part)
  if (!data) throw new Error(`There is no page ${index + 1}.`)
  return parseXml(decodeText(data))
}

/** a Glyphs element's text: its `UnicodeString` without the `{}` escape */
export const glyphText = (value: string | undefined) => (value ?? '').replace(/^\{\}/, '')

/**
 * The page's text: its Glyphs' `UnicodeString`s in document order, a new line where the
 * baseline changes and a space between runs on one line.
 */
export function pageText(pkg: XpsPackage, index: number): string {
  let out = ''
  let lastY: string | undefined
  const walk = (node: XmlNode) => {
    for (const c of elements(node)) {
      if (c.name === 'Glyphs') {
        const text = glyphText(c.attrs.UnicodeString)
        if (!text) continue
        if (out) out += c.attrs.OriginY === lastY ? (/\s$/.test(out) ? '' : ' ') : '\n'
        out += text
        lastY = c.attrs.OriginY
      } else walk(c)
    }
  }
  walk(pageTree(pkg, index))
  return out
}

/**
 * An obfuscated font (`.odttf`) restored: the first 32 bytes XORed with the GUID of its
 * part name, its bytes taken from the last hex pair of the GUID string to the first
 * (XPS 1.0 and ECMA-388, Font embedding). A name without a GUID leaves the bytes as they are.
 */
export function deobfuscateFont(bytes: Uint8Array, partName: string): Uint8Array {
  const base = partName.slice(partName.lastIndexOf('/') + 1).replace(/\.[^.]*$/, '')
  const hex = base.replace(/[{}-]/g, '')
  if (!/^[0-9a-f]{32}$/i.test(hex)) return bytes
  const key = Array.from({ length: 16 }, (_, i) => parseInt(hex.slice(30 - 2 * i, 32 - 2 * i), 16))
  const out = new Uint8Array(bytes)
  for (let i = 0; i < 32 && i < out.length; i++) out[i]! ^= key[i % 16]!
  return out
}

/**
 * The package's pages and their text without a DOM: what the agent's reader
 * (`@gladoffice/viewer-paged/reader`, `pagedReader`) takes, for the CLI's `paged_read`.
 */
export function xpsPages(bytes: Uint8Array) {
  const pkg = readXps(bytes)
  return {
    format: 'xps' as const,
    pageCount: pkg.pages.length,
    pageSize: (index: number) => ({
      width: pkg.pages[index]!.width,
      height: pkg.pages[index]!.height,
    }),
    text: async (index: number) => pageText(pkg, index),
  }
}
