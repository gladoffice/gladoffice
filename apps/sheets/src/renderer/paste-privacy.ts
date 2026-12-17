// SPDX-License-Identifier: Apache-2.0
/**
 * Pasted HTML asks no other site for anything (docs/spec/editors/spreadsheet.md, Pasted
 * HTML), whatever CSP the host serves. Univer parses clipboard HTML in an inert document,
 * but the grid's converter then moves the HTML's <style> into the live page to read its
 * rules, and an @import there is fetched; the cell editor's converter keeps a remote
 * picture as a drawing of the cell, which an export or the next open would load. Both
 * converters get the HTML through `linkRemotePictures` first: remote pictures become links
 * and @imports go. Every grid paste route (keyboard, ribbon, Paste Special) ends in
 * `_pasteExternal`, every cell editor paste (keyboard, ribbon) in
 * `_genDocDataFromHtmlAndText`.
 */
import { IDocClipboardService } from '@univerjs/docs-ui'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { linkRemotePictures } from '@gladoffice/ui/pasted-html'

import type { UniverRuntime } from './univer-state'

type HtmlFirst = (html: string, ...rest: unknown[]) => unknown

/**
 * Patches private methods of Univer's clipboard service singletons; after a Univer upgrade the
 * E2E `pasting HTML into a sheet requests nothing from another origin` shows whether they
 * still exist.
 */
export function installPastePrivacy(runtime: UniverRuntime): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const restores = (
    [
      [injector.get(ISheetClipboardService), '_pasteExternal'],
      [injector.get(IDocClipboardService), '_genDocDataFromHtmlAndText'],
    ] as const
  ).map(([service, name]) => {
    const target = service as unknown as Record<string, HtmlFirst>
    const original = target[name]!
    target[name] = function (this: unknown, html, ...rest) {
      return original.call(this, html ? linkRemotePictures(html).html : html, ...rest)
    }
    return () => {
      target[name] = original
    }
  })
  return { dispose: () => restores.forEach((restore) => restore()) }
}
