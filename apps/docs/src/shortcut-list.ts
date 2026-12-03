// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list as the Document app shows it, for Help's keyboard page
// (docs/spec/editors.md, Keyboard shortcuts button; docs/spec/help-site.md, Guide pages):
// every row of the one table, the AI commands marked, in `lang` on this system.
import type { Lang } from '@gladoffice/i18n'
import { loadDocsStrings, translate } from '@gladoffice/docs-core/i18n/locale'
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types'
import { SHORTCUT_GROUPS, SHORTCUTS, shortcutKeys } from './renderer/shortcuts'

export async function shortcutList(lang: Lang): Promise<ShortcutGroup[]> {
  await loadDocsStrings(lang)
  return SHORTCUT_GROUPS.map((group) => ({
    title: translate(lang, group.labelKey),
    rows: SHORTCUTS.filter((def) => def.group === group.id).map((def) => ({
      id: def.id,
      label: translate(lang, def.labelKey) + (def.labelSuffix ?? ''),
      keys: [shortcutKeys(def, undefined, lang)],
      ...(def.ai ? { ai: true } : {}),
    })),
  }))
}
