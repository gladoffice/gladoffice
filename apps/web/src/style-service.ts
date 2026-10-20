// SPDX-License-Identifier: Apache-2.0
// The visual-style service of the Design and Slides editors (docs/spec/editors.md,
// Applying a style): stylepick's engine and its data load on the first restyle, never
// with the editor, as the template library loads with the editor and not the shell.
import type { StyleEngine, StyleRecord, StyleService } from '@gladoffice/artboard/style-service'

/** A style service around an engine module loaded on first use; a failed load is tried again. */
export function lazyStyleService<S extends StyleRecord>(
  load: () => Promise<StyleEngine<S>>,
): StyleService {
  let engine: Promise<StyleEngine<S>> | undefined
  const get = () =>
    (engine ??= load().catch((error: unknown) => {
      engine = undefined
      throw error
    }))
  return {
    resolve: async (id, items) => (await get()).resolveStyle(id, items),
    // the style came from `resolve`: it is the engine's own
    apply: async (doc, style, options) => (await get()).applyStyle(doc, style as S, options),
  }
}

/**
 * The engine module. `@gladoffice/stylepick/engine` is not on next yet (branch
 * feat/stylepick-apply); when it lands, this becomes
 * `() => import('@gladoffice/stylepick/engine')` (and apps/web depends on
 * `@gladoffice/stylepick`), and the editors show their style commands.
 */
const loadEngine: (() => Promise<StyleEngine>) | undefined = undefined

/** The service for a Design or Slides editor; none until the engine exists. */
export function styleService(): StyleService | undefined {
  return loadEngine ? lazyStyleService(loadEngine) : undefined
}
