// SPDX-License-Identifier: Apache-2.0
/** Bookmark (outline) edits through the document pipeline. */
import { writeBookmarks, type Bookmark } from '@/engine/pdfium/bookmarks';
import { runDocumentOp, type DocumentOpGuard } from '@/app/document/runDocumentOp';

export const bookmarkActions = {
  /** Replace the whole outline with `list`. */
  write(list: Bookmark[], guard: DocumentOpGuard = {}): Promise<boolean> {
    return runDocumentOp('bookmarks', (doc) => writeBookmarks(doc, list), guard);
  },
};
