// SPDX-License-Identifier: Apache-2.0
// A package folder's file is read through one open handle (docs/format/gladaudio.md, The
// package): a file swapped for a FIFO, or grown, after it was looked at never hangs the CLI or
// gives more than the cap.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

/** the paths that were a small regular file when they were looked at */
const looked = vi.hoisted(() => ({ paths: new Set<string>() }))
vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>()
  const lstatSync = ((path: string, ...rest: unknown[]) =>
    looked.paths.has(String(path))
      ? { isFile: () => true, isSymbolicLink: () => false, isDirectory: () => false, size: 36 }
      : (real.lstatSync as (...a: unknown[]) => unknown)(path, ...rest)) as typeof real.lstatSync
  return { ...real, default: { ...real, lstatSync }, lstatSync }
})

const { nodeDirectory } = await import('../src/node-directory')

afterEach(() => looked.paths.clear())

describe('a package folder read through one open handle', () => {
  it.skipIf(process.platform === 'win32')(
    'a mimetype swapped for a FIFO after it was looked at is refused, and nothing waits on it',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'glad-fifo-'))
      execFileSync('mkfifo', [join(dir, 'mimetype')])
      looked.paths.add(join(dir, 'mimetype'))
      await expect(nodeDirectory(dir).read('mimetype', 4096)).rejects.toThrow(/not a file/)
      rmSync(dir, { recursive: true })
    },
    10_000,
  )

  it('a mimetype grown past the cap after it was looked at is refused, never read whole', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'glad-grown-'))
    writeFileSync(join(dir, 'mimetype'), 'application/vnd.gladoffice.audio+zip' + ' '.repeat(8192))
    looked.paths.add(join(dir, 'mimetype'))
    await expect(nodeDirectory(dir).read('mimetype', 4096)).rejects.toThrow(/larger than/)
    rmSync(dir, { recursive: true })
  })
})
