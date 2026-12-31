// SPDX-License-Identifier: Apache-2.0
// A picture cut or copied on its own (docs/spec/docs-native-clipboard.md, Pictures copied on
// their own).
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { strFromU8, unzipSync } from 'fflate'
import type { Editor } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { parseDocx } from '@gladoffice/docx-engine'
import { bindDocsHost } from '@gladoffice/docs-core/host'
import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
import { pasteReader } from '@gladoffice/docs-core/editor/paste-source'
import { setPicturePlace } from '@gladoffice/docs-core/editor/picture-place'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { table } from './helpers/cell-file'
import {
  act,
  nativeRoot,
  nativeRootEnvironment,
  preloadNativeRoot,
  NATIVE_ROOT_PRELOAD_MS,
} from './helpers/native-test-ui'

beforeAll(async () => {
  await preloadNativeRoot()
  await pasteReader.ready()
}, NATIVE_ROOT_PRELOAD_MS)
beforeEach(() => {
  nativeRootEnvironment()
  vi.stubGlobal('ClipboardEvent', class extends Event {})
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const para = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
const CROP = '<a:srcRect l="10000" t="20000" r="30000" b="40000"/>'
/** 96 by 48 px, cropped, turned and described, in front of the text at a place of its own */
const PICTURE =
  '<w:p><w:r><w:drawing><wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="5" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>' +
  '<wp:positionH relativeFrom="margin"><wp:posOffset>952500</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>190500</wp:posOffset></wp:positionV>' +
  '<wp:extent cx="914400" cy="457200"/><wp:wrapNone/><wp:docPr id="7" name="Picture 7" descr="A &quot;map&quot; &amp; key"/>' +
  '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
  `<pic:blipFill><a:blip r:embed="rId10"/>${CROP}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
  '<pic:spPr><a:xfrm rot="5400000"><a:off x="0" y="0"/><a:ext cx="914400" cy="457200"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r></w:p>'
const DECORATIVE = PICTURE.replace(
  / descr="[^"]*"\/>/,
  '><a:extLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:ext uri="{C183D7F6-B498-43B3-948B-1728B52AA6E4}"><adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext></a:extLst></wp:docPr>',
)

async function open(bodyXml: string) {
  const { controller } = await nativeRoot()
  const bytes = await buildDocx({ bodyXml, withImage: true })
  await controller.initializeDocument({
    file: { id: 'a.docx', name: 'a.docx' },
    docxBytes: bytes,
    parsed: await parseDocx(bytes),
  })
  flushSync()
  return controller
}
type Controller = Awaited<ReturnType<typeof open>>

function send(target: Editor, type: string, clipboardData: object) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: clipboardData })
  act(() => target.view.dom.dispatchEvent(event))
}
/** the HTML that goes to the clipboard with the bitmap of the picture */
async function take(editor: Editor, type: 'copy' | 'cut') {
  const write = vi.fn(async (_url: string, _html: string) => true)
  const unbind = bindDocsHost(editor, { copyImageToClipboard: write })
  let at = 0
  editor.state.doc.descendants(({ attrs }, pos) => void (attrs.imageDataUrl && (at = pos)))
  act(() =>
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, at))),
  )
  send(editor, type, {})
  await Promise.resolve()
  unbind()
  expect(write).toHaveBeenCalledOnce()
  return write.mock.calls[0]![1]
}
/** as the browser gives it back: the HTML and the bitmap */
const paste = (target: Editor, html: string) =>
  send(target, 'paste', {
    items: [
      { type: 'text/html', kind: 'string' },
      { type: 'image/png', kind: 'file', getAsFile: () => new Blob(['bitmap']) },
    ],
    types: ['text/html', 'Files'],
    getData: (kind: string) => (kind === 'text/html' ? html : ''),
  })
function caretIn(editor: Editor, text: string) {
  let at = 0
  editor.state.doc.descendants((n, pos) => void (n.text === text && (at = pos + 1)))
  act(() =>
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at))),
  )
}
async function saved(controller: Controller) {
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  await parseDocx(bytes)
  return strFromU8(unzipSync(bytes)['word/document.xml']!)
}
const count = (xml: string, piece: string) => xml.split(piece).length - 1

it.each([
  ['cut', 1],
  ['copy', 2],
] as const)('Docs %s of a picture on its own keeps all of it in its document', async (type, n) => {
  const controller = await open(para('Start') + DECORATIVE + para('End'))
  const html = await take(controller.editor, type)
  caretIn(controller.editor, 'End')
  paste(controller.editor, html)
  const xml = await saved(controller)
  for (const piece of [CROP, 'rot="5400000"', '<wp:posOffset>952500<', '<adec:decorative '])
    expect(count(xml, piece), piece).toBe(n)
})

it.each(['', 'Text'])(
  'Docs paste of a picture into another document at "%s" keeps its size, place, crop, turn and text',
  async (text) => {
    const html = await take((await open(para('Start') + PICTURE)).editor, 'copy')
    const other = await open(text ? para(text) : '<w:p/>')
    if (text) caretIn(other.editor, text)
    paste(other.editor, html)
    const xml = await saved(other)
    for (const piece of [
      ...['<wp:extent cx="914400" cy="457200"/>', CROP, 'rot="5400000"', '<wp:wrapNone/>'],
      'relativeFrom="margin"><wp:posOffset>952500<',
      'relativeFrom="paragraph"><wp:posOffset>190500<',
      'descr="A &quot;map&quot; &amp; key"',
    ])
      expect(count(xml, piece), piece).toBe(1)
  },
)

const place = (h: string, v: string) =>
  PICTURE.replace(
    /<wp:positionH.*<\/wp:positionV>/,
    `<wp:positionH relativeFrom="${h.replace('>', '">')}</wp:positionH><wp:positionV relativeFrom="${v.replace('>', '">')}</wp:positionV>`,
  )
it.each([
  ['column><wp:posOffset>952500<', 'paragraph><wp:posOffset>0<'],
  ['page><wp:align>right<', 'page><wp:align>bottom<'],
])('Docs paste of a picture at %s and %s puts it there', async (h, v) => {
  const [across, down] = [h, v].map((each) => `${each}/wp:${/align|posOffset/.exec(each)![0]}>`)
  const html = await take((await open(para('Start') + place(across!, down!))).editor, 'copy')
  const other = await open('<w:p/>')
  paste(other.editor, html)
  const xml = await saved(other)
  for (const each of [h, v]) expect(xml).toContain(`relativeFrom="${each.replace('>', '">')}`)
})

it('Docs paste takes no unknown alignment or wrapping from a page', async () => {
  const controller = await open(para('Start'))
  const meta = '{"imageWidthPx":9,"imageHeightPx":9,"imageAlign":"middle","imageWrap":"round"}'
  paste(
    controller.editor,
    `<div data-doc-protected="image" data-image-meta='${meta}'><img class="doc-protected-img" src="data:image/png;base64,iVBORw0KGgo="></div>`,
  )
  const xml = await saved(controller)
  expect(xml).toContain('<wp:inline')
  expect(xml).not.toContain('middle')
})

it('Docs paste of a decorative picture into another document keeps it decorative', async () => {
  const html = await take((await open(para('Start') + DECORATIVE)).editor, 'copy')
  const other = await open('<w:p/>')
  paste(other.editor, html)
  expect(await saved(other)).toMatch(/decorative [^>]*val="1"/)
})

it('Docs paste of a copied picture into a table cell puts it whole in the line, no wider than the cell', async () => {
  const controller = await open(PICTURE + table(para('Cell')) + para('End'))
  const html = await take(controller.editor, 'copy')
  caretIn(controller.editor, 'Cell')
  paste(controller.editor, html)
  const xml = await saved(controller)
  const cell = xml.slice(xml.indexOf('<w:tc>'), xml.indexOf('</w:tc>'))
  // 160 by 120 px without its crop, in a cell with room for 45
  expect(cell).toContain('<wp:extent cx="428625" cy="323850"/>')
  expect(cell).toContain('descr="A &quot;map&quot; &amp; key"')
  expect(count(xml, '<w:tbl>')).toBe(1)
})

it('Docs paste of a copied picture into a header puts it in the line', async () => {
  const html = await take((await open(PICTURE)).editor, 'copy')
  const header = mountHfEditor(document.body.appendChild(document.createElement('div')), {
    value: { paras: [{ runs: [{ text: 'Head' }] }] } as never,
    pageNo: '1',
    pageTotal: '1',
    spellcheck: false,
    onCommit: () => {},
    onExit: () => {},
  })
  paste(header.editor, html)
  const pictures: unknown[] = []
  header.editor.state.doc.descendants(({ type, attrs }) => {
    if (type.name === 'docInlineImage') pictures.push([attrs.widthPx, attrs.heightPx])
  })
  header.discard()
  expect(pictures).toEqual([[160, 120]])
})

it('Docs paste takes only numbers and known words from the values of a picture', async () => {
  const html = await take((await open(PICTURE)).editor, 'copy')
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const block = doc.querySelector<HTMLElement>('[data-image-meta]')!
  const bad = '"/><w:evil/>'
  block.dataset.imageMeta = JSON.stringify({
    ...JSON.parse(block.dataset.imageMeta!),
    ...{ imageCrop: { l: bad, t: 0, r: 0, b: 0 }, imageRotDeg: bad, imageOffsetXEmu: bad },
    ...{ imageRelH: bad, imageRelV: bad, imagePosH: bad, imagePosV: bad },
  })
  const other = await open('<w:p/>')
  paste(other.editor, doc.body.innerHTML)
  const xml = await saved(other)
  expect(xml).toContain('<wp:extent cx="914400" cy="457200"/>')
  expect(xml).not.toContain('evil')
  expect(xml).not.toContain('srcRect')
})

it('a new picture is saved at its place of the Position gallery', async () => {
  const html = await take((await open(PICTURE)).editor, 'copy')
  const other = await open('<w:p/>')
  paste(other.editor, html)
  act(() => {
    other.editor.commands.setNodeSelection(0)
    setPicturePlace(other.editor, 'right', 'bottom')
  })
  const xml = await saved(other)
  expect(xml).toContain('<wp:positionH relativeFrom="margin"><wp:align>right</wp:align>')
  expect(xml).toContain('<wp:positionV relativeFrom="margin"><wp:align>bottom</wp:align>')
})
