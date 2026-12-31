// SPDX-License-Identifier: Apache-2.0
/**
 * What the PDF assistant's list tools read, without the editor's stores: the in-app tools
 * (pdf_pages_list, pdf_notes_list, pdf_bookmarks_list, pdf_decorations_list,
 * pdf_text_search, pdf_links_list, pdf_attachments_list, pdf_security_read) and `pdf read`
 * (src/headless) give the same items (docs/spec/pdf-agent.md, Command line and MCP).
 */
import type { PdfAccessibility } from '../../engine/pdfium/accessibility';
import type { PdfDocument } from '../../engine/pdfium/document';
import { readAnnotations } from '../../engine/pdfium/annots';
import { listAttachments } from '../../engine/pdfium/attachments';
import { readLinks } from '../../engine/pdfium/links';
import { visibleBox } from '../../engine/pdfium/pages';
import { isEncrypted, readPermissions } from '../../engine/pdfium/security';
import { countSignatures } from '../../engine/pdfium/signatures';
import { readBookmarks, type Bookmark } from '../../engine/pdfium/bookmarks';
import { readDecorationGroups } from '../../engine/pdfium/decoration-groups';
import { searchPage } from '../../engine/pdfium/textsel';

/** At most this many items in one list; `truncated` says when more were left out. */
export const MAX_LIST_ITEMS = 1000;

export const boundedList = (items: unknown[]) => ({
  items: items.slice(0, MAX_LIST_ITEMS),
  truncated: items.length > MAX_LIST_ITEMS,
});

/**
 * Size and rotation of zero-based `indices`, each with its one-based page and its crop box
 * (`box`, native points): the space rectangles such as redaction areas are given in.
 */
export const listPages = (doc: PdfDocument, indices: number[]) =>
  indices.map((index) => ({
    ...doc.pageInfo(index),
    page: index + 1,
    box: visibleBox(doc, index),
  }));

/** Review annotations; a reply names the note it answers in `inReplyTo`. */
export const listNotes = (doc: PdfDocument, indices: number[]) =>
  indices.flatMap((index) =>
    readAnnotations(doc, index).map((note) => ({
      page: index + 1,
      name: note.name,
      subtype: note.subtype,
      contents: note.contents.slice(0, 4096),
      author: note.author,
      inReplyTo: note.inReplyTo,
      rect: note.rect,
    })),
  );

export const searchText = (
  doc: PdfDocument,
  indices: number[],
  query: string,
  options: { matchCase?: boolean; wholeWord?: boolean } = {},
) =>
  indices.flatMap((index) =>
    searchPage(doc, index, query, options).map(({ pageIndex, ...hit }) => ({
      page: pageIndex + 1,
      ...hit,
    })),
  );

export const listDecorations = (doc: PdfDocument) =>
  readDecorationGroups(doc).map((group) => ({
    ...group,
    pages: group.pages.map((index) => index + 1),
  }));

export interface FlatBookmark {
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

export const listBookmarks = (doc: PdfDocument) => flatten(readBookmarks(doc));

export const listLinks = (doc: PdfDocument, indices: number[]) =>
  indices.flatMap((index) =>
    readLinks(doc, index).map(({ index: _annot, pageIndex, ...link }) => ({
      page: index + 1,
      ...link,
      ...(pageIndex !== undefined && pageIndex >= 0 ? { target: pageIndex + 1 } : {}),
    })),
  );

export const listFileAttachments = (doc: PdfDocument) =>
  listAttachments(doc).map(({ index: _index, ...file }) => file);

/** Encryption, permissions and the check of each digital signature of the saved `bytes`. */
export async function readSecurity(doc: PdfDocument, bytes: Uint8Array) {
  const { raw: _raw, ...permissions } = readPermissions(doc);
  const encrypted = isEncrypted(doc);
  // the check and its library, loaded for a signed file only
  const sign = countSignatures(doc) ? await import('../../engine/sign') : null;
  if (doc.isDisposed) throw new Error('The PDF was closed.');
  const reports = sign?.verifySignatures(doc, bytes) ?? [];
  // The quick check knows RSA only: PKI.js decides on a signature it cannot confirm.
  if (reports.some((report) => !report.intact)) {
    const { verifySignaturesDetailed } = await import('../../engine/sign/verifyDetailed');
    const detailed = doc.isDisposed ? [] : await verifySignaturesDetailed(doc, bytes);
    detailed.forEach((report, i) => {
      if (reports[i]!.intact || (reports[i]!.signer && !report.intact)) return;
      // no trust list here, so what depends on one stays out
      const { trusted: _t, chainError: _c, ltv: _l, timestamp: _s, ...rest } = report;
      reports[i] = rest;
    });
  }
  return {
    encrypted,
    permissions,
    signatures: reports.map((report) => ({
      ...report,
      signingTime: report.signingTime?.toISOString(),
    })),
  };
}

/** The accessibility report as an agent reads it, each list cut by `bounded`. */
export function accessibilityLists(
  { tagged, title, language, ...lists }: PdfAccessibility,
  bounded: <T>(name: string, list: T[]) => T[],
) {
  return {
    tagged,
    title,
    language,
    pages_without_text: bounded('pages_without_text', lists.pagesWithoutText),
    fields_without_tooltip: bounded('fields_without_tooltip', lists.fieldsWithoutTooltip),
    pages_without_tab_order: bounded('pages_without_tab_order', lists.pagesWithoutTabOrder),
    figures_without_alt: bounded('figures_without_alt', lists.figuresWithoutAlt),
  };
}
