// SPDX-License-Identifier: Apache-2.0
/**
 * Form field authoring through the form commands (docs/spec/pdf-agent.md): the ops are
 * form-field-ops.ts's, which the command line runs too.
 */
import type { DocumentOpGuard } from '@/app/document/runDocumentOp';
import { formActions } from '@/app/forms/formActions';
import { PDF_FIELD_EDIT_OPS, type FieldEdit } from './form-field-ops';
import { PDF_FIELDS_FLATTEN_TOOL, PDF_FIELDS_RESET_TOOL } from './form-fill';
import { edited, type PdfOpDefinition } from './ops';
import { inAppOp } from './shared-op-executor';

function runField(edit: FieldEdit, guard: DocumentOpGuard): Promise<boolean> {
  switch (edit.kind) {
    case 'create':
      return formActions.create(edit.pageIndex, edit.spec, guard);
    case 'signature':
      return formActions.createSignatureField(edit.pageIndex, edit.rect, edit.name, guard);
    case 'update':
      return formActions.update(edit.pageIndex, edit.index, edit.patch, guard);
    case 'remove':
      return formActions.remove(edit.pageIndex, edit.index, guard);
  }
}

export const PDF_FORM_FIELD_OPS: readonly PdfOpDefinition[] = [
  ...PDF_FIELD_EDIT_OPS.map((op) => inAppOp(op, runField)),
  {
    tool: PDF_FIELDS_RESET_TOOL,
    needs: ['fillForms'],
    effect: 'source-edit',
    async execute(_input, context) {
      return edited(await formActions.reset(context.guard), 'Reset the form.');
    },
  },
  {
    tool: PDF_FIELDS_FLATTEN_TOOL,
    needs: ['modify'],
    effect: 'source-edit',
    async execute(_input, context) {
      return edited(await formActions.flatten(context.guard), 'Flattened the form.');
    },
  },
];
