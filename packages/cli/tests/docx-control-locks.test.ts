// SPDX-License-Identifier: Apache-2.0
// `docs apply` keeps the locks of content controls through the editor's own rule
// (docs/spec/docs-word-fidelity.md, 16.1; every case in apps/docs/tests/control-locks.test.ts).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { run, tempDir } from './helpers'

it('docs apply names the lock that refuses an op, and findReplace does the other places', async () => {
  const dir = tempDir()
  const md = join(dir, 'in.md')
  writeFileSync(md, 'FIRST\n\nAcme too.\n')
  const docx = join(dir, 'in.docx')
  expect((await run(['create', '--type', 'docx', '--from', md, '--out', docx])).code).toBe(0)
  const files = unzipSync(readFileSync(docx))
  const locked =
    '<w:sdt><w:sdtPr><w:alias w:val="Client"/><w:id w:val="4"/><w:lock w:val="sdtContentLocked"/></w:sdtPr>' +
    '<w:sdtContent><w:r><w:t>Acme</w:t></w:r></w:sdtContent></w:sdt>'
  files['word/document.xml'] = strToU8(
    strFromU8(files['word/document.xml']!).replace(
      /<w:r>(?:(?!<w:r>).)*?FIRST(?:(?!<\/w:r>).)*<\/w:r>/,
      locked,
    ),
  )
  writeFileSync(docx, zipSync(files))
  const out = join(dir, 'out.docx')
  const apply = (op: object) => {
    writeFileSync(join(dir, 'ops.json'), JSON.stringify([op]))
    return run(['docs', 'apply', docx, '--ops', join(dir, 'ops.json'), '--out', out, '--force'])
  }
  const refused = await apply({ op: 'deleteBlocks', target: { blockIndexes: [0] } })
  expect(refused.code).not.toBe(0)
  expect(refused.stdout + refused.stderr).toMatch(/content control \W*"Client\W*" is locked/)
  const replaced = await apply({ op: 'findReplace', find: 'Acme', replace: 'Zed' })
  expect(replaced.code, replaced.stdout + replaced.stderr).toBe(0)
  expect(replaced.stdout).toContain('1 match(es) stay in locked content controls')
  const xml = strFromU8(unzipSync(readFileSync(out))['word/document.xml']!)
  expect(xml).toContain(locked)
  expect(xml).toContain('Zed too.')
  // every match locked: found, but not replaced
  const target = { blockIndexes: [0] }
  const none = await apply({ op: 'findReplace', find: 'Acme', replace: 'Zed', target })
  expect(none.stdout + none.stderr).toContain('1 match(es) stay in locked content controls')
})
