// SPDX-License-Identifier: Apache-2.0
import { createDocsAgentStores } from '../src/renderer/ai/store-access'
import { pictureNode } from '@gladoffice/docs-core/ai/floating-ops'
import { setFloatingWrap } from '@gladoffice/docs-core/editor/floating-z-order'
import { insertReferenceCaption } from '@gladoffice/docs-core/editor/insert-caption'
import { insertReferencesToc, nextCaptionNumber } from '@gladoffice/docs-core/editor/references'
import { t } from '@gladoffice/docs-core/i18n/locale'
import { expect, it } from 'vitest'
import { flushSync } from 'svelte'
import {
  selectionRanges,
  setTextStyleWithScale,
} from '@gladoffice/docs-core/editor/font-dialog-model'
import { setParagraphDirection } from '@gladoffice/docs-core/editor/direction'
import { setCellProps, setCellTextDirection } from '@gladoffice/docs-core/editor/table-ops'
import { setSelectedColumnWidth } from '@gladoffice/docs-core/editor/table-sizing'
import {
  applyTablePreset,
  toggleRepeatHeaderRows,
} from '@gladoffice/docs-core/editor/table-properties'
import { setSelectionBorders } from '@gladoffice/docs-core/editor/table-borders'
import {
  insertImageFromDataUrl,
  replacedPictureAttrs,
} from '@gladoffice/docs-core/editor/image-actions'
import { setPictureAttrs } from '@gladoffice/docs-core/editor/run-picture'
import { TINY_PNG_BASE64 } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { insertTableAt, insertTextboxAt } from '../src/renderer/insert-actions'
import { numberPresetLevels } from '../src/renderer/list-presets'
import { applyParagraphStyleId } from '../src/renderer/style-actions'
import { setParaAttrs } from '../src/renderer/paragraph-actions'
import {
  applyParagraphDraft,
  FLAG_KEYS,
  paragraphDraft,
  type ParagraphDraft,
} from '../src/renderer/paragraph-dialog-model'
import { applyTableValue, tableValueOf } from '../src/renderer/table-dialog-values'
import { TABLE_PRESETS } from '../src/renderer/table-ribbon-model'
import { fixture } from './helpers/agent-controller-fixture'
import { caret, type Opened } from './helpers/sections'

async function reopen(opened: Opened) {
  flushSync()
  const { bytes } = await opened.serialize()
  const again = await fixture(bytes)
  expect((await again.serialize()).bytes).toEqual(bytes)
  return again.controller
}

it('Font keeps the effects and advanced spacing on the selected text', async () => {
  const opened = await fixture()
  const { editor } = opened.controller
  const attrs = {
    sizeHalfPoints: 28,
    fontAscii: 'Arial',
    color: '884422',
    highlight: 'yellow',
    dstrike: true,
    caps: 'small',
    vanish: true,
    vanishOwn: true,
    vertAlign: 'superscript',
    charScalePct: 125,
    charSpacingTwips: 30,
    positionHalfPoints: 5,
    kernHalfPoints: 24,
  }
  editor
    .chain()
    .setTextSelection({ from: 1, to: 6 })
    .command(({ tr }) => setTextStyleWithScale(tr, selectionRanges(tr.selection), attrs))
    .setMark('bold')
    .setMark('italic')
    .setMark('underline')
    .run()
  const second = { caps: 'all', vertAlign: 'subscript' }
  editor
    .chain()
    .setTextSelection({ from: 7, to: 13 })
    .setMark('docTextStyle', second)
    .setMark('strike')
    .run()
  const { editor: back } = await reopen(opened)
  back.commands.setTextSelection(8)
  expect(back.getAttributes('docTextStyle')).toMatchObject(second)
  expect(back.isActive('strike')).toBe(true)
  back.commands.setTextSelection(2)
  expect(back.getAttributes('docTextStyle')).toMatchObject(attrs)
  expect(back.isActive('bold') && back.isActive('italic') && back.isActive('underline')).toBe(true)
  expect(back.state.doc.firstChild!.firstChild!.text).toBe('Alpha')
})

it('Paragraph keeps the outline, indents, spacing and page breaks', async () => {
  const opened = await fixture()
  const { editor } = opened.controller
  caret(opened, 'Beta')
  const draft: ParagraphDraft = {
    outline: 3,
    align: 'justify',
    indentLeft: 720,
    indentRight: 180,
    special: { special: 'hanging', by: 360 },
    spaceBefore: 9,
    spaceAfter: 14,
    spaceUnits: { spaceBefore: 'pt', spaceAfter: 'pt' },
    chars: {},
    line: { choice: 'exact', pt: 18, multiple: 1 },
    flags: {
      widowControl: false,
      keepNext: true,
      keepLines: true,
      suppressLineNumbers: true,
      pageBreakBefore: true,
      contextualSpacing: true,
    },
  }
  applyParagraphDraft(
    editor,
    draft,
    new Set([
      'outline',
      'align',
      'indentLeft',
      'indentRight',
      'special',
      'spaceBefore',
      'spaceAfter',
      'line',
      ...FLAG_KEYS,
    ]),
  )
  const { editor: back } = await reopen(opened)
  back.commands.setTextSelection(editor.state.selection.from)
  expect(paragraphDraft(back)).toEqual(draft)
})

it('a shaded right-to-left paragraph keeps its borders and tab leader', async () => {
  const opened = await fixture()
  const { editor } = opened.controller
  caret(opened, 'Alpha')
  setParagraphDirection(editor, 'rtl')
  const stops = [{ pos: 2880, val: 'right', leader: 'dot' }]
  setParaAttrs(editor, { borders: 'tb', shadingFill: 'DDEEFF', tabStops: JSON.stringify(stops) })
  const { attrs } = (await reopen(opened)).editor.state.doc.firstChild!
  expect(attrs).toMatchObject({ bidi: true, borders: 'tb', shadingFill: 'DDEEFF' })
  expect(JSON.parse(attrs.tabStops)).toMatchObject(stops)
})

it('a new table keeps its heading, column width, alignment and cell settings', async () => {
  const opened = await fixture([{ type: 'docParagraph', attrs: { docxIndex: 0 } }])
  const { editor } = opened.controller
  insertTableAt(editor, 2, 2)
  editor.commands.insertContent('Total')
  applyTablePreset(TABLE_PRESETS[2]!)(editor.state, editor.view.dispatch)
  const top = { style: 'double', szEighths: 12, color: 'C03040' }
  const left = { style: 'dotted', szEighths: 8, color: '008800' }
  setSelectionBorders('top', top)(editor.state, editor.view.dispatch)
  setSelectionBorders('left', left)(editor.state, editor.view.dispatch)
  const layout = { align: 'center', autoFit: 'fixed', marginTopCm: 0.2 } as const
  applyTableValue(
    editor,
    { ...tableValueOf(editor.getAttributes('docTable')), ...layout },
    new Set(['align', 'autoFit', 'margins']),
    600,
  )
  setSelectedColumnWidth(180, 600)(editor.state, editor.view.dispatch)
  toggleRepeatHeaderRows()(editor.state, editor.view.dispatch)
  const cellMar = { left: 120, top: 60, right: 80, bottom: 40 }
  setCellProps({ cellMar, vAlign: 'center' })(editor.state, editor.view.dispatch)
  setCellTextDirection('tbRl')(editor.state, editor.view.dispatch)
  const table = (await reopen(opened)).editor.state.doc.firstChild!
  expect(tableValueOf(table.attrs)).toMatchObject(layout)
  const row = table.firstChild!
  expect(row.attrs.repeatHeader).toBe(true)
  expect(row.firstChild!.attrs).toMatchObject({
    cellMar,
    vAlign: 'center',
    textDirection: 'tbRl',
    colwidth: [180],
    styleFill: 'BDD7EE',
    borders: { top, left },
  })
  expect(row.textContent).toBe('Total')
})

it('a turned picture keeps its text wrap', async () => {
  const opened = await fixture([{ type: 'docParagraph', attrs: { docxIndex: 0 } }])
  const { editor } = opened.controller
  await insertImageFromDataUrl(
    editor,
    'data:image/png;base64,' + TINY_PNG_BASE64,
    'Picture',
    undefined,
    { size: { width: 160, height: 80 } },
  )
  const changes = { imageWrap: 'square-right', imageRotDeg: 90, imageFlipH: true }
  editor.view.dispatch(setPictureAttrs(editor.state.tr, 0, editor.state.doc.firstChild!, changes))
  expect((await reopen(opened)).editor.state.doc.firstChild!.attrs).toMatchObject(changes)
})

it('a heading keeps its new style and the changes to that style', async () => {
  const opened = await fixture()
  const c = opened.controller
  const styleId = 'Part'
  c.upsertStyleDef({
    styleId,
    name: 'Part title',
    pPr: { outlineLevel: 2, keepNext: true, spaceBeforeTwips: 240 },
    rPr: { bold: true, color: 'AABBCC' },
  })
  caret(opened, 'Beta')
  applyParagraphStyleId(c.editor, styleId, 2)
  c.upsertStyleDef({ styleId, rPr: { color: '445566' } })
  const back = await reopen(opened)
  expect(back.ribbonStyles!.get(styleId)).toMatchObject({
    name: 'Part title',
    headingLevel: 2,
    display: { keepNext: true, spaceBeforeTwips: 240, bold: true, color: '445566' },
  })
  expect(back.editor.state.doc.child(1).attrs).toMatchObject({ styleId, level: 2 })
})

it('a restarted list keeps its second level and custom indent', async () => {
  const opened = await fixture()
  const c = opened.controller
  c.editor.commands.selectAll()
  c.applyDefinedList(
    numberPresetLevels('lowerLetter', '%1)', { indentLeft: 1620, hanging: 420 }, 1),
    'numbers',
  )
  caret(opened, 'Beta')
  c.changeListLevel(1)
  caret(opened, 'Manual')
  c.restartNumbering()
  const markers = ({ editor }: Opened['controller']) =>
    [...editor.view.dom.querySelectorAll('.doc-li')].map((n) => n.getAttribute('data-marker'))
  expect(markers(c)).toEqual(['a)', 'a)', 'a)'])
  const back = await reopen(opened)
  expect(markers(back)).toEqual(markers(c))
  const { numId, ilvl } = back.editor.state.doc.child(1).attrs
  expect(ilvl).toBe(1)
  expect(back.doc!.parsed.numbering.get(numId)!.levels[1]).toMatchObject({
    indentLeft: 1620,
    hanging: 420,
  })
})

it('a comment and its reply reopen as one thread', async () => {
  const opened = await fixture()
  const c = opened.controller
  c.editor.commands.setTextSelection({ from: 1, to: 6 })
  c.startNewComment()
  flushSync()
  c.submitNewComment('Ready?')
  flushSync()
  c.replyToComment(c.comments[0]!.id, 'Yes.')
  const { comments } = await reopen(opened)
  expect(comments).toMatchObject([{ text: 'Ready?' }, { text: 'Yes.', parentId: comments[0]!.id }])
})

it('the first page keeps its own header alongside the watermark and columns', async () => {
  const opened = await fixture()
  const c = opened.controller
  const a = c.ribbonActions
  a.onSection({ ...c.section!, columns: 2, pageBorder: true })
  a.onPaperSizeAll(12240, 15840, 'landscape')
  a.onPageColor('FFEECC')
  a.onWatermark('Draft')
  a.onHfAction({ type: 'titlePg', on: true })
  flushSync()
  c.commitHfAt(0, 'header', 'first', { text: 'Cover' })
  c.commitHfAt(0, 'header', 'default', { text: 'Report' })
  c.commitHfAt(0, 'footer', 'default', { text: 'Private' })
  flushSync()
  a.onPageNumFormat()
  c.setPgNumModal({ fmt: 'upperRoman', start: '4' })
  flushSync()
  c.applyPgNumFormat()
  const back = await reopen(opened)
  expect(back.sections[0]).toMatchObject({
    titlePg: true,
    pageNumberStart: 4,
    pageNumberFmt: 'upperRoman',
    settings: {
      columns: 2,
      pageBorder: true,
      orientation: 'landscape',
      pageWidth: 15840,
      pageHeight: 12240,
    },
  })
  expect(back.pageColor).toBe('FFEECC')
  expect(back.watermark).toBe('Draft')
  expect(back.hfResolveAt(0, 'footer', 'default').value).toMatchObject({ text: 'Private' })
  expect(back.hfResolveAt(0, 'header', 'first').value).toMatchObject({ text: 'Cover' })
  expect(back.hfResolveAt(0, 'header', 'default').value).toMatchObject({ text: 'Report' })
})

it('the contents and caption keep their entries and numbering', async () => {
  const opened = await fixture()
  const { editor, doc } = opened.controller
  caret(opened, 'Beta')
  applyParagraphStyleId(editor, 'Heading1', 1)
  caret(opened, 'Manual')
  insertReferenceCaption(editor, doc!.parsed.blocks, 'Figure', 'Map')
  caret(opened, 'Alpha')
  insertReferencesToc(editor, t, () => [2])
  const back = await reopen(opened)
  const fields = back.editor.state.doc.children.map((n) => n.attrs.fieldDisplay).filter(Boolean)
  expect(fields).toMatchObject([{ left: 'Beta source.', right: '2' }])
  expect(back.editor.state.doc.children.map((n) => n.textContent)).toContain('Figure 1 Map')
  expect(nextCaptionNumber(back.editor, back.doc!.parsed.blocks, 'Figure')).toBe(2)
})

it('Document properties keep the title and primary language', async () => {
  const opened = await fixture()
  const info = { title: 'Travel & places', language: ['de-AT'] }
  await opened.call('apply_ops', { ops: [{ op: 'setDocumentInfo', ...info }] })
  const back = await reopen(opened)
  expect(await createDocsAgentStores(back.agentStores).read().extras!.info!.read()).toMatchObject(
    info,
  )
})

async function floatingPicture() {
  const opened = await fixture()
  const { editor } = opened.controller
  const picture = pictureNode({
    base64: TINY_PNG_BASE64,
    mime: 'image/png',
    naturalWidth: 80,
    naturalHeight: 60,
    altText: 'A & B',
    float: { anchor: 'page', wrap: 'behind', xEmu: 914400, yEmu: 457200 },
  })
  if ('error' in picture) throw new Error(picture.error)
  editor.commands.insertContentAt(0, picture.node)
  return opened
}

it('cropping a new picture keeps its alternative text', async () => {
  const opened = await floatingPicture()
  const { editor } = opened.controller
  const image = editor.state.doc.firstChild!
  const crop = replacedPictureAttrs(
    image.attrs,
    { base64: TINY_PNG_BASE64, mime: 'image/png' },
    { width: 40, height: 60 },
  )
  editor.view.dispatch(setPictureAttrs(editor.state.tr, 0, image, crop))
  const back = await reopen(opened)
  expect(back.editor.state.doc.firstChild!.attrs).toMatchObject({
    imageWidthPx: 80,
    imageHeightPx: 120,
    imageWrap: 'behind',
  })
  expect(back.doc!.parsed.blocks[0]!.imageAlt).toBe('A & B')
})

it('In Line with Text removes a new picture’s anchor without losing its alternative text', async () => {
  const opened = await floatingPicture()
  const { editor } = opened.controller
  editor.commands.setNodeSelection(0)
  setFloatingWrap(editor, null)
  const back = await reopen(opened)
  expect(back.doc!.parsed.blocks[0]!.imageAlt).toBe('A & B')
  expect(back.editor.state.doc.firstChild!.attrs.imageWrap).toBeNull()
})

it('a new text box set in line with text reopens in the paragraph flow', async () => {
  const opened = await fixture()
  const { editor } = opened.controller
  const pos = insertTextboxAt(editor, { atPos: 0 })!
  editor.commands.setNodeSelection(pos)
  setFloatingWrap(editor, 'front')
  setFloatingWrap(editor, null)
  const box = (await reopen(opened)).editor.state.doc.firstChild!.attrs.textboxes[0]
  expect(box.wrapSides).toBeFalsy()
  expect(box.floating).toBeFalsy()
})
