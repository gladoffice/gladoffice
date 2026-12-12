// SPDX-License-Identifier: Apache-2.0
// Run pictures stack with picture blocks in one rank space (docs/spec/docs-picture-tab-ui.md).
import { beforeAll, expect, it } from 'vitest'
import JSZip from 'jszip'
import { Editor } from '@tiptap/core'
import type { Node as PmModelNode } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { editorExtensions } from '../src/editor/extensions'
import {
  bringToFront,
  sendBackward,
  sendToBack,
  setFloatingWrap,
} from '../src/editor/floating-z-order'
import { executeOps } from '../src/ai/ops'
import { loadMoreOps } from '../src/ai/more-op-catalog'

beforeAll(() => loadMoreOps())

const BASE = 251658240

const drawing = (relativeHeight: number, id: number) =>
  `<w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${relativeHeight}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
  '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
  `<wp:extent cx="914400" cy="914400"/><wp:wrapNone/><wp:docPr id="${id}" name="Picture ${id}"/>` +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rId10"/></pic:blipFill>' +
  '<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm></pic:spPr></pic:pic>' +
  '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>'

/** block 0: a picture block; blocks 1 and 2: text with a run picture each */
const body = (block: number, first: number, second: number) =>
  `<w:p>${drawing(block, 1)}</w:p>` +
  `<w:p><w:r><w:t>First</w:t></w:r>${drawing(first, 2)}</w:p>` +
  `<w:p><w:r><w:t>Second</w:t></w:r>${drawing(second, 3)}</w:p>`

async function open(relativeHeights: [number, number, number]) {
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: body(...relativeHeights), withImage: true }),
  )
  const element = document.createElement('div')
  document.body.appendChild(element)
  const editor = new Editor({
    element,
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  return { parsed, editor }
}

function runPictures(editor: Editor): { pos: number; node: PmModelNode }[] {
  const out: { pos: number; node: PmModelNode }[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docInlineImage') out.push({ pos, node })
  })
  return out
}

const select = (editor: Editor, pos: number) =>
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))

const blockRank = (editor: Editor) => Number(editor.state.doc.child(0).attrs.imageZOrder ?? 0)

async function savedRanks(doc: Awaited<ReturnType<typeof open>>): Promise<number[]> {
  const json = doc.editor.getJSON() as PmNode
  const plan = pmDocToSavePlan(json, doc.parsed.blocks, doc.parsed.extras.elements)
  const bytes = await saveDocx(doc.parsed, plan.saveBlocks, {})
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
  return [...xml.matchAll(/relativeHeight="(\d+)"/g)].map((m) => Number(m[1]))
}

it("run pictures share the picture blocks' rank space and are re-ranked with them", async () => {
  const word = await open([BASE + 1, BASE + 2, BASE + 3])
  expect(blockRank(word.editor)).toBe(1)
  expect(runPictures(word.editor).map((p) => p.node.attrs.z)).toEqual([2, 3])
  expect(runPictures(word.editor).map((p) => p.node.attrs.zNormalized)).toEqual([null, null])
  word.editor.destroy()

  // a producer's own ranks: re-ranked together by their raw value, the XML as written
  const wild = await open([3, 5, 4])
  expect(blockRank(wild.editor)).toBe(0)
  const [first, second] = runPictures(wild.editor)
  expect([first.node.attrs.z, second.node.attrs.z]).toEqual([2, 1])
  expect(first.node.attrs.zNormalized).toBe(true)
  expect(String(first.node.attrs.xml)).toContain('relativeHeight="5"')
  wild.editor.destroy()
})

it('arrange on a run picture writes base plus rank into its drawing and draws its z-index', async () => {
  const { editor } = await open([BASE + 1, BASE + 2, BASE + 3])
  const zIndex = () =>
    [...editor.view.dom.querySelectorAll<HTMLElement>('img.doc-inline-img')].map(
      (img) => img.style.zIndex,
    )
  const blockZIndex = () =>
    editor.view.dom.querySelector<HTMLElement>('.doc-img-float [style*="z-index"]')!.style.zIndex
  // the block's band formula: a front picture of rank r paints at 2 + r
  expect(blockZIndex()).toBe('3')
  expect(zIndex()).toEqual(['4', '5'])

  select(editor, runPictures(editor)[0].pos)
  sendBackward(editor)
  let [first] = runPictures(editor)
  expect(first.node.attrs.z).toBe(0)
  expect(String(first.node.attrs.xml)).toContain(`relativeHeight="${BASE}"`)
  expect(zIndex()[0]).toBe('2')
  expect(editor.state.selection.from).toBe(first.pos)

  bringToFront(editor)
  first = runPictures(editor)[0]
  expect(first.node.attrs.z).toBe(4)
  expect(String(first.node.attrs.xml)).toContain(`relativeHeight="${BASE + 4}"`)
  expect(zIndex()[0]).toBe('6')
  editor.destroy()
})

it('a rank change in a re-ranked document writes Word ranks into every run picture on save', async () => {
  const doc = await open([3, 5, 4])
  // untouched, every anchor keeps the producer's value
  expect(await savedRanks(doc)).toEqual([3, 5, 4])
  select(doc.editor, runPictures(doc.editor)[0].pos)
  sendToBack(doc.editor)
  const [block, first, second] = await savedRanks(doc)
  expect([block, first, second]).toEqual([BASE, BASE - 1, BASE + 1])
  doc.editor.destroy()

  // an in-line run picture arranged into the stack re-encodes the others too
  const inline = await open([3, 5, 4])
  select(inline.editor, runPictures(inline.editor)[0].pos)
  setFloatingWrap(inline.editor, null)
  expect(await savedRanks(inline)).toEqual([3, 4])
  select(inline.editor, runPictures(inline.editor)[0].pos)
  sendToBack(inline.editor)
  expect(await savedRanks(inline)).toEqual([BASE, BASE - 1, BASE + 1])
  inline.editor.destroy()
})

it('arrangeObject reaches the run pictures of a text block', async () => {
  const { editor } = await open([BASE + 1, BASE + 2, BASE + 3])
  const done = executeOps(editor, [
    { op: 'arrangeObject', target: { blockIndexes: [2] }, order: 'back' },
  ])
  expect(done.ok, JSON.stringify(done)).toBe(true)
  expect(done.results[0]).toMatchObject({ changed: 1 })
  expect(runPictures(editor)[1].node.attrs.z).toBe(0)
  expect(blockRank(editor)).toBe(1)
  editor.destroy()
})
