// SPDX-License-Identifier: Apache-2.0
/**
 * The parts of a PDF `pdf read --with` adds (docs/spec/pdf-agent.md, Command line and MCP):
 * the in-app list tools' items (app/ai/read-lists.ts) and the engine's own readers, each list
 * at most 1,000 items as the in-app tools give. The copy permission is checked where the
 * command assembles its answer (`pdfCopyAllowed`).
 */
import { PdfDocument } from '../engine/pdfium/document';
import { listAttachments } from '../engine/pdfium/attachments';
import { readLinks } from '../engine/pdfium/links';
import { readPageImages } from '../engine/pdfium/page-images';
import { isEncrypted, readPermissions, userPermissions } from '../engine/pdfium/security';
import { verifySignatures } from '../engine/sign/verify';
import {
  listBookmarks,
  listDecorations,
  listNotes,
  listPages,
  MAX_LIST_ITEMS,
  searchText,
} from '../app/ai/read-lists';

export const PDF_READ_SECTIONS = [
  'sizes',
  'notes',
  'links',
  'images',
  'bookmarks',
  'attachments',
  'decorations',
  'security',
] as const;
export type PdfReadSection = (typeof PDF_READ_SECTIONS)[number];

/** The parts that give no content of the document: they need no copy permission. */
export const PDF_UNGUARDED_SECTIONS: readonly PdfReadSection[] = ['sizes', 'security'];

/** Whether the user may copy the document's content (the editor's decision). */
export async function pdfCopyAllowed(bytes: Uint8Array, password?: string): Promise<boolean> {
  const doc = await PdfDocument.open(bytes, password);
  try {
    return userPermissions(doc).copy;
  } finally {
    doc.dispose();
  }
}

const READERS: Record<
  Exclude<PdfReadSection, 'security'>,
  (doc: PdfDocument, indices: number[]) => unknown[]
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
  images: (doc, indices) =>
    indices.flatMap((index) =>
      readPageImages(doc, index).map((image) => ({ page: index + 1, ...image })),
    ),
  bookmarks: (doc) => listBookmarks(doc),
  attachments: (doc) => listAttachments(doc).map(({ index: _index, ...file }) => file),
  decorations: (doc) => listDecorations(doc),
};

/**
 * The `sections` of the PDF, per-page ones for one-based `pages`; `find` searches those
 * pages (`matches`). A list longer than 1,000 items is cut, and `truncated_lists` names it
 * (`security.signatures` as `signatures`).
 */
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
  const truncated: string[] = [];
  const bounded = <T>(name: string, items: T[]) => {
    if (items.length <= MAX_LIST_ITEMS) return items;
    truncated.push(name);
    return items.slice(0, MAX_LIST_ITEMS);
  };
  try {
    const indices = options.pages.map((page) => page - 1);
    const out: Record<string, unknown> = {};
    for (const section of options.sections) {
      if (section !== 'security') {
        out[section] = bounded(section, READERS[section](doc, indices));
        continue;
      }
      const { raw: _raw, ...permissions } = readPermissions(doc);
      out.security = {
        encrypted: isEncrypted(doc),
        permissions,
        signatures: bounded(
          'signatures',
          verifySignatures(doc, bytes).map((report) => ({
            ...report,
            signingTime: report.signingTime?.toISOString(),
          })),
        ),
      };
    }
    if (options.find) {
      // page by page, stopping once past the bound
      const matches: unknown[] = [];
      for (const index of indices) {
        matches.push(...searchText(doc, [index], options.find));
        if (matches.length > MAX_LIST_ITEMS) break;
      }
      out.matches = bounded('matches', matches);
    }
    if (truncated.length) out.truncated_lists = truncated;
    return out;
  } finally {
    doc.dispose();
  }
}
