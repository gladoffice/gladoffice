// SPDX-License-Identifier: Apache-2.0
/**
 * The parts of a PDF `pdf read --with` adds (docs/spec/pdf-agent.md, Command line and MCP):
 * the in-app list tools' items (app/ai/read-lists.ts) and the engine's own readers, each list
 * at most 1,000 items as the in-app tools give. The copy permission is checked where the
 * command assembles its answer (`pdfCopyAllowed`).
 */
import { readAccessibility } from '../engine/pdfium/accessibility';
import { annotTypeName } from '../engine/pdfium/annots';
import { PdfDocument } from '../engine/pdfium/document';
import { readPageImages } from '../engine/pdfium/page-images';
import { userPermissions } from '../engine/pdfium/security';
import {
  listBookmarks,
  listDecorations,
  listFileAttachments,
  listLinks,
  listNotes,
  listPages,
  MAX_LIST_ITEMS,
  readSecurity,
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
  'accessibility',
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
  Exclude<PdfReadSection, 'security' | 'accessibility'>,
  (doc: PdfDocument, indices: number[]) => unknown[]
> = {
  // pdf_pages_list's items: the displayed size, rotation and label of each page read
  sizes: listPages,
  // an outside agent reads the type by its PDF name, not the engine's number
  notes: (doc, indices) =>
    listNotes(doc, indices).map((note) => ({ ...note, subtype: annotTypeName(note.subtype) })),
  links: listLinks,
  images: (doc, indices) =>
    indices.flatMap((index) =>
      readPageImages(doc, index).map(({ object: _, ...image }) => ({ page: index + 1, ...image })),
    ),
  bookmarks: (doc) => listBookmarks(doc),
  attachments: listFileAttachments,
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
      if (section === 'accessibility') {
        const { fieldsWithoutTooltip, pagesWithoutTabOrder, ...rest } = readAccessibility(doc);
        out.accessibility = {
          ...rest,
          fields_without_tooltip: bounded('fields_without_tooltip', fieldsWithoutTooltip),
          pages_without_tab_order: bounded('pages_without_tab_order', pagesWithoutTabOrder),
        };
        continue;
      }
      if (section !== 'security') {
        out[section] = bounded(section, READERS[section](doc, indices));
        continue;
      }
      const security = await readSecurity(doc, bytes);
      out.security = { ...security, signatures: bounded('signatures', security.signatures) };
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
