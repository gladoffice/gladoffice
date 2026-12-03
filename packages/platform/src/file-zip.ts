// SPDX-License-Identifier: Apache-2.0
import { fstatSync, readSync } from 'node:fs'
import { readZipPayload } from './unzip-capped'
import {
  assertDeclaredSizesWithinLimits,
  DEFAULT_ZIP_LIMITS,
  locateFileCentralDirectory,
  readCentralRecords,
  ZIP_TAIL_BYTES,
  zipEntryDataStart,
  type CentralRecord,
  type ZipLimits,
} from '@gladoffice/zip-gate'

export type ZipSource = number | Uint8Array

export function readAt(input: ZipSource, offset: number, length: number): Buffer {
  if (typeof input !== 'number')
    return Buffer.from(input.buffer, input.byteOffset, input.byteLength).subarray(
      offset,
      offset + length,
    )
  const buf = Buffer.alloc(length)
  let done = 0
  while (done < length) {
    const n = readSync(input, buf, done, length - done, offset + done)
    if (!n) throw new Error('zip: unexpected end of file')
    done += n
  }
  return buf
}

/** Reserve every declaration before following local headers or reading any payload. */
export function fileZipDirectory(
  input: ZipSource,
  limits: ZipLimits,
  check?: (records: CentralRecord[]) => void,
) {
  const size = typeof input === 'number' ? fstatSync(input).size : input.byteLength
  const tail = Math.min(size, ZIP_TAIL_BYTES)
  const location = locateFileCentralDirectory(
    readAt(input, size - tail, tail),
    size,
    limits.maxParts,
  )
  if (!location) return null
  const records = readCentralRecords(readAt(input, location.offset, location.size), location)
  for (const r of records)
    r.name = Buffer.from(r.rawName).toString(r.flags & 0x800 ? 'utf8' : 'latin1')
  assertDeclaredSizesWithinLimits(records, limits)
  check?.(records)
  return records.map((r) => ({
    ...r,
    dataStart: zipEntryDataStart(r, readAt(input, r.localOffset, 30 + r.rawName.length), size),
  }))
}

/** Gate a delivery from its handle, keeping only the parts its importer needs. */
export function readZipFile(
  source: ZipSource,
  limits: Partial<ZipLimits> = {},
  select?: (name: string, size: number) => boolean,
  consume?: (name: string, read: (output: (chunk: Uint8Array) => void) => void) => void,
): Record<string, Uint8Array> {
  const entries = fileZipDirectory(source, { ...DEFAULT_ZIP_LIMITS, ...limits })
  if (!entries) throw new Error('zip: end of central directory not found')
  const files: Record<string, Uint8Array> = Object.create(null)
  for (const entry of entries) {
    const keep = !entry.directory && select?.(entry.name, entry.usize)
    const read = (output?: (chunk: Uint8Array) => void) => {
      const size = readZipPayload((at, len) => readAt(source, at, len), entry, output)
      if (size !== entry.usize)
        throw new Error(`zip rejected: ${entry.name} holds fewer bytes than it declares`)
    }
    if (!keep) read()
    else if (consume) consume(entry.name, read)
    else {
      const chunks: Uint8Array[] = []
      read((chunk) => chunks.push(chunk))
      files[entry.name] = Buffer.concat(chunks, entry.usize)
    }
  }
  return files
}
