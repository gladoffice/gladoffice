// SPDX-License-Identifier: Apache-2.0
import type { PackageArchive } from '../zip'

const TWIN: Record<string, string> = { jpg: 'jpeg', jpeg: 'jpg' }

/** The extension to write a picture under: .jpg and .jpeg are one format, so the spelling of a
 * part that already holds these bytes, and the engine then shares that part */
export function sharedPictureExt(archive: PackageArchive, bytes: Uint8Array, ext: string): string {
  const twin = TWIN[ext]
  if (!twin) return ext
  for (const [path, held] of archive.entries)
    if (
      path.startsWith('ppt/media/') &&
      path.endsWith(`.${twin}`) &&
      held.length === bytes.length &&
      held.every((byte, i) => byte === bytes[i])
    )
      return twin
  return ext
}
