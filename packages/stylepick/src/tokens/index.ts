// SPDX-License-Identifier: Apache-2.0
/**
 * `@gladoffice/stylepick/tokens`: a style's design tokens from its prompt data, as a record, as
 * CSS custom properties and as a W3C Design Tokens file (docs/spec/stylepick.md 8.2). One of
 * the data subpaths: pure, and its import closure holds no artboard module.
 */
export {
  COLOUR_TOKENS,
  LEVELS,
  designTokens,
  tokensCss,
  tokensJson,
  type ColourToken,
  type DesignTokens,
  type Scheme,
  type TextLevel,
} from './tokens'
export type { StylePromptData } from '../prompt/style-prompt'
