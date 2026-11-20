// SPDX-License-Identifier: Apache-2.0
// Search commands in the PDF editor (docs/spec/command-search.md): the adapter lists every
// ribbon tab's controls and menu rows, the status bar and the shortcut-only keys, and shows
// each where it lives: its tab, its folded group, its menu.
import '../engine/helpers/pdfium';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { CommandSearchSource } from '@gladoffice/ui/command-search';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import StatusBar from '@/app/components/StatusBar.svelte';
import { changeLanguage, initI18n } from '@/app/i18n';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { createBlankDocument } from '@/engine/pdfium/create';

// the adapter the ribbon's quick access loads, kept for the test
let adapter: CommandSearchSource | undefined;
vi.mock('@/app/components/ribbon/command-search', async (original) => {
  const module = await original<typeof import('@/app/components/ribbon/command-search')>();
  return {
    source: (ctx: Parameters<typeof module.source>[0]) => (adapter = module.source(ctx)),
  };
});

/** the command ids the editor's English alias file names (read as text: it is not package API) */
const aliasIds = [
  ...readFileSync(
    resolve(process.cwd(), '../../packages/ui/src/command-search/aliases/pdf/en.ts'),
    'utf8',
  ).matchAll(/^\s*'([^']+)':/gm),
].map((match) => match[1]!);

/** what Run may click (docs/spec/command-search.md, Run), for the owner's review */
const DIRECT: string[] = [];
const CLICKABLE = 'button, a[href], [role^="menuitem"], input[type="checkbox"]';

let statusBar: ReturnType<typeof mount> | undefined;
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  uiStore.setState({ dialog: null, busy: null });
  viewStore.setState({ tab: 'pages', tool: 'hand', ribbonCollapsed: true });
});
afterEach(async () => {
  if (statusBar) await unmount(statusBar);
  statusBar = undefined;
  await cleanupSvelte();
  documentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** the ribbon with the status bar beside it, as in the editor, and the search opened once */
async function open() {
  adapter = undefined;
  const view = renderSvelte(Ribbon, {});
  statusBar = flushSync(() => mount(StatusBar, { target: view.container }));
  view.container.querySelector<HTMLButtonElement>('[data-command="quick.search"]')!.click();
  const field = () =>
    view.container.querySelector<HTMLInputElement>('.gladoffice-command-search-field');
  await vi.waitFor(() => expect(field()).toBeTruthy(), { timeout: 10000 });
  return { view, field: field()! };
}

const press = (target: Element, key: string) => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  flushSync();
};

describe('PDF command search', () => {
  it('pdf: every searchable command can be located in the UI', async () => {
    await documentStore.getState().openBytes({
      name: 'search.pdf',
      bytes: await createBlankDocument(3, { width: 600, height: 800 }),
    });
    const { field } = await open();
    press(field, 'Escape');
    const commands = await adapter!.commands();
    const ids = commands.map((command) => command.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [
      'ribbon.home.hand',
      'ribbon-menu.home.fitWidth',
      'ribbon.edit.font.bold',
      'ribbon-menu.edit.case.upper',
      'ribbon.review.highlightColor',
      'tool.rect',
      'forms-fill.next',
      'ribbon.protect.password',
      'status.night',
      'shortcut.page',
    ])
      expect(ids).toContain(id);
    expect(commands.find((command) => command.id === 'ribbon.home.search')?.shortcut).toBe(
      'Ctrl+F',
    );
    for (const command of commands) {
      expect(command.id && command.name, command.id).toBeTruthy();
      if (command.place === 'shortcut' || command.place === 'context') continue;
      expect(command.path.length, command.id).toBeGreaterThan(0);
      const element = await adapter!.reveal(command.id);
      expect(element?.isConnected, command.id).toBe(true);
      const at = element?.getAttribute('data-command');
      // a row of a menu that cannot open now is shown by its menu button
      if (at !== command.id)
        expect(command.disabled && (element as HTMLButtonElement).disabled, command.id).toBe(true);
      if (element?.closest('[role="menu"]')) press(element, 'Escape');
    }
    expect(viewStore.getState().ribbonCollapsed).toBe(false);
    expect(aliasIds.length).toBeGreaterThan(20);
    // the File menu's rows are the shared code's; the aliases may name them too
    const fileRows = [
      ...document.querySelectorAll<HTMLElement>('.gladoffice-file-menu-panel > [data-command]'),
    ].map((row) => row.dataset.command!);
    expect(fileRows).toContain('file.cjkRegion');
    for (const id of aliasIds) expect([...ids, ...fileRows], id).toContain(id);
  }, 120000);

  it('pdf: a ribbon control is shown on its tab, its menu open, without running it', async () => {
    const { view, field } = await open();
    field.value = 'fit width';
    field.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(view.container.querySelector('.gladoffice-command-search-list')!.textContent).toContain(
      'Fit width',
    );
    const before = viewStore.getState().zoomMode;
    press(field, 'Enter');
    // with no document, Zoom is disabled: its menu cannot open, so Zoom itself is shown
    const zoom = () =>
      view.container.querySelector<HTMLElement>('[data-command="ribbon.home.zoom"]');
    await vi.waitFor(() =>
      expect(zoom()?.classList.contains('gladoffice-command-search-pulse')).toBe(true),
    );
    expect(viewStore.getState().tab).toBe('home');
    expect(viewStore.getState().ribbonCollapsed).toBe(false);
    expect(viewStore.getState().zoomMode).toBe(before);
  });

  it('pdf: the commands Run can activate', async () => {
    await documentStore.getState().openBytes({
      name: 'search.pdf',
      bytes: await createBlankDocument(3, { width: 600, height: 800 }),
    });
    const { field } = await open();
    press(field, 'Escape');
    const direct = (await adapter!.commands()).filter((command) => command.direct);
    console.log('DIRECT', JSON.stringify(direct.map((command) => command.id).sort()));
    expect(direct.map((command) => command.id).sort()).toEqual(DIRECT);
    for (const command of direct) {
      const element = await adapter!.reveal(command.id);
      expect(element?.matches(CLICKABLE), command.id).toBe(true);
      if (element?.closest('[role="menu"]')) press(element, 'Escape');
    }
  }, 120000);
});
