// SPDX-License-Identifier: Apache-2.0
// Search commands in the PDF editor (docs/spec/command-search.md): the adapter lists every
// ribbon tab's controls and menu rows, the status bar and the shortcut-only keys, and shows
// each where it lives: its tab, its folded group, its menu.
import '../engine/helpers/pdfium';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { type CommandSearchSource } from '@gladoffice/ui/command-search';
import {
  commandlessControls,
  expectRanksFirst,
  type GuardException,
} from '../../../../packages/ui/tests/command-guard';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import Ribbon from '@/app/components/ribbon/Ribbon.svelte';
import StatusBar from '@/app/components/StatusBar.svelte';
import LeftPanel from '@/app/components/panels/LeftPanel.svelte';
import ImageHandle from '@/app/editor/components/ImageHandle.svelte';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import { editorStore, exitEditMode } from '@/app/editor/editorSession';
import { changeLanguage, initI18n } from '@/app/i18n.svelte';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { uiStore } from '@/app/stores/uiStore';
import { annotationStore } from '@/app/stores/annotationStore';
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
const DIRECT: string[] = [
  'forms-fill.check',
  'forms-fill.cross',
  'forms-fill.finish',
  'forms-fill.next',
  'forms-fill.previous',
  'image-menu.cutout',
  'image-menu.edit',
  'pages-menu.duplicate',
  'pages-menu.extract',
  'pages-menu.insertAfter',
  'pages-menu.insertBefore',
  'pages-menu.insertFile',
  'pages-menu.rotate180',
  'pages-menu.rotateLeft',
  'pages-menu.rotateRight',
  'ribbon-menu.edit.arrange.alignBottom',
  'ribbon-menu.edit.arrange.alignCenter',
  'ribbon-menu.edit.arrange.alignLeft',
  'ribbon-menu.edit.arrange.alignMiddle',
  'ribbon-menu.edit.arrange.alignRight',
  'ribbon-menu.edit.arrange.alignTop',
  'ribbon-menu.edit.arrange.distributeH',
  'ribbon-menu.edit.arrange.distributeV',
  'ribbon-menu.edit.case.lower',
  'ribbon-menu.edit.case.sentence',
  'ribbon-menu.edit.case.title',
  'ribbon-menu.edit.case.upper',
  'ribbon-menu.edit.image.flipH',
  'ribbon-menu.edit.image.flipV',
  'ribbon-menu.edit.image.rotateCcw',
  'ribbon-menu.edit.image.rotateCw',
  // Insert image's Upload image (its library rows need the shell's libraries)
  'ribbon-menu.edit.image.upload',
  'ribbon-menu.home.actualSize',
  'ribbon-menu.home.fitPage',
  'ribbon-menu.home.fitWidth',
  'ribbon-menu.home.zoomIn',
  'ribbon-menu.home.zoomOut',
  'ribbon-menu.home.zoomStep.100',
  'ribbon-menu.home.zoomStep.125',
  'ribbon-menu.home.zoomStep.150',
  'ribbon-menu.home.zoomStep.200',
  'ribbon-menu.home.zoomStep.25',
  'ribbon-menu.home.zoomStep.300',
  'ribbon-menu.home.zoomStep.33',
  'ribbon-menu.home.zoomStep.400',
  'ribbon-menu.home.zoomStep.50',
  'ribbon-menu.home.zoomStep.600',
  'ribbon-menu.home.zoomStep.67',
  'ribbon-menu.home.zoomStep.75',
  'ribbon-menu.home.zoomStep.800',
  'ribbon-menu.review.customStamp',
  'ribbon-menu.review.stamps.approved',
  'ribbon-menu.review.stamps.completed',
  'ribbon-menu.review.stamps.confidential',
  'ribbon-menu.review.stamps.draft',
  'ribbon-menu.review.stamps.final',
  'ribbon-menu.review.stamps.forPublicRelease',
  'ribbon-menu.review.stamps.notApproved',
  'ribbon-menu.review.stamps.reviewed',
  'ribbon-menu.review.stamps.signHere',
  'ribbon-menu.review.stamps.void',
  'ribbon-menu.rotate180',
  'ribbon-menu.rotateAllLeft',
  'ribbon-menu.rotateAllRight',
  'ribbon-menu.rotateLeft',
  'ribbon-menu.rotateRight',
  'ribbon.bates.title',
  'ribbon.collapse',
  'ribbon.compare.title',
  'ribbon.convert.extractImages',
  'ribbon.convert.extractText',
  'ribbon.convert.ocr',
  'ribbon.convert.toExcel',
  'ribbon.convert.toImages',
  'ribbon.convert.toPowerPoint',
  'ribbon.convert.toText',
  'ribbon.convert.toWord',
  'ribbon.edit.addText',
  'ribbon.edit.align.center',
  'ribbon.edit.align.left',
  'ribbon.edit.align.right',
  'ribbon.edit.arrange.back',
  'ribbon.edit.arrange.backward',
  'ribbon.edit.arrange.forward',
  'ribbon.edit.arrange.front',
  'ribbon.edit.font.bold',
  'ribbon.edit.font.italic',
  'ribbon.edit.image.extract',
  'ribbon.edit.image.replace',
  'ribbon.edit.object.lock',
  'ribbon.edit.paragraph.merge',
  'ribbon.edit.paragraph.ungroup',
  'ribbon.edit.paragraph.wrap',
  'ribbon.forms.exportData',
  'ribbon.forms.importData',
  'ribbon.forms.scripts',
  'ribbon.home.combine',
  'ribbon.home.comment',
  'ribbon.home.fill',
  'ribbon.home.hand',
  'ribbon.home.highlight',
  'ribbon.home.pen',
  'ribbon.home.search',
  'ribbon.home.select',
  'ribbon.home.sign',
  'ribbon.home.toWord',
  'ribbon.imageTools.crop',
  'ribbon.imageTools.cutout',
  'ribbon.imageTools.opacity',
  'ribbon.layout.attachments',
  'ribbon.layout.background',
  'ribbon.layout.batch',
  'ribbon.layout.bookmarks',
  'ribbon.layout.compress',
  'ribbon.layout.crop',
  'ribbon.layout.delete',
  'ribbon.layout.extract',
  'ribbon.layout.headerFooter',
  'ribbon.layout.insert',
  'ribbon.layout.links',
  'ribbon.layout.nup',
  'ribbon.layout.pageNumbers',
  'ribbon.layout.pageSize',
  'ribbon.layout.replace',
  'ribbon.layout.reverse',
  'ribbon.layout.split',
  'ribbon.layout.splitGrid',
  'ribbon.layout.watermark',
  'ribbon.measure.title',
  'ribbon.protect.applyRedactions',
  'ribbon.protect.certify',
  'ribbon.protect.digitalId',
  'ribbon.protect.password',
  'ribbon.protect.removeSecurity',
  'ribbon.protect.validate',
  'ribbon.review.comments',
  'ribbon.signatures.trustStore',
  'ribbon.tabs.edit',
  'shortcuts.list',
  'status.facingPages',
  'status.nextPage',
  'status.night',
  'status.previousPage',
  'tool.arrow',
  'tool.callout',
  'tool.ellipse',
  'tool.eraser',
  'tool.field-button',
  'tool.field-checkbox',
  'tool.field-combo',
  'tool.field-list',
  'tool.field-radio',
  'tool.field-signature',
  'tool.field-text',
  'tool.highlight',
  'tool.ink',
  'tool.line',
  'tool.note',
  'tool.polygon',
  'tool.polyline',
  'tool.rect',
  'tool.redact-area',
  'tool.redact-text',
  'tool.sign',
  'tool.squiggly',
  'tool.strikeout',
  'tool.textbox',
  'tool.underline',
  'zoom.fit-page',
  'zoom.fit-width',
  'zoom.in',
  'zoom.out',
];
const CLICKABLE = 'button, a[href], [role^="menuitem"], input[type="checkbox"]';

/** what is drawn beside the ribbon: the status bar, the side panel, a picture */
const beside: ReturnType<typeof mount>[] = [];
beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  uiStore.setState({ dialog: null, busy: null });
  viewStore.setState({
    tab: 'pages',
    tool: 'hand',
    ribbonCollapsed: true,
    leftPanel: null,
    currentPage: 0,
    selectedPages: [],
  });
});
afterEach(async () => {
  for (const component of beside.splice(0)) await unmount(component);
  await cleanupSvelte();
  documentStore.getState().close();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** the ribbon with the status bar beside it, as in the editor, and the search opened once */
async function open() {
  adapter = undefined;
  const view = renderSvelte(Ribbon, {});
  beside.push(flushSync(() => mount(StatusBar, { target: view.container })));
  view.container.querySelector<HTMLButtonElement>('[data-command="quick.search"]')!.click();
  const field = () =>
    view.container.querySelector<HTMLInputElement>(
      '.gladoffice-command-search:not([aria-busy]) .gladoffice-command-search-field',
    );
  await vi.waitFor(() => expect(field()).toBeTruthy(), { timeout: 10000 });
  return { view, field: field()! };
}

/** the side panel beside the ribbon (Pages, with its thumbnail menu) */
const withPanel = (container: Element) =>
  beside.push(flushSync(() => mount(LeftPanel, { target: container })));

const press = (target: Element, key: string) => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  flushSync();
};

/** buttons that are deliberately no command, each with its reason */
const GUARD_ALLOW: GuardException[] = [];

describe('PDF command search', () => {
  it('pdf: every visible button has a command id', async () => {
    // the guard (docs/spec/command-search.md, Acceptance): a button added without an id fails,
    // on every ribbon tab
    await documentStore.getState().openBytes({
      name: 'search.pdf',
      bytes: await createBlankDocument(3, { width: 600, height: 800 }),
    });
    const { view } = await open();
    for (const tab of ['home', 'pages', 'edit', 'review', 'forms', 'protect', 'convert'] as const) {
      flushSync(() => viewStore.setState({ tab, ribbonCollapsed: false }));
      await Promise.resolve();
      expect(commandlessControls(view.container, GUARD_ALLOW), tab).toEqual([]);
    }
  }, 120000);

  it('pdf: every searchable command can be located in the UI', async () => {
    await documentStore.getState().openBytes({
      name: 'search.pdf',
      bytes: await createBlankDocument(3, { width: 600, height: 800 }),
    });
    const { view, field } = await open();
    withPanel(view.container);
    press(field, 'Escape');
    const commands = await adapter!.commands();
    // docs/spec/command-search.md, Ranking: a well-known command ranks first for its exact name
    expectRanksFirst(commands, 'Rotate Right 90°', 'ribbon-menu.rotateRight');
    const ids = commands.map((command) => command.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of [
      'ribbon.home.hand',
      'ribbon-menu.home.fitWidth',
      'ribbon.edit.font.bold',
      // the LazySelect fields, read off screen before or after their Select is in
      'ribbon.edit.font.size',
      'ribbon.review.strokeWidth',
      'ribbon.review.opacity',
      'ribbon-menu.edit.case.upper',
      'ribbon.review.highlightColor',
      'tool.rect',
      'forms-fill.next',
      'ribbon.protect.password',
      'status.night',
      'shortcut.page',
      'pages-menu.duplicate',
      'image-menu.edit',
    ])
      expect(ids).toContain(id);
    for (const command of commands) {
      expect(command.id && command.name, command.id).toBeTruthy();
      if (command.place === 'shortcut' || command.place === 'context') continue;
      // a blank document has no picture to show its menu on: the test below draws one
      if (command.id.startsWith('image-menu.')) continue;
      // a control in the File row (Collapse the ribbon) has no group to name its place
      if (command.place === 'ribbon') expect(command.path.length, command.id).toBeGreaterThan(0);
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
    await vi.waitFor(() => expect(zoom()?.hasAttribute('data-spotlight')).toBe(true));
    expect(viewStore.getState().tab).toBe('home');
    expect(viewStore.getState().ribbonCollapsed).toBe(false);
    expect(viewStore.getState().zoomMode).toBe(before);
  });

  it('pdf: the commands Run can activate', async () => {
    await documentStore.getState().openBytes({
      name: 'search.pdf',
      bytes: await createBlankDocument(3, { width: 600, height: 800 }),
    });
    const { view, field } = await open();
    withPanel(view.container);
    press(field, 'Escape');
    const direct = (await adapter!.commands()).filter((command) => command.direct);
    expect(direct.map((command) => command.id).sort()).toEqual(DIRECT);
    for (const command of direct) {
      if (command.id.startsWith('image-menu.')) continue;
      const element = await adapter!.reveal(command.id);
      expect(element?.matches(CLICKABLE), command.id).toBe(true);
      if (element?.closest('[role="menu"]')) press(element, 'Escape');
    }
  }, 120000);

  it('pdf: the page thumbnail menu and the picture menu are commands, shown open on the current page and on a picture', async () => {
    await documentStore.getState().openBytes({
      name: 'search.pdf',
      bytes: await createBlankDocument(3, { width: 600, height: 800 }),
    });
    viewStore.setState({ currentPage: 1 });
    const { view, field } = await open();
    press(field, 'Escape');
    // the Pages panel is closed: showing a row opens it, and the menu on the current page
    withPanel(view.container);
    const commands = await adapter!.commands();
    expect(commands.find((command) => command.id === 'pages-menu.duplicate')).toMatchObject({
      name: 'Duplicate',
      path: ['Pages'],
      place: 'panel',
      direct: true,
    });
    // Delete acts at once, with nothing to confirm: no Run
    expect(commands.find((command) => command.id === 'pages-menu.delete')?.direct).toBeUndefined();
    const row = await adapter!.reveal('pages-menu.duplicate');
    expect(viewStore.getState().leftPanel).toBe('pages');
    expect(row?.closest('[role="menu"]')).not.toBeNull();
    expect(row?.getAttribute('data-command')).toBe('pages-menu.duplicate');
    press(row!, 'Escape');
    // nothing ran
    expect(documentStore.getState().pages).toHaveLength(3);

    // a picture being edited: its menu opens on it
    expect(await adapter!.reveal('image-menu.edit')).toBeNull();
    /** a picture's handle; its right-click selects it */
    const picture = (id: string) => {
      const onSelect = vi.fn();
      beside.push(
        flushSync(() =>
          mount(ImageHandle, {
            target: view.container,
            props: {
              image: {
                id,
                pageIndex: 1,
                bounds: { x: 45, y: 380, width: 90, height: 60 },
                matrix: { a: 90, b: 0, c: 0, d: 60, e: 45, f: 380 },
              },
              pageHeight: 800,
              transform: DisplayTransform.identity(600, 800),
              scale: 1,
              selected: false,
              onSelect,
              onTransformCommit: () => {},
            },
          }),
        ),
      );
      return onSelect;
    };
    const first = picture('p1-i0');
    const second = picture('p1-i1');
    const edit = await adapter!.reveal('image-menu.edit');
    // none selected: the first one drawn
    expect(first).toHaveBeenCalled();
    expect(edit?.closest('[role="menu"]')).not.toBeNull();
    expect(edit?.getAttribute('data-command')).toBe('image-menu.edit');
    expect(viewStore.getState().tab).toBe('edit');
    expect(uiStore.getState().dialog).toBeNull();
    press(edit!, 'Escape');
    // the Select tool's picture is the one shown
    annotationStore.getState().setImageSelection({
      pageIndex: 1,
      objectIndex: 1,
      bounds: { left: 45, bottom: 380, right: 135, top: 440 },
      revision: 0,
    });
    first.mockClear();
    const picked = await adapter!.reveal('image-menu.edit');
    expect(second).toHaveBeenCalled();
    expect(first).not.toHaveBeenCalled();
    press(picked!, 'Escape');
    annotationStore.getState().setImageSelection(null);
    // another picture is selected, scrolled out of view: neither drawn one is taken instead
    editorStore.selection.selectImage('elsewhere');
    expect(await adapter!.reveal('image-menu.edit')).toBeNull();
    exitEditMode();
  }, 120000);
});
