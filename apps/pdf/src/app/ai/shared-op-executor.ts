// SPDX-License-Identifier: Apache-2.0
/**
 * The in-app executor of a store-free op (ops.ts, SharedPdfOp; docs/spec/pdf-agent.md,
 * Command line and MCP): the op is prepared against the open document, then its edit runs
 * through the user's own command with the run's guard.
 */
import type { DocumentOpGuard } from '@/app/document/runDocumentOp';
import { annotationStore } from '@/app/stores/annotationStore';
import { documentStore } from '@/app/stores/documentStore';
import { PdfAgentFailure } from './agent-failure';
import { attachedImage } from './image-attachment';
import { edited, type PdfOpDefinition, type SharedPdfOp } from './ops';

export function inAppOp<E>(
  op: SharedPdfOp<E>,
  run: (edit: E, guard: DocumentOpGuard) => Promise<boolean>,
): PdfOpDefinition {
  return {
    tool: op.tool,
    needs: op.needs,
    effect: 'source-edit',
    // offered only when the host reads attachments; an optional picture is offered anyway
    ...(op.picture === 'required' ? { attachments: true } : {}),
    async execute(input, context) {
      const image =
        op.picture && input.attachment !== undefined
          ? await attachedImage(context, input.attachment as number)
          : undefined;
      const { doc, file } = documentStore.getState();
      if (!doc || doc.isDisposed) throw new PdfAgentFailure('stale', 'The PDF is unavailable.');
      const { edit, done } = op.prepare(input, {
        doc,
        pageCount: context.pageCount,
        style: annotationStore.getState().style,
        ...(image ? { image } : {}),
        ...(file ? { fileName: file.name } : {}),
      });
      return edited(await run(edit, context.guard), done);
    },
  };
}
