// SPDX-License-Identifier: Apache-2.0
// The folder form when the folder changes while it is read or written (docs/spec/gladdoc.md,
// Conventions shared with .glad): a folder swapped for a link after the walk never sends a
// read outside the package, nothing waits on a FIFO, and a write the disk cuts short leaves
// no new file behind.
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
/** The next write of these contents fills the disk: two bytes land, then ENOSPC. */
let fullAt: string | undefined
/** The writes of `fullAt` that still succeed first. */
let fullSkip = 0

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
  const writeFileSync = ((path: fs.PathOrFileDescriptor, data: unknown, options?: unknown) => {
    const write = real.writeFileSync as (p: unknown, d: unknown, o?: unknown) => void
    const text = ArrayBuffer.isView(data) ? new TextDecoder().decode(data) : String(data)
    if (fullAt === undefined || text !== fullAt || fullSkip-- > 0) return write(path, data, options)
    fullAt = undefined
    write(path, text.slice(0, 2), options)
    throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
  }) as typeof real.writeFileSync
  const own = { readdirSync, fstatSync, lstatSync, statSync, writeFileSync }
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
  fullAt = undefined
  fullSkip = 0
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

  it('a new file cut short by a full disk is not left behind: the same save succeeds later', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    await writePackageFolder(dir, new Map([['mimetype', bytes('m')]]))
    const next = new Map([
      ['mimetype', bytes('m')],
      ['media/new.png', bytes('picture')],
    ])
    fullAt = 'picture'
    await expect(writePackageFolder(dir, next, undefined, everyFile)).rejects.toThrow(
      /no space left/,
    )
    // the folder the save made goes with it
    expect(fs.readdirSync(dir)).toEqual(['mimetype'])
    await writePackageFolder(dir, next, undefined, everyFile)
    expect(fs.readFileSync(join(dir, 'media', 'new.png'), 'utf-8')).toBe('picture')
  })

  it('a save the disk cannot hold leaves the folder as it was', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const before = new Map([
      ['mimetype', bytes('m')],
      ['a.txt', bytes('a')],
      ['z.txt', bytes('z')],
    ])
    await writePackageFolder(dir, before)
    fullAt = 'Z'
    const next = new Map([
      ...before,
      ['a.txt', bytes('A')],
      ['new.txt', bytes('n')],
      ['z.txt', bytes('Z')],
    ])
    await expect(writePackageFolder(dir, next, undefined, everyFile)).rejects.toThrow(
      /no space left/,
    )
    expect(fs.readdirSync(dir).sort()).toEqual(['a.txt', 'mimetype', 'z.txt'])
    expect(readPackageFolder(dir)).toEqual(before)
  })

  it('a save that stops while it replaces files leaves the folder as it was, and goes through later', async () => {
    const dir = join(tempDir(), 'doc.gladdoc')
    const before = new Map([
      ['mimetype', bytes('m')],
      ['a.txt', bytes('a')],
      ['z.txt', bytes('z')],
    ])
    await writePackageFolder(dir, before)
    const next = new Map([
      ...before,
      ['a.txt', bytes('A')],
      ['new/n.txt', bytes('n')],
      ['z.txt', bytes('Z')],
    ])
    // the copy of z.txt is written; z.txt itself is not, and a.txt is replaced by then
    fullAt = 'Z'
    fullSkip = 1
    await expect(writePackageFolder(dir, next, undefined, everyFile)).rejects.toThrow(
      /no space left/,
    )
    expect(fs.readdirSync(dir).sort()).toEqual(['a.txt', 'mimetype', 'z.txt'])
    expect(readPackageFolder(dir)).toEqual(before)
    await writePackageFolder(dir, next, undefined, everyFile)
    expect(readPackageFolder(dir)).toEqual(next)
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

  it('an Office input swapped for a FIFO after its check is never waited on', () => {
    const file = join(tempDir(), 'deck.pptx')
    fs.writeFileSync(file, 'PK\u0003\u0004 not much of a package')
    // the swap comes after resolveInput's own check that it is a file (its fourth stat: the
    // .gladaudio, .glad and .gladimage folder probes, then that check)
    afterStat = { suffix: 'deck.pptx', skip: 3, run: () => swapForFifo(file) }
    expect(() => resolveInput(file, { cwd: tempDir(), env: process.env })).toThrow(
      /not a regular file/,
    )
  })
})
