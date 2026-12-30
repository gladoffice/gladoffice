// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The Word document's side parts: comments, notes, fields, headers and footers, pictures, styles, revisions (docx.ts).
import type { Editor } from '@tiptap/core'
import {
  nextNoteId,
  pendingHeadingLevel,
  readPageColor,
  type CommentInfo,
  type NoteInfo,
} from '@gladoffice/docx-engine'
import type { FloatSpec } from '@gladoffice/docs-core/ai/floating-ops'
import type { AiNotesAccess, NoteKind } from '@gladoffice/docs-core/ai/note-ops'
import type { AiCommentsAccess, AiHeaderFooterAccess } from '@gladoffice/docs-core/ai/tools'
import type { HfStore } from '@gladoffice/docs-core/ai/hf-access'
import type { AiHfState } from '@gladoffice/docs-core/ai/protocol'
import type { PendingNumberingPort } from '@gladoffice/docs-core/editor/pending-numbering'
import { fieldMarks, hasFieldFlag } from '@gladoffice/docs-core/editor/field-codes'
import { wordTimes } from '@gladoffice/platform/wall-time'
import { pictureFit } from '@gladoffice/ooxml-repair'
import { jpegOrientation, jpegUpright } from '@gladoffice/ooxml-repair/hidden-data'
import { withoutFallbacks } from '@gladoffice/ooxml-repair/opc'
import { readImageSource } from './image-source'
import { officePicture } from './picture-convert'
import { imageSize } from './image-size'
import { readZipDirectory, readZipEntryText } from '../limits'
import {
  replaceElsewhere,
  settleElsewhere,
  UNSUPPORTED_IMAGE,
  type Modules,
  type OpenDocument,
} from './docx'
import { hfState, setStrips } from './docx-sections'
import type { ApplyOptions } from './docx-apply'

const CLI_COMMENT_AUTHOR = 'AI Assistant'

export function commentsAccess(
  doc: OpenDocument,
  reply: { author?: string } = {},
  author = CLI_COMMENT_AUTHOR,
): AiCommentsAccess {
  const { side } = doc
  return {
    list: () => side.comments,
    add: (range, text, meta) => {
      const id = doc.mods.comments.nextCommentId(side.comments)
      if (!doc.mods.comments.addCommentToRange(doc.editor, range.from, range.to, id)) return null
      side.comments.push({
        id,
        author: meta.author ?? author,
        ...(meta.initials ? { initials: meta.initials } : {}),
        ...wordTimes(),
        text,
      })
      side.commentsDirty = true
      return id
    },
    remove: (id) => {
      const victims = new Set([
        id,
        ...side.comments.filter((c) => c.parentId === id).map((c) => c.id),
      ])
      if (!side.comments.some((c) => c.id === id)) return false
      for (const v of victims) doc.mods.comments.removeCommentFromDoc(doc.editor, v)
      side.comments = side.comments.filter((c) => !victims.has(c.id))
      side.commentsDirty = true
      return true
    },
    reply: (parentId, text) => {
      const id = doc.mods.comments.nextCommentId(side.comments)
      if (!doc.mods.comments.addReplyToCommentRange(doc.editor, parentId, id)) return false
      side.comments.push({
        id,
        author: reply.author ?? author,
        ...wordTimes(),
        text,
        parentId,
      })
      side.commentsDirty = true
      return true
    },
    resolve: (id, done = true) => {
      if (!side.comments.some((c) => c.id === id)) return false
      side.comments = side.comments.map((c) =>
        c.id === id || c.parentId === id ? { ...c, done } : c,
      )
      side.commentsDirty = true
      return true
    },
    edit: (id, text) => {
      if (!side.comments.some((c) => c.id === id)) return false
      side.comments = side.comments.map((c) => (c.id === id ? { ...c, text } : c))
      side.commentsDirty = true
      return true
    },
  }
}

export function notesAccess(doc: OpenDocument): AiNotesAccess {
  const { side } = doc
  const listOf = (kind: NoteKind) => (kind === 'footnote' ? side.footnotes : side.endnotes)
  const setList = (kind: NoteKind, next: NoteInfo[]) => {
    if (kind === 'footnote') side.footnotes = next
    else side.endnotes = next
    side.notesDirty = true
  }
  return {
    list: listOf,
    add: (kind, text) => {
      const id = nextNoteId(listOf(kind), doc.parsed.separatorIds?.[kind])
      setList(kind, [...listOf(kind), { id, text }])
      return id
    },
    remove: (kind, id) => {
      if (!listOf(kind).some((n) => n.id === id)) return false
      setList(
        kind,
        listOf(kind).filter((n) => n.id !== id),
      )
      return true
    },
    replace: (kind, id, next) => {
      if (!listOf(kind).some((n) => n.id === id)) return false
      setList(
        kind,
        listOf(kind).map((n) => (n.id === id ? next : n)),
      )
      return true
    },
    protectedMarkBlock: (kind, id) =>
      doc.mods.noteOps.protectedNoteMarkBlock(
        doc.editor.state.doc,
        (block) => protectedXml(doc, block),
        kind,
        id,
      ),
  }
}

interface NoteSummary {
  kind: NoteKind
  id: string
  /** display number by document order of the reference marks; absent when the text has no mark */
  num?: number
  blockIndex?: number
  text: string
}

/** Footnotes and endnotes with the block holding their reference mark; ids as delete_note takes them. */
export function listNotes(doc: OpenDocument): NoteSummary[] {
  const anchors = doc.mods.noteOps.noteAnchors(doc.editor.state.doc)
  // marks inside protected blocks are only in the block XML; the parse numbered those
  const inXml = new Map<string, number>()
  doc.editor.state.doc.forEach((block, _offset, blockIndex) => {
    if (block.type.name !== 'docProtected') return
    const xml = protectedXml(doc, block)
    for (const m of xml.matchAll(/<w:(footnote|endnote)Reference\b[^>]*\bw:id="([^"]+)"/g)) {
      inXml.set(`${m[1]}:${m[2]}`, blockIndex)
    }
  })
  const parsedNumbers = doc.parsed.noteNumbers as Record<string, number> | undefined
  const summarize = (kind: NoteKind, notes: NoteInfo[]) =>
    notes.map((n) => {
      const key = `${kind}:${n.id}`
      const a = anchors.get(key)
      const xmlBlock = inXml.get(key)
      const num = a?.num ?? parsedNumbers?.[key]
      const blockIndex = a?.blockIndex ?? xmlBlock
      return {
        kind,
        id: n.id,
        ...(num !== undefined ? { num } : {}),
        ...(blockIndex !== undefined ? { blockIndex } : {}),
        text: n.text,
      }
    })
  return [...summarize('footnote', doc.side.footnotes), ...summarize('endnote', doc.side.endnotes)]
}

interface FieldSummary {
  blockIndex: number
  /** field keyword: SEQ, REF, DATE, PAGE, TOC … */
  type: string
  /** full instruction text */
  instr: string
  /** cached result as the document shows it */
  result: string
  /** Word recomputes the field when the file opens */
  dirty: boolean
  /** the field sits in a protected block (only Word or updateFields-free rebuilds change it) */
  protected?: true
}

const keywordOf = (instr: string) => /^\s*([A-Za-z]+)/.exec(instr)?.[1]?.toUpperCase() ?? ''

const decode = (t: string) =>
  t
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

const isDirty = (attrs: string) => /\bw:dirty="(?:true|1)"/.test(attrs)

/** complex (fldChar) fields at depth 1 and fldSimple fields in a block's or a part's XML */
function xmlFields(xml: string): Array<Omit<FieldSummary, 'blockIndex' | 'protected'>> {
  const out: Array<Omit<FieldSummary, 'blockIndex' | 'protected'>> = []
  const add = (instr: string, result: string, dirty: boolean) => {
    // a field deleted with Track Changes on keeps its marks without an instruction
    if (instr) out.push({ type: keywordOf(instr), instr, result: decode(result), dirty })
  }
  let depth = 0
  let instr = ''
  let result: string | null = null
  let dirty = false
  const simple: Array<{ instr: string; dirty: boolean; result: string }> = []
  const re =
    /<w:fldChar\b([^>]*)\/?>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>|<w:t\b[^>]*>([^<]*)<\/w:t>|<w:fldSimple\b([^>]*)>|<\/w:fldSimple>/g
  for (const m of withoutFallbacks(xml).matchAll(re)) {
    if (m[1] !== undefined) {
      const type = /w:fldCharType="(\w+)"/.exec(m[1])?.[1]
      if (type === 'begin') {
        depth++
        if (depth === 1) {
          instr = ''
          result = null
          dirty = isDirty(m[1])
        }
      } else if (type === 'separate') {
        if (depth === 1) result = ''
      } else if (type === 'end') {
        if (depth === 1) add(decode(instr).trim(), result ?? '', dirty)
        depth = Math.max(0, depth - 1)
      }
    } else if (m[2] !== undefined) {
      if (depth === 1 && result === null) instr += m[2]
    } else if (m[3] !== undefined) {
      if (depth === 1 && result !== null) result += m[3]
      else if (depth === 0 && simple.length) simple[simple.length - 1]!.result += m[3]
    } else if (m[4] !== undefined) {
      simple.push({
        instr: decode(/\bw:instr="([^"]*)"/.exec(m[4])?.[1] ?? '').trim(),
        dirty: isDirty(m[4]),
        result: '',
      })
    } else {
      const done = simple.pop()
      if (done) add(done.instr, done.result, done.dirty)
    }
  }
  return out
}

function protectedXml(doc: OpenDocument, block: Editor['state']['doc']): string {
  if (typeof block.attrs.genXml === 'string') return block.attrs.genXml
  const docxIndex = block.attrs.docxIndex
  return (typeof docxIndex === 'number' ? doc.parsed.blocks[docxIndex]?.originalXml : null) ?? ''
}

/** A complex field whose begin and end sit in different top-level blocks (a table of contents). */
interface BlockFieldSpan {
  /** block holding the field's begin */
  first: number
  /** block holding its end */
  last: number
  /** field keyword: TOC, INDEX … ('' when the instruction is unreadable) */
  type: string
  instr: string
  dirty: boolean
}

/**
 * Fields that span blocks, from the fldChar runs of the protected blocks' XML. A block
 * between `first` and `last` sits inside the field's result, which Word replaces when it
 * updates the field.
 */
export function blockFieldSpans(doc: OpenDocument): BlockFieldSpan[] {
  const spans: BlockFieldSpan[] = []
  let depth = 0
  let first = -1
  let instr = ''
  let dirty = false
  doc.editor.state.doc.forEach((block, _offset, index) => {
    if (block.type.name !== 'docProtected') return
    const re =
      /<w:fldChar\b([^>]*\bw:fldCharType="(\w+)"[^>]*)>|<w:instrText\b[^>]*>([\s\S]*?)<\/w:instrText>/g
    for (const m of protectedXml(doc, block).matchAll(re)) {
      if (m[2] === 'begin') {
        if (depth === 0) {
          first = index
          instr = ''
          dirty = isDirty(m[1]!)
        }
        depth++
      } else if (m[2] === 'end' && depth > 0) {
        depth--
        if (depth === 0 && index > first)
          spans.push({
            first,
            last: index,
            type: keywordOf(instr),
            instr: decode(instr).trim(),
            dirty,
          })
      } else if (m[3] !== undefined && depth === 1) instr += m[3]
    }
  })
  return spans
}

/** `listFields` with the fields that span blocks: a table of contents, once, without its text. */
export function readFields(doc: OpenDocument): object[] {
  const spans = blockFieldSpans(doc).map(({ first, last, ...field }) => ({
    blockIndex: first,
    lastBlockIndex: last,
    ...field,
    protected: true,
  }))
  return [...listFields(doc), ...spans].sort((a, b) => a.blockIndex - b.blockIndex)
}

/** The fields of the headers and footers, by part: they have no block. */
export function headerFooterFields(docx: Uint8Array): object[] {
  const parts = readZipDirectory(docx)?.entries ?? []
  return parts.flatMap((entry) => {
    const part = /^word\/((?:header|footer)\d*\.xml)$/.exec(entry.name)?.[1]
    return part
      ? xmlFields(readZipEntryText(docx, entry) ?? '').map((field) => ({ part, ...field }))
      : []
  })
}

/** The field a new block placed after block `after` would land inside, if any. */
export function fieldAround(spans: BlockFieldSpan[], after: number): BlockFieldSpan | undefined {
  return spans.find((s) => s.first <= after && after < s.last)
}

/** A span's name in messages: "the TOC field (blocks 2-9)". */
export function fieldSpanName(span: BlockFieldSpan): string {
  return `the ${span.type ? `${span.type} ` : ''}field (blocks ${span.first}-${span.last})`
}

/** Every field with its block: editable inline fields from the editor, the rest from the block XML. */
export function listFields(doc: OpenDocument): FieldSummary[] {
  const out: FieldSummary[] = []
  doc.editor.state.doc.forEach((block, _offset, blockIndex) => {
    if (block.type.name === 'docProtected') {
      for (const f of xmlFields(protectedXml(doc, block))) {
        out.push({ blockIndex, ...f, protected: true })
      }
      return
    }
    // a result split by formatting is one field: join text nodes that touch and carry the same mark
    type FieldMark = Editor['state']['doc']['marks'][number]
    let prev: { mark: FieldMark; end: number; field: FieldSummary } | null = null
    block.descendants((node, pos) => {
      const marks = fieldMarks(node)
      const instr = marks.find((m) => m.type.name === 'instrField')
      const ref = marks.find((m) => m.type.name === 'refField')
      const mark = instr ?? ref
      if (!mark) return true
      // a citation's runs (docs-citation-fields.md) share a field id but not their part
      const sameField =
        prev?.mark.eq(mark) ||
        (mark.attrs.fieldId != null && prev?.mark.attrs.fieldId === mark.attrs.fieldId)
      if (node.isText && prev && prev.end === pos && sameField) {
        prev.field.result += node.text ?? ''
        prev.end += node.nodeSize
        return true
      }
      const field: FieldSummary = instr
        ? {
            blockIndex,
            type: keywordOf(String(instr.attrs.instr)),
            instr: String(instr.attrs.instr),
            result: node.text ?? '',
            dirty:
              instr.attrs.dirty === true ||
              [instr.attrs.code, instr.attrs.simple].some((xml) => hasFieldFlag(xml, 'dirty')),
          }
        : {
            blockIndex,
            type: 'REF',
            instr: mark.attrs.instr
              ? String(mark.attrs.instr).trim()
              : `REF ${String(mark.attrs.name)} \\h`,
            result: node.text ?? '',
            dirty: mark.attrs.dirty === true,
          }
      out.push(field)
      prev = { mark, end: pos + node.nodeSize, field }
      return true
    })
  })
  return out
}

interface HeaderFooterState extends AiHfState {
  /** the default header's watermark: text, picture, or none; pending set_watermark results included */
  watermark: WatermarkState
}

type WatermarkState =
  | { kind: 'none'; text: null }
  | { kind: 'text'; text: string }
  | { kind: 'picture'; text: null; widthPt: number; heightPt: number; washout: boolean }

function watermarkState(doc: OpenDocument): WatermarkState {
  const { side, parsed } = doc
  if (side.watermark !== undefined) {
    const wm = side.watermark
    if (wm === null) return { kind: 'none', text: null }
    if ('image' in wm) {
      // the frame is sized against the page on save; report the natural size until then
      const box = { widthPt: (wm.image.widthPx * 72) / 96, heightPt: (wm.image.heightPx * 72) / 96 }
      const f = wm.scale === undefined ? 1 : wm.scale / 100
      return {
        kind: 'picture',
        text: null,
        widthPt: Math.round(box.widthPt * f * 100) / 100,
        heightPt: Math.round(box.heightPt * f * 100) / 100,
        washout: wm.washout !== false,
      }
    }
    return { kind: 'text', text: wm.text }
  }
  if (side.watermarkText) return { kind: 'text', text: side.watermarkText }
  const pic = parsed.watermarkPicture
  if (pic)
    return {
      kind: 'picture',
      text: null,
      widthPt: pic.widthPt,
      heightPt: pic.heightPt,
      washout: pic.washout,
    }
  return { kind: 'none', text: null }
}

const docLang = (doc: OpenDocument) =>
  doc.mods.hfAccess.dateLang(doc.parsed.docDefaults, doc.editor.state.doc)

function hfStore(doc: OpenDocument): HfStore {
  const { side } = doc
  return {
    lang: () => docLang(doc),
    state: () => hfState(doc),
    setStrips: (next) => setStrips(doc, next),
    variantOn: (view) => (view === 'first' ? side.titlePg : side.evenOddHf),
    setVariant(view, on) {
      if (view === 'first') {
        side.titlePg = on
        side.titlePgDirty = true
      } else {
        side.evenOddHf = on
        side.evenOddHfDirty = true
      }
    },
  }
}

export function headerFooterState(doc: OpenDocument): HeaderFooterState {
  return { ...doc.mods.hfAccess.readHf(hfStore(doc)), watermark: watermarkState(doc) }
}

/** The same requests as the app's (hf-access.ts), against the CLI's side state. */
export function headerFooterAccess(doc: OpenDocument): AiHeaderFooterAccess {
  return {
    read: () => headerFooterState(doc),
    texts: () => doc.mods.hfAccess.hfTexts(hfStore(doc)),
    set: (req) => doc.mods.hfAccess.setHf(hfStore(doc), req),
  }
}

const IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif'])

/**
 * The app's insert_image / insert_picture download through the renderer
 * bridge and measure with an <img>; neither exists here, so the node is built
 * from the bytes directly, then the executor is told the document is still
 * the one it saw. `picture` = the sized / floating insert_picture variant.
 */
export async function insertImage(
  doc: OpenDocument,
  op: Record<string, unknown>,
  opts: ApplyOptions,
  picture = false,
): Promise<{ output?: string; error?: string }> {
  const url = typeof op.url === 'string' ? op.url.trim() : ''
  if (!url) return { error: 'url must be a local path, a data: URL or an http(s) URL' }
  if (!opts.ctx) return { error: 'image sources need a path context' }
  const source = await readImageSource(url, opts.ctx, opts.baseDir)
  if (!source) return { error: `image not found or not downloadable: ${url}` }
  const stored = imageSize(source.bytes)
  if (!stored || !source.mime || !IMAGE_MIMES.has(source.mime)) {
    return { error: UNSUPPORTED_IMAGE }
  }
  // a phone JPEG turned by its Exif orientation shows turned (5-8: sides swapped); the redraw
  // below bakes the turn in, since not every reader of the Word file applies it
  const orientation = stored.mime === 'image/jpeg' ? jpegOrientation(source.bytes) : 1
  const size = orientation >= 5 ? { ...stored, width: stored.height, height: stored.width } : stored
  const at = doc.mods.floating.insertPosition(doc.editor, op.afterBlockIndex)
  if ('error' in at) return { error: at.error }
  let float: FloatSpec | undefined
  if (picture && op.float !== undefined) {
    const r = doc.mods.floating.resolveFloat(op.float)
    if ('error' in r) return { error: r.error }
    float = r.float
  }
  const build = (
    bytes: Uint8Array,
    natural: typeof size,
    sized?: { width: string; height: string },
  ) =>
    doc.mods.floating.pictureNode({
      base64: Buffer.from(bytes).toString('base64'),
      mime: natural.mime,
      naturalWidth: natural.width,
      naturalHeight: natural.height,
      label: picture ? 'Picture' : 'Image',
      ...(picture
        ? {
            width: op.width,
            height: op.height,
            float,
            ...(typeof op.altText === 'string' ? { altText: op.altText } : {}),
          }
        : { width: `${Math.min(natural.width, Number(op.maxWidthPx) || 480)}px` }),
      ...sized,
    })
  let built = build(source.bytes, size)
  if ('error' in built) return { error: built.error }
  // a picture far larger than it shows is drawn again at twice its size (architecture.md,
  // Office compatibility on save, pictures); a GIF may move, so it stays
  const fit =
    size.mime !== 'image/gif' &&
    (pictureFit(size, { width: built.widthPx, height: built.heightPx }) ??
      (orientation > 1 ? size : null))
  const fitted = fit && (await officePicture(source.original, fit))
  // officePicture hands the bytes back as they came when nothing could draw them
  const fittedSize = fitted && fitted !== source.original && imageSize(fitted)
  const upright = !fittedSize && orientation > 1 ? jpegUpright(source.bytes) : null
  if (fittedSize && (fittedSize.width < size.width || orientation > 1)) {
    const shown = { width: `${built.widthPx}px`, height: `${built.heightPx}px` }
    built = build(fitted, fittedSize, shown)
    if ('error' in built) return { error: built.error }
  } else if (upright) {
    // no browser to bake the turn in: the drawing turns the stored pixels, its frame their sides
    const [w, h] =
      orientation >= 5 ? [built.heightPx, built.widthPx] : [built.widthPx, built.heightPx]
    const frame = build(upright.bytes, stored, { width: `${w}px`, height: `${h}px` })
    if ('error' in frame) return { error: frame.error }
    Object.assign(frame.node.attrs!, {
      imageRotDeg: upright.rotDeg || null,
      imageFlipH: upright.flipH,
      imageFlipV: upright.flipV,
    })
    built = { ...frame, widthPx: built.widthPx, heightPx: built.heightPx }
  }
  doc.editor.chain().insertContentAt(at.pos, built.node).run()
  return {
    output: `Inserted the ${float ? 'floating ' : ''}${picture ? 'picture' : 'image'} (${built.widthPx}x${built.heightPx}px) after block ${at.after}.`,
  }
}

/** set_header_footer's image read from a path / data: / http(s) URL into the op's `picture` (hf-access.ts). */
export async function headerFooterPicture(
  op: Record<string, unknown>,
  opts: ApplyOptions,
): Promise<{ input: Record<string, unknown> } | { error: string }> {
  const { image, ...rest } = op
  const url = String(image).trim()
  if (!opts.ctx) return { error: 'image sources need a path context' }
  const source = url ? await readImageSource(url, opts.ctx, opts.baseDir) : null
  if (!source) return { error: `image not found or not downloadable: ${url}` }
  const size = imageSize(source.bytes)
  if (!size || !source.mime || !IMAGE_MIMES.has(source.mime)) return { error: UNSUPPORTED_IMAGE }
  const base64 = Buffer.from(source.bytes).toString('base64')
  const picture = { base64, mime: source.mime, widthPx: size.width, heightPx: size.height }
  return { input: { ...rest, picture } }
}

/** set_watermark with an image: the app downloads through the renderer bridge; here the bytes come from a path / data: / http(s) URL. */
export async function setPictureWatermark(
  doc: OpenDocument,
  op: Record<string, unknown>,
  opts: ApplyOptions,
): Promise<{ output?: string; error?: string }> {
  const url = String(op.image).trim()
  if (!url) return { error: 'image must be a local path, a data: URL or an http(s) URL' }
  if (!opts.ctx) return { error: 'image sources need a path context' }
  const source = await readImageSource(url, opts.ctx, opts.baseDir)
  if (!source) return { error: `image not found or not downloadable: ${url}` }
  const size = imageSize(source.bytes)
  if (!size || !source.mime || !IMAGE_MIMES.has(source.mime)) {
    return { error: UNSUPPORTED_IMAGE }
  }
  const resolved = doc.mods.floating.resolvePictureWatermark(op, {
    base64: Buffer.from(source.bytes).toString('base64'),
    mime: source.mime as 'image/png' | 'image/jpeg' | 'image/gif',
    widthPx: size.width,
    heightPx: size.height,
  })
  if ('error' in resolved) return { error: resolved.error }
  doc.side.watermark = resolved.spec
  return { output: `Picture watermark set (${size.width}x${size.height}px source).` }
}

/** replace_picture headless: the bytes come from a path, a data: URL or an http(s) URL, the attrs from Change Picture's own code. */
export async function replacePicture(
  doc: OpenDocument,
  op: Record<string, unknown>,
  opts: ApplyOptions,
): Promise<{ output?: string; error?: string }> {
  const { pictureTools, imageActions } = doc.mods
  const target = pictureTools.pictureBlock(doc.editor.state.doc, op.blockIndex, op.pictureIndex)
  if ('error' in target) return { error: target.error }
  const url = typeof op.url === 'string' ? op.url.trim() : ''
  if (!url) return { error: 'url must be a local path, a data: URL or an http(s) URL' }
  if (!opts.ctx) return { error: 'image sources need a path context' }
  const source = await readImageSource(url, opts.ctx, opts.baseDir).catch((err: unknown) => ({
    error: `cannot read ${url}: ${err instanceof Error ? err.message : String(err)}`,
  }))
  if (!source) return { error: `image not found or not downloadable: ${url}` }
  if ('error' in source) return source
  const size = imageSize(source.bytes)
  if (!size || !source.mime || !IMAGE_MIMES.has(source.mime)) return { error: UNSUPPORTED_IMAGE }
  const image = {
    base64: Buffer.from(source.bytes).toString('base64'),
    mime: source.mime as 'image/png' | 'image/jpeg' | 'image/gif',
  }
  const attrs = imageActions.replacedPictureAttrs(target.attrs, image, size)
  const { tr } = doc.editor.state
  doc.editor.view.dispatch(pictureTools.setPictureAttrs(tr, target.pos, target.node, attrs))
  return {
    output: `Updated the picture in block ${op.blockIndex} (now ${attrs.imageWidthPx}x${attrs.imageHeightPx}px).`,
  }
}

type DocExtras = NonNullable<Parameters<Modules['tools']['executeTool']>[10]>

/** styles.xml catalog plus this batch's define_style entries, and the header watermark. */
export function docExtras(doc: OpenDocument): DocExtras {
  return {
    revisionSource: () => doc.parsed,
    settleElsewhere: (mode) => settleElsewhere(doc, mode),
    replaceElsewhere: (hits, author) => replaceElsewhere(doc, hits, author),
    styles: {
      lang: docLang(doc),
      list: () => listStyles(doc),
      upsert: (up) => {
        const prev = doc.side.styleUpserts.get(up.styleId)
        doc.side.styleUpserts.set(
          up.styleId,
          prev
            ? {
                ...prev,
                ...up,
                pPr: up.pPr || prev.pPr ? { ...prev.pPr, ...up.pPr } : undefined,
                rPr: up.rPr || prev.rPr ? { ...prev.rPr, ...up.rPr } : undefined,
              }
            : up,
        )
        return null
      },
    },
    watermark: {
      current: () => watermarkState(doc).text,
      set: (spec) => {
        doc.side.watermark = spec
        return null
      },
    },
    // the Design tab's page color and theme presets, written on save
    design: {
      pageColor: () =>
        doc.side.pageColor !== undefined ? doc.side.pageColor : readPageColor(doc.parsed),
      ...doc.mods.themePresets.englishDesignPresets(),
      set(patch) {
        if (patch.pageColor !== undefined) doc.side.pageColor = patch.pageColor
        if (patch.fonts) doc.side.themeFonts = patch.fonts
        if (patch.colors) doc.side.themeColors = patch.colors
      },
    },
    paraIdOf: doc.mods.blockIds.paraIdLookup(doc.parsed.blocks),
    lists: listsAccess(doc),
    normalSizeHalfPoints: doc.mods.paraUnits.normalSizeOf(doc.parsed),
  }
}

/** the pending numbering; the save writes what is used (docs-shared-agent.md, List numbering) */
export const listsAccess = (doc: OpenDocument): PendingNumberingPort => ({
  parsed: () => doc.parsed.numbering,
  get: () => doc.side.numbering,
  set: (next) => {
    doc.side.numbering = next
  },
})

interface StyleSummary {
  styleId: string
  name: string
  type: 'paragraph' | 'character' | 'table'
  basedOn?: string
  headingLevel?: number
  /** blocks (paragraphs, headings, list items, runs) carrying the style */
  inUse: number
  /** defined or changed by this batch, not saved yet */
  pending?: boolean
}

/** Every style the document defines (plus pending define_style entries), with usage counts. */
export function listStyles(doc: OpenDocument): StyleSummary[] {
  const counts = new Map<string, number>()
  const headings = new Map<number, number>()
  const bump = (id: string) => counts.set(id, (counts.get(id) ?? 0) + 1)
  doc.editor.state.doc.descendants((node) => {
    if (typeof node.attrs?.styleId === 'string' && node.attrs.styleId) bump(node.attrs.styleId)
    else if (node.type.name === 'docHeading') {
      const level = Number(node.attrs.level) || 1
      headings.set(level, (headings.get(level) ?? 0) + 1)
    }
    for (const mark of node.marks) {
      if (typeof mark.attrs?.styleId === 'string' && mark.attrs.styleId) bump(mark.attrs.styleId)
    }
    return true
  })
  const out = new Map<string, StyleSummary>()
  for (const s of doc.parsed.styles.values()) {
    if (s.linkedCharShell) continue
    let inUse = counts.get(s.styleId) ?? 0
    if (s.headingLevel && /^Heading[1-9]$/.test(s.styleId))
      inUse += headings.get(s.headingLevel) ?? 0
    out.set(s.styleId, {
      styleId: s.styleId,
      name: s.name,
      type: s.type,
      ...(s.basedOn ? { basedOn: s.basedOn } : {}),
      ...(s.headingLevel ? { headingLevel: s.headingLevel } : {}),
      inUse,
    })
  }
  const parsed = (id: string) => doc.parsed.styles.get(id)
  for (const up of doc.side.styleUpserts.values()) {
    const cur = out.get(up.styleId)
    const basedOn = up.basedOn === undefined ? cur?.basedOn : (up.basedOn ?? undefined)
    const headingLevel = pendingHeadingLevel(
      up.styleId,
      (id) => doc.side.styleUpserts.get(id),
      parsed,
    )
    out.set(up.styleId, {
      styleId: up.styleId,
      name: up.name ?? cur?.name ?? up.styleId,
      type: cur?.type ?? up.type ?? 'paragraph',
      ...(basedOn ? { basedOn } : {}),
      ...(headingLevel ? { headingLevel } : {}),
      inUse: cur?.inUse ?? counts.get(up.styleId) ?? 0,
      pending: true,
    })
  }
  return [...out.values()]
}

interface CommentSummary extends CommentInfo {
  blockIndex?: number
  anchorText?: string
}

/** Every comment with the block its anchor sits in, ids as reply_comment / resolve_comment / delete_comment take them. */
export function listComments(doc: OpenDocument): CommentSummary[] {
  const anchors = doc.mods.protocol.commentAnchors(doc.editor)
  return doc.side.comments.map((c) => {
    const a = anchors.get(c.parentId ?? c.id)
    const base = { ...c, done: c.done === true }
    return a ? { ...base, blockIndex: a.blockIndex, anchorText: a.excerpt } : base
  })
}

interface RevisionSummary {
  /** positional: r1 = first pending change in document order; renumbered after every edit */
  id: string
  type: 'insertion' | 'deletion' | 'formatting' | 'move'
  kind: string
  author: string
  date?: string
  blockIndex: number
  text: string
  /** formatting changes: `field: old → new` pairs */
  change?: string
}

/** where tracked changes stay that accept_changes and reject_changes cannot settle */
export const changesLeft = (doc: OpenDocument): string[] =>
  doc.mods.unsettled.placesLeft(doc.editor.state.doc, doc.parsed)

/** Pending tracked changes in document order, ids as accept_changes / reject_changes take them. */
export function listRevisions(doc: OpenDocument): RevisionSummary[] {
  return doc.mods.revisionOps
    .listRevisionEntries(doc.editor.state.doc)
    .map(({ from: _from, to: _to, ...rest }) => rest)
}
