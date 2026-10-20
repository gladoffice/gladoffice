// SPDX-License-Identifier: Apache-2.0
// What the editor needs from stylepick's item engine (docs/spec/editors.md, Changing
// design items). Artboard never imports stylepick (docs/spec/stylepick.md §5.7): the host
// passes a service, and these types mirror the engine's structurally.
import type { ArtboardDocument, DesignItem, StyleItem } from '../types'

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
}

// ── the gallery's whole styles (docs/spec/editors.md, Style picker): only the template
// gallery still renders cards in a style and orders them by layout; delete with that

/** item → option id, for the items a user tuned */
export type StyleItems = Partial<Record<StyleItem, string>>

/** A style the engine resolved; the engine's `ResolvedStyle` has more fields. */
export interface StyleRecord {
  id: string
  version: number
  items: Record<StyleItem, string>
}

export interface StyleApplyOptions {
  photoColour?: boolean
  pages?: number[]
}

export type StyleApplied = DesignApplied

/** The whole-style engine as the host provides it (the gallery's). */
export interface StyleService {
  resolve(id: string, items?: StyleItems): Promise<StyleRecord>
  apply(
    doc: ArtboardDocument,
    style: StyleRecord,
    options?: StyleApplyOptions,
  ): Promise<StyleApplied>
}

/** The whole-style half of the host's engine adapter (the gallery's). */
export interface StyleEngine<S extends StyleRecord = StyleRecord> {
  resolveStyle(id: string, items?: StyleItems): S | Promise<S>
  applyStyle(
    doc: ArtboardDocument,
    style: S,
    options?: StyleApplyOptions,
  ): StyleApplied | Promise<StyleApplied>
}
