// SPDX-License-Identifier: Apache-2.0
/**
 * Visual signatures from an attached picture, as Quick sign places them
 * (docs/spec/pdf-agent.md): a stamp on the page, or the appearance of an empty
 * signature field. Never a digital signature. The op is annotation-ops.ts's.
 */
import { PDF_SIGNATURE_PLACE_OP } from './annotation-ops';
import { runAnnotationEdit } from './markup-executor';
import type { PdfOpDefinition } from './ops';
import { inAppOp } from './shared-op-executor';

export const PDF_SIGNATURE_OPS: readonly PdfOpDefinition[] = [
  inAppOp(PDF_SIGNATURE_PLACE_OP, runAnnotationEdit),
];
