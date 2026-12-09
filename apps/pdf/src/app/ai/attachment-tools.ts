// SPDX-License-Identifier: Apache-2.0
/**
 * Attached files and embedded images (docs/spec/pdf-agent.md, Attachments and images): the
 * schemas and store-free edits the in-app executors and the headless ops share.
 */
import { addAttachment, deleteAttachment, listAttachments } from '../../engine/pdfium/attachments';
import type { PdfDocument } from '../../engine/pdfium/document';
import { PdfAgentFailure } from './agent-failure';
import { opTool, schema } from './op-schema';

/** The Send attachments the assistant attaches to a PDF (the run's reader takes a list). */
export const ATTACHABLE = [
  'pdf',
  'txt',
  'md',
  'csv',
  'json',
  'xml',
  'png',
  'jpg',
  'jpeg',
  'webp',
  'docx',
  'xlsx',
  'pptx',
  'zip',
];

const name = { type: 'string', minLength: 1, maxLength: 255 };

export const PDF_ATTACHMENT_ADD_TOOL = opTool(
  'pdf_attachment_add',
  "Attach a Send attachment to the PDF. Like Attachments › Add; name defaults to the file's own name; a name the PDF already has is refused.",
  {
    attachment: schema.attachment,
    name,
    description: { type: 'string', maxLength: 1000 },
  },
  ['name', 'description'],
);

export const PDF_ATTACHMENT_REMOVE_TOOL = opTool(
  'pdf_attachment_remove',
  'Remove an attached file (its name as pdf_attachments_list gives it). Like Attachments › Delete.',
  { name },
);

export const PDF_ATTACHMENT_SAVE_TOOL = opTool(
  'pdf_attachment_save',
  'Save an attached file through the save dialog. Like Attachments › Save; name as pdf_attachments_list gives it.',
  { name },
);

export const PDF_IMAGES_EXTRACT_TOOL = opTool(
  'pdf_images_extract',
  'Save the page images through the save dialog. Like Convert › Extract images (all pages when omitted; several as one ZIP): JPEGs as they are, the others as PNG, or every one as PNG with format "png". skipSmall skips images under 64 px on both sides; dedupe keeps one of identical images. The PDF is unchanged.',
  {
    pages: schema.pages(1000),
    skipSmall: { type: 'boolean' },
    dedupe: { type: 'boolean' },
    format: { type: 'string', enum: ['original', 'png'] },
  },
  ['pages', 'skipSmall', 'dedupe', 'format'],
);

/** The index of the attached file called `name`; a name two files share is refused. */
export function attachmentIndex(doc: PdfDocument, name: string): number {
  const hits = listAttachments(doc).filter((file) => file.name === name);
  if (hits.length === 1) return hits[0]!.index;
  throw new PdfAgentFailure(
    'invalid',
    hits.length
      ? `${hits.length} attached files are named ${JSON.stringify(name)}; remove them in the Attachments panel.`
      : `No attached file is named ${JSON.stringify(name)}; pdf_attachments_list gives the names.`,
  );
}

export function refuseTakenName(doc: PdfDocument, name: string) {
  if (listAttachments(doc).some((file) => file.name === name))
    throw new PdfAgentFailure(
      'invalid',
      `An attached file is already named ${JSON.stringify(name)}.`,
    );
}

export function attachFile(doc: PdfDocument, name: string, bytes: Uint8Array, description = '') {
  refuseTakenName(doc, name);
  addAttachment(doc, name, bytes, description);
}

export const removeAttachment = (doc: PdfDocument, name: string) =>
  deleteAttachment(doc, attachmentIndex(doc, name));
