// SPDX-License-Identifier: Apache-2.0
/** Bookmark (outline) edits through the document pipeline. */
import type { Bookmark } from '@/engine/pdfium/bookmarks';
import { runEdit, type DocumentOpGuard } from '@/app/document/runDocumentOp';

export const bookmarkActions = {
  /** Replace the whole outline with `list`; one past the read limits says so. */
  write(list: Bookmark[], guard: DocumentOpGuard & { typing?: boolean } = {}): Promise<boolean> {
    return runEdit('bookmarks: the outline', 'writeBookmarks', [list], guard);
  },
};
