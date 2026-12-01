// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Number styles offered by the define dialogs (Word's list, CJK formats included), and taken
 * by the agent's defineList and editListLevel. Only the dialogs and the agent's list ops read
 * it, so it stays out of Docs' first open (`docs-text`).
 */
export const LIST_NUM_FMTS = [
  'decimal',
  'decimalZero',
  'upperRoman',
  'lowerRoman',
  'upperLetter',
  'lowerLetter',
  'ordinal',
  'cardinalText',
  'ordinalText',
  'decimalEnclosedCircle',
  'decimalEnclosedParen',
  'decimalFullWidth',
  'chineseCounting',
  'chineseCountingThousand',
  'chineseLegalSimplified',
  'ideographTraditional',
  'ideographZodiac',
  'ideographLegalTraditional',
  'ideographEnclosedCircle',
  'japaneseCounting',
  'aiueoFullWidth',
  'irohaFullWidth',
  'koreanDigital',
  'ganada',
  'chosung',
  'russianLower',
  'russianUpper',
  'lowerGreek',
  'upperGreek',
  'none',
] as const
