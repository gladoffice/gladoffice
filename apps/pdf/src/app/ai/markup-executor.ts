// SPDX-License-Identifier: Apache-2.0
/**
 * Review markup, drawn annotations, notes and links through the annotation commands
 * (docs/spec/pdf-agent.md): the ops are annotation-ops.ts's, which the command line runs too.
 */
import { onPages } from '@/app/document/edits';
import { annotationActions } from '@/app/annotations/annotationActions';
import {
  captureVisualSignatureTarget,
  placeCapturedVisualSignature,
} from '@/app/forms/signature-placement';
import { runDocumentOp, type DocumentOpGuard } from '@/app/document/runDocumentOp';
import { annotationStore } from '@/app/stores/annotationStore';
import { documentStore } from '@/app/stores/documentStore';
import { addLink } from '@/engine/pdfium/links';
import {
  PDF_ANNOTATION_OPS,
  markupNote,
  markupSpec,
  markupType,
  type AnnotationEdit,
} from './annotation-ops';
import { edited, opTool, schema, type PdfOpDefinition } from './ops';
import { PdfAgentFailure } from './agent-failure';
import { inAppOp } from './shared-op-executor';

/** Run a prepared annotation edit through the annotation commands. */
export function runAnnotationEdit(edit: AnnotationEdit, guard: DocumentOpGuard): Promise<boolean> {
  switch (edit.kind) {
    case 'create':
      return annotationActions.createMany(edit.items, guard);
    case 'update':
      return annotationActions.update(edit.pageIndex, edit.index, edit.patch, guard);
    case 'remove':
      return annotationActions.remove(edit.pageIndex, edit.index, guard);
    case 'reply':
      return annotationActions.reply(edit.pageIndex, edit.index, edit.contents, guard);
    case 'link':
      return runDocumentOp(
        `link: ${onPages([edit.pageIndex])}`,
        (pdf) => void addLink(pdf, edit.pageIndex, edit.rect, edit.target),
        guard,
      );
    case 'signatureField': {
      const target = captureVisualSignatureTarget(edit.pageIndex, edit.fieldIndex);
      if (!target)
        throw new PdfAgentFailure('invalid', 'The signature field is signed, filled or locked.');
      return placeCapturedVisualSignature(target, edit.image, () => true, guard);
    }
  }
}

export const PDF_MARKUP_OPS: readonly PdfOpDefinition[] = [
  ...PDF_ANNOTATION_OPS.map((op) => inAppOp(op, runAnnotationEdit)),
  {
    tool: opTool(
      'pdf_markup_selection',
      'Mark up the text the user selected. Highlight, underline, strike out or squiggly-underline exactly what is selected for this run. Page text is unchanged.',
      { type: markupType, color: schema.color, note: markupNote },
      ['color', 'note'],
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    selection: true,
    async execute(input, context) {
      const range = context.selection;
      if (!range) throw new PdfAgentFailure('invalid', 'No text selection was captured.');
      const doc = documentStore.getState().doc;
      if (!doc || doc.isDisposed) throw new PdfAgentFailure('stale', 'The PDF is unavailable.');
      const spec = markupSpec(doc, annotationStore.getState().style, range.pageIndex, range, input);
      return edited(
        await annotationActions.createMany([{ pageIndex: range.pageIndex, spec }], context.guard),
        `Marked the selected text (${input.type as string}).`,
      );
    },
  },
];
