// SPDX-License-Identifier: Apache-2.0
// .gladdoc entries -> docx: the blocks back to OOXML, symbols back to integers, relationships
// and content types rebuilt. Refuses what checkGladdoc calls an error.
import { decodeBlock, newCx, type Cx } from './blocks'
import { lastParaId, TIME_PARTS, unfoldCommentTimes } from './comment-times'
import { lfEntries } from '@gladoffice/gladformat'
import { checkStructure, isTextEntry, readChecked } from './check'
import { type PartMeta } from './document'
import { errorOf, GladdocError, type GladdocIssue } from './errors'
import { danglingRefs } from './refs'
import { CONTAINERS, containerAttrs, parseBlocks, type Blk } from './gdt'
import { RawStore } from './inline'
import { KNOWN_PART_TYPES, KNOWN_REL_TYPES, MEDIA_TYPES } from './known'
import { BODY_ROOTS, SET_PARTS, headingsOf, sortPart } from './load'
import { newCoreWith, putCoreInfo } from '@gladoffice/ooxml-repair/doc-info-lift'
import {
  dec,
  enc,
  hexId,
  packagePart,
  relativeTarget,
  relsPathOf,
  buildRels,
  writeZip,
  type Rel,
} from './opc'
import { buildOutCtx, denormalize } from './symbolic'
import {
  XML_DECL,
  attr,
  declareNamespaces,
  el,
  kidsEl,
  parseXml,
  serializeXml,
  setAttr,
  walk,
  type XEl,
} from './xml'
import type { GladdocFiles } from './index'

const CT_DEFAULTS: [string, string][] = [
  ['rels', 'application/vnd.openxmlformats-package.relationships+xml'],
  ['xml', 'application/xml'],
]

/** Decode .gladdoc entries to a docx. Throws GladdocError on the first error checkGladdoc finds. */
export function gladdocToDocx(files: GladdocFiles): Uint8Array {
  const issue = checkStructure(files).find((i) => i.severity === 'error')
  if (issue) throw errorOf(issue)
  return decodeChecked(files)
}

/**
 * The docx of entries whose structure checkStructure found sound. It still refuses what only
 * decoding sees (a prefix no namespace is declared for, a relationship type nobody defined),
 * so checkGladdoc runs it too: a file that checks decodes; `warn` gets what only decoding
 * sees and does not refuse (`danglingRefs`).
 */
export function decodeChecked(
  entries: GladdocFiles,
  warn?: (issues: GladdocIssue[]) => void,
): Uint8Array {
  // a checkout may have given the text files CRLF line ends: they read as LF
  const files = lfEntries(entries, isTextEntry)
  const doc = readChecked(files)
  const text = (n: string) => {
    const v = files.get(n)
    if (v === undefined) throw new GladdocError('missing', `no entry ${n}`, n)
    return dec(v)
  }
  const raw = RawStore.of(files)
  const parts = new Map<string, XEl>()
  for (const m of doc.parts) {
    if (m.kind !== 'xml') continue
    const root = parseXml(text(m.file!), m.file!)
    if (m.entities) {
      const names = [...files.keys()]
        .filter((f) => f.startsWith(m.entities + '/') && f.endsWith('.xml'))
        .sort()
      root.kids.push(...names.map((f) => parseXml(text(f), f)))
      sortPart(m.part, root)
    }
    parts.set(m.part, root)
  }
  const headings = headingsOf(parts.get('word/styles.xml'))
  const mkCx = (m: PartMeta): Cx => newCx(raw, m.part, m.root!, headings, doc.wrap ?? true)
  const decodeAny = (b: Blk, cx: Cx, path: string): XEl => {
    if (!CONTAINERS.has(b.kind)) return decodeBlock(b, cx, path)
    return el(
      'w:' + b.kind,
      containerAttrs(b),
      b.kids.map((k) => decodeAny(k, cx, path)),
    )
  }
  const commentMeta = new Map<XEl, { id: string; done: boolean; parent?: string }>()
  const newRoot = (m: PartMeta) =>
    el(
      m.root!.name,
      m.root!.attrs.map(([k, v]) => [k, v]),
      [],
    )
  for (const m of doc.parts) {
    if (m.kind === 'text') {
      const lines = text(m.file!).split(/\r?\n/)
      const bi = lines.indexOf('#body')
      const cx = mkCx(m)
      const pre = parseBlocks(bi >= 0 ? lines.slice(0, bi) : [], m.file!, 1)
      const body = parseBlocks(bi >= 0 ? lines.slice(bi + 1) : lines, m.file!, bi >= 0 ? bi + 2 : 1)
      const root = newRoot(m)
      const wrapper = BODY_ROOTS[root.name]
      const kids = body.map((b) => decodeAny(b, cx, m.file!))
      if (wrapper)
        root.kids.push(...pre.map((b) => decodeAny(b, cx, m.file!)), el(wrapper, [], kids))
      else root.kids.push(...pre.map((b) => decodeAny(b, cx, m.file!)), ...kids)
      parts.set(m.part, root)
    } else if (m.kind === 'set') {
      const cx = mkCx(m)
      const entries = [...files.keys()].filter(
        (f) => f.startsWith(m.dir + '/') && f.endsWith('.gdt'),
      )
      // separators (they keep their old integer id as xid) first, then by file name
      const xidOf = (f: string) => /^[0-9a-f]{8} \w+ xid=(-?\d+)/m.exec(text(f))?.[1]
      entries.sort((a, b) => {
        const xa = xidOf(a)
        const xb = xidOf(b)
        if (xa !== undefined && xb !== undefined) return +xa - +xb
        if (xa !== undefined || xb !== undefined) return xa !== undefined ? -1 : 1
        return a < b ? -1 : 1
      })
      if (m.absent && !entries.length) continue
      const root = newRoot(m)
      for (const f of entries)
        for (const b of parseBlocks(text(f).split(/\r?\n/), f)) {
          const e = decodeAny(b, cx, f)
          root.kids.push(e)
          if (b.kind === 'comment') {
            const a = new Map(b.attrs)
            const parent = a.get('parent')
            commentMeta.set(e, {
              id: b.id,
              done: a.has('done'),
              ...(typeof parent === 'string' ? { parent } : {}),
            })
          }
        }
      parts.set(m.part, root)
    } else if (m.kind === 'derived') parts.set(m.part, newRoot(m))
  }
  // paragraph ids are unique in the whole document; after a merge two files may hold one twice
  const seenIds = new Set<string>()
  for (const [pn, root] of parts)
    walk(root, (e) => {
      const v = e.name === 'w:p' ? attr(e, 'w14:paraId') : undefined
      if (!v) return
      let id = v.toLowerCase()
      while (seenIds.has(id)) id = hexId(id + '|' + pn)
      seenIds.add(id)
      setAttr(e, 'w14:paraId', id.toUpperCase())
    })
  const cexMeta = doc.parts.find((m) => m.kind === 'derived' && m.rule === 'commentsExtended')
  const cexRoot = cexMeta ? parts.get(cexMeta.part) : undefined
  const info = kidsEl(parts.get('word/comments.xml') ?? el('x'))
    .filter((c) => commentMeta.has(c))
    .map((c) => ({ ...commentMeta.get(c)!, lastPara: lastParaId(c) }))
  const byId = new Map(info.map((c) => [c.id, c]))
  for (const root of parts.values())
    if (root.name.endsWith(':commentsIds'))
      for (const e of kidsEl(root)) {
        const at = e.attrs.find(([k]) => k.endsWith(':paraId'))
        const para = at && byId.get(at[1].toLowerCase())?.lastPara
        if (para) at[1] = para.toUpperCase()
      }
  if (cexRoot) {
    for (const c of info) {
      if (!c.lastPara) continue
      const a: [string, string][] = [['w15:paraId', c.lastPara.toUpperCase()]]
      const par = c.parent ? byId.get(c.parent)?.lastPara : undefined
      if (par) a.push(['w15:paraIdParent', par.toUpperCase()])
      if (c.done) a.push(['w15:done', '1'])
      cexRoot.kids.push(el('w15:commentEx', a))
    }
  }
  const rootLines = (files.has('rels.txt') ? dec(files.get('rels.txt')!) : '')
    .split('\n')
    .filter(Boolean)
  // the metadata in `info` goes back into docProps/core.xml (docs/format/gladdoc.md, Info)
  if (doc.info) {
    const named = packagePart(rootLines, 'core-properties')
    const core = parts.get(named ?? 'docProps/core.xml')
    if (core) putCoreInfo(core, doc.info)
    else if (!files.has('parts/' + (named ?? 'docProps/core.xml'))) {
      const made = newCoreWith(doc.info)
      if (made) {
        parts.set(named ?? 'docProps/core.xml', made)
        if (!named) rootLines.push('\tcore-properties\tdocProps/core.xml')
      }
    }
  }
  unfoldCommentTimes(parts)
  // a prefix the markup uses without a declaration (r: for a hyperlink in a hand-written file)
  for (const [n, root] of parts) declareNamespaces(root, n)
  warn?.(danglingRefs(parts, doc, files))
  return assemble(files, rootLines, doc.relTypes ?? {}, parts)
}

/** Relationships (`rootLines`: rels.txt's), content types and the ZIP. */
function assemble(
  files: GladdocFiles,
  rootLines: string[],
  relTypes: Record<string, string>,
  parts: Map<string, XEl>,
): Uint8Array {
  const mainLine = rootLines
    .map((l) => l.split('\t'))
    .find((l) => l[0] === '' && l[1] === 'officeDocument')
  const main = mainLine?.[2] ?? 'word/document.xml'
  const out = buildOutCtx(parts, main)
  const outRels = new Map<string, { list: Rel[]; byKey: Map<string, Rel> }>()
  let rn = 1
  const mediaPaths = new Set([...files.keys()].filter((k) => k.startsWith('media/')))
  const typeOf = (short: string) => {
    const t = relTypes[short] ?? KNOWN_REL_TYPES[short]
    if (!t)
      throw new GladdocError(
        'missing',
        `relationship type "${short}" is not in relTypes`,
        'document.json',
      )
    return t
  }
  // an embedded workbook is media by its bytes: two charts that embed the same bytes get a copy
  // each, so that editing one chart's data never changes the other's
  const packageOwner = new Map<string, string>()
  const copies = new Map<string, string>()
  const addRel = (owner: string, short: string, target: string, external: boolean) => {
    let r = outRels.get(owner)
    if (!r) outRels.set(owner, (r = { list: [], byKey: new Map() }))
    const key = `${short}|${external ? '!' : ':'}|${target}`
    let rel = r.byKey.get(key)
    if (!rel) {
      let path = mediaPaths.has(target) ? 'word/' + target : target
      if (!external && short === 'package' && mediaPaths.has(target)) {
        const first = packageOwner.get(target)
        if (first === undefined) packageOwner.set(target, owner)
        else if (first !== owner) {
          const dot = path.lastIndexOf('.')
          let n = 2
          while (copies.has(`${path.slice(0, dot)}-${n}${path.slice(dot)}`)) n++
          const copy = `${path.slice(0, dot)}-${n}${path.slice(dot)}`
          copies.set(copy, target)
          path = copy
        }
      }
      const t = external ? target : relativeTarget(owner, path)
      rel = { id: 'rId' + rn++, type: typeOf(short), target: t, external }
      r.list.push(rel)
      r.byKey.set(key, rel)
    }
    return rel.id
  }
  for (const l of rootLines) {
    const [owner = '', short = '', target = '', ext] = l.split('\t')
    addRel(owner, short, target, ext === 'ext')
  }
  if (!mainLine) addRel('', 'officeDocument', main, false)
  // a comments, footnotes or endnotes part that exists now needs its relationship
  for (const part of [...Object.values(SET_PARTS).map((d) => d.part), ...TIME_PARTS])
    if (
      parts.has(part) &&
      ![...(outRels.get(main)?.byKey.keys() ?? [])].some((k) => k.endsWith('|' + part))
    )
      addRel(main, part.slice('word/'.length, -'.xml'.length), part, false)
  const ct = files.has('parts/[Content_Types].xml')
    ? parseXml(dec(files.get('parts/[Content_Types].xml')!), 'parts/[Content_Types].xml')
    : el('Types', [['xmlns', 'http://schemas.openxmlformats.org/package/2006/content-types']])
  const outParts = new Map<string, Uint8Array>()
  for (const [n, root] of parts) {
    denormalize(root, n, out, {
      add: (short, target, external) => addRel(n, short, target, external),
    })
    if (root.name === 'w:comments' || root.name === 'w:footnotes' || root.name === 'w:endnotes')
      root.kids.sort((a, b) =>
        a.t === 'el' && b.t === 'el' ? Number(attr(a, 'w:id')) - Number(attr(b, 'w:id')) : 0,
      )
    outParts.set(n, enc(XML_DECL + serializeXml(root)))
  }
  for (const [f, v] of files) {
    if (f.startsWith('parts/') && f !== 'parts/[Content_Types].xml') {
      const n = f.slice(6)
      if (!parts.has(n)) outParts.set(n, v)
    }
    if (f.startsWith('media/')) outParts.set('word/' + f, v)
  }
  for (const [copy, target] of copies) outParts.set(copy, files.get(target)!)
  for (const [owner, r] of outRels)
    if (r.list.length)
      outParts.set(owner === '' ? '_rels/.rels' : relsPathOf(owner), enc(buildRels(r.list)))
  const defaults = new Set(
    kidsEl(ct)
      .filter((k) => k.name === 'Default')
      .map((k) => (attr(k, 'Extension') ?? '').toLowerCase()),
  )
  const overrides = new Set(
    kidsEl(ct)
      .filter((k) => k.name === 'Override')
      .map((k) => attr(k, 'PartName') ?? ''),
  )
  const addDefault = (e: string, type: string) => {
    if (defaults.has(e)) return
    ct.kids.push(
      el('Default', [
        ['Extension', e],
        ['ContentType', type],
      ]),
    )
    defaults.add(e)
  }
  for (const [e, type] of CT_DEFAULTS) addDefault(e, type)
  for (const k of mediaPaths) {
    const e = k.slice(k.lastIndexOf('.') + 1).toLowerCase()
    if (MEDIA_TYPES[e] && !overrides.has('/word/' + k)) addDefault(e, MEDIA_TYPES[e])
  }
  // a copy of an embedded workbook takes the content type its original has
  for (const [copy, target] of copies) {
    const original = kidsEl(ct).find(
      (k) => k.name === 'Override' && attr(k, 'PartName') === '/word/' + target,
    )
    if (original)
      ct.kids.push(
        el('Override', [
          ['PartName', '/' + copy],
          ['ContentType', attr(original, 'ContentType') ?? ''],
        ]),
      )
  }
  for (const n of parts.keys()) {
    const type = (
      n === main ? KNOWN_PART_TYPES[0] : KNOWN_PART_TYPES.find(([re]) => re.test(n))
    )?.[1]
    if (type && !overrides.has('/' + n))
      ct.kids.push(
        el('Override', [
          ['PartName', '/' + n],
          ['ContentType', type],
        ]),
      )
  }
  const entries: [string, Uint8Array][] = [
    ['[Content_Types].xml', enc(XML_DECL + serializeXml(ct))],
  ]
  const rootRels = outParts.get('_rels/.rels')
  if (rootRels) entries.push(['_rels/.rels', rootRels])
  outParts.delete('_rels/.rels')
  for (const [n, d] of [...outParts].sort((a, b) => (a[0] < b[0] ? -1 : 1))) entries.push([n, d])
  return writeZip(entries, () => false)
}
