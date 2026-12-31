// SPDX-License-Identifier: Apache-2.0
// The package's entry: upstream's engine, with what GladOffice adds to it (UPSTREAM.md)
import * as engine from '../index'
import { dropUnusedAuthors } from './comment-authors'
import { beginParseMemo, endParseMemo, withParseMemo } from './parse-memo'
import { type CopiedSlide, fitBundle } from './paste-fit'
import { defaultStyleXml } from './presentation-order'
import { removeLinksToSlide, slideRef } from './slide-links'

export * from '../index'
export { labelAlt, shapeAlt, withShapeAlt } from '@gladoffice/ooxml-repair/alt-text'
export { chartExtension } from './chart-mark'
export {
  getSlideAnimations,
  patchSlideTimingXml,
  readSlideTimingXml,
  setSlideAnimations,
} from './chart-build'
export {
  chartBook,
  type ChartBook,
  chartPartOf,
  putChartBook,
  replacedChartWorkbooks,
} from './chart-book'
export {
  addChart,
  buildChartSpaceXml,
  editChartElement,
  type ChartText,
  type NewChartOptions,
  setChartData,
} from './chart-text'
export { coverCrop } from './cover-crop'
export { footerBoxName, footerBoxOf, requestedFooter } from './footer-boxes'
export { liesOnItsSide } from './lying'
export { withParseMemo } from './parse-memo'
export { scaleTableGrid } from './table-scale'
export { nextCNvPrId } from '../insert'
export {
  removePartWithOwnedResources,
  removeRelationshipAndCollectOwnedTarget,
} from '../resource-cleanup'
export { decodeNumericCharRefs } from '../xml-utils'
export { writeSheet } from './chart-cells'
export { relsPathFor, resolveTarget } from '../zip'

export const openPptx: typeof engine.openPptx = (...args) =>
  withParseMemo(() => engine.openPptx(...args))

export const reparseDeck: typeof engine.reparseDeck = (opened) => {
  beginParseMemo()
  try {
    return engine.reparseDeck(opened)
  } finally {
    endParseMemo()
  }
}

export const deleteSlide: typeof engine.deleteSlide = (opened, index) => {
  const slide = opened.deck.slides[index]
  const ref = slide && slideRef(opened, slide.path)
  if (!ref || !engine.deleteSlide(opened, index)) return false
  removeLinksToSlide(opened, ref)
  dropUnusedAuthors(opened.archive)
  return true
}

export const copySlide = (...args: Parameters<typeof engine.copySlide>): CopiedSlide | null => {
  const bundle = engine.copySlide(...args)
  const textDefaults = defaultStyleXml(args[0].archive.readText('ppt/presentation.xml') ?? '')
  return bundle && { ...bundle, textDefaults }
}

export const pasteSlide: typeof engine.pasteSlide = (opened, afterIndex, bundle, opts) =>
  engine.pasteSlide(
    opened,
    afterIndex,
    fitBundle(
      bundle,
      opened.deck.size,
      opened.archive.readText('ppt/presentation.xml') ?? '',
      opts?.keepSourceFormatting,
    ),
    opts,
  )

export const deleteSlideComment: typeof engine.deleteSlideComment = (opened, ...args) => {
  const deleted = engine.deleteSlideComment(opened, ...args)
  if (deleted) dropUnusedAuthors(opened.archive)
  return deleted
}
