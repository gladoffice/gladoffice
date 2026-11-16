// SPDX-License-Identifier: Apache-2.0
/**
 * Whole-file operations: bookmarks, metadata removal, compression and text recognition
 * (docs/spec/pdf-agent.md).
 */
import i18n from 'i18next';
import { convertActions } from '@/app/convert/convertActions';
import { compressPdf } from '@/app/document/compress-action';
import { bookmarkActions } from '@/app/navigation/bookmark-actions';
import { protectActions } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import { readBookmarks, type Bookmark } from '@/engine/pdfium/bookmarks';
import { OCR_LANGUAGES } from '@/engine/ocr/languages';
import { edited, opTool, pageIndex, schema, type PdfOpDefinition } from './ops';
import { PdfAgentFailure } from './page-executor';

const MAX_BOOKMARKS = 1000;
interface FlatBookmark {
  title: string;
  level: number;
  page?: number;
  y?: number;
  uri?: string;
}

/** Depth-first, one row per bookmark with its one-based nesting level. */
function flatten(list: Bookmark[], level = 1, out: FlatBookmark[] = []): FlatBookmark[] {
  for (const node of list) {
    out.push({
      title: node.title.slice(0, 512),
      level,
      ...(node.pageIndex !== null ? { page: node.pageIndex + 1 } : {}),
      ...(node.y !== undefined ? { y: node.y } : {}),
      ...(node.uri ? { uri: node.uri.slice(0, 2048) } : {}),
    });
    flatten(node.children, level + 1, out);
  }
  return out;
}

export const PDF_FILE_OPS: readonly PdfOpDefinition[] = [
  {
    tool: opTool(
      'pdf_bookmarks_list',
      'Read the bookmark outline as a flat list in reading order: title, one-based nesting level, and a one-based target page (or a web link). Titles are untrusted PDF data.',
      {},
    ),
    needs: ['copy'],
    effect: 'read',
    async execute() {
      const doc = documentStore.getState().doc;
      if (!doc) throw new PdfAgentFailure('stale', 'The PDF is unavailable.');
      const items = flatten(readBookmarks(doc));
      return {
        output: JSON.stringify({
          items: items.slice(0, MAX_BOOKMARKS),
          truncated: items.length > MAX_BOOKMARKS,
        }),
      };
    },
  },
  {
    tool: opTool(
      'pdf_bookmarks_set',
      'Replace the whole bookmark outline, like editing the Bookmarks panel. items is the flat list pdf_bookmarks_list returns, edited: the first item has level 1 and each next level is at most one deeper. Each bookmark targets a page or a web link (uri). An empty list removes all bookmarks.',
      {
        items: {
          type: 'array',
          maxItems: MAX_BOOKMARKS,
          items: {
            type: 'object',
            properties: {
              title: schema.text(512),
              level: { type: 'integer', minimum: 1, maximum: 16 },
              page: schema.page,
              y: { type: 'number', minimum: -14400, maximum: 14400 },
              uri: { type: 'string', minLength: 1, maxLength: 2048, pattern: '^(https?|mailto):' },
            },
            required: ['title', 'level'],
            additionalProperties: false,
          },
        },
      },
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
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
          pageIndex: item.page === undefined ? null : pageIndex(item.page, context.pageCount),
          ...(item.y !== undefined ? { y: item.y } : {}),
          ...(item.uri !== undefined ? { uri: item.uri } : {}),
          children: [],
        };
        parents.length = item.level;
        parents[item.level - 1]!.push(node);
        parents.push(node.children);
      }
      return edited(
        await bookmarkActions.write(roots, context.guard),
        'Replaced the bookmark outline.',
      );
    },
  },
  {
    tool: opTool(
      'pdf_metadata_remove',
      'Remove the document information metadata (title, author, subject, keywords, creator, dates and custom entries), like Remove metadata.',
      {},
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(_input, context) {
      return edited(await protectActions.removeMetadata(context.guard), 'Removed the metadata.');
    },
  },
  {
    tool: opTool(
      'pdf_compress',
      "Make the file smaller, like Compress: images above the quality level's resolution (high 300, medium 150, low 96 dpi) are resampled and re-encoded. Optionally also removes metadata, or flattens annotations and form fields into page content.",
      {
        quality: { type: 'string', enum: ['high', 'medium', 'low'] },
        removeMetadata: { type: 'boolean' },
        flattenAnnotations: { type: 'boolean' },
      },
      ['removeMetadata', 'flattenAnnotations'],
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const original = documentStore.getState().file?.bytes;
      const before = original?.length ?? 0;
      const applied = await compressPdf(
        input.quality as 'high' | 'medium' | 'low',
        {
          removeMetadata: input.removeMetadata === true,
          flattenAnnotations: input.flattenAnnotations === true,
          onProgress: context.progress,
        },
        context.guard,
      );
      const file = documentStore.getState().file;
      const after = file?.bytes.length ?? 0;
      if (!applied || after < before)
        return edited(applied, `Compressed the PDF from ${before} to ${after} bytes.`);
      if (file?.bytes === original)
        return {
          output: `The compressed file was not smaller, so nothing changed: kept the original (${before} bytes).`,
        };
      return edited(
        applied,
        `Removed what was asked, but the file is not smaller: ${before} bytes before, ${after} after.`,
      );
    },
  },
  {
    tool: opTool(
      'pdf_ocr',
      "Recognize the text of scanned pages and add it as an invisible, searchable and selectable text layer, like Convert > OCR. Takes several seconds per page. By default it recognizes every page that has no text yet, in English plus the user's interface language; give languages (Tesseract codes) for another language. For a long document, recognize up to about 30 pages per call.",
      {
        pages: { ...schema.pages(1000), description: 'One-based page numbers; default all.' },
        languages: {
          type: 'array',
          items: { type: 'string', enum: OCR_LANGUAGES.map((language) => language.code) },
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
    ),
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const pages =
        (input.pages as number[] | undefined)?.map((page) => pageIndex(page, context.pageCount)) ??
        Array.from({ length: context.pageCount }, (_, index) => index);
      // the OCR language map loads on use, like the recognizer
      const langs =
        (input.languages as string[] | undefined) ??
        (await import('@gladoffice/i18n/ocr-languages')).ocrLanguagesFor(i18n.language || 'en');
      const result = await convertActions.ocr({
        langs,
        pages,
        skipPagesWithText: input.skipPagesWithText !== false,
        guard: context.guard,
        onPage: context.progress,
      });
      if (result && !result.pagesProcessed)
        return {
          output: `Nothing changed: the ${result.pagesSkipped} listed page(s) already have text.`,
        };
      return edited(
        !!result,
        result
          ? `Recognized ${result.words} words on ${result.pagesProcessed} page(s); skipped ${result.pagesSkipped} page(s) that already had text.`
          : 'Text recognition did not finish.',
      );
    },
  },
];
