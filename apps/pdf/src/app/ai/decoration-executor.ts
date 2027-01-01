// SPDX-License-Identifier: Apache-2.0
/**
 * Watermarks, headers and footers, page numbers, Bates numbers and backgrounds through
 * decorationActions (docs/spec/pdf-agent.md): the ops are decoration-ops.ts's, which the
 * command line runs too.
 */
import type { DocumentOpGuard } from '@/app/document/runDocumentOp';
import { decorationActions } from '@/app/document/decoration-actions';
import type { DecorationEdit } from '@/engine/pdfium/decorate';
import { PDF_DECORATION_EDIT_OPS } from './decoration-ops';
import type { PdfOpDefinition } from './ops';
import { inAppOp } from './shared-op-executor';

function runDecoration(edit: DecorationEdit, guard: DocumentOpGuard): Promise<boolean> {
  switch (edit.kind) {
    case 'watermark':
      return decorationActions.watermark(edit.spec, guard);
    case 'headerFooter':
      return decorationActions.headerFooter(edit.spec, guard);
    case 'pageNumbers':
      return decorationActions.pageNumbers(edit.spec, guard);
    case 'bates':
      return decorationActions.bates(edit.spec, guard);
    case 'background':
      return decorationActions.background(edit.spec, guard);
    case 'remove':
      return decorationActions.remove(edit.groupId, guard);
  }
}

export const PDF_DECORATION_OPS: readonly PdfOpDefinition[] = PDF_DECORATION_EDIT_OPS.map((op) =>
  inAppOp(op, runDecoration),
);
