// SPDX-License-Identifier: Apache-2.0
// Crafted and very large archives fail safely (docs/spec/viewers.md, Archive; area review
// 2026-12-17): each archive here is written by the test, a few bytes long.
import { strToU8, zipSync } from 'fflate'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ArchiveError, readArchive } from '../src/archive'
import { extractTo, type Folder } from '../src/extract'

vi.mock('../src/lzma', async (actual) => {
  const lzma = await actual<typeof import('../src/lzma')>()
  return { ...lzma, delta: vi.fn(lzma.delta) }
})

/** 7z's variable-length number */
function num(value: number): number[] {
  for (let n = 0; n <= 8; n++) {
    const high = Math.floor(value / 2 ** (8 * n))
    if (n === 8 || high < 0x80 >> n) {
      const out = [((0xff00 >> n) & 0xff) | high]
      let low = value
      for (let i = 0; i < n; i++) {
        out.push(low % 256)
        low = Math.floor(low / 256)
      }
      return out
    }
  }
  throw new Error('unreachable')
}

/** a 7z of `packed` streams and then `header` (the start header's digests are not checked) */
function sevenZip(header: number[], packed: number[] = []): Uint8Array {
  const out = new Uint8Array(32 + packed.length + header.length)
  out.set([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4])
  const view = new DataView(out.buffer)
  view.setUint32(12, packed.length, true)
  view.setUint32(20, header.length, true)
  out.set(packed, 32)
  out.set(header, 32 + packed.length)
  return out
}

/** the names property: UTF-16LE names, each ended by a zero */
function names(list: string[]): number[] {
  const bytes = [0]
  for (const name of list) for (const c of `${name}\0`) bytes.push(c.charCodeAt(0), 0)
  const out = [17, ...num(bytes.length)]
  for (const b of bytes) out.push(b)
  return out
}

/** main streams of one pack stream per folder, each folder one coder (`id`, its props) */
function streams(
  folders: Array<{ id: number[]; props?: number[]; size: number }>,
  subStreams: number[] = [],
) {
  return [
    4,
    ...[6, 0, ...num(folders.length), 9, ...folders.flatMap((f) => num(f.size)), 0],
    ...[7, 11, ...num(folders.length), 0],
    ...folders.flatMap((f) => [
      1,
      (f.props ? 0x20 : 0) | f.id.length,
      ...f.id,
      ...(f.props ? [...num(f.props.length), ...f.props] : []),
    ]),
    ...[12, ...folders.flatMap((f) => num(f.size)), 0],
    ...subStreams,
    0,
  ]
}

const reason = (promise: Promise<unknown>) =>
  promise.then(
    () => 'opened',
    (error: unknown) => (error instanceof ArchiveError ? error.reason : String(error)),
  )

describe('a crafted or very large 7z fails safely', () => {
  afterEach(() => vi.clearAllMocks())

  test('a 7z of 200,000 files lists every one', async () => {
    const count = 200_000
    const list = Array.from({ length: count }, (_, i) => `f${i}`)
    const all = new Array<number>(count / 8).fill(0xff)
    const header = [
      ...[1, 5, ...num(count)],
      ...[14, ...num(all.length), ...all],
      ...[15, ...num(all.length), ...all],
      ...names(list),
      0,
      0,
    ]
    const archive = await readArchive('many.7z', sevenZip(header))
    expect(archive.entries.length).toBe(count)
    expect(archive.entries[count - 1]!.path).toBe(`f${count - 1}`)
  }, 60_000)

  test('file sizes past their folder are refused, never a negative size', async () => {
    const data = Array.from({ length: 10 }, (_, i) => 65 + i)
    const header = [
      1,
      ...streams([{ id: [0], size: 10 }], [8, 13, 2, 9, 15, 0]),
      ...[5, 2, ...names(['a', 'b']), 0],
      0,
    ]
    expect(await reason(readArchive('over.7z', sevenZip(header, data)))).toBe('corrupt')
  })

  test('a count larger than the header could hold is refused before anything is made for it', async () => {
    // an array of 2^33 elements cannot be made at all; a smaller one would be filled until
    // the tab runs out of memory
    const huge = 2 ** 33
    const files = [1, 5, ...num(huge), 20, 2, 1, 0, 0, 0]
    expect(await reason(readArchive('times.7z', sevenZip(files)))).toBe('corrupt')
    const sub = [1, ...streams([{ id: [0], size: 1 }], [8, 13, ...num(huge), 0]), 0]
    expect(await reason(readArchive('subs.7z', sevenZip(sub, [65])))).toBe('corrupt')
  })

  test('a packed header that unpacks to itself is refused', async () => {
    // a Copy coder whose pack stream is the header's own bytes
    const tail = (length: number) => [
      ...[6, 0, 1, 9, ...num(length), 0],
      ...[7, 11, 1, 0, 1, 1, 0, 12, ...num(length), 0],
      0,
    ]
    let header = [23, ...tail(0)]
    header = [23, ...tail(header.length)]
    expect(await reason(readArchive('loop.7z', sevenZip(header)))).toBe('corrupt')
  })

  test('only the last unpacked folder is kept', async () => {
    const { delta } = await import('../src/lzma')
    const folder = { id: [3], props: [0], size: 3 }
    const header = [1, ...streams([folder, folder]), ...[5, 2, ...names(['a', 'b']), 0], 0]
    const archive = await readArchive('two.7z', sevenZip(header, [1, 1, 1, 2, 2, 2]))
    const [a, b] = archive.entries
    expect([...(await a!.read())]).toEqual([1, 2, 3])
    expect([...(await a!.read())]).toEqual([1, 2, 3])
    expect(delta).toHaveBeenCalledTimes(1)
    expect([...(await b!.read())]).toEqual([2, 4, 6])
    expect([...(await a!.read())]).toEqual([1, 2, 3])
    expect(delta).toHaveBeenCalledTimes(3)
  })
})

test('a folder that failed to unpack once is tried again', async () => {
  const { delta } = await import('../src/lzma')
  const header = [
    1,
    ...streams([{ id: [3], props: [0], size: 3 }]),
    ...[5, 1, ...names(['a']), 0],
    0,
  ]
  const archive = await readArchive('one.7z', sevenZip(header, [1, 1, 1]))
  vi.mocked(delta).mockImplementationOnce(() => {
    throw new RangeError('Array buffer allocation failed')
  })
  expect(await reason(archive.entries[0]!.read())).toBe('corrupt')
  expect([...(await archive.entries[0]!.read())]).toEqual([1, 2, 3])
})

/** a tar of one file whose size field says `size` */
function tarWithSize(size: string): Uint8Array {
  const out = new Uint8Array(512 * 4)
  const put = (at: number, value: string) => out.set(strToU8(value), at)
  put(0, 'a.txt')
  put(124, size.padStart(11, ' '))
  put(148, '        ')
  put(156, '0')
  put(257, 'ustar\x0000')
  let sum = 0
  for (const b of out.subarray(0, 512)) sum += b
  put(148, `${sum.toString(8).padStart(6, '0')}\0 `)
  return out
}

test('a tar entry of a negative size is refused, never read again and again', async () => {
  expect(await reason(readArchive('a.tar', tarWithSize('-1000')))).toBe('corrupt')
  expect(await reason(readArchive('a.tar', tarWithSize('1')))).toBe('opened')
})

test('a zip64 field shorter than the sizes it stands for is refused as damaged', async () => {
  const bytes = zipSync({ 'a.txt': [strToU8('a'), { extra: { 2: new Uint8Array(0) } }] })
  const view = new DataView(bytes.buffer)
  let central = bytes.length - 22
  while (view.getUint32(central, true) !== 0x02014b50) central--
  view.setUint32(central + 24, 0xffffffff, true)
  // fflate refuses to write a field with zip64's id, 1: it is set afterwards, in both headers
  view.setUint16(30 + 'a.txt'.length, 1, true)
  view.setUint16(central + 46 + 'a.txt'.length, 1, true)
  expect(await reason(readArchive('a.zip', bytes))).toBe('corrupt')
})

test('a file that cannot be written is skipped, never the whole run', async () => {
  const archive = await readArchive(
    'a.zip',
    zipSync({ 'a.txt': strToU8('a'), 'b.txt': strToU8('b') }),
  )
  const written: string[] = []
  const folder: Folder = {
    getDirectoryHandle: async () => folder,
    getFileHandle: async (name) => {
      if (name === 'a.txt') throw new DOMException('A folder has that name', 'TypeMismatchError')
      return {
        createWritable: async () => ({
          write: async () => void written.push(name),
          close: async () => {},
        }),
      }
    },
  }
  const result = await extractTo(folder, archive.entries)
  expect(result.written).toBe(1)
  expect(result.skipped).toEqual(['a.txt'])
  expect(result.writeError).toBeInstanceOf(DOMException)
  expect(written).toEqual(['b.txt'])
})
