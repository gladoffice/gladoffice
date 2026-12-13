// SPDX-License-Identifier: Apache-2.0
// Run pictures in text boxes and headers are edited in their own editor: the handles, the
// Image Format tab and the save into the box's or header's XML (docs-picture-tab-ui.md).
import { afterEach, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { parseDocx, saveDocx, type HeaderFooter } from '@gladoffice/docx-engine'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { HF_COMMIT_EVENT, mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
import { makeGapHfEl } from '@gladoffice/docs-core/editor/hf-dom'
import { runPictureMoved } from '@gladoffice/docs-core/editor/extensions/run-picture-move'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { createPictureTabActions, type PictureTabProps } from '../src/renderer/picture-tab-actions'
import { capturePictureTarget } from '../src/web-svelte/picture-edit-target'
import { subEditorPicturesDocx } from './helpers/sub-editor-pictures'

const cleanups: (() => void)[] = []
const cleanup = () => {
  setActiveSubEditor(null)
  for (const done of cleanups.splice(0).reverse()) done()
  document.body.replaceChildren()
}
afterEach(cleanup)

const pictureIn = (editor: Editor) => {
  let at = -1
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docInlineImage') at = pos
  })
  expect(at).toBeGreaterThanOrEqual(0)
  return at
}

const select = (editor: Editor, pos: number) =>
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))

async function open(floating = false) {
  const parsed = await parseDocx(await subEditorPicturesDocx(floating))
  const main = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
  })
  cleanups.push(() => main.destroy())
  main.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  return { parsed, main }
}

async function openTextbox() {
  const { parsed, main } = await open()
  const subDom = main.view.dom.querySelector<HTMLElement>('.doc-textbox-editor')!
  // a double click opens the box for editing, as in the app
  subDom
    .closest('.doc-textbox')!
    .dispatchEvent(new MouseEvent('dblclick', { bubbles: true, button: 0 }))
  const sub = (subDom as HTMLElement & { editor: Editor }).editor
  setActiveSubEditor(sub)
  return { parsed, main, sub }
}

async function openHeader(floating = false) {
  const { parsed, main } = await open(floating)
  const value: HeaderFooter = {
    text: parsed.headerText ?? '',
    pageNumber: parsed.headerHasPageNumber,
    paras: parsed.headerParas ?? undefined,
  }
  let committed: HeaderFooter | null = null
  const handle = mountHfEditor(document.body.appendChild(document.createElement('div')), {
    value,
    pageNo: '1',
    pageTotal: '1',
    spellcheck: false,
    onCommit: (next) => (committed = next),
    onExit: () => {},
  })
  cleanups.push(() => handle.discard())
  setActiveSubEditor(handle.editor)
  return { parsed, main, sub: handle.editor, committed: () => committed }
}

function tabProps(main: Editor): PictureTabProps {
  return {
    mainEditor: main,
    formatState: computeFormatState(main),
    canEdit: true,
    sectionContentWidthPx: 624,
    onOpenPictureDialog: vi.fn(),
    onReplacePicture: vi.fn(),
  }
}

const extentOf = (xml: string) => /<wp:extent cx="(\d+)" cy="(\d+)"\/>/.exec(xml)?.slice(1)

it("a run picture in a text box resizes in its sub-editor and saves into the text box's XML", async () => {
  const { parsed, main, sub } = await openTextbox()
  select(sub, pictureIn(sub))
  // the handles load on the first selected picture, in the box's own editor
  const frame = await vi.waitFor(() => {
    const el = sub.view.dom.parentElement!.querySelector<HTMLElement>('.doc-run-pic-frame')
    expect(el?.hidden).toBe(false)
    return el!
  })
  const handle = frame.querySelector<HTMLElement>('[data-resize-handle="e"]')!
  handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 0, clientY: 0 }))
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: 50, clientY: 0 }))
  const resized = sub.state.doc.nodeAt(pictureIn(sub))!
  expect(resized.attrs.widthPx).toBe(150)
  expect(resized.attrs.heightPx).toBe(50)
  // the box commits its editor before a save
  window.dispatchEvent(new Event('ai-docs-commit-tables'))
  const plan = pmDocToSavePlan(main.getJSON() as PmNode, parsed.blocks)
  const saved = await saveDocx(parsed, plan.saveBlocks)
  const xml = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
  const box = /<w:txbxContent>[\s\S]*?<\/w:txbxContent>/.exec(xml)![0]
  expect(extentOf(box)).toEqual(['1428750', '476250'])
  expect(box).toContain('<a:ext cx="1428750" cy="476250"/>')
  expect(box).toContain('<a:blip r:embed="rId10"/>')
  expect(box).toContain('In the box')
  const reopened = await parseDocx(saved)
  const run = reopened.blocks
    .flatMap((block) => block.textboxes ?? [])
    .flatMap((b) => b.paras.flatMap((p) => p.runs))
    .find((r) => r.image)
  expect(run?.image?.widthPx).toBe(150)
})

it('a run picture in a header resizes in its editor and saves into the header part', async () => {
  const { parsed, main, sub, committed } = await openHeader()
  select(sub, pictureIn(sub))
  const actions = createPictureTabActions(() => tabProps(main))
  expect(actions.size('w', 1440, true)).toBe(true)
  expect(sub.state.doc.nodeAt(pictureIn(sub))!.attrs.widthPx).toBe(96)
  window.dispatchEvent(new Event(HF_COMMIT_EVENT))
  expect(committed()).not.toBeNull()
  const saveBlocks = parsed.blocks
    .filter((b) => !b.hidden && b.docxIndex !== null)
    .map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! }))
  const saved = await saveDocx(parsed, saveBlocks, { header: committed()! })
  const header = await (await JSZip.loadAsync(saved)).file('word/header1.xml')!.async('string')
  expect(extentOf(header)).toEqual(['914400', '457200'])
  expect(header).toContain('<a:ext cx="914400" cy="457200"/>')
  expect(header).toContain('<a:blip r:embed="rId1"/>')
  expect(header).toContain('Letterhead')
  // the kept drawing's prefixes stay declared on the rewritten part's root
  expect(/<w:hdr\b[^>]*>/.exec(header)![0]).toMatch(/xmlns:a=.*xmlns:pic=/)
  const reopened = await parseDocx(saved)
  const run = reopened.headerParas!.flatMap((p) => p.runs).find((r) => r.image)
  expect(run?.image?.widthPx).toBe(96)
})

it("a floating picture in a header's picture-only paragraph is carried by the strip's editor, not the part's pictures", async () => {
  const parsed = await parseDocx(await subEditorPicturesDocx(true))
  for (const [paras, images] of [
    [parsed.headerParas, parsed.headerImages],
    [parsed.footerParas, parsed.footerImages],
  ] as const) {
    expect(images ?? []).toEqual([])
    expect(paras![0].runs).toEqual([])
    expect(paras![0].anchors?.[0]?.image?.xml).toContain('<wp:anchor ')
    // the strip draws it off its paragraph while its editor is closed
    const strip = makeGapHfEl({
      kind: 'header',
      value: { text: '', paras: paras! },
      pageNo: 1,
      pageTotal: 1,
    })
    expect(strip.querySelector('.page-hf-para img')).not.toBeNull()
  }
  const { sub } = await openHeader(true)
  expect(sub.state.doc.nodeAt(pictureIn(sub))!.attrs.wrap).toBeTruthy()
})

it('a moved floating picture in a header saves into the header part with only its position changed', async () => {
  const { parsed, sub, committed } = await openHeader(true)
  const pos = pictureIn(sub)
  const before = String(sub.state.doc.nodeAt(pos)!.attrs.xml)
  const attrs = runPictureMoved(
    sub.state.doc.nodeAt(pos)!.attrs,
    { relativeFrom: 'column', offsetEmu: 381000 },
    { relativeFrom: 'paragraph', offsetEmu: 95250 },
  )
  sub.view.dispatch(sub.state.tr.setNodeMarkup(pos, undefined, attrs))
  window.dispatchEvent(new Event(HF_COMMIT_EVENT))
  expect(committed()).not.toBeNull()
  const saveBlocks = parsed.blocks
    .filter((b) => !b.hidden && b.docxIndex !== null)
    .map((b) => ({ kind: 'original' as const, docxIndex: b.docxIndex! }))
  const saved = await saveDocx(parsed, saveBlocks, { header: committed()! })
  const header = await (await JSZip.loadAsync(saved)).file('word/header1.xml')!.async('string')
  const drawing = /<w:drawing>[\s\S]*?<\/w:drawing>/.exec(header)![0]
  const unplaced = (xml: string) =>
    xml.replace(/<wp:position[HV]\b[\s\S]*?<\/wp:position[HV]>/g, '')
  expect(unplaced(drawing)).toBe(unplaced(before))
  expect(drawing).toContain('<wp:posOffset>381000</wp:posOffset>')
  expect(drawing).toContain('<wp:posOffset>95250</wp:posOffset>')
  // once, in its own paragraph, before the text
  expect(header.match(/<w:drawing>/g)).toHaveLength(1)
  expect(header.indexOf('<w:drawing>')).toBeLessThan(header.indexOf('Letterhead'))
  const reopened = await parseDocx(saved)
  expect(reopened.headerImages ?? []).toEqual([])
  expect(reopened.headerParas![0].anchors?.[0]?.image?.xml).toBe(drawing)
  // the strip's editor opened again before a save still carries it floating, where it went
  const again = mountHfEditor(document.body.appendChild(document.createElement('div')), {
    value: committed()!,
    pageNo: '1',
    pageTotal: '1',
    spellcheck: false,
    onCommit: () => {},
    onExit: () => {},
  })
  cleanups.push(() => again.discard())
  const moved = again.editor.state.doc.nodeAt(pictureIn(again.editor))!
  expect(moved.attrs.wrap).toBeTruthy()
  expect(moved.attrs.offsetXEmu).toBe(381000)
})

it('the Image Format tab follows a picture selected in a text box or header editor', async () => {
  for (const openSub of [openTextbox, openHeader]) {
    const { main, sub } = await openSub()
    expect(computeFormatState(main).imageSelected).toBe(false)
    const pos = pictureIn(sub)
    select(sub, pos)
    const state = computeFormatState(main)
    expect(state.imageSelected).toBe(true)
    expect(state.imageKey).toBe(pos)
    const actions = createPictureTabActions(() => tabProps(main))
    expect(actions.canEdit()).toBe(true)
    const body = main.state.doc
    expect(actions.rotate(90)).toBe(true)
    expect(sub.state.doc.nodeAt(pos)!.attrs.rotDeg).toBe(90)
    expect(String(sub.state.doc.nodeAt(pos)!.attrs.xml)).toContain('rot="5400000"')
    expect(main.state.doc).toBe(body)
    cleanup()
  }
})

it('a picture in a text box or header offers no command that needs new picture bytes', async () => {
  for (const openSub of [openTextbox, openHeader]) {
    const { main, sub } = await openSub()
    select(sub, pictureIn(sub))
    const target = capturePictureTarget(main, { canEdit: () => true })
    expect(target.canApply()).toBe(true)
    expect(target.newBytes).toBe(false)
    expect(createPictureTabActions(() => tabProps(main)).canReplace()).toBe(false)
    expect(await target.apply('data:image/png;base64,iVBORw0KGgo=')).toBe(false)
    cleanup()
  }
  // a body picture still takes them
  const { main } = await open()
  selectBodyPicture(main)
  expect(capturePictureTarget(main, { canEdit: () => true }).newBytes).toBe(true)
})

it('a body picture keeps the Image Format tab off while a text box editor has no picture', async () => {
  const { main, sub } = await openTextbox()
  setActiveSubEditor(null)
  selectBodyPicture(main)
  expect(computeFormatState(main).imageSelected).toBe(true)
  setActiveSubEditor(sub)
  expect(sub.isDestroyed).toBe(false)
  expect(computeFormatState(main).imageSelected).toBe(false)
})

function selectBodyPicture(main: Editor) {
  main.commands.insertContentAt(0, {
    type: 'docProtected',
    attrs: { blockType: 'image', imageDataUrl: 'data:image/png;base64,x', imageWidthPx: 9 },
  })
  main.commands.setNodeSelection(0)
}
