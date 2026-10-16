// SPDX-License-Identifier: Apache-2.0
/** Every operation-executor catalog entry of the PDF agent, in catalog order. */
import { PDF_CONTENT_OPS } from './content-executor';
import { PDF_DECORATION_OPS } from './decoration-executor';
import { PDF_FILE_OPS } from './file-executor';
import { PDF_FORM_FIELD_OPS } from './form-field-executor';
import { PDF_MARKUP_OPS } from './markup-executor';
import { PDF_PAGE_FILE_OPS } from './page-file-executor';
import { PDF_SIGNATURE_OPS } from './signature-executor';
import type { PdfOpDefinition } from './ops';

export const PDF_OPS: readonly PdfOpDefinition[] = [
  ...PDF_MARKUP_OPS,
  ...PDF_FORM_FIELD_OPS,
  ...PDF_SIGNATURE_OPS,
  ...PDF_PAGE_FILE_OPS,
  ...PDF_CONTENT_OPS,
  ...PDF_DECORATION_OPS,
  ...PDF_FILE_OPS,
];
