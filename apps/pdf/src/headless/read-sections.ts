// SPDX-License-Identifier: Apache-2.0
/**
 * The parts of a PDF `pdf read --with` adds (docs/spec/pdf-agent.md, Command line and MCP):
 * the in-app list tools' items (app/ai/read-lists.ts) and the engine's own readers, under
 * the in-app tools' permission (copy) and their 1,000-item bound.
 */
import { PdfError } from '../engine/errors';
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

/** The parts any user may read; the others extract content and need the copy permission. */
const UNGUARDED = new Set<string>(['sizes', 'security']);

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
  images: (doc, indices) =>
    indices.flatMap((index) =>
      readPageImages(doc, index).map((image) => ({ page: index + 1, ...image })),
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

/**
 * The `sections` of the PDF, per-page ones for one-based `pages`; `find` searches those
 * pages (`matches`). A list longer than 1,000 items is cut, and `truncated` names it.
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
  try {
    const guarded = options.sections.filter((section) => !UNGUARDED.has(section));
    if ((guarded.length || options.find) && !userPermissions(doc).copy)
      throw new PdfError(
        'UNSUPPORTED',
        `The PDF's permissions do not allow copying its content (${[...guarded, ...(options.find ? ['find'] : [])].join(', ')}): the owner password is required`,
      );
    const indices = options.pages.map((page) => page - 1);
    const out: Record<string, unknown> = {};
    const lists: [string, unknown][] = options.sections.map((section) => [
      section,
      READERS[section](doc, indices, bytes),
    ]);
    if (options.find) lists.push(['matches', searchText(doc, indices, options.find)]);
    const truncated: string[] = [];
    for (const [name, value] of lists) {
      const cut = Array.isArray(value) && value.length > MAX_LIST_ITEMS;
      if (cut) truncated.push(name);
      out[name] = cut ? value.slice(0, MAX_LIST_ITEMS) : value;
    }
    if (truncated.length) out.truncated_lists = truncated;
    return out;
  } finally {
    doc.dispose();
  }
}
