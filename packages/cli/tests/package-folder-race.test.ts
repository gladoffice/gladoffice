// SPDX-License-Identifier: Apache-2.0
// The folder form when the folder changes while it is read or written (docs/spec/gladdoc.md,
// Conventions shared with .glad): a folder swapped for a link after the checks never sends a
// read or a write outside the package.
import { execFileSync } from 'node:child_process'
import * as fs from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readPackageFolder, writePackageFolder } from '../src/package-folder'
import { resolveInput } from '../src/fs'
import { assertOfficeInput, folderMimetype, packageForm } from '../src/sniff'
import type { PackageFormat } from '@gladoffice/platform/package-entries'
import { tempDir } from './helpers'

/** a previous manifest that lists every file the folder holds */
const everyFile: PackageFormat = {
  listedEntries: async ({ names }) => new Set(names),
  refuses: async () => undefined,
}

/** Runs once after the next listing of a folder whose path ends with `suffix`. */
let after: { suffix: string; run: () => void } | undefined
/** Runs once after the next `fstatSync` (a file growing once its size is known). */
let afterFstat: (() => void) | undefined
/** Runs once after the next `lstatSync` of a path ending with `suffix`. */
let afterLstat: { suffix: string; run: () => void } | undefined
/** Runs once after the next `statSync` of a path ending with `suffix`, past `skip` of them. */
let afterStat: { suffix: string; skip?: number; run: () => void } | undefined
/** Runs once after the next `renameSync` (a write put in place). */
let afterRename: (() => void) | undefined
/** Runs once before the next `mkdirSync` of a path ending with `suffix`. */
let beforeMkdir: { suffix: string; run: () => void } | undefined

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
  const fstatSync = ((fd: number, options?: unknown) => {
    const out = (real.fstatSync as (f: number, o?: unknown) => unknown)(fd, options)
    const hook = afterFstat
    afterFstat = undefined
    hook?.()
    return out
  }) as typeof real.fstatSync
  const lstatSync = ((path: fs.PathLike, options?: unknown) => {
    const out = (real.lstatSync as (p: fs.PathLike, o?: unknown) => unknown)(path, options)
    const hook = afterLstat
    if (hook && String(path).endsWith(hook.suffix)) {
      afterLstat = undefined
      hook.run()
    }
    return out
  }) as typeof real.lstatSync
  const statSync = ((path: fs.PathLike, options?: unknown) => {
    const out = (real.statSync as (p: fs.PathLike, o?: unknown) => unknown)(path, options)
    const hook = afterStat
    if (hook && String(path).endsWith(hook.suffix)) {
      if (hook.skip) hook.skip--
      else {
        afterStat = undefined
        hook.run()
      }
    }
    return out
  }) as typeof real.statSync
  const renameSync = ((from: fs.PathLike, to: fs.PathLike) => {
    real.renameSync(from, to)
    const hook = afterRename
    afterRename = undefined
    hook?.()
  }) as typeof real.renameSync
  const mkdirSync = ((path: fs.PathLike, options?: unknown) => {
    const hook = beforeMkdir
    if (hook && String(path).endsWith(hook.suffix)) {
      beforeMkdir = undefined
      hook.run()
    }
    return (real.mkdirSync as (p: fs.PathLike, o?: unknown) => unknown)(path, options)
  }) as typeof real.mkdirSync
  const own = { readdirSync, fstatSync, lstatSync, statSync, renameSync, mkdirSync }
  return { ...real, default: { ...real, ...own }, ...own }
})

/** `path` replaced by a FIFO, which a plain open waits on for a writer. */
function swapForFifo(path: string): void {
  fs.rmSync(path)
  execFileSync('mkfifo', [path])
}

const bytes = (text: string) => new TextEncoder().encode(text)

/** `dir/media` replaced by a link to a folder outside the package. */
function swapMediaForLink(dir: string, outside: string): void {
  fs.renameSync(join(dir, 'media'), join(dir, 'media-old'))
  fs.symlinkSync(outside, join(dir, 'media'))
}

afterEach(() => {
  after = undefined
  afterFstat = undefined
  afterLstat = undefined
  afterStat = undefined
  afterRename = undefined
  beforeMkdir = undefined
  delete process.env.GLADOFFICE_ALLOWED_ROOTS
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
        undefined,
        everyFile,
      ),
    ).rejects.toThrow()
    expect(fs.readFileSync(join(outside, 'a.png'), 'utf-8')).toBe('theirs')
  })

  it('a folder made a link after the read never gets folders made through it', async () => {
    const root = tempDir()
    const dir = join(root, 'doc.gladdoc')
    const outside = join(root, 'outside')
    fs.mkdirSync(outside)
    await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))
    // media/ appears as a link while the old package is listed, past the first link check
    after = { suffix: 'doc.gladdoc', run: () => fs.symlinkSync(outside, join(dir, 'media')) }
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m')],
          ['media/deep/a.png', bytes('ours')],
        ]),
        undefined,
        everyFile,
      ),
    ).rejects.toThrow(/link/)
    expect(fs.readdirSync(outside)).toEqual([])
  })

  it('a package root swapped for a link after the start is never written through', async () => {
    const root = tempDir()
    const dir = join(root, 'doc.gladdoc')
    const outside = join(root, 'outside')
    fs.mkdirSync(outside)
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['old.txt', bytes('o')],
      ]),
    )
    // the same files as the package's, so reading through the swapped root alone fails nothing
    fs.writeFileSync(join(outside, 'mimetype'), 'm')
    fs.writeFileSync(join(outside, 'old.txt'), 'o')
    // the whole folder is swapped while the save lists it
    after = {
      suffix: 'doc.gladdoc',
      run: () => {
        fs.renameSync(dir, `${dir}-moved`)
        fs.symlinkSync(outside, dir)
      },
    }
    await expect(
      writePackageFolder(
        dir,
        new Map([
          ['mimetype', bytes('m\n')],
          ['new.txt', bytes('ours')],
        ]),
        undefined,
        everyFile,
      ),
    ).rejects.toThrow()
    expect(fs.readdirSync(outside).sort()).toEqual(['mimetype', 'old.txt'])
    expect(fs.readFileSync(join(outside, 'mimetype'), 'utf-8')).toBe('m')
  })

  it('a manifest entry that is no longer a regular file is not removed', async () => {
    const root = tempDir()
    const dir = join(root, 'doc.gladdoc')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['old.txt', bytes('o')],
      ]),
    )
    // once the writes are done, old.txt became a link
    afterRename = () => {
      fs.rmSync(join(dir, 'old.txt'))
      fs.symlinkSync(join(root, 'elsewhere'), join(dir, 'old.txt'))
    }
    await writePackageFolder(dir, new Map([['mimetype', bytes('m\n')]]), undefined, everyFile)
    expect(fs.lstatSync(join(dir, 'old.txt')).isSymbolicLink()).toBe(true)
  })

  it('a folder that gained an entry after the listing is left, not removed', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(
      dir,
      new Map([
        ['mimetype', bytes('m')],
        ['old/a.txt', bytes('a')],
      ]),
    )
    after = { suffix: 'old', run: () => fs.writeFileSync(join(dir, 'old', 'new.txt'), 'theirs') }
    const r = await writePackageFolder(
      dir,
      new Map([['mimetype', bytes('m')]]),
      undefined,
      everyFile,
    )
    expect(r.removed).toEqual(['old/a.txt'])
    expect(fs.readFileSync(join(dir, 'old', 'new.txt'), 'utf-8')).toBe('theirs')
  })

  it('a file that grows while it is read is refused, never cut', () => {
    const root = tempDir()
    const dir = join(root, 'doc.gladdoc')
    fs.mkdirSync(dir)
    fs.writeFileSync(join(dir, 'mimetype'), 'm')
    afterFstat = () => fs.appendFileSync(join(dir, 'mimetype'), 'more')
    expect(() => readPackageFolder(dir)).toThrow(/changed while it was read/)
  })

  it('a file swapped for a FIFO is refused without waiting for a writer', () => {
    const root = tempDir()
    const dir = join(root, 'doc.gladdoc')
    fs.mkdirSync(join(dir, 'media'), { recursive: true })
    fs.writeFileSync(join(dir, 'mimetype'), 'm')
    fs.writeFileSync(join(dir, 'media', 'a.png'), 'ours')
    after = { suffix: 'media', run: () => swapForFifo(join(dir, 'media', 'a.png')) }
    expect(() => readPackageFolder(dir)).toThrow()
  })

  it('a mimetype swapped for a FIFO is not a package marker and never blocks', () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    fs.mkdirSync(dir)
    fs.writeFileSync(join(dir, 'mimetype'), 'application/vnd.gladoffice.document+zip')
    afterLstat = { suffix: 'mimetype', run: () => swapForFifo(join(dir, 'mimetype')) }
    expect(folderMimetype(dir)).toBeUndefined()
  })

  it('a package file swapped for a FIFO is sniffed without waiting for a writer', () => {
    const file = join(tempDir(), 'doc.gladdoc')
    fs.writeFileSync(file, 'PK\u0003\u0004 not much of a package')
    afterStat = { suffix: 'doc.gladdoc', run: () => swapForFifo(file) }
    expect(packageForm(file, 'gladdoc')).toBeUndefined()
  })

  it('an Office file swapped for a FIFO after its first bytes is read on, never opened again', () => {
    const file = join(tempDir(), 'deck.pptx')
    fs.writeFileSync(file, 'PK\u0003\u0004 not much of a package')
    // swapped once the sniffer holds the file open: the rest is read from that one handle
    afterFstat = () => swapForFifo(file)
    expect(() => assertOfficeInput(file, 'pptx')).toThrow(/cut off/)
  })

  it('a package folder whose parent becomes a link before the folder is made is not written', async () => {
    const root = tempDir()
    const allowed = join(root, 'allowed')
    const outside = join(root, 'outside')
    fs.mkdirSync(join(allowed, 'sub'), { recursive: true })
    fs.mkdirSync(outside)
    process.env.GLADOFFICE_ALLOWED_ROOTS = allowed
    const dir = join(allowed, 'sub', 'doc.gladdoc')
    // sub is swapped for a link out of the allowed root once the path was resolved
    beforeMkdir = {
      suffix: 'doc.gladdoc',
      run: () => {
        fs.renameSync(join(allowed, 'sub'), join(allowed, 'sub-moved'))
        fs.symlinkSync(outside, join(allowed, 'sub'))
      },
    }
    await expect(writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))).rejects.toThrow()
    // nothing made outside either: not even the empty folder
    expect(fs.readdirSync(outside)).toEqual([])
  })

  it('an Office input swapped for a FIFO after its check is never waited on', () => {
    const file = join(tempDir(), 'deck.pptx')
    fs.writeFileSync(file, 'PK\u0003\u0004 not much of a package')
    // the swap comes after resolveInput's own check that it is a file (its third stat: the
    // .gladaudio folder probe, the .glad folder probe, then that check)
    afterStat = { suffix: 'deck.pptx', skip: 2, run: () => swapForFifo(file) }
    expect(() => resolveInput(file, { cwd: tempDir(), env: process.env })).toThrow(
      /not a regular file/,
    )
  })
})
