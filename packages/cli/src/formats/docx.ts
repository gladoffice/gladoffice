// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { clipText } from '../preview'
import { formulaLatexOf } from './formula-latex'
import { decodeEntities } from './epub'
import type { Editor } from '@tiptap/core'
import { chartPartPatches } from '@gladoffice/docs-core/chart-part-patches'
import { smartArtOutline } from '@gladoffice/docs-core/editor/smartart'
import { diagramOfAttrs } from '@gladoffice/docs-core/editor/smartart-attrs'
import { refreshDataBindings } from '@gladoffice/docs-core/docx-data-binding'
import { writeDataBindings } from '@gladoffice/docs-core/docx-data-binding-write'
import {
  buildBlankDocx,
  parseDocx,
  readSections,
  saveDocx,
  replaceOutside,
  rtlByStyle,
  settleOutside,
  type CommentInfo,
  type FindHits,
  type HeaderFooter,
  type NoteInfo,
  type SaveOptions,
  type SourceInfo,
  type StyleUpsert,
  type PictureWatermarkSpec,
  type ThemeColors,
  type ThemeFonts,
  type WatermarkSpec,
} from '@gladoffice/docx-engine'
import {
  EMPTY_PENDING_NUMBERING,
  pendingNumberingDirty,
  pruneUnreferencedNumbering,
  type PendingNumbering,
} from '@gladoffice/docs-core/editor/pending-numbering'
import { ensureDom } from '../dom'
import { CliError, EXIT } from '../result'
import { headingLevelOf } from '@gladoffice/docs-core/editor/headings'
import { heldMarks } from '@gladoffice/docs-core/ai/held-marks'
import { PARAGRAPH_MARKUP_KEPT } from '@gladoffice/docs-core/editor/convert/field-refusal'
import { sectionSave } from './docx-sections'
import {
  hfDocStrips,
  trailingTitlePg,
  type HfDocStrips,
} from '@gladoffice/docs-core/editor/hf-sections'
export { documentHtml, warnHiddenText, fillFromHtml } from './docx-html'
export { notesInHtml, notesMarkdown } from '@gladoffice/docs-core/export-content'
export { importDesignMdDocx, applyDocOps } from './docx-apply'
export type { DocOpsOutcome } from './docx-apply'
export {
  changesLeft,
  listNotes,
  readFields,
  headerFooterFields,
  headerFooterState,
  listStyles,
  listComments,
  listRevisions,
} from './docx-access'
export { docsCatalog } from './docx-catalog'

export const UNSUPPORTED_IMAGE =
  'unsupported image format (png, jpg and gif embed; webp and avif need Chrome, Chromium or Edge to become png or jpg)'

/**
 * The Word editing surface lives in @gladoffice/docs-core (Tiptap document,
 * restricted-HTML parser, op executor, save plan), shared with the Docs
 * editor. Those modules are framework-free but need a DOM, so gladoffice runs
 * them under jsdom. They are loaded lazily, after the DOM exists.
 */
export async function docsModules() {
  await ensureDom()
  const [
    { Editor },
    extensions,
    convert,
    protocol,
    ops,
    tools,
    locale,
    comments,
    hfAccess,
    revisions,
    pageSetup,
    revisionOps,
    unsettled,
    elsewhere,
    floating,
    noteOps,
    tableOps,
    blockIds,
    blockIdFields,
    referenceTools,
    themePresets,
    pictureTools,
    imageActions,
    paraUnits,
    listOps,
    accessibility,
  ] = await Promise.all([
    import('@tiptap/core'),
    import('@gladoffice/docs-core/editor/extensions'),
    import('@gladoffice/docs-core/editor/convert'),
    import('@gladoffice/docs-core/ai/protocol'),
    import('@gladoffice/docs-core/ai/ops'),
    import('@gladoffice/docs-core/ai/tools'),
    import('@gladoffice/docs-core/i18n/locale'),
    import('@gladoffice/docs-core/editor/comments'),
    import('@gladoffice/docs-core/ai/hf-access'),
    import('@gladoffice/docs-core/editor/revisions'),
    import('@gladoffice/docs-core/ai/page-setup'),
    import('@gladoffice/docs-core/ai/revision-ops'),
    import('@gladoffice/docs-core/editor/unsettled-changes'),
    import('@gladoffice/docs-core/editor/settle-elsewhere'),
    import('@gladoffice/docs-core/ai/floating-ops'),
    import('@gladoffice/docs-core/ai/note-ops'),
    import('@gladoffice/docs-core/ai/table-ops'),
    import('@gladoffice/docs-core/ai/block-ids'),
    import('@gladoffice/docs-core/ai/block-id-fields'),
    import('@gladoffice/docs-core/ai/reference-tools'),
    import('@gladoffice/docs-core/editor/theme-presets'),
    import('@gladoffice/docs-core/ai/picture-tools'),
    import('@gladoffice/docs-core/editor/image-actions'),
    import('@gladoffice/docs-core/editor/para-units'),
    import('@gladoffice/docs-core/ai/list-ops'),
    import('@gladoffice/docs-core/accessibility'),
  ])
  // <formula> and $LaTeX$ build equations with the LaTeX parser, which loads on its own
  const equation = await import('@gladoffice/docs-core/editor/equation')
  await equation.latexParserReady
  // the list, tab-stop and row-height ops' signatures and code, which the app loads on use
  await (await import('@gladoffice/docs-core/ai/more-op-catalog')).loadMoreOps()
  locale.setModuleLang('en')
  return {
    Editor,
    extensions,
    convert,
    equation,
    protocol,
    ops,
    tools,
    comments,
    hfAccess,
    revisions,
    pageSetup,
    revisionOps,
    unsettled,
    elsewhere,
    floating,
    noteOps,
    tableOps,
    blockIds,
    blockIdFields,
    referenceTools,
    themePresets,
    pictureTools,
    imageActions,
    paraUnits,
    listOps,
    accessibility,
  }
}

type Parsed = Awaited<ReturnType<typeof parseDocx>>
export type Modules = Awaited<ReturnType<typeof docsModules>>

/** Header/footer parts, comments and notes live outside the ProseMirror document; edits are kept here until save. */
interface SideState {
  /** the file as writeTexts, alone in its batch, wrote it (office-texts.ts) */
  translated?: Uint8Array
  /** the parsed document-level strips; pending edits and links as the app keeps them (hf-sections.ts) */
  hfDoc: HfDocStrips
  hfEdits: Record<string, HeaderFooter>
  hfLinks: Record<string, true>
  titlePg: boolean
  evenOddHf: boolean
  titlePgDirty: boolean
  evenOddHfDirty: boolean
  comments: CommentInfo[]
  commentsDirty: boolean
  /** pending sectPr rewrites by the docxIndex of the block carrying them (section breaks, trailing) */
  sectPr: Map<number, string>
  /** define_style results by styleId, written into styles.xml on save */
  styleUpserts: Map<string, StyleUpsert>
  /** set_watermark result; undefined = header untouched */
  watermark?: WatermarkSpec | PictureWatermarkSpec | null
  /** importDesignMd: the theme part's fonts and colours, written on save */
  themeFonts?: ThemeFonts
  themeColors?: ThemeColors
  /** setDesign's page color (hex, null = none); undefined = the file's, untouched */
  pageColor?: string | null
  watermarkText: string | null
  footnotes: NoteInfo[]
  endnotes: NoteInfo[]
  notesDirty: boolean
  /** the citation sources (References), written on save when an op changed them */
  sources: SourceInfo[]
  sourcesDirty: boolean
  /**
   * List definitions the save writes when a list uses them: the new ids of `numIds` and
   * what defineList, editListLevel and setNumberingValue made (docs-shared-agent.md, List numbering)
   */
  numbering: PendingNumbering
}

export interface OpenDocument {
  parsed: Parsed
  editor: Editor
  numIds: { bullet: string; ordered: string }
  mods: Modules
  side: SideState
}

type ListKind = 'bullet' | 'ordered'

/**
 * The numId a new list of each kind takes: the document's first list of that kind, else a
 * definition of that kind the file already has, else a new id the save defines
 * (docs/spec/docs-source-roundtrip.md, Writer hygiene: every list is defined).
 */
function listNumIds(
  parsed: Parsed,
  findNumId: (blocks: Parsed['blocks'], kind: ListKind) => string | null,
): { numIds: OpenDocument['numIds']; numbering: PendingNumbering } {
  const defs = [...parsed.numbering.values()]
  // a numbering part the save creates starts from the blank template, which holds 1 and 2
  let next = defs.reduce((max, d) => Math.max(max, parseInt(d.numId, 10) || 0), 2) + 1
  const newDefs: PendingNumbering['newDefs'] = []
  const pick = (kind: ListKind): string => {
    const found =
      findNumId(parsed.blocks, kind) ??
      defs.find((d) => (d.levels[0]?.numFmt === 'bullet') === (kind === 'bullet'))?.numId
    if (found) return found
    const numId = String(next++)
    newDefs.push({ numId, kind })
    return numId
  }
  const numIds = { bullet: pick('bullet'), ordered: pick('ordered') }
  return { numIds, numbering: { ...EMPTY_PENDING_NUMBERING, newDefs } }
}

/** the pending definitions the save writes: the ones some list item uses */
function savedNumbering(doc: OpenDocument, json: unknown): SaveOptions['numbering'] {
  const used = pruneUnreferencedNumbering(doc.side.numbering, json as never)
  return pendingNumberingDirty(used) ? used : undefined
}

function sideStateOf(parsed: Parsed): Omit<SideState, 'numbering'> {
  return {
    hfDoc: hfDocStrips(parsed),
    hfEdits: {},
    hfLinks: {},
    titlePg: trailingTitlePg(parsed),
    evenOddHf: parsed.evenAndOddHeaders ?? false,
    titlePgDirty: false,
    evenOddHfDirty: false,
    comments: [...parsed.comments],
    commentsDirty: false,
    sectPr: new Map(),
    styleUpserts: new Map(),
    watermarkText: parsed.watermarkText ?? null,
    footnotes: [...parsed.footnotes],
    endnotes: [...parsed.endnotes],
    notesDirty: false,
    sources: [...parsed.sources],
    sourcesDirty: false,
  }
}

/** docs-core's 3D picture passes (docs/spec/docs-model3d.md), loaded for a file with a model */
const model3dPasses = () => import('@gladoffice/docs-core/model3d/docx')

/**
 * `use: 'read'` for a caller that edits nothing: the editor then draws no page. Drawing in
 * jsdom takes most of the time and memory of a long document, minutes and gigabytes for the
 * tables of a converted PDF.
 */
export async function openDocument(
  bytes: Uint8Array,
  use: 'read' | 'edit' = 'edit',
): Promise<OpenDocument> {
  const mods = await docsModules()
  const { mayHoldModel3d } = await import('@gladoffice/docs-core/model3d/picture')
  const passes = mayHoldModel3d(bytes) ? await model3dPasses() : null
  const pass = passes?.openModel3dDocx(bytes) ?? null
  const parsed = await parseDocx(pass?.bytes ?? bytes, { documentPass: refreshDataBindings })
  const editor = new mods.Editor({
    element: use === 'edit' ? document.createElement('div') : null,
    extensions: mods.extensions.editorExtensions,
  })
  const json = mods.convert.blocksToPmDoc(parsed.blocks, readSections(parsed))
  if (pass && passes) passes.attachModel3d(json as never, parsed.blocks, pass.found)
  // the drawn editor puts a paragraph below a last table: both count the same blocks
  if (use === 'read' && json.content?.at(-1)?.type === 'docTable')
    json.content.push({ type: 'docParagraph' })
  editor.commands.setContent(json as never)
  editor.storage.listNumbering.styles = parsed.styles
  editor.storage.listNumbering.docDefaults = parsed.docDefaults
  editor.storage.noteNumbers.file = parsed
  const { numIds, numbering } = listNumIds(parsed, mods.protocol.findNumId)
  return { parsed, editor, numIds, mods, side: { ...sideStateOf(parsed), numbering } }
}

/** accept_changes or reject_changes with `all`: the changes outside the text, where this session edited nothing */
export async function settleElsewhere(
  doc: OpenDocument,
  mode: 'accept' | 'reject',
): Promise<boolean> {
  const { heldWhole, holdsElsewhere } = doc.mods.elsewhere
  if (!holdsElsewhere(doc.parsed)) return false
  const done = await rewriteElsewhere(doc, mode, (bytes, kept) =>
    settleOutside(bytes, mode, kept, heldWhole(doc.parsed, doc.editor.state.doc)),
  )
  return done !== null
}

/** findReplace over the whole document, in the same places; how many it replaced */
export const replaceElsewhere = async (doc: OpenDocument, hits: FindHits, author?: string) =>
  (await rewriteElsewhere(doc, null, (bytes, kept) => replaceOutside(bytes, hits, author, kept))) ??
  0

async function rewriteElsewhere(
  doc: OpenDocument,
  mode: 'accept' | 'reject' | null,
  rewrite: (bytes: Uint8Array, kept: string) => ReturnType<typeof settleOutside>,
): Promise<number | null> {
  const { editedInText, takeSettled } = doc.mods.elsewhere
  const { parsed, editor, side } = doc
  const inText = editedInText(editor.state.doc)
  const hfEdited =
    inText.includes('header footer') || Object.keys({ ...side.hfEdits, ...side.hfLinks }).length > 0
  const kept = `${hfEdited ? 'header footer' : ''} ${side.notesDirty ? 'footnotes endnotes' : ''} ${side.commentsDirty ? 'comments' : ''} ${side.sectPr.size || side.titlePgDirty || inText.includes('sections') ? 'sections' : ''}`
  const done = await rewrite(parsed.internal.originalBytes, kept)
  if (!done) return null
  doc.parsed = await parseDocx(done.bytes, { documentPass: refreshDataBindings })
  editor.view.dispatch(takeSettled(editor.state.tr, parsed, doc.parsed, mode))
  const { hfDoc, comments, footnotes, endnotes, titlePg } = sideStateOf(doc.parsed)
  if (!hfEdited) side.hfDoc = hfDoc
  if (!side.commentsDirty) side.comments = comments
  if (!side.notesDirty) Object.assign(side, { footnotes, endnotes })
  if (!side.titlePgDirty) side.titlePg = titlePg
  return done.count
}

export async function blankDocument(): Promise<OpenDocument> {
  return openDocument(await buildBlankDocx({ wordDefaults: true }))
}

export async function saveDocument(doc: OpenDocument): Promise<Uint8Array> {
  if (doc.side.translated) return doc.side.translated
  if (doc.side.themeColors) {
    const { setSmartArtTheme } = await import('@gladoffice/docs-core/editor/smartart-pick')
    await setSmartArtTheme(doc.editor, doc.side.themeColors, true)
  }
  const pmJson = doc.editor.getJSON()
  const { side, parsed } = doc
  const { pmDocToSavePlan } = doc.mods.convert
  const isRtl = rtlByStyle(parsed)
  const plan = pmDocToSavePlan(pmJson as never, parsed.blocks, undefined, side.comments, isRtl)
  const sectionEdits = sectionSave(doc, plan)
  const options: SaveOptions = {
    ...sectionEdits.options,
    numbering: savedNumbering(doc, pmJson),
    titlePg: side.titlePgDirty ? side.titlePg : undefined,
    evenAndOddHeaders: side.evenOddHfDirty ? side.evenOddHf : undefined,
    comments: plan.comments ?? (side.commentsDirty ? side.comments : undefined),
    styleUpserts: side.styleUpserts.size > 0 ? [...side.styleUpserts.values()] : undefined,
    watermark: side.watermark,
    ...(side.themeFonts ? { themeFonts: side.themeFonts } : {}),
    ...(side.themeColors ? { themeColors: side.themeColors } : {}),
    ...(side.pageColor !== undefined ? { pageColor: side.pageColor } : {}),
    footnotes: side.notesDirty ? side.footnotes : undefined,
    endnotes: side.notesDirty ? side.endnotes : undefined,
    sources: side.sourcesDirty ? side.sources : undefined,
    ...(await chartPartPatches(doc.parsed, plan.chartPatches)),
    documentPass: writeDataBindings,
    paraIds: true,
  }
  const bytes = await saveDocx(doc.parsed, sectionEdits.saveBlocks, options)
  // a field the document holds, lost, refuses the save and nothing is written
  // (docs-source-roundtrip.md, Every field written once)
  const { checkFields, heldFields } =
    await import('@gladoffice/docs-core/editor/convert/field-check')
  try {
    checkFields(doc.parsed.internal.originalBytes, bytes, heldFields(pmJson as never, options))
  } catch (error) {
    const { code, check } = error as { code?: unknown; check?: unknown }
    if (code !== PARAGRAPH_MARKUP_KEPT) throw error
    throw new CliError(EXIT.conversion, (error as Error).message, { code, check })
  }
  // 3D pictures as Word 365's am3d:model3d; a camera set here is written stale (no rendering in Node)
  const { hasModel3dPictures } = await import('@gladoffice/docs-core/model3d/picture')
  if (!hasModel3dPictures(pmJson as never)) return bytes
  return (await model3dPasses()).saveModel3dDocx(bytes, pmJson as never)
}

export function closeDocument(doc: OpenDocument): void {
  doc.editor.destroy()
}

interface BlockSummary {
  index: number
  /** the block's w14:paraId: a target ({ id }) that survives index shifts */
  id?: string
  type: string
  level?: number
  /** protected blocks: image, chart, field, formula … (targets for setImageProperties / edit_chart) */
  kind?: string
  text: string
  /** native tables: grid size, merged cells and the table style, for the table ops */
  table?: ReturnType<Modules['tableOps']['describeTable']>
  /** list items: bullet or numbered, and the nesting level (0 = top) */
  list?: { kind: string; level: number }
  /** the text was clipped to the preview length; `--full` or `--max-chars` returns the rest */
  truncated?: true
  /** a 3D picture (docs/spec/docs-model3d.md): the GLB's size and the orbit camera */
  model3d?: string
  /** notes, comments and tracked changes in the block, which replaceBlocks refuses to drop */
  holds?: string[]
  /** pictures in the block's text: crop_picture / replace_picture take pictureIndex 0 to n-1 */
  pictures?: number
  /** the alternative text of each, when one has any; true: marked decorative */
  pictureAlts?: (string | true)[]
  /** a picture block: its size in px, how text wraps it (insertPicture's names) and its alt text */
  picture?: {
    widthPx: number
    heightPx: number
    wrap: string
    alt?: string
    decorative?: true
  }
}

/** the Picture tab's stored wrap values by insertPicture's float.wrap names */
const WRAP_NAMES: Record<string, string> = {
  square: 'square',
  tight: 'tight',
  through: 'tight',
  topBottom: 'topAndBottom',
  behind: 'behind',
  front: 'inFront',
}

function pictureOf(doc: OpenDocument, node: DocNode): Pick<BlockSummary, 'picture'> {
  const a = node.attrs
  if (node.type.name !== 'docProtected' || a.blockType !== 'image') return {}
  const alt = doc.mods.accessibility.altOfNode(node)
  const wrap = typeof a.imageWrap === 'string' ? a.imageWrap.split('-')[0]! : ''
  return {
    picture: {
      widthPx: Number(a.imageWidthPx),
      heightPx: Number(a.imageHeightPx),
      wrap: WRAP_NAMES[wrap] ?? 'inline',
      ...(alt?.text ? { alt: alt.text } : {}),
      ...(alt?.decorative ? { decorative: true } : {}),
    },
  }
}

const picturesOf = (doc: OpenDocument, node: DocNode) => {
  const alts = doc.mods.pictureTools.runPicturesIn(node, 0).map((picture) => {
    const alt = doc.mods.accessibility.altOfNode(picture.node)
    return alt?.decorative ?? alt?.text ?? ''
  })
  return {
    ...(alts.length ? { pictures: alts.length } : {}),
    ...(alts.some(Boolean) ? { pictureAlts: alts } : {}),
  }
}

type PmNodeOf<T> = T extends { state: { doc: infer N } } ? N : never
type DocNode = PmNodeOf<Editor>

/**
 * A block's text as a reader sees it: line breaks as \n, inline equations as $LaTeX$,
 * table cells separated by " | " and rows by \n, a protected block's visible text
 * (TOC lines, field results, a formula's LaTeX). ProseMirror's textContent drops all of
 * these, so tables ran together and equations vanished. A whole block or table row tracked as
 * inserted or deleted is marked once, not run by run (`within`).
 */
function readableText(
  node: DocNode,
  xmlOf: (docxIndex: unknown) => string | null | undefined,
  within = '',
): string {
  const revision = (node.attrs.blockRevision ?? node.attrs.rowRevision) as { kind: string } | null
  if (revision && !within) {
    const rev = revision.kind === 'del' ? '-' : '+'
    return `[${rev}${readableText(node, xmlOf, rev)}${rev}]`
  }
  if (node.type.name === 'docTableRow') {
    const cells: string[] = []
    node.forEach((cell) => {
      const paras: string[] = []
      cell.forEach((para) => paras.push(readableText(para, xmlOf, within)))
      cells.push(paras.join(' ').trim())
    })
    return cells.join(' | ')
  }
  if (node.type.name === 'docTable') {
    const rows: string[] = []
    node.forEach((row) => rows.push(readableText(row, xmlOf, within)))
    return rows.join('\n')
  }
  if (node.type.name === 'docProtected') {
    const formula = node.attrs.formulaDisplay as {
      tokens?: string[]
      latex?: string
      omml?: string
    } | null
    const latex = formulaLatexOf(formula)
    if (latex) return `$$${latex}$$`
    if (formula?.tokens?.length) return formula.tokens.join(' ')
    // the outline names the node ids editSmartArt takes, as the in-app block list does
    const diagram = diagramOfAttrs(node.attrs)
    if (diagram) return smartArtOutline(diagram)
    const xml = xmlOf(node.attrs.docxIndex)
    // previewText drops deleted text: a field paragraph with tracked changes reads from its XML
    if (!within && xml && /<w:(?:ins|del|moveFrom|moveTo)\b[^>]*(?<!\/)>/.test(xml))
      return revisionText(xml)
    return String(node.attrs.previewText ?? '').trim()
  }
  if (!node.isTextblock) return node.textContent
  const out = revisionMarked()
  node.forEach((child) => {
    const names = child.marks.map((m) => m.type.name)
    const rev = within ? '' : names.includes('del') ? '-' : names.includes('ins') ? '+' : ''
    if (child.isText) out.add(rev, child.text ?? '')
    else if (child.type.name === 'docRuby') out.add(rev, child.attrs.base)
    else if (child.type.name === 'hardBreak') out.add(rev, '\n')
    else if (child.type.name === 'docInlineMath') {
      const latex = formulaLatexOf(child.attrs) || String(child.attrs.text ?? '')
      if (latex) out.add(rev, `$${latex}$`)
    } else if (child.type.name === 'docNoteRef')
      out.add(rev, `[${child.attrs.kind} ${child.attrs.id}]`)
    else out.add(rev, child.textContent)
  })
  return out.text()
}

/** tracked changes read as [-deleted-] and [+inserted+], not run together */
function revisionMarked() {
  let text = ''
  let open = ''
  return {
    add(rev: string, s: string) {
      if (rev !== open) {
        if (open) text += `${open}]`
        if (rev) text += `[${rev}`
        open = rev
      }
      text += s
    },
    text: () => (open ? `${text}${open}]` : text),
  }
}

/** a protected paragraph's shown text (w:t, w:delText) from its XML, revisions marked; a tracked
 * move is a deletion here and an insertion there, as in an editable paragraph */
function revisionText(xml: string): string {
  const out = revisionMarked()
  let rev = ''
  const re =
    /<w:(ins|del|moveFrom|moveTo)\b[^>]*?(\/?)>|<\/w:(?:ins|del|moveFrom|moveTo)>|<w:(t|delText)(?:\s[^>]*)?>([^<]*)<\/w:\3>/g
  for (const m of xml.matchAll(re)) {
    if (m[1]) {
      if (!m[2]) rev = m[1] === 'del' || m[1] === 'moveFrom' ? '-' : '+'
    } else if (m[0].startsWith('</')) rev = ''
    else out.add(rev, decodeEntities(m[4]!))
  }
  return out.text().trim()
}

export const PREVIEW_CHARS = 200

/** Block list an agent targets ops at: index, node type, heading level, text (clipped to `maxChars`). */
export function describeDocument(
  doc: OpenDocument,
  range?: [number, number],
  maxChars = PREVIEW_CHARS,
): BlockSummary[] {
  const out: BlockSummary[] = []
  const root = doc.editor.state.doc
  const [start, end] = range ?? [0, root.childCount - 1]
  const ids = documentBlockIds(doc)
  const xmlOf = (docxIndex: unknown) =>
    typeof docxIndex === 'number'
      ? doc.parsed.blocks.find((b) => b.docxIndex === docxIndex)?.originalXml
      : undefined
  for (let i = start; i <= Math.min(end, root.childCount - 1); i++) {
    const node = root.child(i)
    const { text, truncated } = clipText(readableText(node, xmlOf), maxChars)
    const holds = heldMarks([node])
    const level = headingLevelOf(node.type.name, node.attrs, doc.parsed.styles)
    out.push({
      index: i,
      ...(ids[i] ? { id: ids[i] } : {}),
      type: level ? 'heading' : node.type.name.replace(/^doc/, '').toLowerCase(),
      ...(level ? { level } : {}),
      ...(node.type.name === 'docListItem'
        ? {
            list: {
              kind: String(node.attrs.kind ?? 'bullet'),
              level: Math.max(0, Number(node.attrs.ilvl) || 0),
            },
          }
        : {}),
      ...(node.type.name === 'docProtected' ? { kind: protectedKind(node.attrs) } : {}),
      ...(node.type.name === 'docTable' ? { table: doc.mods.tableOps.describeTable(node) } : {}),
      ...(node.attrs.model3d ? { model3d: model3dSummary(node.attrs) } : {}),
      ...(holds.length ? { holds } : {}),
      ...picturesOf(doc, node),
      ...pictureOf(doc, node),
      text,
      ...(truncated ? { truncated } : {}),
    })
  }
  return out
}

/** each top-level block's stable id (docs/spec/agent-editors.md, Docs block ids) */
export function documentBlockIds(doc: OpenDocument): (string | undefined)[] {
  const { blockIds, paraIdLookup } = doc.mods.blockIds
  return blockIds(doc.editor.state.doc, paraIdLookup(doc.parsed.blocks))
}

/** table styles defined in styles.xml (setTableStyle accepts the id or the name) */
export function listTableStyles(doc: OpenDocument): Array<{ id: string; name: string }> {
  return [...doc.parsed.styles.values()]
    .filter((s) => s.type === 'table')
    .map((s) => ({ id: s.styleId, name: s.name }))
}

/** a 3D picture for docs_read: its GLB's size and its camera (setModel3dCamera changes it) */
function model3dSummary(attrs: Record<string, unknown>): string {
  const m = attrs.model3d as {
    src: string
    camera: { azimuth: number; elevation: number; distance: number; fov: number }
  }
  const kb = Math.round((((m.src.length - m.src.indexOf(',') - 1) * 3) / 4 / 1024) * 10) / 10
  const n = (v: number) => Math.round(v * 100) / 100
  const c = m.camera
  return `3D model (GLB, ${kb} KB; camera azimuth ${n(c.azimuth)}, elevation ${n(c.elevation)}, distance ${n(c.distance)}, fov ${n(c.fov)})`
}

/** native docx charts are passthrough blocks carrying chartDisplay; edit_chart targets them like AI-made ones */
function protectedKind(attrs: Record<string, unknown>): string {
  if (attrs.chartDisplay) return 'chart'
  return typeof attrs.blockType === 'string' ? attrs.blockType : 'protected'
}

export function blockRangeHtml(doc: OpenDocument, start: number, end: number): string {
  return doc.mods.protocol.serializeRangeToHtml(doc.editor, start, end)
}
