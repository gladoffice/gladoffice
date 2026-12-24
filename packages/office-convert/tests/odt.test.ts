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
