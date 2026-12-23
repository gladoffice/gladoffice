// SPDX-License-Identifier: Apache-2.0
/**
 * Our own 7z reader (docs/spec/viewers.md, Archive), loaded only when a `.7z` opens: the
 * signature header, plain or packed headers, folders whose coders form a chain of LZMA,
 * LZMA2, Deflate or Copy with the x86 BCJ or Delta filters, and the file list with
 * names, sizes, folders and dates. Refused: encryption (AES); unsupported: PPMd, BZip2,
 * BCJ2 and the other branch filters (such entries are listed and say so when opened).
 */
import { inflateSync } from 'fflate'
import { atOnce, inSlices } from '@gladoffice/platform/slices'
import { ArchiveError, ENTRY_LIMIT, type Entry } from './archive'
import { bcjX86, CorruptError, delta, lzma, lzma2 } from './lzma'

const ID = {
  end: 0,
  header: 1,
  archiveProperties: 2,
  additionalStreams: 3,
  mainStreams: 4,
  files: 5,
  packInfo: 6,
  unpackInfo: 7,
  subStreams: 8,
  size: 9,
  crc: 10,
  folder: 11,
  unpackSize: 12,
  numUnpackStream: 13,
  emptyStream: 14,
  emptyFile: 15,
  name: 17,
  mtime: 20,
  encodedHeader: 23,
}

class Reader {
  at = 0
  constructor(readonly bytes: Uint8Array) {}
  byte(): number {
    const b = this.bytes[this.at++]
    if (b === undefined) throw new ArchiveError('corrupt')
    return b
  }
  /** 7z's variable-length number */
  number(): number {
    const first = this.byte()
    let mask = 0x80
    let value = 0
    for (let i = 0; i < 8; i++) {
      if ((first & mask) === 0) return value + (first & (mask - 1)) * 2 ** (8 * i)
      value += this.byte() * 2 ** (8 * i)
      mask >>>= 1
    }
    return value
  }
  /**
   * how many items a list of the header holds: each takes at least a bit of what is left,
   * so a crafted count never makes an array of billions (area review 2026-12-17)
   */
  count(): number {
    const count = this.number()
    if (count > this.room()) throw new ArchiveError('corrupt')
    return count
  }
  room(): number {
    return (this.bytes.length - this.at) * 8
  }
  take(length: number): Uint8Array {
    if (this.at + length > this.bytes.length) throw new ArchiveError('corrupt')
    const out = this.bytes.subarray(this.at, this.at + length)
    this.at += length
    return out
  }
  bits(count: number): boolean[] {
    const out: boolean[] = []
    let byte = 0
    for (let i = 0; i < count; i++) {
      if (i % 8 === 0) byte = this.byte()
      out.push((byte & (0x80 >>> (i % 8))) !== 0)
    }
    return out
  }
  /** an "all defined" byte, then a bit vector when they are not */
  defined(count: number): boolean[] {
    return this.byte() ? new Array<boolean>(count).fill(true) : this.bits(count)
  }
  expect(id: number) {
    if (this.number() !== id) throw new ArchiveError('corrupt')
  }
}

interface Coder {
  id: string
  inputs: number
  outputs: number
  props: Uint8Array
}

interface Folder {
  coders: Coder[]
  bindPairs: Array<{ input: number; output: number }>
  packed: number[]
  unpackSizes: number[]
  /** the folder's own digest is stored */
  crc?: boolean
}

interface Streams {
  packPos: number
  packSizes: number[]
  folders: Folder[]
  /** per folder: the sizes of the files it holds */
  subSizes: number[][]
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')

function readFolder(r: Reader): Folder {
  const coders: Coder[] = []
  const count = r.count()
  for (let i = 0; i < count; i++) {
    const flags = r.byte()
    const id = hex(r.take(flags & 0x0f))
    const simple = (flags & 0x10) === 0
    const inputs = simple ? 1 : r.number()
    const outputs = simple ? 1 : r.number()
    const props = flags & 0x20 ? r.take(r.number()) : new Uint8Array(0)
    if (flags & 0x80) throw new ArchiveError('method')
    coders.push({ id, inputs, outputs, props })
  }
  const outputs = coders.reduce((n, c) => n + c.outputs, 0)
  const inputs = coders.reduce((n, c) => n + c.inputs, 0)
  const bindPairs: Folder['bindPairs'] = []
  for (let i = 0; i < outputs - 1; i++) bindPairs.push({ input: r.number(), output: r.number() })
  const packedCount = inputs - bindPairs.length
  const packed: number[] = []
  if (packedCount === 1) {
    for (let i = 0; i < inputs; i++)
      if (!bindPairs.some((p) => p.input === i)) {
        packed.push(i)
        break
      }
  } else for (let i = 0; i < packedCount; i++) packed.push(r.number())
  return { coders, bindPairs, packed, unpackSizes: [] }
}

/** the folder's own output: the one no bind pair consumes */
function mainOutput(folder: Folder): number {
  for (let i = 0; i < folder.unpackSizes.length; i++)
    if (!folder.bindPairs.some((p) => p.output === i)) return i
  throw new ArchiveError('corrupt')
}

const folderSize = (folder: Folder) => folder.unpackSizes[mainOutput(folder)] ?? 0

function readStreams(r: Reader): Streams {
  const streams: Streams = { packPos: 0, packSizes: [], folders: [], subSizes: [] }
  for (;;) {
    const id = r.number()
    if (id === ID.end) break
    if (id === ID.packInfo) {
      streams.packPos = r.number()
      const count = r.count()
      for (;;) {
        const sub = r.number()
        if (sub === ID.end) break
        if (sub === ID.size) for (let i = 0; i < count; i++) streams.packSizes.push(r.number())
        else if (sub === ID.crc) {
          const defined = r.defined(count)
          r.take(4 * defined.filter(Boolean).length)
        } else throw new ArchiveError('corrupt')
      }
    } else if (id === ID.unpackInfo) {
      r.expect(ID.folder)
      const count = r.count()
      if (r.byte() !== 0) throw new ArchiveError('corrupt')
      for (let i = 0; i < count; i++) streams.folders.push(readFolder(r))
      r.expect(ID.unpackSize)
      for (const folder of streams.folders) {
        const outputs = folder.coders.reduce((n, c) => n + c.outputs, 0)
        for (let i = 0; i < outputs; i++) folder.unpackSizes.push(r.number())
      }
      for (;;) {
        const sub = r.number()
        if (sub === ID.end) break
        if (sub === ID.crc) {
          const defined = r.defined(count)
          defined.forEach((d, i) => (streams.folders[i]!.crc = d))
          r.take(4 * defined.filter(Boolean).length)
        } else throw new ArchiveError('corrupt')
      }
    } else if (id === ID.subStreams) {
      const counts = streams.folders.map(() => 1)
      let sub = r.number()
      if (sub === ID.numUnpackStream) {
        let total = 0
        for (let i = 0; i < counts.length; i++) total += counts[i] = r.count()
        if (total > r.room()) throw new ArchiveError('corrupt')
        sub = r.number()
      }
      streams.subSizes = streams.folders.map((folder, i) => {
        const n = counts[i]!
        return n === 0 ? [] : n === 1 ? [folderSize(folder)] : new Array<number>(n).fill(0)
      })
      if (sub === ID.size) {
        streams.folders.forEach((folder, i) => {
          const n = counts[i]!
          if (n < 2) return
          let sum = 0
          for (let k = 0; k < n - 1; k++) sum += streams.subSizes[i]![k] = r.number()
          if (sum > folderSize(folder)) throw new ArchiveError('corrupt')
          streams.subSizes[i]![n - 1] = folderSize(folder) - sum
        })
        sub = r.number()
      }
      while (sub !== ID.end) {
        if (sub !== ID.crc) throw new ArchiveError('corrupt')
        // a digest per file, except where a folder's own digest stands for its one file
        const count = counts.reduce(
          (n, c, i) => n + (c === 1 && streams.folders[i]!.crc ? 0 : c),
          0,
        )
        const defined = r.defined(count)
        r.take(4 * defined.filter(Boolean).length)
        sub = r.number()
      }
    } else throw new ArchiveError('corrupt')
  }
  if (!streams.subSizes.length) streams.subSizes = streams.folders.map((f) => [folderSize(f)])
  return streams
}

const AES = '06f10701'

function checkMethods(streams: Streams) {
  for (const folder of streams.folders)
    if (folder.coders.some((c) => c.id === AES)) throw new ArchiveError('encrypted')
}

/**
 * A solid folder is decoded whole (into its declared size) to read any file in it, so it
 * gets one entry's limit, not the archive total (security review 2026-11-13).
 */
export const FOLDER_LIMIT = ENTRY_LIMIT
export const folderTooLarge = (size: number) => size > FOLDER_LIMIT

function* runCoder(coder: Coder, input: Uint8Array, size: number): Generator<void, Uint8Array> {
  if (folderTooLarge(size)) throw new ArchiveError('tooLarge')
  try {
    switch (coder.id) {
      case '00':
        return input.slice(0, size)
      case '21':
        return yield* lzma2(input, size)
      case '030101':
        return yield* lzma(input, coder.props, size)
      case '040108': {
        const out = inflateSync(input, { out: new Uint8Array(size) })
        if (out.length !== size) throw new CorruptError()
        return out
      }
      case '03030103':
        return bcjX86(input.slice(0, size))
      case '03':
        return delta(input.slice(0, size), coder.props)
    }
  } catch (error) {
    if (error instanceof ArchiveError) throw error
    throw new ArchiveError('corrupt')
  }
  throw new ArchiveError('method')
}

/** the folder's bytes; its coders form a chain of one-input, one-output steps */
function* decodeFolder(
  bytes: Uint8Array,
  streams: Streams,
  index: number,
): Generator<void, Uint8Array> {
  const folder = streams.folders[index]!
  let packStart = 32 + streams.packPos
  let packIndex = 0
  for (let i = 0; i < index; i++) packIndex += streams.folders[i]!.packed.length
  for (let i = 0; i < packIndex; i++) packStart += streams.packSizes[i]!
  if (folder.coders.some((c) => c.inputs !== 1 || c.outputs !== 1)) throw new ArchiveError('method')
  function* output(out: number): Generator<void, Uint8Array> {
    // coders have one output each, so output `out` is coder `out`'s, and so is its input
    const coder = folder.coders[out]!
    const bound = folder.bindPairs.find((p) => p.input === out)
    let input: Uint8Array
    if (bound) input = yield* output(bound.output)
    else {
      const k = folder.packed.indexOf(out)
      if (k < 0) throw new ArchiveError('corrupt')
      let start = packStart
      for (let i = 0; i < k; i++) start += streams.packSizes[packIndex + i]!
      const size = streams.packSizes[packIndex + k]!
      if (start + size > bytes.length) throw new ArchiveError('corrupt')
      input = bytes.subarray(start, start + size)
    }
    return yield* runCoder(coder, input, folder.unpackSizes[out]!)
  }
  return yield* output(mainOutput(folder))
}

function filetime(r: Reader): Date {
  const low = r.byte() + r.byte() * 2 ** 8 + r.byte() * 2 ** 16 + r.byte() * 2 ** 24
  const high = r.byte() + r.byte() * 2 ** 8 + r.byte() * 2 ** 16 + r.byte() * 2 ** 24
  // 100 ns ticks since 1601
  return new Date((high * 2 ** 32 + low) / 10_000 - 11_644_473_600_000)
}

export function read7z(bytes: Uint8Array): Entry[] {
  if (bytes.length < 32) throw new ArchiveError('corrupt')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const nextOffset = view.getUint32(12, true) + view.getUint32(16, true) * 2 ** 32
  const nextSize = view.getUint32(20, true) + view.getUint32(24, true) * 2 ** 32
  if (nextSize === 0) return []
  const start = 32 + nextOffset
  if (start + nextSize > bytes.length) throw new ArchiveError('corrupt')
  let r = new Reader(bytes.subarray(start, start + nextSize))
  let id = r.number()
  // 7-Zip packs a header once; a header that unpacks to itself would loop forever
  for (let level = 0; id === ID.encodedHeader; level++) {
    if (level === 2) throw new ArchiveError('corrupt')
    const packed = readStreams(r)
    checkMethods(packed)
    r = new Reader(atOnce(decodeFolder(bytes, packed, 0)))
    id = r.number()
  }
  if (id !== ID.header) throw new ArchiveError('corrupt')
  let streams: Streams = { packPos: 0, packSizes: [], folders: [], subSizes: [] }
  const names: string[] = []
  let emptyStream: boolean[] = []
  let emptyFile: boolean[] = []
  let mtimes: Array<Date | undefined> = []
  let fileCount = 0
  for (;;) {
    id = r.number()
    if (id === ID.end) break
    if (id === ID.archiveProperties) {
      for (;;) {
        if (r.number() === ID.end) break
        r.take(r.number())
      }
    } else if (id === ID.additionalStreams) readStreams(r)
    else if (id === ID.mainStreams) streams = readStreams(r)
    else if (id === ID.files) {
      fileCount = r.count()
      for (;;) {
        const type = r.number()
        if (type === ID.end) break
        const size = r.number()
        const end = r.at + size
        if (type === ID.emptyStream) emptyStream = r.bits(fileCount)
        else if (type === ID.emptyFile) emptyFile = r.bits(emptyStream.filter(Boolean).length)
        else if (type === ID.name) {
          if (r.byte() !== 0) throw new ArchiveError('corrupt')
          const text = new TextDecoder('utf-16le').decode(r.take(end - r.at))
          // one by one: spread as arguments, about 125,000 names overflow the stack
          for (const name of text.split('\0').slice(0, fileCount)) names.push(name)
        } else if (type === ID.mtime) {
          const defined = r.defined(fileCount)
          if (r.byte() !== 0) throw new ArchiveError('corrupt')
          mtimes = defined.map((d) => (d ? filetime(r) : undefined))
        }
        r.at = end
      }
    } else throw new ArchiveError('corrupt')
  }
  checkMethods(streams)

  // only the last unpacked folder (up to 500 MB) is kept: entries are read in archive
  // order, so one folder at a time serves Extract all
  let last: { folder: number; data: Promise<Uint8Array> } | undefined
  const entries: Entry[] = []
  let folder = 0
  let inFolder = 0
  let offset = 0
  let emptyIndex = 0
  for (let i = 0; i < fileCount; i++) {
    const path = (names[i] ?? `${i}`).replace(/\\/g, '/')
    const modified = mtimes[i]
    if (emptyStream[i]) {
      const isFile = emptyFile[emptyIndex++] ?? false
      entries.push({
        path,
        dir: !isFile,
        size: 0,
        modified,
        read: async () => new Uint8Array(0),
      })
      continue
    }
    while (folder < streams.folders.length && inFolder >= (streams.subSizes[folder]?.length ?? 0)) {
      folder++
      inFolder = 0
      offset = 0
    }
    if (folder >= streams.folders.length) throw new ArchiveError('corrupt')
    const size = streams.subSizes[folder]![inFolder]!
    const at = { folder, offset }
    const single = streams.subSizes[folder]!.length === 1
    const entry: Entry = {
      path,
      dir: false,
      size,
      packed: single ? sumPacked(streams, folder) : undefined,
      modified,
      // a folder too large to unpack keeps every file in it from being unpacked
      blocked: folderTooLarge(folderSize(streams.folders[folder]!)),
      read: async () => {
        if (entry.blocked) throw new ArchiveError('tooLarge')
        if (last?.folder !== at.folder) {
          // the old folder is let go, and its decoding waited for, before the next one starts:
          // two are never held
          const before = last?.data.then(
            () => {},
            () => {},
          )
          last = {
            folder: at.folder,
            data: Promise.resolve(before).then(() =>
              inSlices(decodeFolder(bytes, streams, at.folder)),
            ),
          }
        }
        const held = last
        try {
          return (await held.data).slice(at.offset, at.offset + size)
        } catch (error) {
          // memory may be free at the next try
          if (last === held) last = undefined
          throw error
        }
      },
    }
    entries.push(entry)
    offset += size
    inFolder++
  }
  return entries
}

function sumPacked(streams: Streams, index: number): number {
  let packIndex = 0
  for (let i = 0; i < index; i++) packIndex += streams.folders[i]!.packed.length
  let sum = 0
  for (let i = 0; i < streams.folders[index]!.packed.length; i++)
    sum += streams.packSizes[packIndex + i]!
  return sum
}
