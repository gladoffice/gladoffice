// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Shared document-state types and header/footer helpers used by App.tsx and
 * the extracted action modules (file-actions, review-actions, …).
 */
import type { ParsedDocFull } from '@gladoffice/docx-engine'
import { withoutPersonalInfo, type DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import {
  hfFromPart,
  type HfVariantsState,
  type HfView,
} from '@gladoffice/docs-core/editor/hf-sections'

export {
  hfFromPart,
  type HfVariantKey,
  type HfVariantsState,
  type HfView,
} from '@gladoffice/docs-core/editor/hf-sections'

/** Document rendering modes shared by the canvas and both UIs. */
export type ViewMode = 'print' | 'web' | 'outline'

export const EMPTY_HF_VARIANTS: HfVariantsState = {
  headerFirst: null,
  footerFirst: null,
  headerEven: null,
  footerEven: null,
}

export interface DocState {
  parsed: ParsedDocFull
  /** null until a new document is saved for the first time */
  filePath: string | null
  fileName: string
  hash: string
  /** created from the built-in blank template (its numbering ids are known) */
  isBlank?: boolean
}

/**
 * The Info a save writes: the session's, without authors and company when "Remove personal
 * information" is on, since the scrub runs before Info is written (document-info.md, Editors).
 */
export function infoToSave(ctx: PersonalInfoContext): DocInfo | null | undefined {
  return ctx.docInfo && removesPersonalInfo(ctx) ? withoutPersonalInfo(ctx.docInfo) : ctx.docInfo
}

interface PersonalInfoContext {
  doc: DocState | null
  docInfo?: DocInfo | null
  removePersonalInfo: boolean
  removePersonalInfoDirty: boolean
}

/** Whether a save scrubs personal information: the session's choice, else the file's setting. */
export const removesPersonalInfo = (ctx: PersonalInfoContext): boolean =>
  !!(ctx.removePersonalInfoDirty ? ctx.removePersonalInfo : ctx.doc?.parsed.removePersonalInfo)

/** Pending numbering definitions to append (docs-core editor/pending-numbering.ts) */
export {
  EMPTY_PENDING_NUMBERING,
  pendingNumberingDirty,
  type PendingNumbering,
} from '@gladoffice/docs-core/editor/pending-numbering'

/**
 * Variant a canvas edge header/footer area shows (it follows its page, as in Word):
 * the header area sits on page 1 (titlePg -> first-page variant, blank when
 * that part is absent — Word semantics), the footer area on the last page.
 */
export function restingHfAreaVariant(
  kind: 'header' | 'footer',
  opts: { titlePg: boolean; evenOddHf: boolean; pageCount: number; lastPageNo?: number },
): HfView {
  if (kind === 'header') return opts.titlePg ? 'first' : 'default'
  if (opts.titlePg && opts.pageCount <= 1) return 'first'
  if (opts.evenOddHf && (opts.lastPageNo ?? opts.pageCount) % 2 === 0) return 'even'
  return 'default'
}

export function hfVariantsFromParsed(parsed: ParsedDocFull): HfVariantsState {
  return {
    headerFirst: hfFromPart(parsed.headerFirst),
    footerFirst: hfFromPart(parsed.footerFirst),
    headerEven: hfFromPart(parsed.headerEven),
    footerEven: hfFromPart(parsed.footerEven),
  }
}
