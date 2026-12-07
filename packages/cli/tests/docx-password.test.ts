// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-encrypted-files.md, CLI and MCP: an encrypted .docx opens with --password,
// an edit keeps its encryption, and a missing or wrong password is refused.
import { copyFileSync, readFileSync, readSync, writeFileSync } from 'node:fs'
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
  return { ...fs, readSync: vi.fn(fs.readSync) }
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
