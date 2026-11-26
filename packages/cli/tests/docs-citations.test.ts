// SPDX-License-Identifier: Apache-2.0
// Reference-manager citations through the CLI (docs/spec/docs-citation-fields.md).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { gladdocToDocx, unpackGladdoc } from '@gladoffice/gladdoc'
import { describe, expect, it } from 'vitest'
import {
  citationFields,
  citationFixtureDocx,
  pluginProperties,
} from '../../../tools/corpus/citation-fields.mjs'
import { run, tempDir } from './helpers'

const fieldsOf = (docx: Uint8Array) => {
  const entries = unzipSync(docx)
  return {
    fields: citationFields(strFromU8(entries['word/document.xml']!)),
    props: pluginProperties(strFromU8(entries['docProps/custom.xml']!)),
  }
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const NOTE_ZOTERO =
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> ADDIN ZOTERO_ITEM CSL_CITATION {"citationID":"a1","properties":{"noteIndex":1}} </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:t>Jane Doe, Fields (2020), 12.</w:t></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>'
const NOTE_ENDNOTE =
  '<w:r><w:fldChar w:fldCharType="begin"><w:fldData xml:space="preserve">PEVuZE5vdGU+PC9FbmROb3RlPg==</w:fldData></w:fldChar></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> ADDIN EN.CITE </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="begin"><w:fldData xml:space="preserve">PEVuZE5vdGU+PC9FbmROb3RlPg==</w:fldData></w:fldChar></w:r>' +
  '<w:r><w:instrText xml:space="preserve"> ADDIN EN.CITE.DATA </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
  '<w:r><w:t>Roe 2019</w:t></w:r>' +
  '<w:r><w:fldChar w:fldCharType="end"/></w:r>'

/** the fixture with footnote 1 on its first paragraph: a Zotero and an EndNote citation */
function withCitationNote(docx: Uint8Array): Uint8Array {
  const entries = unzipSync(docx)
  const text = (name: string) => strFromU8(entries[name]!)
  entries['word/footnotes.xml'] = strToU8(
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:footnotes xmlns:w="${W}">` +
      '<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>' +
      '<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>' +
      '<w:footnote w:id="1"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/></w:r>' +
      `<w:r><w:t xml:space="preserve"> </w:t></w:r>${NOTE_ZOTERO}</w:p>` +
      '<w:p><w:r><w:t>A comment between the sources.</w:t></w:r></w:p>' +
      `<w:p><w:r><w:t xml:space="preserve">See also </w:t></w:r>${NOTE_ENDNOTE}<w:r><w:t>.</w:t></w:r></w:p>` +
      '</w:footnote></w:footnotes>',
  )
  entries['word/_rels/document.xml.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>' +
      '</Relationships>',
  )
  entries['[Content_Types].xml'] = strToU8(
    text('[Content_Types].xml').replace(
      '</Types>',
      '<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/></Types>',
    ),
  )
  entries['word/document.xml'] = strToU8(
    text('word/document.xml').replace(
      'Plain opening paragraph.</w:t></w:r>',
      'Plain opening paragraph.</w:t></w:r><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="1"/></w:r>',
    ),
  )
  return zipSync(entries)
}

describe('docs citations', () => {
  it('docs read lists plugin citations and docs apply keeps their codes', { timeout: 180_000 }, async () => {
    const dir = tempDir()
    const docx = join(dir, 'cited.docx')
    writeFileSync(docx, citationFixtureDocx())
    const was = fieldsOf(citationFixtureDocx())

    const read = await run(['docs', 'read', docx, '--fields', '--json'])
    expect(read.code, read.stderr).toBe(0)
    const listed = (read.json().detail.fields as Array<{ instr: string; result: string }>).filter(
      (f) => /^ADDIN /.test(f.instr),
    )
    expect(listed.map((f) => /^ADDIN (\S+)/.exec(f.instr)![1])).toEqual([
      'ZOTERO_ITEM',
      'EN.CITE',
      'ZOTERO_ITEM',
      'ZOTERO_BIBL',
      'ZOTERO_BIBL',
      'EN.REFLIST',
      'EN.REFLIST',
    ])
    expect(listed[1]!.result).toBe('(Doe 2020)')

    // an edit beside the citations and one inside a citation's result
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'findReplace', find: 'EndNote says', replace: 'EndNote now says' },
        { op: 'findReplace', find: 'Zotero says', replace: 'Zotero now says' },
        { op: 'findReplace', find: 'Roe R.', replace: 'Roe, R.' },
      ]),
    )
    const applied = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(applied.code, applied.stderr).toBe(0)
    const now = fieldsOf(new Uint8Array(readFileSync(docx)))
    expect(now.props).toEqual(was.props)
    expect(now.fields.map((f) => f.code)).toEqual(was.fields.map((f) => f.code))
    expect(now.fields.map((f) => f.result)).toEqual(
      was.fields.map((f) => f.result.replace('Roe R.', 'Roe, R.')),
    )

    // the same edits on a .gladdoc
    const glad = join(dir, 'cited.gladdoc')
    writeFileSync(docx, citationFixtureDocx())
    expect((await run(['convert', docx, glad, '--json'])).code).toBe(0)
    expect((await run(['docs', 'apply', glad, '--ops', ops, '--json'])).code).toBe(0)
    const back = fieldsOf(gladdocToDocx(unpackGladdoc(new Uint8Array(readFileSync(glad)))))
    expect(back).toEqual(now)
  })

  it('a note whose paragraph count changes keeps its citations through docx and .gladdoc', async () => {
    const dir = tempDir()
    const docx = join(dir, 'noted.docx')
    writeFileSync(docx, withCitationNote(citationFixtureDocx()))
    const notesOf = (bytes: Uint8Array) =>
      citationFields(strFromU8(unzipSync(bytes)['word/footnotes.xml']!))
    const was = notesOf(new Uint8Array(readFileSync(docx)))
    expect(was.map((f) => /^ ADDIN (\S+)/.exec(f.instr)![1])).toEqual(['ZOTERO_ITEM', 'EN.CITE'])
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'edit_note',
          id: '1',
          find: 'A comment between the sources.',
          replace: 'A new thought.\nA comment between the sources.',
        },
      ]),
    )
    const applied = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(applied.code, applied.stderr).toBe(0)
    const saved = new Uint8Array(readFileSync(docx))
    expect(strFromU8(unzipSync(saved)['word/footnotes.xml']!)).toContain('A new thought.')
    expect(notesOf(saved)).toEqual(was)

    const glad = join(dir, 'noted.gladdoc')
    expect((await run(['convert', docx, glad, '--json'])).code).toBe(0)
    expect(notesOf(gladdocToDocx(unpackGladdoc(new Uint8Array(readFileSync(glad)))))).toEqual(was)
  })

  it('docs check reports plugin citations once', async () => {
    const dir = tempDir()
    const docx = join(dir, 'cited.docx')
    writeFileSync(docx, citationFixtureDocx())
    const checked = await run(['docs', 'check', docx, '--json'])
    expect(checked.code, checked.stderr).toBe(0)
    const issues = (checked.json().detail.issues as Array<{ code: string; level: string; message: string }>).filter(
      (i) => i.code === 'plugin_citations',
    )
    expect(issues).toHaveLength(1)
    expect(issues[0]!.level).toBe('info')
    expect(issues[0]!.message).toContain('Zotero')
    expect(issues[0]!.message).toContain('EndNote')
  })
})
