// SPDX-License-Identifier: Apache-2.0
// Where stylepick's engine, picker and prompts come from (docs/spec/editors.md, Changing design items;
// Style picker): the one place their imports change. The design services and the preview
// worker read them here; each is a chunk of its own, loaded on first use.

/** the engine adapter and the URL of its chunk (`stylepick-engine.ts`) */
export type EngineModule = typeof import('./stylepick-engine')

/** The engine adapter, loaded on the first design change. */
export const loadEngine: () => Promise<EngineModule> = () => import('./stylepick-engine')

/** The picker adapter (`stylepick-picker.ts`), loaded when a Design panel or the gallery's Style filter opens. */
export const loadPicker = () => import('./stylepick-picker')

/** The prompt adapter, loaded on the first copy or AI prompt request. */
export const loadPrompts = () => import('./stylepick-prompt')
