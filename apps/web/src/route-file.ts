// SPDX-License-Identifier: Apache-2.0
/**
 * Where a file opens (docs/spec/conversions.md, Unknown files): by its name or MIME type
 * (`kindForFile`), else by its bytes, which `./unknown-file` reads; that module (the magic
 * table, legacy text) loads only for such a file (docs/spec/conversions.md, Budgets).
 */
import type { OfficeFile } from '@gladoffice/platform'
import { editorChoiceFor, fileKind, kindForFile } from './file-kind'
import type { Route } from './unknown-file'

/**
 * The kind a file opens in, and whether its bytes chose it. Undefined only for an empty
 * file its name does not place: the shell then says it cannot open it.
 */
export async function routeFile(
  file: Pick<OfficeFile, 'name' | 'mimeType' | 'bytes'>,
): Promise<Route | undefined> {
  if (editorChoiceFor(file.name) || fileKind(file.name, file.mimeType))
    return { kind: kindForFile(file)! }
  if (!file.bytes.byteLength) return undefined
  return (await import('./unknown-file')).routeUnknown(file)
}
