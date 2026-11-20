// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor's command search adapter (docs/spec/command-search.md): loaded on use, when
 * the quick-access Search commands button is first pressed. Its commands are read when the
 * search opens from what the editor draws: every ribbon tab is drawn once, off the page, as
 * it stands now (each control with its `data-command`, its group and its state; the menu
 * buttons' rows through RIBBON_MENU_ROWS), then the status bar's controls and the Keyboard
 * shortcuts list's keys that no control shows. A command is shown by switching the ribbon to
 * its tab (a collapsed ribbon opens), opening its folded group and its menu.
 */
import { flushSync, mount, tick, unmount } from 'svelte';
import { platformShortcuts } from '@gladoffice/i18n';
import { uiLang } from '@gladoffice/i18n/lazy-strings';
import {
  commandSelector,
  waitForElement,
  type CommandSearchSource,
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

export interface PdfSearchContext {
  /** the ribbon (`.ribbon`): its File row, tabs and panel */
  root: () => HTMLElement | undefined;
}

/** Where a listed command is: a ribbon tab (and the menu button whose row it is), or drawn. */
type Place = { tab: RibbonTab; menu?: string } | { drawn: true };

/**
 * The shortcut list's rows that a ribbon control shows: the key goes on that command. Open,
 * Save, Save As, Print, Undo and Redo are the File menu's and quick access's (shared code).
 */
const SHORTCUT_OF: Record<string, string | null> = {
  open: null,
  save: null,
  'save-as': null,
  print: null,
  undo: null,
  redo: null,
  'search-commands': null,
  'zoom-in': 'ribbon-menu.home.zoomIn',
  'zoom-out': 'ribbon-menu.home.zoomOut',
  'fit-page': 'ribbon-menu.home.fitPage',
  'fit-width': 'ribbon-menu.home.fitWidth',
  'actual-size': 'ribbon-menu.home.actualSize',
  find: 'ribbon.home.search',
  hand: 'ribbon.home.hand',
  select: 'ribbon.home.select',
  merge: 'ribbon.edit.paragraph.merge',
};

/**
 * Commands that change the document at once, with no dialog to confirm them: Run leaves them
 * to the person's own click (docs/spec/command-search.md, Run).
 */
const NOT_RUN = new Set([
  'ribbon.edit.object.delete',
  'ribbon.forms.reset',
  'ribbon.forms.flatten',
  'ribbon.protect.removeMetadata',
]);

/**
 * Whether Run may click the control: a button that does its command (a dialog it opens
 * included), not a menu button, a picker, a value field or a confirmless destructive one.
 */
const runs = (control: HTMLElement, id: string): boolean =>
  control.tagName === 'BUTTON' && !control.hasAttribute('aria-haspopup') && !NOT_RUN.has(id);

/** A control's text without its hidden parts (a ✓ glyph beside "Check"). */
function shownText(element: Element): string {
  let text = '';
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent;
    else if (node instanceof Element && node.getAttribute('aria-hidden') !== 'true')
      text += shownText(node);
  }
  return text;
}

/** A ribbon control's name: its ScreenTip, its accessible name, or its label's own text. */
function nameOf(control: HTMLElement): string {
  const label = control.closest('label');
  const own = label
    ? [...label.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
    : '';
  return (
    control.dataset.tip ??
    control.getAttribute('aria-label') ??
    label?.getAttribute('title') ??
    (own.trim() || shownText(control))
  ).trim();
}

/** Every string of an i18next bundle by its dotted key. */
function flatten(table: unknown, prefix = '', out = new Map<string, string>()) {
  for (const [key, value] of Object.entries((table ?? {}) as Record<string, unknown>)) {
    if (typeof value === 'string') out.set(prefix + key, value);
    else flatten(value, `${prefix}${key}.`, out);
  }
  return out;
}

/**
 * The English name of a command shown as `name` in `lang`: the key that gives this text in
 * `lang` (the one ending like the command id when several do), read in English.
 */
function englishNames(lang: string): (id: string, name: string) => { nameEn?: string } {
  if (uiLang(lang) === 'en') return () => ({});
  const english = flatten(i18next.getResourceBundle('en', 'translation'));
  const keysOf = new Map<string, string[]>();
  for (const [key, value] of flatten(i18next.getResourceBundle(lang, 'translation')))
    keysOf.set(value, [...(keysOf.get(value) ?? []), key]);
  return (id, name) => {
    const keys = keysOf.get(name) ?? [];
    const last = id.split('.').at(-1)!;
    const key = keys.find((k) => k.split('.').at(-1) === last) ?? keys[0];
    const value = key && english.get(key);
    return value && value !== name ? { nameEn: value } : {};
  };
}

export function source(ctx: PdfSearchContext): CommandSearchSource {
  const places = new Map<string, Place>();
  return {
    editor: 'pdf',
    async commands() {
      const lang = i18next.language;
      const t = i18next.getFixedT(lang);
      const own = await shortcutStrings.stringsFor(lang);
      const code = uiLang(lang);
      const english = englishNames(lang);
      const commands: SearchCommand[] = [];
      places.clear();
      const add = (command: SearchCommand, place: Place) => {
        if (places.has(command.id)) return;
        places.set(command.id, place);
        commands.push({ ...english(command.id, command.name), ...command });
      };

      // the ribbon, tab by tab, each drawn off the page as it stands now
      for (const tab of TABS) {
        const tabName = t(`ribbon.tabs.${tab}`);
        const rows: RibbonMenuRows = new Map();
        const target = document.createElement('div');
        const drawn = mount(CONTENT[tab], {
          target,
          context: new Map([[RIBBON_MENU_ROWS, rows]]),
        });
        flushSync();
        try {
          for (const group of target.querySelectorAll<HTMLElement>('[data-ribbon-group]')) {
            const path = [tabName, group.dataset.ribbonGroup!];
            for (const control of group.querySelectorAll<HTMLElement>('[data-command]')) {
              const id = control.dataset.command!;
              const disabled =
                (control as HTMLButtonElement).disabled || !!control.closest('[data-disabled]');
              const name = nameOf(control);
              add(
                {
                  id,
                  name,
                  path,
                  ...(disabled ? { disabled } : {}),
                  place: 'ribbon',
                  direct: runs(control, id),
                },
                { tab },
              );
              for (const entry of rows.get(id)?.() ?? []) {
                if (entry === 'separator' || !entry.command) continue;
                add(
                  {
                    id: entry.command,
                    name: entry.label,
                    path: [...path, name],
                    ...(disabled || entry.disabled ? { disabled: true } : {}),
                    place: 'ribbon',
                    direct: !NOT_RUN.has(entry.command),
                  },
                  { tab, menu: id },
                );
              }
            }
          }
        } finally {
          void unmount(drawn);
        }
      }

      // the status bar's controls, as drawn (it shows them once a document is open)
      const statusBar = ctx.root()?.parentElement?.querySelector('[data-testid="status-bar"]');
      for (const control of statusBar?.querySelectorAll<HTMLElement>('[data-command]') ?? [])
        add(
          {
            id: control.dataset.command!,
            name: nameOf(control),
            path: [shortcutStrings.text(own, code, 'scStatusBar')],
            ...((control as HTMLButtonElement).disabled ? { disabled: true } : {}),
            place: 'toolbar',
            direct: runs(control, control.dataset.command!),
          },
          { drawn: true },
        );

      // the Keyboard shortcuts list: a key on the command that shows it, or a key alone
      for (const row of PDF_SHORTCUT_ROWS) {
        const keys = row.keys.map((key) => platformShortcuts(key, code)).join(', ');
        const shown = SHORTCUT_OF[row.id];
        if (shown === null) continue;
        const command = shown && commands.find((each) => each.id === shown);
        if (command) {
          command.shortcut = keys;
          continue;
        }
        const name =
          row.label in shortcutEnglish
            ? shortcutStrings.text(own, code, row.label as keyof typeof shortcutEnglish)
            : t(row.label as string);
        const nameEn =
          row.label in shortcutEnglish
            ? shortcutEnglish[row.label as keyof typeof shortcutEnglish]
            : i18next.getFixedT('en')(row.label as string);
        commands.push({
          id: `shortcut.${row.id}`,
          name,
          ...(nameEn !== name ? { nameEn } : {}),
          path: [],
          shortcut: keys,
          place: 'shortcut',
        });
      }
      return commands;
    },

    async reveal(id) {
      const root = ctx.root();
      const place = places.get(id);
      if (!root || !place) return null;
      if ('drawn' in place)
        return root.parentElement?.querySelector<HTMLElement>(commandSelector(id)) ?? null;
      const view = viewStore.getState();
      if (view.ribbonCollapsed) view.setRibbonCollapsed(false);
      const panel = () => root.querySelector<HTMLElement>('[data-testid="ribbon-panel"]');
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
      const group = control.closest<HTMLElement>('[data-ribbon-group]');
      const fold = group?.querySelector<HTMLButtonElement>(':scope > .folded > button');
      if (fold && fold.getAttribute('aria-expanded') !== 'true') fold.click();
      // a row of a menu that cannot open now is shown by its menu button
      if (!place.menu || (control as HTMLButtonElement).disabled) return control;
      if (control.getAttribute('aria-expanded') !== 'true') control.click();
      return waitForElement(() =>
        root.querySelector<HTMLElement>(`[role="menu"] ${commandSelector(id)}`),
      );
    },
  };
}
