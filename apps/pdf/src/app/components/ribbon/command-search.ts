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
  drawnOffscreen,
  waitForElement,
  type SearchCommand,
} from '@gladoffice/ui/command-search';
import { currentStrings, lang, t } from '@/app/i18n.svelte';
import { en as pdfEnglish } from '@/locales/en';
import { editorStore, openEditTab } from '@/app/editor/editorSession';
import { annotationStore } from '@/app/stores/annotationStore';
import { viewStore, type RibbonTab } from '@/app/stores/viewStore';
import { PDF_SHORTCUT_ROWS } from '@/app/shortcuts/rows';
import { shortcutStrings } from '@/app/shortcuts/strings';
import { en as shortcutEnglish } from '@/app/shortcuts/locales/en';
import { IMAGE_MENU, PAGES_MENU, type ContextMenuRow } from '@/app/context-menus';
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
  const commands: TabCommand[] = await drawnOffscreen(
    t(`ribbon.tabs.${tab}`),
    (target) => {
      const drawn = mount(CONTENT[tab], { target, context: new Map([[RIBBON_MENU_ROWS, rows]]) });
      flushSync();
      return () => void unmount(drawn);
    },
    { noRun: NO_RUN },
  );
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
}

/** The current page's thumbnail, the Pages panel opened first. */
async function thumbOfCurrentPage(app: Element): Promise<HTMLElement | null> {
  const view = viewStore.getState();
  if (view.leftPanel !== 'pages') view.setLeftPanel('pages');
  return waitForElement(() =>
    app.querySelector<HTMLElement>(`[data-testid="thumb-${viewStore.getState().currentPage}"]`),
  );
}

/**
 * The selected picture, else with none selected the first one drawn: never another picture
 * than the one selected (scrolled out of view, it is not drawn). The Edit tab opens first.
 */
async function pictureToEdit(app: Element): Promise<HTMLElement | null> {
  // the Select tool's picture is the edited one of the same object (PdfiumTextReader's ids)
  const picked = annotationStore.getState().imageSelection;
  const selected =
    editorStore.selection.value.imageIds[0] ??
    (picked && `p${picked.pageIndex}-i${picked.objectIndex}`);
  const picture = () =>
    [
      ...app.querySelectorAll<HTMLElement>('[data-testid^="pdf-editor-image-"]:not([data-locked])'),
    ].find((handle) => !selected || handle.dataset.testid === `pdf-editor-image-${selected}`);
  const editing = viewStore.getState().tab === 'edit';
  if (!editing) openEditTab();
  // starting to edit reads the page's objects first
  return waitForElement(picture, editing ? undefined : 4000);
}

/**
 * Shows a right-click menu's row: the menu opens on its target as a right-click opens it
 * (docs/spec/command-search.md, Known gaps closed 2026-12-07); null when there is no target.
 */
async function revealMenuRow(
  root: HTMLElement,
  id: string,
  target: (app: Element) => Promise<HTMLElement | null>,
): Promise<HTMLElement | null> {
  const app = root.parentElement ?? root;
  const on = await target(app);
  if (!on) return null;
  on.scrollIntoView?.({ block: 'nearest' });
  const box = on.getBoundingClientRect();
  on.dispatchEvent(
    new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
      clientX: box.left + box.width / 2,
      clientY: box.top + box.height / 2,
    }),
  );
  return waitForElement(() =>
    app.querySelector<HTMLElement>(`[role="menu"] ${commandSelector(id)}`),
  );
}

export function source(ctx: { root: () => HTMLElement | undefined }) {
  /** the tab (and menu button) of each command read from a tab drawn off screen */
  const places = new Map<string, { tab: RibbonTab; menu?: string }>();
  let own: Record<keyof typeof shortcutEnglish, string> = shortcutEnglish;
  return domSource({
    editor: 'pdf',
    // the ribbon, the panels and the status bar
    root: () => ctx.root()?.parentElement,
    noRun: NO_RUN,
    // the tabs are switched to, not commands
    skip: '[role="tab"]',
    dictionaries: () => [
      [currentStrings(), pdfEnglish],
      [own, shortcutEnglish],
    ],
    async more() {
      const code = uiLang(lang());
      own = await shortcutStrings.stringsFor(code);
      const commands: SearchCommand[] = [];
      places.clear();
      for (const tab of TABS)
        for (const { menu, ...command } of await tabCommands(tab)) {
          if (!places.has(command.id)) places.set(command.id, { tab, menu });
          commands.push(command);
        }
      // the right-click menus of a page thumbnail and of a picture being edited
      for (const [rows, path] of [
        [PAGES_MENU, [t('panels.pages')]],
        [IMAGE_MENU, [t('ribbon.tabs.edit')]],
      ] as const)
        for (const row of rows as readonly (ContextMenuRow | 'separator')[])
          if (row !== 'separator' && row.when?.() !== false) {
            const disabled = row.disabled?.() === true;
            commands.push({
              id: row.command,
              name: t(row.label),
              path: [...path],
              ...(disabled ? { disabled } : {}),
              place: 'panel',
              ...(disabled || row.destructive ? {} : { direct: true }),
            });
          }
      for (const row of PDF_SHORTCUT_ROWS)
        if (!SHOWN.has(row.id))
          commands.push({
            id: `shortcut.${row.id}`,
            name:
              row.label in shortcutEnglish
                ? shortcutStrings.textIn(own, code, row.label as keyof typeof shortcutEnglish)
                : t(row.label as string),
            path: [],
            shortcut: row.keys.map((key) => platformShortcuts(key, code)).join(', '),
            place: 'shortcut',
          });
      return commands;
    },
    async reveal(id) {
      const root = ctx.root();
      if (root && id.startsWith('pages-menu.')) return revealMenuRow(root, id, thumbOfCurrentPage);
      if (root && id.startsWith('image-menu.')) return revealMenuRow(root, id, pictureToEdit);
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
