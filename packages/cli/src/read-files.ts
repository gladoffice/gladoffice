// SPDX-License-Identifier: Apache-2.0
/**
 * The files one command read, so that its write never replaces a newer version
 * (docs/spec/agent-connector.md, A file changed since it was read): by content, never by
 * date, which a sync changes and a copy keeps.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { basename, relative, sep } from 'node:path'
import { GLAD_MEDIA } from '@gladoffice/platform/package-entries'
import { CliError, EXIT } from './result'

/** one command's files by real path, each with the hash of its bytes as first read */
const reads = new AsyncLocalStorage<Map<string, string>>()
/** the one file an apply names by the fingerprint an earlier read gave */
const expected = new AsyncLocalStorage<{ real: string; fingerprint: string; met: boolean }>()

export const withReads = <T>(run: () => T): T => reads.run(new Map(), run)

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** enough of the hash to tell two versions of one file apart, short for an agent to repeat */
const fingerprint = (hex: string) => hex.slice(0, 16)

/** The command read `bytes` from the file at `abs`. */
export function noteRead(abs: string, bytes: Uint8Array): void {
  const files = reads.getStore()
  if (!files) return
  const real = realpathSync(abs)
  if (files.has(real)) return
  const hex = hash(bytes)
  const asked = expected.getStore()
  if (asked?.real === real && !asked.met) {
    if (asked.fingerprint !== fingerprint(hex))
      throw stale(real, 'has changed since the read that gave this fingerprint')
    // read again after its own write (forgetRead), the file is another version
    asked.met = true
  }
  files.set(real, hex)
}

/** What names the file at `abs` as the command read it; undefined for a folder. */
export function readFingerprint(abs: string): string | undefined {
  const hex = reads.getStore()?.get(realpathSync(abs))
  return hex && fingerprint(hex)
}

/** `run`, which refuses the file at `abs` (`stale`) unless it is the one `asked` names. */
export function expectingFile<T>(abs: string, asked: string, run: () => T): T {
  const real = realpathSync(abs)
  if (!statSync(real).isFile())
    throw new CliError(
      EXIT.usage,
      `${basename(real)} is a folder, which has no fingerprint`,
      undefined,
      { reason: 'invalid_argument' },
    )
  return expected.run({ real, fingerprint: asked, met: false }, run)
}

/** The command wrote the file: it is its own now, and may be written again. */
export const forgetRead = (real: string) => void reads.getStore()?.delete(real)

export const stale = (real: string, what: string) =>
  new CliError(
    EXIT.file,
    `${basename(real)} ${what}. Nothing was written.`,
    { path: real },
    {
      reason: 'stale',
      suggestion: 'read the file again and repeat the edit on what it holds now',
    },
  )

const DELETED = 'was deleted by another program since it was read'
export const CHANGED = 'was changed on disk by another program since it was read'

/** Refuse (`stale`) when the command read the file at `real` and it holds something else now. */
export function assertUnchanged(real: string): void {
  const read = reads.getStore()?.get(real)
  if (read === undefined) return
  const before = statSync(real, { throwIfNoEntry: false })
  if (!before) throw stale(real, DELETED)
  const same = hash(readFileSync(real)) === read
  // looked at again: hashing a large file takes long enough for another save
  const now = statSync(real, { throwIfNoEntry: false })
  if (!same || now?.ino !== before.ino || now.mtimeMs !== before.mtimeMs) throw stale(real, CHANGED)
}

/**
 * The same for every file the command read in the package folder `root` (a real path). A
 * medium is left out: its name is its content's hash.
 */
export function assertFolderUnchanged(root: string): void {
  for (const real of reads.getStore()?.keys() ?? [])
    if (real.startsWith(root + sep) && !GLAD_MEDIA.test(relative(root, real).replaceAll(sep, '/')))
      assertUnchanged(real)
}
