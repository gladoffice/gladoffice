// SPDX-License-Identifier: Apache-2.0
// The folder form of a package (docs/spec/gladdoc.md, Conventions shared with .glad).
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { GLADDOC_MIMETYPE } from '@gladoffice/gladdoc/sniff'
import { GLAD_MIMETYPE } from '@gladoffice/platform/zip-head'
import { describe, expect, it } from 'vitest'
import { isGladFolder } from '../src/fs'
import { GLAD_LIMITS, readPackageFolder, writePackageFolder } from '../src/package-folder'
import { packageForm } from '../src/sniff'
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

  it('counts files against the limits it is given, not a fixed ceiling', async () => {
    // a .glad holds up to 20,000 parts: a folder `design unpack` wrote must open again
    const dir = join(tempDir(), 'big.glad')
    const many = new Map([['mimetype', bytes(GLAD_MIMETYPE)]])
    for (let i = 0; i < 10_001; i++) many.set(`media/${i}.txt`, bytes(''))
    await writePackageFolder(dir, many, GLAD_LIMITS)
    expect(readPackageFolder(dir, GLAD_LIMITS).size).toBe(10_002)
    expect(() => readPackageFolder(dir, { ...GLAD_LIMITS, maxParts: 10_000 })).toThrow(/10000/)
  }, 60_000)

  it('detects a package folder only by a small regular mimetype file', () => {
    const root = tempDir()
    const doc = join(root, 'a.gladdoc')
    mkdirSync(doc)
    writeFileSync(join(doc, 'mimetype'), GLADDOC_MIMETYPE)
    expect(packageForm(doc, 'gladdoc')).toBe('folder')
    // a large file named mimetype is not read whole to learn it is not one
    writeFileSync(join(doc, 'mimetype'), GLADDOC_MIMETYPE + ' '.repeat(4096))
    expect(packageForm(doc, 'gladdoc')).toBeUndefined()
    const glad = join(root, 'a.glad')
    mkdirSync(glad)
    writeFileSync(join(glad, 'mimetype'), GLAD_MIMETYPE + '\n')
    expect(isGladFolder(glad)).toBe(true)
    writeFileSync(join(glad, 'mimetype'), GLAD_MIMETYPE + 'x'.repeat(4096))
    expect(isGladFolder(glad)).toBe(false)
    if (process.platform === 'win32') return
    // a link named mimetype is not followed
    const real = join(root, 'real-mimetype')
    writeFileSync(real, GLAD_MIMETYPE)
    rmSync(join(glad, 'mimetype'))
    symlinkSync(real, join(glad, 'mimetype'))
    expect(isGladFolder(glad)).toBe(false)
  })
})
