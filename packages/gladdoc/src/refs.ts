// SPDX-License-Identifier: Apache-2.0
// What a .gladdoc's text references (docs/spec/gladdoc.md, Ownership), read only as the decoder
// reads it: the raw fragments its blocks name (`parseBlocks`, `linesToItems`) and the media its
// relationships name (a symbolic relationship attribute of its XML, a line of `rels.txt`).
// Never a scan of text: a sentence that looks like a path or a raw reference names nothing.
// Ownership, the structure check and the encoder use this one reader.
import type { GladdocDocument } from './document'
import { parseBlocks, type Blk } from './gdt'
import { linesToItems } from './inline'
import { dec } from './opc'
import { relAttr } from './symbolic'
import { parseFragment, parseXml, walk, type XEl } from './xml'

/** One reference: the entry it names, the file that names it, and the line there (0: none). */
export interface Reference {
  kind: 'raw' | 'media'
  path: string
  from: string
  line: number
}

/**
 * The raw fragments a `.gdt` part names, as the decoder reads it: a block's `x`, a run's `x`
 * and an `⟦x:…⟧` atom, each hash with the line of the first block naming it. None when the
 * part does not parse (the decoder refuses it; the parse error is the check's).
 */
export function rawNamed(text: string, path: string): Map<string, number> {
  const out = new Map<string, number>()
  const visit = (blocks: Blk[]) => {
    for (const b of blocks) {
      const add = (hash: string) => {
        if (!out.has(hash)) out.set(hash, b.line)
      }
      for (const [key, value] of b.attrs) if (key === 'x' && typeof value === 'string') add(value)
      if (b.content.length)
        for (const item of linesToItems(b.content, { path, line: b.line })) {
          const run = item.st.get('x')
          if (run) add(run)
          if (item.k === 'a' && item.s.startsWith('x:')) add(item.s.slice(2))
        }
      visit(b.kids)
    }
  }
  try {
    visit(parseBlocks(text.split(/\r?\n/), path))
  } catch {
    return new Map()
  }
  return out
}

/** the `.gdt` files the manifest's text and set parts give the decoder */
export function gdtFiles(files: ReadonlyMap<string, Uint8Array>, doc: GladdocDocument): string[] {
  const out: string[] = []
  for (const m of doc.parts) {
    if (m.kind === 'text' && m.file) out.push(m.file)
    if (m.kind === 'set' && m.dir)
      out.push(...[...files.keys()].filter((f) => f.startsWith(`${m.dir}/`) && f.endsWith('.gdt')))
  }
  return out
}

/** an internal relationship's target, from a symbolic attribute value (`@image:media/…`) */
function internalTarget(value: string): string | undefined {
  if (!value.startsWith('@')) return undefined
  const colon = value.indexOf(':')
  const bang = value.indexOf('!')
  if (colon < 0 || (bang >= 0 && bang < colon)) return undefined
  return value.slice(colon + 1)
}

/**
 * The media an XML tree's relationship attributes name: those in the relationships namespace,
 * and in a raw fragment, which declares none, the `r:` ones the part around it binds. Never
 * `descr`, `title` or other text that looks like a reference.
 */
function mediaOf(roots: XEl[], fragment: boolean, add: (target: string) => void) {
  for (const root of roots) {
    const isRel = relAttr(root)
    walk(root, (e) => {
      for (const [name, value] of e.attrs) {
        if (!isRel(name) && !(fragment && name.startsWith('r:'))) continue
        const target = internalTarget(value)
        if (target?.startsWith('media/')) add(target)
      }
    })
  }
}

/**
 * Every reference of the package's text, as the decoder reads it: the raw fragments of its
 * `.gdt` parts, then the media named by the relationships of its XML (each xml part's file and
 * entities, each raw fragment named) and of `rels.txt`. A file that does not parse names
 * nothing (the check says why).
 */
export function referencesOf(
  files: ReadonlyMap<string, Uint8Array>,
  doc: GladdocDocument,
): Reference[] {
  const out: Reference[] = []
  const xml: [string, boolean][] = []
  for (const from of gdtFiles(files, doc)) {
    const bytes = files.get(from)
    if (!bytes) continue
    for (const [hash, line] of rawNamed(dec(bytes), from)) {
      const path = `raw/${hash}.xml`
      out.push({ kind: 'raw', path, from, line })
      xml.push([path, true])
    }
  }
  for (const m of doc.parts) {
    if (m.kind !== 'xml') continue
    if (m.file) xml.push([m.file, false])
    if (m.entities)
      for (const f of files.keys())
        if (f.startsWith(`${m.entities}/`) && f.endsWith('.xml')) xml.push([f, false])
  }
  const done = new Set<string>()
  for (const [from, fragment] of xml) {
    const bytes = files.get(from)
    if (!bytes || done.has(from)) continue
    done.add(from)
    try {
      const source = dec(bytes)
      const roots = fragment ? parseFragment(source, from) : [parseXml(source, from)]
      mediaOf(roots, fragment, (path) => out.push({ kind: 'media', path, from, line: 0 }))
    } catch {
      // a fragment or part that does not parse names nothing
    }
  }
  const rels = files.get('rels.txt')
  if (rels)
    for (const line of dec(rels).split('\n')) {
      const [, , target = '', ext] = line.split('\t')
      if (ext !== 'ext' && target.startsWith('media/'))
        out.push({ kind: 'media', path: target, from: 'rels.txt', line: 0 })
    }
  return out
}
