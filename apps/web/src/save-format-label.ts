// SPDX-License-Identifier: Apache-2.0
import type { SaveFormat } from '@gladoffice/platform'
import type { SaveTypeChoice } from '@gladoffice/ui/file-menu-host'
import { en } from './i18n/en'
import { t } from './i18n/runtime.svelte'

/** The dictionary key of a type's name: a kind's own first, then the type's; none for an unnamed one. */
function labelKey(kind: string | undefined, id: string): keyof typeof en | undefined {
  const own = `saveFormat_${kind}_${id}`
  if (own in en) return own as keyof typeof en
  return `saveFormat_${id}` in en ? (`saveFormat_${id}` as keyof typeof en) : undefined
}

/**
 * A Save as type's name (docs/spec/shell.md, Save As): a kind's own label first (the Video
 * viewer's animated GIF is not the image editor's layered one), then the type's, else its
 * extension. The Save As dialog and the Batch convert page's menus use it.
 */
export function saveFormatLabel(kind: string | undefined, id: string, extension: string): string {
  const key = labelKey(kind, id)
  return key ? t(key) : `.${extension}`
}

/**
 * The types the File menu hands the command search as "Save as <type>" entries
 * (docs/spec/command-search.md, Save as and export types): the names the Save As dialog shows,
 * in the interface language and in English. Only where the dialog is asked, that is when the
 * editor writes more than one type.
 */
export function saveTypeChoices(
  kind: string | undefined,
  formats: readonly SaveFormat[] | undefined,
): SaveTypeChoice[] | undefined {
  if (!formats || formats.length < 2) return undefined
  return formats.map((format) => {
    const extension = format.extensions[0] ?? format.id
    const key = labelKey(kind, format.id)
    const label = saveFormatLabel(kind, format.id, extension)
    const english = key ? en[key] : label
    return { id: format.id, label, ...(english === label ? {} : { labelEn: english }) }
  })
}
