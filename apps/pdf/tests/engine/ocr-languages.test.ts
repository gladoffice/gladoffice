// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest';
import { OCR_LANGUAGE_CODES } from '@gladoffice/i18n/ocr-languages';
import { PDF_OCR_CODES } from '@/engine/ocr/languages';

it("the PDF agent's OCR codes are the shared OCR language codes", () => {
  expect([...PDF_OCR_CODES]).toEqual([...OCR_LANGUAGE_CODES]);
});
