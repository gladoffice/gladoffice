// SPDX-License-Identifier: Apache-2.0
/**
 * The tools that take or make other PDFs (docs/spec/pdf-agent.md): their schemas, shared by
 * the in-app executors (page-file-executor.ts) and the headless ops (src/headless).
 */
import type { PdfDocument } from '../../engine/pdfium/document';
import { clearCropBox, cropPages } from '../../engine/pdfium/pages';
import { PdfAgentFailure } from './agent-failure';
import { opTool, schema } from './op-schema';
import { pageIndices, type SharedPdfOp } from './ops';

/** The most parts a split makes. */
export const MAX_OUTPUTS = 20;
const range = {
  type: 'object',
  properties: { first: schema.page, last: schema.page },
  required: ['first', 'last'],
  additionalProperties: false,
};

export const PDF_PAGES_INSERT_FILE_TOOL = opTool(
  'pdf_pages_insert_file',
  'Insert pages of an attached PDF, like Insert pages from file. The PDF is one the user attached to this Send. after = 0 inserts before page 1; after = the page count appends (merge). pages picks one-based pages of the attached PDF, in the given order; all pages when omitted.',
  {
    attachment: schema.attachment,
    after: {
      type: 'integer',
      minimum: 0,
      description: 'Insert after this one-based page: 0 to the page count.',
    },
    pages: schema.pages(1000),
  },
  ['pages'],
);

export const PDF_PAGES_REPLACE_TOOL = opTool(
  'pdf_pages_replace',
  'Replace pages with an attached PDF. Like Replace pages, it takes pages of a PDF the user attached to this Send. pages lists the one-based pages to replace; the new pages go where the lowest of them was. sourcePages picks one-based pages of the attached PDF, in the given order; all pages when omitted.',
  {
    attachment: schema.attachment,
    pages: schema.pages(1000),
    sourcePages: schema.pages(1000),
  },
  ['sourcePages'],
);

export const PDF_PAGES_EXTRACT_TOOL = opTool(
  'pdf_pages_extract',
  'Copy pages into a new PDF. The listed pages, in the given order, open as one unsaved tab. The source PDF is unchanged; delete pages separately when asked to move them.',
  { pages: schema.pages(1000) },
);

export const PDF_PAGES_SPLIT_TOOL = opTool(
  'pdf_pages_split',
  `Split the PDF into new unsaved tabs. At most ${MAX_OUTPUTS}: either every N pages, or explicit one-based page ranges. The source PDF is unchanged.`,
  {
    every: {
      type: 'integer',
      minimum: 1,
      description: 'Pages per part, 1 or more; the last part takes the rest.',
    },
    ranges: {
      type: 'array',
      items: range,
      minItems: 1,
      maxItems: MAX_OUTPUTS,
      description: 'One-based page ranges, first <= last; one part each.',
    },
  },
  ['every', 'ranges'],
);

type Margins = { top: number; right: number; bottom: number; left: number };
type CropEdit = { indices: number[] } & ({ margins: Margins } | { reset: true });
const SIDES = ['top', 'right', 'bottom', 'left'] as const;
const margin = { type: 'number', minimum: 0, maximum: 14400, description: 'points' };

export const PDF_PAGES_CROP_OP: SharedPdfOp<CropEdit> = {
  tool: opTool(
    'pdf_pages_crop',
    'Crop the listed pages by margins. Margins are in points, measured on each page as displayed, like the Crop pages command; reset: true restores the full pages instead.',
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
  prepare(input, { doc, pageCount }) {
    const indices = pageIndices(input.pages, pageCount);
    if (input.reset === true) {
      if (SIDES.some((side) => input[side] !== undefined))
        throw new PdfAgentFailure('invalid', 'reset takes no margins.');
      return { edit: { indices, reset: true }, done: 'Restored the full pages.' };
    }
    const margins = Object.fromEntries(
      SIDES.map((side) => [side, (input[side] as number | undefined) ?? 0]),
    ) as Margins;
    if (SIDES.every((side) => !margins[side]))
      throw new PdfAgentFailure('invalid', 'Give at least one margin, or reset: true.');
    if (
      indices.some((index) => {
        const { width, height } = doc.pageInfo(index);
        return (
          width - margins.left - margins.right <= 10 || height - margins.top - margins.bottom <= 10
        );
      })
    )
      throw new PdfAgentFailure('invalid', 'The margins leave less than 10 points of a page.');
    return { edit: { indices, margins }, done: `Cropped ${indices.length} pages.` };
  },
};

/** Run a crop on `doc` as the Crop pages command does. */
export function applyCrop(doc: PdfDocument, edit: CropEdit): void {
  if ('reset' in edit) clearCropBox(doc, edit.indices);
  else cropPages(doc, edit.indices, edit.margins);
}
