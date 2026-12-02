// SPDX-License-Identifier: Apache-2.0
// The folder form of a package (docs/spec/gladdoc.md, Conventions shared with .glad).
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readPackageFolder, writePackageFolder } from '../src/package-folder'
import { tempDir } from './helpers'

const bytes = (text: string) => new TextEncoder().encode(text)

describe('package folders', () => {
  it('writes only changed files, removes stale entries and keeps dot-files', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const first = new Map([
      ['mimetype', bytes('application/vnd.gladoffice.document+zip')],
      ['body/a.gdt', bytes('one\n')],
      ['comments/c1.json', bytes('{}\n')],
    ])
    // the files in folders first, the top-level ones (a manifest) last
    expect((await writePackageFolder(dir, first)).written).toEqual([
      'body/a.gdt',
      'comments/c1.json',
      'mimetype',
    ])
    mkdirSync(join(dir, '.git'))
    writeFileSync(join(dir, '.git', 'HEAD'), 'ref\n')
    const kept = statSync(join(dir, 'mimetype')).mtimeMs

    const second = new Map([
      ['mimetype', first.get('mimetype')!],
      ['body/a.gdt', bytes('two\n')],
    ])
    const r = await writePackageFolder(dir, second)
    expect(r).toEqual({ written: ['body/a.gdt'], removed: ['comments/c1.json'] })
    expect(statSync(join(dir, 'mimetype')).mtimeMs).toBe(kept)
    expect(existsSync(join(dir, 'comments'))).toBe(false)
    expect(readFileSync(join(dir, '.git', 'HEAD'), 'utf-8')).toBe('ref\n')
    expect(readPackageFolder(dir)).toEqual(second)
  })

  it('refuses an entry name that leaves the folder', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await expect(writePackageFolder(dir, new Map([['../x', bytes('')]]))).rejects.toThrow(
      /unsafe package entry/,
    )
    expect(existsSync(dir)).toBe(false)
  })
})
