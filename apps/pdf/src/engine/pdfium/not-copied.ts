// SPDX-License-Identifier: Apache-2.0
import { bookmarksFollowPages } from './bookmarks';
import type { PdfDocument } from './document';
import { isEncrypted } from './security';

export type NotCopied =
  'bookmarks' | 'page labels' | 'tags' | 'attachments' | 'password protection';

/** What `doc` has that Extract and Split leave out: PDFium copies pages, not the document's own. */
export function notCopied(doc: PdfDocument): NotCopied[] {
  const { m, handle } = doc;
  const has: Record<NotCopied, boolean> = {
    bookmarks: !bookmarksFollowPages(doc),
    'page labels': doc.allPageInfos().some((page) => page.label),
    tags: m.FPDFCatalog_IsTagged(handle),
    attachments: m.FPDFDoc_GetAttachmentCount(handle) > 0,
    'password protection': isEncrypted(doc),
  };
  return (Object.keys(has) as NotCopied[]).filter((part) => has[part]);
}
