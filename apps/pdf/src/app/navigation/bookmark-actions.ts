// SPDX-License-Identifier: Apache-2.0
/** Bookmark (outline) edits through the document pipeline. */
import { writeBookmarks, type Bookmark } from '@/engine/pdfium/bookmarks';
import { isPdfError } from '@/engine/errors';
import { runDocumentOp, type DocumentOpOptions } from '@/app/document/runDocumentOp';
import { UserFacingError } from '@/app/error-message';
import { t } from '@/app/i18n.svelte';

export const bookmarkActions = {
  /** Replace the whole outline with `list`; one past the read limits says so. */
  write(list: Bookmark[], guard: DocumentOpOptions = {}): Promise<boolean> {
    return runDocumentOp(
      'bookmarks: the outline',
      (doc) => {
        try {
          writeBookmarks(doc, list);
        } catch (error) {
          if (isPdfError(error, 'OUTLINE_LIMIT'))
            throw new UserFacingError(t('panels.bookmarkOutlineTooLarge'));
          throw error;
        }
      },
      guard,
    );
  },
};
