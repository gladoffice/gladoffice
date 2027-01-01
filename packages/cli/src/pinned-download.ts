// SPDX-License-Identifier: Apache-2.0
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { CliError, EXIT } from './result'

/** the app's origin: the only host a pinned file comes from */
const SITE = 'https://gladoffice.com/'

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

export const unavailableFile = (message: string, suggestion: string) =>
  new CliError(EXIT.unavailable, message, undefined, { reason: 'unavailable', suggestion })

interface PinnedFile {
  /** the file's path on our site */
  from: string
  sha256: string
  /** where the checked copy is kept */
  path: string
  /** what the log calls it */
  name: string
  fetch: typeof globalThis.fetch
  log?: (message: string) => void
  /** advice when it cannot be downloaded, and when the site's file is another one */
  offline: string
  mismatch: string
}

/** The checked copy an earlier download kept, or null. */
export function keptFile(file: Pick<PinnedFile, 'path' | 'sha256'>): Uint8Array | null {
  if (!existsSync(file.path)) return null
  const kept = readFileSync(file.path)
  return sha256(kept) === file.sha256 ? kept : null
}

/** The bytes of a file of our site, downloaded once and checked against its SHA-256 at each use. */
export async function pinnedFile(file: PinnedFile): Promise<Uint8Array> {
  const kept = keptFile(file)
  if (kept) return kept
  const url = SITE + file.from
  file.log?.(`downloading ${file.name} from gladoffice.com`)
  let bytes: Uint8Array
  try {
    // a redirect would reach another host before the hash check
    const response = await file.fetch(url, { redirect: 'error' })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    bytes = new Uint8Array(await response.arrayBuffer())
  } catch (err) {
    throw unavailableFile(`could not download ${url} (${(err as Error).message})`, file.offline)
  }
  if (sha256(bytes) !== file.sha256)
    throw unavailableFile(
      `${url} does not match its pinned SHA-256: the file was not used or kept`,
      file.mismatch,
    )
  mkdirSync(dirname(file.path), { recursive: true })
  // written whole, then renamed: no other process or parallel conversion reads half a file
  const part = `${file.path}.${randomUUID()}.part`
  try {
    writeFileSync(part, bytes)
    renameSync(part, file.path)
  } finally {
    rmSync(part, { force: true })
  }
  return bytes
}
