// SPDX-License-Identifier: Apache-2.0
// Document properties › Info from the command line (docs/spec/document-info.md, CLI and MCP):
// `detail.info` of docs, sheet, slides and design read, and the setDocumentInfo op of their apply.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { createDocument } from '@gladoffice/artboard/utils/factory'
import { readDocInfo } from '@gladoffice/ooxml-repair/doc-info'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'

const FIXTURES = resolve(__dirname, '../../ooxml-repair/tests/fixtures')

/** the hidden-data fixtures' Info (core.xml and app.xml) */
const SECRET = {
  title: 'Secret plan',
  keywords: ['merger'],
  authors: [{ name: 'Jane Doe' }],
  subject: 'Takeover',
  company: 'Acme Corp',
}

const OFFICE = [
  ['docs', 'docx'],
  ['sheet', 'xlsx'],
  ['slides', 'pptx'],
] as const

/** a copy of the hidden-data fixture of this kind */
function fixture(dir: string, ext: string): string {
  const path = join(dir, `file.${ext}`)
  copyFileSync(join(FIXTURES, `hidden-data.${ext}`), path)
  return path
}

async function design(dir: string, info?: Record<string, unknown>): Promise<string> {
  const doc = {
    ...createDocument({ name: 'Poster', width: 400, height: 300 }),
    ...(info ? { info } : {}),
  }
  return writeGladFile(join(dir, 'poster.glad'), doc)
}

function opsFile(dir: string, ops: unknown[]): string {
  const path = join(dir, `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(path, JSON.stringify(ops))
  return path
}

it('read reports the Info of docx, xlsx, pptx and .glad', async () => {
  const dir = tempDir()
  for (const [command, ext] of OFFICE) {
    const r = await run([command, 'read', fixture(dir, ext), '--json'])
    expect(r.code, `${command}: ${r.stdout}`).toBe(0)
    expect(r.json().detail.info, command).toEqual(SECRET)
  }
  const glad = await run([
    'design',
    'read',
    await design(dir, { title: 'Poster', authors: [{ name: 'Ann', role: 'illustrator' }] }),
    '--json',
  ])
  expect(glad.code, glad.stdout).toBe(0)
  expect(glad.json().detail.info).toEqual({
    title: 'Poster',
    authors: [{ name: 'Ann', role: 'illustrator' }],
  })
  const bare = await run(['design', 'read', await design(tempDir()), '--json'])
  expect(bare.json().detail.info).toEqual({})
}, 180_000)

it('setDocumentInfo writes the Info and leaves the other fields', async () => {
  const dir = tempDir()
  const set = {
    op: 'setDocumentInfo',
    title: 'Open plan',
    keywords: [],
    category: 'Plans',
    language: ['de-CH', 'en'],
  }
  // Office keeps the primary language only
  const expected = {
    title: 'Open plan',
    authors: [{ name: 'Jane Doe' }],
    language: ['de-CH'],
    subject: 'Takeover',
    category: 'Plans',
    company: 'Acme Corp',
  }
  for (const [command, ext] of OFFICE) {
    const path = fixture(dir, ext)
    // a batch of setDocumentInfo alone still writes the file
    const r = await run([command, 'apply', path, '--ops', opsFile(dir, [set]), '--json'])
    expect(r.code, `${command}: ${r.stdout}`).toBe(0)
    expect(readDocInfo(new Uint8Array(readFileSync(path))), command).toEqual(expected)
    // and read gives it back
    const read = await run([command, 'read', path, '--json'])
    expect(read.json().detail.info, command).toEqual(expected)
    // an unknown field or a value that is not a string is refused, and nothing is written
    for (const bad of [
      { op: 'setDocumentInfo', titel: 'x' },
      { op: 'setDocumentInfo', title: 3 },
      { op: 'setDocumentInfo', author: 'Ann' },
      { op: 'setDocumentInfo', authors: 'Ann' },
      { op: 'setDocumentInfo', license: 'MIT OR' },
      { op: 'setDocumentInfo', language: 'en' },
    ]) {
      const before = readFileSync(path)
      const refused = await run([command, 'apply', path, '--ops', opsFile(dir, [bad]), '--json'])
      expect(refused.code, `${command}: ${JSON.stringify(bad)}`).toBe(1)
      expect(readFileSync(path).equals(before), command).toBe(true)
    }
  }
  const glad = await design(dir, { title: 'Poster', authors: [{ name: 'Ann' }], company: 'Acme' })
  const ops = [
    { op: 'setDocumentInfo', title: 'Big poster', company: '' },
    {
      op: 'setDocumentInfo',
      subject: 'Sale',
      license: 'CC-BY-4.0',
      source: 'https://example.org',
    },
  ]
  const r = await run(['design', 'apply', glad, '--ops', opsFile(dir, ops), '--json'])
  expect(r.code, r.stdout).toBe(0)
  expect((await readGladFile(glad)).info).toEqual({
    title: 'Big poster',
    authors: [{ name: 'Ann' }],
    license: 'CC-BY-4.0',
    source: 'https://example.org',
    subject: 'Sale',
  })
  const refused = await run([
    'design',
    'apply',
    glad,
    '--ops',
    opsFile(dir, [{ op: 'setDocumentInfo', authors: ['Ann'] }]),
    '--json',
  ])
  expect(refused.code, refused.stdout).toBe(1)
  // each domain's guide lists the op
  for (const domain of ['docs', 'sheets', 'slides', 'design']) {
    const guide = await run(['guide', domain, 'setDocumentInfo'])
    expect(guide.code, domain).toBe(0)
    expect(guide.stdout, domain).toContain('company')
  }
}, 300_000)

it('a .gladdoc and a .gladsheet keep the Info setDocumentInfo writes', async () => {
  const dir = tempDir()
  const set = {
    op: 'setDocumentInfo',
    title: 'Open plan',
    company: 'Beta Ltd',
    authors: [{ name: 'Jane Doe', role: 'editor' }],
    license: 'MIT',
    language: ['fr', 'en'],
  }
  for (const [command, ext, glad] of [
    ['docs', 'docx', 'gladdoc'],
    ['sheet', 'xlsx', 'gladsheet'],
  ] as const) {
    const path = join(dir, `file.${glad}`)
    const c = await run(['convert', fixture(dir, ext), path, '--json'])
    expect(c.code, c.stderr).toBe(0)
    // the conversion carries the file's Info
    expect((await run([command, 'read', path, '--json'])).json().detail.info, glad).toEqual(SECRET)
    const r = await run([command, 'apply', path, '--ops', opsFile(dir, [set]), '--json'])
    expect(r.code, `${glad}: ${r.stdout}`).toBe(0)
    // the git-friendly file keeps what Office cannot hold: roles, license, every language
    const { op: _, ...fields } = set
    const info = { ...SECRET, ...fields }
    expect((await run([command, 'read', path, '--json'])).json().detail.info, glad).toEqual(info)
    // and back to Office
    const back = join(dir, `back.${ext}`)
    expect((await run(['convert', path, back, '--json'])).code).toBe(0)
    const { license: __, ...office } = info
    expect(readDocInfo(new Uint8Array(readFileSync(back))), glad).toEqual({
      ...office,
      authors: [{ name: 'Jane Doe' }],
      language: ['fr'],
    })
  }
}, 300_000)

it("every domain's catalog lists the shared Info op", async () => {
  // the same entry (docs/spec/document-info.md, Agents): the fields a domain's file holds
  const domains = [
    ['docs', 'setDocumentInfo', 'company'],
    ['sheets', 'setDocumentInfo', 'company'],
    ['slides', 'setDocumentInfo', 'company'],
    ['design', 'setDocumentInfo', 'company'],
    ['svg', 'setDocumentInfo', 'licenseText'],
    ['image', 'setDocumentInfo', 'licenseText'],
    ['pdf', 'pdf_metadata_set', 'creator'],
  ] as const
  for (const [domain, op, field] of domains) {
    const guide = await run(['guide', domain, op])
    expect(guide.code, domain).toBe(0)
    expect(guide.stdout, domain).toContain('authors?: [{name, role?}]')
    expect(guide.stdout, domain).toContain(field)
  }
}, 300_000)
