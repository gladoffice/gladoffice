// SPDX-License-Identifier: Apache-2.0
// A package opened for inspecting and removing hidden data: parts by name, XML parts as
// trees that keep their original text (../xml.ts), relationships, and a save that drops
// what only removed parts used and rebuilds the zip with every other part as it was.
import { unzipSync, zipSync } from 'fflate'
import { entryTimes, repairPackage } from '../index'
import { resolveTarget, type Kind } from '../package'
import { attr, children, parse, serialize, touch, walk, type El } from '../xml'

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const R_STRICT = 'http://purl.oclc.org/ooxml/officeDocument/relationships'

export interface Rel {
  id: string
  /** the relationship type's last segment: `comments`, `vbaProject`, `slide`… */
  type: string
  target: string
  external: boolean
  /** the part an internal target names */
  part: string
}

interface Doc {
  head: string
  root: El
  tail: string
}

/**
 * Elements that exist only to carry a relationship: they go with it (an attribute on any
 * other element goes alone). `commentRel` takes its `ext` with it.
 */
const CARRIERS = new Set([
  'hlinkClick',
  'hlinkHover',
  'hlinkMouseOver',
  'sldId',
  'sld',
  'legacyDrawing',
  'legacyDrawingHF',
  'drawing',
  'externalReference',
  'attachedTemplate',
  'subDoc',
  'commentRel',
  'control',
  'oleObject',
  'tablePart',
  'picture',
])
/** Containers that go when their last child went. */
const EMPTY_GOES = new Set(['externalReferences', 'extLst', 'controls', 'oleObjects'])

export const localName = (el: El) => el.name.slice(el.name.indexOf(':') + 1)
export const relType = (type: string) => type.slice(type.lastIndexOf('/') + 1)

export function removeEl(el: El): void {
  const parent = el.parent
  if (!parent) return
  const i = parent.kids.indexOf(el)
  if (i >= 0) parent.kids.splice(i, 1)
  touch(parent)
}

/** Replace `el` by its children. */
export function unwrap(el: El): void {
  const parent = el.parent
  if (!parent) return
  const i = parent.kids.indexOf(el)
  for (const k of el.kids) if (typeof k !== 'string') k.parent = parent
  parent.kids.splice(i, 1, ...el.kids)
  touch(parent)
}

export function setText(el: El, value: string): void {
  el.kids = [value]
  if (el.open.endsWith('/>')) {
    el.open = el.open.slice(0, -2).trimEnd() + '>'
    el.close = `</${el.open.slice(1).split(/[\s>/]/)[0]}>`
  }
  touch(el)
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const decode = (s: string) =>
  s.replace(/&(amp|lt|gt|quot|apos|#x[0-9a-f]+|#\d+);/gi, (m, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(
          e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)),
        )
      : (ENTITIES[e] ?? m),
  )

/** The text below `el` (character data only), decoded. */
export function textOf(el: El): string {
  let out = ''
  const visit = (e: El) => {
    for (const k of e.kids) {
      if (typeof k !== 'string') visit(k)
      else if (!k.startsWith('<')) out += k
    }
  }
  visit(el)
  return decode(out)
}

/** Remove one attribute (by its local name, any prefix) from an element's open tag. */
export function removeAttr(el: El, name: string): void {
  const before = el.open
  el.open = el.open.replace(new RegExp(`\\s+(?:[\\w.-]+:)?${name}\\s*=\\s*("[^"]*"|'[^']*')`), '')
  if (el.open !== before) touch(el)
}

/** At most 20 items, each at most 60 characters. */
export const short = (items: string[]) =>
  items.slice(0, 20).map((s) => (s.length > 60 ? s.slice(0, 59) + '…' : s))

export class Pkg {
  readonly names: string[]
  private readonly docs = new Map<string, Doc | null>()
  private readonly written = new Map<string, Uint8Array>()
  private readonly removed = new Set<string>()
  private readonly reachedAtOpen: Set<string>
  readonly main: string

  private constructor(
    private readonly bytes: Uint8Array,
    private readonly data: Record<string, Uint8Array>,
  ) {
    this.names = Object.keys(data)
    this.main = this.rels('').find((r) => r.type === 'officeDocument')?.part ?? ''
    this.reachedAtOpen = this.reach()
  }

  /** null when the bytes are not a readable package */
  static open(bytes: Uint8Array): Pkg | null {
    let data: Record<string, Uint8Array>
    try {
      data = unzipSync(bytes)
    } catch {
      return null
    }
    return '[Content_Types].xml' in data ? new Pkg(bytes, data) : null
  }

  has = (name: string) => name in this.data && !this.removed.has(name)
  parts = () => this.names.filter((n) => this.has(n) && !n.endsWith('/'))
  bytesOf = (name: string) => this.written.get(name) ?? this.data[name]

  write(name: string, bytes: Uint8Array): void {
    this.written.set(name, bytes)
  }

  /** The part as a tree that serialises to its own text until changed; null for non-XML. */
  xml(name: string): El | null {
    if (!this.docs.has(name)) {
      const bytes = this.has(name) ? this.bytesOf(name) : undefined
      let doc: Doc | null = null
      if (bytes && bytes[0] !== 0xff && bytes[0] !== 0xfe) {
        const source = new TextDecoder().decode(bytes)
        const parsed = parse(source)
        if (parsed) doc = { ...parsed, tail: source.slice(parsed.root.e) }
      }
      this.docs.set(name, doc)
    }
    return this.docs.get(name)?.root ?? null
  }

  /** Remove a part (and its relationships part). */
  remove(name: string): void {
    if (!this.has(name)) return
    this.removed.add(name)
    const rels = relsName(name)
    if (this.has(rels)) this.removed.add(rels)
  }

  rels(source: string): Rel[] {
    const name = relsName(source)
    const root = this.has(name) ? this.xml(name) : null
    if (!root) return []
    return children(root)
      .filter((r) => r.name.endsWith('Relationship'))
      .map((r) => {
        const target = attr(r, 'Target') ?? ''
        const external = attr(r, 'TargetMode') === 'External'
        return {
          id: attr(r, 'Id') ?? '',
          type: relType(attr(r, 'Type') ?? ''),
          target,
          external,
          part: external ? '' : resolveTarget(name, target),
        }
      })
  }

  /** The relationships of every present part (and the package's own), by source part. */
  allRels(): [source: string, rel: Rel][] {
    const sources = ['', ...this.parts().filter((n) => !n.endsWith('.rels'))]
    return sources.flatMap((s) => this.rels(s).map((r): [string, Rel] => [s, r]))
  }

  /** Targets of `source`'s relationships of `type`. */
  targets(source: string, type: string): string[] {
    return this.rels(source)
      .filter((r) => r.type === type && !r.external && this.has(r.part))
      .map((r) => r.part)
  }

  /**
   * Drop relationship `id` of `source` and what in `source` names it: an element that only
   * carries it goes with it, any other loses the attribute.
   */
  dropRel(source: string, id: string): void {
    const rels = this.xml(relsName(source))
    const rel = rels && children(rels).find((r) => attr(r, 'Id') === id)
    if (rel) removeEl(rel)
    const root =
      source && this.has(source) && /\.(xml|vml)$/i.test(source) ? this.xml(source) : null
    if (!root) return
    for (const el of walk(root)) {
      const prefixes = [...el.scope].filter(([, ns]) => ns === R || ns === R_STRICT).map(([p]) => p)
      for (const p of prefixes) {
        const re = new RegExp(`\\s${p}:([\\w]+)\\s*=\\s*["']${id}["']`)
        if (!re.test(el.open)) continue
        if (CARRIERS.has(localName(el))) {
          const gone = localName(el) === 'commentRel' && el.parent ? el.parent : el
          const parent = gone.parent
          removeEl(gone)
          if (parent && EMPTY_GOES.has(localName(parent)) && !children(parent).length)
            removeEl(parent)
        } else {
          el.open = el.open.replace(re, '')
          touch(el)
        }
      }
    }
  }

  /** Parts reachable from the package's relationships. */
  private reach(): Set<string> {
    const seen = new Set<string>()
    const queue = ['']
    while (queue.length) {
      const source = queue.pop()!
      for (const r of this.rels(source)) {
        if (r.external || seen.has(r.part) || !this.has(r.part)) continue
        seen.add(r.part)
        queue.push(r.part)
      }
    }
    return seen
  }

  private changed(): boolean {
    if (this.written.size || this.removed.size) return true
    for (const doc of this.docs.values()) if (doc?.root.dirty) return true
    return false
  }

  /**
   * Relationships to removed parts are dropped with what names them, and a part that was
   * reachable when the package opened and is not now goes too, until nothing changes.
   */
  private tidy(): void {
    for (let again = true; again;) {
      again = false
      for (const [source, rel] of this.allRels())
        if (!rel.external && !this.has(rel.part) && this.removed.has(rel.part)) {
          this.dropRel(source, rel.id)
          again = true
        }
      const now = this.reach()
      for (const part of this.reachedAtOpen)
        if (this.has(part) && !now.has(part)) {
          this.remove(part)
          again = true
        }
    }
  }

  /** The package rebuilt (the original bytes when nothing changed), then repaired. */
  async save(kind: Kind): Promise<Uint8Array> {
    if (!this.changed()) return this.bytes
    this.tidy()
    // a zip time outside 1980-2099 (a broken writer's) cannot be written back
    const zipTime = (d: Date | undefined) =>
      d && d.getFullYear() >= 1980 && d.getFullYear() <= 2099 ? d : undefined
    const times = new Map([...entryTimes(this.bytes)].filter(([, d]) => zipTime(d)))
    const fallback = times.values().next().value ?? new Date(1980, 0, 1)
    const encoder = new TextEncoder()
    const entries: Record<string, [Uint8Array, { level: 0 | 6; mtime: Date }]> = {}
    for (const n of this.parts()) {
      const doc = this.docs.get(n)
      const content =
        this.written.get(n) ??
        (doc?.root.dirty
          ? encoder.encode(doc.head + serialize(doc.root) + doc.tail)
          : this.data[n]!)
      entries[n] = [
        content,
        { level: /\.(xml|rels|bin|vml)$/i.test(n) ? 6 : 0, mtime: times.get(n) ?? fallback },
      ]
    }
    return repairPackage(zipSync(entries), kind, { convertPicture: null })
  }
}

/** The relationships part of `source` ('' for the package's own). */
export function relsName(source: string): string {
  if (!source) return '_rels/.rels'
  const i = source.lastIndexOf('/')
  return `${source.slice(0, i + 1)}_rels/${source.slice(i + 1)}.rels`
}
