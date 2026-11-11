// SPDX-License-Identifier: Apache-2.0
/**
 * Our KF8 (AZW3) writer (docs/spec/viewers.md, E-book › Save As › AZW3), DOM-free and
 * loaded only on Save As AZW3. Written from the format as the MobileRead wiki describes
 * it and as foliate-js's reader (MIT) reads it; no code from other writers.
 *
 * A KF8 file is a PalmDB of records:
 *
 *   0          PalmDOC + MOBI + EXTH headers, the full title
 *   1 … T      the text, in 4096-byte pieces, each PalmDOC-compressed, with the
 *              multibyte trailing entry (the bytes of a character cut at the end)
 *   …          the fragment index, the skeleton index, the NCX index (each an INDX header
 *              record with its TAGX table, INDX data records, then CNCX string records)
 *   …          the pictures (the first is the "first resource")
 *   …          FDST (where each flow starts and ends), FLIS, FCIS, EOF
 *
 * The text is flow 0, the chapters' XHTML, followed by flows for the stylesheets and SVG
 * pictures. Each chapter is one skeleton (its document with an empty body) followed by one
 * fragment (the body's content) that the reader inserts before `</body>`. Links between
 * chapters become `kindle:pos:fid:…:off:…`, pictures `kindle:embed:…`, stylesheets
 * `kindle:flow:…`.
 */
import type { Book, BookFile, TocEntry } from './book'

const RECORD_SIZE = 4096
const NONE = 0xffffffff
const POS_PLACEHOLDER = 'kindle:pos:fid:0000:off:0000000000'
const encoder = new TextEncoder()
const utf8 = (text: string) => encoder.encode(text)

// ── bytes ──

class Bytes {
  private parts: number[] = []
  get length() {
    return this.parts.length
  }
  u8(value: number) {
    this.parts.push(value & 0xff)
    return this
  }
  u16(value: number) {
    return this.u8(value >>> 8).u8(value)
  }
  u32(value: number) {
    return this.u16(value >>> 16).u16(value & 0xffff)
  }
  bytes(values: ArrayLike<number>) {
    for (let i = 0; i < values.length; i++) this.parts.push(values[i]! & 0xff)
    return this
  }
  ascii(text: string) {
    for (let i = 0; i < text.length; i++) this.parts.push(text.charCodeAt(i) & 0xff)
    return this
  }
  /** zeros up to a multiple of `n` */
  pad(n: number) {
    while (this.parts.length % n) this.parts.push(0)
    return this
  }
  set32(at: number, value: number) {
    this.parts[at] = (value >>> 24) & 0xff
    this.parts[at + 1] = (value >>> 16) & 0xff
    this.parts[at + 2] = (value >>> 8) & 0xff
    this.parts[at + 3] = value & 0xff
  }
  done() {
    return Uint8Array.from(this.parts)
  }
}

/** a forward variable-width integer: 7 bits per byte, the last byte's top bit set */
function varint(value: number): number[] {
  const out = [value & 0x7f]
  for (value >>>= 7; value > 0; value >>>= 7) out.unshift(value & 0x7f)
  out[out.length - 1]! |= 0x80
  return out
}

// ── PalmDOC compression ──

/**
 * PalmDOC LZ77 for one text record (at most 4096 bytes): literals, runs of 1–8 bytes
 * that need escaping, a space and a letter in one byte, and length–distance pairs of
 * 3–10 bytes up to 2047 back.
 */
export function compressPalmDoc(input: Uint8Array): Uint8Array {
  const out: number[] = []
  const n = input.length
  const head = new Int32Array(1 << 12).fill(-1)
  const prev = new Int32Array(n).fill(-1)
  const hash = (i: number) => ((input[i]! << 7) ^ (input[i + 1]! << 4) ^ input[i + 2]!) & 0xfff
  const insert = (i: number) => {
    if (i + 2 >= n) return
    const h = hash(i)
    prev[i] = head[h]!
    head[h] = i
  }
  let i = 0
  while (i < n) {
    let best = 0
    let distance = 0
    if (i + 3 <= n) {
      const max = Math.min(10, n - i)
      let tries = 0
      for (let j = head[hash(i)]!; j >= 0 && i - j <= 2047 && tries < 128; j = prev[j]!, tries++) {
        let length = 0
        while (length < max && input[j + length] === input[i + length]) length++
        if (length > best) {
          best = length
          distance = i - j
          if (length === max) break
        }
      }
    }
    if (best >= 3) {
      const pair = 0x8000 | (distance << 3) | (best - 3)
      out.push(pair >>> 8, pair & 0xff)
      for (let k = 0; k < best; k++) insert(i + k)
      i += best
      continue
    }
    const c = input[i]!
    const next = input[i + 1]
    if (c === 0x20 && next !== undefined && next >= 0x40 && next <= 0x7f) {
      out.push(next ^ 0x80)
      insert(i)
      insert(i + 1)
      i += 2
      continue
    }
    if (c === 0 || (c >= 0x09 && c <= 0x7f)) {
      out.push(c)
      insert(i)
      i++
      continue
    }
    // bytes 1–8 and 0x80–0xff go out as a counted run
    let end = i
    while (
      end < n &&
      end - i < 8 &&
      ((input[end]! >= 1 && input[end]! <= 8) || input[end]! >= 0x80)
    )
      end++
    out.push(end - i)
    for (let k = i; k < end; k++) {
      out.push(input[k]!)
      insert(k)
    }
    i = end
  }
  return Uint8Array.from(out)
}

/** the text in compressed records, each with its multibyte trailing entry */
function textRecords(text: Uint8Array): Uint8Array[] {
  const records: Uint8Array[] = []
  for (let start = 0; start < text.length; start += RECORD_SIZE) {
    const end = Math.min(start + RECORD_SIZE, text.length)
    // the continuation bytes of a character this record cuts, copied after its data
    let overlap = 0
    while (overlap < 3 && end + overlap < text.length && (text[end + overlap]! & 0xc0) === 0x80)
      overlap++
    const packed = compressPalmDoc(text.subarray(start, end))
    const record = new Uint8Array(packed.length + overlap + 1)
    record.set(packed)
    record.set(text.subarray(end, end + overlap), packed.length)
    record[record.length - 1] = overlap
    records.push(record)
  }
  return records
}

// ── indexes ──

interface Tag {
  tag: number
  values: number
  mask: number
}

interface IndexEntry {
  name: string
  /** per tag (in TAGX order): its values, written `count` times; absent when undefined */
  tags: (number[] | undefined)[]
}

/** CNCX records: strings found by `record × 0x10000 + offset` */
class Strings {
  records: number[][] = [[]]
  private seen = new Map<string, number>()
  add(text: string): number {
    const known = this.seen.get(text)
    if (known !== undefined) return known
    const bytes = utf8(text).subarray(0, 500)
    const entry = [...varint(bytes.length), ...bytes]
    if (this.records.at(-1)!.length + entry.length > 0xfff8) this.records.push([])
    const record = this.records.at(-1)!
    const offset = (this.records.length - 1) * 0x10000 + record.length
    record.push(...entry)
    this.seen.set(text, offset)
    return offset
  }
}

/**
 * An index: the header record (INDX, TAGX, and where each data record ends), the data
 * records (INDX, entries, IDXT), then its CNCX records.
 */
function indexRecords(
  tags: Tag[],
  entries: IndexEntry[],
  strings: Strings | null,
  /** how many times each tag's values are written (the skeleton index writes them twice) */
  repeat = 1,
): Uint8Array[] {
  const controlBytes = 1
  const entryBytes = entries.map((entry) => {
    const name = utf8(entry.name)
    let control = 0
    const values: number[] = []
    tags.forEach((t, i) => {
      const v = entry.tags[i]
      if (!v) return
      control |= (repeat << Math.log2(t.mask & -t.mask)) & t.mask
      for (let r = 0; r < repeat; r++) for (const value of v) values.push(...varint(value))
    })
    return [name.length, ...name, control, ...values]
  })
  // data records of up to ~60 KiB
  const groups: number[][] = []
  let size = 0
  entryBytes.forEach((bytes, i) => {
    if (!groups.length || size + bytes.length > 0xe000) {
      groups.push([])
      size = 0
    }
    groups.at(-1)!.push(i)
    size += bytes.length + 2
  })
  const data = groups.map((group) => {
    const b = new Bytes()
    b.ascii('INDX').u32(192).u32(1).u32(0).u32(0).u32(0).u32(group.length)
    b.u32(NONE).u32(NONE)
    while (b.length < 192) b.u8(0)
    const offsets = group.map((i) => {
      const at = b.length
      b.bytes(entryBytes[i]!)
      return at
    })
    b.pad(4)
    const idxt = b.length
    b.ascii('IDXT')
    for (const at of offsets) b.u16(at)
    b.pad(4)
    const record = b.done()
    new DataView(record.buffer).setUint32(20, idxt)
    return record
  })
  const head = new Bytes()
  head.ascii('INDX').u32(192).u32(0).u32(0).u32(0).u32(0) // IDXT offset, set below
  head.u32(data.length).u32(65001).u32(NONE).u32(entries.length)
  head
    .u32(0)
    .u32(0)
    .u32(0)
    .u32(strings ? strings.records.length : 0)
  while (head.length < 180) head.u8(0)
  head.u32(192) // where TAGX starts
  while (head.length < 192) head.u8(0)
  head
    .ascii('TAGX')
    .u32(12 + 4 * (tags.length + 1))
    .u32(controlBytes)
  for (const t of tags) head.u8(t.tag).u8(t.values).u8(t.mask).u8(0)
  head.u8(0).u8(0).u8(0).u8(1)
  // each data record's last entry name and entry count
  const geometry = groups.map((group) => {
    const at = head.length
    const last = utf8(entries[group.at(-1)!]!.name)
    head.u8(last.length).bytes(last).u16(group.length)
    return at
  })
  head.pad(4)
  head.set32(20, head.length)
  head.ascii('IDXT')
  for (const at of geometry) head.u16(at)
  head.pad(4)
  const cncx = strings ? strings.records.map((r) => Uint8Array.from(r)) : []
  return [head.done(), ...data, ...cncx]
}

// ── paths and links ──

/** `ref` as seen from the file `base`, both inside the book: a clean path, no query */
function resolvePath(base: string, ref: string): string {
  let path = ref.replace(/[?#].*$/, '')
  try {
    path = decodeURIComponent(path)
  } catch {
    // keep it as written
  }
  const parts = base.split('/').slice(0, -1)
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return parts.join('/')
}

const isExternal = (ref: string) => /^[a-z][a-z0-9+.-]*:/i.test(ref)
const base32 = (n: number, width: number) => n.toString(32).toUpperCase().padStart(width, '0')
const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

interface Target {
  chapter: number
  id: string
}

// ── metadata ──

/** MOBI language ids, as in Windows locale ids */
const LANGUAGES: Record<string, number> = {
  ar: 1,
  bg: 2,
  ca: 3,
  zh: 4,
  cs: 5,
  da: 6,
  de: 7,
  el: 8,
  en: 9,
  es: 10,
  fi: 11,
  fr: 12,
  he: 13,
  hu: 14,
  is: 15,
  it: 16,
  ja: 17,
  ko: 18,
  nl: 19,
  no: 20,
  nb: 20,
  nn: 20,
  pl: 21,
  pt: 22,
  ro: 24,
  ru: 25,
  hr: 26,
  sk: 27,
  sq: 28,
  sv: 29,
  th: 30,
  tr: 31,
  ur: 32,
  id: 33,
  uk: 34,
  be: 35,
  sl: 36,
  et: 37,
  lv: 38,
  lt: 39,
  fa: 41,
  vi: 42,
  hy: 43,
  eu: 45,
  mk: 47,
  af: 54,
  ka: 55,
  hi: 57,
  ms: 62,
  kk: 63,
  sw: 65,
  bn: 69,
  pa: 70,
  gu: 71,
  ta: 73,
  te: 74,
  kn: 75,
  ml: 76,
  mr: 78,
  cy: 82,
  gl: 83,
  ne: 97,
}

/** a 32-bit FNV-1a hash */
function fnv(text: string): number {
  let h = 0x811c9dc5
  for (const byte of utf8(text)) h = Math.imul(h ^ byte, 0x01000193) >>> 0
  return h
}

function exthRecords(book: Book, cover: number | null, resources: number): Uint8Array {
  const records: [number, Uint8Array][] = []
  const text = (type: number, value: string | undefined) => {
    if (value) records.push([type, utf8(value)])
  }
  const int = (type: number, value: number) => records.push([type, new Bytes().u32(value).done()])
  const m = book.metadata
  for (const author of m.authors) text(100, author)
  text(101, m.publisher)
  text(103, m.description)
  text(106, m.date)
  // an ASIN of our own, so a Kindle can keep the cover thumbnail with the book
  const asin = m.identifier.replace(/^urn:uuid:/i, '') || base32(fnv(m.title), 8)
  text(113, asin)
  text(504, asin)
  int(125, resources)
  // Kindles list a document of this type under Books
  text(501, 'EBOK')
  text(503, m.title)
  text(524, m.language)
  if (cover !== null) {
    int(201, cover)
    int(203, 0)
    text(129, `kindle:embed:${base32(cover + 1, 4)}`)
  }
  const b = new Bytes()
  const length = 12 + records.reduce((sum, [, v]) => sum + 8 + v.length, 0)
  b.ascii('EXTH').u32(length).u32(records.length)
  for (const [type, value] of records)
    b.u32(type)
      .u32(8 + value.length)
      .bytes(value)
  return b.pad(4).done()
}

/** a PalmDB name: ASCII letters, digits and underscores, at most 31 */
const palmName = (title: string) =>
  (
    title
      .normalize('NFKD')
      .replace(/[^A-Za-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'book'
  ).slice(0, 31)

// ── the writer ──

/** The book as AZW3 (KF8) bytes. */
export function writeKf8(book: Book, now = new Date()): Uint8Array {
  // pictures (records) and stylesheets and SVG pictures (flows)
  const pictures: BookFile[] = []
  const flows: BookFile[] = []
  const files = [...book.files]
  if (book.cover && !files.some((f) => f.href === book.cover!.href)) files.unshift(book.cover)
  for (const file of files) {
    if (file.mediaType === 'text/css' || file.mediaType === 'image/svg+xml') flows.push(file)
    else if (file.mediaType.startsWith('image/')) pictures.push(file)
  }
  const pictureIndex = new Map(pictures.map((p, i) => [p.href, i]))
  const flowIndex = new Map(flows.map((f, i) => [f.href, i + 1]))
  const chapterIndex = new Map(book.chapters.map((c, i) => [c.href, i]))
  const resourceUri = (from: string, ref: string): string | null => {
    const path = resolvePath(from, ref)
    const picture = pictureIndex.get(path)
    if (picture !== undefined)
      return `kindle:embed:${base32(picture + 1, 4)}?mime=${pictures[picture]!.mediaType}`
    const flow = flowIndex.get(path)
    if (flow !== undefined)
      return `kindle:flow:${base32(flow, 4)}?mime=${flows[flow - 1]!.mediaType}`
    return null
  }

  // pass 1: each chapter's skeleton and fragment, links to positions as placeholders
  const targets: Target[][] = []
  const parts = book.chapters.map((chapter, c) => {
    const links: Target[] = []
    targets.push(links)
    const rewrite = (markup: string) =>
      markup.replace(/<[a-zA-Z][^<>]*>/g, (tag) =>
        tag.replace(
          /(\s)(src|href|xlink:href|poster)(\s*=\s*)(["'])([^"']*)\4/g,
          (whole, space: string, name: string, eq: string, quote: string, value: string) => {
            if (!value || isExternal(value)) return whole
            const resource = resourceUri(chapter.href, value)
            if (resource) return `${space}${name}${eq}${quote}${resource}${quote}`
            if (name !== 'href') return whole
            const hash = value.indexOf('#')
            const path = value.startsWith('#') ? chapter.href : resolvePath(chapter.href, value)
            const target = chapterIndex.get(path)
            if (target === undefined) return whole
            links.push({ chapter: target, id: hash >= 0 ? value.slice(hash + 1) : '' })
            return `${space}${name}${eq}${quote}${POS_PLACEHOLDER}${quote}`
          },
        ),
      )
    const xhtml = chapter.xhtml
    const open = /<body\b[^>]*>/i.exec(xhtml)
    const close = xhtml.lastIndexOf('</body>')
    const bodyStart = open ? open.index + open[0].length : xhtml.length
    const bodyEnd = close >= bodyStart ? close : xhtml.length
    const bodyTag = open ? open[0].replace(/\s+aid\s*=\s*(["'])[^"']*\1/, '') : '<body>'
    const skeleton = rewrite(
      xhtml.slice(0, open ? open.index : bodyStart) +
        bodyTag.replace(/\/?>$/, ' aid="0">') +
        (open ? xhtml.slice(bodyEnd) : '</body></html>'),
    )
    let fragment = rewrite(xhtml.slice(bodyStart, bodyEnd))
    // the fragment's first element names the chapter's start for the contents
    const first = /^\s*<([a-zA-Z][\w:.-]*)([^<>]*)>/.exec(fragment)
    if (first && !/\s(id|name)\s*=/.test(first[2]!)) {
      const at = first.index + first[0].indexOf(first[1]!) + first[1]!.length
      fragment = `${fragment.slice(0, at)} aid="c${c}"${fragment.slice(at)}`
    } else if (!first) fragment = `<div aid="c${c}"></div>${fragment}`
    return { skeleton, fragment }
  })

  // where each fragment and skeleton sits in flow 0
  const encoded = parts.map(({ skeleton, fragment }) => ({
    skeleton: utf8(skeleton),
    fragment,
    insert: utf8(skeleton.slice(0, skeleton.lastIndexOf('</body>'))).length,
  }))
  const starts: number[] = []
  let html = 0
  for (const part of encoded) {
    starts.push(html)
    html += part.skeleton.length + utf8(part.fragment).length
  }
  /** the byte offset of an element with this id in a chapter's fragment */
  const offsetOf = (chapter: number, id: string): number => {
    if (!id) return 0
    const fragment = encoded[chapter]!.fragment
    const match = new RegExp(`<[^<>]*?\\s(?:id|name)\\s*=\\s*["']${escapeRegExp(id)}["']`).exec(
      fragment,
    )
    return match ? utf8(fragment.slice(0, match.index)).length : 0
  }
  const posUri = (t: Target) =>
    `kindle:pos:fid:${base32(t.chapter, 4)}:off:${base32(offsetOf(t.chapter, t.id), 10)}`

  // pass 2: the placeholders filled (the same length, so nothing moves)
  const htmlParts: Uint8Array[] = []
  encoded.forEach((part, c) => {
    let k = 0
    const fragment = part.fragment.replaceAll(POS_PLACEHOLDER, () => posUri(targets[c]![k++]!))
    htmlParts.push(part.skeleton, utf8(fragment))
  })
  const flowBytes = flows.map((flow) => {
    if (flow.mediaType !== 'text/css') return flow.bytes
    const css = new TextDecoder().decode(flow.bytes)
    return utf8(
      css.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/g, (whole, q: string, ref: string) => {
        if (isExternal(ref)) return whole
        const uri = resourceUri(flow.href, ref)
        return uri ? `url(${q}${uri}${q})` : whole
      }),
    )
  })
  const text = concat([...htmlParts, ...flowBytes])
  const fdstEntries: [number, number][] = [[0, html]]
  let at = html
  for (const bytes of flowBytes) {
    fdstEntries.push([at, at + bytes.length])
    at += bytes.length
  }

  // the indexes
  const fragStrings = new Strings()
  const selector = fragStrings.add("P-//*[@aid='0']")
  const fragIndex = indexRecords(
    [
      { tag: 2, values: 1, mask: 1 },
      { tag: 3, values: 1, mask: 2 },
      { tag: 4, values: 1, mask: 4 },
      { tag: 6, values: 2, mask: 8 },
    ],
    encoded.map((part, c) => ({
      name: String(starts[c]! + part.insert).padStart(10, '0'),
      // one fragment right after its skeleton: offset 0 from the skeleton's end
      tags: [[selector], [c], [c], [0, htmlParts[c * 2 + 1]!.length]],
    })),
    fragStrings,
  )
  const skelIndex = indexRecords(
    [
      { tag: 1, values: 1, mask: 3 },
      { tag: 6, values: 2, mask: 12 },
    ],
    encoded.map((part, c) => ({
      name: `SKEL${String(c).padStart(10, '0')}`,
      tags: [[1], [starts[c]!, part.skeleton.length]],
    })),
    null,
    2,
  )
  const ncxIndex = ncxRecords(
    book.toc.length ? book.toc : book.chapters.map((c) => ({ label: c.title, href: c.href })),
    (href) => {
      const hash = href.indexOf('#')
      const chapter = chapterIndex.get(resolvePath('', hash >= 0 ? href.slice(0, hash) : href))
      if (chapter === undefined) return null
      const target = { chapter, id: hash >= 0 ? href.slice(hash + 1) : '' }
      const off = offsetOf(chapter, target.id)
      return {
        fid: chapter,
        off,
        pos: starts[chapter]! + encoded[chapter]!.skeleton.length + off,
      }
    },
    html,
  )

  // the records, in order
  const texts = textRecords(text)
  const firstNonBook = 1 + texts.length
  const fragAt = firstNonBook
  const skelAt = fragAt + fragIndex.length
  const ncxAt = skelAt + skelIndex.length
  const firstResource = ncxAt + ncxIndex.length
  const fdstAt = firstResource + pictures.length
  const flisAt = fdstAt + 1
  const fcisAt = flisAt + 1
  const cover = book.cover ? (pictureIndex.get(book.cover.href) ?? null) : null

  const fdst = new Bytes().ascii('FDST').u32(12).u32(fdstEntries.length)
  for (const [start, end] of fdstEntries) fdst.u32(start).u32(end)
  const flis = new Bytes()
    .ascii('FLIS')
    .u32(8)
    .u16(65)
    .u16(0)
    .u32(0)
    .u32(NONE)
    .u16(1)
    .u16(3)
    .u32(3)
    .u32(1)
    .u32(NONE)
  const fcis = new Bytes()
    .ascii('FCIS')
    .u32(0x14)
    .u32(0x10)
    .u32(1)
    .u32(0)
    .u32(text.length)
    .u32(0)
    .u32(0x20)
    .u32(8)
    .u16(1)
    .u16(1)
    .u32(0)

  const record0 = header(book, {
    textLength: text.length,
    textRecords: texts.length,
    firstNonBook,
    firstResource,
    fdstAt,
    flows: fdstEntries.length,
    fcisAt,
    flisAt,
    ncxAt,
    fragAt,
    skelAt,
    exth: exthRecords(book, cover, pictures.length),
  })
  const records = [
    record0,
    ...texts,
    ...fragIndex,
    ...skelIndex,
    ...ncxIndex,
    ...pictures.map((p) => p.bytes),
    fdst.done(),
    flis.done(),
    fcis.done(),
    Uint8Array.of(0xe9, 0x8e, 0x0d, 0x0a),
  ]
  return palmDb(palmName(book.metadata.title), records, now)
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

interface Where {
  fid: number
  off: number
  /** the position in flow 0 */
  pos: number
}

/** the NCX index: entries by depth, each with its label, position and family */
function ncxRecords(
  toc: TocEntry[],
  locate: (href: string) => Where | null,
  htmlLength: number,
): Uint8Array[] {
  interface Node {
    entry: TocEntry
    depth: number
    where: Where
    parent: number
    children: Node[]
    index: number
  }
  const build = (entries: TocEntry[], depth: number): Node[] =>
    entries.flatMap((entry) => {
      const where = locate(entry.href)
      const children = build(entry.children ?? [], depth + 1)
      if (!where) return children.map((child) => ({ ...child, depth }))
      return [{ entry, depth, where, parent: -1, children, index: -1 }]
    })
  // breadth first: every level before the next, as Kindle readers expect
  const ordered: Node[] = []
  let level = build(toc, 0)
  while (level.length) {
    ordered.push(...level)
    level = level.flatMap((node) => node.children)
  }
  ordered.forEach((node, i) => (node.index = i))
  for (const node of ordered) for (const child of node.children) child.parent = node.index
  const byPosition = [...ordered].sort((a, b) => a.where.pos - b.where.pos)
  const lengths = new Map<Node, number>()
  byPosition.forEach((node, i) =>
    lengths.set(node, Math.max(0, (byPosition[i + 1]?.where.pos ?? htmlLength) - node.where.pos)),
  )
  const strings = new Strings()
  return indexRecords(
    [
      { tag: 1, values: 1, mask: 0x01 },
      { tag: 2, values: 1, mask: 0x02 },
      { tag: 3, values: 1, mask: 0x04 },
      { tag: 4, values: 1, mask: 0x08 },
      { tag: 6, values: 2, mask: 0x10 },
      { tag: 21, values: 1, mask: 0x20 },
      { tag: 22, values: 1, mask: 0x40 },
      { tag: 23, values: 1, mask: 0x80 },
    ],
    ordered.map((node) => ({
      name: node.index.toString(16).toUpperCase().padStart(4, '0'),
      tags: [
        [node.where.pos],
        [lengths.get(node)!],
        [strings.add(node.entry.label)],
        [node.depth],
        [node.where.fid, node.where.off],
        node.parent >= 0 ? [node.parent] : undefined,
        node.children.length ? [node.children[0]!.index] : undefined,
        node.children.length ? [node.children.at(-1)!.index] : undefined,
      ],
    })),
    strings,
  )
}

interface Layout {
  textLength: number
  textRecords: number
  firstNonBook: number
  firstResource: number
  fdstAt: number
  flows: number
  fcisAt: number
  flisAt: number
  ncxAt: number
  fragAt: number
  skelAt: number
  exth: Uint8Array
}

const MOBI_HEADER_LENGTH = 264

/** record 0: the PalmDOC header, the MOBI header (KF8), EXTH and the full title */
function header(book: Book, l: Layout): Uint8Array {
  const title = utf8(book.metadata.title)
  const language = book.metadata.language.toLowerCase().split(/[-_]/)[0] ?? ''
  const b = new Bytes()
  // PalmDOC
  b.u16(2).u16(0).u32(l.textLength).u16(l.textRecords).u16(RECORD_SIZE).u16(0).u16(0)
  // MOBI
  b.ascii('MOBI').u32(MOBI_HEADER_LENGTH).u32(2).u32(65001).u32(fnv(book.metadata.identifier))
  b.u32(8) // file version: KF8
  for (let i = 0; i < 10; i++) b.u32(NONE) // orthographic … extra indexes
  b.u32(l.firstNonBook)
  b.u32(16 + MOBI_HEADER_LENGTH + l.exth.length) // full name offset
  b.u32(title.length)
  b.u32(LANGUAGES[language] ?? 0) // locale
  b.u32(0).u32(0) // input and output language
  b.u32(8) // minimum reader version
  b.u32(l.firstResource)
  b.u32(0).u32(0).u32(0).u32(0) // no Huffman compression
  b.u32(0x50) // EXTH present
  while (b.length < 164) b.u8(0)
  b.u32(NONE).u32(NONE).u32(0).u32(0).u32(0) // no DRM
  b.u32(0).u32(0)
  b.u32(l.fdstAt).u32(l.flows)
  b.u32(l.fcisAt).u32(1)
  b.u32(l.flisAt).u32(1)
  b.u32(0).u32(0)
  b.u32(NONE).u32(0).u32(NONE).u32(NONE)
  b.u32(1) // trailing entries: multibyte characters only
  b.u32(l.ncxAt).u32(l.fragAt).u32(l.skelAt)
  b.u32(NONE) // DATP
  b.u32(NONE) // guide
  while (b.length < 16 + MOBI_HEADER_LENGTH) b.u32(NONE)
  b.bytes(l.exth)
  b.bytes(title)
  // a little room after the title, as Kindle readers expect
  b.u8(0).u8(0).pad(4)
  return b.done()
}

/** the PalmDB container: its header, the record list, then the records */
function palmDb(name: string, records: Uint8Array[], now: Date): Uint8Array {
  const b = new Bytes()
  b.ascii(name)
  while (b.length < 32) b.u8(0)
  const seconds = Math.floor(now.getTime() / 1000)
  b.u16(0).u16(0).u32(seconds).u32(seconds).u32(0).u32(0).u32(0).u32(0)
  b.ascii('BOOK')
    .ascii('MOBI')
    .u32(2 * records.length - 1)
    .u32(0)
    .u16(records.length)
  let offset = 78 + records.length * 8 + 2
  records.forEach((record, i) => {
    b.u32(offset)
      .u8(0)
      .u8((2 * i) >> 16)
      .u16((2 * i) & 0xffff)
    offset += record.length
  })
  b.u16(0)
  return concat([b.done(), ...records])
}
