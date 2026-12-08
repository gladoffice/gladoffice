// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { SectionSettings } from '@gladoffice/docx-engine'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'
import { PAPER_SIZES } from '@gladoffice/platform/region-settings'
import type { PageRibbonProps } from './page-ribbon-props'
import type { PageMargins } from './page-setup'

/** Word's Margins gallery order; Mirrored's left/right are inside/outside and switch on w:mirrorMargins */
export const MARGIN_PRESETS: Array<{
  key: string
  nameKey: StringKey
  top: number
  right: number
  bottom: number
  left: number
  mirror?: true
}> = [
  {
    key: 'normal',
    nameKey: 'ribbonMarginNormal',
    top: 1440,
    right: 1440,
    bottom: 1440,
    left: 1440,
  },
  {
    key: 'narrow',
    nameKey: 'ribbonMarginNarrow',
    top: 720,
    right: 720,
    bottom: 720,
    left: 720,
  },
  {
    key: 'moderate',
    nameKey: 'ribbonMarginModerate',
    top: 1440,
    right: 1080,
    bottom: 1440,
    left: 1080,
  },
  {
    key: 'wide',
    nameKey: 'ribbonMarginWide',
    top: 1440,
    right: 2880,
    bottom: 1440,
    left: 2880,
  },
  {
    key: 'mirrored',
    nameKey: 'ribbonMarginMirrored',
    top: 1440,
    right: 1440,
    bottom: 1440,
    left: 1800,
    mirror: true,
  },
  {
    key: 'office2003',
    nameKey: 'ribbonMarginOffice2003',
    top: 1440,
    right: 1800,
    bottom: 1440,
    left: 1800,
  },
]

export const LAST_CUSTOM_MARGINS_KEY = 'gladoffice.docs.marginLastCustom'

export function readLastCustomMargins(): PageMargins | null {
  try {
    const raw = localStorage.getItem(LAST_CUSTOM_MARGINS_KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as PageMargins
    const sides = [v.top, v.right, v.bottom, v.left]
    return sides.every((n) => Number.isFinite(n) && n >= 0) ? v : null
  } catch {
    return null
  }
}

// Word's Size gallery lives with the Region, whose default paper Settings picks from it
export { PAPER_SIZES }

export function paperSizeCaption(
  wTwips: number,
  hTwips: number,
  format: (twips: number) => string,
): string {
  return `${format(wTwips)} × ${format(hTwips)}`
}

/** the gallery entry a page matches in either orientation (Word tolerates 1-2 twips of rounding) */
export function paperSizeKeyOf(pageWidth: number, pageHeight: number): string | null {
  const w = Math.min(pageWidth, pageHeight)
  const h = Math.max(pageWidth, pageHeight)
  return PAPER_SIZES.find((p) => Math.abs(p.w - w) <= 2 && Math.abs(p.h - h) <= 2)?.key ?? null
}

export interface LayoutTabProps extends PageRibbonProps {
  section: SectionSettings | null
  onSection: (next: SectionSettings) => void
  /** Multi-section documents: index of the cursor's section (0-based); null for single-section */
  activeSection: number | null
  onInsertSectionBreak: (type: 'nextPage' | 'continuous' | 'evenPage' | 'oddPage') => void
  onPaperSizeAll: (
    portraitW: number,
    portraitH: number,
    orientation: SectionSettings['orientation'],
  ) => void
  mirrorMargins: boolean
  onMirrorMargins: (on: boolean) => void
}

/** A focused field keeps its original ranges while the live caret may move. */
export function paragraphRanges(selection: import('@tiptap/pm/state').Selection) {
  return selection.ranges.map((range) => ({ from: range.$from.pos, to: range.$to.pos }))
}
