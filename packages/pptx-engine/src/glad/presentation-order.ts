// SPDX-License-Identifier: Apache-2.0
import { firstSlideNumber } from '../page-master'
import type { Slide } from '../types'
import type { PackageArchive } from '../zip'

// A cross-deck link brings its own slide and design, outside the presentation's lists.
export const linkedSlideParts = [
  'ppt/slides/',
  'ppt/slideLayouts/',
  'ppt/slideMasters/',
  'ppt/theme/',
]

export function presentationOrder(archive: PackageArchive, paths: string[]) {
  return {
    positions: new Map(paths.map((path, i) => [path, i])),
    first: firstSlideNumber(archive),
    xml: archive.readText('ppt/presentation.xml'),
  }
}

export function insertedOrder(
  archive: PackageArchive,
  slides: Slide[],
  index: number,
  path: string,
) {
  const paths = slides.map((slide) => slide.path)
  paths.splice(index, 0, path)
  return presentationOrder(archive, paths)
}

// Each insertion changes the slide list. Memoizing the whole XML keeps every prior list alive.
export function defaultStyleXml(xml: string) {
  return /<p:defaultTextStyle\b[^>]*>[\s\S]*?<\/p:defaultTextStyle>/.exec(xml)?.[0]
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
