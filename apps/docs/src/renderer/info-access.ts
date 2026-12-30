// SPDX-License-Identifier: Apache-2.0
import type { AiInfoAccess } from '@gladoffice/docs-core/ai/info-tool'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { openedGitFileInfo } from '../web/git-file-info'
import type { FileActionContext } from './file-actions'

/**
 * The Info as the Document properties dialog shows it (the session's choice, else a
 * `.gladdoc`'s own, else the Word package's) and stored as its OK stores it: the session's
 * choice, so the document is unsaved and no undo step is made. The choice is kept here too,
 * since a run's draft context holds the value it started with.
 */
export function infoAccess(file: FileActionContext): AiInfoAccess {
  let chosen: DocInfo | undefined
  return {
    async read() {
      const known = chosen ?? file.docInfo ?? openedGitFileInfo()
      if (known) return known
      const { readDocInfo } = await import('@gladoffice/ooxml-repair/doc-info')
      return readDocInfo(file.doc?.parsed.internal.originalBytes ?? new Uint8Array())
    },
    choose(info) {
      chosen = info
      file.setDocInfo?.(info)
    },
  }
}
