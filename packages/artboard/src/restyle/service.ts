// SPDX-License-Identifier: Apache-2.0
// What the editor needs from stylepick's item engine (docs/spec/editors.md, Changing
// design items). Artboard never imports stylepick (docs/spec/stylepick.md §5.7): the host
// passes a service, and these types mirror the engine's structurally.
import type { StyleRules } from '../agent/style-never'
import type { ArtboardDocument, ColorScheme, DesignItem } from '../types'
import type { BrandPlaced } from './brand'

export type { StyleNever, StyleRules } from '../agent/style-never'

/** design item → option id */
export type DesignItems = Partial<Record<DesignItem, string>>

export interface DesignApplyOptions {
  /** 0-based pages to change; absent: every page and master */
  pages?: number[]
  /** photos take the colour (default: what the document records) */
  photoColour?: boolean
}

/** What an imported DESIGN.md changed (docs/spec/stylepick.md 8.1; mirrors stylepick's). */
export interface DesignMdReport {
  /** the system's name, from the file's first heading */
  name?: string
  applied: ('colours' | 'fonts' | 'corners')[]
  /** families the file names that we do not serve, and the family kept */
  missing: { family: string; kept: string }[]
  /** the file's text colour was moved to reach 4.5:1 */
  contrastFixed: boolean
  /** a brand kit's: where its logo and name went (brand.ts) */
  brand?: BrandPlaced
}

/** what an import needs from the editor: the served family of a name, else undefined */
export interface DesignMdImportOptions {
  has: (family: string) => string | undefined
}

export interface DesignApplied {
  doc: ArtboardDocument
  /** text elements whose fonts changed: they are fitted again */
  refit: string[]
  /** icon elements whose recipe changed: their geometry and picture are made again */
  reicon: string[]
}

/** The item engine as the host provides it, loaded on first use. */
export interface DesignService {
  apply(
    doc: ArtboardDocument,
    items: DesignItems,
    options?: DesignApplyOptions,
  ): Promise<DesignApplied>
  /**
   * the document's two colour schemes (docs/spec/editors.md, Light and dark colours): its
   * colour option's, else worked out from its own colours
   */
  scheme?(doc: ArtboardDocument): Promise<ColorScheme>
  /**
   * a new blank document dressed in a whole visual style, texture and ornaments included
   * (docs/spec/editors.md, Start blank in a style); rejects for a style it does not know
   */
  startBlank?(doc: ArtboardDocument, style: string): Promise<DesignApplied>
  /**
   * the document in an imported DESIGN.md's colours, fonts and corners (stylepick.md 8.1);
   * rejects with an error whose `code` is `no-tokens` for a file without colour tokens
   */
  importDesignMd?(
    doc: ArtboardDocument,
    markdown: string,
    options: DesignMdImportOptions,
  ): Promise<DesignApplied & { report: DesignMdReport }>
  /**
   * a style's never list and its own option of every item (stylepick.md 4.5), for
   * `design_check`'s `style` check; undefined for a style without a list
   */
  styleRules?(style: string): Promise<StyleRules | undefined>
}

/**
 * The engine as the host adapts it (`apps/web/src/stylepick-engine.ts`): the design
 * service and the preview worker call `applyItems`.
 */
export interface DesignEngine {
  applyItems(
    doc: ArtboardDocument,
    items: DesignItems,
    options?: DesignApplyOptions,
  ): DesignApplied | Promise<DesignApplied>
  /** the document's two colour schemes */
  scheme?(doc: ArtboardDocument): Promise<ColorScheme>
  /** a blank document in a whole style (`DesignService.startBlank`) */
  styleBlank?(doc: ArtboardDocument, style: string): Promise<DesignApplied>
  /** a DESIGN.md as the document's design (`DesignService.importDesignMd`) */
  importDesignMd?(
    doc: ArtboardDocument,
    markdown: string,
    options: DesignMdImportOptions,
  ): Promise<DesignApplied & { report: DesignMdReport }>
  /** a style's never list and own options (`DesignService.styleRules`) */
  styleRules?(style: string): Promise<StyleRules | undefined>
}
