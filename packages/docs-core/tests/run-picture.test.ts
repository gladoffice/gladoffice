// SPDX-License-Identifier: Apache-2.0
// A run picture's edits are written into its own drawing XML, and nothing else of the drawing
// changes (docs/spec/docs-picture-tab-ui.md).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { expect, it } from 'vitest'
import JSZip from 'jszip'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { TINY_PNG_BASE64 } from '../../docx-engine/tests/helpers/build-docx'
import { Editor } from '@tiptap/core'
import type { Node as PmModelNode } from '@tiptap/pm/model'
import { NodeSelection } from '@tiptap/pm/state'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '../src/editor/convert'
import { editorExtensions } from '../src/editor/extensions'
import { executeOps } from '../src/ai/ops'
import { runPictureAttrs } from '../src/editor/run-picture'
import { placedPictureAttrs, type PlaceH, type PlaceV } from '../src/editor/picture-place'

const placed = (attrs: Record<string, unknown>, h: PlaceH, v: PlaceV) =>
  placedPictureAttrs({ type: { name: 'docInlineImage' }, attrs } as never, h, v)
import { runPictureMoved } from '../src/editor/extensions/run-picture-move'

const fixture = (name: string) => readFileSync(join(__dirname, '../../../fixtures/docs', name))

type Json = PmNode & { attrs: Record<string, unknown> }

function runPictures(node: PmNode, out: Json[] = []): Json[] {
  const xml = String(node.attrs?.xml)
  if (node.type === 'docInlineImage' && /^<w:drawing[\s>]/.test(xml) && /<pic:pic[\s>]/.test(xml))
    out.push(node as Json)
  for (const child of node.content ?? []) runPictures(child, out)
  return out
}

async function open(bytes: Uint8Array) {
  const parsed = await parseDocx(bytes)
  const json = blocksToPmDoc(parsed.blocks) as PmNode
  return { parsed, json, pictures: runPictures(json) }
}

async function saved(doc: Awaited<ReturnType<typeof open>>) {
  const plan = pmDocToSavePlan(doc.json, doc.parsed.blocks, doc.parsed.extras.elements)
  const bytes = await saveDocx(doc.parsed, plan.saveBlocks, {})
  return {
    bytes,
    xml: await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string'),
  }
}

const drawings = (xml: string) => xml.match(/<w:drawing>[\s\S]*?<\/w:drawing>/g) ?? []

// the drawing with the edited attributes' values masked: what must not change
const masked = (xml: string) =>
  xml
    .replace(/<wp:extent [^>]*\/>/, '')
    .replace(/<a:ext cx="\d+" cy="\d+"\/>/, '')
    .replace(/<wp:effectExtent [^>]*\/>/, '')
    .replace(/(<a:xfrm)[^>]*>/, '$1>')
    .replace(/<wp:wrap\w+[\s\S]*?(?:\/>|<\/wp:wrap\w+>)/, '')
    .replace(/behindDoc="\d"/, '')

it('a run picture edit changes only the edited attributes of its drawing XML', async () => {
  const doc = await open(fixture('07-images-floating.docx'))
  expect(doc.pictures).toHaveLength(6)
  const [square, , , behind] = doc.pictures
  const before = [String(square.attrs.xml), String(behind.attrs.xml)]
  const width = Number(square.attrs.widthPx)
  Object.assign(
    square.attrs,
    runPictureAttrs(square.attrs, {
      imageWidthPx: width * 2,
      imageHeightPx: Number(square.attrs.heightPx) * 2,
      imageRotDeg: 90,
      imageFlipH: true,
    }),
  )
  Object.assign(behind.attrs, runPictureAttrs(behind.attrs, { imageWrap: 'front' }))
  expect(square.attrs.widthPx).toBe(width * 2)
  expect(square.attrs.rotDeg).toBe(90)
  expect(behind.attrs.wrap).toBe('front')
  expect(masked(String(square.attrs.xml))).toBe(masked(before[0]))
  expect(masked(String(behind.attrs.xml))).toBe(masked(before[1]))

  const { bytes, xml } = await saved(doc)
  expect(drawings(xml)).toContain(square.attrs.xml)
  expect(drawings(xml)).toContain(behind.attrs.xml)
  const again = await open(bytes)
  expect(again.pictures[0].attrs).toMatchObject({ widthPx: width * 2, rotDeg: 90, flipH: true })
  expect(again.pictures[3].attrs).toMatchObject({ wrap: 'front', offsetXEmu: 1828800 })
})

it('a replaced run picture keeps its drawing and points at the new bytes', async () => {
  const doc = await open(fixture('06-images-inline.docx'))
  const picture = doc.pictures[0]
  const before = String(picture.attrs.xml)
  Object.assign(
    picture.attrs,
    runPictureAttrs(picture.attrs, {
      imageDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
      imageReplace: { base64: TINY_PNG_BASE64, mime: 'image/png' },
    }),
  )
  const { bytes, xml } = await saved(doc)
  const rId = /r:embed="([^"]+)"/.exec(before)![1]
  // a replacement also drops the old bytes' crop window (retargetImageBlip)
  const unpointed = (d: string) => d.replace(/r:embed="[^"]+"/, '').replace(/<a:srcRect\/>/, '')
  const written = drawings(xml).find((d) => unpointed(d) === unpointed(before))
  expect(written).toBeDefined()
  expect(written).not.toContain(`r:embed="${rId}"`)
  const again = await open(bytes)
  expect(again.pictures[0].attrs.dataUrl).toBe(`data:image/png;base64,${TINY_PNG_BASE64}`)
})

it("the Position gallery writes a margin-aligned square position into a run picture's drawing", async () => {
  const doc = await open(fixture('07-images-floating.docx'))
  const [square, tight] = doc.pictures
  const before = [String(square.attrs.xml), String(tight.attrs.xml)]
  Object.assign(square.attrs, placed(square.attrs, 'right', 'top'))
  Object.assign(tight.attrs, placed(tight.attrs, 'center', 'bottom'))
  const place = (h: string, v: string) =>
    `<wp:positionH relativeFrom="margin"><wp:align>${h}</wp:align></wp:positionH>` +
    `<wp:positionV relativeFrom="margin"><wp:align>${v}</wp:align></wp:positionV>`
  expect(square.attrs).toMatchObject({ wrap: 'square-right', posH: 'right', posV: 'top' })
  expect(tight.attrs).toMatchObject({ wrap: 'square-left', posH: 'center', posV: 'bottom' })
  expect(String(square.attrs.xml)).toContain(place('right', 'top'))
  expect(String(tight.attrs.xml)).toContain(place('center', 'bottom'))
  // the wrap distances and the stacking stay as written
  const unplaced = (xml: string) =>
    xml
      .replace(/<wp:positionH[\s\S]*?<\/wp:positionV>/, '')
      .replace(/<wp:wrap\w+[\s\S]*?(?:\/>|<\/wp:wrap\w+>)/, '')
  expect(unplaced(String(square.attrs.xml))).toBe(unplaced(before[0]))
  expect(String(tight.attrs.xml)).toMatch(/<wp:anchor [^>]*relativeHeight="1047750"/)
  expect(String(tight.attrs.xml)).toMatch(/<wp:anchor [^>]*distR="114300"/)

  const { bytes, xml } = await saved(doc)
  expect(drawings(xml)).toContain(square.attrs.xml)
  const again = await open(bytes)
  expect(again.pictures[0].attrs).toMatchObject({
    posH: 'right',
    posV: 'top',
    wrap: 'square-right',
  })
  expect(again.pictures[1].attrs).toMatchObject({ posH: 'center', posV: 'bottom' })
})

it('a gallery place survives a one-sided wrap, a wrap change in between and a later Align', async () => {
  const doc = await open(fixture('07-images-floating.docx'))
  const square = doc.pictures[0]
  // wrapText="left" floats the picture on the right; Bottom Left must not keep it there
  square.attrs.xml = String(square.attrs.xml).replace('wrapText="bothSides"', 'wrapText="left"')
  Object.assign(square.attrs, runPictureAttrs(square.attrs, {}))
  expect(square.attrs.wrap).toBe('square-right')
  Object.assign(square.attrs, placed(square.attrs, 'left', 'bottom'))
  expect(square.attrs).toMatchObject({ wrap: 'square-left', posH: 'left', posV: 'bottom' })
  expect(String(square.attrs.xml)).toContain('wrapText="bothSides" distB="57150"')

  // In Front of Text, then the same place again: the wrap's new X is placed again
  Object.assign(square.attrs, placed(square.attrs, 'center', 'bottom'))
  Object.assign(square.attrs, runPictureAttrs(square.attrs, { imageWrap: 'front' }))
  Object.assign(square.attrs, placed(square.attrs, 'center', 'bottom'))
  expect(String(square.attrs.xml)).toContain(
    '<wp:positionH relativeFrom="margin"><wp:align>center</wp:align></wp:positionH>',
  )
  expect(square.attrs).toMatchObject({ wrap: 'square-left', posH: 'center', posV: 'bottom' })

  // Align writes an X offset and keeps the margin-aligned Y, which stays the picture's place
  const aligned = runPictureMoved(square.attrs, { relativeFrom: 'margin', offsetEmu: 0 }, null)
  expect(aligned).toMatchObject({ posH: null, posV: 'bottom', offsetXEmu: 0 })
})

// Word's own files: the opened run pictures save byte for byte, and a resize changes only
// the size of each drawing; the office corpus joins when CORPUS_DIRS names it
// (docs/spec/architecture.md, Corpus round trips)
const corpus = (process.env.CORPUS_DIRS ?? '')
  .split(delimiter)
  .filter(Boolean)
  .flatMap((dir) =>
    readdirSync(dir)
      .filter((name) => name.endsWith('.docx'))
      .map((name) => join(dir, name)),
  )
  .filter((path) => statSync(path).size < 2_000_000)
  .slice(0, Number(process.env.CORPUS_LIMIT ?? 400))

it('run pictures of the Word fixtures and the office corpus save unchanged until edited', async () => {
  let checked = 0
  const files = [
    ...['06-images-inline.docx', '07-images-floating.docx'].map((name) => ({
      name,
      bytes: fixture(name),
    })),
    ...corpus.map((path) => ({ name: path, bytes: readFileSync(path) })),
  ]
  for (const { name, bytes } of files) {
    let doc
    try {
      doc = await open(bytes)
    } catch {
      continue
    }
    if (!doc.pictures.length) continue
    const source = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
    // a Strict file's drawings are read in transitional names and written back in its own
    if (source.includes('purl.oclc.org/ooxml')) continue
    const original = drawings(source)
    // a save consumes its parse: the unedited one gets its own
    expect(drawings((await saved(await open(bytes))).xml), name).toEqual(original)
    const expected = doc.pictures.map((picture) => {
      const before = String(picture.attrs.xml)
      const w = Number(picture.attrs.widthPx)
      const h = Number(picture.attrs.heightPx)
      if (!(w > 0 && h > 0)) return before
      Object.assign(
        picture.attrs,
        runPictureAttrs(picture.attrs, { imageWidthPx: w + 1, imageHeightPx: h + 1 }),
      )
      expect(masked(String(picture.attrs.xml)), name).toBe(masked(before))
      return String(picture.attrs.xml)
    })
    const { xml } = await saved(doc)
    // a drawing can hold another (a text box's), so the written XML is searched as it is
    for (const drawing of expected) expect(xml.includes(drawing), name).toBe(true)
    checked++
  }
  expect(checked).toBeGreaterThanOrEqual(2)
}, 600_000)

it('a moved run picture changes only the position elements of its drawing', async () => {
  const doc = await open(fixture('07-images-floating.docx'))
  const [square, , , behind] = doc.pictures
  const unplaced = (xml: string) =>
    xml.replace(/<wp:position([HV])\b[\s\S]*?<\/wp:position\1>/g, '')
  const before = [String(square.attrs.xml), String(behind.attrs.xml)]
  Object.assign(
    square.attrs,
    runPictureMoved(
      square.attrs,
      { relativeFrom: 'margin', offsetEmu: 1000000 },
      { relativeFrom: 'paragraph', offsetEmu: 95250 },
    ),
  )
  Object.assign(
    behind.attrs,
    runPictureMoved(
      behind.attrs,
      { relativeFrom: 'page', offsetEmu: 2000000 },
      { relativeFrom: 'page', offsetEmu: 3000000 },
    ),
  )
  expect(unplaced(String(square.attrs.xml))).toBe(unplaced(before[0]))
  expect(unplaced(String(behind.attrs.xml))).toBe(unplaced(before[1]))
  expect(square.attrs).toMatchObject({ offsetXEmu: 1000000, offsetYEmu: 95250 })
  const again = await open((await saved(doc)).bytes)
  expect(again.pictures[0].attrs).toMatchObject({ offsetXEmu: 1000000, offsetYEmu: 95250 })
  expect(again.pictures[3].attrs).toMatchObject({ offsetXEmu: 2000000, offsetYEmu: 3000000 })
})

it('a wrap choice on a floating run picture takes effect and keeps its wrap distances', async () => {
  const [square] = (await open(fixture('07-images-floating.docx'))).pictures
  const inline = runPictureAttrs(square.attrs, { imageWrap: null })
  expect(inline.wrap).toBeNull()
  expect(String(inline.xml)).toMatch(/^<w:drawing><wp:inline /)
  const left = runPictureAttrs(square.attrs, { imageWrap: 'square-left' })
  expect(left.wrap).toBe('square-left')
  expect(String(left.xml)).toContain('<wp:align>left</wp:align>')
  expect(String(left.xml)).toContain(
    '<wp:wrapSquare wrapText="bothSides" distB="57150" distL="114300"/>',
  )
  const behind = runPictureAttrs(square.attrs, { imageWrap: 'behind' })
  expect(String(behind.xml)).toContain('<wp:align>right</wp:align>')
})

const editorOf = async (name: string) =>
  new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: (await open(fixture(name))).json as object,
  })

const runPicturesOf = (editor: Editor) => {
  const out: { pos: number; node: PmModelNode }[] = []
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docInlineImage') out.push({ pos, node })
  })
  return out
}

it('setImageProperties reaches only the selected run picture, after the ops before it', async () => {
  const editor = await editorOf('06-images-inline.docx')
  const [first, second] = runPicturesOf(editor)
  editor.view.dispatch(
    editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, first.pos)),
  )
  const scoped = executeOps(editor, [
    { op: 'setImageProperties', target: { scope: 'selection' }, rotation: 90 },
  ])
  expect(scoped.results[0]).toMatchObject({ changed: 1 })
  expect(runPicturesOf(editor)[0].node.attrs.rotDeg).toBe(90)
  expect(runPicturesOf(editor)[1].node.attrs.rotDeg ?? null).toBe(second.node.attrs.rotDeg ?? null)

  const floating = await editorOf('07-images-floating.docx')
  const after = executeOps(floating, [
    { op: 'deleteBlocks', target: { blockIndexes: [0] } },
    { op: 'setImageProperties', target: { nodeType: 'image', blockIndexes: [1] }, widthPx: 110 },
  ])
  expect(after.ok).toBe(true)
  expect(runPicturesOf(floating)[0].node.attrs.widthPx).toBe(110)
  // a picture in its text never makes a paragraph an image block
  const deleted = executeOps(floating, [{ op: 'deleteBlocks', target: { nodeType: 'image' } }])
  expect(deleted.results[0]).toMatchObject({ matched: 0 })
})

it('a replaced run picture in a table cell keeps the other cells as written', async () => {
  const zip = await JSZip.loadAsync(fixture('06-images-inline.docx'))
  const body = await zip.file('word/document.xml')!.async('string')
  const marked = body.replace(
    '<w:t xml:space="preserve">Anna Kowalski</w:t></w:r>',
    '<w:t xml:space="preserve">Anna Kowalski</w:t></w:r><w:bookmarkStart w:id="90" w:name="kept"/><w:bookmarkEnd w:id="90"/>',
  )
  expect(marked).not.toBe(body)
  zip.file('word/document.xml', marked)
  const doc = await open(await zip.generateAsync({ type: 'uint8array' }))
  const cell = doc.pictures.at(-2)!
  const rId = /r:embed="([^"]+)"/.exec(String(cell.attrs.xml))![1]
  Object.assign(
    cell.attrs,
    runPictureAttrs(cell.attrs, {
      imageDataUrl: `data:image/png;base64,${TINY_PNG_BASE64}`,
      imageReplace: { base64: TINY_PNG_BASE64, mime: 'image/png' },
    }),
  )
  const { xml } = await saved(doc)
  expect(xml).toContain('w:name="kept"')
  const written = drawings(xml).find((d) => d.includes('name="portrait.png" descr="Site manager"'))
  expect(written).toBeDefined()
  expect(written).not.toContain(`r:embed="${rId}"`)
})
