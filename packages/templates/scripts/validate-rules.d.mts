// SPDX-License-Identifier: MIT
// Types for validate-rules.mjs (plain JavaScript, run by Node in CI and bundled by the editor).

export interface ValidationCatalog {
  FONTS: Set<string>
  FONT_SCRIPTS: Map<string, Set<string>>
  SHAPE_IDS: Set<string>
  CATEGORIES: Set<string>
  ASSETS: { root: string; manifest: Record<string, unknown>; files: Map<string, unknown> }
  /** Template-asset checks (Node only); without it an `asset:` image is reported. */
  checkAsset?: (name: string, assets: ValidationCatalog['ASSETS']) => string[]
}

/** Families left to the system on purpose (valid without a self-hosted file). */
export const SYSTEM_FONTS: string[]
export function checkColor(errors: string[], color: unknown, where: string): void
/** A layout estimate or a deck's font that is not self-hosted: not invalid. */
export function isDesignWarning(message: string): boolean
export function validatePages(
  doc: unknown,
  cat: ValidationCatalog,
  options: { minElements: number; usedAssets?: Set<string>; fallbackFonts?: boolean },
): string[]
/** Validate one saved design document (.gladoffice content). Returns error strings. */
export function validateDocument(doc: unknown, cat: ValidationCatalog): string[]
