// SPDX-License-Identifier: Apache-2.0
// The Archive viewer's reader for the agent (docs/spec/viewers.md, AI).
import { strToU8, unzipSync, zipSync } from 'fflate'
import { expect, test, vi } from 'vitest'
import { readArchive, type Archive } from '../src/archive'
import { archiveReader } from '../src/reader'

test('the reader describes the file and reads each part', async () => {
  const bytes = zipSync({
    'notes/readme.txt': strToU8('Hello from the archive.'),
    'notes/': new Uint8Array(),
    'logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]),
  })
  const reader = archiveReader(await readArchive('pack.zip', bytes), 'pack.zip')
  expect(await reader.info()).toMatchObject({ format: 'zip', files: 2, folders: 1 })
  const { data } = await reader.read({ part: 'entries', limit: 20_000 })
  expect(data).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ path: 'notes/readme.txt', size: 23 }),
      expect.objectContaining({ path: 'notes', folder: true }),
    ]),
  )
  expect(await reader.read({ limit: 20_000 })).toEqual({ data })
  expect(await reader.read({ part: 'entry:notes/readme.txt', limit: 20_000 })).toEqual({
    text: 'Hello from the archive.',
  })
  await expect(reader.read({ part: 'entry:logo.png', limit: 20_000 })).rejects.toThrow(/not text/)
  await expect(reader.read({ part: 'entry:missing.txt', limit: 20_000 })).rejects.toThrow(
    /no entry/,
  )
  await expect(reader.read({ part: 'chapters', limit: 20_000 })).rejects.toThrow(/entries/)
})

test('an oversized entry is never unpacked for the agent', async () => {
  const read = vi.fn(async () => new Uint8Array(30_000))
  const archive: Archive = {
    format: 'zip',
    entries: [
      { path: 'big.txt', dir: false, size: 30_000, read },
      { path: 'bomb.txt', dir: false, size: 10, blocked: true, read },
    ],
  }
  const reader = archiveReader(archive, 'pack.zip')
  await expect(reader.read({ part: 'entry:big.txt', limit: 20_000 })).rejects.toThrow(/too large/)
  await expect(reader.read({ part: 'entry:bomb.txt', limit: 20_000 })).rejects.toThrow(/too large/)
  expect(read).not.toHaveBeenCalled()
})

test('the reader saves one entry as itself and every entry as one zip, leaving out what cannot be unpacked', async () => {
  const bytes = zipSync({
    'notes/readme.txt': strToU8('Hello from the archive.'),
    'logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
  })
  const reader = archiveReader(await readArchive('pack.zip', bytes), 'pack.tar.gz')
  expect(await reader.info()).toMatchObject({ saves: ['entry:<path>', 'all'] })
  const one = await reader.save!('entry:notes/readme.txt')
  expect(one.file).toMatchObject({ name: 'readme.txt', mimeType: 'application/octet-stream' })
  expect(new TextDecoder().decode(one.file.bytes)).toBe('Hello from the archive.')
  expect(one.skipped).toBeUndefined()
  const all = await reader.save!('all')
  expect(all.file).toMatchObject({ name: 'pack.zip', mimeType: 'application/zip' })
  expect(Object.keys(unzipSync(all.file.bytes)).sort()).toEqual(['logo.png', 'notes/readme.txt'])
  await expect(reader.save!('entry:missing.txt')).rejects.toThrow(/no entry/)
  await expect(reader.save!('entries')).rejects.toThrow(/entry:<path>, all/)

  const read = vi.fn(async () => new Uint8Array(1))
  const blocked = archiveReader(
    {
      format: 'zip',
      entries: [
        { path: 'a.txt', dir: false, size: 1, read },
        { path: 'bomb.txt', dir: false, size: 10, blocked: true, read },
      ],
    },
    'p.zip',
  )
  await expect(blocked.save!('entry:bomb.txt')).rejects.toThrow(/cannot be unpacked/)
  expect((await blocked.save!('all')).skipped).toEqual(['bomb.txt'])
})
