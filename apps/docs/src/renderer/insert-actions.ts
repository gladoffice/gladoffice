// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract insertion commands from ribbon-tabs.tsx without React.
import type { PickImageResult } from '@gladoffice/docs-core/shared/ipc'
import type { Editor, JSONContent } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'
import { insertImageFromDataUrl } from '@gladoffice/docs-core/editor/image-actions'
import { wordArtSolidColor, type WordArtPreset } from '@gladoffice/ui/wordart-presets'
import { SHAPE_GALLERY_GROUPS } from './insert-shape-gallery'
import {
  buildLineParagraphXml,
  buildShapeParagraphXml,
  buildTextboxParagraphXml,
  buildWordArtParagraphXml,
  LINE_KINDS,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { tableModelToPmNode } from '@gladoffice/docs-core/editor/convert'
import { insertPageBreak } from '@gladoffice/docs-core/editor/page-break'
import { isStraightLineKind } from '@gladoffice/docs-core/editor/shape-svg'
import { t, type StringKey } from '@gladoffice/docs-core/i18n/locale'
/** Word's Insert Table dialog column limit */
export const MAX_TABLE_COLS = 63
/** row cap keeps a single insert from freezing layout (Word allows 32767) */
export const MAX_TABLE_ROWS = 200

export function insertTableAt(editor: Editor, rows: number, cols: number): void {
  if (editor.isDestroyed || !editor.isEditable) return
  if (!supportsInsert(editor, 'table')) return
  rows = clampTableCount(rows, MAX_TABLE_ROWS)
  cols = clampTableCount(cols, MAX_TABLE_COLS)
  // Word default single 0.5pt borders: also what generateTableModelXml writes on
  // save — without them the freshly inserted table renders invisible until reload
  const line = { style: 'single', szEighths: 4, color: 'auto' }
  const table = {
    rows: Array.from({ length: rows }, () => Array.from({ length: cols }, () => ({ paras: [''] }))),
    colWidthsPct: Array.from({ length: cols }, () => 100 / cols),
    widthPct: 100,
    autoFit: 'window' as const,
    borders: { top: line, bottom: line, left: line, right: line, insideH: line, insideV: line },
  }
  // inside a cell a top-level docTable insert would split the outer table
  // — Word semantics is a nested child table at the end of the cell
  const { $from } = editor.state.selection
  for (let depth = $from.depth; depth > 0; depth--) {
    const name = $from.node(depth).type.name
    if (name === 'docTableCell' || name === 'docTableHeader') {
      editor
        .chain()
        .focus()
        .insertContentAt($from.end(depth), [
          { type: 'docNestedTable', attrs: { model: table } },
          { type: 'docParagraph' },
        ])
        .run()
      return
    }
  }
  const node = tableModelToPmNode(table)
  // Word: an empty paragraph stays below the new table (insertContent would
  // swallow it); the caret lands in the first cell either way
  const block = $from.depth > 0 ? $from.node(1) : null
  const at = block?.isTextblock && block.content.size === 0 ? $from.before(1) : null
  const chain = editor.chain().focus()
  if (at == null) chain.insertContent(node).run()
  else
    chain
      .insertContentAt(at, node)
      .command(({ tr }) => {
        tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)))
        return true
      })
      .run()
}

export async function insertImageViaDialog(
  editor: Editor,
  isCurrent: () => boolean = () => true,
  pickImage: () => Promise<PickImageResult | null> = () => window.desktop.pickImage(),
): Promise<void> {
  if (editor.isDestroyed || !editor.isEditable || !isCurrent()) return
  const picked = await pickImage()
  if (!picked || editor.isDestroyed || !editor.isEditable || !isCurrent()) return
  await insertImageFromDataUrl(
    editor,
    `data:${picked.mime};base64,${picked.base64}`,
    t('ribbonPictureLabel', { name: picked.name }),
    isCurrent,
  )
}

/** 5 cm × 3 cm default textbox size in EMU (1 cm = 360000 EMU) */
export const TEXTBOX_WIDTH_EMU = 1800000
export const TEXTBOX_HEIGHT_EMU = 1080000

/** Default TextboxDisplay model for a freshly inserted empty textbox */
function emptyTextboxDisplay(widthEmu: number, heightEmu: number): TextboxDisplay {
  return {
    fill: 'FFFFFF',
    borderColor: '000000',
    widthPx: Math.round(widthEmu / 9525),
    heightPx: Math.round(heightEmu / 9525),
    paras: [{ runs: [{ text: '' }] }],
  }
}

/**
 * Insert a floating text box (wp:anchor + wps:wsp) at the current cursor, or at
 * an explicit top-level position with an explicit size (Draw Text Box).
 * Returns the position the block was inserted at (null if the insert failed).
 */
export function insertTextboxAt(
  editor: Editor,
  opts?: { widthEmu?: number; heightEmu?: number; atPos?: number },
): number | null {
  if (editor.isDestroyed || !editor.isEditable) return null
  const widthEmu = opts?.widthEmu ?? TEXTBOX_WIDTH_EMU
  const heightEmu = opts?.heightEmu ?? TEXTBOX_HEIGHT_EMU
  const xml = buildTextboxParagraphXml({
    widthEmu,
    heightEmu,
    id: Math.floor(Math.random() * 900000) + 100000,
  })
  const content = {
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'passthrough',
      label: t('ribbonTextBox'),
      genXml: xml,
      textboxes: [emptyTextboxDisplay(widthEmu, heightEmu)],
    },
  }
  // top-level insert: a plain insertContent would replace a selected floating
  // node and fails silently from inside a table cell
  const { $from } = editor.state.selection
  const position = opts?.atPos ?? ($from.depth > 0 ? $from.after(1) : editor.state.selection.to)
  return editor.chain().focus().insertContentAt(position, content).run() ? position : null
}

/** Put the caret into the (first) text box of the floating node at `pos`. */
export function focusTextboxEditorAt(editor: Editor, pos: number): void {
  if (editor.isDestroyed || !editor.isEditable) return
  const wrapper = editor.view.nodeDOM(pos) as HTMLElement | null
  const box = wrapper?.querySelector('.doc-textbox') as HTMLElement | null
  const sub = box?.querySelector('.doc-textbox-editor') as HTMLElement | null
  if (!box || !sub) return
  // a fresh box sits in object mode; the double-click path is what turns its editor on
  box.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  sub.focus()
}

/**
 * Shape gallery for the picker dropdown: the full cross-app shared groups
 * (slides parity). Line/connector kinds insert stroke-only wps shapes
 * (buildLineParagraphXml); filled presets insert prstGeom shapes.
 */
export const DOC_SHAPE_GROUPS = SHAPE_GALLERY_GROUPS

const DOC_SHAPES = DOC_SHAPE_GROUPS.flatMap((g) => g.shapes)

/** Display label for a prst inserted from the gallery. */
export function shapeLabel(prst: string): string {
  const def = DOC_SHAPES.find((s) => s.prst === prst)
  return def ? t(def.labelKey as StringKey) : prst
}

/**
 * Insert a block beside the current top-level block. Ribbon actions can be
 * invoked while the caret is nested in a table cell, where inserting a block
 * directly at the selection is invalid and TipTap otherwise fails silently.
 */
export function insertTopLevelBlockAtSelection(editor: Editor, content: JSONContent): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false
  const { $from } = editor.state.selection
  const position = $from.depth > 0 ? $from.after(1) : editor.state.selection.to
  return editor.chain().focus().insertContentAt(position, content).run()
}

/**
 * Insert a floating preset shape (wps:wsp with prstGeom) at the cursor, or at
 * an explicit top-level doc position with an explicit size (shape draw mode).
 * Returns the position the block was inserted at (null if the insert failed).
 */
export function insertShapeAt(
  editor: Editor,
  prst: string,
  opts?: { widthEmu?: number; heightEmu?: number; atPos?: number },
): number | null {
  if (editor.isDestroyed || !editor.isEditable) return null
  if (prst in LINE_KINDS) return insertLineAt(editor, prst, opts)
  const widthEmu = opts?.widthEmu ?? 1800000
  const heightEmu = opts?.heightEmu ?? 1080000
  const xml = buildShapeParagraphXml({
    prst,
    widthEmu,
    heightEmu,
    id: Math.floor(Math.random() * 900000) + 100000,
    // default Office blue fill + slightly darker border
    fillHex: '4472C4',
    borderHex: '2F5496',
    withTextbox: true,
  })
  // mirrors what buildShapeParagraphXml just wrote: centered both ways, and the
  // light text the shape style's a:fontRef resolves to. Without this the shape
  // reads top-left and black until the file is saved and reopened.
  const textbox: TextboxDisplay = {
    fill: '4472C4',
    borderColor: '2F5496',
    widthPx: Math.round(widthEmu / 9525),
    heightPx: Math.round(heightEmu / 9525),
    prst,
    vAlign: 'center',
    textColor: 'FFFFFF',
    paras: [{ runs: [{ text: '' }], align: 'center' }],
  }
  const content = {
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'passthrough',
      label: t('ribbonShapeLabel', { name: shapeLabel(prst) }),
      genXml: xml,
      textboxes: [textbox],
    },
  }
  const { $from } = editor.state.selection
  const position = opts?.atPos ?? ($from.depth > 0 ? $from.after(1) : editor.state.selection.to)
  return editor.chain().focus().insertContentAt(position, content).run() ? position : null
}

/** Word's horizontal-line extent (12 px grab band); straight lines always save this cy. */
const LINE_HEIGHT_EMU = 114300

/**
 * Insert a floating stroke-only line/connector (noFill wps:wsp) at the cursor
 * or an explicit position. Straight kinds ignore the drawn height and land as
 * a level line (the docx model stores Word's zero-ish-height extent); bent and
 * curved connectors keep the drawn box.
 */
function insertLineAt(
  editor: Editor,
  kind: string,
  opts?: { widthEmu?: number; heightEmu?: number; atPos?: number },
): number | null {
  if (editor.isDestroyed || !editor.isEditable) return null
  const widthEmu = opts?.widthEmu ?? 1800000
  const heightEmu = isStraightLineKind(kind) ? LINE_HEIGHT_EMU : (opts?.heightEmu ?? 1080000)
  const xml = buildLineParagraphXml({
    kind,
    widthEmu,
    heightEmu,
    id: Math.floor(Math.random() * 900000) + 100000,
    colorHex: '000000',
  })
  // Mirror what parse.ts' lineBoxOf yields on reopen: read-only display box,
  // stroke color on borderColor, zero insets.
  const textbox: TextboxDisplay = {
    borderColor: '000000',
    widthPx: Math.round(widthEmu / 9525),
    heightPx: Math.round(heightEmu / 9525),
    prst: kind,
    paras: [],
    readOnly: true,
    insetTopPx: 0,
    insetRightPx: 0,
    insetBottomPx: 0,
    insetLeftPx: 0,
  }
  const content = {
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'passthrough',
      label: t('ribbonShapeLabel', { name: shapeLabel(kind) }),
      genXml: xml,
      textboxes: [textbox],
    },
  }
  const { $from } = editor.state.selection
  const position = opts?.atPos ?? ($from.depth > 0 ? $from.after(1) : editor.state.selection.to)
  return editor.chain().focus().insertContentAt(position, content).run() ? position : null
}

/** ~7.5 cm × 2 cm default size for WordArt in EMU */
const WORDART_WIDTH_EMU = 2700000
const WORDART_HEIGHT_EMU = 720000

/** Insert a floating WordArt text box at the cursor. */
export function insertWordArtAt(editor: Editor, preset: WordArtPreset): void {
  if (editor.isDestroyed || !editor.isEditable) return
  // The saved run can only carry a solid color; light fills fall back to the
  // outline color so the text stays readable when the file is reopened.
  const solidHex = wordArtSolidColor(preset).replace('#', '')
  const xml = buildWordArtParagraphXml({
    colorHex: solidHex,
    italic: preset.italic,
    widthEmu: WORDART_WIDTH_EMU,
    heightEmu: WORDART_HEIGHT_EMU,
    id: Math.floor(Math.random() * 900000) + 100000,
  })
  const textbox: TextboxDisplay = {
    // no background fill; shape border is also absent (noFill)
    widthPx: Math.round(WORDART_WIDTH_EMU / 9525),
    heightPx: Math.round(WORDART_HEIGHT_EMU / 9525),
    wordArtId: preset.id,
    paras: [
      {
        runs: [
          {
            text: t('ribbonWordArtDefaultText'),
            color: solidHex,
            bold: true,
            italic: preset.italic,
            sizeHalfPoints: 72,
          },
        ],
        align: 'center',
      },
    ],
  }
  // top-level insert: a plain insertContent would replace a selected floating
  // node and fails silently from inside a table cell
  insertTopLevelBlockAtSelection(editor, {
    type: 'docProtected',
    attrs: {
      docxIndex: null,
      blockType: 'passthrough',
      label: t('ribbonWordArtLabel', { name: t(preset.nameKey as StringKey) }),
      genXml: xml,
      textboxes: [textbox],
    },
  })
}

export function insertPageBreakAt(editor: Editor): void {
  if (editor.isDestroyed || !editor.isEditable) return
  insertPageBreak(editor)
}

/**
 * Word's "Blank Page": one empty paragraph that starts its own page, and —
 * only when content follows it — a break pushed onto that following block so
 * it starts the page after. Unconditionally inserting two break paragraphs
 * turned a 1-page document into 3 pages.
 */
export function insertBlankPageAt(editor: Editor): void {
  if (editor.isDestroyed || !editor.isEditable) return
  editor
    .chain()
    .focus()
    .insertContent({ type: 'docParagraph', attrs: { pageBreakBefore: true } })
    .run()
  // locate the paragraph just inserted: the caret block, or the block before
  // it when insertContent left the caret in the split-off remainder
  const { doc, selection } = editor.state
  const isBlankBreak = (index: number): boolean => {
    if (index < 0 || index >= doc.childCount) return false
    const n = doc.child(index)
    return n.type.name === 'docParagraph' && n.childCount === 0 && n.attrs.pageBreakBefore === true
  }
  const caretIndex = selection.$to.index(0)
  const blankIndex = isBlankBreak(caretIndex)
    ? caretIndex
    : isBlankBreak(caretIndex - 1)
      ? caretIndex - 1
      : -1
  if (blankIndex < 0) return
  let blankPos = 0
  for (let i = 0; i < blankIndex; i++) blankPos += doc.child(i).nodeSize
  // Word leaves the caret on the new blank page
  editor.commands.setTextSelection(blankPos + 1)
  const followIndex = blankIndex + 1
  if (followIndex >= doc.childCount) return // blank page is the last page
  const follow = doc.child(followIndex)
  const followPos = blankPos + doc.child(blankIndex).nodeSize
  if ('pageBreakBefore' in follow.attrs) {
    if (!follow.attrs.pageBreakBefore) {
      editor.view.dispatch(
        editor.state.tr.setNodeMarkup(followPos, undefined, {
          ...follow.attrs,
          pageBreakBefore: true,
        }),
      )
    }
    return
  }
  // following block can't carry the property (e.g. a table): spacer fallback
  const spacer = editor.state.schema.nodes.docParagraph!.createAndFill({ pageBreakBefore: true })
  if (spacer) editor.view.dispatch(editor.state.tr.insert(followPos, spacer))
}

export function clampTableCount(value: number, max: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.min(max, Math.round(value))) : 1
}

export type InsertFeature =
  'table' | 'dropCap' | 'bookmark' | 'equation' | 'link' | 'crossRef' | 'field' | 'chart'
/** A subeditor receives only insertions represented by its own schema. */
export function supportsInsert(editor: Editor, feature: InsertFeature): boolean {
  if (editor.isDestroyed) return false
  const { nodes, marks } = editor.schema
  if (feature === 'table') return !!nodes.docTable
  if (feature === 'equation' || feature === 'chart') return !!nodes.docProtected
  if (feature === 'link') return !!marks.link
  if (feature === 'crossRef') return !!marks.refField
  if (feature === 'field') return !!marks.instrField
  const attribute = feature === 'bookmark' ? 'bookmarks' : 'dropCap'
  const cursor = editor.state.selection.$from
  for (let depth = cursor.depth; depth > 0; depth--)
    if (attribute in cursor.node(depth).attrs) return true
  return false
}
