// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import { flagString, parseArgs } from '../src/args'
import { resolveOutput } from '../src/fs'
import { EXIT } from '../src/result'
import { run } from './helpers'

const FIXTURES = resolve(__dirname, '../../../fixtures')

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

it('an Office file is never written under the name of another kind', async () => {
  const dir = tempDir('gladoffice-kind-')
  const docx = join(FIXTURES, 'docs/02-lists.docx')
  const ops = join(dir, 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'setDocumentInfo', title: 'New' }]))
  const table = join(dir, 'book.csv')
  writeFileSync(table, 'a,b\n1,2\n')
  const files = {
    docs: docx,
    sheet: join(dir, 'book.xlsx'),
    slides: join(FIXTURES, 'slides/01-masters-layouts.pptx'),
  }
  expect((await run(['convert', table, files.sheet])).code).toBe(0)
  for (const [command, file] of Object.entries(files)) {
    for (const ext of ['pdf', 'csv', 'txt', 'glad']) {
      const out = join(dir, `x.${ext}`)
      for (const argv of [
        [command, 'apply', file, '--ops', ops],
        ['clean', file, '--remove', 'all'],
      ]) {
        const r = await run([...argv, '--out', out, '--json'])
        expect(r.code, `${argv[0]} ${ext}`).toBe(1)
        expect(r.json()).toMatchObject({ code: 'invalid_argument' })
      }
      expect(existsSync(out)).toBe(false)
    }
  }
  const template = join(dir, 'letter.dotx')
  copyFileSync(docx, template)
  // the package's type stays the input's, so a template or macro name is only the same kind's
  for (const [from, name, code] of [
    [docx, 'x.docx', 0],
    [docx, 'x.gladdoc', 0],
    [template, 'y.dotx', 0],
    [docx, 'x.dotx', 1],
    [docx, 'x.docm', 1],
    [template, 'y.docx', 1],
  ] as const) {
    const out = join(dir, name)
    const r = await run(['docs', 'apply', from, '--ops', ops, '--out', out, '--json'])
    expect(r.code, name).toBe(code)
    expect(existsSync(out)).toBe(code === 0)
    if (code) expect(r.json().suggestion).toContain('gladoffice convert')
  }
})

describe('resolveOutput', () => {
  it('refuses an empty --out rather than falling back onto the input file', () => {
    const dir = tempDir('gladoffice-out-')
    const input = join(dir, 'deck.pptx')
    writeFileSync(input, 'source')
    const ctx = { cwd: dir, env: { ...process.env, GLADOFFICE_ALLOWED_ROOTS: '' } }
    // `--out=` is an empty value, not an absent flag
    const args = parseArgs(['slides', 'apply', 'deck.pptx', '--ops', 'ops.json', '--out='])
    const out = flagString(args, 'out')
    expect(out).toBe('')
    // the fallback is the input file, so accepting '' would overwrite the source
    let err: unknown
    try {
      resolveOutput(out, ctx, { fallback: input })
    } catch (e) {
      err = e
    }
    expect(err).toMatchObject({ exitCode: EXIT.usage, code: 'missing_argument' })
    expect((err as Error).message).toMatch(/missing --out <path>/)
    // no command writes to standard output: `-` would become a file of that name
    expect(() => resolveOutput('-', ctx, { fallback: input })).toThrow(/needs a file name/)
    // an absent --out still edits in place, and a real one still redirects
    expect(resolveOutput(undefined, ctx, { fallback: input })).toBe(input)
    expect(resolveOutput('out.pptx', ctx, { fallback: input })).toBe(join(dir, 'out.pptx'))
  })
})

// Windows ignores a folder's mode, and root writes anywhere
it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
  'an output in a read-only folder is refused by its own name, not a temporary one',
  async () => {
    const dir = tempDir('gladoffice-readonly-')
    const csv = join(dir, 'a.csv')
    writeFileSync(csv, 'a,b\n1,2\n')
    const folder = join(dir, 'locked')
    mkdirSync(folder)
    chmodSync(folder, 0o555)
    try {
      for (const out of [join(folder, 'a.xlsx'), join(folder, 'new', 'a.xlsx')]) {
        const r = await run(['convert', csv, '--to', 'xlsx', '--out', out, '--json'])
        expect(r.code).toBe(EXIT.file)
        expect(r.json()).toMatchObject({ code: 'not_writable' })
        expect(r.json().message).toContain(out)
        expect(r.json().message).not.toContain('.tmp')
      }
    } finally {
      chmodSync(folder, 0o755)
    }
  },
)
