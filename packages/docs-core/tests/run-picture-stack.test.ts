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
import { floatZIndex } from '../src/editor/extensions/pictures'
import { textboxBoxStyle } from '../src/editor/protected-render'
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

/** a floating text box anchored in its own paragraph */
const textBox = (relativeHeight: number, id: number) =>
  '<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" ' +
  `relativeHeight="${relativeHeight}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1">` +
  '<wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH>' +
  '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>' +
  `<wp:extent cx="914400" cy="457200"/><wp:wrapNone/><wp:docPr id="${id}" name="Text Box ${id}"/>` +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">' +
  `<wps:wsp xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:cNvPr id="${id}" name="Text Box ${id}"/>` +
  '<wps:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="457200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></wps:spPr>' +
  '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Box</w:t></w:r></w:p></w:txbxContent></wps:txbx><wps:bodyPr/></wps:wsp>' +
  '</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>'

async function open(relativeHeights: [number, number, number], after = '') {
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: body(...relativeHeights) + after, withImage: true }),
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
  // the block's band formula
  const front = (z: number) => String(floatZIndex('front', z))
  expect(blockZIndex()).toBe(front(1))
  expect(zIndex()).toEqual([front(2), front(3)])

  select(editor, runPictures(editor)[0].pos)
  sendBackward(editor)
  let [first] = runPictures(editor)
  expect(first.node.attrs.z).toBe(0)
  expect(String(first.node.attrs.xml)).toContain(`relativeHeight="${BASE}"`)
  expect(zIndex()[0]).toBe(front(0))
  expect(editor.state.selection.from).toBe(first.pos)

  bringToFront(editor)
  first = runPictures(editor)[0]
  expect(first.node.attrs.z).toBe(4)
  expect(String(first.node.attrs.xml)).toContain(`relativeHeight="${BASE + 4}"`)
  expect(zIndex()[0]).toBe(front(4))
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

it('a stacking change in a re-ranked document writes Word ranks into its text boxes on save', async () => {
  // re-ranked: block 3 -> 0, second picture 4 -> 1, first picture 5 -> 2, the text box on top
  const boxOf = (editor: Editor) => {
    let at = -1
    editor.state.doc.forEach((node, offset) => {
      if (Array.isArray(node.attrs.textboxes) && node.attrs.textboxes.length) at = offset
    })
    return { pos: at, z: Number(editor.state.doc.nodeAt(at)!.attrs.textboxes[0].z) }
  }
  const picture = await open([3, 5, 4], textBox(6, 9))
  expect(boxOf(picture.editor).z).toBeGreaterThan(2)
  select(picture.editor, runPictures(picture.editor)[0].pos)
  sendToBack(picture.editor)
  expect(await savedRanks(picture)).toEqual([
    BASE,
    BASE - 1,
    BASE + 1,
    BASE + boxOf(picture.editor).z,
  ])
  picture.editor.destroy()

  // the text box's own rank edit re-encodes the pictures too
  const box = await open([3, 5, 4], textBox(6, 9))
  select(box.editor, boxOf(box.editor).pos)
  bringToFront(box.editor)
  expect(await savedRanks(box)).toEqual([BASE, BASE + 2, BASE + 1, BASE + boxOf(box.editor).z])
  box.editor.destroy()

  // a moved block picture is re-encoded too
  const moved = await open([3, 5, 4])
  const block = moved.editor.state.doc.child(0)
  moved.editor.view.dispatch(
    moved.editor.state.tr.setNodeMarkup(0, undefined, {
      ...block.attrs,
      imageOffsetXEmu: 914400,
      imageOffsetYEmu: 0,
    }),
  )
  select(moved.editor, runPictures(moved.editor)[0].pos)
  sendToBack(moved.editor)
  expect((await savedRanks(moved))[0]).toBe(BASE)
  moved.editor.destroy()

  // an in-line run picture made to float joins at rank 0 and re-encodes the others
  const floated = await open([3, 5, 4])
  select(floated.editor, runPictures(floated.editor)[0].pos)
  setFloatingWrap(floated.editor, null)
  select(floated.editor, runPictures(floated.editor)[0].pos)
  setFloatingWrap(floated.editor, 'front')
  expect(await savedRanks(floated)).toEqual([BASE, BASE, BASE + 1])
  floated.editor.destroy()
})

it("an anchor at Word's base rank is re-ranked with a producer's own ranks", async () => {
  // a producer's 5 and 4 lie far under Word's base: the block at the base is on top
  const { editor } = await open([BASE, 5, 4])
  expect(blockRank(editor)).toBe(2)
  expect(runPictures(editor).map((p) => p.node.attrs.z)).toEqual([1, null])
  editor.destroy()
})

it('front and behind ranks map to z-index in rank order, the same for pictures and text boxes', () => {
  const ranks = [-20, -2, -1, 0, 1, 1024, 9999]
  for (const wrap of ['front', 'behind'] as const) {
    const zs = ranks.map((z) => floatZIndex(wrap, z))
    expect(zs).toEqual([...zs].sort((a, b) => a - b))
    expect(new Set(zs).size).toBe(ranks.length)
    expect(zs.every((z) => (wrap === 'front' ? z >= 1 : z <= -1))).toBe(true)
    // a box at Word's base has no parsed rank: it is rank 0
    const unranked = textboxBoxStyle({ paras: [], floating: true, behind: wrap === 'behind' })
    expect(unranked).toContain(`z-index:${floatZIndex(wrap, 0)}`)
    for (const z of ranks) {
      const style = textboxBoxStyle({ paras: [], floating: true, behind: wrap === 'behind', z })
      expect(style).toContain(`z-index:${floatZIndex(wrap, z)}`)
    }
  }
})
