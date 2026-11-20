// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor's command search adapter (docs/spec/command-search.md), loaded on use: the
 * shared `domSource` reads what the editor draws (the open ribbon tab, the status bar). Here
 * only what is not drawn now: the ribbon tabs drawn once off screen as they stand now (the
 * other tabs, folded groups) and read by the same `domSource`, with their menu buttons' rows
 * (RIBBON_MENU_ROWS), and the Keyboard shortcuts list's keys that no control shows. Such a
 * command is shown by switching the ribbon to its tab, opening its folded group and its menu.
 */
import { flushSync, mount, tick, unmount } from 'svelte';
import { platformShortcuts } from '@gladoffice/i18n';
import { uiLang } from '@gladoffice/i18n/lazy-strings';
import {
  commandSelector,
  domSource,
  waitForElement,
  type SearchCommand,
} from '@gladoffice/ui/command-search';
import { i18next } from '@/app/i18n';
import { openEditTab } from '@/app/editor/editorSession';
import { viewStore, type RibbonTab } from '@/app/stores/viewStore';
import { PDF_SHORTCUT_ROWS } from '@/app/shortcuts/rows';
import { shortcutStrings } from '@/app/shortcuts/strings';
import { en as shortcutEnglish } from '@/app/shortcuts/locales/en';
import { RIBBON_MENU_ROWS, type RibbonMenuRows } from './ribbon-collapse';
import { CONTENT, TABS } from './ribbon-tabs';

/** Destructive commands that act at once, with no dialog to confirm them: no Run. */
const NO_RUN = [
  'ribbon.edit.object.delete',
  'ribbon.forms.reset',
  'ribbon.forms.flatten',
  'ribbon.protect.removeMetadata',
];

/** Shortcut rows a drawn control or the shared File menu and quick access already show. */
const SHOWN = new Set(
  'open save save-as print undo redo search-commands zoom-in zoom-out fit-page fit-width actual-size find hand select merge'.split(
    ' ',
  ),
);

type TabCommand = SearchCommand & { menu?: string };

/** A ribbon tab's commands, read by `domSource` from the tab drawn off screen. */
async function tabCommands(tab: RibbonTab): Promise<TabCommand[]> {
  const rows: RibbonMenuRows = new Map();
  const target = document.body.appendChild(document.createElement('div'));
  target.style.cssText = 'position: fixed; left: -100000px; top: 0';
  const panel = target.appendChild(document.createElement('div'));
  panel.setAttribute('role', 'tabpanel');
  panel.setAttribute('aria-label', i18next.t(`ribbon.tabs.${tab}`));
  const drawn = mount(CONTENT[tab], {
    target: panel,
    context: new Map([[RIBBON_MENU_ROWS, rows]]),
  });
  flushSync();
  try {
    const source = domSource({ editor: 'pdf', root: () => target, noRun: NO_RUN });
    const commands: TabCommand[] = [...(await source.commands())];
    // a menu button's rows, under the button
    for (const button of [...commands])
      for (const row of rows.get(button.id)?.() ?? [])
        if (row !== 'separator' && row.command)
          commands.push({
            id: row.command,
            name: row.label,
            path: [...button.path, button.name],
            ...(button.disabled || row.disabled ? { disabled: true } : {}),
            place: 'ribbon',
            direct: !NO_RUN.includes(row.command),
            menu: button.id,
          });
    return commands;
  } finally {
    void unmount(drawn);
    target.remove();
  }
}

export function source(ctx: { root: () => HTMLElement | undefined }) {
  /** the tab (and menu button) of each command read from a tab drawn off screen */
  const places = new Map<string, { tab: RibbonTab; menu?: string }>();
  let own: Record<keyof typeof shortcutEnglish, string> = shortcutEnglish;
  const bundle = (lang: string) => i18next.getResourceBundle(lang, 'translation');
  return domSource({
    editor: 'pdf',
    // the ribbon, the panels and the status bar
    root: () => ctx.root()?.parentElement,
    noRun: NO_RUN,
    // the tabs are switched to, not commands
    skip: '[role="tab"]',
    dictionaries: () => [
      [bundle(i18next.language), bundle('en')],
      [own, shortcutEnglish],
    ],
    async more() {
      const code = uiLang(i18next.language);
      own = await shortcutStrings.stringsFor(code);
      const commands: SearchCommand[] = [];
      places.clear();
      for (const tab of TABS)
        for (const { menu, ...command } of await tabCommands(tab)) {
          if (!places.has(command.id)) places.set(command.id, { tab, menu });
          commands.push(command);
        }
      for (const row of PDF_SHORTCUT_ROWS)
        if (!SHOWN.has(row.id))
          commands.push({
            id: `shortcut.${row.id}`,
            name:
              row.label in shortcutEnglish
                ? shortcutStrings.textIn(own, code, row.label as keyof typeof shortcutEnglish)
                : i18next.t(row.label as string),
            path: [],
            shortcut: row.keys.map((key) => platformShortcuts(key, code)).join(', '),
            place: 'shortcut',
          });
      return commands;
    },
    async reveal(id) {
      const root = ctx.root();
      const place = places.get(id);
      if (!root || !place) return null;
      const view = viewStore.getState();
      if (view.ribbonCollapsed) view.setRibbonCollapsed(false);
      const panel = () => root.querySelector<HTMLElement>('[role="tabpanel"]');
      const holder = place.menu ?? id;
      // the current tab when it holds the control too (Rotate is on Home and Pages)
      if (!panel()?.querySelector(commandSelector(holder)) && view.tab !== place.tab) {
        // as a click on the tab does: the Edit tab starts editing
        if (place.tab === 'edit') openEditTab();
        else view.setTab(place.tab);
        // the new tab measures its groups and folds those that do not fit
        await tick();
        await tick();
      }
      const control = await waitForElement(() =>
        panel()?.querySelector<HTMLElement>(commandSelector(holder)),
      );
      if (!control) return null;
      // a group folded into one button opens its menu first
      const fold = control
        .closest('[data-ribbon-group]')
        ?.querySelector<HTMLButtonElement>(':scope > .folded > button');
      if (fold && fold.getAttribute('aria-expanded') !== 'true') fold.click();
      // a row of a menu that cannot open now is shown by its menu button
      if (!place.menu || (control as HTMLButtonElement).disabled) return control;
      if (control.getAttribute('aria-expanded') !== 'true') control.click();
      return waitForElement(() =>
        root.querySelector<HTMLElement>(`[role="menu"] ${commandSelector(id)}`),
      );
    },
  });
}
