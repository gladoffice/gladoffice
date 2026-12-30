// SPDX-License-Identifier: Apache-2.0
// Open a docx and normalise it: every Word XML part parsed, its document-global numbers made
// symbols, noise dropped, media named by hash, relationships no part refers to listed.
import type { Headings } from './blocks'
import { foldCommentTimes, TIME_PARTS } from './comment-times'
import { GladdocError } from './errors'
import {
  dec,
  enc,
  ownerOfRels,
  parseRels,
  readZip,
  resolveTarget,
  sha256,
  shortOf,
  type Entries,
  type Rel,
} from './opc'
import {
  buildCtx,
  normalize,
  numPoolOf,
  numUsageOf,
  stripNoise,
  type NotePool,
  type RelSink,
} from './symbolic'
import { attr, kidsEl, parseXml, type XEl } from './xml'

/** roots whose content is blocks, and the element that wraps the blocks */
export const BODY_ROOTS: Record<string, string> = {
  'w:document': 'w:body',
  'w:hdr': '',
  'w:ftr': '',
  'w:comments': '',
  'w:footnotes': '',
  'w:endnotes': '',
}
/** roots whose children are independent entities: one file each */
export const SET_ROOTS: Record<string, string> = {
  'w:comments': 'comments',
  'w:footnotes': 'footnotes',
  'w:endnotes': 'endnotes',
}
const OD = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/'
const WML = 'application/vnd.openxmlformats-officedocument.wordprocessingml.'
export const SET_PARTS: Record<string, { part: string; rel: string; ct: string }> = {
  comments: { part: 'word/comments.xml', rel: OD + 'comments', ct: WML + 'comments+xml' },
  footnotes: { part: 'word/footnotes.xml', rel: OD + 'footnotes', ct: WML + 'footnotes+xml' },
  endnotes: { part: 'word/endnotes.xml', rel: OD + 'endnotes', ct: WML + 'endnotes+xml' },
}
/** parts made of independent entities, written one file per entity */
export const ENTITY_PARTS: Record<string, { dir: string; tags: string[] }> = {
  'word/styles.xml': { dir: 'styles', tags: ['w:style'] },
  'word/numbering.xml': { dir: 'numbering', tags: ['w:abstractNum', 'w:num'] },
}
/**
 * An entity's file name: its id, with every byte of its UTF-8 other than a-z, 0-9, `-` and `.`
 * written `_xx` (hex), so `Heading1` and `heading1` never share a name on a case-insensitive
 * file system, and two ids never share one (a code point's variable-width hex made `С1` and
 * `B11` both `_4211`).
 */
export const entityName = (e: XEl): string =>
  (attr(e, 'w:styleId') ?? attr(e, 'w:abstractNumId') ?? attr(e, 'w:numId') ?? '').replace(
    /[^a-z0-9.-]/gu,
    (c) => [...enc(c)].map((b) => '_' + b.toString(16).padStart(2, '0')).join(''),
  ) || '_'

const isXmlName = (n: string): boolean => /\.(xml|rels|vml)$/i.test(n)
/** the Word XML parts the codec reads and rewrites (others are kept verbatim) */
const isProcessed = (n: string): boolean =>
  (n.startsWith('word/') &&
    n.endsWith('.xml') &&
    !n.includes('/_rels/') &&
    !n.startsWith('word/customXml')) ||
  (n.startsWith('docProps/') && n.endsWith('.xml'))

export function headingsOf(styles: XEl | undefined): Headings {
  const idToLevel = new Map<string, number>()
  const levelToId = new Map<number, string>()
  for (const s of styles ? kidsEl(styles) : []) {
    if (s.name !== 'w:style' || attr(s, 'w:type') !== 'paragraph' || !attr(s, 'w:styleId')) continue
    const nm = kidsEl(s).find((k) => k.name === 'w:name')
    const m = nm && /^heading ([1-9])$/i.exec(attr(nm, 'w:val') ?? '')
    if (m && !levelToId.has(+m[1]!)) {
      levelToId.set(+m[1]!, attr(s, 'w:styleId')!)
      idToLevel.set(attr(s, 'w:styleId')!, +m[1]!)
    }
  }
  return { idToLevel, levelToId }
}

/** schema order of the children of styles and numbering parts */
export function sortPart(name: string, root: XEl): void {
  const els = kidsEl(root)
  const idOf = (e: XEl) =>
    attr(e, 'w:styleId') ?? attr(e, 'w:numId') ?? attr(e, 'w:abstractNumId') ?? ''
  const by = (n: string) =>
    els
      .filter((e) => e.name === n)
      .sort((a, b) => (idOf(a) < idOf(b) ? -1 : idOf(a) > idOf(b) ? 1 : 0))
  if (name === 'word/styles.xml')
    root.kids = [...els.filter((e) => e.name !== 'w:style'), ...by('w:style')]
  if (name === 'word/numbering.xml') {
    const known = ['w:abstractNum', 'w:num', 'w:numIdMacAtCleanup']
    root.kids = [
      ...els.filter((e) => !known.includes(e.name)),
      ...by('w:abstractNum'),
      ...by('w:num'),
      ...els.filter((e) => e.name === 'w:numIdMacAtCleanup'),
    ]
  }
}

/** docProps churn (times, statistics, who saved) is not stored */
function scrubDocProps(name: string, root: XEl) {
  const drop =
    name === 'docProps/core.xml'
      ? ['dcterms:modified', 'cp:lastModifiedBy', 'cp:revision']
      : name === 'docProps/app.xml'
        ? [
            'Pages',
            'Words',
            'Characters',
            'CharactersWithSpaces',
            'Lines',
            'Paragraphs',
            'TotalTime',
          ]
        : []
  root.kids = root.kids.filter((k) => !(k.t === 'el' && drop.includes(k.name)))
}

interface Loaded {
  /** the main document part (the officeDocument relationship's target) */
  main: string
  parts: Map<string, XEl>
  /** part names of `parts`, sorted */
  names: string[]
  /** `media/<hash>.<ext>` -> bytes */
  mediaBytes: Map<string, Uint8Array>
  /** parts kept as they are, by part name */
  verbatim: Map<string, Uint8Array>
  /** relationships no part refers to: `owner\tshort\ttarget[\text]`, sorted */
  persisted: string[]
  relTypes: Record<string, string>
  contentTypes: XEl
  /** a comment's symbol -> its integer id in the docx */
  commentXids: Map<string, string>
}

/** Open the package and normalise every Word part. */
export function loadNormalized(
  docx: Uint8Array,
  previousNumbering: XEl[] = [],
  previousNumUse?: Map<string, Set<string>>,
  previousNotes?: NotePool,
): Loaded {
  const pkg: Entries = readZip(docx, 'docx')
  const ctBytes = pkg.get('[Content_Types].xml')
  if (!ctBytes) throw new GladdocError('docx', 'not a Word document: no [Content_Types].xml')
  const relsByOwner = new Map<string, Rel[]>()
  for (const [n, d] of pkg)
    if (n.endsWith('.rels')) relsByOwner.set(ownerOfRels(n), parseRels(dec(d), n))
  const rootRel = relsByOwner.get('')?.find((r) => shortOf(r.type) === 'officeDocument')
  const main = rootRel ? resolveTarget('', rootRel.target) : 'word/document.xml'
  if (!pkg.has(main)) throw new GladdocError('docx', `not a Word document: no ${main}`)
  // a file that a kept-as-is part refers to keeps its name and place
  const pinned = new Set<string>()
  for (const [owner, rels] of relsByOwner)
    if (owner !== '' && !isProcessed(owner))
      for (const r of rels) if (!r.external) pinned.add(resolveTarget(owner, r.target))
  // so does a file with relationships of its own (renamed, it would lose them) and the VBA
  // project, which stays a raw part where Word and the macro checks look for it
  // (docs/spec/gladdoc.md, Macros)
  for (const [owner, rels] of relsByOwner) {
    if (owner !== '' && !isProcessed(owner)) pinned.add(owner)
    for (const r of rels)
      if (!r.external && shortOf(r.type) === 'vbaProject')
        pinned.add(resolveTarget(owner, r.target))
  }
  const media = new Map<string, string>()
  const mediaBytes = new Map<string, Uint8Array>()
  for (const [owner, rels] of relsByOwner) {
    if (owner !== '' && !isProcessed(owner)) continue
    for (const r of rels) {
      if (r.external) continue
      const abs = resolveTarget(owner, r.target)
      const data = pkg.get(abs)
      if (!data || isXmlName(abs) || pinned.has(abs) || media.has(abs)) continue
      const e = abs.includes('.') ? abs.slice(abs.lastIndexOf('.') + 1).toLowerCase() : ''
      const name = `media/${sha256(data).slice(0, 16)}.${/^[a-z0-9]{1,10}$/.test(e) ? e : 'bin'}`
      media.set(abs, name)
      mediaBytes.set(name, data)
    }
  }
  const parts = new Map<string, XEl>()
  for (const [n, d] of pkg) if (isProcessed(n)) parts.set(n, parseXml(dec(d), n))
  for (const r of parts.values()) stripNoise(r)
  if (foldCommentTimes(parts)) {
    for (const n of TIME_PARTS) pkg.delete(n)
    const rels = relsByOwner.get(main) ?? []
    relsByOwner.set(
      main,
      rels.filter((r) => r.external || !TIME_PARTS.includes(resolveTarget(main, r.target))),
    )
  }
  const usage = previousNumUse && { previous: previousNumUse, current: numUsageOf(parts.get(main)) }
  const ctx = buildCtx(
    parts,
    previousNumbering.length ? numPoolOf(previousNumbering) : undefined,
    usage,
    previousNotes && { previous: previousNotes, body: parts.get(main) },
  )
  const relTypes: Record<string, string> = {}
  const shortFor = (type: string) => {
    let s = shortOf(type)
    for (let i = 2; relTypes[s] && relTypes[s] !== type; i++) s = shortOf(type) + i
    relTypes[s] = type
    return s
  }
  const persisted: string[] = []
  const names = [...parts.keys()].sort()
  for (const owner of ['', ...names]) {
    const rels = relsByOwner.get(owner) ?? []
    const sink: RelSink = { refs: new Set(), short: shortFor }
    if (owner !== '') normalize(parts.get(owner)!, owner, ctx, rels, media, sink)
    for (const r of rels) {
      if (sink.refs.has(r.id)) continue
      if (r.external) persisted.push([owner, shortFor(r.type), r.target, 'ext'].join('\t'))
      else {
        const abs = resolveTarget(owner, r.target)
        persisted.push([owner, shortFor(r.type), media.get(abs) ?? abs].join('\t'))
      }
    }
  }
  persisted.sort()
  for (const n of names) {
    const root = parts.get(n)!
    if (n.startsWith('docProps/')) scrubDocProps(n, root)
    sortPart(n, root)
  }
  // a picture no relationship names is out of the document (a removed picture watermark the
  // engine leaves behind): not kept, as Word drops it on its next save
  const named = new Set<string>()
  for (const [owner, rels] of relsByOwner)
    for (const r of rels) if (!r.external) named.add(resolveTarget(owner, r.target))
  // (a kept part's own relationships under word/media/_rels/ are no target, and stay)
  const orphan = (n: string) =>
    n.startsWith('word/media/') && !n.includes('/_rels/') && !named.has(n)
  const verbatim = new Map<string, Uint8Array>()
  for (const [n, d] of pkg) {
    if (n === '[Content_Types].xml' || isProcessed(n) || media.has(n)) continue
    if (orphan(n)) continue
    if (n.endsWith('.rels') && (ownerOfRels(n) === '' || isProcessed(ownerOfRels(n)))) continue
    verbatim.set(n, d)
  }
  // a media part's Override follows it to its new name; Defaults and Overrides sorted
  const ct = parseXml(dec(ctBytes), '[Content_Types].xml')
  const seen = new Set<string>()
  ct.kids = kidsEl(ct).filter((k) => {
    if (k.name !== 'Override') return true
    const at = k.attrs.find(([a]) => a === 'PartName')
    const name = at?.[1].replace(/^\//, '') ?? ''
    if (orphan(name) || (TIME_PARTS.includes(name) && !parts.has(name))) return false
    const target = at ? media.get(name) : undefined
    if (at && target) at[1] = '/word/' + target
    if (at && seen.has(at[1])) return false
    if (at) seen.add(at[1])
    return true
  })
  const key = (e: XEl) =>
    e.name + '|' + (attr(e, 'Extension') ?? attr(e, 'PartName') ?? '').toLowerCase()
  ct.kids = kidsEl(ct).sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
  const commentXids = new Map(
    [...ctx.cm].filter(([n]) => /^\d+$/.test(n)).map(([n, symbol]) => [symbol, n]),
  )
  return {
    main,
    parts,
    names,
    mediaBytes,
    verbatim,
    persisted,
    relTypes,
    contentTypes: ct,
    commentXids,
  }
}
