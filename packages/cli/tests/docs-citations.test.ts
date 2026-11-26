// SPDX-License-Identifier: Apache-2.0
// Reference-manager citations through the CLI (docs/spec/docs-citation-fields.md).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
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

describe('docs citations', () => {
  it('docs read lists plugin citations and docs apply keeps their codes', async () => {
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
