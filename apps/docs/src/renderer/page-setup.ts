// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: share page-setup validation and component contracts without React.
import type { SectionSettings } from '@gladoffice/docx-engine'
export interface PageMargins {
  top: number
  right: number
  bottom: number
  left: number
}

/** Word rejects margins that leave less than about one inch of body */
const MIN_BODY_TWIPS = 1440

export const marginsFitPage = (
  margins: PageMargins,
  pageWidth: number,
  pageHeight: number,
): boolean =>
  [pageWidth, pageHeight, margins.top, margins.right, margins.bottom, margins.left].every(
    (value) => Number.isFinite(value) && value >= 0,
  ) &&
  margins.left + margins.right <= pageWidth - MIN_BODY_TWIPS &&
  margins.top + margins.bottom <= pageHeight - MIN_BODY_TWIPS

/** Word's paper limits: 0.1 in to 22 in. */
export const MIN_PAGE_TWIPS = 144
export const MAX_PAGE_TWIPS = 31680
export type PaperScope = 'section' | 'document'

/** Shared with temporary adapters so plain tsc retains typed callbacks. */
export interface MarginDialogProps {
  margins: PageMargins
  mirror: boolean
  pageWidth: number
  pageHeight: number
  onApply: (next: PageMargins, mirror: boolean) => void
  onClose: () => void
  canEdit?: boolean
  returnFocus?: HTMLElement | null
}
export interface PaperSizeDialogProps {
  section: SectionSettings
  multiSection: boolean
  onApply: (width: number, height: number, scope: PaperScope) => void
  onClose: () => void
  canEdit?: boolean
  returnFocus?: HTMLElement | null
}
