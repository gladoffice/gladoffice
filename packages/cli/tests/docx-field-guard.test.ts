// SPDX-License-Identifier: Apache-2.0
// The save's field check through `docs apply` (docs/spec/docs-source-roundtrip.md, Every field
// written once): a save that would lose a field the editor does not model writes nothing.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const MERGEFIELD =
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> MERGEFIELD Surname </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>«Surname»</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'

describe('docs apply and fields the editor does not model', () => {
  it('a docs apply that would lose a field exits with a conversion error naming the part and the field', async () => {
    const dir = tempDir()
    const md = join(dir, 'letter.md')
    writeFileSync(md, '# Letter\n\nDear SURNAME,\n\nRegards.\n')
    const created = join(dir, 'created.docx')
    expect((await run(['create', '--type', 'docx', '--from', md, '--out', created])).code).toBe(0)
    const files = unzipSync(readFileSync(created))
    const xml = strFromU8(files['word/document.xml']!)
    expect(xml).toContain('SURNAME')
    files['word/document.xml'] = strToU8(
      xml.replace(/<w:r>(?:(?!<w:r>).)*?SURNAME(?:(?!<\/w:r>).)*<\/w:r>/, MERGEFIELD),
    )
    const docx = join(dir, 'letter.docx')
    writeFileSync(docx, zipSync(files))
    const before = readFileSync(docx)
    const ops = join(dir, 'ops.json')
    // block 1 is the paragraph holding the field; deleting it is refused like a loss
    writeFileSync(ops, JSON.stringify([{ op: 'deleteBlocks', target: { blockIndexes: [1] } }]))
    const r = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(3)
    const json = r.json()
    expect(json.message).toMatch(/would lose a field/)
    expect(json.message).toContain('word/document.xml')
    expect(json.message).toContain('MERGEFIELD Surname')
    expect(readFileSync(docx).equals(before)).toBe(true)
    // an edit that keeps the field saves
    writeFileSync(ops, JSON.stringify([{ op: 'deleteBlocks', target: { blockIndexes: [2] } }]))
    const kept = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(kept.code, kept.stdout + kept.stderr).toBe(0)
    expect(strFromU8(unzipSync(readFileSync(docx))['word/document.xml']!)).toContain(
      'MERGEFIELD Surname',
    )
  })
})
