// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/stylepick/engine`: the pure design engine (docs/spec/stylepick.md 5.9). Code only:
 * the app fetches each option's values from `optionPath(item, id)` and writes them with
 * `applyItems`.
 */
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
export type { ColourValues } from '../items/colour'
export { DATA_HASH, optionPath, stylePath, type OptionFile } from './paths'
export { styleBlank, type StyleOptionIds } from './blank'
export { styleRoleOf, type StyleRole } from './roles'
export { otherSet, rolesOfDocument, schemeContrast, schemeOf, type ContrastFailure } from './dark'
