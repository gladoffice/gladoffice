// SPDX-License-Identifier: Apache-2.0
/**
 * The OCR language codes the PDF agent's `pdf_ocr` op accepts (its schema's enum). Kept here,
 * not imported from `@gladoffice/i18n/ocr-languages`, because the op catalog is in the PDF
 * editor's first open and that module is a lazy chunk shared with the image editor's Recognize
 * text; `tests/engine/ocr-languages.test.ts` keeps the two lists equal. The names for the
 * Language lists are `OCR_LANGUAGES` in `@gladoffice/i18n/ocr-languages`.
 */
export const PDF_OCR_CODES: readonly string[] = [
  'eng',
  'chi_sim',
  'chi_tra',
  'jpn',
  'kor',
  'fra',
  'deu',
  'spa',
  'por',
  'ita',
  'nld',
  'pol',
  'ces',
  'rus',
  'ara',
  'heb',
  'hin',
  'tha',
  'vie',
  'ind',
  'msa',
];
