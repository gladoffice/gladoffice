// SPDX-License-Identifier: Apache-2.0
// What stands around an equation, through `docs apply` (docs/spec/docs-source-roundtrip.md,
// Writer hygiene); every atom is covered in apps/docs/tests/atom-wrappers.test.ts.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const MATH =
  '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><m:r><m:t>E=mc</m:t></m:r></m:oMath>'
const REV = 'w:id="5" w:author="B" w:date="2026-01-01T00:00:00Z"'
const FIRST =
  `<w:r><w:t xml:space="preserve">Old </w:t></w:r><w:del ${REV}>${MATH}</w:del>` +
  `<w:r><w:t xml:space="preserve"> new </w:t></w:r><w:ins ${REV.replace('5', '6')}>${MATH}</w:ins>` +
  `<w:sdt><w:sdtPr><w:id w:val="4"/></w:sdtPr><w:sdtContent>${MATH}</w:sdtContent></w:sdt>`

describe('docs apply and what stands around an equation', () => {
  it('a tracked change and a content control stay, and acceptChanges and rejectChanges act on the equation', async () => {
    const dir = tempDir()
    const md = join(dir, 'in.md')
    writeFileSync(md, 'FIRST\n\nSecond.\n')
    const docx = join(dir, 'in.docx')
    expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
    const files = unzipSync(readFileSync(docx))
    files['word/document.xml'] = strToU8(
      strFromU8(files['word/document.xml']!).replace(
        /<w:r>(?:(?!<w:r>).)*?FIRST(?:(?!<\/w:r>).)*<\/w:r>/,
        FIRST,
      ),
    )
    writeFileSync(docx, zipSync(files))
    const apply = async (op: object) => {
      const ops = join(dir, 'ops.json')
      const out = join(dir, 'out.docx')
      writeFileSync(ops, JSON.stringify([op]))
      const r = await run(['docs', 'apply', docx, '--ops', ops, '--out', out, '--force'])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      return strFromU8(unzipSync(readFileSync(out))['word/document.xml']!)
    }
    expect(await apply({ op: 'deleteBlocks', target: { blockIndexes: [1] } })).toContain(FIRST)
    for (const op of ['acceptChanges', 'rejectChanges']) {
      const xml = await apply({ op, all: true })
      expect(xml).not.toMatch(/<w:(?:ins|del)\b/)
      expect(xml.split('<m:oMath').length - 1).toBe(2)
      expect(xml.indexOf('<m:oMath') < xml.indexOf(' new ')).toBe(op === 'rejectChanges')
    }
  })
})
