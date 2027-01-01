// SPDX-License-Identifier: Apache-2.0
// Save As › Save as type in Docs (docs/spec/docs-format-entry.md).
import { expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import JSZip from 'jszip'
import { buildBlankDocx, parseDocx } from '@gladoffice/docx-engine'
import { blocksToPmDoc, pmDocOptions } from '@gladoffice/docs-core/editor/convert'
import type { JSONContent } from '@tiptap/core'
import { buildKitchenSinkDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { validateDocsFamily } from '../src/web/docs-formats'
import { unzipSync, zipSync } from 'fflate'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { jpegMetadata } from '@gladoffice/ooxml-repair/jpeg'
import { docsSaveFormats, legacyMacrosFirst, savedName } from '../src/web/save-as'
import { encodeDocsAs } from '../src/web/save-encode'

const mainType = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
  docm: 'application/vnd.ms-word.document.macroEnabled.main+xml',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml',
  dotm: 'application/vnd.ms-word.template.macroEnabledTemplate.main+xml',
} as const

/** A macro-enabled package the way Word writes one: the VBA part, its rels and types. */
async function withMacros(format: 'docm' | 'dotm') {
  const zip = await JSZip.loadAsync(await buildBlankDocx())
  const types = await zip.file('[Content_Types].xml')!.async('string')
  zip.file(
    '[Content_Types].xml',
    types
      .replace(mainType.docx, mainType[format])
      .replace(
        '</Types>',
        '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/>' +
          '<Override PartName="/word/vbaData.xml" ContentType="application/vnd.ms-word.vbaData+xml"/></Types>',
      ),
  )
  zip.file('word/vbaProject.bin', new Uint8Array([0, 128, 255, 13, 10]))
  zip.file(
    'word/vbaData.xml',
    '<wne:vbaSuppData xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml"/>',
  )
  zip.file(
    'word/_rels/vbaProject.bin.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2006/relationships/wordVbaData" Target="vbaData.xml"/></Relationships>',
  )
  const relationships = await zip.file('word/_rels/document.xml.rels')!.async('string')
  zip.file(
    'word/_rels/document.xml.rels',
    relationships.replace(
      '</Relationships>',
      '<Relationship Id="rIdMacros" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>',
    ),
  )
  zip.file('customXml/retained.xml', '<untouched/>')
  return zip.generateAsync({ type: 'uint8array' })
}

async function kitchenSink() {
  const bytes = await buildKitchenSinkDocx()
  const parsed = await parseDocx(bytes)
  const document = blocksToPmDoc(parsed.blocks, undefined, pmDocOptions(parsed)) as JSONContent
  const texts = parsed.blocks
    .map((block) => block.runs?.map((run) => run.text ?? '').join('') ?? '')
    .filter((text) => text.trim().length > 3)
  return { bytes, document, texts }
}

const unused = {
  docx: async () => {
    throw new Error('not needed')
  },
  convert: async () => {
    throw new Error('not needed')
  },
}

it('Docs save formats list OOXML, text and converter formats with their notices', () => {
  const plain = docsSaveFormats('docx', { macros: false })
  expect(plain.map((format) => format.id)).toEqual([
    'docx',
    'docm',
    'dotx',
    'dotm',
    'gladdoc',
    'gladdoc_folder',
    'txt',
    'md',
    'html',
  ])
  expect(plain.find((format) => format.id === 'docx')?.notice).toBeUndefined()
  expect(plain.find((format) => format.id === 'md')).toEqual({
    id: 'md',
    extensions: ['md', 'markdown'],
    mimeType: 'text/markdown',
    notice: 'lossy',
    export: true,
  })
  expect(plain.find((format) => format.id === 'html')?.extensions).toEqual(['html', 'htm'])
  const macros = docsSaveFormats('docm', { macros: true })
  expect(macros.find((format) => format.id === 'docx')?.notice).toBe('macros')
  expect(macros.find((format) => format.id === 'dotx')?.notice).toBe('macros')
  expect(macros.find((format) => format.id === 'dotm')?.notice).toBeUndefined()
  // a Markdown session's own format is not lossy; the converter formats need a converter
  const markdown = docsSaveFormats('md', { macros: false, canExport: (format) => format === 'odt' })
  expect(markdown.find((format) => format.id === 'md')?.notice).toBeUndefined()
  expect(markdown.find((format) => format.id === 'odt')).toEqual({
    id: 'odt',
    extensions: ['odt'],
    mimeType: 'application/vnd.oasis.opendocument.text',
    notice: 'converter',
  })
  expect(markdown.some((format) => format.id === 'doc' || format.id === 'rtf')).toBe(false)
  // an RTF session lists its own format even while the converter cannot write it
  // with the caution: it goes through the converter there too
  const rtf = docsSaveFormats('rtf', { macros: false }).find((format) => format.id === 'rtf')
  expect(rtf?.notice).toBe('converter')
})

it('Docs save formats add the macros caution to the converter and text types of a document with macros', () => {
  const listed = (source: Parameters<typeof docsSaveFormats>[0], macros: boolean) =>
    docsSaveFormats(source, { macros, canExport: () => true })
  const caution = (formats: ReturnType<typeof listed>) =>
    formats.filter((format) => format.macros).map((format) => format.id)
  // the converter and text types keep their own notice and drop the macros too
  expect(caution(listed('docm', true))).toEqual(['doc', 'odt', 'rtf', 'txt', 'md', 'html'])
  expect(listed('docm', true).find((format) => format.id === 'odt')?.notice).toBe('converter')
  // docx and dotx say it as their notice; docm, dotm and .gladdoc keep the macros
  expect(caution(listed('docm', true))).not.toContain('docx')
  // a .gladdoc that holds macros (docs/spec/gladdoc.md, Macros) lists docx with the notice
  const gladdoc = listed('gladdoc', true)
  expect(gladdoc.find((format) => format.id === 'docx')?.notice).toBe('macros')
  expect(gladdoc.find((format) => format.id === 'docm')?.notice).toBeUndefined()
  expect(caution(gladdoc)).toEqual(['doc', 'odt', 'rtf', 'txt', 'md', 'html'])
  // a document without macros has no caution
  expect(caution(listed('docx', false))).toEqual([])
})

it('a signed document saved as another Word type keeps nothing of its signature', async () => {
  // docs/spec/conversions.md, 11, A signed file: nobody edited it, so nothing repaired it before
  const zip = await JSZip.loadAsync(await withMacros('docm'))
  const rels = await zip.file('_rels/.rels')!.async('string')
  zip.file(
    '_rels/.rels',
    rels.replace(
      '</Relationships>',
      '<Relationship Id="rIdSig" Type="http://schemas.openxmlformats.org/package/2006/relationships/digital-signature/origin" Target="_xmlsignatures/origin.sigs"/></Relationships>',
    ),
  )
  zip.file('_xmlsignatures/origin.sigs', new Uint8Array())
  const signed = await zip.generateAsync({ type: 'uint8array' })
  for (const target of ['docx', 'dotm'] as const) {
    const { bytes } = await encodeDocsAs(target, { title: 'x', docx: async () => signed })
    const saved = await JSZip.loadAsync(bytes)
    expect(Object.keys(saved.files).filter((name) => name.startsWith('_xmlsig'))).toEqual([])
    expect(await saved.file('_rels/.rels')!.async('string')).not.toContain('digital-signature')
  }
})

it('a legacy file with macros never saves over itself without the macros caution', () => {
  // docs/spec/conversions.md, 11, A legacy file with macros: the converted docx has no VBA
  // project, so Save would write the doc back without it
  const doc = (names: string[]) => ({
    file: {
      id: 'legacy-doc',
      name: 'source.doc',
      mimeType: 'application/msword',
      lastModified: 1,
      bytes: new Uint8Array([
        ...[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
        ...names.flatMap((name) => Array.from(name, (c) => [c.charCodeAt(0), 0]).flat()),
      ]),
    },
    onSaveAsFirst: vi.fn(),
  })
  const withMacros = doc(['WordDocument', 'Macros', 'VBA', '_VBA_PROJECT'])
  expect(legacyMacrosFirst(withMacros as never, 'doc')).toBe(true)
  expect(withMacros.onSaveAsFirst).toHaveBeenCalledOnce()
  const formats = docsSaveFormats('doc', { macros: 'legacy', canExport: () => true })
  expect(formats.map((format) => format.id)).toContain('doc')
  expect(formats.every((format) => format.macros)).toBe(true)
  const plain = doc(['WordDocument'])
  expect(legacyMacrosFirst(plain as never, 'doc')).toBe(false)
  expect(plain.onSaveAsFirst).not.toHaveBeenCalled()
  // an .odt with a Basic module goes the same way
  const odt = doc([])
  // so does one whose opening lost something, without the macros caution
  expect(legacyMacrosFirst(odt as never, 'odt', true)).toBe(false)
  expect(odt.onSaveAsFirst).toHaveBeenCalledOnce()
  odt.onSaveAsFirst.mockClear()
  odt.file.bytes = zipSync({
    'Basic/Standard/Module1.xml': new Uint8Array([1]),
    'META-INF/manifest.xml': new Uint8Array([1]),
  })
  expect(legacyMacrosFirst(odt as never, 'odt')).toBe(true)
  expect(odt.onSaveAsFirst).toHaveBeenCalledOnce()
  // only a legacy format: a Word package says its own macros (vbaProject.bin)
  expect(legacyMacrosFirst(doc(['_VBA_PROJECT']) as never, 'docx')).toBe(false)
})

it('the text types are copies unless they are the document’s own format', () => {
  const copies = (source: Parameters<typeof docsSaveFormats>[0]) =>
    docsSaveFormats(source, { macros: false, canExport: () => true })
      .filter((format) => format.export)
      .map((format) => format.id)
  // a Word document keeps its tab: the text types are written as copies (shell.md)
  expect(copies('docx')).toEqual(['txt', 'md', 'html'])
  expect(copies('doc')).toEqual(['txt', 'md', 'html'])
  // a file opened as text saves in place in its own format; the other text types are copies
  expect(copies('md')).toEqual(['txt', 'html'])
  expect(copies('txt')).toEqual(['md', 'html'])
  expect(copies('html')).toEqual(['txt', 'md'])
})

it('Docs names a saved file after its format', () => {
  expect(savedName('Report.docx', 'md')).toBe('Report.md')
  expect(savedName('notes.MARKDOWN', 'html')).toBe('notes.html')
  expect(savedName('Plan.v2.dotm', 'docx')).toBe('Plan.v2.docx')
  expect(savedName('Untitled', 'txt')).toBe('Untitled.txt')
  expect(savedName('Report.gladdoc', 'docx')).toBe('Report.docx')
  expect(savedName('Report.docx', 'gladdoc')).toBe('Report.gladdoc')
})

it.each([
  ['docm', 'docx', false],
  ['docm', 'dotx', false],
  ['docm', 'dotm', true],
  ['dotm', 'docm', true],
] as const)(
  'Docs encodes OOXML targets by content type and drops macros only for docx and dotx: %s to %s',
  async (from, to, keeps) => {
    const source = await withMacros(from)
    const result = await encodeDocsAs(to, {
      ...unused,
      docx: async () => source,
      document: () => ({ type: 'doc' }),
      title: 'T',
    })
    await expect(validateDocsFamily(result.bytes, to)).resolves.toBeUndefined()
    const zip = await JSZip.loadAsync(result.bytes)
    const types = await zip.file('[Content_Types].xml')!.async('string')
    const rels = await zip.file('word/_rels/document.xml.rels')!.async('string')
    expect(types).toContain(mainType[to])
    expect(await zip.file('customXml/retained.xml')!.async('string')).toBe('<untouched/>')
    if (keeps) {
      expect(await zip.file('word/vbaProject.bin')!.async('uint8array')).toEqual(
        new Uint8Array([0, 128, 255, 13, 10]),
      )
      expect(rels).toContain('vbaProject')
      expect(result.diagnostics).toEqual([])
    } else {
      for (const part of [
        'word/vbaProject.bin',
        'word/vbaData.xml',
        'word/_rels/vbaProject.bin.rels',
      ])
        expect(zip.file(part), part).toBeNull()
      expect(rels).not.toContain('vbaProject')
      expect(types).not.toContain('vbaProject')
      expect(types).not.toContain('vbaData')
      expect(result.diagnostics).toEqual([
        { code: 'macros-removed', path: 'word/vbaProject.bin', severity: 'warning' },
      ])
    }
  },
)

it('Docs saves a package without document relationships as a template', async () => {
  const zip = await JSZip.loadAsync(await buildBlankDocx())
  zip.remove('word/_rels/document.xml.rels')
  const source = await zip.generateAsync({ type: 'uint8array' })
  const result = await encodeDocsAs('dotx', {
    ...unused,
    docx: async () => source,
    document: () => ({ type: 'doc' }),
    title: 'T',
  })
  await expect(validateDocsFamily(result.bytes, 'dotx')).resolves.toBeUndefined()
  expect((await JSZip.loadAsync(result.bytes)).file('word/_rels/document.xml.rels')).toBeNull()
})

it('Docs encodes a plain docx as a template without touching its parts', async () => {
  const source = await buildBlankDocx()
  const result = await encodeDocsAs('dotx', {
    ...unused,
    docx: async () => source,
    document: () => ({ type: 'doc' }),
    title: 'T',
  })
  await expect(validateDocsFamily(result.bytes, 'dotx')).resolves.toBeUndefined()
  const before = await JSZip.loadAsync(source)
  const after = await JSZip.loadAsync(result.bytes)
  expect(Object.keys(after.files).sort()).toEqual(Object.keys(before.files).sort())
  expect(await after.file('word/document.xml')!.async('string')).toBe(
    await before.file('word/document.xml')!.async('string'),
  )
})

it.each(['md', 'html', 'txt'] as const)(
  'Docs encodes txt, md and html targets from a rich document without refusing: %s',
  async (target) => {
    const { document, texts } = await kitchenSink()
    const result = await encodeDocsAs(target, {
      ...unused,
      document: () => document,
      title: 'Kitchen <sink>',
    })
    const text = new TextDecoder().decode(result.bytes)
    expect(result.bytes.length).toBeGreaterThan(0)
    for (const expected of texts.slice(0, 3)) expect(text).toContain(expected.trim().slice(0, 4))
    expect(result.diagnostics.every((item) => item.severity === 'warning')).toBe(true)
    if (target === 'html') {
      expect(text).toMatch(/^<!doctype html>/)
      expect(text).toContain('<title>Kitchen &lt;sink&gt;</title>')
    }
    if (target === 'txt') expect(text).not.toMatch(/<\/?[a-z]+>/)
  },
)

it('Docs plain text keeps block text, separates table cells by tabs and leaves out deletions', async () => {
  const document: JSONContent = {
    type: 'doc',
    content: [
      { type: 'docHeading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Title' }] },
      {
        type: 'docParagraph',
        content: [
          { type: 'text', text: 'Kept ' },
          { type: 'text', text: 'gone ', marks: [{ type: 'del' }] },
          { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
        ],
      },
      { type: 'docParagraph' },
      {
        type: 'docTable',
        content: [
          {
            type: 'docTableRow',
            content: ['A', 'B'].map((text) => ({
              type: 'docTableCell',
              content: [{ type: 'docParagraph', content: [{ type: 'text', text }] }],
            })),
          },
        ],
      },
    ],
  }
  document.content!.push({
    type: 'docParagraph',
    content: [{ type: 'docNoteRef', attrs: { kind: 'footnote', id: '1', num: 1 } }],
  })
  const notes = () => ({ footnote: [{ id: '1', text: 'Note' }] })
  const result = await encodeDocsAs('txt', {
    ...unused,
    document: () => document,
    notes,
    title: 'T',
  })
  expect(new TextDecoder().decode(result.bytes)).toBe('Title\nKept bold\n\nA\tB\n[1]\n\n[1] Note\n')
  expect(result.diagnostics.map((item) => item.code)).toEqual(['plain-text-formatting'])
})

it('Save As Markdown and Web Page keep captions, text boxes, whole cells and the notes', async () => {
  const text = (value: string) => ({ type: 'text', text: value })
  const mark = (kind: string, id: string) => ({ type: 'docNoteRef', attrs: { kind, id, num: 1 } })
  const line = (...content: JSONContent[]) => ({ type: 'docParagraph', content })
  const cell = (...content: JSONContent[]) => ({ type: 'docTableCell', content })
  const row = (...content: JSONContent[]) => ({ type: 'docTableRow', content })
  const document: JSONContent = {
    type: 'doc',
    content: [
      { type: 'docProtected', attrs: { previewText: 'Figure 1. The site' } },
      // a caption changed in the session, and one put in: only what the editor shows is new
      {
        type: 'docProtected',
        attrs: {
          previewText: 'Figure 2 OLD',
          fieldDisplay: { kind: 'text', left: 'Figure 2 new' },
        },
      },
      { type: 'docProtected', attrs: { fieldDisplay: { kind: 'text', left: 'Figure 3 put in' } } },
      {
        type: 'docProtected',
        attrs: {
          previewText: 'old',
          textboxes: [
            {
              paras: [
                { runs: [text('Boxed'), { ...text('7'), noteRef: { kind: 'footnote', id: '7' } }] },
              ],
            },
          ],
        },
      },
      line(text('Costs'), mark('endnote', '4'), mark('footnote', '7')),
      line(
        { ...text('A bold sentence.'), marks: [{ type: 'bold' }] },
        mark('footnote', '8'),
        text(' and more [^1]'),
      ),
      line(text('See https://example.com/a'), mark('footnote', '7')),
      line(text('News!'), mark('footnote', '7'), text(' [x](y)')),
      { ...line(text('code()'), mark('footnote', '6')), attrs: { styleId: 'HTMLPreformatted' } },
      {
        type: 'docTable',
        content: [row(cell(line(text('A'))), cell(line(text('B1')), line(text('B2'))))],
      },
    ],
  }
  const input = {
    ...unused,
    document: () => document,
    notes: () => ({
      footnote: [
        { id: '9', text: 'UNMARKED' },
        { id: '8', text: '*See* a_b_c' },
        { id: '7', text: 'Two\n<lines>' },
        {
          id: '6',
          text: 'Code SECRET',
          leftOut: [{ text: ' SECRET', before: 'Code', hidden: true }],
        },
      ],
      endnote: [{ id: '4', text: 'End' }],
    }),
    title: 'T',
  }
  const saved = async (target: 'md' | 'html') =>
    new TextDecoder().decode((await encodeDocsAs(target, input)).bytes)
  const markdown = await saved('md')
  expect(markdown).toContain(
    'Figure 1. The site\n\nFigure 2 new\n\nFigure 3 put in\n\nBoxed[^1]\n\nCosts[^i][^1]\n',
  )
  expect(markdown).toContain('**A bold sentence.**[^2] and more')
  expect(markdown).toContain('See <https://example.com/a>[^1]\n')
  expect(markdown).toContain('News![^1] \\[x\\](y)\n')
  expect(markdown).toContain('```\ncode()[^3]\n```')
  expect(markdown).toMatch(/\| A +\| B1 B2 +\|/)
  expect(markdown).toMatch(
    /\n\n\[\^1\]: Two\n\n {4}\\<lines>\n\[\^2\]: \\\*See\\\* a_b_c\n\[\^3\]: Code\n\[\^i\]: End\n$/,
  )

  const page = new DOMParser().parseFromString(await saved('html'), 'text/html')
  const list = page.querySelector('ol.notes')!
  expect(page.body.lastElementChild).toBe(list)
  expect([...list.children].map((li) => li.textContent)).toEqual([
    '1. Two<lines>',
    '2. *See* a_b_c',
    '3. Code',
    'i. End',
  ])
  for (const item of list.children) {
    const mark = page.querySelectorAll(`[id="${item.querySelector('a')!.hash.slice(1)}"]`)
    expect(mark).toHaveLength(1)
    expect(mark[0]!.querySelector('a')!.hash).toBe(`#${item.id}`)
  }
  list.remove()
  expect(page.body.textContent!.replace(/\n/g, '').trim()).toBe(
    'Figure 1. The siteFigure 2 newFigure 3 put inBoxed1Costsi1A bold sentence.2 and more [^1]See https://example.com/a1News!1 [x](y)code()3AB1 B2',
  )
  expect(page.querySelector('strong')!.textContent).toBe('A bold sentence.')
  expect(page.querySelector('pre > code > sup > a')!.textContent).toBe('3')
})

it('Docs Markdown output degrades unsupported content to its text with warnings', async () => {
  const document: JSONContent = {
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [
          {
            type: 'text',
            text: 'unsafe',
            marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }],
          },
          { type: 'text', text: ' and ' },
          {
            type: 'text',
            text: 'tinted',
            marks: [{ type: 'docTextStyle' }, { type: 'underline' }],
          },
        ],
      },
      { type: 'docTableOfContents', content: [{ type: 'text', text: 'Contents entry' }] },
    ],
  }
  const result = await encodeDocsAs('md', { ...unused, document: () => document, title: 'T' })
  const markdown = new TextDecoder().decode(result.bytes)
  expect(markdown).toContain('unsafe and tinted')
  expect(markdown).not.toContain('javascript:')
  expect(markdown).toContain('Contents entry')
  expect(result.diagnostics.map((item) => item.code).sort()).toEqual([
    'unsafe-link',
    'unsupported-mark',
    'unsupported-mark',
  ])
  expect(result.diagnostics.every((item) => item.severity === 'warning')).toBe(true)
})

it('Docs Save As Web Page keeps raised and lowered text, and Markdown says that it is plain there', async () => {
  const style = (vertAlign: string) => [{ type: 'docTextStyle', attrs: { vertAlign } }]
  const content = [
    { type: 'text', text: '10' },
    { type: 'text', text: '2', marks: [...style('superscript'), { type: 'bold' }] },
    { type: 'text', text: ' H' },
    { type: 'text', text: '2', marks: style('subscript') },
    { type: 'text', text: 'O' },
  ]
  const document = () => ({ type: 'doc', content: [{ type: 'docParagraph', content }] })
  const save = async (target: 'html' | 'md') => {
    const { bytes, diagnostics } = await encodeDocsAs(target, { ...unused, document, title: 'T' })
    return { text: new TextDecoder().decode(bytes), codes: diagnostics.map((item) => item.code) }
  }
  const page = await save('html')
  const body = new DOMParser().parseFromString(page.text, 'text/html').body
  expect(body.querySelector('strong')?.textContent).toBe('2')
  expect(body.querySelector('sup')?.textContent).toBe('2')
  expect(body.querySelector('sub')?.textContent).toBe('2')
  expect(body.textContent!.trim()).toBe('102 H2O')
  expect(page.codes).toEqual([])
  expect(await save('md')).toEqual({ text: '10**2** H2O\n', codes: ['unsupported-mark'] })
})

it('Save As HTML and Markdown keep the alternative text of pictures, and HTML names its language', async () => {
  const src = 'data:image/png;base64,iVBORw0KGgo='
  const xml =
    '<w:drawing><wp:inline><wp:docPr id="1" name="a" descr="A boat"/></wp:inline></w:drawing>'
  const words = 'Die Kosten sind in diesem Jahr nicht gestiegen, und das ist gut.'
  const document = () => ({
    type: 'doc',
    content: [
      {
        type: 'docParagraph',
        content: [
          { type: 'text', text: words },
          { type: 'docInlineImage', attrs: { dataUrl: src, xml } },
        ],
      },
      {
        type: 'docProtected',
        attrs: {
          blockType: 'image',
          imageDataUrl: src,
          label: 'Picture 1',
          alt: { text: 'A lake' },
        },
      },
    ],
  })
  const save = async (target: 'html' | 'md') =>
    new TextDecoder().decode(
      (await encodeDocsAs(target, { ...unused, document, title: 'T' })).bytes,
    )
  const page = new DOMParser().parseFromString(await save('html'), 'text/html')
  expect([...page.images].map((img) => img.alt)).toEqual(['A boat', 'A lake'])
  expect(page.documentElement.lang).toBe('de')
  const markdown = await save('md')
  expect(markdown).toContain('![A boat](')
  expect(markdown).toContain('![A lake](')
})

it('Docs converter targets convert the current DOCX without macros', async () => {
  const source = await withMacros('docm')
  const convert = vi.fn(async (_format: string, bytes: Uint8Array) => ({
    bytes: new Uint8Array([123, 92, 114, 116, 102]),
    diagnostics: [{ code: 'font-substituted', path: 'doc', severity: 'warning' as const }],
    input: bytes,
  }))
  const result = await encodeDocsAs('rtf', {
    docx: async () => source,
    document: () => ({ type: 'doc' }),
    title: 'T',
    convert,
  })
  expect(convert).toHaveBeenCalledOnce()
  expect(convert.mock.calls[0][0]).toBe('rtf')
  const input = await JSZip.loadAsync(convert.mock.calls[0][1])
  expect(input.file('word/vbaProject.bin')).toBeNull()
  expect(await input.file('[Content_Types].xml')!.async('string')).toContain(mainType.docx)
  expect(result.bytes).toEqual(new Uint8Array([123, 92, 114, 116, 102]))
  expect(result.diagnostics.map((item) => item.code)).toEqual([
    'macros-removed',
    'font-substituted',
  ])
})

/** The pictures a document shows: block pictures and pictures inline in a line or a cell. */
function pictureSources(node: JSONContent): string[] {
  const own =
    node.type === 'docInlineImage' && node.attrs?.dataUrl && !node.attrs?.rule
      ? [String(node.attrs.dataUrl)]
      : node.type === 'docProtected' && node.attrs?.blockType === 'image' && node.attrs.imageDataUrl
        ? [String(node.attrs.imageDataUrl)]
        : []
  return [...own, ...(node.content ?? []).flatMap(pictureSources)]
}

it('Docs Save As Markdown and Web Page keep pictures inline in a line and in table cells', async () => {
  const bytes = readFileSync(resolve(__dirname, '../../../fixtures/docs/06-images-inline.docx'))
  const parsed = await parseDocx(new Uint8Array(bytes))
  const document = blocksToPmDoc(parsed.blocks, undefined, pmDocOptions(parsed)) as JSONContent
  const sources = pictureSources(document)
  // the fixture: block pictures, pictures inside a line of text and in a table cell
  expect(sources.length).toBe(8)
  expect(JSON.stringify(document)).toContain('docInlineImage')

  const md = await encodeDocsAs('md', { ...unused, document: () => document, title: 'Pictures' })
  const markdown = new TextDecoder().decode(md.bytes)
  const mdImages = [...markdown.matchAll(/!\[[^\]]*\]\((data:image\/[^)\s]+)/g)].map((m) => m[1])
  expect(mdImages).toHaveLength(sources.length)
  // no gap left where a picture was dropped (table rows pad their cells on purpose)
  for (const line of markdown.split('\n').filter((l) => !l.startsWith('|')))
    expect(line).not.toMatch(/\S {2,}\S/)
  expect(md.diagnostics.map((item) => item.code)).not.toContain('unsupported-node')

  const html = await encodeDocsAs('html', {
    ...unused,
    document: () => document,
    title: 'Pictures',
  })
  const page = new DOMParser().parseFromString(new TextDecoder().decode(html.bytes), 'text/html')
  const imgs = [...page.querySelectorAll('img')].map((img) => img.getAttribute('src') ?? '')
  expect(imgs).toHaveLength(sources.length)
  expect(imgs.every((src) => src.startsWith('data:image/'))).toBe(true)
  // the cell's picture stays in its cell
  expect(page.querySelector('td img, th img')).not.toBeNull()
})

it("a photo's camera data stays out of Markdown and of the HTML made from it", async () => {
  const bytes = new Uint8Array(
    readFileSync(
      resolve(__dirname, '../../../packages/ooxml-repair/tests/fixtures/hidden-data.docx'),
    ),
  )
  expect(jpegMetadata(unzipSync(bytes)['word/media/photo.jpg']!)?.kinds).toContain('GPS')
  const parsed = await parseDocx(bytes)
  const document = blocksToPmDoc(parsed.blocks, undefined, pmDocOptions(parsed)) as JSONContent
  for (const target of ['md', 'html'] as const) {
    const saved = await encodeDocsAs(target, { ...unused, document: () => document, title: 'T' })
    const urls = new TextDecoder().decode(saved.bytes).match(/data:image\/jpeg;base64,[\w+/=]+/g)
    expect(urls?.length).toBeGreaterThan(0)
    for (const url of urls!) expect(jpegMetadata(dataUrlBytes(url))).toBeNull()
  }
})

it('Docs Save As keeps table spans and right-to-left blocks', async () => {
  const p = {
    type: 'docParagraph',
    attrs: { bidi: true },
    content: [{ type: 'text', text: 'Value' }],
  }
  const document = () => ({
    type: 'doc',
    content: [
      p,
      { ...p, type: 'docHeading' },
      { ...p, type: 'docListItem' },
      {
        type: 'docTable',
        attrs: { bidiVisual: true },
        content: [
          {
            type: 'docTableRow',
            content: [{ type: 'docTableCell', attrs: { colspan: 2 }, content: [p] }],
          },
        ],
      },
    ],
  })
  const input = { ...unused, document, title: 'Table' }
  const html = new TextDecoder().decode((await encodeDocsAs('html', input)).bytes)
  const page = new DOMParser().parseFromString(html, 'text/html')
  for (const tag of ['p', 'h1', 'ul', 'li', 'table', 'th[colspan="2"]'])
    expect.soft(page.querySelector(tag)?.getAttribute('dir'), tag).toBe('rtl')
  expect(new TextDecoder().decode((await encodeDocsAs('md', input)).bytes)).toMatch(
    /\| Value +\| +\|\s*\| ---/,
  )
})
