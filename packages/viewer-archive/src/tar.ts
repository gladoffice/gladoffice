// SPDX-License-Identifier: Apache-2.0
/**
 * Our own small tar reader: ustar, GNU long names and pax paths and sizes. Files and
 * folders are listed; links and devices are left out.
 */
import { ArchiveError, type Entry } from './archive'

const decoder = new TextDecoder()

function field(header: Uint8Array, start: number, length: number): string {
  const bytes = header.subarray(start, start + length)
  const end = bytes.indexOf(0)
  return decoder.decode(end < 0 ? bytes : bytes.subarray(0, end))
}

function number(header: Uint8Array, start: number, length: number): number {
  if (header[start]! & 0x80) {
    // base-256 (GNU) for values octal cannot hold
    let value = header[start]! & 0x7f
    for (let i = 1; i < length; i++) value = value * 256 + header[start + i]!
    return value
  }
  const text = field(header, start, length).trim()
  return text ? parseInt(text, 8) : 0
}

function checksumOk(header: Uint8Array): boolean {
  let sum = 0
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : header[i]!
  return sum === number(header, 148, 8)
}

/** `length key=value\n` records */
function pax(data: Uint8Array): Map<string, string> {
  const records = new Map<string, string>()
  let at = 0
  while (at < data.length) {
    const space = data.indexOf(0x20, at)
    if (space < 0) break
    const length = parseInt(decoder.decode(data.subarray(at, space)), 10)
    if (!(length > 0)) break
    const record = decoder.decode(data.subarray(space + 1, at + length - 1))
    const eq = record.indexOf('=')
    if (eq > 0) records.set(record.slice(0, eq), record.slice(eq + 1))
    at += length
  }
  return records
}

export function readTar(bytes: Uint8Array): Entry[] {
  const entries: Entry[] = []
  let at = 0
  let longName: string | undefined
  let paxRecords: Map<string, string> | undefined
  while (at + 512 <= bytes.length) {
    const header = bytes.subarray(at, at + 512)
    if (header.every((b) => b === 0)) break
    if (!checksumOk(header)) throw new ArchiveError(entries.length ? 'corrupt' : 'unknown')
    const type = String.fromCharCode(header[156]!)
    const paxSize = paxRecords?.get('size')
    const size = paxSize !== undefined ? Number(paxSize) : number(header, 124, 12)
    const start = at + 512
    // a negative size would step back onto this header again and again
    if (!(size >= 0) || start + size > bytes.length) throw new ArchiveError('corrupt')
    at = start + Math.ceil(size / 512) * 512
    const data = () => bytes.subarray(start, start + size)
    if (type === 'L') {
      longName = field(data(), 0, size)
      continue
    }
    if (type === 'x') {
      paxRecords = pax(data())
      continue
    }
    if (type === 'K' || type === 'g') continue
    let path = field(header, 0, 100)
    if (field(header, 257, 5) === 'ustar') {
      const prefix = field(header, 345, 155)
      if (prefix) path = `${prefix}/${path}`
    }
    path = paxRecords?.get('path') ?? longName ?? path
    const mtime = Number(paxRecords?.get('mtime') ?? number(header, 136, 12))
    longName = paxRecords = undefined
    const dir = type === '5'
    if (!dir && type !== '0' && type !== '\0' && type !== '7') continue
    const entry: Entry = {
      path: path.replace(/\/+$/, ''),
      dir,
      size: dir ? 0 : size,
      modified: mtime ? new Date(mtime * 1000) : undefined,
      read: async () => {
        if (entry.blocked) throw new ArchiveError('tooLarge')
        return data().slice()
      },
    }
    entries.push(entry)
  }
  return entries
}
