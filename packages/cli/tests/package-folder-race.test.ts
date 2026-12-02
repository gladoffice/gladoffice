// SPDX-License-Identifier: Apache-2.0
// The folder form when the folder changes while it is read or written (docs/spec/gladdoc.md,
// Conventions shared with .glad): a folder swapped for a link after the checks never sends a
// read or a write outside the package.
import * as fs from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readPackageFolder, writePackageFolder } from '../src/package-folder'
import { tempDir } from './helpers'

/** Runs once after the next listing of a folder whose path ends with `suffix`. */
let after: { suffix: string; run: () => void } | undefined

vi.mock('node:fs', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs')>()
  const readdirSync = ((path: fs.PathLike, options?: unknown) => {
    const out = (real.readdirSync as (p: fs.PathLike, o?: unknown) => unknown)(path, options)
    const hook = after
    if (hook && String(path).endsWith(hook.suffix)) {
      after = undefined
      hook.run()
    }
    return out
  }) as typeof real.readdirSync
  return { ...real, default: { ...real, readdirSync }, readdirSync }
})

const bytes = (text: string) => new TextEncoder().encode(text)

/** `dir/media` replaced by a link to a folder outside the package. */
function swapMediaForLink(dir: string, outside: string): void {
  fs.renameSync(join(dir, 'media'), join(dir, 'media-old'))
  fs.symlinkSync(outside, join(dir, 'media'))
}

afterEach(() => {
  after = undefined
})

describe.skipIf(process.platform === 'win32')('package folders that change underway', () => {
  it('a folder swapped for a link after the walk is never read through', () => {
    const root = tempDir()
    const dir = join(root, 'doc.gladdoc')
    const outside = join(root, 'outside')
    fs.mkdirSync(join(dir, 'media'), { recursive: true })
    fs.mkdirSync(outside)
    fs.writeFileSync(join(dir, 'mimetype'), 'm')
    fs.writeFileSync(join(dir, 'media', 'a.png'), 'ours')
    fs.writeFileSync(join(outside, 'a.png'), 'secret')
    after = { suffix: 'media', run: () => swapMediaForLink(dir, outside) }
    let read: Map<string, Uint8Array> | undefined
    try {
      read = readPackageFolder(dir)
    } catch {
      // refused: as good as reading only the package's own bytes
    }
    if (read) expect(new TextDecoder().decode(read.get('media/a.png'))).not.toBe('secret')
    expect(read).toBeUndefined()
  })

  it('a folder swapped for a link after the checks is never written through', async () => {
    const root = tempDir()
    const dir = join(root, 'doc.gladdoc')
    const outside = join(root, 'outside')
    fs.mkdirSync(outside)
    fs.writeFileSync(join(outside, 'a.png'), 'theirs')
    // the same bytes as the package's b.png, so reading it through the link alone fails nothing
    fs.writeFileSync(join(outside, 'b.png'), 'b')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['media/b.png', bytes('b')],
      ]),
    )
    // the swap lands while the write reads the old package, after its link checks
    after = { suffix: 'media', run: () => swapMediaForLink(dir, outside) }
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['media/a.png', bytes('ours')],
          ['media/b.png', bytes('b')],
        ]),
      ),
    ).rejects.toThrow()
    expect(fs.readFileSync(join(outside, 'a.png'), 'utf-8')).toBe('theirs')
  })
})
