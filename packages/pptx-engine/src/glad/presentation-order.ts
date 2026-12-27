// SPDX-License-Identifier: Apache-2.0
import { firstSlideNumber } from '../page-master'
import type { PackageArchive } from '../zip'

export function presentationOrder(archive: PackageArchive, paths: string[]) {
  return {
    positions: new Map(paths.map((path, i) => [path, i])),
    first: firstSlideNumber(archive),
    xml: archive.readText('ppt/presentation.xml'),
  }
}

export type PresentationOrder = ReturnType<typeof presentationOrder>

export function slideNumber(archive: PackageArchive, path: string, order?: PresentationOrder) {
  try {
    order ??= presentationOrder(archive, archive.readPresentation().slidePaths)
    const index = order.positions.get(path)
    if (index !== undefined) return order.first + index
  } catch {
    // A standalone slide can still render without a slide number.
  }
}
