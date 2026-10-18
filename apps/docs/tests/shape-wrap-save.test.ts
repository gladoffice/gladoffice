// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Shape Format wrap and stacking persist through save: a loaded shape has its
 * original drawing bytes patched in place (position preserved), an inserted
 * shape has its generated anchor rewritten.
 */
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import {
  buildShapeParagraphXml,
  parseDocx,
  saveDocx,
  type TextboxDisplay,
} from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { insertShapeAt } from '../src/renderer/insert-actions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  bringToFront,
  setFloatingWrap,
  shapeWrapOf,
} from '@gladoffice/docs-core/editor/floating-z-order'

/**
 * The gallery shape buildShapeParagraphXml writes is centered; an explicit
 * posOffset mirrors a dragged shape and keeps the parsed offsets stable across
 * wrap modes (a margin-aligned X re-resolves per mode in the parser).
 */
const SHAPE_XML = buildShapeParagraphXml({ prst: 'rect', withTextbox: true, id: 42 }).replace(
  '<wp:positionH relativeFrom="column"><wp:align>center</wp:align></wp:positionH>',
  '<wp:positionH relativeFrom="column"><wp:posOffset>500000</wp:posOffset></wp:positionH>',
)

type ParsedDoc = Awaited<ReturnType<typeof parseDocx>>

async function openShapeDoc(bodyXml = SHAPE_XML) {
  const source = await buildDocx({ bodyXml })
  const parsed = await parseDocx(source)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  return { editor, parsed, source }
}

function selectShape(editor: Editor): void {
  let pos = -1
  editor.state.doc.descendants((node, at) => {
    if (pos === -1 && node.type.name === 'docProtected' && node.attrs.textboxes) pos = at
    return true
  })
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
}

async function saveShape(editor: Editor, parsed: ParsedDoc): Promise<Uint8Array> {
  return saveDocx(parsed, pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks).saveBlocks)
}

function firstBox(parsed: ParsedDoc): TextboxDisplay {
  const block = parsed.blocks.find((b) => b.textboxes?.length)
  return block!.textboxes![0]
}

async function documentXml(bytes: Uint8Array): Promise<string> {
  return (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
}

describe('shape wrap and stacking survive save', () => {
  it('leaves an untouched loaded shape byte-identical', async () => {
    const { editor, parsed, source } = await openShapeDoc()
    const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
    expect(plan.changedCount).toBe(0)
    expect(await saveDocx(parsed, plan.saveBlocks)).toEqual(source)
    editor.destroy()
  })

  it('persists behind wrap on a loaded shape, keeping its position', async () => {
    const { editor, parsed } = await openShapeDoc()
    const original = firstBox(parsed)
    selectShape(editor)
    setFloatingWrap(editor, 'behind')
    const reparsed = await parseDocx(await saveShape(editor, parsed))
    const box = firstBox(reparsed)
    expect(shapeWrapOf(box)).toBe('behind')
    expect(box.behind).toBe(true)
    expect(box.offsetXEmu).toBe(original.offsetXEmu)
    expect(box.offsetYEmu).toBe(original.offsetYEmu)
    editor.destroy()
  })

  it('persists a stacking rank on a loaded shape', async () => {
    const { editor, parsed } = await openShapeDoc()
    selectShape(editor)
    bringToFront(editor)
    const reparsed = await parseDocx(await saveShape(editor, parsed))
    expect(firstBox(reparsed).z).toBe(1)
    editor.destroy()
  })

  it('persists square -> front on a loaded shape, keeping its position', async () => {
    const { editor, parsed } = await openShapeDoc()
    const original = firstBox(parsed)
    selectShape(editor)
    setFloatingWrap(editor, 'front')
    const reparsed = await parseDocx(await saveShape(editor, parsed))
    const box = firstBox(reparsed)
    expect(box.floating).toBe(true)
    expect(box.behind).toBeFalsy()
    expect(box.offsetXEmu).toBe(original.offsetXEmu)
    expect(box.offsetYEmu).toBe(original.offsetYEmu)
    editor.destroy()
  })

  /** the gallery shape at a page Y (EMU), wrapped top and bottom */
  const pageShape = (yEmu: number) =>
    SHAPE_XML.replace(
      /<wp:positionV relativeFrom="\w+">[\s\S]*?<\/wp:positionV>/,
      `<wp:positionV relativeFrom="page"><wp:posOffset>${yEmu}</wp:posOffset></wp:positionV>`,
    ).replace(
      /<wp:wrap\w+(?: [^>]*)?\/>|<wp:wrap\w+[^>]*>[\s\S]*?<\/wp:wrap\w+>/,
      '<wp:wrapTopAndBottom/>',
    )

  it('reports a page-foot top-and-bottom strip as top-and-bottom wrap', async () => {
    // A4 body ends 1440 twips above the paper bottom: the strip sits in the margin
    const box = firstBox(await parseDocx(await buildDocx({ bodyXml: pageShape(9900000) })))
    expect(box.floating).toBe(true)
    expect(shapeWrapOf(box)).toBe('topBottom')
  })

  it('re-picking top and bottom keeps a page-foot strip at its page position', async () => {
    const { editor, parsed } = await openShapeDoc(pageShape(9900000))
    selectShape(editor)
    setFloatingWrap(editor, 'topBottom')
    // no band from the page offset in the open document (it pushed the body
    // down by the whole offset until the file was reopened)
    const box = (editor.getAttributes('docProtected').textboxes as TextboxDisplay[])[0]
    expect(box.bandBottomPx).toBeUndefined()
    expect(box.floating).toBe(true)
    const saved = await saveShape(editor, parsed)
    expect(firstBox(await parseDocx(saved)).floating).toBe(true)
    const xml = await documentXml(saved)
    expect(xml).toContain('<wp:positionV relativeFrom="page">')
    expect(xml).toContain('<wp:wrapTopAndBottom')
    editor.destroy()
  })

  it('a top-and-bottom box over the body keeps its page band through wrap changes', async () => {
    const { editor, parsed } = await openShapeDoc(pageShape(3000000))
    const original = firstBox(parsed)
    expect(original.pageBandYPx).toBe(Math.round(3000000 / 9525))
    expect(shapeWrapOf(original)).toBe('topBottom')
    selectShape(editor)
    setFloatingWrap(editor, 'topBottom')
    expect(firstBox(await parseDocx(await saveShape(editor, parsed))).pageBandYPx).toBe(
      original.pageBandYPx,
    )
    // in front of the text: an ordinary page-relative float, no band
    setFloatingWrap(editor, 'front')
    const front = (editor.getAttributes('docProtected').textboxes as TextboxDisplay[])[0]
    expect(front.pageBandYPx).toBeUndefined()
    expect(front.floating).toBe(true)
    editor.destroy()
  })

  it('a stacking rank leaves a page band box banded', async () => {
    const { editor } = await openShapeDoc(pageShape(3000000))
    selectShape(editor)
    bringToFront(editor)
    const box = (editor.getAttributes('docProtected').textboxes as TextboxDisplay[])[0]
    expect(box.pageBandYPx).toBe(Math.round(3000000 / 9525))
    expect(box.floating).toBeFalsy()
    editor.destroy()
  })

  it('converts a loaded shape back to inline', async () => {
    const { editor, parsed } = await openShapeDoc()
    selectShape(editor)
    setFloatingWrap(editor, null)
    const saved = await saveShape(editor, parsed)
    const box = firstBox(await parseDocx(saved))
    expect(box.floating).toBeFalsy()
    expect(shapeWrapOf(box)).toBeNull()
    expect(await documentXml(saved)).not.toContain('<wp:anchor')
    editor.destroy()
  })

  it('persists behind wrap and rank on an inserted shape', async () => {
    const { editor, parsed } = await openShapeDoc('<w:p><w:r><w:t>Body text</w:t></w:r></w:p>')
    insertShapeAt(editor, 'rect')
    selectShape(editor)
    setFloatingWrap(editor, 'behind')
    bringToFront(editor)
    const reparsed = await parseDocx(await saveShape(editor, parsed))
    const box = firstBox(reparsed)
    expect(box.behind).toBe(true)
    expect(box.z).toBe(1)
    editor.destroy()
  })

  it('keeps the rank when a loaded shape is dragged', async () => {
    const { editor, parsed } = await openShapeDoc()
    selectShape(editor)
    bringToFront(editor)
    // a drag commit writes new posOffsets; the rank must survive the rebuild
    editor.commands.updateAttributes('docProtected', {
      imageOffsetXEmu: 600000,
      imageOffsetYEmu: 100000,
    })
    const box = firstBox(await parseDocx(await saveShape(editor, parsed)))
    expect(box.z).toBe(1)
    expect(box.offsetXEmu).toBe(600000)
    expect(box.offsetYEmu).toBe(100000)
    editor.destroy()
  })

  it('keeps the anchor when a dragged shape has no decidable wrap', async () => {
    // the gallery default (center-aligned square) parses as wrapSides with no
    // side; a null wrap must not win over the anchor rebuild and go inline
    const centered = buildShapeParagraphXml({ prst: 'rect', withTextbox: true })
    const { editor, parsed } = await openShapeDoc(centered)
    selectShape(editor)
    bringToFront(editor)
    editor.commands.updateAttributes('docProtected', {
      imageOffsetXEmu: 600000,
      imageOffsetYEmu: 100000,
    })
    const saved = await saveShape(editor, parsed)
    const box = firstBox(await parseDocx(saved))
    expect(await documentXml(saved)).toContain('<wp:anchor')
    expect(box.offsetXEmu).toBe(600000)
    expect(box.offsetYEmu).toBe(100000)
    expect(box.z).toBe(1)
    editor.destroy()
  })

  it('targets the selected shape in a two-shape paragraph', async () => {
    // a textless first shape is the drawing boxDrawingSegments skips: ordinal
    // targeting would wrap the texted second shape instead
    const withId = (xml: string, id: number): string =>
      xml.replace('<wps:cNvSpPr/>', `<wps:cNvPr id="${id}"/><wps:cNvSpPr/>`)
    const textless = withId(buildShapeParagraphXml({ prst: 'rect', withTextbox: false }), 7)
    const texted = withId(buildShapeParagraphXml({ prst: 'rect', withTextbox: true }), 8)
    const bodyXml =
      textless.slice(0, textless.indexOf('</w:p>')) +
      texted.slice(texted.indexOf('<w:p>') + '<w:p>'.length)
    const { editor, parsed } = await openShapeDoc(bodyXml)
    expect(parsed.blocks.find((b) => b.textboxes?.length)!.textboxes).toHaveLength(2)
    selectShape(editor)
    setFloatingWrap(editor, 'behind')
    const boxes = (await parseDocx(await saveShape(editor, parsed))).blocks.find(
      (b) => b.textboxes?.length,
    )!.textboxes!
    expect(boxes).toHaveLength(2)
    expect(boxes[0].behind).toBe(true)
    expect(boxes[1].behind).toBeFalsy()
    expect(boxes[1].wrapSides).toBe(true)
    editor.destroy()
  })
})
