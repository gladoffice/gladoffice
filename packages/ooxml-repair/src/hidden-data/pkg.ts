// SPDX-License-Identifier: Apache-2.0
// A package opened for inspecting and removing hidden data: parts by name, XML parts as
// trees that keep their original text (../xml.ts), relationships, and a save that drops
// what only removed parts used and rebuilds the zip with every other part as it was.
import { unzipSync, zipSync } from 'fflate'
import { repairPackage } from '../index'
import { entryTimes } from '../zip'
import { dropContentLists } from '../old-content'
import { relType } from '../opc'
import { resolveTarget, type Kind } from '../package'
import { attr, children, localName, parse, removeEl, serialize, touch, walk, type El } from '../xml'
import { itemText, type HiddenItem } from './types'

const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const R_STRICT = 'http://purl.oclc.org/ooxml/officeDocument/relationships'

interface Rel {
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
  utf16: boolean
}

/**
 * Relationship types that an element of their own part names by its id (`r:embed`, `r:id`,
 * `o:relid`): when no attribute of a changed part names one any more, its content went (an
 * accepted deletion's picture, a cleared cell's hyperlink), so it goes too. Not
 * `diagramDrawing`: the diagram data part names it, not the part holding the relationship.
 */
const NAMED_BY_ID = new Set([
  'image',
  'oleObject',
  'package',
  'hyperlink',
  'chart',
  'diagramData',
  'diagramLayout',
  'diagramQuickStyle',
  'diagramColors',
  'video',
  'audio',
  'media',
  'control',
  'subDocument',
  'aFChunk',
])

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

export { decode, localName, removeEl, textOf } from '../xml'

/** Replace `el` by its children. */
export function unwrap(el: El): void {
  const parent = el.parent
  if (!parent) return
  const i = parent.kids.indexOf(el)
  for (const k of el.kids) if (typeof k !== 'string') k.parent = parent
  parent.kids.splice(i, 1, ...el.kids)
  touch(parent)
}

/** At most 20 items, each at most 60 characters as the CLI prints it, its label counted. */
export const short = (items: HiddenItem[]) =>
  items.slice(0, 20).map((item) => {
    const room = 60 - (itemText(item).length - item.text.length)
    return item.text.length > room ? { ...item, text: item.text.slice(0, room - 1) + '…' } : item
  })

const CONTENT_TYPES = '[Content_Types].xml'

export class Pkg {
  readonly names: string[]
  private readonly docs = new Map<string, Doc | null>()
  private readonly written = new Map<string, Uint8Array>()
  private readonly removed = new Set<string>()
  private readonly reachedAtOpen: Set<string>
  /** the entries by their names in small letters */
  private readonly folded: Map<string, string>
  readonly main: string

  private constructor(
    private readonly bytes: Uint8Array,
    private readonly data: Record<string, Uint8Array>,
  ) {
    this.names = Object.keys(data)
    this.folded = new Map(this.names.map((name) => [name.toLowerCase(), name]))
    this.main = this.rels('').find((r) => r.type === 'officeDocument')?.part ?? ''
    this.reachedAtOpen = this.reach()
  }

  static open(bytes: Uint8Array, data: Record<string, Uint8Array> = unzipSync(bytes)): Pkg {
    const types = Object.keys(data).find(
      (name) => name.toLowerCase() === CONTENT_TYPES.toLowerCase(),
    )
    if (!types)
      throw new Error('Cannot read the Office package. Re-save the file in Office and try again.')
    if (types === CONTENT_TYPES) return new Pkg(bytes, data)
    // the repair of the result asks for it by its standard name
    const { [types]: content, ...rest } = data
    return new Pkg(bytes, { [CONTENT_TYPES]: content!, ...rest })
  }

  /** The entry a part's name means: Office takes a name in any letter case, and so do we, or a
   * comment in a part spelled otherwise than its relationship would be passed over. */
  private stored = (name: string) =>
    name in this.data ? name : (this.folded.get(name.toLowerCase()) ?? name)
  /** The relationships part of `source` ('' for the package's own). */
  private relsOf = (source: string) => this.stored(relsName(source))

  has = (name: string) => name in this.data && !this.removed.has(name)
  parts = () => this.names.filter((n) => this.has(n) && !n.endsWith('/'))
  bytesOf = (name: string) => this.written.get(name) ?? this.data[name]

  write(name: string, bytes: Uint8Array): void {
    this.written.set(name, bytes)
  }

  /** Add a part the package lacks; its tree (`xml`) can then be changed like any other. */
  add(name: string, bytes: Uint8Array): void {
    if (name in this.data) return
    this.data[name] = bytes
    this.names.push(name)
    this.docs.delete(name)
    this.added = true
  }
  private added = false

  /** The part as a tree that serialises to its own text until changed; null for non-XML. */
  xml(name: string): El | null {
    if (!this.docs.has(name)) {
      const bytes = this.has(name) ? this.bytesOf(name) : undefined
      let doc: Doc | null = null
      if (bytes) {
        const utf16 =
          bytes[0] === 0xff && bytes[1] === 0xfe
            ? 'utf-16le'
            : bytes[0] === 0xfe && bytes[1] === 0xff
              ? 'utf-16be'
              : undefined
        const source = new TextDecoder(utf16 ?? 'utf-8').decode(bytes)
        const parsed = parse(source)
        if (parsed) doc = { ...parsed, tail: source.slice(parsed.root.e), utf16: !!utf16 }
      }
      this.docs.set(name, doc)
    }
    return this.docs.get(name)?.root ?? null
  }

  /** Remove a part (and its relationships part). */
  remove(name: string): void {
    if (!this.has(name)) return
    this.removed.add(name)
    const rels = this.relsOf(name)
    if (this.has(rels)) this.removed.add(rels)
  }

  rels(source: string): Rel[] {
    const name = this.relsOf(source)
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
          part: external ? '' : this.stored(resolveTarget(relsName(source), target)),
        }
      })
  }

  /** The relationships of every present part (and the package's own), by source part. */
  allRels(): [source: string, rel: Rel][] {
    const sources = ['', ...this.parts().filter((n) => !/\.rels$/i.test(n))]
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
    const rels = this.xml(this.relsOf(source))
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
    if (this.added || this.written.size || this.removed.size) return true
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

  /** Drop the id-named relationships of `source` (its text `text`) that nothing in it names. */
  private dropUnnamed(source: string, text: string): void {
    const named = new Set([...text.matchAll(/=\s*(["'])(.*?)\1/g)].map((m) => m[2]))
    for (const r of this.rels(source))
      if (NAMED_BY_ID.has(r.type) && !named.has(r.id)) this.dropRel(source, r.id)
    // a diagram's drawing is named by its data part (`dsp:dataModelExt relId`)
    const data = this.rels(source)
      .filter((r) => r.type === 'diagramData' && this.has(r.part))
      .map((r) => {
        const root = this.xml(r.part)
        return root ? serialize(root) : ''
      })
      .join('')
    for (const r of this.rels(source))
      if (r.type === 'diagramDrawing' && !data.includes(`"${r.id}"`)) this.dropRel(source, r.id)
  }

  /** The package rebuilt (the original bytes when nothing changed), then repaired. */
  async save(kind: Kind): Promise<Uint8Array> {
    if (!this.changed()) return this.bytes
    for (const [name, doc] of [...this.docs])
      if (doc?.root.dirty && this.has(name) && !/\.rels$/i.test(name))
        this.dropUnnamed(name, serialize(doc.root))
    for (const [name, bytes] of [...this.written])
      if (this.has(name) && /\.(xml|vml)$/i.test(name))
        this.dropUnnamed(name, new TextDecoder().decode(bytes))
    // a picture of the first page as last saved, and the lists of its titles and links: they
    // can show what was just removed
    for (const part of this.targets('', 'thumbnail')) this.remove(part)
    const app = this.xml(this.targets('', 'extended-properties')[0] ?? '')
    if (app) dropContentLists(app)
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
          ? encoder.encode(
              (doc.utf16
                ? doc.head.replace(/(encoding\s*=\s*["'])UTF-16(?:LE|BE)?(["'])/i, '$1UTF-8$2')
                : doc.head) +
                serialize(doc.root) +
                doc.tail,
            )
          : this.data[n]!)
      entries[n] = [
        content,
        {
          level: /\.(xml|rels|bin|vml|emf|wmf|bmp)$/i.test(n) ? 6 : 0,
          mtime: times.get(n) ?? fallback,
        },
      ]
    }
    return repairPackage(zipSync(entries), kind, { convertPicture: null, input: null })
  }
}

function relsName(source: string): string {
  if (!source) return '_rels/.rels'
  const i = source.lastIndexOf('/')
  return `${source.slice(0, i + 1)}_rels/${source.slice(i + 1)}.rels`
}
