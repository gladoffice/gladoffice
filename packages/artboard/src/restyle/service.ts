// SPDX-License-Identifier: Apache-2.0
// What the editor needs from stylepick's item engine (docs/spec/editors.md, Changing
// design items). Artboard never imports stylepick (docs/spec/stylepick.md §5.7): the host
// passes a service, and these types mirror the engine's structurally.
import type { ArtboardDocument, ColorScheme, DesignItem } from '../types'

/** design item → option id */
export type DesignItems = Partial<Record<DesignItem, string>>

export interface DesignApplyOptions {
  /** 0-based pages to change; absent: every page and master */
  pages?: number[]
  /** photos take the colour (default: what the document records) */
  photoColour?: boolean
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
}
