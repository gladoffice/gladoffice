// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list as SVG shows it, for Help's keyboard page (docs/spec/editors.md,
// Keyboard shortcuts button; docs/spec/help-site.md, Guide pages): the dialog's own groups
// (components/ShortcutsModal/groups.ts) through the editor's dictionary.
import type { Lang } from '@gladoffice/i18n'
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types'
import { shortcutGroups } from './components/ShortcutsModal/groups'
import { loadLocale, translate } from './i18n'

export async function shortcutList(lang: Lang): Promise<ShortcutGroup[]> {
  const code = await loadLocale(lang)
  return shortcutGroups((key) => translate(code, key), code)
}
