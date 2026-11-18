// SPDX-License-Identifier: Apache-2.0
/**
 * The tools that take or make other PDFs (docs/spec/pdf-agent.md): their schemas, shared by
 * the in-app executors (page-file-executor.ts) and the headless ops (src/headless).
 */
import { opTool, schema } from './op-schema';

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
  'Insert pages of a PDF the user attached to this Send into this PDF, like Insert pages from file. after = 0 inserts before page 1; after = the page count appends (merge). pages picks one-based pages of the attached PDF, in the given order; all pages when omitted.',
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

export const PDF_PAGES_EXTRACT_TOOL = opTool(
  'pdf_pages_extract',
  'Copy the listed pages, in the given order, into one new PDF opened as an unsaved tab. The source PDF is unchanged; delete pages separately when asked to move them.',
  { pages: schema.pages(1000) },
);

export const PDF_PAGES_SPLIT_TOOL = opTool(
  'pdf_pages_split',
  `Split the PDF into new unsaved tabs (at most ${MAX_OUTPUTS}): either every N pages, or explicit one-based page ranges. The source PDF is unchanged.`,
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
