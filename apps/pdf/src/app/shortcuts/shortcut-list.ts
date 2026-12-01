// SPDX-License-Identifier: Apache-2.0
// The Keyboard shortcuts list as the PDF app shows it, for Help's keyboard page
// (docs/spec/editors.md, Keyboard shortcuts button; docs/spec/help-site.md, Guide pages): the
// same rows and names as ShortcutsList.svelte, the dictionaries loaded with plain imports.
import { format, platformShortcuts, type Lang } from '@gladoffice/i18n';
import type { ShortcutGroup } from '@gladoffice/ui/shortcut-types';
import { en as editorEn } from '../../locales/en';
import { GROUPS, PDF_SHORTCUT_ROWS } from './rows';
import { en } from './locales/en';

type Table = Record<string, string>;

const tableOf = async (load: () => Promise<{ default: Table }>, english: Table, lang: Lang) =>
  lang === 'en' ? english : (await load()).default;

export async function shortcutList(lang: Lang): Promise<ShortcutGroup[]> {
  const own = await tableOf(() => import(`./locales/${lang}.ts`), en, lang);
  const editor = await tableOf(() => import(`../../locales/${lang}.ts`), editorEn, lang);
  // the list's own names first, then the editor's, each falling back to English (i18n.svelte.ts t)
  const name = (label: string) => {
    const mine = label in en;
    const text = mine ? own[label] : editor[label];
    const english = mine ? (en as Table)[label] : (editorEn as Table)[label];
    return format(
      platformShortcuts(text ?? english ?? label, text === undefined ? 'en' : lang),
      undefined,
      lang,
    );
  };
  return GROUPS.map((group) => ({
    title: name(group),
    rows: PDF_SHORTCUT_ROWS.filter((row) => row.group === group).map((row) => ({
      id: row.id,
      label: name(row.label),
      keys: row.keys.map((keys) => platformShortcuts(keys, lang)),
    })),
  }));
}
