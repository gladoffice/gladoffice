// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/stylepick/designmd`: a DESIGN.md as a GladOffice theme (docs/spec/stylepick.md
 * 8.1, Importing a DESIGN.md as a theme). Pure and DOM-free; loaded only on the import action.
 * Applying it to a design (`importDesignMd`, which needs the engine) is `./designmd/import`.
 */
export {
  DesignMdError,
  parseDesignMd,
  type DesignMdColour,
  type DesignMdColours,
  type DesignMdLevel,
  type DesignMdTheme,
} from './parse'
export {
  colourOption,
  docTheme,
  fontOption,
  shapeValues,
  type ColourResult,
  type DocThemeValues,
  type FontResult,
} from './theme'
