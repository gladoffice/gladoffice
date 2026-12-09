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
  "Attach a Send attachment. Like Attachments › Add; name defaults to the file's own name; a name the PDF already has is refused.",
  {
    attachment: schema.attachment,
    name,
    description: { type: 'string', maxLength: 1000 },
  },
  ['name', 'description'],
);

export const PDF_ATTACHMENT_REMOVE_TOOL = opTool(
  'pdf_attachment_remove',
  'Remove an attached file. Like Attachments › Delete; name as pdf_attachments_list gives it.',
  { name },
);

export const PDF_EXTRACT_TOOL = opTool(
  'pdf_extract',
  'Save an attached file or the page images. Through the save dialog. what "attachment" saves the file called name (as pdf_attachments_list gives it), like Attachments › Save. what "images" saves the images on pages (all when omitted; several as one ZIP), like Convert › Extract images: JPEGs as they are, the others as PNG, or every one as PNG with format "png"; skipSmall skips images under 64 px on both sides; dedupe keeps one of identical images. name goes only with what "attachment" (and is needed there), the image fields only with what "images". The PDF is unchanged.',
  {
    what: { type: 'string', enum: ['attachment', 'images'] },
    name,
    pages: schema.pages(1000),
    skipSmall: { type: 'boolean' },
    dedupe: { type: 'boolean' },
    format: { type: 'string', enum: ['original', 'png'] },
  },
  ['name', 'pages', 'skipSmall', 'dedupe', 'format'],
);

/** Why a pdf_extract input is refused, or null: name goes with an attachment, the image fields with images. */
export function extractProblem(input: Record<string, unknown>): string | null {
  const images = ['pages', 'skipSmall', 'dedupe', 'format'].filter((key) => key in input);
  if (input.what === 'attachment')
    return typeof input.name !== 'string'
      ? 'what "attachment" needs name'
      : images.length
        ? `${images.join(', ')}: only with what "images"`
        : null;
  return 'name' in input ? 'name: only with what "attachment"' : null;
}

/** The options of Extract images an input gives. */
export const imageOptions = (input: Record<string, unknown>) => ({
  skipSmall: input.skipSmall === true,
  dedupe: input.dedupe === true,
  format: input.format === 'png' ? ('png' as const) : ('original' as const),
});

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
