// SPDX-License-Identifier: Apache-2.0
// What a .gladdoc's text references (docs/spec/gladdoc.md, Ownership), read only as the decoder
// reads it: the raw fragments its blocks name (`parseBlocks`, `linesToItems`) and the media its
// relationships name (a symbolic relationship attribute of its XML, a line of `rels.txt`).
// Never a scan of text: a sentence that looks like a path or a raw reference names nothing.
// Ownership, the structure check and the encoder use this one reader.
import type { GladdocDocument, PartMeta } from './document'
import type { GladdocIssue } from './errors'
import { CONTAINERS, containerAttrs, parseBlocks, type Blk } from './gdt'
import { linesToItems } from './inline'
import { KNOWN_NAMESPACES } from './known'
import { SET_PARTS } from './load'
import { dec } from './opc'
import { inMainTree, nsScope, walkRels, type NsScope } from './symbolic'
import { attr, el, kidsEl, parseFragment, parseXml, walk, type XEl } from './xml'

/** One reference: the entry it names, the file that names it, and the line there (0: none). */
interface Reference {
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
  return new Map([...rawNamedIn(text, path, new Map())].map(([hash, at]) => [hash, at.line]))
}

/**
 * `rawNamed`, each hash also with the declarations in scope where it is named: `around`, the
 * part root's, then those of the containers it sits in, as the decoder writes them.
 */
function rawNamedIn(
  text: string,
  path: string,
  around: NsScope,
): Map<string, { line: number; scopes: Set<NsScope> }> {
  const out = new Map<string, { line: number; scopes: Set<NsScope> }>()
  const visit = (blocks: Blk[], outer: NsScope) => {
    for (const b of blocks) {
      const scope = CONTAINERS.has(b.kind) ? nsScope(containerAttrs(b), outer) : outer
      const add = (hash: string) => {
        const at = out.get(hash)
        if (at) at.scopes.add(scope)
        else out.set(hash, { line: b.line, scopes: new Set([scope]) })
      }
      for (const [key, value] of b.attrs) if (key === 'x' && typeof value === 'string') add(value)
      if (b.content.length)
        for (const item of linesToItems(b.content, { path, line: b.line })) {
          const run = item.st.get('x')
          if (run) add(run)
          if (item.k === 'a' && item.s.startsWith('x:')) add(item.s.slice(2))
        }
      visit(b.kids, scope)
    }
  }
  try {
    visit(parseBlocks(text.split(/\r?\n/), path), around)
  } catch {
    return new Map()
  }
  return out
}

/** the `.gdt` files a text or set part gives the decoder */
function gdtOf(files: ReadonlyMap<string, Uint8Array>, m: PartMeta): string[] {
  if (m.kind === 'text' && m.file) return [m.file]
  if (m.kind === 'set' && m.dir)
    return [...files.keys()].filter((f) => f.startsWith(`${m.dir}/`) && f.endsWith('.gdt'))
  return []
}

/** the `.gdt` files the manifest's text and set parts give the decoder */
export function gdtFiles(files: ReadonlyMap<string, Uint8Array>, doc: GladdocDocument): string[] {
  return doc.parts.flatMap((m) => gdtOf(files, m))
}

/** around a part's root: Word's own prefixes, which the decoder declares where nothing does */
const WORD_SCOPE: NsScope = new Map(Object.entries(KNOWN_NAMESPACES))

/** an internal relationship's target, from a symbolic attribute value (`@image:media/…`) */
function internalTarget(value: string): string | undefined {
  if (!value.startsWith('@')) return undefined
  const colon = value.indexOf(':')
  const bang = value.indexOf('!')
  if (colon < 0 || (bang >= 0 && bang < colon)) return undefined
  return value.slice(colon + 1)
}

/**
 * The media an XML tree's relationship attributes name: those whose prefix the declarations in
 * scope (`outer`: the part's around a raw fragment or an entity) bind to the relationships
 * namespace, as the decoder resolves them. Never `descr`, `title` or other text.
 */
function mediaOf(roots: XEl[], outer: NsScope, add: (target: string) => void) {
  for (const root of roots)
    walkRels(
      root,
      (e, isRel) => {
        for (const [name, value] of e.attrs) {
          if (!isRel(name)) continue
          const target = internalTarget(value)
          if (target?.startsWith('media/')) add(target)
        }
      },
      outer,
    )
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
  // each file with the declarations around it: a fragment's are those of the part it joins
  const xml: [from: string, fragment: boolean, outer: NsScope][] = []
  const parse = (from: string, fragment: boolean): XEl[] | undefined => {
    const bytes = files.get(from)
    if (!bytes) return undefined
    try {
      return fragment ? parseFragment(dec(bytes), from) : [parseXml(dec(bytes), from)]
    } catch {
      return undefined // a fragment or part that does not parse names nothing
    }
  }
  for (const m of doc.parts) {
    if (m.kind === 'xml') {
      const root = m.file && m.entities ? parse(m.file, false)?.[0] : undefined
      if (m.file) xml.push([m.file, false, WORD_SCOPE])
      const around = root ? nsScope(root.attrs, WORD_SCOPE) : WORD_SCOPE
      if (m.entities)
        for (const f of files.keys())
          if (f.startsWith(`${m.entities}/`) && f.endsWith('.xml')) xml.push([f, false, around])
      continue
    }
    const around = nsScope(m.root?.attrs ?? [], WORD_SCOPE)
    for (const from of gdtOf(files, m)) {
      const bytes = files.get(from)
      if (!bytes) continue
      for (const [hash, { line, scopes }] of rawNamedIn(dec(bytes), from, around)) {
        const path = `raw/${hash}.xml`
        out.push({ kind: 'raw', path, from, line })
        for (const scope of scopes) xml.push([path, true, scope])
      }
    }
  }
  // each file once per set of declarations in scope, by their content (equal ones, once)
  const done = new Map<string, Set<string>>()
  for (const [from, fragment, outer] of xml) {
    const key = [...outer]
      .map(([prefix, uri]) => `${prefix}=${uri}`)
      .sort()
      .join('\n')
    const seen = done.get(from) ?? new Set()
    if (seen.has(key)) continue
    done.set(from, seen.add(key))
    const roots = parse(from, fragment)
    if (roots) mediaOf(roots, outer, (path) => out.push({ kind: 'media', path, from, line: 0 }))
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

const REF_TAGS: [refs: string[], dir: keyof typeof SET_PARTS, kind: string, atoms: string[]][] = [
  [
    ['w:commentRangeStart', 'w:commentRangeEnd', 'w:commentReference'],
    'comments',
    'comment',
    ['cm', '/cm', 'cr'],
  ],
  [['w:footnoteReference'], 'footnotes', 'footnote', ['fn']],
  [['w:endnoteReference'], 'endnotes', 'endnote', ['en']],
]

/**
 * Each comment, footnote or endnote the decoded parts (`parts`, symbols not yet numbered) refer
 * to and do not hold: a merge that kept a reference and took its file away. A warning, not an
 * error: Word files carry orphan comment ranges, and the reader still writes the reference.
 * Its file and line are those of the first reference atom (`⟦fn:id⟧`); one inside a raw
 * fragment has the part's file and no line.
 */
export function danglingRefs(
  parts: ReadonlyMap<string, XEl>,
  doc: GladdocDocument,
  files: ReadonlyMap<string, Uint8Array>,
): GladdocIssue[] {
  const issues: GladdocIssue[] = []
  const where = (part: string, id: string, atoms: string[]): { path: string; line?: number } => {
    const m = doc.parts.find((p) => p.part === part)
    const candidates = m ? gdtOf(files, m) : []
    const marks = atoms.map((a) => `⟦${a}:${id}⟧`)
    for (const path of candidates) {
      const line = dec(files.get(path)!)
        .split('\n')
        .findIndex((l) => marks.some((k) => l.includes(k)))
      if (line >= 0) return { path, line: line + 1 }
    }
    return { path: candidates[0] ?? m?.file ?? part }
  }
  for (const [tags, dir, kind, atoms] of REF_TAGS) {
    const held = new Set(
      kidsEl(parts.get(SET_PARTS[dir].part) ?? el('x')).map((e) => attr(e, 'w:id')),
    )
    const seen = new Set<string>()
    for (const [part, root] of parts)
      if (inMainTree(part))
        walk(root, (e) => {
          const id = tags.includes(e.name) ? attr(e, 'w:id') : undefined
          if (id === undefined || held.has(id) || seen.has(id)) return
          seen.add(id)
          issues.push({
            code: 'dangling-ref',
            severity: 'warning',
            ...where(part, id, atoms),
            message: `the text refers to ${kind} ${id}, which has no file ${dir}/${id}.gdt (a merge may have removed it): remove the reference or restore the ${kind}`,
          })
        })
  }
  return issues
}
