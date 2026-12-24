// SPDX-License-Identifier: Apache-2.0
// The package's entry: upstream's engine, with what GladOffice adds to it (UPSTREAM.md)
import * as engine from '../index'
import { dropUnusedAuthors } from './comment-authors'
import { beginParseMemo, endParseMemo, withParseMemo } from './parse-memo'
import { checkParts, trustParts } from './save-check'
import { removeLinksToSlide, slideRef } from './slide-links'
import { placeNewTiming } from './timing-position'

export * from '../index'
export {
  getSlideAnimations,
  patchSlideTimingXml,
  readSlideTimingXml,
  setSlideAnimations,
} from './chart-build'
export { holdChartWorkbooks, replacedChartWorkbooks } from './chart-book'
export {
  addChart,
  buildChartSpaceXml,
  editChartElement,
  type ChartText,
  type NewChartOptions,
} from './chart-text'
export { timingInsertPos } from './timing-position'
export { withParseMemo } from './parse-memo'
export { nextCNvPrId } from '../insert'
export {
  removePartWithOwnedResources,
  removeRelationshipAndCollectOwnedTarget,
} from '../resource-cleanup'
export { decodeNumericCharRefs } from '../xml-utils'
export { resolveTarget } from '../zip'

export const openPptx: typeof engine.openPptx = (...args) =>
  withParseMemo(async () => {
    const opened = await engine.openPptx(...args)
    trustParts(opened)
    return opened
  })

export const reparseDeck: typeof engine.reparseDeck = (opened) => {
  beginParseMemo()
  try {
    return engine.reparseDeck(opened)
  } finally {
    endParseMemo()
  }
}

export const savePptx: typeof engine.savePptx = async (opened) => {
  checkParts(opened)
  return engine.savePptx(opened)
}

export const savePptxToFile: typeof engine.savePptxToFile = async (opened, ...args) => {
  checkParts(opened)
  return engine.savePptxToFile(opened, ...args)
}

export const saveTemplateToFile: typeof engine.saveTemplateToFile = async (opened, ...args) => {
  checkParts(opened)
  return engine.saveTemplateToFile(opened, ...args)
}

export const addNarration: typeof engine.addNarration = (opened, index, audio) => {
  // the old narration goes first: its timing may be all the slide has
  engine.clearNarration(opened, index)
  const before = opened.deck.slides[index]?.bodySuffix ?? ''
  const added = engine.addNarration(opened, index, audio)
  if (added) added.slide.bodySuffix = placeNewTiming(before, added.slide.bodySuffix)
  return added
}

export const deleteSlide: typeof engine.deleteSlide = (opened, index) => {
  const slide = opened.deck.slides[index]
  const ref = slide && slideRef(opened, slide.path)
  if (!ref || !engine.deleteSlide(opened, index)) return false
  removeLinksToSlide(opened, ref)
  dropUnusedAuthors(opened.archive)
  return true
}

export const deleteSlideComment: typeof engine.deleteSlideComment = (opened, ...args) => {
  const deleted = engine.deleteSlideComment(opened, ...args)
  if (deleted) dropUnusedAuthors(opened.archive)
  return deleted
}
