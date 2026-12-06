// SPDX-License-Identifier: Apache-2.0
/**
 * Pasted HTML asks no other site for anything (docs/spec/editors/spreadsheet.md, Pasted
 * HTML), whatever CSP the host serves. Univer parses clipboard HTML in an inert document,
 * but the grid's converter then moves the HTML's <style> into the live page to read its
 * rules, and an @import there is fetched. The converter gets the HTML through
 * `linkRemotePictures` first: remote pictures become links and @imports go. Every grid
 * paste route (keyboard, ribbon, Paste Special) ends in `_pasteExternal`.
 */
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { linkRemotePictures } from '@gladoffice/ui/pasted-html'

import type { UniverRuntime } from './univer-state'

export function installPastePrivacy(runtime: UniverRuntime): { dispose(): void } {
  // patching a private method of Univer's clipboard service singleton
  const service = runtime.univer.__getInjector().get(ISheetClipboardService) as unknown as {
    _pasteExternal: (html: string, pasteType: unknown) => Promise<boolean>
  }
  const original = service._pasteExternal
  service._pasteExternal = function (html, pasteType) {
    return original.call(this, html ? linkRemotePictures(html).html : html, pasteType)
  }
  return {
    dispose: () => {
      service._pasteExternal = original
    },
  }
}
