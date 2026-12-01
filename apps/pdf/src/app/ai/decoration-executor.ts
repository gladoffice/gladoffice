// SPDX-License-Identifier: Apache-2.0
/** Page numbers, Bates numbers and backgrounds through decorationActions (docs/spec/pdf-agent.md). */
import { decorationActions } from '@/app/document/decoration-actions';
import { batesLabel } from '@/engine/pdfium/bates';
import type { PageNumberPosition } from '@/engine/pdfium/decorations';
import { attachedImage } from './image-attachment';
import { edited, hexColor, opTool, pageIndices, schema, type PdfOpDefinition } from './ops';
import { PdfAgentFailure } from './page-executor';

const position = {
  type: 'string',
  enum: ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right'],
};
const margin = {
  type: 'number',
  minimum: 0,
  maximum: 720,
  description: 'Distance from the page edge in points.',
};
const size = { type: 'number', minimum: 4, maximum: 144, description: 'Font size in points.' };

export const PDF_DECORATION_OPS: readonly PdfOpDefinition[] = [
  {
    tool: opTool(
      'pdf_page_numbers_add',
      'Add page numbers to the listed pages, like Page numbers. format must contain {page} and may contain {total}, e.g. "Page {page} of {total}". start is the number of the first listed page. Defaults: margin 30, size 10, black.',
      {
        pages: schema.pages(1000),
        position,
        format: { type: 'string', minLength: 1, maxLength: 256 },
        start: { type: 'integer', minimum: 0, maximum: 1000000 },
        margin,
        size,
        color: schema.color,
      },
      ['start', 'margin', 'size', 'color'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      if (!(input.format as string).includes('{page}'))
        throw new PdfAgentFailure('invalid', 'format must contain {page}.');
      return edited(
        await decorationActions.pageNumbers(
          {
            pages: pageIndices(input.pages, context.pageCount),
            position: input.position as PageNumberPosition,
            format: input.format as string,
            start: (input.start as number | undefined) ?? 1,
            margin: (input.margin as number | undefined) ?? 30,
            style: {
              font: 'Helvetica',
              size: (input.size as number | undefined) ?? 10,
              color: { ...hexColor((input.color as string | undefined) ?? '#000000'), a: 255 },
            },
          },
          context.guard,
        ),
        'Added page numbers.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_bates_add',
      'Stamp sequential Bates numbers on the listed pages, like Bates numbering. Prefix + zero-padded number + suffix, in page order. Defaults: start 1, 6 digits, bottom-right, margin 24, size 10.',
      {
        pages: schema.pages(1000),
        start: { type: 'integer', minimum: 0 },
        digits: { type: 'integer', minimum: 1, maximum: 15 },
        prefix: { type: 'string', maxLength: 64 },
        suffix: { type: 'string', maxLength: 64 },
        position,
        margin,
        size,
      },
      ['start', 'digits', 'prefix', 'suffix', 'position', 'margin', 'size'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const pages = pageIndices(input.pages, context.pageCount);
      const label = {
        start: (input.start as number | undefined) ?? 1,
        digits: (input.digits as number | undefined) ?? 6,
        prefix: (input.prefix as string | undefined) ?? '',
        suffix: (input.suffix as string | undefined) ?? '',
      };
      try {
        batesLabel(label, pages.length - 1);
      } catch {
        throw new PdfAgentFailure('invalid', 'The prefix and suffix must fit on one line.');
      }
      return edited(
        await decorationActions.bates(
          {
            ...label,
            pages,
            position: (input.position as PageNumberPosition | undefined) ?? 'bottom-right',
            margin: (input.margin as number | undefined) ?? 24,
            style: {
              font: 'Helvetica',
              size: (input.size as number | undefined) ?? 10,
              color: { r: 0, g: 0, b: 0, a: 255 },
            },
          },
          context.guard,
        ),
        `Added Bates numbers ${batesLabel(label, 0)} to ${batesLabel(label, pages.length - 1)}.`,
      );
    },
  },
  {
    tool: opTool(
      'pdf_background_add',
      'Put a background beneath the content of the listed pages, like Background. A colour and/or a picture the user attached to this Send. fit keeps the picture proportions, fill stretches it to the page.',
      {
        pages: schema.pages(1000),
        color: schema.color,
        attachment: schema.attachment,
        fit: { type: 'string', enum: ['fit', 'fill'] },
        opacity: { type: 'number', minimum: 0, maximum: 1 },
      },
      ['color', 'attachment', 'fit', 'opacity'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const pages = pageIndices(input.pages, context.pageCount);
      if (input.color === undefined && input.attachment === undefined)
        throw new PdfAgentFailure('invalid', 'Give a color, an attachment or both.');
      const image =
        input.attachment === undefined
          ? undefined
          : await attachedImage(context, input.attachment as number);
      return edited(
        await decorationActions.background(
          {
            pages,
            ...(input.color ? { color: { ...hexColor(input.color as string), a: 255 } } : {}),
            ...(image ? { image } : {}),
            imageFit: (input.fit as 'fit' | 'fill' | undefined) ?? 'fit',
            opacity: (input.opacity as number | undefined) ?? 1,
          },
          context.guard,
        ),
        'Added the background.',
      );
    },
  },
];
