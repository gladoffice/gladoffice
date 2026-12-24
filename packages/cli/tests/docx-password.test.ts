// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-encrypted-files.md, CLI and MCP: an encrypted Office file opens with --password,
// an edit keeps its encryption, and a missing or wrong password is refused.
import { copyFileSync, readdirSync, readFileSync, readSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it, vi } from 'vitest'
import { decryptDocx, isEncryptedPackage } from '@gladoffice/docs-core/docx-crypto'
import { defaultRegistry } from '../src/cli'
import { readInput, withHeldInput } from '../src/fs'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { isEncryptedFile } from '../src/sniff'
import { findBrowser } from '../src/formats/diagrams'
import { run, tempDir } from './helpers'

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, readSync: vi.fn(fs.readSync), writeFileSync: vi.fn(fs.writeFileSync) }
})

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const FIXTURE = join(REPO, 'packages/docs-core/tests/fixtures/encrypted/agile.docx')
const PLAIN_DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')
// the fixtures' password, set before the product became GladOffice
const PASSWORD = 'GladOffice pässwörd 1'

const blockText = (res: Awaited<ReturnType<typeof run>>) =>
  (res.json().detail.items as { preview?: string; text?: string }[])
    .map((b) => b.preview ?? b.text ?? '')
    .join('\n')

describe('encrypted docx in the CLI', () => {
  it('docs read and apply open an encrypted docx with --password and keep it encrypted', async () => {
    const dir = tempDir()
    const doc = join(dir, 'secret.docx')
    copyFileSync(FIXTURE, doc)
    const read = await run(['docs', 'read', doc, '--password', PASSWORD, '--json'])
    expect(read.code, read.stdout + read.stderr).toBe(0)
    expect(read.json().detail.blocks).toBeGreaterThan(0)

    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'insertContent', html: '<p>Added by the CLI.</p>', afterBlockIndex: 0 },
      ]),
    )
    const applied = await run([
      'docs',
      'apply',
      doc,
      '--ops',
      ops,
      '--password',
      PASSWORD,
      '--json',
    ])
    expect(applied.code, applied.stdout + applied.stderr).toBe(0)
    const saved = new Uint8Array(readFileSync(doc))
    expect(isEncryptedPackage(saved)).toBe(true)
    // the saved file reopens with the same password, here and in the Docs app's decryptor
    expect((await decryptDocx(saved, PASSWORD)).plain.length).toBeGreaterThan(0)
    const again = await run(['docs', 'read', doc, '--password', PASSWORD, '--json'])
    expect(blockText(again)).toContain('Added by the CLI.')
  })

  it('an encrypted docx without --password or with a wrong one is refused', async () => {
    const locked = await run(['docs', 'read', FIXTURE, '--json'])
    expect(locked.code).toBe(1)
    expect(locked.json()).toMatchObject({ code: 'missing_argument' })
    expect(locked.json().suggestion).toContain('--password')
    const wrong = await run(['docs', 'read', FIXTURE, '--password', 'nope', '--json'])
    expect(wrong.code).toBe(1)
    expect(wrong.json().code).toBe('invalid_argument')
  })

  it('converts an encrypted docx with --password', async () => {
    const dir = tempDir()
    const out = join(dir, 'secret.md')
    const res = await run([
      'convert',
      FIXTURE,
      '--to',
      'md',
      '--out',
      out,
      '--password',
      PASSWORD,
      '--json',
    ])
    expect(res.code, res.stdout + res.stderr).toBe(0)
    expect(readFileSync(out, 'utf8').trim().length).toBeGreaterThan(0)
    const info = await run(['info', FIXTURE, '--password', PASSWORD, '--json'])
    expect(info.code, info.stdout + info.stderr).toBe(0)
  })

  it('a decrypted input is held for its own request only, never for a concurrent one', async () => {
    const path = join(tempDir(), 'secret.docx')
    writeFileSync(path, 'on disk')
    const text = (bytes: Uint8Array) => Buffer.from(bytes).toString()
    let release!: () => void
    const gate = new Promise<void>((resolve) => (release = resolve))
    const held = withHeldInput(path, Buffer.from('decrypted'), async () => {
      await gate
      return text(readInput(path))
    })
    // another request running meanwhile reads the file as it is
    expect(text(readInput(path))).toBe('on disk')
    release()
    expect(await held).toBe('decrypted')
  })

  it('export --to md takes --password for an encrypted docx', async () => {
    const out = join(tempDir(), 'secret.md')
    const res = await run([
      'export',
      FIXTURE,
      '--to',
      'md',
      '--out',
      out,
      '--password',
      PASSWORD,
      '--json',
    ])
    expect(res.code, res.stdout + res.stderr).toBe(0)
    expect(readFileSync(out, 'utf8').trim().length).toBeGreaterThan(0)
  })

  it('export --to png (the render route) takes --password for an encrypted docx', async () => {
    const out = join(tempDir(), 'pages')
    const res = await run([
      'export',
      FIXTURE,
      '--to',
      'png',
      '--out',
      out,
      '--password',
      PASSWORD,
      '--json',
    ])
    // the pages need a local Chrome; without one the answer is unavailable, never a refused option
    if (findBrowser()) expect(res.code, res.stdout + res.stderr).toBe(0)
    else expect(res.json().code).toBe('unavailable')
  })

  it('MCP docs_check takes password for an encrypted docx', async () => {
    const ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry(true) })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'test', version: '0' })
    await client.connect(b)
    try {
      const r = (await client.callTool({
        name: 'docs_check',
        arguments: { file: FIXTURE, password: PASSWORD },
      })) as { isError?: boolean; content: { text: string }[] }
      expect(r.isError, r.content[0]?.text).not.toBe(true)
    } finally {
      await client.close()
      await disposeContext(ctx)
    }
  })

  it('telling an encrypted docx from a ZIP reads only the first 8 bytes of a ZIP', () => {
    const reads = vi.mocked(readSync)
    reads.mockClear()
    expect(isEncryptedFile(PLAIN_DOCX)).toBe(false)
    const read = reads.mock.calls.reduce((sum, call) => sum + ((call as unknown[])[3] as number), 0)
    expect(read).toBeLessThanOrEqual(8)
    expect(isEncryptedFile(FIXTURE)).toBe(true)
  })
})

describe('encrypted workbooks and decks in the CLI', () => {
  const FIXTURES = join(REPO, 'fixtures')
  /** a file of `fixtures` encrypted under PASSWORD, in the container of the encrypted docx */
  async function locked(dir: string, fixture: string, name: string) {
    const path = join(dir, name)
    const { encrypt } = await decryptDocx(new Uint8Array(readFileSync(FIXTURE)), PASSWORD)
    writeFileSync(path, await encrypt(new Uint8Array(readFileSync(join(FIXTURES, fixture)))))
    return path
  }
  const workbook = (dir: string, name = 'secret.xlsx') =>
    locked(dir, 'sheets/08-formulas-basic-shared.xlsx', name)
  const deck = (dir: string) => locked(dir, 'slides/01-masters-layouts.pptx', 'secret.pptx')
  const ok = async (...argv: string[]) => {
    const r = await run([...argv, '--password', PASSWORD, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    return r.json()
  }
  const stillLocked = async (path: string) => {
    const saved = new Uint8Array(readFileSync(path))
    expect(isEncryptedPackage(saved)).toBe(true)
    expect((await decryptDocx(saved, PASSWORD)).plain.length).toBeGreaterThan(0)
  }

  it('sheet read, check and apply open an encrypted xlsx with --password and keep it encrypted', async () => {
    const dir = tempDir()
    const book = await workbook(dir)
    await ok('sheet', 'read', book, '--stats')
    await ok('sheet', 'check', book)
    const cells = join(dir, 'cells.json')
    writeFileSync(
      cells,
      JSON.stringify([
        { cell: 'Z1', value: 4 },
        { cell: 'Z2', formula: 'Z1*2' },
      ]),
    )
    expect((await ok('sheet', 'apply', book, '--cells', cells)).warnings).toBeUndefined()
    await stillLocked(book)
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        { op: 'setFormula', address: 'Z3', formula: '=NOSUCH!A1' },
        { op: 'setDocumentInfo', title: 'Kept secret' },
      ]),
    )
    const copy = join(dir, 'copy.xlsx')
    const applied = await ok('sheet', 'apply', book, '--ops', ops, '--out', copy)
    expect(applied.detail.info.title).toBe('Kept secret')
    // the engine's report is on the file as written, not on the one read
    expect(applied.warnings.map((w: { code: string }) => w.code)).toContain('formula_error')
    await stillLocked(copy)
    const read = await ok('sheet', 'read', copy, '--range', 'Z1:Z3')
    expect(read.detail.formulas).toEqual({ Z2: '=Z1*2', Z3: '=NOSUCH!A1' })
    expect(read.detail.rows[0]).toEqual([4])
  })

  it('slides read, audit and apply open an encrypted pptx with --password and keep it encrypted', async () => {
    const dir = tempDir()
    const path = await deck(dir)
    const before = (await ok('slides', 'read', path)).detail.slides
    await ok('slides', 'audit', path)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'duplicateSlide', target: { slide: 0 } }]))
    await ok('slides', 'apply', path, '--ops', ops)
    await stillLocked(path)
    expect((await ok('slides', 'read', path)).detail.slides).toBe(before + 1)
    const spec = join(dir, 'page.json')
    writeFileSync(
      spec,
      JSON.stringify({
        elements: [
          { type: 'text', paragraphs: [{ runs: [{ text: 'New' }] }], x: 80, y: 80, w: 400, h: 80 },
        ],
      }),
    )
    await ok('slides', 'replace', path, '--slide', '0', '--spec', spec)
    await stillLocked(path)
  })

  it('info and convert read an encrypted xlsx, xlsm and pptx with --password', async () => {
    const dir = tempDir()
    const book = await workbook(dir)
    expect((await ok('info', book)).detail.sheets.length).toBeGreaterThan(0)
    const path = await deck(dir)
    expect((await ok('info', path)).detail.slides).toBeGreaterThan(0)
    await ok('convert', book, '--to', 'csv', '--out', join(dir, 'book.csv'))
    expect(readFileSync(join(dir, 'book.csv'), 'utf8').trim()).not.toBe('')
    await ok(
      'convert',
      await workbook(dir, 'macro.xlsm'),
      '--to',
      'csv',
      '--out',
      join(dir, 'm.csv'),
    )
    expect(readFileSync(join(dir, 'm.csv'), 'utf8')).toBe(
      readFileSync(join(dir, 'book.csv'), 'utf8'),
    )
    // a converted file has no password
    await ok('convert', book, '--to', 'gladsheet', '--out', join(dir, 'book.gladsheet'))
    expect((await run(['sheet', 'read', join(dir, 'book.gladsheet'), '--json'])).code).toBe(0)
    await ok('convert', path, '--to', 'glad', '--out', join(dir, 'deck.glad'))
    expect((await run(['design', 'read', join(dir, 'deck.glad'), '--json'])).code).toBe(0)
  })

  it.skipIf(!findBrowser())(
    'render and convert --to pdf draw an encrypted xlsx and pptx, with no decrypted copy on disk',
    async () => {
      const dir = tempDir()
      const temp = tempDir()
      const files = [await workbook(dir), await deck(dir)]
      const wrote = vi.mocked(writeFileSync)
      wrote.mockClear()
      vi.stubEnv('TMPDIR', temp)
      try {
        for (const file of files) {
          const drawn = await ok('render', file, '--out', join(dir, 'pages'))
          expect(drawn.detail.files.length).toBeGreaterThan(0)
          await ok('convert', file, '--to', 'pdf', '--out', `${file}.pdf`)
          expect(readFileSync(`${file}.pdf`).subarray(0, 5).toString()).toBe('%PDF-')
        }
      } finally {
        vi.unstubAllEnvs()
      }
      const packages = wrote.mock.calls.filter(
        ([, data]) => typeof data !== 'string' && Buffer.from(data as Uint8Array)[0] === 0x50,
      )
      expect(packages.map(([path]) => path)).toEqual([])
      expect(readdirSync(temp)).toEqual([])
    },
    180_000,
  )

  it('an encrypted xlsx or pptx without --password, with a wrong one or named as the other is refused', async () => {
    const dir = tempDir()
    const book = await workbook(dir)
    const path = await deck(dir)
    for (const argv of [
      ['sheet', 'read', book],
      ['slides', 'read', path],
      ['info', book],
      ['info', path],
    ]) {
      const none = (await run([...argv, '--json'])).json()
      expect(none, argv.join(' ')).toMatchObject({ code: 'missing_argument' })
      expect(none.suggestion).toContain('--password')
      const wrong = (await run([...argv, '--password', 'nope', '--json'])).json()
      expect(wrong, argv.join(' ')).toMatchObject({ code: 'invalid_argument' })
    }
    const misnamed = join(dir, 'deck.xlsx')
    copyFileSync(path, misnamed)
    const r = await run(['sheet', 'read', misnamed, '--password', PASSWORD, '--json'])
    expect(r.json()).toMatchObject({ code: 'invalid_file', detail: { found: 'pptx' } })
  })
})
