// SPDX-License-Identifier: Apache-2.0
// The folder form of a package (docs/spec/gladdoc.md, Conventions shared with .glad).
import { existsSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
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
    expect((await writePackageFolder(dir, first)).written).toEqual([...first.keys()])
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

  it.skipIf(process.platform === 'win32')(
    'never writes through a folder of the package that is a link out of it',
    async () => {
      const root = tempDir()
      const dir = join(root, 'doc.gladdoc')
      const outside = join(root, 'outside')
      mkdirSync(outside)
      writeFileSync(join(outside, 'a.png'), 'theirs')
      await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))
      symlinkSync(outside, join(dir, 'media'))
      await expect(
        writePackageFolder(
          dir,
          new Map([
            ['mimetype', bytes('m')],
            ['media/a.png', bytes('ours')],
          ]),
        ),
      ).rejects.toThrow(/link/)
      expect(readFileSync(join(outside, 'a.png'), 'utf-8')).toBe('theirs')
    },
  )

  it('reads a folder only within the ZIP form limits', () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    mkdirSync(dir)
    writeFileSync(join(dir, 'mimetype'), 'm')
    writeFileSync(join(dir, 'backup.bin'), new Uint8Array(4096))
    const limits = { maxParts: 10, maxPartBytes: 1024, maxTotalBytes: 8192 }
    expect(() => readPackageFolder(dir, limits)).toThrow(/1024/)
    writeFileSync(join(dir, 'backup.bin'), new Uint8Array(1000))
    writeFileSync(join(dir, 'more.bin'), new Uint8Array(1000))
    expect(() => readPackageFolder(dir, { ...limits, maxTotalBytes: 1500 })).toThrow(/1500/)
    expect(readPackageFolder(dir, limits).size).toBe(3)
  })
})
