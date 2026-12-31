// SPDX-License-Identifier: Apache-2.0
/**
 * The decoration ops of the PDF agent without the editor's stores (docs/spec/pdf-agent.md,
 * Command line and MCP): watermarks, headers and footers, page numbers, Bates numbers,
 * backgrounds and removing a saved decoration. Each op returns the decoration; the app adds
 * it through decorationActions (decoration-executor.ts), the command line on its document
 * (`applyDecoration`).
 */
import { addBatesNumbers, batesLabel, type BatesOptions } from '../../engine/pdfium/bates';
import { readDecorationGroups, removeDecorationGroup } from '../../engine/pdfium/decoration-groups';
import {
  addBackground,
  addHeaderFooter,
  addPageNumbers,
  addWatermark,
  type BackgroundSpec,
  type HeaderFooterSpec,
  type PageNumberPosition,
  type PageNumberSpec,
  type WatermarkSpec,
} from '../../engine/pdfium/decorations';
import type { PdfDocument } from '../../engine/pdfium/document';
import { PdfAgentFailure } from './agent-failure';
import { hexColor, opTool, pageIndices, schema, type SharedPdfOp } from './ops';

export type DecorationEdit =
  | { kind: 'watermark'; spec: WatermarkSpec }
  | { kind: 'headerFooter'; spec: HeaderFooterSpec }
  | { kind: 'pageNumbers'; spec: PageNumberSpec }
  | { kind: 'bates'; spec: BatesOptions }
  | { kind: 'background'; spec: BackgroundSpec }
  | { kind: 'remove'; groupId: string };

type DecorationOp = SharedPdfOp<DecorationEdit>;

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
// a page listed twice is decorated once, as the former pdf_pages_add_watermark and
// pdf_pages_add_numbers took it
const { uniqueItems: _unique, ...pages } = schema.pages(1000);
const color = (input: Record<string, unknown>, fallback: string) => ({
  ...hexColor((input.color as string | undefined) ?? fallback),
  a: 255,
});

/** Zero-based indices of the listed pages, or of every page. */
const listed = (input: Record<string, unknown>, pageCount: number) =>
  input.pages === undefined
    ? Array.from({ length: pageCount }, (_, index) => index)
    : [...new Set(pageIndices(input.pages, pageCount))];
const plural = (n: number) => `${n} page${n === 1 ? '' : 's'}`;

export const PDF_DECORATION_EDIT_OPS: readonly DecorationOp[] = [
  {
    tool: opTool(
      'pdf_watermark_add',
      'Watermark pages with a text or picture. Every page when pages is omitted; it stays within each visible page. Defaults: center, opacity 0.25, rotation 45, text size 48, #808080, picture scale 30.',
      {
        pages,
        text: schema.text(),
        attachment: schema.attachment,
        scale: {
          type: 'number',
          minimum: 1,
          maximum: 100,
          description: 'Picture width, % of the page width.',
        },
        position: {
          type: 'string',
          enum: [...position.enum, 'middle-left', 'middle-right', 'center', 'tile'],
        },
        opacity: { type: 'number', minimum: 0, maximum: 1, description: '0 to 1 fraction.' },
        rotation: { type: 'number', minimum: -360, maximum: 360, description: 'Degrees.' },
        size,
        color: schema.color,
      },
      ['pages', 'text', 'attachment', 'scale', 'position', 'opacity', 'rotation', 'size', 'color'],
    ),
    needs: ['modify'],
    picture: 'optional',
    prepare(input, { pageCount, image }) {
      if ((input.text === undefined) === !image)
        throw new PdfAgentFailure('invalid', 'Give a text or a picture, one of them.');
      const indices = listed(input, pageCount);
      return {
        edit: {
          kind: 'watermark',
          spec: {
            ...(image
              ? {
                  kind: 'image' as const,
                  image,
                  scale: ((input.scale as number | undefined) ?? 30) / 100,
                }
              : { kind: 'text' as const, text: input.text as string }),
            position: (input.position as WatermarkSpec['position'] | undefined) ?? 'center',
            pages: indices,
            opacity: (input.opacity as number | undefined) ?? 0.25,
            rotation: (input.rotation as number | undefined) ?? 45,
            style: {
              font: 'Helvetica',
              size: (input.size as number | undefined) ?? 48,
              color: color(input, '#808080'),
            },
          },
        },
        done: `Watermarked ${plural(indices.length)}.`,
      };
    },
  },
  {
    tool: opTool(
      'pdf_header_footer_add',
      'Add a centered header and footer. Pages are one-based; supports normal page macros.',
      {
        pages: schema.pages(),
        header: { type: 'string', maxLength: 4096 },
        footer: { type: 'string', maxLength: 4096 },
        margin: { type: 'number', minimum: 0, maximum: 720, description: 'points' },
        size: { type: 'number', minimum: 1, maximum: 144, description: 'points' },
      },
    ),
    needs: ['modify'],
    prepare(input, { pageCount, fileName, region }) {
      if (!input.header && !input.footer)
        throw new PdfAgentFailure('invalid', 'Give header or footer text.');
      return {
        edit: {
          kind: 'headerFooter',
          spec: {
            header: { center: input.header as string },
            footer: { center: input.footer as string },
            pages: pageIndices(input.pages, pageCount),
            margin: input.margin as number,
            style: {
              font: 'Helvetica',
              size: input.size as number,
              color: { r: 0, g: 0, b: 0, a: 255 },
            },
            ...(fileName ? { file: fileName } : {}),
            ...(region ? { region } : {}),
          },
        },
        done: 'Added the header and footer.',
      };
    },
  },
  {
    tool: opTool(
      'pdf_decoration_remove',
      'Remove a saved decoration. groupId names one group exactly.',
      {
        groupId: { type: 'string', minLength: 1, maxLength: 512 },
      },
    ),
    needs: ['modify'],
    prepare(input, { doc }) {
      const groupId = input.groupId as string;
      if (!/^[0-9a-f-]{36}$/.test(groupId))
        throw new PdfAgentFailure('invalid', 'Supply a saved decoration identity');
      if (!readDecorationGroups(doc).some((group) => group.id === groupId))
        throw new PdfAgentFailure('invalid', 'The saved decoration group does not exist');
      return { edit: { kind: 'remove', groupId }, done: 'Removed the decoration.' };
    },
  },
  {
    tool: opTool(
      'pdf_page_numbers_add',
      'Number the listed pages. Like the Page numbers command. Every page when pages is omitted. format must contain {page} and may contain {total}, e.g. "Page {page} of {total}". start is the number of the first listed page. Defaults: bottom-center, "{page}", start 1, margin 30, size 10, black.',
      {
        pages,
        position,
        format: { type: 'string', minLength: 1, maxLength: 256 },
        start: {
          type: 'integer',
          minimum: 0,
          maximum: 1000000,
          description: 'number of the first listed page',
        },
        margin,
        size,
        color: schema.color,
      },
      ['pages', 'position', 'format', 'start', 'margin', 'size', 'color'],
    ),
    needs: ['modify'],
    prepare(input, { pageCount, region }) {
      const format = (input.format as string | undefined) ?? '{page}';
      if (!format.includes('{page}'))
        throw new PdfAgentFailure('invalid', 'format must contain {page}.');
      const indices = listed(input, pageCount);
      return {
        edit: {
          kind: 'pageNumbers',
          spec: {
            pages: indices,
            position: (input.position as PageNumberPosition | undefined) ?? 'bottom-center',
            format,
            start: (input.start as number | undefined) ?? 1,
            margin: (input.margin as number | undefined) ?? 30,
            style: {
              font: 'Helvetica',
              size: (input.size as number | undefined) ?? 10,
              color: color(input, '#000000'),
            },
            ...(region ? { region } : {}),
          },
        },
        done: `Numbered ${plural(indices.length)}.`,
      };
    },
  },
  {
    tool: opTool(
      'pdf_bates_add',
      'Add Bates numbers to the listed pages. Sequential, like the Bates numbering command. Prefix + zero-padded number + suffix, in page order. Defaults: start 1, 6 digits, bottom-right, margin 24, size 10.',
      {
        pages: schema.pages(1000),
        start: { type: 'integer', minimum: 0, description: 'number of the first page' },
        digits: { type: 'integer', minimum: 1, maximum: 15, description: 'digits count' },
        prefix: { type: 'string', maxLength: 64 },
        suffix: { type: 'string', maxLength: 64 },
        position,
        margin,
        size,
      },
      ['start', 'digits', 'prefix', 'suffix', 'position', 'margin', 'size'],
    ),
    needs: ['modify'],
    prepare(input, { pageCount }) {
      const indices = pageIndices(input.pages, pageCount);
      const label = {
        start: (input.start as number | undefined) ?? 1,
        digits: (input.digits as number | undefined) ?? 6,
        prefix: (input.prefix as string | undefined) ?? '',
        suffix: (input.suffix as string | undefined) ?? '',
      };
      let last: string;
      try {
        last = batesLabel(label, indices.length - 1);
      } catch {
        throw new PdfAgentFailure('invalid', 'The prefix and suffix must fit on one line.');
      }
      return {
        edit: {
          kind: 'bates',
          spec: {
            ...label,
            pages: indices,
            position: (input.position as PageNumberPosition | undefined) ?? 'bottom-right',
            margin: (input.margin as number | undefined) ?? 24,
            style: {
              font: 'Helvetica',
              size: (input.size as number | undefined) ?? 10,
              color: { r: 0, g: 0, b: 0, a: 255 },
            },
          },
        },
        done: `Added Bates numbers ${batesLabel(label, 0)} to ${last}.`,
      };
    },
  },
  {
    tool: opTool(
      'pdf_background_add',
      'Add a background to the listed pages. It lies beneath their content, like the Background command. A colour and/or a picture the user attached to this Send. fit keeps the picture proportions, fill stretches it to the page.',
      {
        pages: schema.pages(1000),
        color: schema.color,
        attachment: schema.attachment,
        fit: { type: 'string', enum: ['fit', 'fill'] },
        opacity: { type: 'number', minimum: 0, maximum: 1, description: '0 to 1 fraction.' },
      },
      ['color', 'attachment', 'fit', 'opacity'],
    ),
    needs: ['modify'],
    picture: 'optional',
    prepare(input, { pageCount, image }) {
      const indices = pageIndices(input.pages, pageCount);
      if (input.color === undefined && !image)
        throw new PdfAgentFailure('invalid', 'Give a color, an attachment or both.');
      return {
        edit: {
          kind: 'background',
          spec: {
            pages: indices,
            ...(input.color ? { color: color(input, '') } : {}),
            ...(image ? { image } : {}),
            imageFit: (input.fit as 'fit' | 'fill' | undefined) ?? 'fit',
            opacity: (input.opacity as number | undefined) ?? 1,
          },
        },
        done: 'Added the background.',
      };
    },
  },
];

/** Add `edit` to `doc` with the engine functions the decoration commands call. */
export async function applyDecoration(doc: PdfDocument, edit: DecorationEdit): Promise<void> {
  switch (edit.kind) {
    case 'watermark':
      return addWatermark(doc, edit.spec);
    case 'headerFooter':
      return addHeaderFooter(doc, edit.spec);
    case 'pageNumbers':
      return addPageNumbers(doc, edit.spec);
    case 'bates':
      await addBatesNumbers(doc, edit.spec);
      return;
    case 'background':
      return addBackground(doc, edit.spec);
    case 'remove':
      removeDecorationGroup(doc, edit.groupId);
  }
}
