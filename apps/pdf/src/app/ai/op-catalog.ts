// SPDX-License-Identifier: Apache-2.0
/** Every operation-executor catalog entry of the PDF agent, in catalog order. */
import { PDF_MARKUP_OPS } from './markup-executor';
import type { PdfOpDefinition } from './ops';

export const PDF_OPS: readonly PdfOpDefinition[] = [...PDF_MARKUP_OPS];
