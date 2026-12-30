// SPDX-License-Identifier: Apache-2.0
// The save's field check through `docs apply` (docs/spec/docs-source-roundtrip.md, Every field
// written once): a save that would lose a field the editor does not model writes nothing.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { run, tempDir } from './helpers'

/** what the writer leaves out of the document part, as a fault of its would */
const fault = vi.hoisted(() => ({ loses: undefined as RegExp | undefined }))
vi.mock('@gladoffice/docx-engine', async (original) => {
  const engine = await original<typeof import('@gladoffice/docx-engine')>()
  return {
    ...engine,
    saveDocx: async (...args: Parameters<typeof engine.saveDocx>) => {
      const files = unzipSync(await engine.saveDocx(...args))
      const xml = strFromU8(files['word/document.xml']!)
      if (fault.loses) files['word/document.xml'] = strToU8(xml.replace(fault.loses, ''))
      return zipSync(files)
    },
  }
})

async function letter(dir: string, field: string): Promise<string> {
  const md = join(dir, 'letter.md')
  writeFileSync(md, '# Letter\n\nDear SURNAME,\n\nRegards.\n')
  const docx = join(dir, 'letter.docx')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
  const files = unzipSync(readFileSync(docx))
  const xml = strFromU8(files['word/document.xml']!)
  const whole = /<w:r>(?:(?!<w:r>).)*?SURNAME(?:(?!<\/w:r>).)*<\/w:r>/
  expect(xml).toMatch(whole)
  const plain = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
  files['word/document.xml'] = strToU8(
    xml.replace(whole, () => `${plain('Dear ')}${field}${plain(',')}`),
  )
  writeFileSync(docx, zipSync(files))
  return docx
}
const documentOf = (docx: string) => strFromU8(unzipSync(readFileSync(docx))['word/document.xml']!)

const MERGEFIELD =
  '<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> MERGEFIELD Surname </w:instrText></w:r>' +
  '<w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>«Surname»</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>'

describe('docs apply and fields the editor does not model', () => {
  it('a docs apply that would lose a field exits with a conversion error naming the part and the field', async () => {
    const dir = tempDir()
    const docx = await letter(dir, MERGEFIELD)
    const before = readFileSync(docx)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'deleteBlocks', target: { blockIndexes: [2] } }]))
    fault.loses = /<w:r><w:fldChar w:fldCharType="begin".*fldCharType="end"\/><\/w:r>/
    const r = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    fault.loses = undefined
    expect(r.code, r.stdout + r.stderr).toBe(3)
    const json = r.json()
    expect(json.message).toMatch(/would lose a field/)
    expect(json.message).toContain('word/document.xml')
    expect(json.message).toContain('MERGEFIELD Surname')
    expect(readFileSync(docx).equals(before)).toBe(true)
    // an edit that keeps the field saves
    const kept = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(kept.code, kept.stdout + kept.stderr).toBe(0)
    expect(documentOf(docx)).toContain('MERGEFIELD Surname')
    // and one that deletes its paragraph is no loss
    writeFileSync(ops, JSON.stringify([{ op: 'deleteBlocks', target: { blockIndexes: [1] } }]))
    const gone = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(gone.code, gone.stdout + gone.stderr).toBe(0)
    expect(documentOf(docx)).not.toContain('MERGEFIELD')
  })

  it('a field without a result is in the field list, not in the text', async () => {
    const dir = tempDir()
    const empty = MERGEFIELD.replace('<w:r><w:t>«Surname»</w:t></w:r>', '')
    const docx = await letter(dir, empty)
    const read = await run(['docs', 'read', docx, '--fields', '--json'])
    expect(read.code, read.stderr).toBe(0)
    expect(read.stdout).toContain('Dear ,')
    expect(read.stdout).not.toMatch(/«Surname»|\u200b|\\u200b/)
    expect(read.json().detail.fields).toMatchObject([{ instr: 'MERGEFIELD Surname', result: '' }])
    for (const format of ['md', 'html', 'txt']) {
      const out = join(dir, `out.${format}`)
      const made = await run(['convert', docx, '--to', format, '--out', out, '--json'])
      expect(made.code, made.stdout + made.stderr).toBe(0)
      const text = readFileSync(out, 'utf8')
      expect(text).toContain('Dear ')
      expect(text).not.toMatch(/\u200b|&#8203;/)
    }
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'findReplace', find: 'Dear', replace: 'Hello' }]))
    const r = await run(['docs', 'apply', docx, '--ops', ops, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(documentOf(docx)).toMatch(/Hello .*MERGEFIELD Surname.*>,</)
    expect(documentOf(docx)).not.toMatch(/[«»\u200b]/)
  })
})
