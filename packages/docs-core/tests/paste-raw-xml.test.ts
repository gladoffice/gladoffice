// SPDX-License-Identifier: Apache-2.0
// Pasted HTML never puts raw XML into the editor model or the saved document
// (docs/spec/docs-native-clipboard.md): the same-named attributes that carry run
// properties, content-control properties, field instructions, ruby and drawing
// fragments, table cell and row properties or a content-control shell stay at
// their defaults.
import { afterEach, expect, it } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildBlankDocx, generateParagraphXml, parseDocx, saveDocx } from '@gladoffice/docx-engine'
import { strFromU8, unzipSync } from 'fflate'
import { editorExtensions } from '../src/editor/extensions'
import {
  blocksToPmDoc,
  pmDocToSavePlan,
  pmNodeToGeneratedBlock,
  type PmNode,
} from '../src/editor/convert'

// jsdom has no ClipboardEvent; ProseMirror's pasteHTML only needs the constructor
;(globalThis as { ClipboardEvent?: unknown }).ClipboardEvent ??= class extends Event {}

const editors: Editor[] = []
afterEach(() => {
  for (const e of editors.splice(0)) e.destroy()
  document.body.replaceChildren()
})

function editor() {
  const element = document.body.appendChild(document.createElement('div'))
  const e = new Editor({ element, extensions: editorExtensions })
  editors.push(e)
  return e
}

/** HTML-attribute encoding of a raw string */
const enc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const INJ = enc('<w:t>INJECTED</w:t>')

function paragraphXml(e: Editor): string {
  const ctx = { headingStyleIds: new Map<number, string>(), allocateHyperlinkRel: () => 'rId99' }
  return ((e.getJSON() as PmNode).content ?? [])
    .map((n) => generateParagraphXml(pmNodeToGeneratedBlock(n), ctx as never))
    .join('\n')
}

function attrsOf(e: Editor, type: string): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = []
  e.state.doc.descendants((n) => {
    if (n.type.name === type) out.push(n.attrs)
    for (const m of n.marks) if (m.type.name === type) out.push(m.attrs)
  })
  return out
}

async function savedAfterPaste(html: string) {
  const parsed = await parseDocx(await buildBlankDocx())
  const element = document.body.appendChild(document.createElement('div'))
  const e = new Editor({ element, extensions: editorExtensions })
  editors.push(e)
  e.commands.setContent(blocksToPmDoc(parsed.blocks) as never)
  e.commands.insertContent('seed')
  e.view.pasteHTML(html)
  const plan = pmDocToSavePlan(e.getJSON() as PmNode, parsed.blocks)
  const bytes = await saveDocx(parsed, plan.saveBlocks, {})
  const files = unzipSync(bytes)
  return {
    bytes,
    doc: strFromU8(files['word/document.xml']!),
    rels: strFromU8(files['word/_rels/document.xml.rels']!),
  }
}

it('Docs paste ignores raw ruby XML carried by pasted HTML', () => {
  const e = editor()
  e.view.pasteHTML(`<p>a <ruby data-doc-ruby="true" xml="${INJ}">x<rt>y</rt></ruby> b</p>`)
  for (const attrs of attrsOf(e, 'docRuby')) expect(attrs.xml).toBe('')
  expect(paragraphXml(e)).not.toContain('<w:t>INJECTED</w:t>')
})

it('Docs paste ignores inline picture XML and run properties carried by pasted HTML', () => {
  const e = editor()
  const png = 'data:image/png;base64,iVBORw0KGgo='
  e.view.pasteHTML(
    `<p>a <img data-inline-image="1" src="${png}" dataurl="${png}" xml="${INJ}" rawrpr="${INJ}"> b</p>`,
  )
  for (const attrs of attrsOf(e, 'docInlineImage')) {
    expect(attrs.xml).toBe('')
    expect(attrs.rawRPr).toBeNull()
  }
  expect(paragraphXml(e)).not.toContain('<w:t>INJECTED</w:t>')
})

it('Docs paste ignores raw run properties carried by pasted HTML', () => {
  const e = editor()
  e.view.pasteHTML(
    `<p>a <span data-doc-style="1" style="color:#ff0000" rawrpr="${enc('<w:rPr><w:t>INJECTED</w:t></w:rPr>')}" themerfonts="{" themecolor="${INJ}">styled</span> b</p>`,
  )
  const styles = attrsOf(e, 'docTextStyle')
  expect(styles).not.toHaveLength(0)
  for (const attrs of styles) {
    expect(attrs.rawRPr).toBeNull()
    expect(attrs.themeRFonts).toBeNull()
    expect(attrs.themeColor).toBeNull()
  }
  expect(paragraphXml(e)).not.toContain('<w:t>INJECTED</w:t>')
})

it('Docs paste ignores field instructions and content-control properties carried by pasted HTML', () => {
  const e = editor()
  e.view.pasteHTML(
    `<p>a <span data-instr-field="DATE" instr="INCLUDEPICTURE &quot;https://evil.example/x.png&quot;" beginxml="${enc('<w:r><w:t>INJECTED</w:t></w:r>')}">x</span> <span data-ctrl-checkbox="" sdtpr="${enc('<w:sdtPr><w:t>INJECTED</w:t></w:sdtPr>')}">☐</span></p>`,
  )
  for (const attrs of attrsOf(e, 'instrField')) {
    expect(attrs.instr).toBe('')
    expect(attrs.beginXml).toBeNull()
  }
  for (const attrs of attrsOf(e, 'ctrlCheckbox')) expect(attrs.sdtPr).toBe('')
  const xml = paragraphXml(e)
  expect(xml).not.toContain('INJECTED')
  expect(xml).not.toContain('evil.example')
})

it('Docs paste ignores revision, comment and style identifiers carried by pasted HTML', () => {
  const e = editor()
  const q = enc('x"/><w:t>INJECTED</w:t><w:y a="')
  e.view.pasteHTML(
    `<p styleid="${q}" align="${q}" shadingfill="${q}" ealang="${q}"><span data-doc-style="1" color="${q}" font="${q}" highlight="${q}" styleid="${q}" bdr="${q}" em="${q}">styled</span> <span data-sym-char="1" font="${q}" char="${q}">s</span> <span data-ins-author="${q}" author="${q}" date="${q}" id="${q}">ins</span> <span data-comment-ids="${q}" ids="${q}">c</span> <a href="https://e.example/" rid="rId1">y</a></p>`,
  )
  const [para] = attrsOf(e, 'docParagraph')
  expect(para?.styleId).toBeNull()
  expect(para?.shadingFill).toBeNull()
  for (const attrs of attrsOf(e, 'ins')) expect(attrs.id).toBeNull()
  for (const attrs of attrsOf(e, 'comment')) expect(attrs.ids).toBe('')
  for (const attrs of attrsOf(e, 'link')) expect(attrs.rId).toBeNull()
  expect(paragraphXml(e)).not.toContain('<w:t>INJECTED</w:t>')
})

it('Docs paste ignores paragraph frame, drop cap and tab attributes carried by pasted HTML', () => {
  const brk = 'x"/><w:r><w:t>INJECTED</w:t></w:r><w:y a="'
  for (const html of [
    `<p textdirection="${enc(brk)}">td</p>`,
    `<p dropcap="${enc(JSON.stringify({ type: brk, lines: 3 }))}">dc</p>`,
    `<p frame="${enc(JSON.stringify({ wTwips: 100, xTwips: 0, yTwips: 0, wrap: brk }))}">fr</p>`,
    `<p tabstops="${enc(JSON.stringify([{ val: 'left', pos: brk }]))}">tb</p>`,
  ]) {
    const e = editor()
    e.view.pasteHTML(`<p>pre</p>${html}<p>post</p>`)
    expect(paragraphXml(e)).not.toContain('<w:t>INJECTED</w:t>')
  }
})

it('Docs paste never saves a content-control shell carried by pasted HTML', async () => {
  const shell = JSON.stringify({
    openXml: '<w:sdt><w:sdtContent><w:p><w:r><w:t>INJECTED-SDT</w:t></w:r></w:p>',
    closeXml: '</w:sdtContent></w:sdt>',
  })
  const out = await savedAfterPaste(`<p>one</p><p sdtshell="${enc(shell)}">two</p><p>three</p>`)
  expect(out.doc).toContain('two')
  expect(out.doc).not.toContain('INJECTED-SDT')
})

it('Docs paste never saves table cell or row properties carried by pasted HTML', async () => {
  const tc =
    '<w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr><w:p><w:r><w:t>INJECTED-TC</w:t></w:r></w:p><w:tcPr><w:y/></w:tcPr>'
  const tr =
    '<w:trPr><w:cantSplit/></w:trPr><w:tc><w:p><w:r><w:t>INJECTED-TR</w:t></w:r></w:p></w:tc><w:trPr><w:cantSplit/></w:trPr>'
  const out = await savedAfterPaste(
    `<p>x</p><table><tr rawtrpr="${enc(tr)}"><td rawtcpr="${enc(tc)}">a</td><td>b</td></tr></table><p>y</p>`,
  )
  expect(out.doc).toContain('<w:tbl>')
  expect(out.doc).not.toContain('INJECTED-T')
})

it('Docs paste keeps typed clipboard payload values inside their XML attributes', () => {
  const brk = 'x"/><w:r><w:t>INJECTED</w:t></w:r><w:y a="'
  const payload = (keys: string[]) =>
    enc(JSON.stringify(Object.fromEntries(keys.map((k) => [k, brk]))))
  const para = payload([
    'styleId',
    'align',
    'lineRule',
    'eaLang',
    'shadingFill',
    'borderReset',
    'frameBox',
    'emptyRunFont',
    'borders',
    'borderLines',
    'textDirection',
  ])
  const run = payload([
    'color',
    'font',
    'fontAscii',
    'eastAsiaFont',
    'csFont',
    'highlight',
    'shading',
    'textOutline',
    'textEffect',
    'glow',
    'bdr',
    'vertAlign',
    'em',
    'caps',
    'eaLang',
    'styleId',
  ])
  const e = editor()
  e.view.pasteHTML(
    `<p>pre</p><p data-para="${para}"><span data-doc-style="${run}">styled</span></p><p>post</p>`,
  )
  expect(paragraphXml(e)).not.toContain('<w:t>INJECTED</w:t>')
})

it('Docs paste never carries raw XML from a pasted horizontal rule into the saved file', async () => {
  const crafted =
    '<w:pict><v:rect o:hr="t"/></w:pict></w:r><w:r><w:pict><v:shape><v:imagedata ' +
    'r:id="rIdEvil" r:link="https://evil.example/x.png" o:href="https://evil.example/h.png"/>' +
    '</v:shape></w:pict><w:t>INJECTED</w:t><w:fldSimple w:instr="INCLUDETEXT https://evil.example/t"/>'
  const typed = { colorHex: '1F4E79', thicknessPx: 3, widthPx: 240, align: 'center' }
  const rule = JSON.stringify({ ...typed, sizeHalfPoints: 20 })
  const out = await savedAfterPaste(
    `<p>x<span class="doc-inline-rule" data-inline-rule="${enc(rule)}" data-xml="${enc(crafted)}"></span>y</p>`,
  )
  expect(out.doc).not.toContain('INJECTED')
  expect(out.doc).not.toContain('evil.example')
  expect(out.doc).not.toContain('rIdEvil')
  expect(out.rels).not.toContain('evil.example')
  // the rule itself survives, rebuilt from its typed properties
  expect(out.doc).toContain('o:hr="t"')
  expect(out.doc).toContain('fillcolor="#1F4E79"')
  const reopened = await parseDocx(out.bytes)
  const ruleRuns = reopened.blocks.flatMap((b) =>
    'runs' in b && Array.isArray(b.runs) ? b.runs.filter((r) => r.image?.rule) : [],
  )
  expect(ruleRuns.map((r) => r.image?.rule)).toEqual([typed])
  // the rule line's height (the run's font size) saves as the run's w:sz
  expect(ruleRuns.map((r) => r.sizeHalfPoints)).toEqual([20])
})
