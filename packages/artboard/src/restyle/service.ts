// SPDX-License-Identifier: Apache-2.0
// What the editor needs from the visual-style engine (docs/spec/editors.md, Applying a
// style). Artboard never imports stylepick (docs/spec/stylepick.md §5.7): the host passes
// a service, and these types mirror the engine's structurally.
import type { ArtboardDocument, StyleItem } from '../types'

/** item → option id, for the items a user tuned */
export type StyleItems = Partial<Record<StyleItem, string>>

/**
 * A style the engine resolved. The engine's `ResolvedStyle` has more fields (its name
 * and the option values); the editor only reads these and passes it back to `apply`.
 */
export interface StyleRecord {
  id: string
  version: number
  items: Record<StyleItem, string>
}

export interface StyleApplyOptions {
  /** photos take the style's colour (default: what the document records) */
  photoColour?: boolean
  /** 0-based pages to style; absent: every page and master */
  pages?: number[]
}

export interface StyleApplied {
  doc: ArtboardDocument
  /** text elements whose fonts changed: they are fitted again */
  refit: string[]
  /** icon elements whose recipe changed: their geometry and picture are made again */
  reicon: string[]
}

/** The visual-style engine as the host provides it, loaded on first use. */
export interface StyleService {
  resolve(id: string, items?: StyleItems): Promise<StyleRecord>
  apply(
    doc: ArtboardDocument,
    style: StyleRecord,
    options?: StyleApplyOptions,
  ): Promise<StyleApplied>
}

/**
 * The engine as the host adapts it (`apps/web/src/stylepick-engine.ts`): the service
 * and the preview worker call only these. Both may load data, so both may be async.
 */
export interface StyleEngine<S extends StyleRecord = StyleRecord> {
  resolveStyle(id: string, items?: StyleItems): S | Promise<S>
  applyStyle(
    doc: ArtboardDocument,
    style: S,
    options?: StyleApplyOptions,
  ): StyleApplied | Promise<StyleApplied>
}
