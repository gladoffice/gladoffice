// SPDX-License-Identifier: Apache-2.0
// A PDF's Info on the command line (docs/spec/pdf-agent.md, Info; docs/spec/document-info.md,
// Agents): pdf apply's pdf_metadata_set and pdf read's detail.info.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, tempDir, writeMinimalPdf } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[]) => run([...argv, '--json'], { env })
const ops = (dir: string, list: unknown[]) => {
  const path = join(dir, 'ops.json')
  writeFileSync(path, JSON.stringify(list))
  return path
}

describe('pdf Info', () => {
  it('pdf apply sets the Info and pdf read reports it', async () => {
    const dir = tempDir()
    const file = writeMinimalPdf(join(dir, 'doc.pdf'), 'Hello', { title: 'Old', author: 'Someone' })
    const set = await cli([
      'pdf',
      'apply',
      file,
      '--ops',
      ops(dir, [
        {
          op: 'pdf_metadata_set',
          title: 'Harbour',
          authors: [{ name: 'Ada Lovelace' }, { name: 'Grace Hopper' }],
          description: 'Boats',
          keywords: ['sea', 'port'],
          language: ['fr-CA'],
        },
      ]),
    ])
    expect(set.code, set.stdout).toBe(0)
    const read = await cli(['pdf', 'read', file])
    expect(read.code, read.stdout).toBe(0)
    expect(read.json().detail.info).toEqual({
      title: 'Harbour',
      description: 'Boats',
      keywords: ['sea', 'port'],
      authors: [{ name: 'Ada Lovelace' }, { name: 'Grace Hopper' }],
      language: ['fr-CA'],
    })

    // "" and [] remove a field, the others stay; the same batch gives the same bytes
    const clear = ops(dir, [
      { op: 'pdf_metadata_set', keywords: [], description: '', language: [] },
    ])
    expect((await cli(['pdf', 'apply', file, '--ops', clear])).code).toBe(0)
    const once = readFileSync(file)
    expect((await cli(['pdf', 'read', file])).json().detail.info).toEqual({
      title: 'Harbour',
      authors: [{ name: 'Ada Lovelace' }, { name: 'Grace Hopper' }],
    })
    expect((await cli(['pdf', 'apply', file, '--ops', clear])).code).toBe(0)
    expect(readFileSync(file).equals(once)).toBe(true)

    // a field a PDF cannot hold is refused and the file stays as it was
    const refused = await cli([
      'pdf',
      'apply',
      file,
      '--ops',
      ops(dir, [{ op: 'pdf_metadata_set', license: 'MIT' }]),
    ])
    expect(refused.code).not.toBe(0)
    expect(refused.json().detail.failures[0]).toMatchObject({ index: 0, op: 'pdf_metadata_set' })
    expect(refused.stdout).toContain("a PDF's Info cannot hold it")
    expect(readFileSync(file).equals(once)).toBe(true)
  })
})
