// SPDX-License-Identifier: Apache-2.0
/** Every operation-executor catalog entry of the PDF agent, in catalog order. */
import { PDF_CONTENT_OPS } from './content-executor';
import { PDF_DECORATION_OPS } from './decoration-executor';
import { PDF_FILE_OPS } from './file-executor';
import { PDF_LIBRARY_OPS } from './library-executor';
import { PDF_FORM_FIELD_OPS } from './form-field-executor';
import { PDF_MARKUP_OPS } from './markup-executor';
import { PDF_OBJECT_OPS } from './object-executor';
import { PDF_REDACTION_OPS } from './redaction-executor';
import { PDF_PAGE_FILE_OPS } from './page-file-executor';
import { PDF_SIGNATURE_OPS } from './signature-executor';
import { PDF_TRANSLATE_OPS } from './translate-executor';
import type { PdfOpDefinition } from './ops';

/**
 * The operations by `guide` topic (docs/spec/agent-editors.md, Guides and the token
 * budget): the model sees each one's first sentence and top-level fields, and reads the
 * topic for the full description and schema before the first use.
 */
export const PDF_OP_TOPICS: readonly {
  name: string;
  summary: string;
  ops: readonly PdfOpDefinition[];
}[] = [
  {
    name: 'markup',
    summary: 'text markup, shapes, text boxes, stamps, notes, links; change or remove annotations',
    ops: PDF_MARKUP_OPS,
  },
  {
    name: 'objects',
    summary: 'page text and images: list, delete, move, resize, turn, arrange, restyle',
    ops: PDF_OBJECT_OPS,
  },
  {
    name: 'redaction',
    summary: 'redact text or areas, apply the user’s marks',
    ops: PDF_REDACTION_OPS,
  },
  {
    name: 'forms',
    summary: 'fill, create, change, delete, reset and flatten form fields',
    ops: PDF_FORM_FIELD_OPS,
  },
  { name: 'signature', summary: 'place an attached signature picture', ops: PDF_SIGNATURE_OPS },
  {
    name: 'pages',
    summary: 'rotate, delete, insert, duplicate, reorder, reverse, resize, N-up, grid split',
    ops: [],
  },
  {
    name: 'page-files',
    summary: 'insert or replace pages from an attached PDF, extract, split, crop',
    ops: PDF_PAGE_FILE_OPS,
  },
  {
    name: 'content',
    summary: 'add page text and pictures (attached or from the library), change page images',
    ops: [...PDF_LIBRARY_OPS, ...PDF_CONTENT_OPS],
  },
  {
    name: 'decoration',
    summary: 'watermarks, headers and footers, page numbers, Bates numbers, backgrounds',
    ops: PDF_DECORATION_OPS,
  },
  {
    name: 'file',
    summary: 'bookmarks, links, attachments, security, metadata, translation, compress, OCR',
    ops: [...PDF_FILE_OPS, ...PDF_TRANSLATE_OPS],
  },
];

export const PDF_OPS: readonly PdfOpDefinition[] = PDF_OP_TOPICS.flatMap((topic) => topic.ops);
