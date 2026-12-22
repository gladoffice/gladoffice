// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, afterAll } from 'vitest'
import { flagString, parseArgs } from '../src/args'
import { resolveOutput } from '../src/fs'
import { EXIT } from '../src/result'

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
