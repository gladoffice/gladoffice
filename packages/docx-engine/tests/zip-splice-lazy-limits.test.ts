// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { describe, expect, it, afterAll, vi } from 'vitest'
import { DOCX_ZIP_LIMITS } from '../src/zip-load'
import { lazyMediaPlaceholder } from '../src/lazy-media'
import {
  bufferSource,
  lazyMediaHashesIn,
  materializeDocx,
  openZipFile,
  readZipEntries,
  slimDocx,
  writeZip,
} from '../src/zip-splice'

const tempDirs: string[] = []
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after this file's tests */
function tempDir(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const KB = 1024
const MB = 1024 * KB

/** Small budgets so the tests stay fast; the shape of the check is the point. */
const LIMITS = { maxParts: 8, maxPartBytes: 2 * MB, maxTotalBytes: 4 * MB } as const

interface MetaOptions {
  usize?: number
}

function entry(name: string, data: Buffer, options: MetaOptions = {}) {
  return {
    meta: {
      name,
      nameBytes: Buffer.from(name),
      flags: 0,
      method: 0,
      time: 0,
      date: 0,
      crc: crc32(data),
      csize: data.length,
      usize: options.usize ?? data.length,
      verMade: 20,
      verNeed: 20,
      intAttr: 0,
      extAttr: 0,
    },
    data,
  }
}

const docXml = Buffer.from('<w:document/>')
const docEntry = (name = 'word/document.xml') => entry(name, docXml)
const pngEntry = (name: string, bytes: number) => entry(name, Buffer.alloc(bytes))

async function tempDocx(bytes: Buffer): Promise<string> {
  const dir = tempDir('zip-lazy-limits-')
  const path = join(dir, 'doc.docx')
  await writeFile(path, bytes)
  return path
}

describe('the lazy-media entry reader inherits the shared zip limits', () => {
  it('rejects a central directory declaring too many parts', async () => {
    const archive = writeZip(
      Array.from({ length: LIMITS.maxParts + 1 }, (_, i) => docEntry(`word/p${i}.xml`)),
    )
    await expect(readZipEntries(bufferSource(archive), LIMITS)).rejects.toThrow(
      new RegExp(`${LIMITS.maxParts + 1} parts exceeds the ${LIMITS.maxParts} limit`),
    )
  })

  it('rejects a part declaring more uncompressed bytes than the per-part cap', async () => {
    // 12 bytes of real payload declaring 3 MB: nothing is read, the claim is refused
    const archive = writeZip([entry('word/document.xml', docXml, { usize: 3 * MB })])
    await expect(readZipEntries(bufferSource(archive), LIMITS)).rejects.toThrow(
      /declares 3145728 uncompressed bytes \(limit 2097152\)/,
    )
  })

  it('rejects an archive whose declared total exceeds the total cap', async () => {
    // three honest 1.5 MB parts: each is under the 2 MB per-part cap, so only
    // the 4 MB total can stop it
    const archive = writeZip([
      pngEntry('word/media/a.png', 1536 * KB),
      pngEntry('word/media/b.png', 1536 * KB),
      pngEntry('word/media/c.png', 1536 * KB),
    ])
    await expect(readZipEntries(bufferSource(archive), LIMITS)).rejects.toThrow(
      /total uncompressed size \d+ exceeds the 4194304 limit/,
    )
  })

  it('accepts an archive inside the limits and reads it whole', async () => {
    const archive = writeZip([docEntry(), pngEntry('word/media/a.png', 16 * KB)])
    const entries = await readZipEntries(bufferSource(archive), LIMITS)
    expect(entries.map((e) => e.name)).toEqual(['word/document.xml', 'word/media/a.png'])
  })

  it('the lazy DOCX reader counts directories before reading the central directory', async () => {
    const archive = writeZip([
      docEntry(),
      ...Array.from({ length: LIMITS.maxParts }, (_, i) => entry(`word/d${i}/`, Buffer.alloc(0))),
    ])
    const source = bufferSource(archive)
    const reads = vi.spyOn(source, 'read')
    await expect(readZipEntries(source, LIMITS)).rejects.toThrow(/9 parts exceeds the 8 limit/)
    expect(reads).toHaveBeenCalledTimes(1)
  })

  it('refuses a lazy placeholder that expands beyond its declared length', async () => {
    const placeholder = lazyMediaPlaceholder('a'.repeat(64))
    const payload = deflateRawSync(Buffer.concat([placeholder, Buffer.from('x')]))
    const part = entry('word/media/image.png', payload, { usize: placeholder.length })
    part.meta.method = 8
    await expect(lazyMediaHashesIn(writeZip([part]))).rejects.toThrow(/inflates past/)
  })

  it('refuses a file-backed archive the default limits reject', async () => {
    // the openLazyDocx sequence starts at openZipFile; an over-declaring media
    // part must be refused there, before the media is stripped or concatenated
    const path = await tempDocx(
      writeZip([
        docEntry(),
        entry('word/media/image1.png', Buffer.alloc(64), {
          usize: DOCX_ZIP_LIMITS.maxPartBytes + 1,
        }),
      ]),
    )
    await expect(openZipFile(path)).rejects.toThrow(/zip rejected: part word\/media\/image1\.png/)
  })

  it('still opens and strips a normal media-heavy document', async () => {
    const path = await tempDocx(writeZip([docEntry(), pngEntry('word/media/image1.png', 2 * MB)]))
    const zip = await openZipFile(path)
    try {
      const slim = await slimDocx(zip, 'c'.repeat(64), 1)
      expect(slim!.lazyParts).toEqual(['word/media/image1.png'])
      const slimEntries = await readZipEntries(bufferSource(slim!.bytes))
      const media = slimEntries.find((e) => e.name === 'word/media/image1.png')!
      expect(media.usize).toBe(Buffer.byteLength(lazyMediaPlaceholder('c'.repeat(64))))
    } finally {
      await zip.close()
    }
  })
})

it('opens a ZIP64 document for lazy media', async () => {
  const source = readFileSync(
    join(__dirname, '../../../apps/docs/tests/pagination-corpus/docx/01-simple-english.docx'),
  )
  const eocd = source.length - 22
  const record = Buffer.alloc(56)
  record.writeUInt32LE(0x06064b50)
  record.writeBigUInt64LE(44n, 4)
  record.writeUInt16LE(45, 12)
  record.writeUInt16LE(45, 14)
  record.writeBigUInt64LE(BigInt(source.readUInt16LE(eocd + 8)), 24)
  record.writeBigUInt64LE(BigInt(source.readUInt16LE(eocd + 10)), 32)
  record.writeBigUInt64LE(BigInt(source.readUInt32LE(eocd + 12)), 40)
  record.writeBigUInt64LE(BigInt(source.readUInt32LE(eocd + 16)), 48)
  const locator = Buffer.alloc(20)
  locator.writeUInt32LE(0x07064b50)
  locator.writeBigUInt64LE(BigInt(eocd), 8)
  locator.writeUInt32LE(1, 16)
  source.fill(0xff, eocd + 8, eocd + 20)
  const zip = await openZipFile(
    await tempDocx(
      Buffer.concat([source.subarray(0, eocd), record, locator, source.subarray(eocd)]),
    ),
  )
  try {
    expect(zip.entries.get('word/document.xml')?.usize).toBeGreaterThan(0)
  } finally {
    await zip.close()
  }
})

it.each(['word/', 'word/document.xml'])(
  'reads the payload of %s in bounded chunks',
  async (name) => {
    // Legal empty stored DEFLATE blocks, followed by the final empty block.
    const data = Buffer.alloc(80 * 1024, Buffer.from([0, 0, 0, 255, 255]))
    data[data.length - 5] = 1
    const directory = entry(name, data, { usize: 0 })
    directory.meta.method = 8
    const source = bufferSource(writeZip([directory, pngEntry('word/media/p.png', 1)]))
    const reads = vi.spyOn(source, 'read')
    const entries = new Map((await readZipEntries(source, LIMITS)).map((e) => [e.name, e]))
    await slimDocx({ ...source, entries, close: async () => {} }, 'a'.repeat(64), 1)
    const start = 30 + name.length
    const payload = reads.mock.calls.filter(
      ([at, len]) => at >= start && at + len <= start + data.length,
    )
    expect(payload.reduce((sum, [, length]) => sum + length, 0)).toBe(data.length)
    expect(Math.max(...payload.map(([, length]) => length))).toBeLessThanOrEqual(4096)
  },
)

it('checks deferred media when restoring it from its file', async () => {
  const name = 'word/media/image.png'
  const placeholder = entry(name, Buffer.from(lazyMediaPlaceholder('a'.repeat(64))))
  const data = deflateRawSync(Buffer.from('picture'))
  const media = entry(name, data, { usize: 6 })
  media.meta.method = 8
  const path = await tempDocx(writeZip([media]))
  await expect(materializeDocx(writeZip([placeholder]), () => openZipFile(path))).rejects.toThrow(
    /inflates past the 6 bytes/,
  )
})

it('accepts a payload-free DEFLATE directory', async () => {
  const folder = entry('word/', Buffer.alloc(0))
  folder.meta.method = 8
  const path = await tempDocx(writeZip([folder, docEntry()]))
  const zip = await openZipFile(path)
  try {
    expect(zip.entries.get('word/')).toMatchObject({ method: 0, csize: 0, usize: 0 })
  } finally {
    await zip.close()
  }
})

it('charges deflated restored media at their compressed size', async () => {
  const { DEFAULT_ZIP_LIMITS } = await import('@gladoffice/zip-gate')
  const hashes = ['c'.repeat(64), 'd'.repeat(64)]
  const media = hashes.map((_, i) => {
    const raw = Buffer.alloc(8000, `bitmap ${i} `)
    const data = deflateRawSync(raw)
    const part = entry(`word/media/p${i}.bmp`, data, { usize: raw.length })
    return { data, meta: { ...part.meta, method: 8, crc: crc32(raw) } }
  })
  const saved = writeZip(
    media.map(({ meta }, i) => entry(meta.name, Buffer.from(lazyMediaPlaceholder(hashes[i]!)))),
  )
  const paths = await Promise.all(media.map((part) => tempDocx(writeZip([part]))))
  const limits: { maxTotalBytes: number } = DEFAULT_ZIP_LIMITS
  const budget = limits.maxTotalBytes
  const sourceFor = (hash: string) => openZipFile(paths[hashes.indexOf(hash)]!)
  // the declarations fit exactly; restoring retains only the compressed payloads and
  // the output ZIP, far less than the expanded size
  const declared = media.reduce((sum, part) => sum + part.meta.usize, 0)
  const retained = writeZip(media).length + media.reduce((sum, part) => sum + part.data.length, 0)
  expect(retained).toBeLessThan(declared)
  try {
    limits.maxTotalBytes = declared
    expect(await materializeDocx(saved, sourceFor)).toEqual(writeZip(media))
    limits.maxTotalBytes = declared - 1
    await expect(materializeDocx(saved, sourceFor)).rejects.toThrow(/limit/)
  } finally {
    limits.maxTotalBytes = budget
  }
})

it('reserves all restored parts and the output ZIP before reading media', async () => {
  const { DEFAULT_ZIP_LIMITS } = await import('@gladoffice/zip-gate')
  const hashes = ['a'.repeat(64), 'b'.repeat(64)]
  const media = hashes.map((_, i) => pngEntry(`word/media/p${i}.png`, 1200))
  const saved = writeZip(
    media.map(({ meta }, i) => entry(meta.name, Buffer.from(lazyMediaPlaceholder(hashes[i]!)))),
  )
  const paths = await Promise.all(media.map((part) => tempDocx(writeZip([part]))))
  const opened = await Promise.all(paths.map(openZipFile))
  const reads = opened.map((source) => vi.spyOn(source, 'read'))
  const closes = opened.map((source) => vi.spyOn(source, 'close'))
  const limits: { maxTotalBytes: number } = DEFAULT_ZIP_LIMITS
  const budget = limits.maxTotalBytes
  const sourceFor = async (hash: string) => opened[hashes.indexOf(hash)]!
  try {
    limits.maxTotalBytes = 4000
    await expect(materializeDocx(saved, sourceFor)).rejects.toThrow(/limit/)
    for (const read of reads) expect(read).not.toHaveBeenCalled()
    for (const close of closes) expect(close).toHaveBeenCalledOnce()
    limits.maxTotalBytes = 2400 + writeZip(media).length
    const restored = await materializeDocx(saved, (hash) =>
      openZipFile(paths[hashes.indexOf(hash)]!),
    )
    expect(restored).toEqual(writeZip(media))
  } finally {
    limits.maxTotalBytes = budget
  }
})
