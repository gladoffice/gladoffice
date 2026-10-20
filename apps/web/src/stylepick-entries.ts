// SPDX-License-Identifier: Apache-2.0
// Where stylepick's engine and picker data come from (docs/spec/editors.md, Applying a
// style; Style panel and picker): the one place their imports change. The style
// services and the preview worker read them here.
import type { PickerModule } from './style-service'

/** the engine adapter and the URL of its chunk (`stylepick-engine.ts`) */
export type EngineModule = typeof import('./stylepick-engine')

/**
 * The picker's stand-in, in a build made with GLADOFFICE_STYLEPICK_STUB=1 only
 * (`stylepick-stub/`); a build folds this constant, so no other build has it.
 */
const STUB = !!import.meta.env.GLADOFFICE_STYLEPICK_STUB

/** The engine module, loaded on the first restyle (a chunk of its own). */
export const loadEngine: () => Promise<EngineModule> = () => import('./stylepick-engine')

/**
 * The picker data. When `@gladoffice/stylepick/picker` is on next this becomes
 * `() => import('@gladoffice/stylepick/picker')` (adapted to `PickerModule` here if its
 * shape differs), and the Style panel and the gallery's style bar appear.
 */
export const loadPicker: (() => Promise<PickerModule>) | undefined = STUB
  ? () => import('./stylepick-stub/picker')
  : undefined
