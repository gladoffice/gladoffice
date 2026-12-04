// SPDX-License-Identifier: Apache-2.0
// The drawing's Info from the command line (docs/spec/svg-editor.md, File format, Info, and
// AI: Outside agents): svg apply's setDocumentInfo and svg read.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { svgOpCatalog } from '../src/formats/svg'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

function writeOps(dir: string, ops: unknown[]) {
  const path = join(dir, 'ops.json')
  writeFileSync(path, JSON.stringify(ops))
  return path
}

async function blank(dir: string) {
  const file = join(dir, 'drawing.svg')
  const made = await cli(['svg', 'create', '--out', file, '--width', '100', '--height', '80'], dir)
  expect(made.code, made.stdout).toBe(0)
  return file
}

describe('svg Info', () => {
  it('svg apply setDocumentInfo sets the info and svg read shows it', async () => {
    const dir = tempDir()
    const file = await blank(dir)
    const ops = [
      { op: 'addRect', id: 'box', x: 0, y: 0, width: 10, height: 10 },
      {
        op: 'setDocumentInfo',
        title: 'Harbour',
        authors: [{ name: 'Ann Lee', role: 'illustrator' }],
        keywords: ['sea'],
        license: 'CC0-1.0',
        language: ['en'],
      },
    ]
    const r = await cli(['svg', 'apply', file, '--ops', writeOps(dir, ops)], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.info).toMatchObject({ title: 'Harbour', license: 'CC0-1.0' })
    const text = readFileSync(file, 'utf8')
    expect(text).not.toContain('"minor"')
    expect(text).toContain('<dc:title>Harbour</dc:title>')
    const read = await cli(['svg', 'read', file], dir)
    expect(read.json().detail.info).toEqual({
      title: 'Harbour',
      keywords: ['sea'],
      authors: [{ name: 'Ann Lee', role: 'illustrator' }],
      license: 'CC0-1.0',
      language: ['en'],
    })
    // "" and [] remove a field; the others stay
    const again = await cli(
      [
        'svg',
        'apply',
        file,
        '--ops',
        writeOps(dir, [{ op: 'setDocumentInfo', title: '', keywords: [] }]),
      ],
      dir,
    )
    expect(again.code, again.stdout).toBe(0)
    const after = await cli(['svg', 'read', file], dir)
    expect(after.json().detail.info).toEqual({
      authors: [{ name: 'Ann Lee', role: 'illustrator' }],
      license: 'CC0-1.0',
      language: ['en'],
    })
    // the guide lists it in the document group
    const catalog = svgOpCatalog()
    expect(catalog.groups.find((g) => g.name === 'document')?.ops).toContain('setDocumentInfo')
    const entry = catalog.ops.find((e) => e.op === 'setDocumentInfo')!
    expect(Object.keys(entry.schema!.properties!)).not.toContain('subject')
  }, 180_000) // five CLI runs, the first loading the editor's importer

  it('svg setDocumentInfo refuses an Office-only field', async () => {
    const dir = tempDir()
    const file = await blank(dir)
    const before = readFileSync(file)
    for (const op of [
      { op: 'setDocumentInfo', subject: 'Boats' },
      { op: 'setDocumentInfo', language: ['not a tag'] },
    ]) {
      const bad = await cli(['svg', 'apply', file, '--ops', writeOps(dir, [op])], dir)
      expect(bad.code).not.toBe(0)
      expect(bad.json().detail.failures[0]).toMatchObject({ index: 0, op: 'setDocumentInfo' })
    }
    expect(readFileSync(file).equals(before)).toBe(true)
  }, 180_000)
})
