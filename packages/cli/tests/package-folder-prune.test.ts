// SPDX-License-Identifier: Apache-2.0
// A folder save's cleanup (docs/spec/gladdoc.md, Write): a folder a removal emptied is looked
// at again, every folder down to it not followed, right before it is listed or removed.
import * as fs from 'node:fs'
import { join } from 'node:path'
import type { PackageFormat } from '@gladoffice/platform/package-entries'
import { describe, expect, it, vi } from 'vitest'
import { writePackageFolder } from '../src/package-folder'
import { tempDir } from './helpers'

/** after the first removal, `swap` runs once: another program changing the folder meanwhile */
const swap = vi.hoisted(() => ({ run: undefined as (() => void) | undefined }))

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  return {
    ...real,
    rmSync: (...args: Parameters<typeof real.rmSync>) => {
      real.rmSync(...args)
      const run = swap.run
      swap.run = undefined
      run?.()
    },
  }
})

const bytes = (text: string) => new TextEncoder().encode(text)
const everyFile: PackageFormat = {
  listedEntries: async ({ names }) => new Set(names),
  refuses: async () => undefined,
}

describe('folder save cleanup', () => {
  it.skipIf(process.platform === 'win32')(
    'a folder that became a link after the removals is never listed or removed through it',
    async () => {
      const dir = join(tempDir(), 'pkg')
      const mime = bytes('application/x-test')
      await writePackageFolder(
        dir,
        new Map([
          ['mimetype', mime],
          ['a/old/last.bin', bytes('x')],
          ['z/x.bin', bytes('y')],
        ]),
        undefined,
        everyFile,
      )
      // outside the package: an empty old/ a link would lead to
      const outside = join(tempDir(), 'outside')
      fs.mkdirSync(join(outside, 'old'), { recursive: true })
      swap.run = () => {
        fs.renameSync(join(dir, 'a'), join(dir, 'a-moved'))
        fs.symlinkSync(outside, join(dir, 'a'))
      }
      await expect(
        writePackageFolder(dir, new Map([['mimetype', mime]]), undefined, everyFile),
      ).rejects.toThrow(/is a link/)
      expect(fs.existsSync(join(outside, 'old'))).toBe(true)
    },
  )

  it.skipIf(process.platform === 'win32')(
    'a package folder that itself became a link is never cleaned up through it',
    async () => {
      const dir = join(tempDir(), 'pkg')
      const mime = bytes('application/x-test')
      await writePackageFolder(
        dir,
        new Map([
          ['mimetype', mime],
          ['a/old/last.bin', bytes('x')],
        ]),
        undefined,
        everyFile,
      )
      // outside the package: a real, empty a/old/ the link would lead to
      const outside = join(tempDir(), 'outside')
      fs.mkdirSync(join(outside, 'a', 'old'), { recursive: true })
      swap.run = () => {
        fs.renameSync(dir, `${dir}-moved`)
        fs.symlinkSync(outside, dir)
      }
      await expect(
        writePackageFolder(dir, new Map([['mimetype', mime]]), undefined, everyFile),
      ).rejects.toThrow(/is a link/)
      expect(fs.existsSync(join(outside, 'a', 'old'))).toBe(true)
    },
  )
})
