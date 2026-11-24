// SPDX-License-Identifier: Apache-2.0
// The kind a .glad exports as in Batch convert (conversions.md 10.7), apart from file-kind.ts
// so its reader's imports stay out of the shell's first load.
import { isGladPackage } from '@gladoffice/platform/zip-head'
import type { DesignBlank } from '@gladoffice/platform'
import { gladKind } from './file-kind'

/**
 * how a .glad exports (Batch convert's targets, conversions.md 10.7): its own kind, else as
 * the artboard decides for a document that does not say (`resolveKind`): several landscape
 * pages read as a deck, anything else as a design. Only a package without a kind entry is
 * read, with the reader the editor opens it with; undefined when it is not a valid .glad.
 */
export async function gladExportKind(bytes: Uint8Array): Promise<DesignBlank['kind'] | undefined> {
  const own = gladKind(bytes)
  if (own) return own
  if (!isGladPackage(bytes)) return undefined
  try {
    const [{ readGlad }, { resolveKind }] = await Promise.all([
      import('@gladoffice/artboard/export/glad-package'),
      import('@gladoffice/artboard/export/html/kind'),
    ])
    return resolveKind(await readGlad(bytes))
  } catch {
    return undefined
  }
}
