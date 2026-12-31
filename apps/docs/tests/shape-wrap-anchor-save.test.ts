// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import JSZip from 'jszip'
import { buildShapeParagraphXml, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { setFloatingWrap } from '@gladoffice/docs-core/editor/floating-z-order'
import { applyShapeWrapForSaveAt } from '@gladoffice/docs-core/editor/shape-wrap-save'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { insertShapeAt } from '../src/renderer/insert-actions'

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
})
const shape = (id: number) =>
  buildShapeParagraphXml({ prst: 'rect', withTextbox: true, id })
    .replace('<wps:cNvSpPr/>', `<wps:cNvPr id="${id}"/><wps:cNvSpPr/>`)
    .replace(
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset>',
      '<wp:positionV relativeFrom="paragraph"><wp:posOffset>190500</wp:posOffset>',
    )
const hOf = (xml: string) => xml.match(/<wp:positionH[\s\S]*?<\/wp:positionH>/)![0]
const vOf = (xml: string) => xml.match(/<wp:positionV[\s\S]*?<\/wp:positionV>/)![0]
const extentOf = (xml: string) => xml.match(/<wp:extent\b[^>]*\/>/)![0]
const drawingsOf = (xml: string) =>
  [...xml.matchAll(/<w:drawing>[\s\S]*?<\/w:drawing>/g)].map((match) => match[0])
async function open(bodyXml: string) {
  const original = await parseDocx(await buildDocx({ bodyXml }))
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(original.blocks) as never,
  })
  editors.push(editor)
  editor.commands.setNodeSelection(0)
  return {
    editor,
    original,
    save: async () => {
      const plan = pmDocToSavePlan(editor.getJSON() as PmNode, original.blocks)
      const bytes = await saveDocx(original, plan.saveBlocks)
      const xml = (
        await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
      ).replace(/ w14:paraId="[0-9A-F]{8}"/g, '')
      return { bytes, xml }
    },
  }
}

it.each(['left', 'right'] as const)(
  'shape save aligns the selected centered anchor %s and retains its other XML',
  async (side) => {
    const source = shape(101)
    const view = await open(source)
    setFloatingWrap(view.editor, `square-${side}`)
    const { xml, bytes } = await view.save()
    expect(hOf(xml)).toBe(
      `<wp:positionH relativeFrom="column"><wp:align>${side}</wp:align></wp:positionH>`,
    )
    expect(vOf(xml)).toBe(vOf(source))
    expect(extentOf(xml)).toBe(extentOf(source))
    expect(xml).toContain('<wp:wrapSquare wrapText="bothSides"/>')
    expect(drawingsOf(xml)[0].replace(hOf(xml), hOf(source))).toBe(drawingsOf(source)[0])
    expect((await parseDocx(bytes)).blocks[0].textboxes![0].wrapSide).toBe(side)
  },
)

it('shape save preserves explicit horizontal offsets when changing wrapping', async () => {
  const source = shape(101).replace(
    hOf(shape(101)),
    '<wp:positionH relativeFrom="column"><wp:posOffset>500000</wp:posOffset></wp:positionH>',
  )
  const view = await open(source)
  setFloatingWrap(view.editor, 'square-right')
  const { xml } = await view.save()
  expect(hOf(xml)).toBe(hOf(source))
  expect(vOf(xml)).toBe(vOf(source))
  expect(extentOf(xml)).toBe(extentOf(source))
})

it('shape save changes only the selected anchor beside another drawing', async () => {
  const first = shape(101)
  const second = shape(102)
  const source = first.replace('</w:p>', '') + second.replace('<w:p>', '')
  const view = await open(source)
  setFloatingWrap(view.editor, 'square-right')
  const { xml } = await view.save()
  const drawings = drawingsOf(xml)
  expect(drawings).toHaveLength(2)
  expect(hOf(drawings[0])).toContain('<wp:align>right</wp:align>')
  expect(vOf(drawings[0])).toBe(vOf(first))
  expect(extentOf(drawings[0])).toBe(extentOf(first))
  expect(drawings[1]).toBe(drawingsOf(second)[0])
})

it('shape save preserves anchor positions for non-side wrapping changes', async () => {
  const source = shape(101)
  const view = await open(source)
  setFloatingWrap(view.editor, 'behind')
  const { xml } = await view.save()
  expect(hOf(xml)).toBe(hOf(source))
  expect(vOf(xml)).toBe(vOf(source))
  expect(extentOf(xml)).toBe(extentOf(source))
  expect(xml).toContain('<wp:wrapNone/>')
})

it('inserted shape side wrapping survives save without an original block', async () => {
  const view = await open('<w:p><w:r><w:t>Body</w:t></w:r></w:p>')
  insertShapeAt(view.editor, 'rect')
  let shapePos = -1
  view.editor.state.doc.descendants((node, position) => {
    if (node.type.name === 'docProtected') shapePos = position
  })
  expect(shapePos).toBeGreaterThanOrEqual(0)
  view.editor.commands.setNodeSelection(shapePos)
  setFloatingWrap(view.editor, 'square-right')
  const { xml, bytes } = await view.save()
  expect(hOf(xml)).toContain('<wp:align>right</wp:align>')
  expect(
    (await parseDocx(bytes)).blocks.flatMap((block) => block.textboxes ?? [])[0].wrapSide,
  ).toBe('right')
})

it('shape side wrapping refuses an unknown drawing identity', () => {
  const source = shape(101)
  expect(applyShapeWrapForSaveAt(source, { shapeId: 'missing', boxIndex: 0 }, 'square-right')).toBe(
    source,
  )
})

it('the wrap of a connector without an id reaches its own drawing, not the text box after it', async () => {
  const connector = buildShapeParagraphXml({ prst: 'bentConnector5', withTextbox: false, id: 7 })
    .replace(/<wp:wrap\w+[^>]*?\/>/, '<wp:wrapNone/>')
    .replace(/<wp:wrapSquare[\s\S]*?<\/wp:wrapSquare>/, '<wp:wrapNone/>')
  const box = buildShapeParagraphXml({ prst: 'rect', withTextbox: true, id: 8 })
  const run = (xml: string) => /<w:r>[\s\S]*<\/w:r>/.exec(xml)![0]
  const view = await open(`<w:p>${run(connector)}${run(box)}</w:p>`)
  const node = view.editor.state.doc.child(0)
  const [first, ...rest] = node.attrs.textboxes
  expect(rest).toHaveLength(1)
  view.editor.view.dispatch(
    view.editor.state.tr.setNodeAttribute(0, 'textboxes', [
      { ...first, behind: true, floating: true },
      ...rest,
    ]),
  )
  const { xml } = await view.save()
  const [one, two] = drawingsOf(xml)
  expect(one).toContain('behindDoc="1"')
  expect(two).not.toContain('behindDoc="1"')
})
