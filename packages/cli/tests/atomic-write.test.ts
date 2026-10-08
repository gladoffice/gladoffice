// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved from electron-utils; kept the atomicWriteFile cases.
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { open, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { atomicWriteFile } from '../src/atomic-write'

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rename: vi.fn(actual.rename),
    open: vi.fn(actual.open),
    writeFile: vi.fn(actual.writeFile),
  }
})

let dir = ''

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
  vi.clearAllMocks()
})

const errnoError = (code: string) => Object.assign(new Error(`${code}: injected`), { code })

describe('atomicWriteFile', () => {
  it('fsyncs the temp file before the rename publishes it', async () => {
    dir = mkdtempSync(join(tmpdir(), 'eu-aw-'))
    const target = join(dir, 'a.docx')
    writeFileSync(target, 'old')
    const order: string[] = []
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    vi.mocked(open).mockImplementationOnce(async (...args) => {
      const handle = await actual.open(...(args as Parameters<typeof actual.open>))
      const sync = handle.sync.bind(handle)
      handle.sync = async () => {
        order.push('sync')
        await sync()
      }
      return handle
    })
    vi.mocked(rename).mockImplementationOnce(async (from, to) => {
      order.push('rename')
      await actual.rename(from, to)
    })
    await atomicWriteFile(target, Buffer.from('new'))
    expect(order).toEqual(['sync', 'rename'])
    expect(readFileSync(target, 'utf8')).toBe('new')
    expect(readdirSync(dir)).toEqual(['a.docx'])
  })

  // OneDrive/AV-locked folders refuse fsync: the bytes are written, so the save must still land
  it('tolerates a refused flush and still renames atomically', async () => {
    dir = mkdtempSync(join(tmpdir(), 'eu-aw-'))
    const target = join(dir, 'a.docx')
    writeFileSync(target, 'old')
    vi.mocked(open).mockRejectedValueOnce(errnoError('EPERM'))
    await atomicWriteFile(target, Buffer.from('new'))
    expect(readFileSync(target, 'utf8')).toBe('new')
    expect(readdirSync(dir)).toEqual(['a.docx'])
  })

  it('surfaces a non-tolerated flush failure and leaves the target intact', async () => {
    dir = mkdtempSync(join(tmpdir(), 'eu-aw-'))
    const target = join(dir, 'a.docx')
    writeFileSync(target, 'old')
    vi.mocked(open).mockRejectedValueOnce(errnoError('EIO'))
    await expect(atomicWriteFile(target, Buffer.from('new'))).rejects.toThrow('EIO')
    expect(readFileSync(target, 'utf8')).toBe('old')
    expect(readdirSync(dir)).toEqual(['a.docx'])
  })

  it('retries a locked rename, then falls back to an in-place write', async () => {
    dir = mkdtempSync(join(tmpdir(), 'eu-aw-'))
    const target = join(dir, 'a.docx')
    writeFileSync(target, 'old')
    for (let i = 0; i < 5; i += 1) vi.mocked(rename).mockRejectedValueOnce(errnoError('EPERM'))
    await atomicWriteFile(target, Buffer.from('new'))
    expect(readFileSync(target, 'utf8')).toBe('new')
    expect(readdirSync(dir)).toEqual(['a.docx'])
  })

  // A gvfs SMB share refuses rename-over-existing with EEXIST — outside the
  // Windows retry set. The save must still land through the in-place fallback.
  it('falls back to an in-place write when the mount refuses the rename', async () => {
    dir = mkdtempSync(join(tmpdir(), 'eu-aw-'))
    const target = join(dir, 'a.docx')
    writeFileSync(target, 'old')
    vi.mocked(rename).mockRejectedValueOnce(errnoError('EEXIST'))
    await atomicWriteFile(target, Buffer.from('new'))
    expect(readFileSync(target, 'utf8')).toBe('new')
    expect(readdirSync(dir)).toEqual(['a.docx'])
  })

  it('surfaces the fallback write failure and keeps the completed temp', async () => {
    dir = mkdtempSync(join(tmpdir(), 'eu-aw-'))
    const target = join(dir, 'a.docx')
    writeFileSync(target, 'old')
    vi.mocked(rename).mockRejectedValueOnce(errnoError('EEXIST'))
    const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises')
    // call 1 writes the temp for real, call 2 is the in-place fallback (fails)
    vi.mocked(writeFile).mockImplementationOnce((...args) =>
      actual.writeFile(...(args as Parameters<typeof actual.writeFile>)),
    )
    vi.mocked(writeFile).mockRejectedValueOnce(errnoError('EACCES'))
    await expect(atomicWriteFile(target, Buffer.from('new'))).rejects.toThrow('EACCES')
    expect(readFileSync(target, 'utf8')).toBe('old')
    // the fallback failed, so the completed temp is kept as the rescue copy
    const leftovers = readdirSync(dir).sort()
    expect(leftovers).toHaveLength(2)
    expect(leftovers[0]).toMatch(/^\.a\.docx\..{12}\.tmp$/)
    expect(leftovers[1]).toBe('a.docx')
  })
})
