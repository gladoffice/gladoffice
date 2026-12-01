// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list as Presentation, Design, Website & App and Video show it, for
// Help's keyboard pages (docs/spec/editors.md, Keyboard shortcuts button;
// docs/spec/help-site.md, Guide pages): the rows of shortcut-groups.ts for a document kind,
// names and keys through the editor's dictionary as its `t` gives them, loaded with plain
// imports.
import { format, platformShortcuts, type Lang } from '@gladoffice/i18n'
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types'
import { shortcutGroups } from './components/dialogs/shortcut-groups'

type Table = Record<string, string>

/** `kind`: `deck`, `design`, `site`, `app` or `video` (export/html/kind.ts resolveKind) */
export async function shortcutList(lang: Lang, kind: string): Promise<ShortcutGroup[]> {
  const table: Table =
    lang === 'en' ? {} : ((await import(`./i18n/locales/${lang}.ts`)) as { default: Table }).default
  // i18n/index.ts t: the translation, English without its `|context`, the shortcuts rewritten
  const t = (source: string) => {
    const text = table[source] ?? source
    return format(
      platformShortcuts(text === source ? text.split('|')[0]! : text, lang),
      undefined,
      lang,
    )
  }
  return shortcutGroups(kind).map((g) => ({
    title: t(g.title),
    rows: g.rows.map(([keys, label]) => ({ label: t(label), keys: [t(keys)] })),
  }))
}
