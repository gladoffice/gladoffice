// SPDX-License-Identifier: Apache-2.0
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { platformShortcuts, type Lang } from '@gladoffice/i18n'
import { showToast } from '@gladoffice/ui/toast-bus'

/** A Paste button that may not read the clipboard names the keys, which need no permission. */
export const sayPasteKeys = (lang: Lang) =>
  showToast(
    translate(lang, 'ribbonPasteSpecialPasteHere').replace('{key}', platformShortcuts('⌘V', lang)),
    'info',
  )
