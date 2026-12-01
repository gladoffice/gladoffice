// SPDX-License-Identifier: Apache-2.0
/**
 * Visual signatures from an attached picture, as Quick sign places them
 * (docs/spec/pdf-agent.md): a stamp on the page, or the appearance of an empty
 * signature field. Never a digital signature.
 */
import { annotationActions } from '@/app/annotations/annotationActions';
import {
  captureVisualSignatureTarget,
  placeCapturedVisualSignature,
} from '@/app/forms/signature-placement';
import { documentStore } from '@/app/stores/documentStore';
import { ANNOT } from '@/engine/pdfium/annots';
import { FIELD, readFields } from '@/engine/pdfium/forms';
import type { Rect } from '@/engine/pdfium/links';
import { attachedImage, fitRect } from './image-attachment';
import { edited, opTool, pageIndex, schema, validRect, type PdfOpDefinition } from './ops';
import { PdfAgentFailure, pdfPermissions } from './page-executor';

export const PDF_SIGNATURE_OPS: readonly PdfOpDefinition[] = [
  {
    tool: opTool(
      'pdf_signature_place',
      "Place an attached signature picture on a page. The picture of a handwritten signature the user attached to this Send (png, jpg or webp) goes either inside rect on a page (kept to the picture's proportions), or as the appearance of an empty signature field given by fieldIndex and name from pdf_fields_list. This is a visual signature only; it does not digitally sign the PDF.",
      {
        attachment: schema.attachment,
        page: schema.page,
        rect: schema.rect,
        fieldIndex: { type: 'integer', minimum: 0 },
        name: { type: 'string', minLength: 1, maxLength: 256 },
      },
      ['rect', 'fieldIndex', 'name'],
    ),
    needs: ['annotate'],
    effect: 'source-edit',
    attachments: true,
    async execute(input, context) {
      const index = pageIndex(input.page, context.pageCount);
      const inField = input.fieldIndex !== undefined || input.name !== undefined;
      if (inField ? input.rect || input.fieldIndex === undefined || !input.name : !input.rect)
        throw new PdfAgentFailure('invalid', 'Give either rect, or fieldIndex and name.');
      const rect = input.rect ? validRect(input.rect as Rect) : null;
      if (inField) {
        const doc = documentStore.getState().doc;
        const field = doc && readFields(doc, index).find((item) => item.index === input.fieldIndex);
        if (!field || field.name !== input.name || field.type !== FIELD.SIGNATURE)
          throw new PdfAgentFailure('invalid', 'No signature field has that fieldIndex and name.');
        if (!pdfPermissions().fillForms)
          throw new PdfAgentFailure('forbidden', 'The PDF does not allow filling its fields.');
      }
      const image = await attachedImage(context, input.attachment as number);
      if (rect)
        return edited(
          await annotationActions.create(
            index,
            { subtype: ANNOT.STAMP, rect: fitRect(rect, image.width, image.height), image },
            false,
            context.guard,
          ),
          'Placed the signature picture.',
        );
      const target = captureVisualSignatureTarget(index, input.fieldIndex as number);
      if (!target)
        throw new PdfAgentFailure('invalid', 'The signature field is signed, filled or locked.');
      return edited(
        await placeCapturedVisualSignature(target, image, () => true, context.guard),
        'Placed the signature picture in the field.',
      );
    },
  },
];
