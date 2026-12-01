// SPDX-License-Identifier: Apache-2.0
/** Every operation-executor catalog entry of the PDF agent, in catalog order. */
import { PDF_CONTENT_OPS } from './content-executor';
import { PDF_DECORATION_OPS } from './decoration-executor';
import { PDF_FILE_OPS } from './file-executor';
import { PDF_FORM_FIELD_OPS } from './form-field-executor';
import { PDF_MARKUP_OPS } from './markup-executor';
import { PDF_OBJECT_OPS } from './object-executor';
import { PDF_REDACTION_OPS } from './redaction-executor';
import { PDF_PAGE_FILE_OPS } from './page-file-executor';
import { PDF_SIGNATURE_OPS } from './signature-executor';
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
    summary:
      'text markup, shapes, text boxes, stamps, notes, links, changing and removing annotations',
    ops: PDF_MARKUP_OPS,
  },
  {
    name: 'objects',
    summary:
      'list, delete, move, resize, rotate, flip, layer and align page text and images; restyle text',
    ops: PDF_OBJECT_OPS,
  },
  {
    name: 'redaction',
    summary: 'redact areas, apply the user’s redaction marks',
    ops: PDF_REDACTION_OPS,
  },
  {
    name: 'forms',
    summary: 'fill, create, change, delete, reset and flatten form fields',
    ops: PDF_FORM_FIELD_OPS,
  },
  { name: 'signature', summary: 'place an attached signature picture', ops: PDF_SIGNATURE_OPS },
  {
    name: 'page-files',
    summary: 'insert pages from an attached PDF, extract, split, crop',
    ops: PDF_PAGE_FILE_OPS,
  },
  {
    name: 'content',
    summary: 'add text and pictures to the page content, change page images',
    ops: PDF_CONTENT_OPS,
  },
  {
    name: 'decoration',
    summary: 'watermarks, headers and footers, page numbers, Bates numbers, backgrounds',
    ops: PDF_DECORATION_OPS,
  },
  { name: 'file', summary: 'bookmarks, metadata, compress, OCR', ops: PDF_FILE_OPS },
];

export const PDF_OPS: readonly PdfOpDefinition[] = PDF_OP_TOPICS.flatMap((topic) => topic.ops);
