// SPDX-License-Identifier: Apache-2.0
// Where stylepick's engine and picker data come from (docs/spec/editors.md, Applying a
// style; Style panel and picker): the one place their imports change when the real
// entries are on next. The style services and the preview worker read them here.
import type { StyleEngine } from '@gladoffice/artboard/style-service'
import type { PickerModule } from './style-service'

/**
 * The stand-ins for stylepick's entries, in a build made with GLADOFFICE_STYLEPICK_STUB=1
 * only (`stylepick-stub/`); a build folds this constant, so no other build has them.
 */
const STUB = !!import.meta.env.GLADOFFICE_STYLEPICK_STUB

/**
 * The engine module. When `@gladoffice/stylepick/engine` is on next this becomes
 * `() => import('@gladoffice/stylepick/engine')` (and apps/web depends on
 * `@gladoffice/stylepick`), and the editors show their style commands.
 */
export const loadEngine: (() => Promise<StyleEngine>) | undefined = STUB
  ? () => import('./stylepick-stub/engine') as Promise<StyleEngine>
  : undefined

/**
 * The picker data. When `@gladoffice/stylepick/picker` is on next this becomes
 * `() => import('@gladoffice/stylepick/picker')` (adapted to `PickerModule` here if its
 * shape differs), and the Style panel and the gallery's style bar appear.
 */
export const loadPicker: (() => Promise<PickerModule>) | undefined = STUB
  ? () => import('./stylepick-stub/picker')
  : undefined
