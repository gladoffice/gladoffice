// SPDX-License-Identifier: Apache-2.0
import { en, type ShellKey } from './i18n/en'
import { t } from './i18n/runtime.svelte'

/**
 * A Save as type's name (docs/spec/shell.md, Save As): a kind's own label first (the Video
 * viewer's animated GIF is not the picture editor's layered one), then the type's, else its
 * extension. The Save As dialog and the Batch convert page's menus use it.
 */
export function saveFormatLabel(kind: string | undefined, id: string, extension: string): string {
  const own = `saveFormat_${kind}_${id}`
  if (own in en) return t(own as ShellKey)
  return `saveFormat_${id}` in en ? t(`saveFormat_${id}` as ShellKey) : `.${extension}`
}
