// SPDX-License-Identifier: Apache-2.0
/**
 * What the PDF assistant's list tools read, without the editor's stores: the in-app tools
 * (pdf_pages_list, pdf_notes_list, pdf_bookmarks_list, pdf_decorations_list,
 * pdf_text_search) and `pdf read` (src/headless) give the same items
 * (docs/spec/pdf-agent.md, Command line and MCP).
 */
import type { PdfDocument } from '../../engine/pdfium/document';
import { readAnnotations } from '../../engine/pdfium/annots';
import { readBookmarks, type Bookmark } from '../../engine/pdfium/bookmarks';
import { readDecorationGroups } from '../../engine/pdfium/decoration-groups';
import { searchPage } from '../../engine/pdfium/textsel';

/** At most this many items in one list; `truncated` says when more were left out. */
export const MAX_LIST_ITEMS = 1000;

export const boundedList = (items: unknown[]) => ({
  items: items.slice(0, MAX_LIST_ITEMS),
  truncated: items.length > MAX_LIST_ITEMS,
});

/** Size and rotation of zero-based `indices`, each with its one-based page. */
export const listPages = (doc: PdfDocument, indices: number[]) =>
  indices.map((index) => ({ ...doc.pageInfo(index), page: index + 1 }));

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
  readDecorationGroups(doc)
    .slice(0, MAX_LIST_ITEMS)
    .map((group) => ({ ...group, pages: group.pages.map((index) => index + 1) }));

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
