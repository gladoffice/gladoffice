// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Word's multilevel list library, moved out of list-presets.ts so it stays out of Docs' first
 * open: the Home tab's Multilevel List gallery loads it when it opens, and the Define New
 * Multilevel List dialog with itself (`docs-text`; docs/spec/docs-shared-agent.md, Laziness
 * and budget).
 */
import type { CustomNumberingLevel } from '@gladoffice/docx-engine'
import { bulletPresetLevels } from './list-presets'

const nine = (make: (i: number) => CustomNumberingLevel) =>
  Array.from({ length: 9 }, (_, i) => make(i))
const legal = (i: number) => `${Array.from({ length: i + 1 }, (_, k) => `%${k + 1}`).join('.')}.`
const HEADING_STYLES = Array.from({ length: 9 }, (_, i) => `Heading${i + 1}`)

/** Word's multilevel list library (List Library gallery order) */
export const MULTILEVEL_LIBRARY: CustomNumberingLevel[][] = [
  // 1) / a) / i)
  nine((i) => {
    const fmts = ['decimal', 'lowerLetter', 'lowerRoman']
    return { numFmt: fmts[i % 3], lvlText: `%${i + 1})`, indentLeft: 720 * (i + 1), hanging: 360 }
  }),
  // 1. / 1.1. / 1.1.1.
  nine((i) => ({ numFmt: 'decimal', lvlText: legal(i), indentLeft: 720 * (i + 1), hanging: 432 })),
  // ● / ○ / ■
  bulletPresetLevels('•'),
  // Article I. / Section 1.01 / (a)
  nine((i) => {
    if (i === 0)
      return {
        numFmt: 'upperRoman',
        lvlText: 'Article %1.',
        indentLeft: 0,
        hanging: 0,
        suff: 'space',
      }
    if (i === 1)
      return {
        numFmt: 'decimalZero',
        lvlText: 'Section %1.%2',
        indentLeft: 0,
        hanging: 0,
        suff: 'space',
      }
    const fmts = [
      'lowerLetter',
      'lowerRoman',
      'decimal',
      'lowerLetter',
      'lowerRoman',
      'decimal',
      'lowerLetter',
    ]
    return { numFmt: fmts[i - 2], lvlText: `(%${i + 1})`, indentLeft: 720 * (i - 1), hanging: 360 }
  }),
  // 1 Heading 1 / 1.1 Heading 2 (levels linked to heading styles)
  nine((i) => ({
    numFmt: 'decimal',
    lvlText: legal(i).slice(0, -1),
    indentLeft: 432 * (i + 1),
    hanging: 432 * (i + 1),
    pStyle: HEADING_STYLES[i],
  })),
  // I. / A. / 1. / a) / (1) / (a) / (i) / (a) / (i)
  nine((i) => {
    const spec = [
      ['upperRoman', '%1.'],
      ['upperLetter', '%2.'],
      ['decimal', '%3.'],
      ['lowerLetter', '%4)'],
      ['decimal', '(%5)'],
      ['lowerLetter', '(%6)'],
      ['lowerRoman', '(%7)'],
      ['lowerLetter', '(%8)'],
      ['lowerRoman', '(%9)'],
    ][i]
    return { numFmt: spec[0], lvlText: spec[1], indentLeft: 720 * (i + 1), hanging: 360 }
  }),
  // Chapter 1 (heading-linked, deeper levels unnumbered)
  nine((i) =>
    i === 0
      ? {
          numFmt: 'decimal',
          lvlText: 'Chapter %1',
          indentLeft: 0,
          hanging: 0,
          suff: 'space',
          pStyle: 'Heading1',
        }
      : {
          numFmt: 'none',
          lvlText: '',
          indentLeft: 0,
          hanging: 0,
          suff: 'nothing',
          pStyle: HEADING_STYLES[i],
        },
  ),
  // CJK official-document hierarchy: numeral + comma / parenthesized numeral / 1.
  nine((i) => {
    if (i === 0)
      return { numFmt: 'chineseCountingThousand', lvlText: '%1、', indentLeft: 720, hanging: 425 }
    if (i === 1)
      return { numFmt: 'chineseCountingThousand', lvlText: '(%2)', indentLeft: 1440, hanging: 425 }
    return { numFmt: 'decimal', lvlText: `%${i + 1}.`, indentLeft: 720 * (i + 1), hanging: 360 }
  }),
]
