// SPDX-License-Identifier: Apache-2.0
// The recipe expressions are the shared safe evaluator (docs/spec/scene3d.md, Parametric
// objects; @gladoffice/platform/expression); this path stays for the recipe modules.
export {
  checkNames,
  evaluate,
  ExpressionError,
  isReservedName,
  MAX_EXPRESSION_LENGTH,
  NAME_PATTERN,
  parseCached,
} from '@gladoffice/platform/expression'
