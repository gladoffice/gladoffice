// SPDX-License-Identifier: Apache-2.0
/**
 * Whole-file ops without the editor's stores (docs/spec/pdf-agent.md, Command line and MCP):
 * the bookmark outline and the Compress tool. The app runs them through its commands
 * (file-executor.ts), the command line on its own document (src/headless).
 */
import type { Bookmark } from '../../engine/pdfium/bookmarks';
import { PDF_OCR_CODES } from '../../engine/ocr/languages';
import { PdfAgentFailure } from './agent-failure';
import { opTool, pageIndex, schema, type SharedPdfOp } from './ops';
import { MAX_LIST_ITEMS, type FlatBookmark } from './read-lists';

export const PDF_BOOKMARKS_SET_OP: SharedPdfOp<Bookmark[]> = {
  tool: opTool(
    'pdf_bookmarks_set',
    'Replace the whole bookmark outline. Like editing the Bookmarks panel. items is the flat bookmark list a read returns (title, level, page, y), edited: the first item has level 1 and each next level is at most one deeper. Each bookmark targets a page or a web link (uri). An empty list removes all bookmarks.',
    {
      items: {
        type: 'array',
        maxItems: MAX_LIST_ITEMS,
        items: {
          type: 'object',
          properties: {
            title: schema.text(512),
            level: {
              type: 'integer',
              minimum: 1,
              maximum: 16,
              description: 'nesting level, 1-16; 1 is the top',
            },
            page: schema.page,
            y: {
              type: 'number',
              minimum: -14400,
              maximum: 14400,
              description: 'PDF points from the page bottom, -14400 to 14400; default the page top',
            },
            uri: { type: 'string', minLength: 1, maxLength: 2048, pattern: '^(https?|mailto):' },
          },
          required: ['title', 'level'],
          additionalProperties: false,
        },
      },
    },
  ),
  needs: ['modify'],
  prepare(input, { pageCount }) {
    const roots: Bookmark[] = [];
    const parents: Bookmark[][] = [roots];
    for (const item of input.items as FlatBookmark[]) {
      if (item.level > parents.length)
        throw new PdfAgentFailure(
          'invalid',
          `"${item.title}" is nested more than one level deeper.`,
        );
      if (item.uri !== undefined && (item.page !== undefined || item.y !== undefined))
        throw new PdfAgentFailure('invalid', 'A bookmark targets a page or a uri, not both.');
      const node: Bookmark = {
        title: item.title,
        pageIndex: item.page === undefined ? null : pageIndex(item.page, pageCount),
        ...(item.y !== undefined ? { y: item.y } : {}),
        ...(item.uri !== undefined ? { uri: item.uri } : {}),
        children: [],
      };
      parents.length = item.level;
      parents[item.level - 1]!.push(node);
      parents.push(node.children);
    }
    return { edit: roots, done: 'Replaced the bookmark outline.' };
  },
};

export const PDF_COMPRESS_TOOL = opTool(
  'pdf_compress',
  "Make the file smaller, like Compress. Images above the quality level's resolution (high 300, medium 150, low 96 dpi) are resampled and re-encoded. Optionally also removes metadata, or flattens annotations and form fields into page content.",
  {
    quality: { type: 'string', enum: ['high', 'medium', 'low'] },
    removeMetadata: { type: 'boolean' },
    flattenAnnotations: { type: 'boolean' },
  },
  ['removeMetadata', 'flattenAnnotations'],
);

export const PDF_OCR_TOOL = opTool(
  'pdf_ocr',
  "Recognize the text of scanned pages. It is added as an invisible, selectable text layer, like Convert > OCR. Takes several seconds per page. By default it recognizes every page that has no text yet, in English plus the user's interface language; give languages (Tesseract codes) for another language. For a long document, recognize up to about 30 pages per call.",
  {
    pages: { ...schema.pages(1000), description: 'One-based page numbers; default all.' },
    languages: {
      type: 'array',
      items: { type: 'string', enum: [...PDF_OCR_CODES] },
      minItems: 1,
      maxItems: 3,
      uniqueItems: true,
      description: 'Tesseract language codes, such as eng, deu or chi_sim.',
    },
    skipPagesWithText: {
      type: 'boolean',
      description: 'Leave pages that already have text alone (default true).',
    },
  },
  ['pages', 'languages', 'skipPagesWithText'],
);
