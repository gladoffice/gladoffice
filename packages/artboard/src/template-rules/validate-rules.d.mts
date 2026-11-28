// SPDX-License-Identifier: Apache-2.0
// Types for validate-rules.mjs (plain JavaScript, run by Node in CI and bundled by the editor).

export interface ValidationCatalog {
  FONTS: Set<string>
  FONT_SCRIPTS: Map<string, Set<string>>
  /** hosted variable axes besides wght per family: tag → [min, max] */
  FONT_AXES?: Map<string, Record<string, [number, number]>>
  SHAPE_IDS: Set<string>
  CATEGORIES: Set<string>
  ASSETS: { root: string; manifest: Record<string, unknown>; files: Map<string, unknown> }
  /** Template-asset checks (Node only); without it an `asset:` image is reported. */
  checkAsset?: (name: string, assets: ValidationCatalog['ASSETS']) => string[]
  /** pulled-up texts measured apart per template (tools/no-negative-text-gap.mjs); templates only */
  TEXT_GAPS_MEASURED?: Map<string, Set<string>>
}

/** Families left to the system on purpose (valid without a self-hosted file). */
export const SYSTEM_FONTS: string[]
/** the role values of packages/artboard/src/roles.ts (docs/spec/template-semantics.md) */
export const TEXT_ROLES: string[]
export const MEDIA_ROLES: string[]
export const ELEMENT_ROLES: string[]
export const DECK_PAGE_ROLES: string[]
export const SITE_PAGE_ROLES: string[]
export const APP_PAGE_ROLES: string[]
export const SECTION_KINDS: string[]
/** a visual style's values of packages/artboard/src/types.ts (template-semantics.md, Visual styles) */
export const DECO_KINDS: string[]
export const ORNAMENT_KINDS: string[]
export const LAYERED_STROKE_KINDS: string[]
export const STROKE_KINDS: string[]
export const STROKE_PARAMS: string[]
export const DESIGN_ITEMS: string[]
/** Element ids that occur more than once among `elements` and their groups' children. */
export function repeatedIds(elements: unknown[]): string[]
export const SLIDE_STEPS: readonly string[]
export const NAV_STYLES: Set<string>
export type Box = { x: number; y: number; width: number; height: number }
export function pageBoxes(page: { elements?: unknown[] }): Map<Record<string, any>, Box>
export function topbarLinks(
  page: { elements?: unknown[] },
  boxes?: Map<Record<string, any>, Box>,
): Record<string, any>[]
export function activeTopbarLink(
  t: { pages: { elements?: unknown[] }[] },
  page: { id?: string; elements?: unknown[] },
  links: Record<string, any>[],
  boxes?: Map<Record<string, any>, Box>,
): Record<string, any> | undefined
export function navStateProblems(t: Record<string, unknown>): string[]
export const LIFT_MAX: number
export const TILT_MAX: number
export function movingHover(a: unknown): boolean
export function largeCard(el: unknown): boolean
/** what is wrong with a document's or template's `film` (docs/spec/motion/film-post.md) */
export function filmProblems(film: unknown): string[]
export function hoverMotionProblems(t: Record<string, unknown>): string[]
export function scrollFadeProblems(t: Record<string, unknown>): string[]
/** reading texts in scaled art of a website or app template (docs/spec/auto-layout.md, Template validator) */
export function scaledTextProblems(t: Record<string, unknown>): string[]
export function checkColor(errors: string[], color: unknown, where: string): void
export interface ValidationResult {
  errors: string[]
  warnings: {
    code: 'layout' | 'font' | 'font-axes' | 'unknown_element' | 'motion' | 'ignored'
    message: string
  }[]
}
export function validatePages(
  doc: unknown,
  cat: ValidationCatalog,
  options: {
    minElements: number
    usedAssets?: Set<string>
    fallbackFonts?: boolean
    /** templates: every page has an element with a text or media role */
    requireRoles?: boolean
    /** templates: element ids unique within each page */
    uniqueIds?: boolean
    /** templates: no element carries the user's own properties (`custom`) */
    noCustom?: boolean
    /** templates: an empty picture frame is an error (IMAGES.md, No empty frames) */
    noEmptyFrames?: boolean
    /** templates: slots for the user's material are allowed (a video template's) */
    slots?: boolean
  },
): ValidationResult
/** Validate one saved design document (.glad content), separating errors from warnings. */
export function validateDocument(doc: unknown, cat: ValidationCatalog): ValidationResult
