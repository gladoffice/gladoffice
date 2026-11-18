// SPDX-License-Identifier: Apache-2.0
// A library picture as a file (docs/spec/libraries.md, 3 and 7): its bytes fetched from the
// picture library, for a new Image tab, an applied document or a design editor's insert.
import type { OfficeFile } from '@gladoffice/platform'
import type { LibraryPick } from './source'

/** the chosen picture's file, named after its file in the library */
export async function pictureFile({ name, url }: LibraryPick): Promise<OfficeFile> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${name}: HTTP ${response.status}`)
  const blob = await response.blob()
  return {
    id: crypto.randomUUID(),
    name,
    bytes: new Uint8Array(await blob.arrayBuffer()),
    mimeType: blob.type || 'image/webp',
    lastModified: Date.now(),
  }
}
