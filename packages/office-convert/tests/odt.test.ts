// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import { convert, type NativeConverter } from '../src'

const NS = ['office', 'style', 'text', 'table']
  .map((name) => `xmlns:${name}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
  .join(' ')

const odt = (body: string) =>
  zipSync({
    mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
    'content.xml': strToU8(
      `<office:document-content ${NS} xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0">` +
        '<office:automatic-styles><style:style style:name="P1" style:family="paragraph"/>' +
        `</office:automatic-styles><office:body><office:text>${body}` +
        '</office:text></office:body></office:document-content>',
    ),
    'Pictures/a.png': strToU8('PNG'),
  })

/** What the converter is given for the document, and what the conversion says of it. */
async function opened(bytes: Uint8Array) {
  const native: NativeConverter = { convert: vi.fn(async () => new Uint8Array([1])) }
  const { notes } = await convert(bytes, 'odt', 'docx', {}, { native })
  const given = vi.mocked(native.convert).mock.calls[0]![0]
  expect(notes!.every((note) => note.severity === 'warning')).toBe(true)
  return { given, notes: notes!.map(({ code, path }) => ({ code, path })) }
}

/** The paragraphs of a content.xml with whether all their text is hidden text. */
function paragraphs(bytes: Uint8Array): [string, boolean][] {
  const xml = strFromU8(unzipSync(bytes)['content.xml']!)
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  const hiding = [...document.getElementsByTagName('style:text-properties')]
    .filter((look) => look.getAttribute('text:display') === 'none')
    .map((look) => look.parentElement!.getAttribute('style:name'))
  return [...document.getElementsByTagName('text:p')].map((each) => [
    each.textContent!,
    [...each.childNodes].every(
      (child) => child instanceof Element && hiding.includes(child.getAttribute('text:style-name')),
    ),
  ])
}

it('the text of a hidden section and of a hidden paragraph stays hidden', async () => {
  const source = odt(
    '<text:p text:style-name="P1">Seen</text:p>' +
      '<text:section text:name="Prices" text:display="none"><text:p text:style-name="P1">One' +
      '<text:s/>more</text:p><table:table><table:table-row><table:table-cell><text:p>Cell' +
      '</text:p></table:table-cell></table:table-row></table:table></text:section>' +
      '<text:section text:name="Rule" text:condition="a" text:display="condition" text:is-hidden="true">' +
      '<text:p>By rule</text:p></text:section>' +
      '<text:section text:name="Shown" text:condition="b" text:display="condition"><text:p>Shown</text:p>' +
      '</text:section><text:p><text:hidden-paragraph text:is-hidden="true"/>Alone</text:p>',
  )
  const { given, notes } = await opened(source)
  expect(paragraphs(given)).toEqual([
    ['Seen', false],
    ['Onemore', true],
    ['Cell', true],
    ['By rule', true],
    ['Shown', false],
    ['Alone', true],
  ])
  expect(Object.keys(unzipSync(given))).toEqual(Object.keys(unzipSync(source)))
  // the section itself goes, with what in it is not text
  expect(notes).toContainEqual({ code: 'odt-hidden-section', path: 'Prices, Rule' })
})

it('a file that cannot be read here goes to the converter as it is', async () => {
  for (const bytes of [new Uint8Array([7]), odt('<text:p>')]) {
    const { given, notes } = await opened(bytes)
    expect(given).toEqual(bytes)
    expect(notes).toEqual([])
  }
})

it('what a conversion cannot carry is named', async () => {
  const { given, notes } = await opened(
    odt(
      '<text:variable-decls><text:variable-decl text:name="Total"/></text:variable-decls>' +
        '<text:p><text:variable-set text:name="Total">3</text:variable-set> ' +
        '<text:variable-get text:name="Total">3</text:variable-get> ' +
        '<text:conditional-text>big</text:conditional-text> ' +
        '<text:placeholder>&lt;Name&gt;</text:placeholder> <text:reference-mark-start text:name="rm1"/>' +
        'marked<text:reference-mark-end text:name="rm1"/> <text:script>note</text:script> ' +
        '<text:bibliography-mark text:identifier="Knuth84" text:author="Knuth">[K]</text:bibliography-mark></text:p>' +
        '<text:section text:name="Rule" text:condition="b" text:display="condition"/>' +
        '<table:table table:name="Budget"><table:table-row><table:table-cell table:formula="ooow:&lt;A1&gt;*2"/>' +
        '</table:table-row></table:table>' +
        '<text:p><draw:text-box draw:chain-next-name="Box2"/></text:p>',
    ),
  )
  expect(notes).toEqual([
    { code: 'odt-section-condition', path: 'Rule' },
    { code: 'odt-variable', path: 'Total' },
    { code: 'odt-conditional-text', path: 'big' },
    { code: 'odt-placeholder', path: '<Name>' },
    { code: 'odt-reference-mark', path: 'rm1' },
    { code: 'odt-script', path: 'note' },
    { code: 'odt-bibliography-source', path: 'Knuth84' },
    { code: 'odt-table-formula', path: 'ooow:<A1>*2' },
    { code: 'odt-linked-frame', path: 'Box2' },
  ])
  // nothing hidden: the file goes as it is
  expect(strFromU8(unzipSync(given)['content.xml']!)).not.toContain('display="none"')
})
