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
import {
  applyRedactions,
  markAreaRedaction,
  OFF_PAGE_AREA,
  onVisiblePage,
} from '@/engine/pdfium/redact';
import { withPlaces, type TextPlace } from '@/engine/pdfium/text-places';
import { edited, pageIndex, validRect, type PdfOpDefinition } from './ops';
import { PdfAgentFailure } from './page-executor';
import {
  PDF_REDACT_AREA_TOOL,
  PDF_REDACTIONS_APPLY_TOOL,
  PENDING_MARKS,
  SIGNED_REDACTION,
} from './redaction-tools';

/** Refuse a signed source: removing content rewrites the file and breaks its signatures. */
function refuseSigned(): void {
  const doc = documentStore.getState().doc;
  if (doc && isSigned(doc)) throw new PdfAgentFailure('unsupported', SIGNED_REDACTION);
}

export const PDF_REDACTION_OPS: readonly PdfOpDefinition[] = [
  {
    tool: PDF_REDACT_AREA_TOOL,
    needs: ['modify', 'copy'],
    effect: 'source-edit',
    async execute(input, context) {
      const areas = (input.areas as { page: number; rect: Rect }[]).map((area) => ({
        index: pageIndex(area.page, context.pageCount),
        rect: validRect(area.rect),
      }));
      refuseSigned();
      if (protectActions.redactionCount()) throw new PdfAgentFailure('invalid', PENDING_MARKS);
      const open = documentStore.getState().doc;
      if (open && areas.some((area) => !onVisiblePage(open, area.index, area.rect)))
        throw new PdfAgentFailure('invalid', OFF_PAGE_AREA);
      const { password } = documentStore.getState();
      const places: TextPlace[] = [];
      return edited(
        await runBytesOp(
          'redactApply',
          async (bytes) => {
            // A private document: a failed redaction cannot half-redact the viewer.
            const doc = await PdfDocument.open(bytes, password);
            try {
              context.guard.assertCurrent();
              for (const area of areas) markAreaRedaction(doc, area.index, area.rect);
              if (!applyRedactions(doc, { onElsewhere: (found) => places.push(...found) }))
                throw new PdfAgentFailure('unsupported', 'The areas could not be redacted.');
              return doc.save();
            } finally {
              doc.dispose();
            }
          },
          context.guard,
        ),
        withPlaces(`Redacted ${areas.length} area${areas.length === 1 ? '' : 's'}.`, places),
      );
    },
  },
  {
    tool: PDF_REDACTIONS_APPLY_TOOL,
    needs: ['modify', 'copy'],
    effect: 'source-edit',
    async execute(input, context) {
      refuseSigned();
      const count = protectActions.redactionCount();
      if (!count) throw new PdfAgentFailure('invalid', 'There are no pending redaction marks.');
      const places: TextPlace[] = [];
      return edited(
        await protectActions.applyRedactions(
          input.rasterizePages === true,
          context.guard,
          (found) => places.push(...found),
        ),
        withPlaces(`Applied ${count} redaction mark${count === 1 ? '' : 's'}.`, places),
      );
    },
  },
];
