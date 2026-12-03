// SPDX-License-Identifier: Apache-2.0
/**
 * The platform's one check before every write (docs/format/gladaudio.md, Versions and
 * extensions) at the CLI's paths: `writeChecked` and a package folder's write run it, so
 * render, apply, pack, unpack and a live tab's save never write over an audio project of a
 * newer version, nor over one whose version cannot be read. A path not there passes.
 */
import { lstatSync, openAsBlob } from 'node:fs'
import { basename } from 'node:path'
import {
  assertWritableTarget,
  blobReader,
  type WriteTarget,
} from '@gladoffice/platform/write-guard'
import { nodeDirectory } from './node-directory'
import { CliError, EXIT } from './result'

/**
 * The refusal to write over a package of a newer minor (docs/format/README.md, Versions and
 * extensions): this version ignored fields of it, and saving would lose them.
 */
export const readOnlyPackage = (abs: string): CliError =>
  new CliError(
    EXIT.file,
    `${basename(abs.replace(/[\\/]+$/, ''))} was made by a newer GladOffice and is read-only: this version never writes over it`,
    undefined,
    {
      reason: 'output_exists',
      suggestion: 'write a copy with --out <path> (Save As), or update GladOffice',
    },
  )

/** Refuse to write `bytes` at `abs` over a newer project, or one whose version cannot be read. */
export async function assertWritable(abs: string, bytes?: Uint8Array | string): Promise<void> {
  let folder: boolean
  try {
    folder = lstatSync(abs).isDirectory()
  } catch {
    return // not there: a new file
  }
  const name = basename(abs.replace(/[\\/]+$/, ''))
  const target: WriteTarget = folder
    ? { kind: 'folder', name, dir: nodeDirectory(abs) }
    : { kind: 'file', name, open: async () => blobReader(await openAsBlob(abs)) }
  try {
    await assertWritableTarget(target, typeof bytes === 'string' ? undefined : bytes)
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    if (code === 'newer-file' || code === 'newer-package') throw readOnlyPackage(abs)
    if (code === 'unchecked-target')
      throw new CliError(EXIT.file, (error as Error).message, undefined, {
        reason: 'output_exists',
        suggestion: 'write to another path, or check the file there',
      })
    throw error
  }
}
