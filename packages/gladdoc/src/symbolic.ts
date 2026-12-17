// SPDX-License-Identifier: Apache-2.0
// docx <-> "symbolic" docx: every document-global sequential number (numId, abstractNumId,
// comment, footnote and endnote ids, relationship ids, bookmark, drawing and revision ids) is
// replaced by a stable symbol on the way in and allocated again on the way out, so two
// branches that both add "number 7" never collide. Noise (rsid*, w14:textId, proofErr, ...)
// is dropped.
import { XID_HINT } from './gdt'
import { hexId, randomHexId, resolveTarget, type Rel } from './opc'
import { attr, delAttr, kidsEl, setAttr, textOf, walk, type XEl } from './xml'

const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

const REV_TAGS = new Set([
  'w:ins',
  'w:del',
  'w:moveFrom',
  'w:moveTo',
  'w:moveFromRangeStart',
  'w:moveFromRangeEnd',
  'w:moveToRangeStart',
  'w:moveToRangeEnd',
  'w:rPrChange',
  'w:pPrChange',
  'w:sectPrChange',
  'w:tblPrChange',
  'w:tblGridChange',
  'w:trPrChange',
  'w:tcPrChange',
  'w:numberingChange',
  'w:cellIns',
  'w:cellDel',
  'w:cellMerge',
])
const NOISE_ATTR = /^(w:rsid\w*|w14:textId)$/
const NOISE_EL = new Set(['w:proofErr', 'w:lastRenderedPageBreak', 'w:rsids'])

export function stripNoise(n: XEl): void {
  n.attrs = n.attrs.filter(
    ([k]) => !NOISE_ATTR.test(k) && !(k === 'w14:paraId' && n.name !== 'w:p'),
  )
  n.kids = n.kids.filter((k) => !(k.t === 'el' && NOISE_EL.has(k.name)))
  for (const k of n.kids) if (k.t === 'el') stripNoise(k)
}

/** Symbols of the previous version's numbering, by definition, so a save keeps them. */
type NumPool = Map<string, string[]>
const absKey = (a: XEl) => 'a|' + JSON.stringify(a.kids)
const numKey = (absDef: string, n: XEl) =>
  'n|' + absDef + JSON.stringify(kidsEl(n).filter((k) => k.name !== 'w:abstractNumId'))
const absIdOf = (n: XEl) => {
  const a = kidsEl(n).find((k) => k.name === 'w:abstractNumId')
  return a ? (attr(a, 'w:val') ?? '') : ''
}

export function numPoolOf(defs: XEl[]): NumPool {
  const pool: NumPool = new Map()
  const abs = new Map<string, string>()
  const add = (key: string, id: string) => pool.set(key, [...(pool.get(key) ?? []), id])
  for (const a of defs.filter((d) => d.name === 'w:abstractNum')) {
    const id = attr(a, 'w:abstractNumId') ?? ''
    abs.set(id, absKey(a))
    add(absKey(a), id)
  }
  for (const n of defs.filter((d) => d.name === 'w:num'))
    add(numKey(abs.get(absIdOf(n)) ?? '', n), attr(n, 'w:numId') ?? '')
  return pool
}

interface SymCtx {
  num: Map<string, string>
  abs: Map<string, string>
  cm: Map<string, string>
  fn: Map<string, string>
  en: Map<string, string>
}

const localEls = (root: XEl, name: string) => {
  const out: XEl[] = []
  walk(root, (e) => {
    if (e.name === name) out.push(e)
  })
  return out
}

/**
 * Which blocks use which list instance: in the previous version by symbol, in this docx by
 * numId (keys: `id:` a block id, `t:` a paragraph's text). An editor may renumber instances on save; two
 * instances of one definition are told apart by the paragraphs that use them.
 */
interface NumUsage {
  previous: Map<string, Set<string>>
  current: Map<string, Set<string>>
}

/** a paragraph's text with spaces collapsed: how a list item is recognised across saves */
export const plainKey = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** numId -> its paragraphs (`id:` their w14:paraId, `t:` their text) */
export function numUsageOf(root: XEl | undefined): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>()
  if (root)
    walk(root, (e) => {
      if (e.name !== 'w:p') return
      const pid = attr(e, 'w14:paraId')?.toLowerCase()
      const ppr = kidsEl(e).find((k) => k.name === 'w:pPr')
      const np = ppr && kidsEl(ppr).find((k) => k.name === 'w:numPr')
      const nid = np && kidsEl(np).find((k) => k.name === 'w:numId')
      const v = nid && attr(nid, 'w:val')
      if (!v) return
      const keys = out.get(v) ?? new Set()
      if (pid) keys.add('id:' + pid)
      keys.add('t:' + plainKey(textOf(e)))
      out.set(v, keys)
    })
  return out
}

/** how a comment (by author and time) or a note (by its text) is recognised */
export const noteKey = (tag: string, f: XEl): string =>
  tag === 'w:comment'
    ? `${tag}|${attr(f, 'w:author') ?? ''}|${attr(f, 'w:date') ?? ''}`
    : `${tag}|${textOf(f).slice(0, 200)}`

/** A previous version's notes, `[id, noteKey]`, in the order its body refers to them. */
export type NotePool = [id: string, key: string][]

/**
 * Symbols for one docx. A numbering definition the previous version had keeps its symbol; a
 * new one gets a fresh random symbol when there is a previous version (so two branches that
 * each create a list never share one), else one derived from its content (two people
 * importing the same docx get the same symbols). Comments are named by author and time,
 * notes by their text; with a previous version (`notes`: its notes, and the body that refers
 * to the current ones) a note keeps the id it had there, or the id its text derives when the
 * previous version has it, or, its text edited, the id of the note it replaces in place
 * (`byPlace`); a new one gets a random one, as a list does.
 */
export function buildCtx(
  parts: Map<string, XEl>,
  pool?: NumPool,
  usage?: NumUsage,
  notes?: { previous: NotePool; body: XEl | undefined },
): SymCtx {
  const ctx: SymCtx = {
    num: new Map(),
    abs: new Map(),
    cm: new Map(),
    fn: new Map(),
    en: new Map(),
  }
  const numbering = parts.get('word/numbering.xml')
  if (numbering) {
    const seen = new Map<string, number>()
    const taken = new Set<string>()
    const sym = (prefix: string, key: string, numId?: string) => {
      const free = pool?.get(key)?.filter((x) => !taken.has(x)) ?? []
      const mine = numId === undefined ? undefined : usage?.current.get(numId)
      const overlap = (x: string) => {
        let n = 0
        for (const id of usage?.previous.get(x) ?? []) if (mine?.has(id)) n++
        return n
      }
      const hit =
        free.length > 1 && mine ? free.reduce((a, b) => (overlap(b) > overlap(a) ? b : a)) : free[0]
      if (hit) {
        taken.add(hit)
        return hit
      }
      let id: string
      if (pool && pool.size) {
        do id = prefix + randomHexId().slice(1)
        while (taken.has(id))
      } else {
        const c = seen.get(key) ?? 0
        seen.set(key, c + 1)
        id = prefix + hexId(key + '#' + c).slice(1)
        while (taken.has(id)) id = prefix + hexId(id + '+').slice(1)
      }
      taken.add(id)
      return id
    }
    const absDef = new Map<string, string>()
    for (const a of localEls(numbering, 'w:abstractNum')) {
      const id = attr(a, 'w:abstractNumId') ?? ''
      ctx.abs.set(id, sym('a', absKey(a)))
      absDef.set(id, absKey(a))
    }
    for (const n of localEls(numbering, 'w:num')) {
      const absId = absIdOf(n)
      ctx.num.set(
        attr(n, 'w:numId') ?? '',
        sym('n', numKey(absDef.get(absId) ?? absId, n), attr(n, 'w:numId')),
      )
    }
  }
  const previousNoteIds = new Set(notes?.previous.map(([id]) => id))
  const byKey = new Map<string, string[]>()
  for (const [id, key] of notes?.previous ?? []) byKey.set(key, [...(byKey.get(key) ?? []), id])
  const ids = (part: string, tag: string, map: Map<string, string>) => {
    const r = parts.get(part)
    if (!r) return
    const dup = new Map<string, number>()
    const taken = new Set<string>()
    const pending: string[] = []
    for (const f of localEls(r, tag)) {
      // separators keep their integer ids
      if (attr(f, 'w:type')) continue
      const key = noteKey(tag, f)
      const n = dup.get(key) ?? 0
      dup.set(key, n + 1)
      let id: string | undefined = hexId(key + '#' + n)
      if (notes && tag !== 'w:comment') {
        // a note of the previous version keeps its id (by its decoded text, or by the id its
        // text derives, should the decoded text read otherwise); a new one gets a random id,
        // so two branches that each add the same "Ibid." add two notes
        const derived = id
        id = byKey.get(key)?.find((x) => !taken.has(x))
        if (id === undefined && previousNoteIds.has(derived) && !taken.has(derived)) id = derived
        if (id === undefined) {
          pending.push(attr(f, 'w:id') ?? '')
          continue
        }
      }
      taken.add(id)
      map.set(attr(f, 'w:id') ?? '', id)
    }
    if (!pending.length) return
    const previous = notes!.previous.filter(([, k]) => k.startsWith(tag + '|')).map(([id]) => id)
    const placed = byPlace(referenceOrder(notes!.body, tag + 'Reference'), map, previous, taken)
    for (const w of pending) {
      let id = placed.get(w)
      while (id === undefined || taken.has(id)) id = randomHexId()
      taken.add(id)
      map.set(w, id)
    }
  }
  ids('word/comments.xml', 'w:comment', ctx.cm)
  ids('word/footnotes.xml', 'w:footnote', ctx.fn)
  ids('word/endnotes.xml', 'w:endnote', ctx.en)
  return ctx
}

/** the integer ids the body's references (`w:footnoteReference`) name, in order, each once */
function referenceOrder(body: XEl | undefined, refTag: string): string[] {
  const out = new Set<string>()
  if (body)
    walk(body, (e) => {
      if (e.name === refTag && attr(e, 'w:id') !== undefined) out.add(attr(e, 'w:id')!)
    })
  return [...out]
}

/**
 * Notes with no previous id by their text, placed: the only such note between two notes that
 * kept their ids (`assigned`, in the body's reference `order`) takes the id of the only previous
 * note between those two that no note took, as an edit of one note's text leaves them.
 */
function byPlace(
  order: string[],
  assigned: Map<string, string>,
  previous: string[],
  taken: Set<string>,
): Map<string, string> {
  const at = new Map(previous.map((id, i) => [id, i]))
  const out = new Map<string, string>()
  let gap: string[] = []
  let lo = -1
  const close = (hi: number) => {
    const free = lo < hi ? previous.slice(lo + 1, hi).filter((x) => !taken.has(x)) : []
    if (gap.length === 1 && free.length === 1) out.set(gap[0]!, free[0]!)
    gap = []
  }
  for (const w of order) {
    const id = assigned.get(w)
    if (id === undefined) gap.push(w)
    else if (at.has(id)) {
      close(at.get(id)!)
      lo = at.get(id)!
    }
  }
  close(previous.length)
  return out
}

export interface RelSink {
  refs: Set<string>
  short: (type: string) => string
}

/** the relationships namespace, transitional and strict */
const RNS_ALL = new Set([RNS, 'http://purl.oclc.org/ooxml/officeDocument/relationships'])
/** prefix -> namespace, as declared in scope */
export type NsScope = ReadonlyMap<string, string>

/** the scope inside an element with `attrs`, around which `outer` is in scope */
export function nsScope(attrs: [string, string][], outer: NsScope): NsScope {
  if (!attrs.some(([k]) => k.startsWith('xmlns:'))) return outer
  const own = new Map(outer)
  for (const [k, v] of attrs) if (k.startsWith('xmlns:')) own.set(k.slice(6), v)
  return own
}

/**
 * `walk`, with a test for the element's attributes in the relationships namespace: their prefix
 * bound to it by the declarations in scope there (`outer`: those around `root`).
 */
export function walkRels(
  root: XEl,
  f: (e: XEl, isRel: (name: string) => boolean) => void,
  outer: NsScope = new Map(),
): void {
  const tests = new Map<NsScope, (name: string) => boolean>()
  const visit = (e: XEl, around: NsScope) => {
    const scope = nsScope(e.attrs, around)
    let isRel = tests.get(scope)
    if (!isRel) {
      isRel = (name) => {
        const i = name.indexOf(':')
        return i > 0 && RNS_ALL.has(scope.get(name.slice(0, i)) ?? '')
      }
      tests.set(scope, isRel)
    }
    f(e, isRel)
    for (const k of e.kids) if (k.t === 'el') visit(k, scope)
  }
  visit(root, outer)
}

const ID_MAPS: [names: string[], key: keyof SymCtx][] = [
  [['w:commentRangeStart', 'w:commentRangeEnd', 'w:commentReference', 'w:comment'], 'cm'],
  [['w:footnoteReference', 'w:footnote'], 'fn'],
  [['w:endnoteReference', 'w:endnote'], 'en'],
]

/** docx tree -> symbolic tree (in place). */
export function normalize(
  root: XEl,
  owner: string,
  ctx: SymCtx,
  rels: Rel[],
  media: Map<string, string>,
  sink: RelSink,
): void {
  const scoped = inMainTree(owner)
  const byId = new Map(rels.map((r) => [r.id, r]))
  const bmNames = new Map<string, string>()
  const moveNames = new Map<string, string>()
  walk(root, (e) => {
    if (e.name === 'w:bookmarkStart') bmNames.set(attr(e, 'w:id') ?? '', attr(e, 'w:name') ?? '')
    const move = MOVE_START[e.name]
    const name = move && attr(e, 'w:name')
    if (name) moveNames.set(`${move}|${attr(e, 'w:id') ?? ''}`, name)
  })
  walkRels(root, (e, isRel) => {
    for (const a of e.attrs) {
      if (!isRel(a[0])) continue
      const r = byId.get(a[1])
      if (!r) continue
      sink.refs.add(r.id)
      if (r.external) a[1] = `@${sink.short(r.type)}!${r.target}`
      else {
        const abs = resolveTarget(owner, r.target)
        a[1] = `@${sink.short(r.type)}:${media.get(abs) ?? abs}`
      }
    }
    if (scoped) mapIds(e, ctx, root.name)
    if (e.name === 'w:bookmarkStart') delAttr(e, 'w:id')
    if (e.name === 'w:bookmarkEnd') {
      const nm = bmNames.get(attr(e, 'w:id') ?? '')
      if (nm !== undefined) {
        delAttr(e, 'w:id')
        e.attrs.push(['w:name', nm])
      }
    }
    if (e.name === 'wp:docPr') delAttr(e, 'id')
    // a move range's end names its start, as a bookmark's end does, so the pair keeps one id
    const end = MOVE_END[e.name]
    const moveName = end && moveNames.get(`${end}|${attr(e, 'w:id') ?? ''}`)
    if (REV_TAGS.has(e.name)) delAttr(e, 'w:id')
    if (moveName) e.attrs.push(['w:name', moveName])
  })
}

/** a tracked move's range starts and ends, by the kind of move they bound */
const MOVE_START: Record<string, string> = {
  'w:moveFromRangeStart': 'from',
  'w:moveToRangeStart': 'to',
}
const MOVE_END: Record<string, string> = {
  'w:moveFromRangeEnd': 'from',
  'w:moveToRangeEnd': 'to',
}

/** the containers of comments and notes are named only in their own parts (settings refer to separators) */
const CONTAINER_ROOTS = new Set(['w:comments', 'w:footnotes', 'w:endnotes'])
/** the glossary document has numbering and notes of its own: its numbers are left as they are */
export const inMainTree = (owner: string): boolean => !owner.startsWith('word/glossary/')

function mapIds(e: XEl, ctx: SymCtx, rootName: string) {
  mapNumbering(e, ctx)
  for (const [names, key] of ID_MAPS) {
    if (!names.includes(e.name)) continue
    const container = e.name === 'w:comment' || e.name === 'w:footnote' || e.name === 'w:endnote'
    if (container && !CONTAINER_ROOTS.has(rootName)) continue
    const v = attr(e, 'w:id')
    const s = v === undefined ? undefined : ctx[key].get(v)
    if (s !== undefined) setAttr(e, 'w:id', s)
  }
}

function mapNumbering(e: XEl, ctx: { num: Map<string, string>; abs: Map<string, string> }) {
  if (e.name === 'w:num') {
    const v = attr(e, 'w:numId')
    if (v !== undefined && ctx.num.has(v)) setAttr(e, 'w:numId', ctx.num.get(v)!)
  }
  if (e.name === 'w:abstractNum') {
    const v = attr(e, 'w:abstractNumId')
    if (v !== undefined && ctx.abs.has(v)) setAttr(e, 'w:abstractNumId', ctx.abs.get(v)!)
  }
  if (e.name === 'w:numId' || e.name === 'w:abstractNumId') {
    const m = e.name === 'w:numId' ? ctx.num : ctx.abs
    const v = attr(e, 'w:val')
    if (v !== undefined && m.has(v)) setAttr(e, 'w:val', m.get(v)!)
  }
}

interface OutCtx extends SymCtx {
  counter: { n: number }
}

/**
 * Integers for the symbols: numbering in file order, comments and notes in the order the
 * document first refers to them (Word's own order), unreferenced ones last.
 */
export function buildOutCtx(parts: Map<string, XEl>, main: string): OutCtx {
  const out: OutCtx = {
    num: new Map(),
    abs: new Map(),
    cm: new Map(),
    fn: new Map(),
    en: new Map(),
    counter: { n: 100 },
  }
  const numbering = parts.get('word/numbering.xml')
  if (numbering) {
    let i = 0
    for (const a of localEls(numbering, 'w:abstractNum'))
      out.abs.set(attr(a, 'w:abstractNumId') ?? '', String(i++))
    i = 1
    for (const n of localEls(numbering, 'w:num')) out.num.set(attr(n, 'w:numId') ?? '', String(i++))
  }
  const doc = parts.get(main)
  const alloc = (
    part: string,
    tag: string,
    refTag: string,
    map: Map<string, string>,
    start: number,
  ) => {
    const r = parts.get(part)
    if (!r) return
    // after the separators, which keep their integer ids
    let i = start
    for (const f of localEls(r, tag))
      if (attr(f, 'w:type')) i = Math.max(i, Number(attr(f, 'w:id')) + 1 || i)
    // a comment keeps the integer it had when no other comment wants it
    const hints = localEls(r, tag).flatMap((f) => {
      const hint = attr(f, XID_HINT)
      delAttr(f, XID_HINT)
      return hint && /^\d{1,9}$/.test(hint) ? [[attr(f, 'w:id') ?? '', hint] as const] : []
    })
    const taken = new Set<string>()
    for (const [id, hint] of hints)
      if (hints.filter(([, h]) => h === hint).length === 1 && !map.has(id)) {
        map.set(id, hint)
        taken.add(hint)
      }
    const next = () => {
      while (taken.has(String(i))) i++
      return String(i++)
    }
    if (doc)
      walk(doc, (e) => {
        const id = e.name === refTag ? attr(e, 'w:id') : undefined
        if (id !== undefined && !map.has(id)) map.set(id, next())
      })
    for (const f of localEls(r, tag)) {
      const id = attr(f, 'w:id') ?? ''
      if (!attr(f, 'w:type') && !map.has(id)) map.set(id, next())
    }
  }
  alloc('word/comments.xml', 'w:comment', 'w:commentRangeStart', out.cm, 0)
  alloc('word/footnotes.xml', 'w:footnote', 'w:footnoteReference', out.fn, 1)
  alloc('word/endnotes.xml', 'w:endnote', 'w:endnoteReference', out.en, 1)
  return out
}

interface RelOut {
  add: (short: string, target: string, external: boolean) => string
}

/** symbolic tree -> docx tree (in place). */
export function denormalize(root: XEl, owner: string, ctx: OutCtx, rel: RelOut): void {
  const scoped = inMainTree(owner)
  const bm = new Map<string, string>()
  const moves = new Map<string, string>()
  walkRels(root, (e, isRel) => {
    for (const a of e.attrs) {
      if (!isRel(a[0])) continue
      const m = /^@([^:!]+)([:!])([\s\S]*)$/.exec(a[1])
      if (m) a[1] = rel.add(m[1]!, m[3]!, m[2] === '!')
    }
    if (scoped) mapIds(e, ctx, root.name)
    if (e.name === 'w:bookmarkStart') {
      const name = attr(e, 'w:name') ?? ''
      if (!bm.has(name)) bm.set(name, String(bm.size))
      e.attrs.unshift(['w:id', bm.get(name)!])
    }
    if (e.name === 'wp:docPr') e.attrs.unshift(['id', String(ctx.counter.n++)])
    if (!REV_TAGS.has(e.name)) return
    const start = MOVE_START[e.name]
    const end = MOVE_END[e.name]
    const name = (start || end) && attr(e, 'w:name')
    const paired = end && name ? moves.get(`${end}|${name}`) : undefined
    if (end && name) delAttr(e, 'w:name')
    const id = paired ?? String(ctx.counter.n++)
    if (start && name) moves.set(`${start}|${name}`, id)
    e.attrs.unshift(['w:id', id])
  })
  walk(root, (e) => {
    if (e.name !== 'w:bookmarkEnd') return
    const nm = attr(e, 'w:name')
    if (nm !== undefined && bm.has(nm)) {
      delAttr(e, 'w:name')
      e.attrs.unshift(['w:id', bm.get(nm)!])
    }
  })
}
