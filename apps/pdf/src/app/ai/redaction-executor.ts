// SPDX-License-Identifier: Apache-2.0
/**
 * Area redaction and applying the user's redaction marks (docs/spec/pdf-agent.md,
 * Redaction areas): the Redact area and Apply redactions commands, on a private copy
 * committed with runBytesOp as one history entry.
 */
import { isSigned } from '@/app/document/saveDocument';
import { runBytesOp } from '@/app/document/runDocumentOp';
import { protectActions } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import { PdfDocument } from '@/engine/pdfium/document';
import type { Rect } from '@/engine/pdfium/links';
import { applyRedactions, markAreaRedaction } from '@/engine/pdfium/redact';
import { edited, opTool, pageIndex, schema, validRect, type PdfOpDefinition } from './ops';
import { PdfAgentFailure } from './page-executor';

/** Refuse a signed source: removing content rewrites the file and breaks its signatures. */
function refuseSigned(): void {
  const doc = documentStore.getState().doc;
  if (doc && isSigned(doc))
    throw new PdfAgentFailure(
      'unsupported',
      'Redaction is not available on a signed PDF: it would break the signatures.',
    );
}

export const PDF_REDACTION_OPS: readonly PdfOpDefinition[] = [
  {
    tool: opTool(
      'pdf_redact_area',
      'Permanently remove everything inside rectangles of pages. Text, images and drawings go, as Redact area and Apply redactions do, all in one step with one confirmation. Refuses while the user has pending redaction marks (apply them with pdf_redactions_apply first) and on signed documents.',
      {
        areas: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            properties: { page: schema.page, rect: schema.rect },
            required: ['page', 'rect'],
            additionalProperties: false,
          },
        },
      },
    ),
    needs: ['modify', 'copy'],
    effect: 'source-edit',
    async execute(input, context) {
      const areas = (input.areas as { page: number; rect: Rect }[]).map((area) => ({
        index: pageIndex(area.page, context.pageCount),
        rect: validRect(area.rect),
      }));
      refuseSigned();
      if (protectActions.redactionCount())
        throw new PdfAgentFailure(
          'invalid',
          'The PDF has pending redaction marks. Apply them with pdf_redactions_apply (after the user agrees) or ask the user to remove them, then redact the area.',
        );
      const { password } = documentStore.getState();
      return edited(
        await runBytesOp(
          'redactApply',
          async (bytes) => {
            // A private document: a failed redaction cannot half-redact the viewer.
            const doc = await PdfDocument.open(bytes, password);
            try {
              context.guard.assertCurrent();
              for (const area of areas) markAreaRedaction(doc, area.index, area.rect);
              if (!applyRedactions(doc, { rasterizePages: false }))
                throw new PdfAgentFailure('unsupported', 'The areas could not be redacted.');
              return doc.save();
            } finally {
              doc.dispose();
            }
          },
          context.guard,
        ),
        `Redacted ${areas.length} area${areas.length === 1 ? '' : 's'}.`,
      );
    },
  },
  {
    tool: opTool(
      'pdf_redactions_apply',
      'Apply the redaction marks the user drew. As Apply redactions does, everything under them is permanently removed. rasterizePages also turns each redacted page into a picture (default false). Refuses when there are no marks and on signed documents.',
      { rasterizePages: { type: 'boolean' } },
      ['rasterizePages'],
    ),
    needs: ['modify', 'copy'],
    effect: 'source-edit',
    async execute(input, context) {
      refuseSigned();
      const count = protectActions.redactionCount();
      if (!count) throw new PdfAgentFailure('invalid', 'There are no pending redaction marks.');
      return edited(
        await protectActions.applyRedactions(input.rasterizePages === true, context.guard),
        `Applied ${count} redaction mark${count === 1 ? '' : 's'}.`,
      );
    },
  },
];
