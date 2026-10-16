// SPDX-License-Identifier: Apache-2.0
/**
 * Page operations that take or make other PDFs, and cropping (docs/spec/pdf-agent.md):
 * inserting an attached PDF and cropping use pageActions; extracting and splitting
 * read pages with the Extract command's reader and open the result as new tabs.
 */
import { pageActions } from '@/app/document/pageActions';
import { readDocument } from '@/app/document/runDocumentOp';
import { useDocumentStore } from '@/app/stores/documentStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPages } from '@/engine/pdfium/pages';
import { edited, opTool, pageIndices, schema, type PdfOpDefinition } from './ops';
import { PdfAgentFailure } from './page-executor';

const MAX_OUTPUTS = 20;
const margin = { type: 'number', minimum: 0, maximum: 14400 };
const range = {
  type: 'object',
  properties: { first: schema.page, last: schema.page },
  required: ['first', 'last'],
  additionalProperties: false,
};

const baseName = () =>
  (useDocumentStore.getState().file?.name ?? 'document.pdf').replace(/\.pdf$/i, '');

/** One PDF per list of zero-based pages, read from the current document. */
async function readRanges(ranges: number[][]): Promise<Uint8Array[]> {
  const files = await readDocument('extract', async (doc) => {
    const out: Uint8Array[] = [];
    for (const pages of ranges) out.push(await extractPages(doc, pages));
    return out;
  });
  if (!files) throw new PdfAgentFailure('busy', 'The PDF is busy or changed. Try again.');
  return files;
}

export const PDF_PAGE_FILE_OPS: readonly PdfOpDefinition[] = [
  {
    tool: opTool(
      'pdf_pages_insert_file',
      'Insert pages of a PDF the user attached to this Send into this PDF, like Insert pages from file. after = 0 inserts before page 1; after = the page count appends (merge). pages picks one-based pages of the attached PDF, in the given order; all pages when omitted.',
      {
        attachment: schema.attachment,
        after: { type: 'integer', minimum: 0, description: 'Insert after this one-based page.' },
        pages: schema.pages(1000),
      },
      ['pages'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    attachments: true,
    async execute(input, context) {
      if ((input.after as number) > context.pageCount)
        throw new PdfAgentFailure('invalid', `This PDF has ${context.pageCount} pages.`);
      const file = await context.attachment(input.attachment as number, ['pdf']);
      let count: number;
      try {
        const attached = await PdfDocument.open(file.bytes);
        count = attached.pageCount;
        attached.dispose();
      } catch {
        throw new PdfAgentFailure(
          'invalid',
          `Attachment ${input.attachment as number} is not a PDF that opens without a password.`,
        );
      }
      context.guard.assertCurrent();
      const indices = input.pages ? pageIndices(input.pages, count) : undefined;
      return edited(
        await pageActions.insertFromFile(
          input.after as number,
          { name: file.name, bytes: file.bytes },
          indices,
          context.guard,
        ),
        `Inserted ${indices?.length ?? count} pages from ${JSON.stringify(file.name)}.`,
      );
    },
  },
  {
    tool: opTool(
      'pdf_pages_extract',
      'Copy the listed pages, in the given order, into one new PDF opened as an unsaved tab. The source PDF is unchanged; delete pages separately when asked to move them.',
      { pages: schema.pages(1000) },
    ),
    needs: ['copy'],
    effect: 'output',
    async execute(input, context) {
      const indices = pageIndices(input.pages, context.pageCount);
      const [bytes] = await readRanges([indices]);
      context.openOutputs([{ name: `${baseName()}-pages.pdf`, bytes: bytes! }]);
      return {
        output: 'Opened the extracted pages as a new unsaved tab. The source is unchanged.',
      };
    },
  },
  {
    tool: opTool(
      'pdf_pages_split',
      `Split the PDF into new unsaved tabs (at most ${MAX_OUTPUTS}): either every N pages, or explicit one-based page ranges. The source PDF is unchanged.`,
      {
        every: { type: 'integer', minimum: 1, description: 'Pages per part.' },
        ranges: { type: 'array', items: range, minItems: 1, maxItems: MAX_OUTPUTS },
      },
      ['every', 'ranges'],
    ),
    needs: ['copy'],
    effect: 'output',
    async execute(input, context) {
      if ((input.every === undefined) === (input.ranges === undefined))
        throw new PdfAgentFailure('invalid', 'Pass either every or ranges.');
      let ranges: number[][];
      if (input.every !== undefined) {
        const every = input.every as number;
        ranges = [];
        for (let first = 0; first < context.pageCount; first += every)
          ranges.push(
            Array.from({ length: Math.min(every, context.pageCount - first) }, (_, k) => first + k),
          );
      } else
        ranges = (input.ranges as { first: number; last: number }[]).map(({ first, last }) => {
          const [a, b] = pageIndices([first, last], context.pageCount);
          if (a! > b!) throw new PdfAgentFailure('invalid', 'A range needs first <= last.');
          return Array.from({ length: b! - a! + 1 }, (_, k) => a! + k);
        });
      if (ranges.length > MAX_OUTPUTS)
        throw new PdfAgentFailure(
          'invalid',
          `That makes ${ranges.length} parts; at most ${MAX_OUTPUTS} can open at once.`,
        );
      const files = await readRanges(ranges);
      const name = baseName();
      context.openOutputs(
        files.map((bytes, i) => ({
          name: `${name}-${ranges[i]![0]! + 1}-${ranges[i]!.at(-1)! + 1}.pdf`,
          bytes,
        })),
      );
      return {
        output: `Opened ${files.length} parts as new unsaved tabs. The source is unchanged.`,
      };
    },
  },
  {
    tool: opTool(
      'pdf_pages_crop',
      'Crop the listed pages by margins in points, measured on each page as displayed, like the Crop pages command; reset: true restores the full pages instead.',
      {
        pages: schema.pages(1000),
        top: margin,
        right: margin,
        bottom: margin,
        left: margin,
        reset: { type: 'boolean' },
      },
      ['top', 'right', 'bottom', 'left', 'reset'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const indices = pageIndices(input.pages, context.pageCount);
      const sides = ['top', 'right', 'bottom', 'left'] as const;
      if (input.reset === true) {
        if (sides.some((side) => input[side] !== undefined))
          throw new PdfAgentFailure('invalid', 'reset takes no margins.');
        return edited(
          await pageActions.clearCrop(indices, context.guard),
          'Restored the full pages.',
        );
      }
      const margins = Object.fromEntries(
        sides.map((side) => [side, (input[side] as number | undefined) ?? 0]),
      ) as Record<(typeof sides)[number], number>;
      if (sides.every((side) => !margins[side]))
        throw new PdfAgentFailure('invalid', 'Give at least one margin, or reset: true.');
      const { pages } = useDocumentStore.getState();
      if (
        indices.some(
          (index) =>
            pages[index]!.width - margins.left - margins.right <= 10 ||
            pages[index]!.height - margins.top - margins.bottom <= 10,
        )
      )
        throw new PdfAgentFailure('invalid', 'The margins leave less than 10 points of a page.');
      return edited(
        await pageActions.crop(indices, margins, context.guard),
        `Cropped ${indices.length} pages.`,
      );
    },
  },
];
