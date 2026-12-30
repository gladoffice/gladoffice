// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-native-clipboard.md: moveBlocks over the blocks of one content control.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { buildDocx } from '../../docx-engine/tests/helpers/build-docx'
import { run, tempDir } from './helpers'

it('docs apply moves the last block of a content control above its first and keeps the control', async () => {
  const dir = tempDir()
  const path = join(dir, 'control.docx')
  const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
  const bodyXml = `<w:sdt><w:sdtPr><w:id w:val="7"/></w:sdtPr><w:sdtContent>${p('One')}${p('Two')}</w:sdtContent></w:sdt>`
  writeFileSync(path, await buildDocx({ bodyXml }))
  const ops = join(dir, 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'moveBlocks', blockIndexes: [1], afterBlockIndex: -1 }]))
  const applied = await run(['docs', 'apply', path, '--ops', ops, '--json'])
  expect(applied.code, applied.stdout + applied.stderr).toBe(0)
  const xml = strFromU8(unzipSync(readFileSync(path))['word/document.xml']!)
  expect(
    [...xml.matchAll(/<\/?w:sdt>|<w:t[^>]*>[^<]*/g)].map(([m]) => m.replace(/<w:t[^>]*>/, '')),
  ).toEqual(['<w:sdt>', 'Two', 'One', '</w:sdt>'])
})
