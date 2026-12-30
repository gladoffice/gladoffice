// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// SVG pictures in Docs (docs/spec/docs-insert-ui.md, SVG pictures): kept as SVG over a PNG
// fallback, saved as Word saves them, shown still, inserted from the SVG assets and edited
// in the SVG Vector editor through a linked tab.
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import JSZip from 'jszip'
import { parseDocx, saveDocx } from '@gladoffice/docx-engine'
import type { EditorLink, OfficeFile } from '@gladoffice/platform'
import { blocksToPmDoc, pmDocToSavePlan, type PmNode } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import {
  insertImageFromDataUrl,
  replacedPictureAttrs,
} from '@gladoffice/docs-core/editor/image-actions'
import { svgDataUrl, svgStill, svgTextOf } from '@gladoffice/docs-core/editor/svg-picture'
import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { contextMenuItems } from '../src/renderer/context-menu-model'
import { openLinkedSvgPicture } from '../src/web-svelte/linked-picture'
import { linkHost, svgEditing } from '../src/web-svelte/link-host'
import { insertInto, prepareLibraryItem } from '../src/web-svelte/library-insert'
import { deliverLibraryItem } from '@gladoffice/platform/library-insert'
import * as phased from '@gladoffice/docs-core/phased-content'

// a document still streaming its later blocks, when a test says so
vi.mock('@gladoffice/docs-core/phased-content', async (original) => {
  const real = await original<typeof import('@gladoffice/docs-core/phased-content')>()
  return { ...real, isPhasedContentPending: vi.fn(real.isPhasedContentPending) }
})

/** prepared, then its step at once, as the shell's write gate runs it on a writable file */
async function insertLibraryItem(...args: Parameters<typeof prepareLibraryItem>) {
  const step = await prepareLibraryItem(...args)
  return step ? step() : false
}

// jsdom has no canvas: the PNG fallback is a stand-in that records what it was drawn from
const PNG = 'iVBORw0KGgo='
const drawn: { text: string; width: number; height: number }[] = []
const rasterize = vi.fn(async (text: string, width: number, height: number) => {
  drawn.push({ text, width, height })
  return PNG
})
vi.mock('@gladoffice/docs-core/editor/svg-picture', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@gladoffice/docs-core/editor/svg-picture')>()),
  svgPng: (text: string, width: number, height: number) => rasterize(text, width, height),
}))

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20" viewBox="0 0 40 20">' +
  '<rect width="40" height="20" fill="#1030e0"/></svg>'
const MOVING =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><style>@keyframes s{to{opacity:0}}</style>' +
  '<rect width="10" height="10"><animate attributeName="x" to="5" dur="1s"/></rect></svg>'

beforeAll(() => {
  // focusing an inserted picture scrolls the selection into view: jsdom lays out nothing
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] })
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
  })
})

const editors: Editor[] = []
afterEach(() => {
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  document.body.replaceChildren()
  drawn.length = 0
  linkHost.openLinked = undefined
})

function editorOf(content: unknown) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: content as never,
  })
  editors.push(editor)
  return editor
}

async function blankDocument() {
  const parsed = await parseDocx(
    await buildDocx({ bodyXml: '<w:p><w:r><w:t>Body</w:t></w:r></w:p>' }),
  )
  return { parsed, editor: editorOf(blocksToPmDoc(parsed.blocks)) }
}

function pictureAt(editor: Editor) {
  let found: { pos: number; attrs: Record<string, unknown> } | undefined
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === 'docProtected' && node.attrs.blockType === 'image')
      found = { pos, attrs: node.attrs }
  })
  return found
}

const selectPicture = (editor: Editor) =>
  editor.view.dispatch(
    editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pictureAt(editor)!.pos)),
  )

async function save(editor: Editor, parsed: Awaited<ReturnType<typeof parseDocx>>) {
  const plan = pmDocToSavePlan(editor.getJSON() as PmNode, parsed.blocks)
  return saveDocx(parsed, plan.saveBlocks)
}

const svgBlips = async (bytes: Uint8Array) => {
  const xml = await (await JSZip.loadAsync(bytes)).file('word/document.xml')!.async('string')
  return xml.match(/<asvg:svgBlip\b/g)?.length ?? 0
}

it('an svg data URL is inserted as an svg picture over a PNG fallback', async () => {
  const { editor } = await blankDocument()
  expect(await insertImageFromDataUrl(editor, svgDataUrl(ICON), 'Icon')).toBe(true)
  const { attrs } = pictureAt(editor)!
  expect(svgTextOf(String(attrs.imageSvg))).toBe(ICON)
  expect(attrs.imageDataUrl).toBe(`data:image/png;base64,${PNG}`)
  expect(attrs).toMatchObject({ imageWidthPx: 40, imageHeightPx: 20, label: 'Icon' })
  expect(drawn).toEqual([{ text: ICON, width: 40, height: 20 }])
  // the page shows the SVG, not the fallback
  const img = editor.view.dom.querySelector<HTMLImageElement>('img.doc-protected-img')!
  expect(svgTextOf(img.getAttribute('src')!)).toBe(ICON)
})

it('an svg picture saves as an svgBlip over its PNG', async () => {
  const { editor, parsed } = await blankDocument()
  await insertImageFromDataUrl(editor, svgDataUrl(ICON))
  const saved = await save(editor, parsed)
  expect(await svgBlips(saved)).toBe(1)
  const block = (await parseDocx(saved)).blocks.find((b) => b.type === 'image')!
  expect(block.imageDataUrl).toBe(`data:image/png;base64,${PNG}`)
  expect(svgTextOf(block.imageVectorUrl!)).toBe(ICON)
})

it('an opened svgBlip picture keeps its SVG through open and save', async () => {
  const first = await blankDocument()
  await insertImageFromDataUrl(first.editor, svgDataUrl(ICON))
  const parsed = await parseDocx(await save(first.editor, first.parsed))
  const editor = editorOf(blocksToPmDoc(parsed.blocks))
  expect(svgTextOf(String(pictureAt(editor)!.attrs.imageSvg))).toBe(ICON)
  expect(await svgBlips(await save(editor, parsed))).toBe(1)
  // resized: the drawing XML and its svgBlip stay
  const { pos, attrs } = pictureAt(editor)!
  editor.view.dispatch(
    editor.state.tr.setNodeMarkup(pos, undefined, {
      ...attrs,
      imageWidthPx: 80,
      imageHeightPx: 40,
    }),
  )
  const resized = await parseDocx(await save(editor, parsed))
  const block = resized.blocks.find((b) => b.type === 'image')!
  expect(block.imageWidthPx).toBe(80)
  expect(svgTextOf(block.imageVectorUrl!)).toBe(ICON)
})

it('an animated svg picture shows and rasterises still', async () => {
  const still = svgStill(MOVING)
  expect(still).not.toMatch(/<animate/)
  expect(still).toContain('animation:none')
  const { editor } = await blankDocument()
  rasterize.mockImplementationOnce(async (text, width, height) => {
    drawn.push({ text: svgStill(text), width, height })
    return PNG
  })
  await insertImageFromDataUrl(editor, svgDataUrl(MOVING))
  // the file is kept as it is; the page and the PNG show the still
  expect(svgTextOf(String(pictureAt(editor)!.attrs.imageSvg))).toBe(MOVING)
  const img = editor.view.dom.querySelector<HTMLImageElement>('img.doc-protected-img')!
  expect(svgTextOf(img.getAttribute('src')!)).toBe(still)
  expect(drawn[0]!.text).toBe(still)
})

it("a raster replacement drops the picture's SVG", () => {
  const attrs = { docxIndex: 3, imageWidthPx: 40, imageSvg: svgDataUrl(ICON) }
  const raster = replacedPictureAttrs(
    attrs,
    { base64: PNG, mime: 'image/png' },
    { width: 4, height: 2 },
  )
  expect(raster).toMatchObject({ imageSvg: null, imageReplace: { base64: PNG, mime: 'image/png' } })
  expect((raster.imageReplace as { svgBase64?: string }).svgBase64).toBeUndefined()
  const fresh = replacedPictureAttrs(
    { imageWidthPx: 40 },
    { base64: PNG, mime: 'image/png' },
    { width: 4, height: 2 },
  )
  expect((fresh.genImage as { svgBase64?: string }).svgBase64).toBeUndefined()
})

it('a copied svg picture pastes with its SVG', async () => {
  const { editor } = await blankDocument()
  await insertImageFromDataUrl(editor, svgDataUrl(ICON))
  const html = editor.view.dom.querySelector('[data-doc-protected]')!.outerHTML
  const other = editorOf({ type: 'doc', content: [{ type: 'docParagraph' }] })
  other.commands.insertContent(html)
  const { attrs } = pictureAt(other)!
  expect(svgTextOf(String(attrs.imageSvg))).toBe(ICON)
  expect(attrs.imageDataUrl).toBe(`data:image/png;base64,${PNG}`)
})

it('an SVG asset from the SVG library is inserted as an svg picture fitted to the column', async () => {
  // Insert › Picture › SVG library (docs/spec/docs-insert-ui.md, Picture; libraries.md, 5)
  const { editor } = await blankDocument()
  const wide = ICON.replace('width="40" height="20"', 'width="1240" height="620"')
  const file: OfficeFile = {
    id: 'rocket',
    name: 'Rocket.svg',
    bytes: new TextEncoder().encode(wide),
    mimeType: 'image/svg+xml',
    lastModified: 1,
  }
  const item = { library: 'svg-assets', file } as const
  expect(await insertLibraryItem(editor, item, () => true, { rasterize })).toBe(true)
  const { attrs } = pictureAt(editor)!
  expect(attrs).toMatchObject({ imageWidthPx: 620, imageHeightPx: 310 })
  expect(attrs.label).toContain('Rocket')
  expect(svgTextOf(String(attrs.imageSvg))).toBe(wide)
  // a stale insert does nothing, nor an item that is no picture
  expect(await insertLibraryItem(editor, item, () => false, { rasterize })).toBe(false)
  expect(
    await insertLibraryItem(editor, { library: 'sounds', sound: 'pop', name: 'Pop' }, () => true),
  ).toBe(false)
})

it('a library picture goes where the caret was when it arrived, never over text selected meanwhile', async () => {
  // docs-insert-ui.md, Picture: the user selects the text while the picture is prepared
  const { editor } = await blankDocument()
  editor.commands.setTextSelection(1)
  const file: OfficeFile = {
    id: 'icon',
    name: 'Icon.svg',
    bytes: new TextEncoder().encode(ICON),
    mimeType: 'image/svg+xml',
    lastModified: 1,
  }
  const slow = vi.fn(async (text: string, width: number, height: number) => {
    editor.commands.selectAll()
    return rasterize(text, width, height)
  })
  const item = { library: 'svg-assets', file } as const
  expect(await insertLibraryItem(editor, item, () => true, { rasterize: slow })).toBe(true)
  expect(slow).toHaveBeenCalled()
  expect(pictureAt(editor)).toBeTruthy()
  expect(editor.state.doc.textContent).toContain('Body')
})

const iconFile: OfficeFile = {
  id: 'icon',
  name: 'Icon.svg',
  bytes: new TextEncoder().encode(ICON),
  mimeType: 'image/svg+xml',
  lastModified: 1,
}
const pictures = (editor: Editor) => {
  let count = 0
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docProtected' && node.attrs.blockType === 'image') count++
  })
  return count
}

it('the place is taken when the item arrives, before its code loads: text selected during the load stays', async () => {
  // review r2 P1-1: the selection made while the module loaded must not be the place
  const { editor } = await blankDocument()
  editor.commands.setTextSelection(1)
  const arrived = editor.state
  editor.commands.selectAll()
  const item = { library: 'svg-assets', file: iconFile } as const
  expect(await insertLibraryItem(editor, item, () => true, { rasterize }, arrived)).toBe(true)
  expect(pictures(editor)).toBe(1)
  expect(editor.state.doc.textContent).toContain('Body')
  // at the arrival caret (the start of the text), never at the document's end
  expect(pictureAt(editor)!.pos).toBeLessThan(editor.state.doc.content.size - 'Body'.length)
})

it('an open header strip takes a library picture, an SVG as its PNG form', async () => {
  const host = document.createElement('div')
  document.body.append(host)
  const strip = mountHfEditor(host, {
    value: { text: 'Acme', paras: [{ runs: [{ text: 'Acme' }] }] },
    pageNo: '1',
    pageTotal: '1',
    spellcheck: false,
    onCommit: () => {},
    onExit: () => host.remove(),
  })
  const item = { library: 'svg-assets', file: iconFile } as const
  expect(await insertLibraryItem(strip.editor, item, () => true, { rasterize, strip: true })).toBe(
    true,
  )
  const run = strip.changed()!.paras![0]!.runs.at(-1)!
  // the icon is 40 x 20: under the strip's 48 pt cap it keeps its size
  expect(run.image?.newImage).toMatchObject({ mime: 'image/png', base64: PNG, heightPx: 20 })
  strip.exit()
})

it('nothing changes before the picture is ready: a failed rasterising leaves the document as it was', async () => {
  // review r3: no placeholder paragraph before the slow work, a picture selected
  const { editor } = await blankDocument()
  editor.commands.setTextSelection(1)
  const item = { library: 'svg-assets', file: iconFile } as const
  await insertLibraryItem(editor, item, () => true, { rasterize })
  selectPicture(editor)
  const before = editor.state.doc
  const failing = vi.fn(async () => {
    throw new Error('no canvas')
  })
  expect(await insertLibraryItem(editor, item, () => true, { rasterize: failing })).toBe(false)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('Read Mode started while the picture is prepared: nothing placed, the caller opens it apart', async () => {
  // review r3: the check is in the one step that places it
  const { editor } = await blankDocument()
  const before = editor.state.doc
  const reading = vi.fn(async (text: string, width: number, height: number) => {
    editor.setEditable(false)
    return rasterize(text, width, height)
  })
  const item = { library: 'svg-assets', file: iconFile } as const
  expect(await insertLibraryItem(editor, item, () => true, { rasterize: reading })).toBe(false)
  expect(editor.state.doc.eq(before)).toBe(true)
  editor.setEditable(true)
})

it('a document changed meanwhile gets the picture as a new last block, its last picture kept', async () => {
  // review r2 P1-2: a document ending in a picture, edited while the SVG rasterises
  const { editor } = await blankDocument()
  editor.commands.setTextSelection(1)
  const item = { library: 'svg-assets', file: iconFile } as const
  await insertLibraryItem(editor, item, () => true, { rasterize })
  // make the picture the last block
  const last = editor.state.doc.lastChild!
  if (last.type.name !== 'docProtected')
    editor.view.dispatch(
      editor.state.tr.delete(
        editor.state.doc.content.size - last.nodeSize,
        editor.state.doc.content.size,
      ),
    )
  expect(editor.state.doc.lastChild!.type.name).toBe('docProtected')
  editor.commands.setTextSelection(1)
  const typing = vi.fn(async (text: string, width: number, height: number) => {
    editor.commands.insertContentAt(1, 'X')
    return rasterize(text, width, height)
  })
  expect(await insertLibraryItem(editor, item, () => true, { rasterize: typing })).toBe(true)
  // the first picture is still there, the new one after it, the typing kept
  expect(pictures(editor)).toBe(2)
  expect(editor.state.doc.textContent).toContain('X')
})

it('a document that cannot take the item now refuses it, for the shell to open apart', async () => {
  // Read Mode (review r2 P2-8): never dropped, the shell opens it as a new file and says so
  const { editor } = await blankDocument()
  editor.setEditable(false)
  const item = { library: 'svg-assets', file: iconFile } as const
  const handle = { insertLibraryItem: () => insertInto(() => editor, item, editor.state) }
  expect(await deliverLibraryItem(handle, item, () => true)).toBe(false)
  expect(pictures(editor)).toBe(0)
  editor.setEditable(true)
})

it('a file taken by another window while the item was prepared gets nothing', async () => {
  // review r4 P1: the shell's file lock is checked right before the step, never inside it
  const { editor } = await blankDocument()
  const before = editor.state.doc
  const item = { library: 'svg-assets', file: iconFile } as const
  let writable = true
  const handle = {
    insertLibraryItem: () => prepareLibraryItem(editor, item, () => true, { rasterize }),
  }
  const taken = deliverLibraryItem(handle, item, () => writable)
  writable = false
  expect(await taken).toBe(false)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('a document still loading its later blocks refuses the item, never reports a lost insert', async () => {
  // review r4 P2: the streaming guard would filter the insert at its tail
  const { editor } = await blankDocument()
  const before = editor.state.doc
  const item = { library: 'svg-assets', file: iconFile } as const
  vi.mocked(phased.isPhasedContentPending).mockReturnValueOnce(true)
  expect(await insertLibraryItem(editor, item, () => true, { rasterize })).toBe(false)
  expect(editor.state.doc.eq(before)).toBe(true)
})

it('the menu offers Edit in the SVG Vector editor only on svg pictures with linked tabs and the SVG switch', async () => {
  const { editor } = await blankDocument()
  await insertImageFromDataUrl(editor, svgDataUrl(ICON))
  const props = (extra: Record<string, unknown> = {}) =>
    ({
      editor,
      menu: { x: 0, y: 0, imageSrc: 'x' },
      onClose() {},
      onFontDialog() {},
      onParagraphDialog() {},
      onLink() {},
      onNewComment() {},
      onViewImage() {},
      onSaveImageAs() {},
      onRemoveBackground() {},
      onEditPicture() {},
      onAiPreset() {},
      ...extra,
    }) as Parameters<typeof contextMenuItems>[0]
  const ids = (extra?: Record<string, unknown>) =>
    contextMenuItems(props(extra), 'en', true).map((item) => item.id)
  selectPicture(editor)
  const label = contextMenuItems(props({ onEditSvgInTab() {} }), 'en', true).find(
    (item) => item.id === 'editSvgInTab',
  )
  expect(label?.label).toBe('Edit in the SVG Vector editor')
  expect(ids()).not.toContain('editSvgInTab')
  // a raster picture: no entry
  const raster = editorOf({
    type: 'doc',
    content: [
      {
        type: 'docProtected',
        attrs: {
          blockType: 'image',
          imageDataUrl: `data:image/png;base64,${PNG}`,
          imageWidthPx: 4,
        },
      },
    ],
  })
  selectPicture(raster)
  expect(
    contextMenuItems({ ...props({ onEditSvgInTab() {} }), editor: raster }, 'en', true).map(
      (item) => item.id,
    ),
  ).not.toContain('editSvgInTab')
  // the entry needs linked tabs and the SVG switch
  expect(svgEditing(true)).toBe(false)
  linkHost.openLinked = () => {}
  expect(svgEditing(true)).toBe(true)
  expect(svgEditing(false)).toBe(false)
})

it("saving the linked svg replaces the picture's SVG and PNG as one undo step", async () => {
  const editor = editorOf({
    type: 'doc',
    content: [
      { type: 'docParagraph', content: [{ type: 'text', text: 'Before' }] },
      {
        type: 'docProtected',
        attrs: {
          blockType: 'image',
          docxIndex: 2,
          imageDataUrl: 'data:image/png;base64,AAAA',
          imageSvg: svgDataUrl(ICON),
          imageWidthPx: 200,
          imageHeightPx: 100,
        },
      },
    ],
  })
  const opened: { file: OfficeFile; link: EditorLink }[] = []
  const { pos, attrs } = pictureAt(editor)!
  await openLinkedSvgPicture({
    openLinked: (file, link) => void opened.push({ file, link }),
    editor,
    position: pos,
    svg: String(attrs.imageSvg),
    name: 'Picture',
    canEdit: () => true,
    rasterize,
  })
  const [{ file, link }] = opened as [(typeof opened)[0]]
  expect(file).toMatchObject({ name: 'Picture.svg', mimeType: 'image/svg+xml' })
  expect(new TextDecoder().decode(file.bytes)).toBe(ICON)
  const before = editor.getJSON()
  const square = ICON.replace(
    'width="40" height="20" viewBox="0 0 40 20"',
    'width="40" height="40"',
  ).replace('#1030e0', '#e01030')
  expect(await link.save({ ...file, bytes: new TextEncoder().encode(square) })).toBe('saved')
  const after = pictureAt(editor)!.attrs
  expect(svgTextOf(String(after.imageSvg))).toBe(square)
  expect(after).toMatchObject({
    imageDataUrl: `data:image/png;base64,${PNG}`,
    imageWidthPx: 200,
    imageHeightPx: 200,
    imageReplace: { base64: PNG, mime: 'image/png' },
  })
  expect((after.imageReplace as { svgBase64: string }).svgBase64).toBeTruthy()
  expect(drawn.at(-1)).toEqual({ text: square, width: 200, height: 200 })
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(before)
})

it('saving the linked svg works while the Docs tab is hidden and its frame has no selection', async () => {
  // Firefox gives a display:none frame no Selection while its editor keeps the focus
  const editor = editorOf({
    type: 'doc',
    content: [
      {
        type: 'docProtected',
        attrs: {
          blockType: 'image',
          docxIndex: 2,
          imageDataUrl: 'data:image/png;base64,AAAA',
          imageSvg: svgDataUrl(ICON),
          imageWidthPx: 200,
          imageHeightPx: 100,
        },
      },
      { type: 'docParagraph', content: [{ type: 'text', text: 'After' }] },
    ],
  })
  const opened: EditorLink[] = []
  const { pos, attrs } = pictureAt(editor)!
  await openLinkedSvgPicture({
    openLinked: (_file, link) => void opened.push(link),
    editor,
    position: pos,
    svg: String(attrs.imageSvg),
    name: 'Picture',
    canEdit: () => true,
    rasterize,
  })
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
  editor.view.focus()
  expect(editor.view.hasFocus()).toBe(true)
  const noSelection = vi.spyOn(document, 'getSelection').mockReturnValue(null)
  try {
    const red = ICON.replace('#1030e0', '#e01030')
    const saved = opened[0]!.save({
      id: 'f',
      name: 'Picture.svg',
      mimeType: 'image/svg+xml',
      lastModified: 0,
      bytes: new TextEncoder().encode(red),
    })
    expect(await saved).toBe('saved')
    expect(svgTextOf(String(pictureAt(editor)!.attrs.imageSvg))).toBe(red)
  } finally {
    noSelection.mockRestore()
  }
  expect(editor.commands.undo()).toBe(true)
  expect(svgTextOf(String(pictureAt(editor)!.attrs.imageSvg))).toBe(ICON)
})
