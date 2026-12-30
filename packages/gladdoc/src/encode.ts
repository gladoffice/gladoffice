// SPDX-License-Identifier: Apache-2.0
// docx -> .gladdoc entries (docs/format/gladdoc.md).
import { lastParaId } from './comment-times'
import {
  decodeBlock,
  newCx,
  newStats,
  encodeBlock,
  type Cx,
  type Headings,
  type Stats,
} from './blocks'
import { lfEntries, stableJson } from '@gladoffice/gladformat'
import type { Metadata } from '@gladoffice/gladformat/metadata'
import { liftCoreInfo } from '@gladoffice/ooxml-repair/doc-info-lift'
import { isTextEntry } from './check'
import {
  GLADDOC_MINOR,
  GLADDOC_SCHEMA,
  readDocumentJson,
  type GladdocDocument,
  type PartMeta,
} from './document'
import { GladdocError } from './errors'
import { blkToLines, parseBlocks, type AttrV, type Blk } from './gdt'
import { RawStore } from './inline'
import { MIMETYPE } from './known'
import {
  loadNormalized,
  BODY_ROOTS,
  SET_ROOTS,
  SET_PARTS,
  ENTITY_PARTS,
  entityName,
  headingsOf,
} from './load'
import { dec, enc, packagePart, sha256, shortOf } from './opc'
import { rawNamed } from './refs'
import { reconcile } from './reconcile'
import { noteKey, plainKey, type NotePool } from './symbolic'
import { attr, el, kidsEl, parseXml, prettyXml, type XEl } from './xml'
import type { GladdocFiles } from './index'

export interface EncodeOptions {
  /** the document the file held before this save: surviving blocks keep their ids */
  previous?: GladdocFiles
  /** one sentence per line (default true) */
  wrap?: boolean
  /** the document's name (default: the previous one's) */
  name?: string
  /**
   * the document's Info as the editor or the CLI set it, written into `info` as it is, with
   * what Word cannot hold (roles, license, source, further languages, keywords with a comma).
   * Without it, the previous version's `info` is kept where the docx says the same.
   */
  info?: Metadata
}

const CONTAINER_KIND: Record<string, string> = {
  'w:comment': 'comment',
  'w:footnote': 'footnote',
  'w:endnote': 'endnote',
}
const nsOnly = (root: XEl): [string, string][] =>
  root.attrs.filter(([k]) => k.startsWith('xmlns:') || k === 'mc:Ignorable')

/** the text of content lines without their markup (close enough to recognise a list item) */
const plainText = (lines: string[]) =>
  lines
    .join(' ')
    .replace(/⟦(?:\\.|[^⟧])*⟧|\{[^}]*\}|\*/g, '')
    .replace(/\]\((?:\\.|[^)])*\)|\[/g, '')
    .replace(/\\(.)/g, '$1')

/** The previous version, read leniently: what cannot be read is not carried over. */
function previousOf(files: GladdocFiles | undefined) {
  const text = (n: string) => {
    const v = files?.get(n)
    return v ? dec(v) : undefined
  }
  let doc: GladdocDocument | undefined
  try {
    const j = text('document.json')
    doc = j ? readDocumentJson(j) : undefined
  } catch {
    doc = undefined
  }
  const numbering: XEl[] = []
  for (const [n, v] of files ?? [])
    if (n.startsWith('numbering/') && n.endsWith('.xml'))
      try {
        numbering.push(parseXml(dec(v), n))
      } catch {
        /* not carried over */
      }
  const blocks = (file: string): Blk[] | undefined => {
    const t = text(file)
    if (t === undefined) return undefined
    try {
      return parseBlocks(t.split(/\r?\n/), file)
    } catch {
      return undefined
    }
  }
  // list instance symbol -> the blocks of the body that use it
  const numUse = new Map<string, Set<string>>()
  const walk = (bs: Blk[]) => {
    for (const b of bs) {
      const num = b.attrs.find(([k]) => k === 'num')?.[1]
      if (typeof num === 'string') {
        const keys = numUse.get(num) ?? new Set()
        keys.add('id:' + b.id)
        keys.add('t:' + plainKey(plainText(b.content)))
        numUse.set(num, keys)
      }
      walk(b.kids)
    }
  }
  walk(blocks('text/document.gdt') ?? [])
  return { doc, numbering, blocks, numUse, notes: files && notePoolOf(files, text, doc) }
}

/**
 * The previous version's notes, each with its `noteKey` (its text as decoded), in the order the
 * body refers to them, so identical notes keep their places across saves and an edited one its
 * place between the others.
 */
function notePoolOf(
  files: GladdocFiles,
  text: (n: string) => string | undefined,
  doc: GladdocDocument | undefined,
): NotePool {
  const raw = RawStore.of(files)
  const body = text('text/document.gdt') ?? ''
  const pool: NotePool = []
  for (const [dir, tag, atom] of [
    ['footnotes', 'w:footnote', 'fn'],
    ['endnotes', 'w:endnote', 'en'],
  ] as const) {
    const at = (id: string) => {
      const i = body.indexOf(`⟦${atom}:${id}⟧`)
      return i < 0 ? Infinity : i
    }
    const { part } = SET_PARTS[dir]!
    const root = doc?.parts.find((m) => m.part === part)?.root ?? { attrs: [] }
    const cx = newCx(raw, part, root, headingsOf(undefined), doc?.wrap ?? true)
    const found: [at: number, id: string, key: string][] = []
    for (const [f, v] of files) {
      if (!f.startsWith(dir + '/') || !f.endsWith('.gdt')) continue
      try {
        for (const b of parseBlocks(dec(v).split(/\r?\n/), f))
          if (!b.attrs.some(([k]) => k === 'type'))
            found.push([
              at(b.id),
              b.id,
              noteKey(
                tag,
                el(
                  tag,
                  [],
                  b.kids.map((k) => decodeBlock(k, cx, f)),
                ),
              ),
            ])
      } catch {
        // no text to match: the note keeps its id only when its text derives it
        found.push([Infinity, f.slice(dir.length + 1, -4), ''])
      }
    }
    found.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1))
    for (const [, id, key] of found) pool.push([id, key])
  }
  return pool
}

/** Encode a docx as .gladdoc entries. Throws GladdocError('docx') when it is not a docx. */
export function docxToGladdoc(docx: Uint8Array, options: EncodeOptions = {}): GladdocFiles {
  return encodeWithStats(docx, options).files
}

function encodeWithStats(
  docx: Uint8Array,
  options: EncodeOptions = {},
): { files: GladdocFiles; stats: Stats } {
  const prev = previousOf(options.previous && lfEntries(options.previous, isTextEntry))
  const loaded = loadNormalized(docx, prev.numbering, prev.numUse, prev.notes)
  const { parts, persisted, relTypes, names } = loaded
  // the core.xml metadata moves into `info`, with what Word cannot hold (gladdoc.md, Info)
  const core = packagePart(persisted, 'core-properties')
  const info = liftCoreInfo(
    core ? parts.get(core) : undefined,
    options.info ?? prev.doc?.info,
    !!options.info,
  )
  const files = new Map<string, Uint8Array>()
  const putText = (n: string, s: string) => files.set(n, enc(s))
  const raw = new RawStore()
  const stats = newStats()
  const wrap = options.wrap ?? true
  const headings: Headings = headingsOf(parts.get('word/styles.xml'))
  const metas: PartMeta[] = []
  /** a text entry; `pre` is the number of blocks before `#body` (a part with a body wrapper) */
  const textFiles: { file: string; part: string; blks: Blk[]; pre?: number }[] = []
  // threads and "resolved" flags (commentsExtended.xml) become attributes of the comments
  const cex = parts.get('word/commentsExtended.xml')
  const exInfo = new Map<string, { done: boolean; parent?: string }>()
  if (cex)
    for (const e of kidsEl(cex))
      if (e.name === 'w15:commentEx' && attr(e, 'w15:paraId')) {
        const parent = attr(e, 'w15:paraIdParent')?.toLowerCase()
        exInfo.set(attr(e, 'w15:paraId')!.toLowerCase(), {
          // an OOXML on/off value: Word writes 1, other writers true or on
          done: ['1', 'true', 'on'].includes(attr(e, 'w15:done') ?? ''),
          ...(parent ? { parent } : {}),
        })
      }
  const commentOfPara = new Map<string, string>()
  const cm = parts.get('word/comments.xml')
  if (cm)
    for (const c of kidsEl(cm)) {
      const pid = lastParaId(c)
      if (pid) commentOfPara.set(pid, attr(c, 'w:id') ?? '')
    }

  for (const n of names) {
    const root = parts.get(n)!
    const mk = (part: string): Cx => ({
      ...newCx(raw, part, root, headings, wrap, stats),
      derivedIds: root.name in SET_ROOTS,
    })
    if (n === 'word/commentsExtended.xml' && cex) {
      metas.push({
        part: n,
        kind: 'derived',
        rule: 'commentsExtended',
        root: { name: root.name, attrs: root.attrs },
      })
      continue
    }
    // comment paragraphs get derived ids, so commentsIds.xml names each comment by its id
    // instead; the reader puts the paragraph id back (gladdoc.md, normalisation 7)
    if (root.name.endsWith(':commentsIds'))
      for (const e of kidsEl(root)) {
        const at = e.attrs.find(([k]) => k.endsWith(':paraId'))
        const id = at && commentOfPara.get(at[1].toLowerCase())
        if (id) at[1] = id
      }
    const ent = ENTITY_PARTS[n]
    if (ent) {
      const els = kidsEl(root).filter((e) => ent.tags.includes(e.name))
      root.kids = root.kids.filter((k) => !(k.t === 'el' && ent.tags.includes(k.name)))
      putText('parts/' + n, prettyXml(root))
      metas.push({ part: n, kind: 'xml', file: 'parts/' + n, entities: ent.dir })
      for (const e of els) putText(`${ent.dir}/${entityName(e)}.xml`, prettyXml(e, false))
      continue
    }
    if (!(root.name in BODY_ROOTS)) {
      putText('parts/' + n, prettyXml(root))
      metas.push({ part: n, kind: 'xml', file: 'parts/' + n })
      continue
    }
    const setDir = SET_ROOTS[root.name]
    if (setDir) {
      metas.push({
        part: n,
        kind: 'set',
        dir: setDir,
        root: { name: root.name, attrs: root.attrs },
      })
      for (const [index, e] of kidsEl(root).entries()) {
        const kind = CONTAINER_KIND[e.name]
        const idv = attr(e, 'w:id') ?? ''
        const hex = /^[0-7][0-9a-f]{7}$/.test(idv)
        const cx = mk(n)
        if (!kind) {
          textFiles.push({
            file: `${setDir}/${sha256(`${n}|${index}`).slice(0, 8)}.gdt`,
            part: n,
            blks: [encodeBlock(e, cx, String(index))],
          })
          continue
        }
        const id = hex
          ? idv
          : (
              parseInt(sha256(`${n}|${idv}|${attr(e, 'w:type') ?? ''}`).slice(0, 8), 16) &
              0x7fffffff
            )
              .toString(16)
              .padStart(8, '0')
        cx.used.add(id)
        cx.part = n + '|' + id
        const attrs: [string, AttrV][] = []
        if (!hex) attrs.push(['xid', idv])
        else if (kind === 'comment' && loaded.commentXids.has(id))
          attrs.push(['xid', loaded.commentXids.get(id)!])
        for (const [k, v] of e.attrs)
          if (k !== 'w:id') attrs.push([k.startsWith('w:') ? k.slice(2) : k, v])
        if (kind === 'comment') {
          const info = exInfo.get(lastParaId(e) ?? '')
          if (info?.done) attrs.push(['done', true])
          const parent = info?.parent ? commentOfPara.get(info.parent) : undefined
          if (parent) attrs.push(['parent', parent])
        }
        const kids = kidsEl(e).map((c, i) => encodeBlock(c, cx, `${id}/${i}`))
        const blk: Blk = { id, kind, attrs, content: [], kids, line: 0, explicit: true }
        const file = `${setDir}/${id}.gdt`
        const pb = prev.blocks(file)
        if (pb) reconcile([blk], pb)
        textFiles.push({ file, part: n, blks: [blk] })
      }
      continue
    }
    const file = 'text/' + n.slice(n.lastIndexOf('/') + 1).replace(/\.xml$/, '') + '.gdt'
    const cx = mk(n)
    const wrapper = BODY_ROOTS[root.name]
    const pre: XEl[] = []
    let body: XEl[] = []
    for (const k of kidsEl(root)) {
      if (wrapper && k.name === wrapper) body = kidsEl(k)
      else if (wrapper) pre.push(k)
      else body.push(k)
    }
    const blks = [
      ...pre.map((e, i) => encodeBlock(e, cx, 'pre' + i)),
      ...body.map((e, i) => encodeBlock(e, cx, String(i))),
    ]
    metas.push({ part: n, kind: 'text', file, root: { name: root.name, attrs: root.attrs } })
    const pb = prev.blocks(file)
    if (pb) reconcile(blks, pb)
    textFiles.push(wrapper ? { file, part: n, blks, pre: pre.length } : { file, part: n, blks })
  }
  // comments, footnotes and endnotes exist as (maybe empty) sets from the start, so the first
  // comment on two branches adds two files
  const main = loaded.main
  const mainRoot = parts.get(main)
  for (const [dir, d] of Object.entries(SET_PARTS)) {
    if (metas.some((m) => m.part === d.part) || !mainRoot) continue
    metas.push({
      part: d.part,
      kind: 'set',
      dir,
      absent: true,
      root: { name: 'w:' + dir, attrs: nsOnly(mainRoot) },
    })
  }
  for (const { file, part, blks, pre } of textFiles) {
    const lines = ['#gdt 1', '#part ' + part]
    blks.forEach((b, i) => {
      if (i === pre) lines.push('#body')
      blkToLines(b, 0, lines)
    })
    if (pre !== undefined && pre >= blks.length) lines.push('#body')
    putText(file, lines.join('\n') + '\n')
  }
  // one raw/ entry per fragment that is still referenced, as the decoder reads the blocks
  // (`rawNamed`): never a sentence that only looks like a reference
  const referenced = new Set<string>()
  for (const [f, v] of files)
    if (f.endsWith('.gdt')) for (const h of rawNamed(dec(v), f).keys()) referenced.add(h)
  for (const h of [...referenced].sort()) putText(`raw/${h}.xml`, raw.get(h) + '\n')
  for (const [n, d] of loaded.verbatim) files.set('parts/' + n, d)
  putText('parts/[Content_Types].xml', prettyXml(loaded.contentTypes))
  if (persisted.length) putText('rels.txt', persisted.join('\n') + '\n')
  for (const [name, data] of loaded.mediaBytes) files.set(name, data)
  putText('mimetype', MIMETYPE)
  const allRel: Record<string, string> = { ...relTypes }
  for (const d of Object.values(SET_PARTS)) allRel[shortOf(d.rel)] = d.rel
  const name = options.name ?? prev.doc?.name
  const doc: GladdocDocument = {
    format: 'gladdoc',
    schema: GLADDOC_SCHEMA,
    minor: GLADDOC_MINOR,
    ...(name ? { name } : {}),
    ...(Object.keys(info).length ? { info } : {}),
    wrap,
    parts: metas,
    relTypes: Object.fromEntries(Object.entries(allRel).sort(([a], [b]) => (a < b ? -1 : 1))),
    ...(prev.doc?.extensions && Object.keys(prev.doc.extensions).length
      ? { extensions: prev.doc.extensions }
      : {}),
  }
  putText('document.json', stableJson(doc) + '\n')
  if (!files.has('text/document.gdt') && !metas.some((m) => m.part === main))
    throw new GladdocError('docx', 'no main document part')
  return { files, stats }
}
