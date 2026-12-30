// SPDX-License-Identifier: Apache-2.0
// Text, pictures and tables pasted from Word (docs/spec/docs-native-clipboard.md, Word's
// pictures and Word's tables). The HTML and RTF have the form Word 16 copies, cut down.
import { strFromU8, unzipSync } from 'fflate'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setToastEmitter } from '@gladoffice/ui/toast-bus'
import { setDefaultPasteMode } from '@gladoffice/docs-core/editor/paste-options'
import { rejectAllRevisions } from '@gladoffice/docs-core/editor/revisions'
import { mountHfEditor } from '@gladoffice/docs-core/editor/hf-editor'
import { setPictureAttrs } from '@gladoffice/docs-core/editor/run-picture'
import { parseDocx, type HeaderFooter } from '@gladoffice/docx-engine'
import {
  buildDocx,
  TINY_PNG_BASE64 as PNG,
} from '../../../packages/docx-engine/tests/helpers/build-docx'
import { insertTextboxAt, focusTextboxEditorAt } from '../src/renderer/insert-actions'
import { box, NEIGHBOUR, p as para, table } from './helpers/cell-file'
import { after, editAndSave, run, saved } from './helpers/checked-save'
import { mockClipboard } from './helpers/clipboard'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

const hex = (base64: string) =>
  Array.from(atob(base64), (c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
const JPEG = '/9j/4AAQSkZJRgABAQEAYABgAAD/2Q=='

const FILE = 'file:///C:/Users/me/AppData/Local/Temp/msohtmlclip1/01/clip_image00'
const ALT = 'A &quot;map&quot; &amp; key'
const img = (n: number) =>
  `<!--[if gte vml 1]><v:shape id="P${n}" style='width:150pt'><v:imagedata src="${FILE}${n}.png" o:title=""/></v:shape><![endif]-->` +
  `<![if !vml]><img width=200 height=100 alt="${ALT}" src="${FILE}${n}.png" v:shapes="P${n}"><![endif]>`
const word = (body: string) =>
  '<html xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">' +
  '<head><meta name=Generator content="Microsoft Word 15"></head>' +
  `<body lang=EN-US><!--StartFragment-->${body}<!--EndFragment--></body></html>`
const p = (body: string) => `<p class=MsoNormal><span lang=EN-US>${body}<o:p></o:p></span></p>`

/** One picture as Word writes it: its own bytes, then a metafile for old readers. */
const pict = (kind: string, data: string, more = '') =>
  `{\\*\\shppict{\\pict{\\*\\picprop\\shplid1025{\\sp{\\sn fLine}{\\sv 0}}}\\picscalex100\\picscaley100${more}` +
  `\\picw529\\pich265\\picwgoal3000\\pichgoal1500\\${kind}\\bliptag-1836\r\n{\\*\\blipuid 92d4a3f0}${data.replace(/.{64}/g, '$&\r\n')}}}` +
  `{\\nonshppict{\\pict\\picw529\\pich265\\wmetafile8 0100090000}}`
const rtf = (body: string) =>
  `{\\rtf1\\ansi{\\*\\listtable{\\*\\listpicture{\\pict\\pngblip 00}}}{\\header \\pard ${pict('pngblip', '00')}\\par}\\pard L\\'e9 \\{${body}\\par}`
const TWO = rtf(`${pict('pngblip', hex(PNG))} and ${pict('jpegblip', hex(JPEG))}`)

let said: string[] = []
beforeEach(() => {
  said = []
})
afterEach(() => setToastEmitter(null))

async function open() {
  const docs = await nativeRetirementDocs()
  setToastEmitter((toast) => said.push(toast.text))
  const { editor } = docs.controller
  const paste = (html: string, rich = '', text = 'text') => {
    pasteInto(editor.view.dom, html, rich, text)
    flushSync()
  }
  const pictures = () => {
    const found: unknown[] = []
    editor.state.doc.descendants(({ type, attrs }) => {
      if (type.name === 'docInlineImage') found.push([attrs.dataUrl, attrs.widthPx, attrs.heightPx])
    })
    return found
  }
  return { ...docs, editor, paste, pictures }
}

const media = (bytes: Uint8Array) =>
  Object.keys(unzipSync(bytes)).filter((path) => path.startsWith('word/media/image-'))

const MIXED = word(p(`Before ${img(1)} middle`) + p(`${img(2)} after`))

it('a Markdown paste saves an embedded picture at its natural size', async () => {
  const { controller, paste } = await open()
  const src = `data:image/png;base64,${PNG}`
  paste('', '', `Map ![key](${src})`)
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  const [line] = (await parseDocx(bytes)).blocks
  expect(media(bytes)).toHaveLength(1)
  expect(line.runs![1].image).toMatchObject({ dataUrl: src, widthPx: 1, heightPx: 1 })
})

it('replacing a copied picture in a table with a text box changes only the copy', async () => {
  const { controller, editor, paste } = await open()
  const docxBytes = await buildDocx({ bodyXml: table(para(run('Map')), NEIGHBOUR) })
  await controller.initializeDocument({
    file: { id: 'map.docx', name: 'map.docx' },
    docxBytes,
    parsed: await parseDocx(docxBytes),
  })
  const at = after(editor, 'Map')
  editor.commands.setTextSelection(at)
  paste(word(p(img(1))), rtf(pict('pngblip', hex(PNG))))
  const { view } = editor
  const copy = view.serializeForClipboard(view.state.doc.slice(at, at + 1))
  paste(copy.dom.innerHTML, '', copy.text)
  const { tr, doc } = view.state
  const imageDataUrl = `data:image/jpeg;base64,${JPEG}`
  const imageReplace = { mime: 'image/jpeg', base64: JPEG }
  view.dispatch(setPictureAttrs(tr, at + 1, doc.nodeAt(at + 1)!, { imageDataUrl, imageReplace }))
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  const cell = (await parseDocx(bytes)).blocks[0].table!.rows[0][0]
  expect(media(bytes)).toHaveLength(2)
  expect(cell.richParas![0].runs.flatMap((r) => r.image?.dataUrl ?? [])).toEqual([
    `data:image/png;base64,${PNG}`,
    imageDataUrl,
  ])
})

it.each(['', 'Typed '])('text and pictures from Word paste on a line with "%s"', async (typed) => {
  const { editor, paste, pictures } = await open()
  if (typed) editor.commands.insertContent(typed)
  paste(MIXED, TWO)
  expect(pictures()).toEqual([
    [`data:image/png;base64,${PNG}`, 200, 100],
    [`data:image/jpeg;base64,${JPEG}`, 200, 100],
  ])
  expect(editor.state.doc.textContent).toMatch(/Before .*middle.*after/)
  expect(said).toEqual([])
})

it('Paste Options keeps the pictures of a Word paste for the next choice', async () => {
  const { editor, paste, pictures, target } = await open()
  // the choice builds paste events of its own, which jsdom lacks; it has no layout either
  mockClipboard(() => Promise.reject(new Error('the clipboard is not read again')))
  Object.defineProperty(DataTransfer.prototype, 'items', { get: () => [] })
  vi.spyOn(editor.view, 'coordsAtPos').mockReturnValue({ left: 1, right: 2, top: 1, bottom: 2 })
  paste(MIXED, TWO)
  const pasted = pictures()
  const choose = async (label: string) => {
    target.querySelector<HTMLButtonElement>('.paste-chip-btn')!.click()
    flushSync()
    const items = [...target.querySelectorAll<HTMLButtonElement>('.paste-chip-item')]
    items.find((item) => item.textContent!.includes(label))!.click()
    await tick()
    flushSync()
  }
  await choose('Text Only')
  expect(pictures()).toEqual([])
  await choose('Source')
  expect(pictures()).toEqual(pasted)
  expect(pasted).toHaveLength(2)
})

it('an inline picture copied between Docs files keeps its alternative text', async () => {
  const source = await open()
  source.paste(MIXED, TWO)
  const { view } = source.editor
  const copy = view.serializeForClipboard(view.state.doc.child(0).slice(0))
  const { controller, paste } = await open()
  paste(copy.dom.innerHTML, '', copy.text)
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  expect(strFromU8(unzipSync(bytes)['word/document.xml']!)).toContain(`descr="${ALT}"`)
})

it('pictures pasted from Word keep their alternative text in paragraphs and cells', async () => {
  const { controller, paste } = await open()
  paste(word(p('Map ' + img(1)) + `<table><tr><td>${p(img(2))}</td></tr></table>`), TWO)
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  expect(strFromU8(unzipSync(bytes)['word/document.xml']!).split(`descr="${ALT}"`)).toHaveLength(3)
})

it('a picture in a table copied from Word stays in its cell', async () => {
  const { editor, paste, pictures } = await open()
  paste(
    word(`<table class=MsoTableGrid><tr><td>${p('one')}</td><td>${p(img(1))}</td></tr></table>`),
    rtf(pict('pngblip', hex(PNG))),
  )
  expect(pictures()).toHaveLength(1)
  let inCell = false
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docTableCell')
      node.descendants((n) => void (inCell ||= n.type.name === 'docInlineImage'))
  })
  expect(inCell).toBe(true)
})

it('a picture cropped in Word pastes whole, not squeezed into the cropped size', async () => {
  const { paste, pictures } = await open()
  // half of its 3000 twips is cut away and the rest drawn at 200 %: the 200 px shown
  const cropped = pict('pngblip', hex(PNG), '\\picscalex200\\piccropl500\\piccropr1000')
  paste(word(p(`x ${img(1)}`)), rtf(cropped))
  expect(pictures()).toEqual([[`data:image/png;base64,${PNG}`, 400, 100]])
})

it.each([
  ['no RTF', '', 0],
  ['another number of pictures in the RTF', rtf(pict('pngblip', hex(PNG))), 0],
  ['a metafile', rtf(`{\\pict\\wmetafile8 0100}${pict('jpegblip', hex(JPEG))}`), 1],
  ['broken bytes', rtf(`${pict('pngblip', 'zz')}${pict('jpegblip', hex(JPEG))}`), 1],
])('pictures the clipboard does not hold are named: %s', async (_name, rich, kept) => {
  const { editor, paste, pictures } = await open()
  paste(MIXED, rich)
  expect(editor.state.doc.textContent).toMatch(/Before .*middle.*after/)
  expect(pictures()).toHaveLength(kept)
  expect(said).toEqual([expect.stringMatching(/^Some images are missing/)])
})

it('a footnote’s picture never takes the place of one in the text', async () => {
  const { paste, pictures } = await open()
  const small = img(2).replace('width=200 height=100', 'width=20 height=20')
  const note = pict('jpegblip', hex(JPEG))
    .replace('goal3000', 'goal300')
    .replace('goal1500', 'goal300')
  paste(
    word(p(`Text ${img(1)}`) + `<div style='mso-element:footnote-list'>${p(small)}</div>`),
    rtf(`Text{\\footnote ${note}} ${pict('pngblip', hex(PNG))}`),
  )
  expect(pictures()).toEqual([[`data:image/png;base64,${PNG}`, 200, 100]])
  expect(said).toEqual([expect.stringMatching(/^Some images are missing/)])
})

it('a picture whose size in the RTF is another one is left out and named', async () => {
  const { paste, pictures } = await open()
  const other = pict('pngblip', hex(PNG)).replace('goal3000', 'goal600')
  paste(MIXED, rtf(`${other}${pict('jpegblip', hex(JPEG))}`))
  expect(pictures()).toEqual([[`data:image/jpeg;base64,${JPEG}`, 200, 100]])
  expect(said).toEqual([expect.stringMatching(/^Some images are missing/)])
})

it('a floating picture has the size of its shape', async () => {
  const { paste, pictures } = await open()
  const shape = `{\\shp{\\*\\shpinst\\shpleft100\\shptop0\\shpright3100\\shpbottom1500{\\sp{\\sn pib}{\\sv {\\pict\\picwgoal6000\\pichgoal3000\\pngblip ${hex(PNG)}}}}}{\\shprslt${pict('pngblip', '00')}}}`
  paste(word(p(`x ${img(1)}`)), rtf(shape))
  expect(pictures()).toEqual([[`data:image/png;base64,${PNG}`, 200, 100]])
})

it('missing pictures and linked ones are both named', async () => {
  const { paste } = await open()
  paste(word(p(`a ${img(1)} <img src="https://example.com/a.png" alt="Web">`)))
  expect(said).toEqual([
    expect.stringMatching(/^Some images are missing.* were pasted as links\.$/),
  ])
})

const header = (value: HeaderFooter = { text: 'H' }) =>
  mountHfEditor(document.body.appendChild(document.createElement('div')), {
    value,
    pageNo: '1',
    pageTotal: '1',
    spellcheck: false,
    onCommit() {},
    onExit() {},
  })

it('a header names the pictures a Word paste leaves out', async () => {
  await open()
  const strip = header()
  strip.editor.view.pasteHTML(word(p(`Before ${img(1)}`)), new Event('paste') as ClipboardEvent)
  expect(strip.editor.getText()).toContain('Before')
  await vi.waitUntil(() => said.length, 15000)
  expect(said).toEqual([expect.stringMatching(/^Some images are missing/)])
  strip.discard()
})

function pasteInto(el: Element, html = MIXED, rich = TWO, text = '') {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  const data: Record<string, string> = { 'text/html': html, 'text/rtf': rich, 'text/plain': text }
  Object.defineProperty(event, 'clipboardData', {
    value: { getData: (type: string) => data[type] ?? '', types: [], files: [], items: [] },
  })
  el.dispatchEvent(event)
}

it('a text box saves the pictures of a Word paste and reopens them in place', async () => {
  const { editor, controller } = await open()
  focusTextboxEditorAt(editor, insertTextboxAt(editor)!)
  pasteInto(editor.view.dom.querySelector('.doc-textbox-editor')!)
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  const doc = await parseDocx(bytes)
  const [box] = doc.blocks.flatMap((b) => b.textboxes ?? [])
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!)
  const links = xml.match(/<a:blip r:embed="rId\d+"/g)!
  expect(links).toEqual([links[0], links[1], links[0], links[1]])
  expect(box.paras[0].runs[1].image!.xml).toContain(`descr="${ALT}"`)
  expect(box.paras.flatMap((p) => p.runs.map((r) => r.image?.dataUrl ?? r.text))).toEqual([
    'Before ',
    `data:image/png;base64,${PNG}`,
    ' middle',
    `data:image/jpeg;base64,${JPEG}`,
    ' after',
  ])
  expect(said).toEqual([])
})

it('a picture pasted from Word into a header can be resized immediately', async () => {
  await open()
  const { editor, discard } = header()
  pasteInto(editor.view.dom)
  editor.commands.setNodeSelection(after(editor, 'Before '))
  const frame = editor.view.dom.parentElement!
  const handle = await vi.waitUntil(() => frame.querySelector('[data-resize-handle="e"]'))
  handle.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: 50 }))
  expect(editor.state.selection.$from.nodeAfter!.attrs.widthPx).toBe(250)
  discard()
})

function floatPicture(strip: ReturnType<typeof header>, wrap: string) {
  const { editor } = strip
  const pos = editor.state.selection.from
  pasteInto(editor.view.dom, word(p(img(1))), rtf(pict('pngblip', hex(PNG))))
  const { tr, doc } = editor.state
  editor.view.dispatch(setPictureAttrs(tr, pos, doc.nodeAt(pos)!, { imageWrap: wrap }))
  const value = strip.changed()!
  strip.discard()
  return value
}

it('a picture pasted into a header stays when set in front of text', async () => {
  await open()
  const value = floatPicture(header({ text: '' }), 'front')
  const next = header(value)
  next.editor.commands.insertContentAt(1, 'Title ')
  const options = {
    header: value,
    headerFirst: value,
    footerEven: next.changed()!,
    titlePg: true,
    evenAndOddHeaders: true,
  }
  next.discard()
  const { bytes } = saved(await editAndSave('<w:p/>', () => options))
  const doc = await parseDocx(bytes)
  expect(media(bytes)).toHaveLength(1)
  const src = `data:image/png;base64,${PNG}`
  expect(doc.headerParas![0].anchors![0].image!.dataUrl).toBe(src)
  expect(doc.headerFirst!.paras[0].anchors![0].image!.dataUrl).toBe(src)
  expect(doc.footerEven!.images![0].dataUrl).toBe(src)
})

it('a footer text box keeps a pasted picture with square wrapping', async () => {
  await open()
  const file = { bodyXml: '<w:p/>', footerXml: para(box('Box')) }
  const { bytes } = saved(
    await editAndSave(file, (_, doc) => {
      const strip = header({ text: 'Box', paras: doc.footerParas! })
      strip.editor.commands.setTextSelection(after(strip.editor, 'Box'))
      return { footer: floatPicture(strip, 'square-left') }
    }),
  )
  const doc = await parseDocx(bytes)
  expect(media(bytes)).toHaveLength(1)
  expect(doc.footerImages![0].dataUrl).toBe(`data:image/png;base64,${PNG}`)
  expect(strFromU8(unzipSync(bytes)['word/footer1.xml']!)).toMatch(
    /<w:txbxContent>.*<wp:wrapSquare.*<a:blip r:embed="rId/,
  )
})

it('a header takes the pictures of a Word paste from its RTF', async () => {
  await open()
  const strip = header()
  pasteInto(strip.editor.view.dom)
  const pasted = strip.changed()!
  strip.discard()
  const next = header(pasted)
  next.editor.commands.insertContentAt(1, 'Title ')
  const images = next.changed()!.paras!.flatMap(({ runs }) => runs.flatMap((r) => r.image ?? []))
  expect(images[0].xml).toContain(`descr="${ALT}"`)
  expect(images).toMatchObject([
    { newImage: { base64: PNG, mime: 'image/png', widthPx: 200, heightPx: 100 } },
    { newImage: { base64: JPEG, mime: 'image/jpeg', widthPx: 200, heightPx: 100 } },
  ])
  expect(said).toEqual([])
  next.discard()
})

it('a tracked paste of a paragraph and a heading stays in the cell', async () => {
  const { editor, paste } = await open()
  editor.commands.setContent(
    '<table><tr><td>AB</td><td>CD</td></tr></table><p>First</p><h1>Title</h1>',
  )
  editor.storage.trackChanges.enabled = true
  const { doc } = editor.state
  const copy = doc.slice(after(editor, 'First', 0), after(editor, 'Title'))
  const html = editor.view.serializeForClipboard(copy).dom.innerHTML
  editor.commands.setTextSelection(after(editor, 'CD'))
  paste(html)
  editor.commands.setTextSelection(after(editor, 'AB', 1))
  paste('<p>Web</p><h2>Heading</h2>')
  const table = editor.state.doc.firstChild!
  expect(table.childCount).toBe(1)
  expect(table.firstChild!.children.map((c) => c.textContent)).toEqual([
    'AWebHeadingB',
    'CDFirstTitle',
  ])
  rejectAllRevisions(editor)
  expect(editor.state.doc.eq(doc)).toBe(true)
})

it('a heading dropped below a table stays one while the caret is in a cell', async () => {
  const { editor, paste } = await open()
  editor.commands.setContent('<table><tr><td>AB</td></tr></table><h1>Title</h1>')
  editor.commands.setTextSelection(after(editor, 'AB'))
  paste('<p>Web</p>')
  const dropped = editor.state.doc.slice(editor.state.doc.firstChild!.nodeSize)
  const slice = editor.view.someProp('transformPasted', (f) => f(dropped, editor.view, false))
  expect(slice!.content.firstChild!.type.name).toBe('docHeading')
})

// Word writes a control around the paragraphs of a cell, or inside one
it('a table copied from Word keeps the content controls in its cells', async () => {
  const { controller, editor, paste } = await open()
  // a crafted `pr`, named like the mark's own attribute, brings nothing along
  const control = (more: string, body: string) =>
    `<w:Sdt ID="77" pr="<w:sdtPr><w:evil/></w:sdtPr>" ${more}>${body}</w:Sdt>`
  paste(
    word(
      `<table class=MsoTableGrid><tr><td>${control('Title="Your &amp; name" SdtTag="who" Text="t"', p('Ann'))}</td>` +
        `<td>${p(`Due ${control('ShowingPlcHdr="t" Title="Date"', 'pick one')}`)}</td></tr></table>`,
    ),
  )
  expect(editor.state.doc.textContent).toMatch(/Ann.*Due.*pick one/)
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!)
  const table = xml.slice(xml.indexOf('<w:tbl>'), xml.indexOf('</w:tbl>'))
  expect(table).toMatch(
    /<w:sdt><w:sdtPr><w:alias w:val="Your &amp; name"\/><w:tag w:val="who"\/><w:text\/><\/w:sdtPr><w:sdtContent>(?:(?!<\/w:sdt>).)*Ann/,
  )
  expect(table).toMatch(
    /<w:sdtPr><w:alias w:val="Date"\/><w:showingPlcHdr\/><\/w:sdtPr><w:sdtContent>(?:(?!<\/w:sdt>).)*pick one/,
  )
  expect(table).not.toMatch(/evil|w:val="77"/)
})

const control = (more: string, body: string) => `<w:Sdt ${more}>${body}</w:Sdt>`
const plcHdr = 'ShowingPlcHdr="t" Title="Date"'
const sdt = (pr: string, content: string) =>
  `<w:sdt><w:sdtPr>${pr}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`
const DATE = sdt('<w:alias w:val="Date"/><w:showingPlcHdr/>', run('Click or tap here.'))
it.each([
  // Word breaks the lines of its HTML at 80 characters
  [
    'a placeholder on two lines',
    p(`Due ${control(plcHdr, 'Click or\r\ntap here.')}`),
    run('Due ') + DATE,
  ],
  [
    'a placeholder round its paragraph',
    control(plcHdr, `\r\n${p('Click or tap here.')}\r\n`),
    DATE,
  ],
  [
    'a control inside another',
    p(control('Title="A"', `x ${control('Title="B"', 'y')} z`)),
    sdt('<w:alias w:val="A"/>', run('x ') + sdt('<w:alias w:val="B"/>', run('y')) + run(' z')),
  ],
  [
    'a table of contents',
    control('SdtDocPart="t" DocPartType="Table of Contents" ID="9"', p('Contents') + p('Intro')),
    `${run('Contents')}</w:p><w:p>${run('Intro')}`,
  ],
])('Word’s content controls: %s', async (_, html, saved) => {
  const { controller, paste } = await open()
  paste(word(html))
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!)
  expect(xml.replace(/<w:([rp])Pr>.*?<\/w:\1Pr>/g, '').replace(/<w:p [^>]*>/g, '<w:p>')).toContain(
    `<w:p>${saved}</w:p>`,
  )
})

it('Keep Text Only names no missing pictures', async () => {
  const { paste, pictures } = await open()
  setDefaultPasteMode('text')
  paste(MIXED, '', 'Before middle after')
  expect(pictures()).toEqual([])
  expect(said).toEqual([])
})

it('text between Word pictures survives beside a picture from another site', async () => {
  const { editor, paste } = await open()
  const web = '<img src="https://example.com/a.png" alt="Web">'
  paste(word(p(`One ${web} ${img(1)}`) + p('Two') + p(img(2))), TWO)
  expect(editor.state.doc.textContent).toMatch(/One Web.*Two/)
})

it('a table copied from Word keeps the borders of its cells', async () => {
  const { editor, paste } = await open()
  const td = (style: string, text: string) => `<td valign=top style='${style}'>${p(text)}</td>`
  paste(
    word(
      "<table class=MsoTableGrid border=1 style='border-collapse:collapse;border:none'><tr>" +
        td(
          'width:100pt;border:solid windowtext 1.0pt;mso-border-alt:solid windowtext .5pt;padding:0cm',
          'a',
        ) +
        td('border:double #C00000 2.25pt;border-left:none;border-bottom:dashed white 1.5pt', 'b') +
        '<td style="border-top:1px solid #000">c</td></tr></table>',
    ),
  )
  const borders: unknown[] = []
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'docTableCell') borders.push(node.attrs.borders)
  })
  const thin = { style: 'single', szEighths: 4 }
  const red = { style: 'double', szEighths: 6, color: 'c00000' }
  expect(borders).toEqual([
    { top: thin, right: thin, bottom: thin, left: thin },
    {
      top: red,
      right: red,
      bottom: { style: 'dashed', szEighths: 12, color: 'ffffff' },
      left: { style: 'none' },
    },
    // 1 px is how this editor draws, and copies, ½ pt
    { top: { style: 'single', szEighths: 4, color: '000000' } },
  ])
})

it.each([
  ['a table with no lines', '<table border=0>', false],
  ['a table that asks for lines', '<table border=1>', true],
  ['a table whose style takes its lines away', '<table border=1 style="border:none">', false],
  [
    'a table with lines copied in another window',
    '<table class=doc-table style="--doc-b-t:none;--doc-b-h:1px solid #000">',
    true,
  ],
])('%s is saved as the page shows it', async (_, tag, lines) => {
  const { controller, editor, paste } = await open()
  paste(`${tag}<tr><td>a</td><td>b</td></tr></table>`)
  expect(editor.state.doc.firstChild!.attrs.borders !== null).toBe(lines)
  const { bytes } = await controller.serializeDocument({ embedFonts: false })
  const xml = strFromU8(unzipSync(bytes)['word/document.xml']!)
  expect(xml).toContain('<w:tbl>')
  expect(xml.includes('<w:tblBorders>')).toBe(lines)
})

it('lists copied from Word paste as lists, with their levels and numbers', async () => {
  const { editor, paste } = await open()
  const item = (list: string, marker: string, text: string) =>
    `<p class=MsoListParagraph style='text-indent:-18.0pt;mso-list:${list}'><![if !supportLists]><span lang=EN-US style='font-family:Symbol'>` +
    `<span style='mso-list:Ignore'>${marker}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp; </span></span></span><![endif]><b>${text}</b> x<o:p></o:p></p>`
  const [first, second, dots] = ['l0 level1 lfo1', 'l0 level2 lfo1', 'l1 level1 lfo2']
  paste(
    word(
      item(first, '1.', 'one') +
        item(second, 'a.', 'inner') +
        item(first, '2.', 'two') +
        p('Between') +
        item(dots, '·', 'dot') +
        item('l1 level2 lfo2', 'o', 'hollow') +
        item('l2 level1 lfo3', '1)', 'new one') +
        item('l2 level1 lfo3', '2)', 'new two'),
    ),
  )
  const lines: unknown[] = []
  editor.state.doc.forEach(({ type, attrs, textContent }) => {
    if (textContent)
      lines.push(type.name === 'docListItem' ? [attrs.kind, attrs.ilvl, textContent] : textContent)
  })
  expect(lines).toEqual([
    ['ordered', 0, 'one x'],
    ['ordered', 1, 'inner x'],
    ['ordered', 0, 'two x'],
    'Between',
    ['bullet', 0, 'dot x'],
    ['bullet', 1, 'hollow x'],
    ['ordered', 0, 'new one x'],
    ['ordered', 0, 'new two x'],
  ])
  const shown = [...editor.view.dom.querySelectorAll<HTMLElement>('.doc-li-ordered')]
  expect(shown.map((el) => el.dataset.marker)).toEqual(['1.', '1.', '2.', '1.', '2.'])
})
