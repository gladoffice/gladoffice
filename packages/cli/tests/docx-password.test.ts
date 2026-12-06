// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-encrypted-files.md, CLI and MCP: an encrypted .docx opens with --password,
// an edit keeps its encryption, and a missing or wrong password is refused.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { decryptDocx, isEncryptedPackage } from '@gladoffice/docs-core/docx-crypto'
import { run, tempDir } from './helpers'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const FIXTURE = join(REPO, 'packages/docs-core/tests/fixtures/encrypted/agile.docx')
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
})
