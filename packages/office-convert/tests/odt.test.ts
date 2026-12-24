// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it, vi } from 'vitest'
import { convert, type NativeConverter } from '../src'

const NS = ['office', 'style', 'text', 'table']
  .map((name) => `xmlns:${name}="urn:oasis:names:tc:opendocument:xmlns:${name}:1.0"`)
  .concat('xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"')
  .join(' ')

const odt = (body: string, styles?: string) =>
  zipSync({
    mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }],
    'content.xml': strToU8(
      `<office:document-content ${NS}>` +
        '<office:automatic-styles><style:style style:name="P1" style:family="paragraph"/>' +
        `</office:automatic-styles><office:body><office:text>${body}` +
        '</office:text></office:body></office:document-content>',
    ),
    ...(styles ? { 'styles.xml': strToU8(styles) } : {}),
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
function paragraphs(bytes: Uint8Array, part = 'content.xml'): [string, boolean][] {
  const xml = strFromU8(unzipSync(bytes)[part]!)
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

const HIDDEN = '<text:hidden-paragraph text:is-hidden="true"/>'

it('a hidden section and paragraph of a header stay hidden and are named', async () => {
  const styles = (style: string) =>
    `<office:document-styles ${NS}>${style}<office:master-styles><style:master-page><style:header>` +
    '<text:p>Seen</text:p><text:section text:name="Head" text:display="none"><text:p>One</text:p>' +
    `</text:section><text:p>${HIDDEN}Two</text:p></style:header></style:master-page>` +
    '</office:master-styles></office:document-styles>'
  const { given, notes } = await opened(
    odt('<text:p>Body</text:p>', styles('<office:automatic-styles/>')),
  )
  expect(paragraphs(given, 'styles.xml')).toEqual([
    ['Seen', false],
    ['One', true],
    ['Two', true],
  ])
  expect(notes).toEqual([{ code: 'odt-hidden-section', path: 'Head' }])
  // no place for the hiding style: the file goes as it is, and the note says what that means
  const refused = await opened(odt('<text:p>Body</text:p>', styles('')))
  expect(refused.notes).toEqual([{ code: 'odt-hidden-text-may-show', path: '' }])
})

it('a hidden paragraph in a frame or a note hides only itself', async () => {
  const { given } = await opened(
    odt(
      `<text:p>Seen<draw:frame><draw:text-box><text:p>${HIDDEN}Framed</text:p><text:p>Open</text:p>` +
        '</draw:text-box></draw:frame></text:p><text:p>Noted<text:note><text:note-body>' +
        `<text:p>${HIDDEN}Note</text:p></text:note-body></text:note></text:p>`,
    ),
  )
  expect(paragraphs(given)).toEqual([
    ['SeenFramedOpen', false],
    ['Framed', true],
    ['Open', false],
    ['NotedNote', false],
    ['Note', true],
  ])
})

it('what cannot be hidden is left out and named, never shown', async () => {
  const { given, notes } = await opened(
    odt(
      '<text:p>Seen<draw:frame draw:name="Logo"/></text:p><text:section text:name="S" text:display="none">' +
        '<text:p>One<draw:frame draw:name="Plan"><draw:image/><draw:text-box><text:p>Boxed</text:p>' +
        '</draw:text-box></draw:frame><office:annotation><text:p>Remark</text:p></office:annotation>' +
        '<text:placeholder>Two</text:placeholder></text:p></text:section>',
    ),
  )
  expect(paragraphs(given)).toEqual([
    ['Seen', false],
    ['OneTwo', true],
  ])
  const xml = strFromU8(unzipSync(given)['content.xml']!)
  expect(xml).toContain('Logo')
  expect(xml).not.toMatch(/Plan|Boxed|Remark/)
  expect(notes).toEqual([
    { code: 'odt-hidden-section', path: 'S' },
    // never the words, which are hidden ones here
    { code: 'odt-placeholder', path: 'placeholder' },
    { code: 'odt-hidden-object-left-out', path: 'Plan, image, text-box, annotation' },
  ])
})

it('a file that cannot be read here goes to the converter as it is', async () => {
  for (const bytes of [new Uint8Array([7]), odt('<text:p>')]) {
    const { given, notes } = await opened(bytes)
    expect(given).toEqual(bytes)
    // the converter may still read it, and shows what it hides
    expect(notes).toEqual([{ code: 'odt-hidden-text-may-show', path: '' }])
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
        '<text:p><draw:frame draw:name="Box1"><draw:text-box draw:chain-next-name="Box2"/></draw:frame></text:p>',
    ),
  )
  expect(notes).toEqual([
    { code: 'odt-section-condition', path: 'Rule' },
    { code: 'odt-variable', path: 'Total' },
    { code: 'odt-conditional-text', path: 'conditional-text' },
    { code: 'odt-placeholder', path: 'placeholder' },
    { code: 'odt-reference-mark', path: 'rm1' },
    { code: 'odt-script', path: 'script' },
    { code: 'odt-bibliography-source', path: 'Knuth84' },
    { code: 'odt-table-formula', path: 'Budget' },
    { code: 'odt-linked-frame', path: 'Box1' },
  ])
  // nothing hidden: the file goes as it is
  expect(strFromU8(unzipSync(given)['content.xml']!)).not.toContain('display="none"')
})
