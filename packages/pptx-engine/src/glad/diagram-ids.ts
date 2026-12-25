// SPDX-License-Identifier: Apache-2.0
import { Buffer } from 'buffer'
import type { PackageArchive } from '../zip'

const THEIRS = 'urn:genoffice/officeart/'

/**
 * GenOffice's names for its SmartArt layouts, colours and styles, as a file it wrote has them.
 * The vendor rules (tools/upstream.mjs) give the engine our names, so its diagrams are read
 * under those.
 */
export const ownDiagramIds = (xml: string): string =>
  xml.replaceAll(THEIRS, 'urn:gladoffice/officeart/')

/** An edited diagram's parts are all written under our names, as its data part names the others */
export function nameDiagramParts(archive: PackageArchive, paths: Array<string | undefined>): void {
  for (const path of paths) {
    const bytes = path && archive.entries.get(path)
    if (bytes && Buffer.from(bytes).includes(THEIRS))
      archive.entries.set(path, Buffer.from(archive.readText(path)!, 'utf8'))
  }
}
