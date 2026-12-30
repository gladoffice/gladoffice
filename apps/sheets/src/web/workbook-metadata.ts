// SPDX-License-Identifier: Apache-2.0
import type { OfficeFile } from '@gladoffice/platform'
import { contentDigest } from '@gladoffice/platform/content-digest'
import { workbookFileSchema, type WorkbookFile } from '../shared/desktop-api'

/**
 * The engine's open result plus what the browser knows about the file, checked strictly.
 * `sha256` is the file's hash when the worker computed it.
 */
export async function workbookMetadata(
  raw: Record<string, unknown>,
  file: Pick<OfficeFile, 'id' | 'name' | 'bytes'>,
  isNew = false,
  sha256?: string,
): Promise<WorkbookFile> {
  return workbookFileSchema.parse({
    ...raw,
    name: file.name,
    path: file.id,
    sha256: sha256 ?? (await contentDigest(file.bytes)),
    fileBytes: file.bytes.byteLength,
    readOnly: false,
    unsavedNew: isNew,
  })
}
