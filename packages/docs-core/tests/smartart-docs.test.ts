// SPDX-License-Identifier: Apache-2.0
// SmartArt in Docs (docs/spec/smartart.md, Editing in Docs): insert and edit by the agent, save as SmartArt.
import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { Editor } from '@tiptap/core'
import { closeHistory } from '@tiptap/pm/history'
import { buildBlankDocx, parseDocx, saveDocx, type DiagramDisplay } from '@gladoffice/docx-engine'
import { validateOoxml, xmllintAvailable } from '../../../tools/ooxml-validate/validate-pptx.mjs'
import { editorExtensions } from '../src/editor/extensions'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { executeTool } from '../src/ai/tools'
import { smartArtActionAttrs, smartArtCommand, newSmartArtAttrs } from '../src/editor/smartart'
import { diagramSpecOf } from '../src/editor/extensions/protected-box-spec'
import { selectedSmartArt, setSmartArtTheme } from '../src/editor/smartart-pick'
import { createDiagram, sampleDiagram, type Diagram } from '@gladoffice/diagram-core'
import { wordPictureSrc } from '../src/editor/image-actions'

it('our drawing shows chevrons, polygons and diagonal lines in Docs', () => {
  const spec = (diagram: Diagram) =>
    JSON.stringify(diagramSpecOf(newSmartArtAttrs(diagram).diagramDisplay))
  expect(spec(sampleDiagram('chevron-process', 'Text'))).toContain('clip-path:polygon(0% 0%,75% 0%')
  const hub = spec(createDiagram('radial', ['Hub', 'A', 'B', 'C', 'D', 'E'], [0, 1, 1, 1, 1, 1]))
  expect(hub).toMatch(/transform-origin:0 50%;transform:rotate\(/)
})

it('a click on a drawn node picks it for the node panel, whose action is one undo step', () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: { type: 'doc', content: [{ type: 'docParagraph' }] },
  })
  editor.commands.insertContentAt(0, {
    type: 'docProtected',
    attrs: newSmartArtAttrs(createDiagram('basic-process', ['A', 'B', 'C'])),
  })
  // the insert is its own undo step, as a ribbon click is
  editor.view.dispatch(closeHistory(editor.state.tr))
  const shape = editor.view.dom.querySelector<HTMLElement>('[data-node-id="n2"]')!
  editor.view.someProp('handleClickOn', (f) =>
    f(editor.view, 1, editor.state.doc.child(0), 0, { target: shape } as never, true),
  )
  expect(selectedSmartArt(editor.state)?.nodeId).toBe('n2')
  expect(shape.classList.contains('doc-diagram-picked')).toBe(true)

  expect(smartArtCommand(editor, 'promote')).toBe(false)
  expect(smartArtCommand(editor, 'add')).toBe(true)
  const hit = selectedSmartArt(editor.state)!
  expect(hit.diagram.nodes.map((n) => n.text)).toEqual(['A', 'B', '', 'C'])
  expect(hit.nodeId).toBe(hit.diagram.nodes[2]!.id)
  editor.commands.undo()
  expect(diagramBlock(editor).genDiagram.nodes).toHaveLength(3)
  editor.destroy()
})

it('a node picture in Docs is PNG, JPEG or GIF bytes, drawn in the node and refused otherwise', () => {
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  const attrs = newSmartArtAttrs(createDiagram('basic-list', ['A', 'B']))
  expect(smartArtActionAttrs(attrs, { picture: 'https://example.com/a.png' }, 'n1')).toBeNull()
  expect(
    smartArtActionAttrs(attrs, { picture: 'data:image/svg+xml;base64,PHN2Zy8+' }, 'n1'),
  ).toBeNull()
  const next = smartArtActionAttrs(attrs, { picture: png }, 'n1')!
  const shapes = (next.diagramDisplay as { shapes: { imageDataUrl?: string; nodeId?: string }[] })
    .shapes
  expect(shapes.find((s) => s.imageDataUrl)?.nodeId).toBe('n1')
  expect(smartArtActionAttrs(next, { picture: null }, 'n1')!.genDiagram).toEqual(attrs.genDiagram)
})

const run = (editor: Editor, name: string, input: object) =>
  executeTool(
    editor,
    { id: 'c', name, input: input as Record<string, unknown> },
    { bullet: null, ordered: null },
  ) as Awaited<ReturnType<typeof executeTool>>

const diagramBlock = (editor: Editor) => {
  let found: Record<string, unknown> | null = null
  editor.state.doc.forEach((n) => {
    if (n.attrs.genDiagram) found = n.attrs
  })
  return found as unknown as Record<string, unknown> & {
    genDiagram: { nodes: { id: string; text: string; level: number }[] }
  }
}

it('insert_smart_art and edit_smart_art build a diagram the save writes as Word SmartArt', async () => {
  const parsed = await parseDocx(await buildBlankDocx())
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)

  const inserted = run(editor, 'insert_smart_art', {
    layout: 'basic-process',
    items: [{ text: 'Plan' }, { text: 'Build' }],
    afterBlockIndex: -1,
  })
  expect(inserted.isError, inserted.output).toBeFalsy()
  expect(inserted.output).toContain('n1: Plan; n2: Build')

  const edited = run(editor, 'edit_smart_art', {
    blockIndex: 0,
    ops: [
      { op: 'add', after: 'n2', text: 'Ship' },
      { op: 'setText', id: 'n1', text: 'Design' },
    ],
  })
  expect(edited.isError, edited.output).toBeFalsy()
  expect(diagramBlock(editor).genDiagram.nodes.map((n) => n.text)).toEqual([
    'Design',
    'Build',
    'Ship',
  ])
  expect(
    run(editor, 'edit_smart_art', { blockIndex: 0, ops: [{ op: 'remove', id: 'zz' }] }).isError,
  ).toBe(true)
  for (const op of [
    { op: 'setLayout', layout: 'constructor' },
    { op: 'explode' },
    { op: 'setText', id: 'n1', text: 3 },
  ]) {
    const refused = run(editor, 'edit_smart_art', { blockIndex: 0, ops: [op] })
    expect(refused.isError, JSON.stringify(op)).toBe(true)
    expect(refused.output).toMatch(/must be/)
  }

  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks, parsed.extras.elements)
  const saved = await saveDocx(parsed, plan.saveBlocks, {})
  if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
  const again = await parseDocx(saved)
  const outline = again.blocks.find((b) => b.diagramDisplay)?.diagramDisplay?.diagram
  expect(outline?.layout).toBe('basic-process')
  expect(outline?.nodes.map((n) => n.text)).toEqual(['Design', 'Build', 'Ship'])
  editor.destroy()
})

it('an outline whose levels skip or start above 0 is normalized before it is drawn or saved', async () => {
  const parsed = await parseDocx(await buildBlankDocx())
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  const inserted = run(editor, 'insert_smart_art', {
    layout: 'org-chart',
    items: [
      { text: 'CEO', level: 1 },
      { text: 'CTO', level: 3 },
    ],
    afterBlockIndex: -1,
  })
  expect(inserted.isError, inserted.output).toBeFalsy()
  expect(diagramBlock(editor).genDiagram.nodes.map((n) => n.level)).toEqual([0, 1])
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks, parsed.extras.elements)
  const saved = await saveDocx(parsed, plan.saveBlocks, {})
  if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
  editor.destroy()
})

it('an edited Word diagram saves into its own paragraph and keeps its place on the page', () => {
  const word = {
    docxIndex: 4,
    blockType: 'passthrough',
    diagramDisplay: {
      widthPx: 480,
      heightPx: 288,
      shapes: [],
      floating: true,
      offsetXEmu: 9525,
      diagram: { layout: 'basic-list', nodes: [{ id: 'n1', text: 'A', level: 0 }] },
    },
  }
  const once = smartArtActionAttrs(word, 'add', 'n1')!
  const twice = smartArtActionAttrs(once, 'add', 'n1')!
  expect(twice.docxIndex).toBe(4)
  expect(twice.diagramDisplay).toMatchObject({ floating: true, offsetXEmu: 9525, widthPx: 480 })
})

it('a Word diagram in a content control saves in place after an edit, and its copy as a new one', async () => {
  const made = await saveDocx(await parseDocx(await buildBlankDocx()), [
    {
      kind: 'diagram',
      diagram: {
        layout: 'basic-process',
        nodes: [
          { id: 'n1', text: 'A', level: 0 },
          { id: 'n2', text: 'B', level: 0 },
        ],
      },
      extentPx: { w: 480, h: 288 },
    },
  ])
  const zip = await JSZip.loadAsync(made)
  const xml = await zip.file('word/document.xml')!.async('string')
  zip.file(
    'word/document.xml',
    xml.replace(
      /<w:p\b(?:(?!<w:p\b).)*<w:drawing>.*?<\/w:p>/s,
      (p) =>
        `<w:sdt><w:sdtPr><w:tag w:val="keep"/></w:sdtPr><w:sdtContent>${p}</w:sdtContent></w:sdt>`,
    ),
  )
  const parsed = await parseDocx(await zip.generateAsync({ type: 'uint8array' }))
  const doc = blocksToPmDoc(parsed.blocks) as PmNode
  const at = doc.content!.findIndex((n) => n.attrs?.diagramDisplay)
  const word = doc.content![at]!
  const edited = smartArtActionAttrs(word.attrs!, 'add', 'n2')!
  doc.content!.splice(at, 1, { ...word, attrs: edited }, { ...word, attrs: edited })
  const plan = pmDocToSavePlan(doc, parsed.blocks, parsed.extras.elements)
  const saved = await saveDocx(parsed, plan.saveBlocks, {})
  if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
  const body = await (await JSZip.loadAsync(saved)).file('word/document.xml')!.async('string')
  expect(body).toMatch(/<w:tag w:val="keep"\/>.*?r:dm=".*?<\/w:sdt>/s)
  expect(new Set(body.match(/r:dm="[^"]+"/g)).size).toBe(2)
  const outlines = (await parseDocx(saved)).blocks.flatMap((b): Diagram[] =>
    b.diagramDisplay?.diagram ? [b.diagramDisplay.diagram] : [],
  )
  expect(outlines.map((d) => d.nodes.length)).toEqual([3, 3])
})

it('a picked SVG becomes a PNG node picture and an undrawable one is refused', async () => {
  const svg = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"/>')}`
  const sizes: number[][] = []
  const raster = async (_: string, w: number, h: number) => (sizes.push([w, h]), 'UE5H')
  expect(await wordPictureSrc(svg, raster)).toBe('data:image/png;base64,UE5H')
  expect(sizes).toEqual([[40, 20]])
  expect(await wordPictureSrc('data:image/bmp;base64,Qk0=')).toBeNull()
})

it('the node panel actions are diagram-core’s and refuse what cannot apply', () => {
  const attrs = newSmartArtAttrs(createDiagram('org-chart', ['Lead', 'Ana'], [0, 1]))
  expect(smartArtActionAttrs(attrs, 'promote', 'n1')).toBeNull()
  const demoted = smartArtActionAttrs(attrs, 'addChild', 'n2')!
  expect((demoted.genDiagram as { nodes: { level: number }[] }).nodes.map((n) => n.level)).toEqual([
    0, 1, 2,
  ])
  const relaid = smartArtActionAttrs(attrs, { layout: 'basic-cycle' })!
  expect((relaid.diagramDisplay as { shapes: unknown[] }).shapes.length).toBeGreaterThan(0)
})

it('a flowchart in Docs takes the document’s theme colours, on the page and in the saved file', async () => {
  const parsed = await parseDocx(await buildBlankDocx())
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  await setSmartArtTheme(editor, { accent1: 'AA1122' }, false)
  run(editor, 'insert_smart_art', {
    layout: 'flowchart-down',
    outline: '(Start)\nWrite\n(End)',
    afterBlockIndex: -1,
  })
  run(editor, 'insert_smart_art', { layout: 'basic-process', afterBlockIndex: 0 })
  const colours = (block: number) =>
    JSON.stringify(
      (editor.state.doc.child(block).attrs.diagramDisplay as DiagramDisplay).shapes.map((s) => [
        s.fillHex,
        s.lnHex,
      ]),
    )
  expect(colours(0)).toContain('AA1122')
  // the ten Office layouts keep Office's colours, as in Slides
  const office = colours(1)
  expect(office).not.toContain('AA1122')

  const themeColors = { accent1: '117733' }
  await setSmartArtTheme(editor, themeColors, true)
  expect(colours(0)).toContain('117733')
  expect(colours(0)).not.toContain('AA1122')
  expect(colours(1)).toBe(office)

  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks, parsed.extras.elements)
  const saved = await saveDocx(parsed, plan.saveBlocks, { themeColors })
  const drawing = (await JSZip.loadAsync(saved)).file('word/diagrams/drawing1.xml')!
  expect(await drawing.async('string')).toContain('117733')

  // opened again: as the file has it, until the user takes another theme
  const opened = await parseDocx(saved)
  editor.commands.setContent(blocksToPmDoc(opened.blocks) as never)
  const filed = editor.getJSON()
  await setSmartArtTheme(editor, themeColors, false)
  expect(editor.getJSON()).toEqual(filed)
  await setSmartArtTheme(editor, { accent1: '445566' }, true)
  expect(colours(0)).toContain('445566')
  expect(colours(1)).not.toContain('445566')
  const next = pmDocToSavePlan(editor.getJSON() as PmNode, opened.blocks, opened.extras.elements)
  const again = await saveDocx(opened, next.saveBlocks, { themeColors: { accent1: '445566' } })
  const flow = (await parseDocx(again)).blocks.find((b) => b.diagramDisplay)!.diagramDisplay!
  expect(flow.shapes.map((s) => s.fillHex)).toContain('445566')
  expect(flow.shapes.map((s) => s.fillHex)).not.toContain('117733')
  editor.destroy()
})

it('the links of a flowchart and a mind map keep their shape through a Word file', async () => {
  const parsed = await parseDocx(await buildBlankDocx())
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  for (const [layout, outline] of [
    ['flowchart-right', '(ابدأ)\nخطة\n(نهاية)'],
    ['mind-map', 'Root\n  A\n  B\n  C'],
  ])
    run(editor, 'insert_smart_art', { layout, outline, afterBlockIndex: -1 })
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks, parsed.extras.elements)
  const saved = await saveDocx(parsed, plan.saveBlocks, {})
  if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
  const [map, flow] = (await parseDocx(saved)).blocks.flatMap((b) => b.diagramDisplay ?? [])
  // each link is a line and a head that points left
  const heads = flow!.shapes.filter((s) => s.prst === 'triangle')
  expect(heads.map((s) => s.rotDeg)).toEqual([270, 270])
  expect(flow!.shapes.filter((s) => s.prst === 'line')).toHaveLength(2)
  expect(map!.shapes.filter((s) => s.prst === 'curvedConnector3')).toHaveLength(3)
  for (const s of [...map!.shapes, ...flow!.shapes]) expect(s.prst).toBeTruthy()
  // no curve is a filled box on the page
  const drawn = (display: DiagramDisplay) => JSON.stringify(diagramSpecOf(display))
  expect(drawn(map!).match(/clip-path:polygon/g)?.length).toBeGreaterThanOrEqual(2)
  editor.destroy()
})

it('each paragraph of a node has the direction of its own letters', async () => {
  const display = newSmartArtAttrs(
    createDiagram('basic-list', ['خطة\nReady?\n2026', 'Plain\nText']),
  ).diagramDisplay
  const spec = JSON.stringify(diagramSpecOf(display))
  expect(spec.match(/direction:rtl"},"[^"]*"/g)).toEqual([
    'direction:rtl"},"خطة"',
    'direction:rtl"},"2026"',
  ])
  expect(spec).toContain('"Plain\\nText"')
})

it('right-to-left diagrams in Docs run from the right, with right-to-left paragraphs in the file', async () => {
  const parsed = await parseDocx(await buildBlankDocx())
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  const items = [{ text: 'بحث' }, { text: 'تصميم؟' }]
  run(editor, 'insert_smart_art', { layout: 'chevron-process', items, afterBlockIndex: -1 })
  run(editor, 'insert_smart_art', {
    layout: 'flowchart-right',
    outline: '(ابدأ)\nجاهز؟',
    afterBlockIndex: 0,
  })
  const drawn = (display: DiagramDisplay) =>
    display.shapes.filter((s) => s.texts?.join('').trim()).map((s) => s.xPx)
  const falling = ([a, b]: number[]) => a! > b!
  for (const block of [0, 1])
    expect(falling(drawn(editor.state.doc.child(block).attrs.diagramDisplay))).toBe(true)
  expect(editor.view.dom.innerHTML).toMatch(/direction:\s*rtl/)

  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks, parsed.extras.elements)
  const saved = await saveDocx(parsed, plan.saveBlocks, {})
  if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
  const zip = await JSZip.loadAsync(saved)
  for (const n of [1, 2]) {
    expect(await zip.file(`word/diagrams/drawing${n}.xml`)!.async('string')).toContain('rtl="1"')
    expect(await zip.file(`word/diagrams/data${n}.xml`)!.async('string')).toContain(
      '<dgm:dir val="rev"/>',
    )
  }
  const again = (await parseDocx(saved)).blocks.flatMap((b) => b.diagramDisplay ?? [])
  expect(again).toHaveLength(2)
  for (const display of again) {
    expect(falling(drawn(display))).toBe(true)
    expect(JSON.stringify(diagramSpecOf(display))).toContain('direction:rtl')
    expect(display.diagram?.rtl).toBeUndefined()
  }
  editor.destroy()
})

it('text on an arrow that Word turned half round stands upright, and a flipped arrow points left', () => {
  const box = { xPx: 0, yPx: 0, wPx: 100, hPx: 40 }
  const spec = (shape: DiagramDisplay['shapes'][number]) =>
    JSON.stringify(diagramSpecOf({ widthPx: 100, heightPx: 40, shapes: [shape] }))
  const arrow = { ...box, prst: 'chevron', texts: ['خطة'], textBox: box }
  expect(spec({ ...arrow, rotDeg: 180 })).toContain('transform:rotate(-180deg)')
  expect(spec(arrow)).toContain('polygon(0% 0%')
  expect(spec({ ...arrow, flipH: true })).toContain('polygon(100% 0%')
})

it('a flowchart in Docs is drawn, edited and saved as Word SmartArt', async () => {
  const parsed = await parseDocx(await buildBlankDocx())
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
  })
  editor.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  const inserted = run(editor, 'insert_smart_art', {
    layout: 'flowchart-down',
    outline: '(Start)\nWrite\nGood? -> [No] Write\n  [Yes] Print\n(End)',
    afterBlockIndex: -1,
  })
  expect(inserted.isError, inserted.output).toBeFalsy()
  const edited = run(editor, 'edit_smart_art', {
    blockIndex: 0,
    ops: [
      { op: 'setLabel', id: 'n4', text: 'Fine' },
      { op: 'link', id: 'n4', to: 'n2', text: 'Again' },
    ],
  })
  expect(edited.isError, edited.output).toBeFalsy()
  const { genDiagram } = diagramBlock(editor)
  // steps, their arrows and their labels
  expect(editor.view.dom.querySelectorAll('[data-node-id="n3"]').length).toBeGreaterThan(0)
  expect(editor.view.dom.textContent).toContain('Again')

  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks, parsed.extras.elements)
  const saved = await saveDocx(parsed, plan.saveBlocks, {})
  if (xmllintAvailable()) expect(await validateOoxml(saved)).toEqual([])
  const again = await parseDocx(saved)
  const outline = again.blocks.find((b) => b.diagramDisplay)?.diagramDisplay?.diagram
  expect(outline).toEqual(genDiagram)
  editor.destroy()
})
