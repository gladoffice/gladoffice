// SPDX-License-Identifier: Apache-2.0
// The Archive viewer's readers (docs/spec/viewers.md, Archive).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'
import type { LegacyEncodingName } from '@gladoffice/platform/text'
import { encodeText } from '@gladoffice/platform/text-legacy'
import {
  applyLimits,
  ArchiveError,
  modifiedText,
  readArchive,
  safePath,
  type Entry,
} from '../src/archive'
import { extractTo, saveAsZip, type Folder } from '../src/extract'
import { buildTree, rows } from '../src/tree'

const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', name)))
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** a tar of `files` (a trailing `/` makes a folder), written the ustar way */
function tar(files: Record<string, string>, options: { longName?: string } = {}): Uint8Array {
  const blocks: Uint8Array[] = []
  const header = (name: string, size: number, type: string) => {
    const h = new Uint8Array(512)
    const put = (at: number, value: string) => h.set(strToU8(value), at)
    put(0, name.slice(0, 99))
    put(100, '0000644\0')
    put(108, '0000000\0')
    put(116, '0000000\0')
    put(124, `${size.toString(8).padStart(11, '0')}\0`)
    put(136, `${(1_700_000_000).toString(8).padStart(11, '0')}\0`)
    put(148, '        ')
    put(156, type)
    put(257, 'ustar\x0000')
    let sum = 0
    for (const b of h) sum += b
    put(148, `${sum.toString(8).padStart(6, '0')}\0 `)
    blocks.push(h)
  }
  const data = (bytes: Uint8Array) => {
    const padded = new Uint8Array(Math.ceil(bytes.length / 512) * 512)
    padded.set(bytes)
    blocks.push(padded)
  }
  if (options.longName) {
    const name = strToU8(`${options.longName}\0`)
    header('././@LongLink', name.length, 'L')
    data(name)
    header('short', 5, '0')
    data(strToU8('long!'))
  }
  for (const [name, content] of Object.entries(files)) {
    if (name.endsWith('/')) header(name, 0, '5')
    else {
      const bytes = strToU8(content)
      header(name, bytes.length, '0')
      data(bytes)
    }
  }
  blocks.push(new Uint8Array(1024))
  const out = new Uint8Array(blocks.reduce((n, b) => n + b.length, 0))
  let at = 0
  for (const b of blocks) out.set(b, (at += b.length) - b.length)
  return out
}

async function read(entries: Entry[], path: string) {
  const entry = entries.find((e) => e.path === path)
  if (!entry) throw new Error(`no ${path} in ${entries.map((e) => e.path).join(', ')}`)
  return text(await entry.read())
}

test('a zip lists its entries as a tree with sizes', async () => {
  const zip = zipSync({
    'docs/readme.txt': strToU8('Hello'),
    'docs/notes/a.txt': strToU8('a'.repeat(1000)),
    'top.txt': strToU8('top'),
    'empty/': new Uint8Array(0),
  })
  const archive = await readArchive('pack.zip', zip)
  expect(archive.format).toBe('zip')
  const root = buildTree(archive.entries)
  const list = rows(root, { folded: new Set(), key: 'name', descending: false, filter: '' })
  expect(list.map((r) => `${'  '.repeat(r.depth)}${r.label}:${r.node.size}`)).toEqual([
    'docs:1005',
    '  notes:1000',
    '    a.txt:1000',
    '  readme.txt:5',
    'empty:0',
    'top.txt:3',
  ])
  const a = list.find((r) => r.label === 'a.txt')!.node
  expect(a.packed).toBeLessThan(1000)
  expect(a.modified).toBeInstanceOf(Date)
  expect(await read(archive.entries, 'docs/readme.txt')).toBe('Hello')
  // folded folders hide their children; a filter lists matching files with their paths
  const folded = rows(root, {
    folded: new Set(['docs']),
    key: 'size',
    descending: true,
    filter: '',
  })
  expect(folded.map((r) => r.label)).toEqual(['docs', 'empty', 'top.txt'])
  const filtered = rows(root, { folded: new Set(), key: 'name', descending: false, filter: 'TXT' })
  expect(filtered.map((r) => r.label)).toEqual(['docs/notes/a.txt', 'docs/readme.txt', 'top.txt'])
})

test("a zip entry's time names no zone", async () => {
  const made = new Date(2026, 11, 24, 10, 0, 0)
  const archive = await readArchive('a.zip', zipSync({ 'n.txt': [strToU8('x'), { mtime: made }] }))
  expect(modifiedText(archive.entries[0]!)).toBe('2026-12-24T10:00:00')
})

test('a tar and a tar.gz list their entries', async () => {
  const bytes = tar(
    { 'docs/': '', 'docs/readme.txt': 'Hello tar', 'b.txt': 'B' },
    {
      longName: `${'deep/'.repeat(30)}file.txt`,
    },
  )
  const plain = await readArchive('pack.tar', bytes)
  expect(plain.format).toBe('tar')
  expect(plain.entries.map((e) => `${e.path}${e.dir ? '/' : ''}:${e.size}`)).toEqual([
    `${'deep/'.repeat(30)}file.txt:5`,
    'docs/:0',
    'docs/readme.txt:9',
    'b.txt:1',
  ])
  expect(plain.entries[2]!.modified?.getTime()).toBe(1_700_000_000_000)
  expect(await read(plain.entries, 'docs/readme.txt')).toBe('Hello tar')

  const gz = await readArchive('pack.tar.gz', new Uint8Array(gzipSync(bytes)))
  expect(gz.format).toBe('tar')
  expect(gz.entries.map((e) => e.path)).toEqual(plain.entries.map((e) => e.path))
  expect(await read(gz.entries, 'b.txt')).toBe('B')
  // a tar inside a .gz of any name is still a tar; any other .gz is its one file
  expect((await readArchive('pack.gz', new Uint8Array(gzipSync(bytes)))).format).toBe('tar')
  const single = await readArchive('notes.txt.gz', new Uint8Array(gzipSync(strToU8('just text'))))
  expect(single.format).toBe('gz')
  expect(single.entries.map((e) => e.path)).toEqual(['notes.txt'])
  expect(await read(single.entries, 'notes.txt')).toBe('just text')
})

describe('a 7z lists and unpacks its entries', () => {
  // the files tests/fixtures/make-7z.sh puts in every archive
  let long = ''
  for (let i = 0; i < 500; i++)
    long += `Line ${i}: the quick brown fox jumps over the lazy dog ${i % 7} times.\n`
  const code = new Uint8Array(2048 * 5)
  for (let i = 0; i < 2048; i++) code.set([232, i % 256, (i * 7) % 256, 0, 0], i * 5)

  for (const name of ['lzma2', 'lzma', 'copy', 'deflate', 'bcj', 'delta']) {
    test(`${name}.7z`, async () => {
      const archive = await readArchive(`${name}.7z`, fixture(`${name}.7z`))
      expect(archive.format).toBe('7z')
      const listed = archive.entries.map((e) => `${e.path}${e.dir ? '/' : ''}`).sort()
      expect(listed).toEqual([
        'docs/',
        'docs/code.bin',
        'docs/empty.txt',
        'docs/notes/',
        'docs/notes/long.txt',
        'docs/readme.txt',
        'empty-dir/',
      ])
      expect(await read(archive.entries, 'docs/readme.txt')).toBe('Hello from GladOffice\n')
      expect(await read(archive.entries, 'docs/notes/long.txt')).toBe(long)
      expect(await read(archive.entries, 'docs/empty.txt')).toBe('')
      const bin = archive.entries.find((e) => e.path === 'docs/code.bin')!
      expect(bin.size).toBe(code.length)
      expect([...(await bin.read())]).toEqual([...code])
      expect(archive.entries.find((e) => e.path === 'docs/readme.txt')!.modified).toBeInstanceOf(
        Date,
      )
    })
  }
})

describe('an entry path can never leave the chosen folder', () => {
  test('paths are sanitized', () => {
    expect(safePath('../../etc/passwd')).toEqual(['etc', 'passwd'])
    expect(safePath('/abs/x.txt')).toEqual(['abs', 'x.txt'])
    expect(safePath('C:\\Windows\\x.dll')).toEqual(['Windows', 'x.dll'])
    expect(safePath('a/../../b/./c')).toEqual(['a', 'b', 'c'])
    expect(safePath('..')).toEqual([])
    expect(safePath('con:fu?s\u0001ed. ')).toEqual(['con_fu_s_ed'])
  })

  test('extracting writes only below the folder', async () => {
    const zip = zipSync({ 'a.txt': strToU8('a'), 'x/b.txt': strToU8('b') })
    const archive = await readArchive('evil.zip', zip)
    // rename the entries as a malicious archive would
    archive.entries[0]!.path = '../../../outside.txt'
    archive.entries[1]!.path = '/root/../x/b.txt'
    const written: string[] = []
    const folder = (at: string): Folder => ({
      getDirectoryHandle: async (name) => folder(`${at}${name}/`),
      getFileHandle: async (name) => ({
        createWritable: async () => ({
          write: async (data) => void written.push(`${at}${name}=${text(data)}`),
          close: async () => {},
        }),
      }),
    })
    expect(await extractTo(folder('/chosen/'), archive.entries)).toEqual({
      written: 2,
      skipped: [],
    })
    expect(written).toEqual(['/chosen/outside.txt=a', '/chosen/root/x/b.txt=b'])
  })
})

/** sets the zip's general-purpose "encrypted" flag in its local and central headers */
function encrypt(zip: Uint8Array): Uint8Array {
  const out = zip.slice()
  const view = new DataView(out.buffer)
  for (let at = 0; at + 4 <= out.length; at++) {
    const sig = view.getUint32(at, true)
    if (sig === 0x04034b50) out[at + 6]! |= 1
    if (sig === 0x02014b50) out[at + 8]! |= 1
  }
  return out
}

test('names a Chinese Windows wrote in a zip are read, beside UTF-8 ones', async () => {
  // a zip whose first name takes the bytes a legacy program writes, without the UTF-8 flag
  const legacy = (name: string, encoding: LegacyEncodingName) => {
    const bytes = encodeText(name, encoding, false)!
    const stand = '#'.repeat(bytes.length)
    const zip = zipSync({ [stand]: strToU8('ok'), 'notes.txt': strToU8('n') })
    zip.set(bytes, Buffer.from(zip).indexOf(stand))
    zip.set(bytes, Buffer.from(zip).indexOf(stand))
    return zip
  }
  const cp = (...codes: number[]) => String.fromCodePoint(...codes)
  const folder = cp(0x5de5, 0x4f5c)
  const report = `${folder}/${cp(0x5e74, 0x5ea6, 0x62a5, 0x544a)}2026.txt`
  const chinese = await readArchive('a.zip', legacy(report, 'gb18030'))
  expect(chinese.entries.map((e) => e.path)).toEqual([report, 'notes.txt'])
  expect(await read(chinese.entries, report)).toBe('ok')
  const dir = await readArchive('d.zip', legacy(`${folder}/`, 'gb18030'))
  expect(dir.entries[0]).toMatchObject({ path: folder, dir: true })
  const german = await readArchive('g.zip', legacy('München.txt', 'windows-1252'))
  expect(german.entries[0]!.path).toBe('München.txt')
})

test('an encrypted archive is refused', async () => {
  const reason = (promise: Promise<unknown>) =>
    promise.then(
      () => 'opened',
      (error: unknown) => (error instanceof ArchiveError ? error.reason : String(error)),
    )
  const zip = encrypt(zipSync({ 'secret.txt': strToU8('secret') }))
  expect(await reason(readArchive('secret.zip', zip))).toBe('encrypted')
  expect(await reason(readArchive('encrypted.7z', fixture('encrypted.7z')))).toBe('encrypted')
  expect(await reason(readArchive('names.7z', fixture('encrypted-names.7z')))).toBe('encrypted')
  expect(await reason(readArchive('x.rar', strToU8('Rar!\x1a\x07\x01\x00')))).toBe('rar')
})

test('a zip entry whose bytes do not match its CRC-32 is never unpacked', async () => {
  // stored (level 0), so one changed byte keeps every length right
  const zip = zipSync({ 'a.txt': [strToU8('hello'), { level: 0 }], 'b.txt': strToU8('fine') })
  zip[Buffer.from(zip).indexOf('hello')] = 0x6a // "jello"
  const [a, b] = (await readArchive('damaged.zip', zip)).entries
  await expect(a!.read()).rejects.toThrow(ArchiveError)
  expect(text(await b!.read())).toBe('fine')
})

test('an oversized entry is listed but never unpacked', async () => {
  // a zip whose central directory claims 600 MB for one small entry
  const zip = zipSync({ 'bomb.bin': strToU8('tiny'), 'ok.txt': strToU8('fine') })
  const view = new DataView(zip.buffer)
  for (let at = 0; at + 4 <= zip.length; at++)
    if (view.getUint32(at, true) === 0x02014b50) {
      view.setUint32(at + 24, 600 * 1024 ** 2, true)
      break
    }
  const archive = await readArchive('bomb.zip', zip)
  const [bomb, ok] = archive.entries
  expect(bomb!.path).toBe('bomb.bin')
  expect(bomb!.size).toBe(600 * 1024 ** 2)
  expect(bomb!.blocked).toBe(true)
  await expect(bomb!.read()).rejects.toThrow(ArchiveError)
  expect(ok!.blocked).toBeFalsy()
  expect(text(await ok!.read())).toBe('fine')

  // past the total, in archive order, the rest are not unpacked either
  const entries = [10, 10, 10, 1].map((size, i): Entry => ({
    path: `${i}`,
    dir: false,
    size,
    read: async () => new Uint8Array(),
  }))
  applyLimits(entries, 20, 25)
  expect(entries.map((e) => !!e.blocked)).toEqual([false, false, true, false])
  // a written folder never takes what is blocked
  const written: string[] = []
  const folder: Folder = {
    getDirectoryHandle: async () => folder,
    getFileHandle: async (name) => ({
      createWritable: async () => ({
        write: async () => void written.push(name),
        close: async () => {},
      }),
    }),
  }
  expect(await extractTo(folder, archive.entries)).toEqual({ written: 1, skipped: ['bomb.bin'] })
  expect(written).toEqual(['ok.txt'])
})

test('an entry unpacks into a buffer of its declared size, so a size that lies cannot grow it', async () => {
  // 16 MB of zeros deflate to a few KB; both headers then claim 64 bytes
  const zip = zipSync({ 'liar.bin': new Uint8Array(16 * 1024 ** 2), 'ok.txt': strToU8('fine') })
  const view = new DataView(zip.buffer)
  for (let at = 0; at + 4 <= zip.length; at++) {
    const sig = view.getUint32(at, true)
    if (sig === 0x04034b50 && view.getUint32(at + 22, true) === 16 * 1024 ** 2)
      view.setUint32(at + 22, 64, true)
    if (sig === 0x02014b50 && view.getUint32(at + 24, true) === 16 * 1024 ** 2)
      view.setUint32(at + 24, 64, true)
  }
  expect(zip.length).toBeLessThan(100_000)
  const [liar, ok] = (await readArchive('liar.zip', zip)).entries
  expect(liar!.size).toBe(64)
  expect(liar!.blocked).toBeFalsy()
  const unpacked = await liar!.read().catch((e: unknown) => e)
  expect(unpacked).toBeInstanceOf(ArchiveError)
  expect((unpacked as ArchiveError).reason).toBe('corrupt')
  expect(text(await ok!.read())).toBe('fine')
})

test('Save As ZIP holds every entry', async () => {
  const bytes = tar({ 'docs/': '', 'docs/readme.txt': 'Hello', 'b.txt': 'B' })
  const archive = await readArchive('pack.tar', bytes)
  const zipped = unzipSync((await saveAsZip(archive, bytes)).bytes)
  expect(Object.keys(zipped).sort()).toEqual(['b.txt', 'docs/', 'docs/readme.txt'])
  expect(text(zipped['docs/readme.txt']!)).toBe('Hello')
  const seven = await readArchive('lzma2.7z', fixture('lzma2.7z'))
  const from7z = unzipSync((await saveAsZip(seven, fixture('lzma2.7z'))).bytes)
  expect(
    Object.keys(from7z)
      .filter((k) => !k.endsWith('/'))
      .sort(),
  ).toEqual(['docs/code.bin', 'docs/empty.txt', 'docs/notes/long.txt', 'docs/readme.txt'])
  // a zip is already a zip
  const zip = zipSync({ 'a.txt': strToU8('a') })
  expect((await saveAsZip(await readArchive('a.zip', zip), zip)).bytes).toBe(zip)
})

describe('an entry that cannot be unpacked is skipped, never the whole job', () => {
  test('Save As ZIP leaves out a bad entry and keeps the rest', async () => {
    const mixed = fixture('mixed.7z')
    const archive = await readArchive('mixed.7z', mixed)
    // PPMd is listed but not unpacked
    await expect(archive.entries.find((e) => e.path === 'docs/ppmd.txt')!.read()).rejects.toThrow(
      ArchiveError,
    )
    const { bytes, skipped } = await saveAsZip(archive, mixed)
    expect(skipped).toEqual(['docs/ppmd.txt'])
    const zipped = unzipSync(bytes)
    expect(Object.keys(zipped).filter((k) => !k.endsWith('/'))).toEqual(['docs/readme.txt'])
    expect(text(zipped['docs/readme.txt']!)).toBe('Hello from GladOffice\n')
  })

  test('Extract all writes every entry it can unpack and names the others', async () => {
    const archive = await readArchive('mixed.7z', fixture('mixed.7z'))
    const written: string[] = []
    const folder: Folder = {
      getDirectoryHandle: async () => folder,
      getFileHandle: async (name) => ({
        createWritable: async () => ({
          write: async () => void written.push(name),
          close: async () => {},
        }),
      }),
    }
    const progress: number[] = []
    expect(await extractTo(folder, archive.entries, (done) => progress.push(done))).toEqual({
      written: 1,
      skipped: ['docs/ppmd.txt'],
    })
    expect(written).toEqual(['readme.txt'])
    expect(progress).toEqual([1, 2])
  })
})

test('a .tar.gz that unpacks past 500 MB is refused as too large, from a small file', async () => {
  // 600 MB of zeros gzipped is about 600 KB; it used to be held whole (and copied once more)
  const { createGzip } = await import('node:zlib')
  const gzip = createGzip({ level: 9 })
  const out: Buffer[] = []
  gzip.on('data', (chunk: Buffer) => out.push(chunk))
  const done = new Promise((resolve) => gzip.on('end', resolve))
  const block = Buffer.alloc(1 << 20)
  for (let i = 0; i < 600; i++)
    if (!gzip.write(block)) await new Promise((r) => gzip.once('drain', r))
  gzip.end()
  await done
  const bytes = new Uint8Array(Buffer.concat(out))
  expect(bytes.length).toBeLessThan(2 * 1024 * 1024)
  const error = await readArchive('bomb.tar.gz', bytes).catch((e: unknown) => e)
  expect(error).toBeInstanceOf(ArchiveError)
  expect((error as ArchiveError).reason).toBe('tooLarge')
}, 60_000)

test('a 7z folder is unpacked whole only up to one entry limit (500 MB)', async () => {
  // a solid folder is decoded whole to read any file in it: a tiny LZMA stream declaring
  // 2 GB would make the viewer allocate 2 GB
  const { folderTooLarge, FOLDER_LIMIT } = await import('../src/sevenzip')
  expect(FOLDER_LIMIT).toBe(500 * 1024 ** 2)
  expect(folderTooLarge(FOLDER_LIMIT)).toBe(false)
  expect(folderTooLarge(FOLDER_LIMIT + 1)).toBe(true)
  expect(folderTooLarge(2 * 1024 ** 3 - 1)).toBe(true)
})

test('names are sorted by the interface language', () => {
  const root = buildTree(['zebra', 'ärende', 'adam'].map((path) => ({ path, dir: false }) as Entry))
  document.documentElement.lang = 'sv'
  const list = rows(root, { folded: new Set(), key: 'name', descending: false, filter: '' })
  document.documentElement.lang = 'en'
  expect(list.map((row) => row.label)).toEqual(['adam', 'zebra', 'ärende'])
})
