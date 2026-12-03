// SPDX-License-Identifier: MIT
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  closeSync,
  copyFileSync,
  createReadStream,
  createWriteStream,
  mkdirSync,
  mkdtempSync,
  openSync,
  rmSync,
} from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

/** Split deliveries include picture sources for a complete batch (IMPORT.md). */
const SPLIT_TOTAL = 4 * 1024 ** 3

export async function hashDeliveryFile(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export function joinDeliveryParts(parts, output) {
  return pipeline(async function* () {
    for (const part of parts) yield* createReadStream(part)
  }, createWriteStream(output))
}

let fileZip
/** @param {string} path @param {boolean} split @param {(name: string, size: number) => boolean} [select]
 * @param {(name: string, read: (write: (chunk: Uint8Array) => void) => void) => void} [consume] */
export async function readDeliveryZip(path, split, select, consume) {
  fileZip ??= import('tsx/esm/api').then(({ tsImport }) =>
    tsImport('@gladoffice/platform/file-zip', import.meta.url),
  )
  const { readZipFile } = await fileZip
  const limits = split ? { maxTotalBytes: SPLIT_TOTAL } : undefined
  const fd = openSync(path, 'r')
  try {
    return readZipFile(fd, limits, select, consume)
  } finally {
    closeSync(fd)
  }
}

/** Unpack one checked delivery. Return Info-ZIP's diagnostic when its CRC check fails. */
export async function unpackDelivery(work, zip, dir, split) {
  const temp = mkdtempSync(join(work, 'zip-'))
  try {
    const snapshot = join(temp, 'delivery.zip')
    copyFileSync(zip, snapshot)
    await readDeliveryZip(snapshot, split)
    const test = spawnSync('unzip', ['-tqq', snapshot], { encoding: 'utf8' })
    if (test.status !== 0) return test.stdout + test.stderr
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    execFileSync('unzip', ['-qq', '-o', snapshot, '-d', dir])
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
