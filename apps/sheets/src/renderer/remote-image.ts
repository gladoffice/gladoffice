// SPDX-License-Identifier: Apache-2.0
/**
 * `IMAGE()` loads no picture from another site (docs/spec/editors.md, Sheets › Pictures
 * from other sites), whatever CSP the host serves. Univer's image-formula controller
 * measures each source with `new Image()` and then draws it in the cell; both read the
 * source from `SetImageFormulaDataMutation`'s params. A remote source is swapped for a
 * placeholder picture before the controller sees it. The formula itself is untouched,
 * so the file keeps its address.
 */
import { SetImageFormulaDataMutation } from '@univerjs/engine-formula'
import { ICommandService } from '@univerjs/core'

import { t } from './i18n/locale'
import type { UniverRuntime } from './univer-state'

/** Whether loading `source` from the page at `here` would ask another site. */
export function isRemotePicture(source: string, here: string): boolean {
  let url: URL
  try {
    url = new URL(source, here)
  } catch {
    // never loaded either way; the placeholder says why nothing shows
    return true
  }
  if (url.protocol === 'data:') return false
  return url.origin !== new URL(here).origin
}

const escapeXml = (text: string) =>
  text.replace(
    /[<>&"]/g,
    (char) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[char]!,
  )

/**
 * A picture-sign frame with `note` beside it, as an SVG data URL with a natural size.
 * Its colours are fixed: it is cell content, the same in both themes.
 */
export function remotePicturePlaceholder(note: string): string {
  // a rough text width: wide scripts take about a full em
  const textWidth = [...note].reduce(
    (sum, char) => sum + (char.codePointAt(0)! > 0x2e7f ? 11 : 6.5),
    0,
  )
  const width = Math.ceil(textWidth) + 30
  // a default row's height, so a wide enough cell draws it at its own size
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="20" viewBox="0 0 ${width} 20">` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="19" rx="2" fill="#f3f3f3" stroke="#b4b4b4"/>` +
    '<rect x="5.5" y="4.5" width="15" height="11" fill="none" stroke="#8a8a8a"/>' +
    '<circle cx="10" cy="8" r="1.5" fill="#8a8a8a"/>' +
    '<path d="M6 15l5-5 3 3 2-2 4 4z" fill="#8a8a8a"/>' +
    `<text x="25" y="14" font-family="sans-serif" font-size="11" fill="#555">${escapeXml(note)}</text>` +
    '</svg>'
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** Replaces each remote source with the placeholder, in place; returns how many. */
export function keepRemotePicturesOut(
  items: ReadonlyArray<{ source: string }>,
  here: string,
  note: string,
): number {
  let replaced = 0
  for (const item of items) {
    if (!isRemotePicture(item.source, here)) continue
    ;(item as { source: string }).source = remotePicturePlaceholder(note)
    replaced++
  }
  return replaced
}

export function installRemoteImageGuard(runtime: UniverRuntime): { dispose(): void } {
  const commands = runtime.univer.__getInjector().get(ICommandService)
  // before-listeners see the very params object the controller reads afterwards
  return commands.beforeCommandExecuted((command) => {
    if (command.id !== SetImageFormulaDataMutation.id) return
    const items = (command.params as { imageFormulaData?: Array<{ source: string }> })
      ?.imageFormulaData
    if (items) keepRemotePicturesOut(items, location.href, t('appRemotePictureNotLoaded'))
  })
}
