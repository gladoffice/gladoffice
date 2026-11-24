// SPDX-License-Identifier: Apache-2.0
/**
 * Where a file opens (docs/spec/conversions.md, Unknown files): by its name or MIME type
 * (`kindForFile`), else by its bytes, which `./unknown-file` reads; that module (the magic
 * table, legacy text) loads only for such a file (docs/spec/conversions.md, Budgets).
 */
import type { OfficeFile } from '@gladoffice/platform'
import { editorChoiceFor, fileKind, kindForFile, learnGladKind } from './file-kind'
import type { Route } from './unknown-file'

/**
 * The kind a file opens in, and whether its bytes chose it. Undefined only for an empty
 * file its name does not place: the shell then says it cannot open it.
 */
export async function routeFile(
  file: Pick<OfficeFile, 'name' | 'mimeType' | 'bytes'>,
): Promise<Route | undefined> {
  if (editorChoiceFor(file.name) || fileKind(file.name, file.mimeType)) {
    // a .glad without a `kind` entry: its document.json says Slides, Video or Website & App
    await learnGladKind(file.bytes)
    const kind = kindForFile(file)
    // undefined only for a .pub that is not Publisher's: its bytes decide (viewers.md, More formats)
    if (kind) return { kind }
  }
  if (!file.bytes.byteLength) return undefined
  return (await import('./unknown-file')).routeUnknown(file)
}
