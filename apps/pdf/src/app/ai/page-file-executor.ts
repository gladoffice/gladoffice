// SPDX-License-Identifier: Apache-2.0
/**
 * Page operations that take or make other PDFs, and cropping (docs/spec/pdf-agent.md):
 * inserting or replacing pages from an attached PDF and cropping use pageActions; extracting and splitting
 * read pages with the Extract command's reader and open the result as new tabs.
 */
import { unzipSync } from 'fflate';
import { extractRanges, pageActions } from '@/app/document/pageActions';
import { readDocument } from '@/app/document/runDocumentOp';
import { documentStore } from '@/app/stores/documentStore';
import { PdfDocument } from '@/engine/pdfium/document';
import { notCopied } from '@/engine/pdfium/not-copied';
import { assertCopyAllowed } from '@/engine/pdfium/security';
import { edited, pageIndices, type PdfOpContext, type PdfOpDefinition } from './ops';
import {
  MAX_OUTPUTS,
  PDF_PAGES_CROP_OP,
  PDF_PAGES_EXTRACT_TOOL,
  PDF_PAGES_INSERT_FILE_TOOL,
  PDF_PAGES_REPLACE_TOOL,
  PDF_PAGES_SPLIT_TOOL,
} from './page-file-tools';
import { PdfAgentFailure } from './page-executor';
import { inAppOp } from './shared-op-executor';

const baseName = () =>
  (documentStore.getState().file?.name ?? 'document.pdf').replace(/\.pdf$/i, '');

/** One PDF per list of zero-based pages of the current document, and what they came without. */
async function readRanges(ranges: number[][]): Promise<{ files: Uint8Array[]; left: string }> {
  const read = await readDocument('extract', async (doc, bytes) => {
    const left = notCopied(doc);
    const names = ranges.map((_, k) => `${k}.pdf`);
    return {
      files: Object.values(unzipSync(await extractRanges(doc, bytes, ranges, names))),
      left: left.length ? ` Not copied from the original: ${left.join(', ')}.` : '',
    };
  });
  if (!read) throw new PdfAgentFailure('busy', 'The PDF is busy or changed. Try again.');
  return read;
}

/** The attached PDF at `index` and its page count. */
async function attachedPdf(context: PdfOpContext, index: number) {
  const file = await context.attachment(index, ['pdf']);
  let attached: PdfDocument;
  try {
    attached = await PdfDocument.open(file.bytes);
  } catch {
    throw new PdfAgentFailure(
      'invalid',
      `Attachment ${index} is not a PDF that opens without a password.`,
    );
  }
  const count = attached.pageCount;
  try {
    // checked here too so the model reads why, not the editor's error dialog
    assertCopyAllowed(attached);
  } catch (err) {
    throw new PdfAgentFailure('forbidden', (err as Error).message);
  } finally {
    attached.dispose();
  }
  context.guard.assertCurrent();
  return { file, count };
}

export const PDF_PAGE_FILE_OPS: readonly PdfOpDefinition[] = [
  {
    tool: PDF_PAGES_INSERT_FILE_TOOL,
    needs: ['assemble'],
    effect: 'source-edit',
    attachments: true,
    async execute(input, context) {
      if ((input.after as number) > context.pageCount)
        throw new PdfAgentFailure('invalid', `This PDF has ${context.pageCount} pages.`);
      const { file, count } = await attachedPdf(context, input.attachment as number);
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
    tool: PDF_PAGES_REPLACE_TOOL,
    needs: ['assemble'],
    effect: 'source-edit',
    attachments: true,
    async execute(input, context) {
      const targets = pageIndices(input.pages, context.pageCount);
      const { file, count } = await attachedPdf(context, input.attachment as number);
      const source = input.sourcePages ? pageIndices(input.sourcePages, count) : undefined;
      return edited(
        await pageActions.replace(targets, file.bytes, source, context.guard),
        `Replaced ${targets.length} pages with ${source?.length ?? count} pages from ${JSON.stringify(file.name)}.`,
      );
    },
  },
  {
    tool: PDF_PAGES_EXTRACT_TOOL,
    needs: ['copy'],
    effect: 'output',
    async execute(input, context) {
      const indices = pageIndices(input.pages, context.pageCount);
      const { files, left } = await readRanges([indices]);
      context.openOutputs([{ name: `${baseName()}-pages.pdf`, bytes: files[0]! }]);
      return {
        output: `Opened the extracted pages as a new unsaved tab. The source is unchanged.${left}`,
      };
    },
  },
  {
    tool: PDF_PAGES_SPLIT_TOOL,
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
      const { files, left } = await readRanges(ranges);
      const name = baseName();
      context.openOutputs(
        files.map((bytes, i) => ({
          name: `${name}-${ranges[i]![0]! + 1}-${ranges[i]!.at(-1)! + 1}.pdf`,
          bytes,
        })),
      );
      return {
        output: `Opened ${files.length} parts as new unsaved tabs. The source is unchanged.${left}`,
      };
    },
  },
  inAppOp(PDF_PAGES_CROP_OP, (edit, guard) =>
    'reset' in edit
      ? pageActions.clearCrop(edit.indices, guard)
      : pageActions.crop(edit.indices, edit.margins, guard),
  ),
];
