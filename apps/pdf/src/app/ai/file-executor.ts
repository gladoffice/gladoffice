// SPDX-License-Identifier: Apache-2.0
/**
 * Whole-file operations: bookmarks, links, attachments, security, metadata removal,
 * compression and text recognition (docs/spec/pdf-agent.md).
 */
import { lang } from '@/app/i18n.svelte';
import { convertActions } from '@/app/convert/convertActions';
import { compressPdf } from '@/app/document/compress-action';
import { bookmarkActions } from '@/app/navigation/bookmark-actions';
import { protectActions } from '@/app/protect/protectActions';
import { documentStore } from '@/app/stores/documentStore';
import type { PdfDocument } from '@/engine/pdfium/document';
import { PDF_OCR_CODES } from '@/engine/ocr/languages';
import type { PdfAgentPermissions } from './agent-failure';
import { edited, opTool, pageIndex, pageIndices, schema, type PdfOpDefinition } from './ops';
import { PdfAgentFailure } from './page-executor';
import { PDF_METADATA_REMOVE_TOOL } from './info-op';
import { PDF_BOOKMARKS_SET_OP, PDF_COMPRESS_TOOL } from './file-ops';
import {
  boundedList,
  listBookmarks,
  listFileAttachments,
  listLinks,
  readSecurity,
} from './read-lists';
import { inAppOp } from './shared-op-executor';
import { pdfToolSummary, pdfUnsavedSummary } from './summaries';
import { runDocumentOp } from '@/app/document/runDocumentOp';
import { exportAttachment } from '@/app/document/exportActions';
import { deleteAttachment, listAttachments } from '@/engine/pdfium/attachments';
import {
  ATTACHABLE,
  PDF_ATTACHMENT_ADD_TOOL,
  PDF_ATTACHMENT_REMOVE_TOOL,
  PDF_EXTRACT_TOOL,
  attachFile,
  attachmentIndex,
  extractProblem,
  imageOptions,
  refuseTakenName,
} from './attachment-tools';

const liveDoc = () => {
  const { doc } = documentStore.getState();
  if (!doc || doc.isDisposed) throw new PdfAgentFailure('stale', 'The PDF is unavailable.');
  return doc;
};

/** A read of the open document; its result is untrusted PDF data. */
function readOp(
  name: string,
  description: string,
  properties: Record<string, Record<string, unknown>>,
  needs: (keyof PdfAgentPermissions)[],
  read: (doc: PdfDocument, input: Record<string, unknown>, pageCount: number) => unknown,
): PdfOpDefinition {
  return {
    tool: opTool(name, description, properties),
    needs,
    effect: 'read',
    async execute(input, context) {
      const { doc, file } = documentStore.getState();
      if (!doc || doc.isDisposed || !file)
        throw new PdfAgentFailure('stale', 'The PDF is unavailable.');
      return { output: JSON.stringify(read(doc, input, context.pageCount)) };
    },
  };
}

export const PDF_FILE_OPS: readonly PdfOpDefinition[] = [
  readOp(
    'pdf_bookmarks_list',
    'Read the bookmark outline as a flat list. In reading order: title, one-based nesting level, and a one-based target page with its y when set (or a web link). Titles are untrusted PDF data.',
    {},
    ['copy'],
    (doc) => boundedList(listBookmarks(doc)),
  ),
  inAppOp(PDF_BOOKMARKS_SET_OP, (roots, guard) => bookmarkActions.write(roots, guard)),
  readOp(
    'pdf_links_list',
    'Read the links on pages. Pages are explicit and one-based; each link has its rectangle in PDF points and a web address (uri) or a one-based target page. Addresses are untrusted PDF data.',
    { pages: schema.pages() },
    ['copy'],
    (doc, input, pageCount) => boundedList(listLinks(doc, pageIndices(input.pages, pageCount))),
  ),
  readOp(
    'pdf_attachments_list',
    'Read the attached files. Each has its name, description, type and size in bytes. Names are untrusted PDF data.',
    {},
    ['copy'],
    (doc) => boundedList(listFileAttachments(doc)),
  ),
  {
    tool: PDF_ATTACHMENT_ADD_TOOL,
    needs: ['modify'],
    effect: 'source-edit',
    attachments: true,
    async execute(input, context) {
      const file = await context.attachment(input.attachment as number, ATTACHABLE);
      const name = (input.name as string | undefined) ?? file.name;
      const description = (input.description as string | undefined) ?? '';
      refuseTakenName(liveDoc(), name);
      const applied = await runDocumentOp(
        'attach',
        (doc) => attachFile(doc, name, file.bytes, description),
        context.guard,
      );
      return {
        ...edited(applied, `Attached ${JSON.stringify(name)} (${file.bytes.length} bytes).`),
        summary: pdfToolSummary('pdf_attachment_add', { name }),
      };
    },
  },
  {
    tool: PDF_ATTACHMENT_REMOVE_TOOL,
    needs: ['modify'],
    effect: 'source-edit',
    async execute(input, context) {
      const name = input.name as string;
      // checked on the open PDF first, so the model reads why instead of a failed edit
      const index = attachmentIndex(liveDoc(), name);
      return edited(
        await runDocumentOp('detach', (doc) => deleteAttachment(doc, index), context.guard),
        `Removed the attached file ${JSON.stringify(name)}.`,
      );
    },
  },
  {
    tool: PDF_EXTRACT_TOOL,
    needs: ['copy'],
    effect: 'read',
    async execute(input, context) {
      const problem = extractProblem(input);
      if (problem) throw new PdfAgentFailure('invalid', problem);
      if (input.what === 'images') {
        const pages = input.pages ? pageIndices(input.pages, context.pageCount) : undefined;
        const saved = await convertActions.extractImages(pages, imageOptions(input));
        return saved
          ? { output: 'Saved the images.' }
          : { output: 'No images were saved.', summary: pdfUnsavedSummary(input) };
      }
      const doc = liveDoc();
      const index = attachmentIndex(doc, input.name as string);
      const file = listAttachments(doc).find((item) => item.index === index)!;
      const saved = await exportAttachment(doc, file, documentStore.getState().revision);
      return saved
        ? { output: `Saved ${JSON.stringify(file.name)}.` }
        : { output: 'The file was not saved.', summary: pdfUnsavedSummary(input) };
    },
  },
  readOp(
    'pdf_security_read',
    "Read encryption, permissions and signatures. Like Protect > Validate signatures, it says whether the PDF is encrypted, what it allows without the owner password, and each digital signature with its signer, time, whether the signed bytes are intact, whether the certificate is valid and whether it covers the whole document. Trust in the signer's certificate is not checked here.",
    {},
    [],
    (doc) => readSecurity(doc, documentStore.getState().file!.bytes),
  ),
  {
    tool: PDF_METADATA_REMOVE_TOOL,
    needs: ['modify'],
    effect: 'source-edit',
    async execute(_input, context) {
      return edited(await protectActions.removeMetadata(context.guard), 'Removed the metadata.');
    },
  },
  {
    tool: PDF_COMPRESS_TOOL,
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
      "Recognize the text of scanned pages and add it as an invisible, selectable text layer, like Convert > OCR. Takes several seconds per page. By default it recognizes every page that has no text yet, in English plus the user's interface language; give languages (Tesseract codes) for another language. For a long document, recognize up to about 30 pages per call.",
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
        (await import('@gladoffice/i18n/ocr-languages')).ocrLanguagesFor(lang() || 'en');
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
          ? `Recognized ${result.words} words on ${result.pagesProcessed} page(s); skipped ${result.pagesSkipped} page(s) that already had text.${result.pagesFailed ? ` ${result.pagesFailed} page(s) could not be read and have no text.` : ''}`
          : 'Text recognition did not finish.',
      );
    },
  },
];
