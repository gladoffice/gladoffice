// SPDX-License-Identifier: Apache-2.0
// Where stylepick's engine, picker and brief come from (docs/spec/editors.md, Applying a style;
// Style panel and picker): the one place their imports change. The style services and the
// preview worker read them here; each is a chunk of its own, loaded on first use.

/** the engine adapter and the URL of its chunk (`stylepick-engine.ts`) */
export type EngineModule = typeof import('./stylepick-engine')

/** The engine adapter, loaded on the first restyle. */
export const loadEngine: () => Promise<EngineModule> = () => import('./stylepick-engine')

/** The picker adapter (`stylepick-picker.ts`), loaded when a Style panel or style bar shows. */
export const loadPicker = () => import('./stylepick-picker')

/**
 * The brief adapter (`stylepick-brief.ts`), loaded when the AI first reads a style's brief.
 * It rides in the engine's chunk: stylepick's `briefPath` hashes with the engine's `fnv1a`
 * (engine/texture.ts), and a chunk of its own would split the engine in two
 * (tools/check-web-build.mjs). Once that hash leaves the engine, this can be
 * `() => import('./stylepick-brief')`.
 */
export const loadBrief = (): Promise<Pick<EngineModule, 'createBriefs'>> => loadEngine()
