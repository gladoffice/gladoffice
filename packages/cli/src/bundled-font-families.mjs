// SPDX-License-Identifier: Apache-2.0
/**
 * The GladOffice families the npm package carries in pdf-fonts/ (build.mjs copies them,
 * resources.ts reads them there when no hosted fonts are installed): a face for every
 * script of the 21 UI languages, and Source Serif 4 for the music score PDF's words
 * (docs/spec/fonts.md, Script fallback). Noto Sans JP and Noto Serif SC stay in the hosted
 * pack (owner decision, 2026-12-12).
 */
export const PDF_FALLBACK_FAMILIES = [
  // variable, so the headless image text draws bold (pdf-fonts/NotoSans-Regular.ttf is the
  // PDF editor's, regular only)
  'notosans',
  'notosanssc',
  'notosanskr',
  'heebo',
  'notosansarabic',
  'notonaskharabic',
  'notosansdevanagari',
  'notosansthai',
  'sourceserif4',
]
