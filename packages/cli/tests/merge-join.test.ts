// SPDX-License-Identifier: Apache-2.0
// Records joined into one Word document (docs/spec/cli-merge.md, Records): a template whose
// fields or links name its own bookmarks is refused (each record would point at another's);
// bookmarks get unique ids and names within Word's 40 characters; the body's start tag,
// closing paragraph and own section are kept; the joined check sees what a separator shows.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import { joinDocx } from '../src/commands/merge-records'
import { run, tempDir } from './helpers'

const r = (s: string) => `<w:r><w:t xml:space="preserve">${s}</w:t></w:r>`
/** a complex field whose instruction is written in `code` (instrText runs' inner markup) */
const field = (code: string[], shown: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r>` +
  code.map((c) => `<w:r><w:instrText xml:space="preserve">${c}</w:instrText></w:r>`).join('') +
  `<w:r><w:fldChar w:fldCharType="separate"/></w:r>${r(shown)}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
const mark = (name: string, shown: string, id = 1) =>
  `<w:bookmarkStart w:id="${id}" w:name="${name}"/>${r(shown)}<w:bookmarkEnd w:id="${id}"/>`

const xmlOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['word/document.xml']!)
/** `bytes` with its document part's text edited */
function retagged(bytes: Uint8Array, edit: (xml: string) => string): Uint8Array {
  const files = unzipSync(bytes)
  files['word/document.xml'] = strToU8(edit(strFromU8(files['word/document.xml']!)))
  return zipSync(files)
}
const records = (body: (name: string) => string) =>
  Promise.all(['Ada', 'Bob'].map((n) => buildDocx({ bodyXml: body(n) })))

describe('records joined into one document', () => {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  /** a template with a footer part `name` (related to the document) holding `footer` */
  const withFooter = (body: string, footer: string, name = 'footer1.xml', root = '') =>
    buildDocx({
      bodyXml: body,
      extraParts: [
        {
          path: `word/${name}`,
          xml: root || `<w:ftr xmlns:w="${W}">${footer}</w:ftr>`,
          contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
        },
      ],
      extraRels: `<Relationship Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="${name}"/>`,
      sectPrExtra: '<w:footerReference w:type="default" r:id="rIdF1"/>',
    })
  const pair = (make: (n: string) => Promise<Uint8Array>) => Promise.all(['Ada', 'Bob'].map(make))

  it.each([
    [
      'a field',
      (n: string) => withFooter(`<w:p>${r(n)}</w:p>`, `<w:p>${field([' PAGE '], '1')}</w:p>`),
    ],
    [
      'a field, the part under another name',
      (n: string) =>
        withFooter(
          `<w:p>${r(n)}</w:p>`,
          `<w:p>${field([' PAGE '], '1')}</w:p>`,
          'letter-footer.xml',
        ),
    ],
    [
      'a bookmark',
      (n: string) => withFooter(`<w:p>${r(n)}</w:p>`, `<w:p>${mark('Amount', '1')}</w:p>`),
    ],
    [
      'a field written with a second prefix',
      (n: string) =>
        withFooter(
          `<w:p>${r(n)}</w:p>`,
          '',
          'footer1.xml',
          `<w:ftr xmlns:w="${W}" xmlns:v="${W}"><w:p><w:r><w:fldChar v:fldCharType="begin"/></w:r><w:r><w:instrText> PAGE </w:instrText></w:r><w:r><w:fldChar v:fldCharType="end"/></w:r></w:p></w:ftr>`,
        ),
    ],
    [
      'a field in a Strict part',
      (n: string) =>
        withFooter(
          `<w:p>${r(n)}</w:p>`,
          '',
          'footer1.xml',
          `<v:ftr xmlns:v="http://purl.oclc.org/ooxml/wordprocessingml/main"><v:p><v:fldSimple v:instr="DATE"/></v:p></v:ftr>`,
        ),
    ],
    [
      'a field code of no field',
      (n: string) =>
        withFooter(`<w:p>${r(n)}</w:p>`, `<w:p><w:r><w:instrText>DATE</w:instrText></w:r></w:p>`),
    ],
    [
      'a part that does not parse',
      (n: string) =>
        withFooter(`<w:p>${r(n)}</w:p>`, '', 'footer1.xml', `<w:ftr xmlns:w="${W}"/><broken`),
    ],
  ])('a template with %s in its footer is refused', async (_, make) => {
    const copies = await pair(make)
    expect(() => joinDocx(copies)).toThrow(/headers, footers or notes[\s\S]*cannot be joined/)
  })

  it('copies whose package relationships are UTF-16 and name another main part are joined', async () => {
    const copies = (await records((n) => `<w:p>${r(n)}</w:p>`)).map((bytes) => {
      const files = unzipSync(bytes)
      files['word/letter.xml'] = files['word/document.xml']!
      delete files['word/document.xml']
      const rels = strFromU8(files['_rels/.rels']!).replace('word/document.xml', 'word/letter.xml')
      const utf16 = new Uint8Array(2 + rels.length * 2)
      utf16.set([0xff, 0xfe])
      for (let i = 0; i < rels.length; i++) utf16[2 + i * 2] = rels.charCodeAt(i)
      files['_rels/.rels'] = utf16
      files['word/_rels/letter.xml.rels'] = files['word/_rels/document.xml.rels']!
      delete files['word/_rels/document.xml.rels']
      return zipSync(files)
    })
    const joined = strFromU8(unzipSync(joinDocx(copies))['word/letter.xml']!)
    expect(joined).toContain('Ada')
    expect(joined).toContain('Bob')
  })

  it('a part that is no footer of the document, whatever its name, is not read', async () => {
    const copies = await pair((n) =>
      buildDocx({
        bodyXml: `<w:p>${r(n)}</w:p>`,
        extraParts: [
          {
            path: 'customXml/footer1.xml',
            xml: `<data xmlns:w="${W}"><w:fldSimple w:instr=" PAGE "/></data>`,
            contentType: 'application/xml',
          },
        ],
      }),
    )
    expect(xmlOf(joinDocx(copies))).toContain('Bob')
  })

  it.each(['01', '+1'])(
    'a caret bookmark whose start id is written %s leaves no end behind',
    async (id) => {
      const copies = await records(
        (n) =>
          `<w:p><w:bookmarkStart w:id="${id}" w:name="_GoBack"/>${r(n)}<w:bookmarkEnd w:id="1"/></w:p>`,
      )
      const xml = xmlOf(joinDocx(copies))
      expect(xml.match(/bookmarkStart/g)?.length).toBe(xml.match(/bookmarkEnd/g)?.length)
    },
  )

  it('a caret bookmark in a footer is refused like any bookmark there', async () => {
    const copies = await pair((n) =>
      withFooter(
        `<w:p>${r(n)}</w:p>`,
        `<w:p><w:bookmarkStart w:id="0" w:name="_GoBack"/><w:bookmarkEnd w:id="0"/></w:p>`,
      ),
    )
    expect(() => joinDocx(copies)).toThrow(/headers, footers or notes/)
  })

  it('a footer related by a backslash path is read', async () => {
    const copies = await pair((n) =>
      buildDocx({
        bodyXml: `<w:p>${r(n)}</w:p>`,
        extraParts: [
          {
            path: 'word/sub/footer1.xml',
            xml: `<w:ftr xmlns:w="${W}"><w:p>${field([' PAGE '], '1')}</w:p></w:ftr>`,
            contentType:
              'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml',
          },
        ],
        extraRels:
          '<Relationship Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="sub\\footer1.xml"/>',
      }),
    )
    expect(() => joinDocx(copies)).toThrow(/headers, footers or notes/)
  })

  it.each([
    ['a bookmark', (n: string) => `<w:p>${mark('Person', n)}</w:p>`],
    [
      'a formula on a bookmark',
      (n: string) => `<w:p>${mark('Amount', n)}${field(['=Amount*2'], '0')}</w:p>`,
    ],
    [
      'a hidden bookmark a cross-reference names',
      (n: string) => `<w:p>${mark('_Ref1', n)}</w:p><w:p>${field([' REF _Ref1 \\h '], n)}</w:p>`,
    ],
  ])('a template holding %s is refused', async (_, body) => {
    const copies = await records(body)
    expect(() => joinDocx(copies)).toThrow(/bookmark[\s\S]*cannot be joined[\s\S]*/)
  })

  it('a body start tag with a quoted “>” is kept whole', async () => {
    const tagged = async (name: string) =>
      retagged(await buildDocx({ bodyXml: `<w:p>${r(name)}</w:p>` }), (xml) =>
        xml.replace('<w:body>', '<w:body xmlns:ext="urn:x" ext:label="a>b">'),
      )
    const copies = [await tagged('Ada'), await tagged('Bob')]
    const joined = joinDocx(copies)
    const xml = xmlOf(joined)
    expect(xml).not.toMatch(/b">\s*<w:p>[\s\S]*b">/)
    expect(xml.match(/ext:label="a>b"/g)).toHaveLength(1)
  })

  it('an empty paragraph closing the body stays a paragraph of each record', async () => {
    const copies = await records((n) => `<w:p>${r(n)}</w:p><w:p/>`)
    const joined = joinDocx(copies)
    expect(xmlOf(joined)).not.toMatch(/<w:pPr><w:p\/>/)
  })

  it('a comment after the body’s section properties leaves one section of the body', async () => {
    const copies = await Promise.all(
      ['Ada', 'Bob'].map(async (n) =>
        retagged(await buildDocx({ bodyXml: `<w:p>${r(n)}</w:p>` }), (xml) =>
          xml.replace('</w:body>', '<!--end of body--></w:body>'),
        ),
      ),
    )
    const joined = joinDocx(copies)
    const body = /<w:body\b[^>]*>([\s\S]*)<\/w:body>/.exec(xmlOf(joined))![1]!
    expect(body.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/g, '').match(/<w:sectPr\b/g)).toHaveLength(1)
  })

  it('merge refuses to join records whose template cross-references its bookmark', async () => {
    const dir = tempDir()
    const template = join(dir, 'letter.docx')
    writeFileSync(
      template,
      await buildDocx({
        bodyXml: `<w:p>${mark('Person', '{{name}}')}</w:p><w:p>${field([' REF Person '], 'x')}</w:p>`,
      }),
    )
    const out = join(dir, 'letters.docx')
    const data = JSON.stringify([{ name: 'Ada' }, { name: 'Bob' }])
    const res = await run(['merge', template, '--data', data, '--out', out])
    expect(res.code).toBe(1)
    expect(res.stderr + res.stdout).toMatch(/--split/)
    const split = await run(['merge', template, '--data', data, '--out', out, '--split'])
    expect(split.code, split.stdout + split.stderr).toBe(0)
    expect(readFileSync(join(dir, 'letters-2.docx')).byteLength).toBeGreaterThan(0)
  })

  it('one record of a template with a bookmark merges, the bookmark and the text kept', async () => {
    const dir = tempDir()
    const template = join(dir, 'letter.docx')
    writeFileSync(
      template,
      await buildDocx({ bodyXml: `<w:p>${mark('Address', '{{name}}')}</w:p>` }),
    )
    const out = join(dir, 'result.docx')
    const res = await run(['merge', template, '--data', '[{"name":"Ada"}]', '--out', out])
    expect(res.code, res.stdout + res.stderr).toBe(0)
    const xml = xmlOf(new Uint8Array(readFileSync(out)))
    expect(xml).toContain('w:name="Address"')
    expect(xml).toContain('Ada')
  })
})
