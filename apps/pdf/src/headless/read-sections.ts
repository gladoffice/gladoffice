// SPDX-License-Identifier: Apache-2.0
/**
 * The parts of a PDF `pdf read --with` adds (docs/spec/pdf-agent.md, Command line and MCP):
 * the in-app list tools' items (app/ai/read-lists.ts) and the engine's own readers.
 */
import { PdfDocument } from '../engine/pdfium/document';
import { listAttachments } from '../engine/pdfium/attachments';
import { readLinks } from '../engine/pdfium/links';
import { isEncrypted, readPermissions } from '../engine/pdfium/security';
import { verifySignatures } from '../engine/sign/verify';
import {
  listBookmarks,
  listDecorations,
  listNotes,
  listPages,
  searchText,
} from '../app/ai/read-lists';

export const PDF_READ_SECTIONS = [
  'sizes',
  'notes',
  'links',
  'bookmarks',
  'attachments',
  'decorations',
  'security',
] as const;
export type PdfReadSection = (typeof PDF_READ_SECTIONS)[number];

const READERS: Record<
  PdfReadSection,
  (doc: PdfDocument, indices: number[], bytes: Uint8Array) => unknown
> = {
  // pdf_pages_list's items: the displayed size, rotation and label of each page read
  sizes: listPages,
  notes: listNotes,
  links: (doc, indices) =>
    indices.flatMap((index) =>
      readLinks(doc, index).map(({ index: _annot, pageIndex, ...link }) => ({
        page: index + 1,
        ...link,
        ...(pageIndex !== undefined && pageIndex >= 0 ? { target: pageIndex + 1 } : {}),
      })),
    ),
  bookmarks: (doc) => listBookmarks(doc),
  attachments: (doc) => listAttachments(doc).map(({ index: _index, ...file }) => file),
  decorations: (doc) => listDecorations(doc),
  security: (doc, _indices, bytes) => {
    const { raw: _raw, ...permissions } = readPermissions(doc);
    return {
      encrypted: isEncrypted(doc),
      permissions,
      signatures: verifySignatures(doc, bytes).map((report) => ({
        ...report,
        signingTime: report.signingTime?.toISOString(),
      })),
    };
  },
};

/** The `sections` of the PDF, per-page ones for one-based `pages`; `find` searches those pages. */
export async function readPdfSections(
  bytes: Uint8Array,
  options: {
    pages: number[];
    sections: readonly PdfReadSection[];
    find?: string;
    password?: string;
  },
): Promise<Record<string, unknown>> {
  const doc = await PdfDocument.open(bytes, options.password);
  try {
    const indices = options.pages.map((page) => page - 1);
    const out: Record<string, unknown> = {};
    for (const section of options.sections) out[section] = READERS[section](doc, indices, bytes);
    if (options.find) out.matches = searchText(doc, indices, options.find);
    return out;
  } finally {
    doc.dispose();
  }
}
