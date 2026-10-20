// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/stylepick/engine`: the pure style engine (docs/spec/stylepick.md 5.8). Code only:
 * the app fetches a style's values from `stylePath(id)` and options from `optionPath(item, id)`.
 */
export { applyStyle, type ApplyOptions } from './apply'
export { composeStyle, type OptionFile } from './compose'
export {
  applyItems,
  designOf,
  DESIGN_ITEMS,
  type DesignItem,
  type DesignRecord,
  type ItemChoice,
  type ItemOptions,
  type ItemValues,
} from './items'
export { DATA_HASH, optionPath, stylePath } from './paths'
export { styleRoleOf, type StyleRole } from './roles'
export { deckTheme } from './theme'
export type { ResolvedStyle } from './types'
