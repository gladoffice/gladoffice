// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import {
  assertDeclaredSizesWithinLimits,
  assertZipInflatesWithinLimits,
  DEFAULT_ZIP_LIMITS,
  type DeclaredPart,
} from '../../src/glad'

const KB = 1024
const MB = 1024 * KB

/** Small budgets so the tests stay fast; the shape of the check is the point. */
const LIMITS = { maxParts: 100, maxPartBytes: 2 * MB, maxTotalBytes: 8 * MB } as const

const NAME = 'word/document.xml'

/** A valid one-part archive whose real payload is `realBytes`, with the
 *  central directory's declared uncompressed size rewritten to `declares`. */
async function onePart(
  realBytes: number,
  declares: number,
  opts?: { method?: 'store'; name?: string },
): Promise<Buffer> {
  const zip = new JSZip()
  const name = opts?.name ?? NAME
  const content =
    opts?.method === 'store'
      ? zip.file(name, Buffer.alloc(realBytes), { compression: 'STORE' })
      : zip.file(name, Buffer.alloc(realBytes))
  void content
  const bytes = (await zip.generateAsync({ type: 'nodebuffer' })) as Buffer
  // rewrite the *file* entry's declared size (JSZip also emits an auto-created
  // directory entry whose central record comes first)
  const centralName = bytes.lastIndexOf(Buffer.from(name))
  bytes.writeUInt32LE(declares, centralName - 46 + 24)
  return bytes
}

describe('assertZipInflatesWithinLimits', () => {
  it('refuses a part that declares less than it inflates to', async () => {
    // The #759 case: megabytes behind a 300-byte declaration. Every declared
    // number is inside the limits, so only inflating can find out.
    const archive = await onePart(1024 * KB, 300)
    await expect(assertZipInflatesWithinLimits(archive, LIMITS)).rejects.toThrow(
      new RegExp(
        `part ${NAME.replace(/\//g, '\\/')} declares 300 uncompressed bytes but inflates past that`,
      ),
    )
  })

  it('catches the lie at the declared size, not at the payload', async () => {
    const archive = await onePart(1024 * KB, 300)
    const before = process.memoryUsage().rss
    await expect(assertZipInflatesWithinLimits(archive, LIMITS)).rejects.toThrow(/inflates past/)
    // The budget is one byte past the claim, so nothing near the payload size
    // is ever allocated.
    expect(process.memoryUsage().rss - before).toBeLessThan(16 * MB)
  })

  it('accepts an honest part, and a stored part that tells the truth', async () => {
    await expect(
      assertZipInflatesWithinLimits(await onePart(300, 300), LIMITS),
    ).resolves.toBeUndefined()
    await expect(
      assertZipInflatesWithinLimits(
        await onePart(64 * KB, 64 * KB, { method: 'store', name: 'word/media/image1.png' }),
        LIMITS,
      ),
    ).resolves.toBeUndefined()
  })

  it('refuses a stored part that holds more bytes than it declares', async () => {
    await expect(
      assertZipInflatesWithinLimits(await onePart(64 * KB, 300, { method: 'store' }), LIMITS),
    ).rejects.toThrow(/inflates past that/)
  })

  it('rejects oversized declarations before inflating anything', async () => {
    const big = await onePart(300, LIMITS.maxPartBytes + 1)
    await expect(assertZipInflatesWithinLimits(big, LIMITS)).rejects.toThrow(/limit 2097152/)
  })

  it('charges short deflated entries their full declarations against the total', async () => {
    const zip = new JSZip()
    const names = ['one.txt', 'two.txt', 'three.txt']
    for (const name of names) zip.file(name, 'x')
    const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    for (const name of names) bytes.writeUInt32LE(64, bytes.lastIndexOf(name) - 46 + 24)
    const limits = { maxParts: 3, maxPartBytes: 64, maxTotalBytes: 192 }
    await expect(assertZipInflatesWithinLimits(bytes, limits)).resolves.toBeUndefined()
    await expect(
      assertZipInflatesWithinLimits(bytes, { ...limits, maxTotalBytes: 191 }),
    ).rejects.toThrow(/total uncompressed size 192 exceeds the 191 limit/)
  })

  it('rejects excess totals for honest stored parts', async () => {
    // Each stored part fits the part limit. Together they exceed the 5 MiB total.
    const zip = new JSZip()
    zip.file('a.bin', Buffer.alloc(3 * MB), { compression: 'STORE' })
    zip.file('b.bin', Buffer.alloc(3 * MB), { compression: 'STORE' })
    const bytes = (await zip.generateAsync({ type: 'nodebuffer' })) as Buffer
    await expect(
      assertZipInflatesWithinLimits(new Uint8Array(bytes), {
        ...LIMITS,
        maxPartBytes: 4 * MB,
        maxTotalBytes: 5 * MB,
      }),
    ).rejects.toThrow(/total uncompressed size/)
  })

  it('bounds every entry against the archive and refuses unsupported forms', async () => {
    // A declared csize past the end of the file must never reach a reader
    // that allocates from declarations.
    const good = await onePart(300, 300)
    const centralOfPart = good.lastIndexOf(Buffer.from(NAME)) - 46
    const oversized = Buffer.from(good)
    oversized.writeUInt32LE(0xffffff00, centralOfPart + 20)
    await expect(assertZipInflatesWithinLimits(oversized, LIMITS)).rejects.toThrow(
      /outside the .*-byte archive/,
    )

    // Encrypted flag in the central directory.
    const encrypted = Buffer.from(good)
    encrypted.writeUInt16LE(0x1, centralOfPart + 8)
    await expect(assertZipInflatesWithinLimits(encrypted, LIMITS)).rejects.toThrow(/encrypted/)

    // Garbage that is not a zip at all.
    await expect(assertZipInflatesWithinLimits(Buffer.from('not a zip'), LIMITS)).rejects.toThrow(
      /end of central directory/,
    )
  })

  it('refuses a central directory that holds more records than its count', async () => {
    // JSZip reads central records while their signature matches, whatever the count says,
    // so a record past the count would reach the engine unchecked.
    const zip = new JSZip()
    zip.file('a.txt', 'honest')
    zip.file(NAME, Buffer.alloc(1024 * KB))
    const bytes = (await zip.generateAsync({ type: 'nodebuffer' })) as Buffer
    bytes.writeUInt32LE(300, bytes.lastIndexOf(Buffer.from(NAME)) - 46 + 24)
    const eocd = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
    bytes.writeUInt16LE(1, eocd + 8)
    bytes.writeUInt16LE(1, eocd + 10)
    const loaded = await JSZip.loadAsync(bytes)
    expect(loaded.file(NAME)).not.toBeNull()
    await expect(assertZipInflatesWithinLimits(bytes, LIMITS)).rejects.toThrow(/zip/)
  })

  it('refuses a central directory that does not end where the end record starts', async () => {
    // JSZip resolves every offset from another base when bytes come before the archive
    // (it takes the gap as prepended data), so the gate would check other records.
    const name = 'document.xml'
    const make = async (bytes: number) => {
      const zip = new JSZip()
      zip.file(name, Buffer.alloc(bytes), { createFolders: false })
      return (await zip.generateAsync({ type: 'nodebuffer' })) as Buffer
    }
    const directory = (zip: Buffer) => {
      const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
      return { offset: zip.readUInt32LE(eocd + 16), size: zip.readUInt32LE(eocd + 12) }
    }
    // a liar (1 MiB behind a 300-byte claim) behind a decoy: an honest archive laid out so
    // that its central directory sits where the liar's end record points, from the start
    const liar = await make(1024 * KB)
    liar.writeUInt32LE(300, liar.lastIndexOf(Buffer.from(name)) - 46 + 24)
    const honest = await make(300)
    const at = directory(liar)
    const own = directory(honest)
    expect(own.size).toBe(at.size)
    const decoy = Buffer.alloc(at.offset + at.size)
    honest.copy(decoy, 0, 0, own.offset)
    honest.copy(decoy, at.offset, own.offset, own.offset + own.size)
    const archive = Buffer.concat([decoy, liar])
    // JSZip takes the decoy as prepended bytes and inflates the liar's whole payload
    const read = await JSZip.loadAsync(archive)
    await expect(read.file(name)!.async('uint8array')).rejects.toThrow(/size mismatch/)
    await expect(assertZipInflatesWithinLimits(archive, LIMITS)).rejects.toThrow(
      /central directory/,
    )
    await expect(assertZipInflatesWithinLimits(honest, LIMITS)).resolves.toBeUndefined()
  })

  it('keeps the default policy shared with the engines', () => {
    expect(DEFAULT_ZIP_LIMITS.maxParts).toBe(10000)
    // owner decision 2026-11-13 (docs/spec/quality.md, Malformed files)
    expect(DEFAULT_ZIP_LIMITS.maxPartBytes).toBe(256 * 1024 * 1024)
    expect(DEFAULT_ZIP_LIMITS.maxTotalBytes).toBe(512 * 1024 * 1024)
  })
})

describe('directory entries', () => {
  it('refuses a directory name that carries data, which an unzip would still inflate', async () => {
    // a name ending in '/' is a directory to the gate, but fflate and others inflate
    // its payload all the same; 1 MiB of zeros compresses to about 1 KiB
    const bytes = await onePart(1 * MB, 1 * MB, { name: 'payload/' })
    const small = { maxParts: 10, maxPartBytes: 1 * KB, maxTotalBytes: 2 * KB }
    await expect(assertZipInflatesWithinLimits(bytes, small)).rejects.toThrow(/directory/)
  })

  it('refuses a directory entry that declares no bytes and carries some', async () => {
    for (const method of [undefined, 'store'] as const) {
      const bytes = await onePart(300, 0, { method, name: 'payload/' })
      await expect(assertZipInflatesWithinLimits(bytes, LIMITS)).rejects.toThrow(
        'directory entry payload/ carries data',
      )
    }
  })

  it('refuses a directory entry that declares any uncompressed bytes', async () => {
    // fflate's unzipSync allocates what a deflated entry declares, a directory included
    const zip = new JSZip()
    zip.folder('word')
    zip.file('word/document.xml', '<w:document/>')
    const bytes = (await zip.generateAsync({ type: 'nodebuffer' })) as Buffer
    // JSZip writes the folder's records first
    const central = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
    expect(bytes.toString('latin1', central + 46, central + 51)).toBe('word/')
    for (const method of [0, 8]) {
      const lying = Buffer.from(bytes)
      lying.writeUInt16LE(method, central + 10)
      lying.writeUInt16LE(method, lying.indexOf(Buffer.from('word/')) - 30 + 8)
      lying.writeUInt32LE(1 << 30, central + 24)
      await expect(assertZipInflatesWithinLimits(lying, LIMITS)).rejects.toThrow(/directory/)
    }
  })

  it('takes an entry with the DOS directory attribute as a directory, as JSZip does', async () => {
    // no trailing slash: JSZip still reads it as a directory and never inflates it, while
    // fflate's unzipSync allocates every byte it declares
    const zip = new JSZip()
    for (let i = 0; i < 8; i++) zip.file(`d${i}`, '', { compression: 'DEFLATE' })
    const bytes = (await zip.generateAsync({ type: 'nodebuffer' })) as Buffer
    for (let at = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); at >= 0;) {
      bytes.writeUInt32LE(0x10, at + 38)
      bytes.writeUInt32LE(1536 * KB, at + 24)
      at = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), at + 4)
    }
    expect((await JSZip.loadAsync(bytes)).file(/d0/)).toEqual([])
    await expect(assertZipInflatesWithinLimits(bytes, LIMITS)).rejects.toThrow(/directory/)
  })

  it('accepts ordinary empty directory entries', async () => {
    const zip = new JSZip()
    zip.folder('word/media')
    zip.file('word/document.xml', '<w:document/>')
    const bytes = await zip.generateAsync({ type: 'uint8array' })
    await expect(assertZipInflatesWithinLimits(bytes, LIMITS)).resolves.toBeUndefined()
  })
})

describe('empty entries', () => {
  it('accepts a payload-free DEFLATE file entry as empty', async () => {
    const zip = new JSZip()
    zip.file('word/document.xml', '<w:document/>')
    zip.file('word/empty.bin', new Uint8Array(0))
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'STORE' })
    // both headers of the empty part say DEFLATE, with no compressed bytes (Word writes this)
    const view = Buffer.from(bytes)
    const name = Buffer.from('word/empty.bin')
    for (const [signature, method, nameAt] of [
      [0x04034b50, 8, 30],
      [0x02014b50, 10, 46],
    ] as const)
      for (let at = 0; at < view.length - 4; at++)
        if (view.readUInt32LE(at) === signature && view.subarray(at + nameAt).indexOf(name) === 0)
          view.writeUInt16LE(8, at + method)
    await expect(assertZipInflatesWithinLimits(view, LIMITS)).resolves.toBeUndefined()
  })
})

describe('assertDeclaredSizesWithinLimits', () => {
  it('rejects too many parts by declared count alone', () => {
    const parts: DeclaredPart[] = Array.from({ length: LIMITS.maxParts + 1 }, (_, i) => ({
      name: `p/${i}`,
      usize: 1,
    }))
    expect(() => assertDeclaredSizesWithinLimits(parts, LIMITS)).toThrow(/parts exceeds/)
    expect(() =>
      assertDeclaredSizesWithinLimits([{ name: 'a.xml', usize: 10 }], LIMITS),
    ).not.toThrow()
  })
})
